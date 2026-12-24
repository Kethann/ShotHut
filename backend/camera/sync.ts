import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { HttpError } from "@/backend/auth/session";
import { cameraLimit } from "@/shared/billing";
import { syncPlanCatalog } from "@/backend/billing/plans";
import { cameraById, modeOf, type CameraBrand, type SyncMode } from "@/shared/camera-catalog";
import { one, pgRaised, q, tx } from "@/backend/database/query";
import { hashPassword } from "@/backend/auth/password";
import { open, seal } from "@/backend/auth/secret-box";

/** No 0/o, 1/l/i: easy to read off a screen and type on a camera's dial. */
const PW_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const PW_LENGTH = 8;
const ONLINE_MS = 2 * 60_000;

export type SyncStatus = "waiting" | "connected" | "syncing" | "idle";

export interface FtpEndpoint {
  host: string;
  port: number;
  secure: boolean;
}

/** Where cameras connect: FTP_PUBLIC_HOST, else the site's host, else the host the studio is using now. */
export function ftpEndpoint(requestHost?: string | null): FtpEndpoint {
  const site = process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL).hostname : null;
  const host = process.env.FTP_PUBLIC_HOST || site || (requestHost ?? "localhost").split(":")[0]!;
  return { host, port: Number(process.env.FTP_PORT) || 2121, secure: process.env.FTP_SECURE === "1" };
}

export interface CameraSync {
  id: string;
  label: string;
  brand: CameraBrand | null;
  model: string | null;
  /** null = paired from the camera app with its own code (older flow). */
  connection: SyncMode | null;
  syncCode: string | null;
  ftpUsername: string | null;
  password: string | null;
  status: SyncStatus;
  photos: number;
  lastSeenAt: string | null;
  lastUploadAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

interface Row {
  id: string;
  camera_label: string | null;
  camera_brand: CameraBrand | null;
  camera_model: string | null;
  connection_type: SyncMode | null;
  sync_code: string | null;
  ftp_username: string | null;
  ftp_password_encrypted: string | null;
  last_seen_at: string | null;
  last_upload_at: string | null;
  sync_expires_at: string | null;
  created_at: string;
  photos: number;
}

function statusOf(r: Pick<Row, "last_seen_at" | "last_upload_at" | "photos">, now = Date.now()): SyncStatus {
  const recent = (iso: string | null) => !!iso && now - new Date(iso).getTime() < ONLINE_MS;
  if (recent(r.last_upload_at)) return "syncing";
  if (recent(r.last_seen_at)) return "connected";
  return r.photos > 0 ? "idle" : "waiting";
}

function toSync(r: Row): CameraSync {
  return {
    id: r.id,
    label: r.camera_label || r.camera_model || "Camera",
    brand: r.camera_brand,
    model: r.camera_model,
    connection: r.connection_type,
    syncCode: r.sync_code,
    ftpUsername: r.ftp_username,
    password: r.ftp_password_encrypted ? open(r.ftp_password_encrypted) : null,
    status: statusOf(r),
    photos: r.photos,
    lastSeenAt: r.last_seen_at,
    lastUploadAt: r.last_upload_at,
    expiresAt: r.sync_expires_at,
    createdAt: r.created_at,
  };
}

/** Paired cameras using this event's plan allowance. */
export async function listCameraSyncs(eventId: string, tenantId: string): Promise<CameraSync[]> {
  const rows = await q<Row>(
    `select d.id, d.camera_label, d.camera_brand, d.camera_model, d.connection_type, d.sync_code, d.ftp_username,
            d.ftp_password_encrypted, d.last_seen_at, d.last_upload_at, d.sync_expires_at, d.created_at,
            (select count(*) from public.event_photos ph where ph.device_id = d.id)::int as photos
       from public.paired_devices d
      where d.event_id = $1 and d.tenant_id = $2 and d.status = 'paired' and (d.sync_expires_at is null or d.sync_expires_at > now())
      order by d.created_at`,
    [eventId, tenantId],
  );
  return rows.map(toSync);
}

function newPassword(): string {
  let s = "";
  for (let i = 0; i < PW_LENGTH; i++) s += PW_ALPHABET[randomInt(PW_ALPHABET.length)];
  return s;
}

/**
 * Connects one camera to an event: a 6-digit sync code, and for FTP cameras its own FTP login.
 * Enforces the plan's limit of cameras live at once (checked under a lock in the database).
 */
export async function createCameraSync(opts: {
  tenantId: string;
  planSlabId: string | null;
  eventId: string;
  cameraId: string;
  label?: string;
  /** Any camera may use the phone bridge instead of its built-in FTP. */
  phoneBridge?: boolean;
}): Promise<CameraSync> {
  const camera = cameraById(opts.cameraId);
  if (!camera) throw new HttpError(400, "Choose a camera from the list.");
  const mode: SyncMode = opts.phoneBridge ? "phone_bridge" : modeOf(camera);
  await syncPlanCatalog();
  let max = cameraLimit(opts.planSlabId);
  const label = (opts.label?.trim() || camera.model).slice(0, 60);
  const password = newPassword();
  const [hash, sealed] = [await hashPassword(password), seal(password)];
  const shortEvent = opts.eventId.replace(/-/g, "").slice(0, 6);

  for (let attempt = 0; attempt < 8; attempt++) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    try {
      const row = await tx(async (query) => {
        // Read the current plan under the same lock as billing changes, after hashing the password.
        const [tenant] = await query<{ plan_slab_id: string | null }>("select plan_slab_id from public.tenants where id = $1 for update", [opts.tenantId]);
        if (!tenant) throw new HttpError(404, "Studio not found.");
        const [plan] = await query<{ cameras: number; mode: string }>("select cameras, mode from public.plan_settings where slab_id = $1", [tenant.plan_slab_id]);
        if (!plan || plan.mode === "ar_only") throw new HttpError(403, "Your plan does not include live events.");
        max = plan.cameras;
        const [created] = await query<{ id: string }>(
        "select (public.create_camera_sync($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)).id as id",
        [
          opts.tenantId,
          opts.eventId,
          max,
          camera.brand,
          camera.model,
          mode,
          label,
          code,
          randomBytes(32).toString("base64url"),
          `ev_${shortEvent}_${code}`,
          hash,
          sealed,
        ],
      );
        return created;
      });
      const created = (await listCameraSyncs(opts.eventId, opts.tenantId)).find((c) => c.id === row!.id);
      if (!created) throw new Error("camera sync vanished after insert");
      return created;
    } catch (e) {
      if (pgRaised(e, "CAMERA_LIMIT")) {
        throw new HttpError(
          409,
          `Your plan allows ${max} paired camera${max === 1 ? "" : "s"} per event. Disconnect a camera from this event, or upgrade your plan for more.`,
        );
      }
      if (pgRaised(e, "EVENT_NOT_FOUND")) throw new HttpError(404, "Event not found.");
      if (pgRaised(e, "EVENT_CLOSED")) throw new HttpError(409, "Resume or extend this event before connecting a camera.");
      if (pgRaised(e, "STUDIO_BLOCKED")) throw new HttpError(403, "Your studio cannot accept uploads. Check your plan and storage before connecting a camera.");
      if (pgRaised(e, "duplicate key") || pgRaised(e, "unique")) continue; // code or username taken: try another
      throw e;
    }
  }
  throw new HttpError(503, "Couldn't make a sync code right now. Try again.");
}

/** Stops a camera: its FTP login and sync code stop working at once. */
export async function disconnectCameraSync(eventId: string, tenantId: string, deviceId: string): Promise<boolean> {
  const r = await one<{ id: string }>(
    `update public.paired_devices set status = 'revoked', access_token_hash = null
      where id = $1 and event_id = $2 and tenant_id = $3 and status = 'paired' returning id`,
    [deviceId, eventId, tenantId],
  );
  return !!r;
}

/** After a photo arrives from a synced camera: keep its sync alive for 48 hours from now. */
export async function extendCameraSync(deviceId: string): Promise<void> {
  await q(
    `update public.paired_devices set sync_expires_at = greatest(sync_expires_at, now() + interval '48 hours')
      where id = $1 and sync_expires_at is not null and status = 'paired'`,
    [deviceId],
  );
}
