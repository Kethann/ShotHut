/**
 * FTP bridge for cameras with built-in FTP (Canon / Nikon / Sony "FTP transfer").
 *
 *   node --experimental-strip-types backend/ftp-bridge/ftp-bridge.ts
 *
 * Each camera connected with the studio's Connect Camera wizard has its own FTP login, so photos are
 * credited to that camera; each event also has a shared login (older set-up).
 * The bridge never touches the database or storage: it checks logins and forwards every
 * finished photo to the app over HTTPS, so the app's quota, dedup and thumbnail rules apply.
 *
 * Env:
 *   APP_URL         https://your-app.com            (default http://localhost:3000)
 *   BRIDGE_SECRET   same value as the app's BRIDGE_SECRET (16+ chars)
 *   FTP_PORT        2121
 *   FTP_PASV_URL    public IP / hostname cameras connect to (required behind NAT / in the cloud)
 *   FTP_PASV_MIN    30000
 *   FTP_PASV_MAX    30100
 *   FTP_TLS_KEY     optional: path to a TLS private key  } both set = explicit FTPS (AUTH TLS) is offered;
 *   FTP_TLS_CERT    optional: path to its certificate    } set the app's FTP_SECURE=1 to tell studios
 *   FTP_SPOOL_DIR   where photos wait until the app has them (default: OS temp; use a persistent volume)
 *
 * Reliability: a photo is deleted from the spool only after the app confirms it, or rejects it as not a photo.
 * Network or app outages never lose photos: they're resent every minute, after the camera disconnects, and
 * when the bridge starts again. Storage full, uploads paused or the event paused: photos are held and
 * offered again every 10 minutes for 7 days, so they arrive once the studio recharges or resumes.
 * While a camera is connected only files it has finished sending are forwarded, up to 3 at a time.
 */
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import FtpSrv from "ftp-srv";

const APP_URL = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const SECRET = process.env.BRIDGE_SECRET ?? "";
const PORT = Number(process.env.FTP_PORT ?? 2121);
const PASV_URL = process.env.FTP_PASV_URL ?? "127.0.0.1";
const PASV_MIN = Number(process.env.FTP_PASV_MIN ?? 30000);
const PASV_MAX = Number(process.env.FTP_PASV_MAX ?? 30100);
/** Keep this on a persistent disk/volume so photos waiting to be sent survive a restart. */
const SPOOL = process.env.FTP_SPOOL_DIR || path.join(os.tmpdir(), "arl-ftp-spool");
const IMAGE = /\.(jpe?g|png|webp)$/i;
const MAX_BYTES = 60 * 1024 * 1024;

if (SECRET.length < 16) {
  console.error("BRIDGE_SECRET must be set (16+ characters) and match the app.");
  process.exit(1);
}

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Login {
  eventId: string;
  /** Set for a camera's own sync login. */
  deviceId: string | null;
}

async function checkLogin(username: string, password: string): Promise<Login | null> {
  const res = await fetch(`${APP_URL}/api/device/ftp-auth`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-bridge-secret": SECRET },
    body: JSON.stringify({ username, password }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as {
    ok?: boolean;
    event_id?: string;
    device_id?: string;
    accepting_photos?: boolean;
  };
  return body.ok && body.event_id ? { eventId: body.event_id, deviceId: body.device_id ?? null } : null;
}

/**
 * "done": the app has it, or it can never take it (not an image, too large).
 * "hold": the app can't take it yet (storage full, paused, camera stopped); keep it and try again later.
 * "retry": the app or network is down; keep it and try again in a minute.
 */
type Outcome = "done" | "hold" | "retry";
/** Answers that clear up when the studio acts: storage full, uploads or event paused, camera disconnected, slow down. */
const HOLD_STATUSES = new Set([401, 403, 423, 429, 507]);
const HOLD_RETRY_MS = 10 * 60_000;
const HOLD_MAX_MS = 7 * 24 * 60 * 60_000;
const PARALLEL = 3;

async function forward(login: Login, file: string): Promise<Outcome> {
  const { eventId } = login;
  const info = await stat(file);
  if (!info.size) return "done";
  if (info.size > MAX_BYTES) {
    log("skip (too large)", path.basename(file));
    return "done";
  }
  const body = await readFile(file);
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(`${APP_URL}/api/events/${eventId}/photos`, {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "x-bridge-secret": SECRET,
          "x-filename": encodeURIComponent(path.basename(file)),
          ...(login.deviceId ? { "x-device-id": login.deviceId } : {}),
        },
        body,
        signal: AbortSignal.timeout(120_000),
      });
      if (res.ok) {
        const r = (await res.json()) as { duplicate?: boolean };
        log(r.duplicate ? "duplicate" : "uploaded", eventId, path.basename(file));
        return "done";
      }
      const msg = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? res.statusText;
      if (HOLD_STATUSES.has(res.status)) {
        if (Date.now() - info.mtimeMs > HOLD_MAX_MS) {
          log(`gave up after 7 days (${res.status})`, path.basename(file), msg);
          return "done";
        }
        log(`held ${res.status}`, path.basename(file), msg);
        return "hold";
      }
      if (res.status < 500) {
        log(`rejected ${res.status}`, path.basename(file), msg);
        return "done"; // permanent: not a photo, too large, event deleted
      }
      log(`server error ${res.status} (try ${attempt})`, msg);
    } catch (e) {
      log(`network error (try ${attempt})`, e instanceof Error ? e.message : e);
    }
    await sleep(Math.min(30_000, 1000 * 2 ** attempt));
  }
  return "retry";
}

async function* walk(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

/**
 * One spool folder per FTP connection. Its login is saved next to the photos (login.json), so a photo
 * that couldn't be sent (app down, network out) waits on disk and is sent later: after the camera
 * disconnects, and after the bridge restarts. A photo is deleted only once the app has it.
 */
interface Queue {
  login: Login;
  root: string;
  chain: Promise<void>;
  /** Camera still connected (it may be writing a file right now). */
  live: boolean;
  /** Sweeps queued or running on this folder. */
  pending: number;
  /** Files the camera has finished sending on this connection (absolute paths). */
  ready: Set<string>;
  /** The app said "not yet" (storage full, paused): leave the folder alone until then. */
  holdUntil: number;
}
const queues = new Map<string, Queue>();
const LOGIN_FILE = "login.json";
/** A file untouched this long is complete, even if the camera is still connected. */
const SETTLED_MS = 30_000;
const RETRY_EVERY_MS = 60_000;

/** Forwards every finished image in the folder, up to PARALLEL at once; one sweep at a time per folder. */
function sweep(qu: Queue) {
  qu.pending++;
  qu.chain = qu.chain
    .then(async () => {
      // Queued before the app said "not yet": skip until the hold ends (a disconnect still records the folder).
      if (Date.now() < qu.holdUntil) return;
      const files: string[] = [];
      for await (const file of walk(qu.root)) {
        if (!IMAGE.test(file)) continue; // camera temp files are renamed to .jpg when complete
        // While the camera is connected, a file it hasn't finished could be half written: send only
        // the ones it finished, or that haven't changed for 30 s (a STOR we missed).
        if (qu.live && !qu.ready.has(path.resolve(file))) {
          const m = await stat(file).catch(() => null);
          if (!m || Date.now() - m.mtimeMs < SETTLED_MS) continue;
        }
        files.push(file);
      }
      // Oldest first, so guests see the evening in order.
      const times = new Map(await Promise.all(files.map(async (f) => [f, (await stat(f).catch(() => null))?.mtimeMs ?? 0] as const)));
      files.sort((a, b) => times.get(a)! - times.get(b)!);
      let held = false;
      let next = 0;
      const worker = async () => {
        while (!held && next < files.length) {
          const file = files[next++]!;
          const outcome = await forward(qu.login, file).catch((): Outcome => "retry");
          if (outcome === "done") {
            await rm(file, { force: true });
            qu.ready.delete(path.resolve(file));
          } else if (outcome === "hold") {
            held = true; // the rest would get the same answer
            qu.holdUntil = Date.now() + HOLD_RETRY_MS;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(PARALLEL, files.length) }, worker));
      if (!qu.live && !(await hasImages(qu.root))) {
        await rm(qu.root, { recursive: true, force: true });
        queues.delete(qu.root);
      }
    })
    .catch((e: unknown) => log("spool error", e instanceof Error ? e.message : e)) // keep the queue usable
    .finally(() => {
      qu.pending--;
    });
  return qu.chain;
}

async function hasImages(dir: string): Promise<boolean> {
  for await (const f of walk(dir)) if (IMAGE.test(f)) return true;
  return false;
}

/** Picks up folders left by earlier connections or an earlier run, and retries what's still waiting. */
async function retryPending() {
  for (const entry of await readdir(SPOOL, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    const root = path.join(SPOOL, entry.name);
    let qu = queues.get(root);
    if (!qu) {
      const saved = await readFile(path.join(root, LOGIN_FILE), "utf8")
        .then((t) => JSON.parse(t) as Login)
        .catch(() => null);
      if (!saved?.eventId) {
        if (!(await hasImages(root))) await rm(root, { recursive: true, force: true });
        continue;
      }
      qu = {
        login: saved,
        root,
        chain: Promise.resolve(),
        live: false,
        pending: 0,
        ready: new Set(),
        holdUntil: 0,
      };
      queues.set(root, qu);
      log("resending waiting photos", entry.name, "→ event", saved.eventId);
    }
    if (qu.pending === 0 && Date.now() >= qu.holdUntil) void sweep(qu).catch(() => undefined);
  }
}

const TLS_KEY = process.env.FTP_TLS_KEY;
const TLS_CERT = process.env.FTP_TLS_CERT;
const tls = TLS_KEY && TLS_CERT ? { key: await readFile(TLS_KEY), cert: await readFile(TLS_CERT) } : false;

const server = new FtpSrv({
  tls,
  url: `ftp://0.0.0.0:${PORT}`,
  pasv_url: PASV_URL,
  pasv_min: PASV_MIN,
  pasv_max: PASV_MAX,
  anonymous: false,
  greeting: ["ShotHut · live camera upload"],
  // Block commands cameras never need.
  blacklist: ["RETR", "DELE", "RMD", "SITE", "CHMOD"],
});

const byConnection = new Map<string, Queue>();

server.on("login", ({ connection, username, password }, resolve, reject) => {
  checkLogin(username.trim().toLowerCase(), password)
    .then(async (login) => {
      if (!login) return reject(new Error("Invalid username or password"));
      const root = path.join(SPOOL, `${Date.now().toString(36)}-${connection.id}`);
      await mkdir(root, { recursive: true });
      await writeFile(path.join(root, LOGIN_FILE), JSON.stringify(login));
      const qu: Queue = {
        login,
        root,
        chain: Promise.resolve(),
        live: true,
        pending: 0,
        ready: new Set(),
        holdUntil: 0,
      };
      queues.set(root, qu);
      byConnection.set(connection.id, qu);
      const kick = () => {
        if (Date.now() >= qu.holdUntil) void sweep(qu);
      };
      // STOR reports the finished file's path on disk.
      connection.on("STOR", (err: Error | null, diskPath?: string) => {
        if (err) return;
        if (diskPath) qu.ready.add(path.resolve(diskPath));
        kick();
      });
      // RNTO reports the camera's name for it: "/DCIM/A.JPG" from the login root, or relative to the folder it's in.
      connection.on("RNTO", (err: Error | null, name?: string) => {
        if (err) return;
        if (name) {
          const cwd = (connection as unknown as { fs?: { cwd?: string } }).fs?.cwd ?? "/";
          const inRoot = name.startsWith("/") ? name : path.posix.join(cwd, name);
          qu.ready.add(path.resolve(path.join(root, inRoot)));
        }
        kick();
      });
      log("login", username, "→ event", login.eventId, login.deviceId ? `camera ${login.deviceId}` : "(shared login)", connection.ip);
      resolve({ root });
    })
    .catch((e: unknown) => {
      log("login check failed", e instanceof Error ? e.message : e);
      reject(new Error("Login service unavailable, try again"));
    });
});

server.on("disconnect", ({ id }) => {
  const qu = byConnection.get(id);
  if (!qu) return;
  byConnection.delete(id);
  qu.live = false;
  void sweep(qu).catch(() => undefined); // anything not sent stays on disk for retryPending
});

server.on("client-error", ({ context, error }) => log("client error", context, error.message));

await mkdir(SPOOL, { recursive: true });
await server.listen();
await retryPending();
const retryTimer = setInterval(() => void retryPending(), RETRY_EVERY_MS);
log(`FTP bridge on :${PORT}${tls ? " with FTPS (AUTH TLS)" : ""} (passive ${PASV_URL}:${PASV_MIN}-${PASV_MAX}) → ${APP_URL}`);

const shutdown = async () => {
  log("shutting down…");
  clearInterval(retryTimer);
  // Give in-flight sends a moment; whatever is left is resent on the next start.
  await Promise.race([Promise.allSettled([...queues.values()].map((qu) => qu.chain)), sleep(20_000)]);
  await server.close();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
