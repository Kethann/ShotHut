import "server-only";
import path from "node:path";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { IS_LOCAL } from "@/shared/config";
import { dataPath } from "@/backend/storage/data-path";

/**
 * One SQL data layer for both modes:
 *   local → PGlite (real Postgres in WASM, persisted in .local-data/pglite)
 *   cloud → Supabase Postgres through the Supavisor transaction pooler (DATABASE_URL, port 6543)
 * Server queries run as a trusted role, and every query is scoped by tenant explicitly.
 * RLS still protects anything reached with the public anon key.
 */
export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

interface Driver {
  query: Query;
  tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T>;
}

const g = globalThis as unknown as { __arlDb?: Promise<Driver> };

/** timestamptz text → ISO string. */
function isoFromPg(v: string): string {
  const d = new Date(v.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
  return Number.isNaN(d.getTime()) ? v : d.toISOString();
}

/** Applies the shim + every migration not yet applied (in filename order), then seeds once. */
async function migrateLocal(pg: import("@electric-sql/pglite").PGlite): Promise<void> {
  const root = process.cwd();
  await pg.exec(readFileSync(path.join(root, "data/database/local/00_auth_shim.sql"), "utf8"));
  await pg.exec("create table if not exists public._local_migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await pg.query<{ name: string }>("select name from public._local_migrations")).rows.map((r) => r.name));
  const dir = path.join(root, "data", "database", "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const fresh = done.size === 0;
  for (const f of files) {
    if (done.has(f)) continue;
    await pg.transaction(async (t) => {
      await t.exec(readFileSync(path.join(dir, f), "utf8"));
      await t.query("insert into public._local_migrations (name) values ($1)", [f]);
    });
    console.log(`[local] applied migration ${f}`);
  }
  if (fresh) {
    const { seedLocal } = await import("@/backend/database/seed");
    await seedLocal(async (text, params) => (await pg.query(text, params ?? [])).rows as never);
    console.log("[local] seeded test accounts");
  }
}

/**
 * The local database can only be used by one running copy of the app. Two copies (say `npm run dev`
 * and `npm start` at once) each keep their own in-memory copy and overwrite each other's changes,
 * silently losing data. The first copy writes its process id next to the data; a second copy refuses
 * to start while that process is alive.
 */
function claimLocalData(dir: string): void {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const lock = path.join(dir, "..", "pglite.lock");
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === "EPERM";
    }
  };
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, "utf8").trim());
    if (pid && pid !== process.pid && alive(pid)) {
      throw new Error(
        `Another copy of the app (process ${pid}) is already using ${dir}. Two copies would overwrite each other's data. ` +
          `Stop the other one (or, if no other copy is running, delete ${lock}).`,
      );
    }
  }
  writeFileSync(lock, String(process.pid));
  const release = () => {
    try {
      if (readFileSync(lock, "utf8").trim() === String(process.pid)) rmSync(lock);
    } catch {
      /* already gone */
    }
  };
  process.once("exit", release);
}

async function createLocal(): Promise<Driver> {
  const { PGlite, types } = await import("@electric-sql/pglite");
  const dir = dataPath(".local-data", "pglite");
  mkdirSync(dir, { recursive: true });
  const parsers = {
    [types.INT8]: (v: string) => Number(v),
    [types.NUMERIC]: (v: string) => Number(v),
    [types.TIMESTAMPTZ]: (v: string) => isoFromPg(v),
    [types.DATE]: (v: string) => v, // keep calendar dates as 'YYYY-MM-DD' (no timezone shift)
  };
  claimLocalData(dir);
  const { vector } = await import("@electric-sql/pglite-pgvector");
  const pg = await PGlite.create({ dataDir: dir, parsers, extensions: { vector } });

  await migrateLocal(pg);

  const query: Query = async (text, params) => (await pg.query(text, params ?? [])).rows as never;
  return {
    query,
    tx: (fn) => pg.transaction(async (t) => fn(async (text, params) => (await t.query(text, params ?? [])).rows as never)),
  };
}

/**
 * On Cloudflare Workers (the OpenNext build), a connection opened while serving one request can't be used by
 * another: reusing the shared pool fails every other request. There, each request gets its own small pool, closed
 * once the request is done. Elsewhere (local, the VPS) one pool serves every request, as before.
 */
type WorkerContext = { ctx?: { waitUntil(p: Promise<unknown>): void } };
const ON_WORKERS = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
const perRequest = new WeakMap<object, Promise<Driver>>();
/** Requests on Workers run for at most 30 s of wall time after the response; close a little before that. */
const WORKER_POOL_LIFETIME_MS = 25_000;

function workerRequest(): WorkerContext | undefined {
  return (globalThis as Record<symbol, WorkerContext | undefined>)[Symbol.for("__cloudflare-context__")];
}

async function createCloud(request?: WorkerContext): Promise<Driver> {
  const { default: postgres } = await import("postgres");
  const { serverEnv } = await import("@/backend/env");
  const sql = postgres(serverEnv.databaseUrl, {
    prepare: false, // required for Supavisor transaction mode
    max: request ? 3 : 5,
    idle_timeout: request ? 5 : 20,
    connect_timeout: 15,
    types: {
      num: { to: 20, from: [20, 1700], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
      tstz: { to: 1184, from: [1184], serialize: (x: string) => x, parse: (x: string) => isoFromPg(x) },
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
    },
  });
  // A request's own pool is closed after the response, so no connection is left holding a pooler slot.
  request?.ctx?.waitUntil(new Promise((done) => setTimeout(() => void sql.end({ timeout: 2 }).finally(() => done(undefined)), WORKER_POOL_LIFETIME_MS)));
  type Unsafe = { unsafe: (t: string, p?: never[]) => Promise<unknown> };
  const wrap = (s: Unsafe): Query => async (text, params) => (await s.unsafe(text, (params ?? []) as never[])) as never;
  return {
    query: wrap(sql as unknown as Unsafe),
    tx: async (fn) => (await sql.begin((t) => fn(wrap(t as unknown as Unsafe)))) as never,
  };
}

function driver(): Promise<Driver> {
  const request = !IS_LOCAL && ON_WORKERS ? workerRequest() : undefined;
  if (request) {
    let d = perRequest.get(request);
    if (!d) {
      d = createCloud(request).catch((e: unknown) => {
        perRequest.delete(request);
        throw e;
      });
      perRequest.set(request, d);
    }
    return d;
  }
  if (!g.__arlDb) {
    g.__arlDb = (IS_LOCAL ? createLocal() : createCloud()).catch((e: unknown) => {
      g.__arlDb = undefined;
      throw e;
    });
  }
  return g.__arlDb;
}

export async function q<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]> {
  return (await driver()).query<T>(text, params);
}

export async function one<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T | null> {
  const rows = await q<T>(text, params);
  return rows[0] ?? null;
}

export async function tx<T>(fn: (q: Query) => Promise<T>): Promise<T> {
  return (await driver()).tx(fn);
}

/** Postgres array literal for float4[] params, e.g. '{0.1,0.2}' */
export function pgFloatArray(v: number[] | null | undefined): string | null {
  return v && v.length ? `{${v.map((x) => (Number.isFinite(x) ? x : 0)).join(",")}}` : null;
}

/** True when a SQL function raised the given code (e.g. QUOTA_EXCEEDED). */
export function pgRaised(e: unknown, code: string): boolean {
  return (e instanceof Error ? e.message : String(e)).includes(code);
}

/** Runs `fn` in a transaction where auth.uid() = userId (for RPCs that check ownership). */
export async function asUser<T>(userId: string, fn: (q: Query) => Promise<T>): Promise<T> {
  return tx(async (t) => {
    await t("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    return fn(t);
  });
}
