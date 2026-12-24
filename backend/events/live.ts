import "server-only";
import { timingSafeEqual } from "node:crypto";
import { HttpError } from "@/backend/auth/session";
import { one, pgRaised, q } from "@/backend/database/query";
import { notifyEventPhotos } from "@/backend/events/live-feed";
import { applyCaptureInfo, kickIndexer } from "@/backend/photo-ai/indexer";
import { sha256Hex } from "@/backend/auth/secret-box";
import { eventPrefix, safeFilename, storage } from "@/backend/storage/storage";
import type { EventPhoto, LiveEvent, PairedDevice, PublicPhoto } from "@/shared/types";

/** Biggest single camera file we accept (high-res JPEGs are typically 8–30 MB). */
export const MAX_PHOTO_BYTES = 60 * 1024 * 1024;
export const ONLINE_WINDOW_MS = 2 * 60 * 1000;
export const PAGE_SIZE = 24;

const FORMATS: Record<string, { ext: string; type: string }> = {
  jpeg: { ext: "jpg", type: "image/jpeg" },
  png: { ext: "png", type: "image/png" },
  webp: { ext: "webp", type: "image/webp" },
};

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Camera / app uploads: `Authorization: Bearer <device access token>`. */
export async function deviceFromRequest(req: Request): Promise<PairedDevice | null> {
  const m = /^Bearer\s+([\w-]{20,200})$/.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  return one<PairedDevice>(
    `update public.paired_devices set last_seen_at = now()
      where access_token_hash = $1 and status = 'paired' and (sync_expires_at is null or sync_expires_at > now())
      returning *`,
    [sha256Hex(m[1]!)],
  );
}

/** FTP bridge worker: `x-bridge-secret: $BRIDGE_SECRET`. */
export function isBridge(req: Request): boolean {
  const secret = process.env.BRIDGE_SECRET;
  const given = req.headers.get("x-bridge-secret");
  return !!secret && !!given && secret.length >= 16 && safeEqual(given, secret);
}

export interface IngestResult {
  duplicate: boolean;
  photo: PublicPhoto;
}

export function toPublic(p: Pick<EventPhoto, "id" | "thumb_url" | "full_res_url" | "width" | "height" | "captured_at">, allowFull: boolean): PublicPhoto {
  return { id: p.id, thumb_url: p.thumb_url, full_res_url: allowFull ? p.full_res_url : null, width: p.width, height: p.height, captured_at: p.captured_at };
}

/**
 * The preview watermark: a "Photographs by <studio>" credit in the bottom-right corner of a `width`×`height`
 * preview, as a PNG drawn with the site's type (built in, so it looks the same on every server), and how far from
 * the right and bottom edges to place it. Given the preview's raw `pixels`, the lettering turns charcoal over a
 * bright corner (white otherwise). null when there's nothing to draw.
 */
async function previewWatermark(width: number, height: number, text: string, pixels?: { data: Uint8Array; channels: number }) {
  const short = Math.min(width, height);
  const size = Math.max(16, Math.round(short * 0.042));
  // The ink ends `margin` px from the right edge; the name's baseline sits `margin` px above the bottom edge.
  const margin = Math.round(short * 0.05);
  const { creditMark, cornerInk } = await import("@/backend/watermark/watermark-png");
  const ink = pixels ? cornerInk(pixels.data, width, height, pixels.channels, size, margin) : "light";
  const m = await creditMark({ name: text, size, maxWidth: width * 0.5, ink });
  if (!m || m.width >= width || m.height >= height) return null;
  return { png: m.png, width: m.width, height: m.height, right: Math.max(0, margin - m.inkRight), bottom: Math.max(0, margin - (m.height - m.baseline)) };
}

const MIME_FORMAT: Record<string, string> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };

/**
 * The 1080 px WebP preview of a camera photo (EXIF-rotated, optional watermark text) and its upright size. On a
 * normal server sharp makes it; on Cloudflare Workers, where sharp can't load, Cloudflare Images does.
 */
async function makePreview(buffer: Buffer, watermarkText: string): Promise<{ fmt: { ext: string; type: string }; width: number; height: number; thumb: Buffer }> {
  const { workerImages, cfPreview } = await import("@/backend/storage/cf-images");
  const images = workerImages();
  if (images) {
    let r: Awaited<ReturnType<typeof cfPreview>>;
    try {
      r = await cfPreview(images, buffer, watermarkText ? (w, h) => previewWatermark(w, h, watermarkText) : undefined);
    } catch (e) {
      console.error("[preview]", e);
      throw new HttpError(415, "Not a readable image. Send JPEG, PNG or WebP.");
    }
    const fmt = FORMATS[MIME_FORMAT[r.format] ?? ""];
    if (!fmt) throw new HttpError(415, "Only JPEG, PNG and WebP photos are supported.");
    if (r.width * r.height > 120_000_000) throw new HttpError(413, "Photo resolution is too large.");
    return { fmt, width: r.width, height: r.height, thumb: r.thumb };
  }

  const sharp = (await import("sharp")).default;
  let meta: import("sharp").Metadata;
  try {
    meta = await sharp(buffer, { failOn: "error" }).metadata();
  } catch {
    throw new HttpError(415, "Not a readable image. Send JPEG, PNG or WebP.");
  }
  const fmt = meta.format ? FORMATS[meta.format] : undefined;
  if (!fmt || !meta.width || !meta.height) throw new HttpError(415, "Only JPEG, PNG and WebP photos are supported.");
  if (meta.width * meta.height > 120_000_000) throw new HttpError(413, "Photo resolution is too large.");
  const rotated = (meta.orientation ?? 1) >= 5;
  const width = rotated ? meta.height : meta.width;
  const height = rotated ? meta.width : meta.height;

  let pipeline = sharp(buffer, { failOn: "error" }).rotate().resize({ width: 1080, height: 1080, fit: "inside", withoutEnlargement: true });
  if (watermarkText) {
    // Resized pixels (raw, so nothing is compressed twice), then the mark on top.
    const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
    const mark = await previewWatermark(info.width, info.height, watermarkText, { data, channels: info.channels });
    pipeline = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
    if (mark) {
      pipeline = pipeline.composite([
        { input: Buffer.from(mark.png), left: info.width - mark.right - mark.width, top: info.height - mark.bottom - mark.height },
      ]);
    }
  }
  return { fmt, width, height, thumb: await pipeline.webp({ quality: 82 }).toBuffer() };
}

/**
 * Stores one camera photo: SHA-256 dedup → 1080px WebP preview (EXIF-rotated, optional watermark)
 * → both files to storage → atomic quota-checked commit. Storage objects are removed again if
 * the commit is refused, so a full quota never leaves orphaned files behind.
 */
export async function ingestPhoto(opts: {
  event: Pick<LiveEvent, "id" | "tenant_id" | "watermark_enabled" | "allow_full_res_download">;
  deviceId: string | null;
  buffer: Buffer;
  filename: string | null;
  watermarkText: string;
  /** false: the studio chose "upload as they are" — no face / quality scan (they can run it later). */
  aiSort?: boolean;
}): Promise<IngestResult> {
  const { event, buffer } = opts;
  if (!buffer.length) throw new HttpError(400, "Empty file.");
  if (buffer.length > MAX_PHOTO_BYTES) throw new HttpError(413, "Photo is larger than 60 MB.");

  const hash = sha256Hex(buffer);
  const existing = await one<EventPhoto>("select * from public.event_photos where event_id = $1 and file_hash = $2", [event.id, hash]);
  if (existing) return { duplicate: true, photo: toPublic(existing, event.allow_full_res_download) };

  const { fmt, width, height, thumb } = await makePreview(buffer, event.watermark_enabled ? opts.watermarkText : "");

  const photoId = crypto.randomUUID();
  const prefix = eventPrefix(event.tenant_id, event.id);
  const fullKey = `${prefix}full/${photoId}.${fmt.ext}`;
  const thumbKey = `${prefix}thumb/${photoId}.webp`;
  const store = await storage();
  await Promise.all([store.putObject(fullKey, buffer, fmt.type), store.putObject(thumbKey, thumb, "image/webp")]);

  const cleanup = () => Promise.allSettled([store.deleteObject(fullKey), store.deleteObject(thumbKey)]);
  try {
    const row = await one<{ r: { duplicate: boolean; photo: EventPhoto } }>(
      `select public.commit_live_event_photo($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) as r`,
      [
        event.tenant_id,
        event.id,
        opts.deviceId,
        photoId,
        hash,
        opts.filename ? safeFilename(opts.filename) : null,
        fullKey,
        store.publicUrl(fullKey),
        buffer.length,
        thumbKey,
        store.publicUrl(thumbKey),
        thumb.length,
        width,
        height,
      ],
    );
    const r = row!.r;
    if (r.duplicate) await cleanup(); // a parallel upload of the same file won the race
    else {
      notifyEventPhotos(event.id); // open galleries on this server show it now
      // Timeline position right away; faces / quality / bursts follow in the background indexer.
      await applyCaptureInfo(photoId, buffer, opts.filename).catch((e: unknown) => console.error("[capture-info]", e));
      // Set before the indexer is kicked, so it never claims a photo the studio asked not to scan.
      if (opts.aiSort === false) await q("update public.event_photos set index_status = 'skipped' where id = $1 and index_status = 'pending'", [photoId]);
      else kickIndexer();
    }
    return { duplicate: r.duplicate, photo: toPublic(r.photo, event.allow_full_res_download) };
  } catch (e) {
    await cleanup();
    if (pgRaised(e, "QUOTA_EXCEEDED")) throw new HttpError(507, "Studio storage is full. Recharge to keep receiving photos.");
    if (pgRaised(e, "TENANT_LOCKED")) throw new HttpError(423, "Uploads are paused for this studio.");
    if (pgRaised(e, "EVENT_NOT_ACTIVE")) throw new HttpError(423, "This event is paused or has ended.");
    if (pgRaised(e, "EVENT_NOT_FOUND")) throw new HttpError(404, "Event not found.");
    throw e;
  }
}

/** Public event lookup for guests (respects pause/expiry/suspension). */
export async function publicEventBySlug(slug: string) {
  return one<
    Pick<
      LiveEvent,
      "id" | "tenant_id" | "title" | "event_slug" | "couple_names" | "event_date" | "venue_name" | "status" | "expires_at" | "allow_full_res_download" | "face_search" | "guest_selfie_only" | "total_photos"
    > & {
      is_public: boolean;
    }
  >(
    `select e.id, e.tenant_id, e.title, e.event_slug, e.couple_names, e.event_date, e.venue_name, e.status, e.expires_at,
            e.allow_full_res_download, e.face_search, e.guest_selfie_only, e.total_photos, public.live_event_is_public(e.id) as is_public
       from public.live_events e where e.event_slug = $1`,
    [slug],
  );
}

/** Newest first. The cursor is the last photo's id, so precision of timestamps never skips a photo. */
export async function eventPhotosPage(eventId: string, allowFull: boolean, cursor: string | null, limit = PAGE_SIZE, personId: string | null = null) {
  const after = isUuid(cursor) ? cursor : null;
  const rows = await q<EventPhoto>(
    `select id, thumb_url, full_res_url, width, height, captured_at from public.event_photos
      where event_id = $1
        and ($4::uuid is null or exists (select 1 from public.detected_faces f where f.photo_id = event_photos.id and f.event_id = $1 and f.person_cluster_id = $4))
        and ($2::uuid is null or (captured_at, id) < (select c.captured_at, c.id from public.event_photos c where c.id = $2::uuid and c.event_id = $1))
      order by captured_at desc, id desc
      limit $3`,
    [eventId, after, limit + 1, personId],
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { photos: page.map((p) => toPublic(p, allowFull)), next: rows.length > limit && last ? last.id : null };
}

export interface LiveCursor {
  /** captured_at as Postgres text: keeps the microseconds a JS Date would drop */
  at: string;
  id: string;
}

/**
 * Where a live feed resumes: the given photo's position, or the newest photo now if it's unknown
 * (first visit) or was deleted since, so a deleted photo can never stall a guest's feed.
 */
export async function liveCursor(eventId: string, sinceId: string | null): Promise<LiveCursor> {
  const row = await one<LiveCursor>(
    `select captured_at::text as at, id from public.event_photos
      where event_id = $1 and ($2::uuid is null or id = $2::uuid)
      order by captured_at desc, id desc limit 1`,
    [eventId, isUuid(sinceId) ? sinceId : null],
  );
  if (row) return row;
  if (isUuid(sinceId)) return liveCursor(eventId, null);
  return { at: "1970-01-01 00:00:00+00", id: "00000000-0000-0000-0000-000000000000" };
}

/** Photos that arrived after the cursor (live updates), newest first, and the cursor to continue from. */
export async function photosAfter(eventId: string, allowFull: boolean, cursor: LiveCursor): Promise<{ photos: PublicPhoto[]; cursor: LiveCursor }> {
  const rows = await q<EventPhoto & { cursor_at: string }>(
    `select id, thumb_url, full_res_url, width, height, captured_at, captured_at::text as cursor_at from public.event_photos
      where event_id = $1 and (captured_at, id) > ($2::timestamptz, $3::uuid)
      order by captured_at asc, id asc limit 100`,
    [eventId, cursor.at, cursor.id],
  );
  const top = rows.at(-1);
  return {
    photos: rows.reverse().map((p) => toPublic(p, allowFull)),
    cursor: top ? { at: top.cursor_at, id: top.id } : cursor,
  };
}
