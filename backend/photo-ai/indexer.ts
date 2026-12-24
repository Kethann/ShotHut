import "server-only";
import { one, q } from "@/backend/database/query";
import { eventPrefix, storage } from "@/backend/storage/storage";
import { readCaptureInfo } from "./capture";
import { eyesLookClosed, facesAvailable, findFaces, vectorLiteral } from "./faces";
import { brightnessScore, dHash, sharpnessScore } from "./quality";

/**
 * A durable queue in Postgres: event_photos.index_status = pending → processing → done | failed.
 * Claims use FOR UPDATE SKIP LOCKED, so any number of indexer processes can share the work,
 * and a crashed worker's claim is picked up again after CLAIM_TIMEOUT.
 */
const MAX_ATTEMPTS = 3;
// A worker that dies mid-photo (crash, redeploy) loses its claim after this; a photo takes seconds, a batch < 1 min.
const CLAIM_TIMEOUT = "3 minutes";
/**
 * Faces are found on a copy this big (long side). 3000 px keeps back-row faces in group shots large
 * enough to match (tested on a 29-person group photo: 28 matchable at 3000 px vs 6 at 1600 px).
 */
const WORKING_PX = Number(process.env.FACE_WORKING_PX ?? 3000);
/**
 * Face similarity (cosine, AuraFace with flip averaging) needed to join an existing person.
 * Same person, different expression / make-up / light: usually 0.55–0.85. Different people: under ~0.35.
 * Tune on your own photos with `npm run faces:eval -- <folder>`.
 */
const FACE_MATCH_THRESHOLD = Number(process.env.FACE_MATCH_THRESHOLD ?? 0.52);
/** Faces below this quality (tiny, side-on, blurred) don't start people or steer them. */
const MIN_FACE_QUALITY = Number(process.env.MIN_FACE_QUALITY ?? 0.35);
/** Average similarity at which two groups are taken to be the same person and merged. */
const MERGE_THRESHOLD = Number(process.env.FACE_MERGE_THRESHOLD ?? 0.5);
const CONSOLIDATE_EVERY_MS = 60_000;
/** Bump when the studio's AI-sort signals change; older photos can then be re-queued from the studio home. */
export const INSIGHTS_VERSION = 1;
const lastConsolidated = new Map<string, number>();
/** Events indexed since their last merge pass: given a final pass once the queue is empty. */
const unmerged = new Set<string>();

/** Merges people split into two groups. At most once a minute per event, after indexing. */
export async function consolidatePeople(eventId: string, force = false): Promise<number> {
  const now = Date.now();
  if (!force && now - (lastConsolidated.get(eventId) ?? 0) < CONSOLIDATE_EVERY_MS) return 0;
  lastConsolidated.set(eventId, now);
  unmerged.delete(eventId);
  const r = await one<{ r: { merges: number; orphan_avatar_keys: string[] } }>("select public.consolidate_person_clusters($1, $2::real) as r", [
    eventId,
    MERGE_THRESHOLD,
  ]);
  const keys = r?.r.orphan_avatar_keys ?? [];
  if (keys.length) {
    const store = await storage();
    await Promise.all(keys.map((k) => store.deleteObject(k).catch(() => undefined)));
  }
  return r?.r.merges ?? 0;
}

interface QueuedPhoto {
  id: string;
  tenant_id: string;
  event_id: string;
  full_res_r2_key: string;
  original_filename: string | null;
  captured_at: string;
  index_attempts: number;
  face_search: boolean;
}

export async function claimPhotos(limit: number): Promise<QueuedPhoto[]> {
  // A plan with neither selfie search nor AI Sort gets no AI work: its photos are left "as they are" (no cost to us).
  await q("select public.skip_photos_without_ai()");
  return q<QueuedPhoto>(
    `update public.event_photos p set index_status = 'processing', index_claimed_at = now(), index_attempts = p.index_attempts + 1
      where p.id in (
        select id from public.event_photos
         where (index_status = 'pending' or (index_status = 'processing' and index_claimed_at < now() - interval '${CLAIM_TIMEOUT}'))
         order by captured_at
         limit $1
         for update skip locked)
     returning p.id, p.tenant_id, p.event_id, p.full_res_r2_key, p.original_filename, p.captured_at, p.index_attempts,
               coalesce((select e.face_search from public.live_events e where e.id = p.event_id), false) as face_search`,
    [limit],
  );
}

/** Capture time + camera, read straight from the upload (cheap; done at ingest so the timeline is right immediately). */
export async function applyCaptureInfo(photoId: string, buffer: Buffer, filename: string | null): Promise<void> {
  const info = await readCaptureInfo(buffer, filename);
  await q(
    "update public.event_photos set captured_at_original = coalesce($2::timestamptz, captured_at_original, captured_at), camera_make_model = coalesce($3, camera_make_model) where id = $1",
    [photoId, info.capturedAt?.toISOString() ?? null, info.camera],
  );
}

export async function indexPhoto(p: QueuedPhoto): Promise<void> {
  const store = await storage();
  const buffer = await store.getObject(p.full_res_r2_key);
  if (!buffer) {
    await q("update public.event_photos set index_status = 'failed', indexed_at = now() where id = $1", [p.id]);
    return;
  }
  const sharp = (await import("sharp")).default;
  const img = sharp(buffer, { failOn: "none" }).rotate();

  await applyCaptureInfo(p.id, buffer, p.original_filename);
  const [sharpness, hash, brightness] = await Promise.all([sharpnessScore(img), dHash(img), brightnessScore(img)]);
  await q("update public.event_photos set sharpness_score = $2, phash = $3::bigint, brightness = $4 where id = $1", [p.id, sharpness, hash, brightness]);
  await q("select public.assign_burst_group($1)", [p.id]);

  let faceCount = 0;
  let eyesClosed = 0;
  const already = await one<{ n: number }>("select count(*)::int as n from public.detected_faces where photo_id = $1", [p.id]);
  // Faces are always counted and eyes checked (studio AI sort); identities are only stored when face search is on.
  const storeFaces = p.face_search && !already?.n;
  if (facesAvailable()) {
    const { data, info } = await img
      .clone()
      .resize({ width: WORKING_PX, height: WORKING_PX, fit: "inside", withoutEnlargement: true })
      .removeAlpha()
      .toColourspace("srgb")
      .raw()
      .toBuffer({ resolveWithObject: true });
    const working = { data, width: info.width, height: info.height };
    const faces = await findFaces(working, { embed: storeFaces });
    eyesClosed = faces.filter(eyesLookClosed).length;
    for (const f of storeFaces ? faces : []) {
      const r = await one<{ r: { cluster_id: string | null; needs_avatar: boolean } }>(
        "select public.index_detected_face($1, $2, $3, $4::vector, $5::jsonb, $6::real, $7::real, $8::real, $9::real) as r",
        [p.tenant_id, p.event_id, p.id, vectorLiteral(f.embedding), JSON.stringify(f.bbox), f.score, f.quality, FACE_MATCH_THRESHOLD, MIN_FACE_QUALITY],
      );
      if (r?.r.needs_avatar && r.r.cluster_id) {
        // One avatar file per person (stable key) — a better face simply overwrites it.
        const pad = Math.max(f.box.w, f.box.h) * 0.45;
        const side = Math.round(Math.max(f.box.w, f.box.h) + pad * 2);
        const left = Math.round(Math.min(Math.max(0, f.box.x + f.box.w / 2 - side / 2), Math.max(0, working.width - side)));
        const top = Math.round(Math.min(Math.max(0, f.box.y + f.box.h / 2 - side / 2), Math.max(0, working.height - side)));
        const avatar = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
          .extract({ left, top, width: Math.min(side, working.width - left), height: Math.min(side, working.height - top) })
          .resize(200, 200, { fit: "cover" })
          .webp({ quality: 82 })
          .toBuffer();
        const key = `${eventPrefix(p.tenant_id, p.event_id)}faces/${r.r.cluster_id}.webp`;
        await store.putObject(key, avatar, "image/webp");
        await q("update public.person_clusters set avatar_r2_key = $2, avatar_url = $3 where id = $1", [
          r.r.cluster_id,
          key,
          `${store.publicUrl(key)}${store.publicUrl(key).includes("?") ? "&" : "?"}v=${Date.now().toString(36)}`,
        ]);
      }
    }
    faceCount = Math.max(faces.length, already?.n ?? 0);
  } else {
    faceCount = already?.n ?? 0;
  }
  await q(
    "update public.event_photos set face_count = $2, eyes_closed_count = $3, insights_version = $4, index_status = 'done', indexed_at = now(), index_claimed_at = null where id = $1",
    [p.id, faceCount, eyesClosed, INSIGHTS_VERSION],
  );
}

/** Indexes up to `limit` queued photos. Returns how many it processed. */
export async function drainIndexQueue(limit = 8): Promise<number> {
  const batch = await claimPhotos(limit);
  const events = new Set<string>();
  for (const p of batch) {
    events.add(p.event_id);
    unmerged.add(p.event_id);
    try {
      // Start this photo's claim clock now, so CLAIM_TIMEOUT covers one photo, not the whole batch.
      await q("update public.event_photos set index_claimed_at = now() where id = $1 and index_status = 'processing'", [p.id]);
      await indexPhoto(p);
    } catch (e) {
      console.error(`[photo-index] ${p.id}:`, e instanceof Error ? e.message : e);
      await q(
        "update public.event_photos set index_status = case when index_attempts >= $2 then 'failed' else 'pending' end, index_claimed_at = null where id = $1",
        [p.id, MAX_ATTEMPTS],
      ).catch(() => undefined);
    }
  }
  for (const eventId of events) {
    await consolidatePeople(eventId).catch((e: unknown) => console.error(`[photo-index] merge ${eventId}:`, e instanceof Error ? e.message : e));
  }
  return batch.length;
}

// ---------- in-process runner (local mode, or a dedicated worker with PHOTO_INDEXER=on) ----------
const g = globalThis as { __photoIndexer?: { running: boolean; again: boolean } };

/** Wakes the background indexer. Cheap to call after every upload; never throws. */
export function kickIndexer(): void {
  if (!indexerEnabled()) return;
  const s = (g.__photoIndexer ??= { running: false, again: false });
  if (s.running) {
    s.again = true;
    return;
  }
  s.running = true;
  void (async () => {
    try {
      do {
        s.again = false;
        while ((await drainIndexQueue(4)) > 0) {
          /* keep going until the queue is empty */
        }
        for (const eventId of [...unmerged]) await consolidatePeople(eventId, true).catch(() => undefined);
      } while (s.again);
    } catch (e) {
      console.error("[photo-index] runner stopped:", e);
    } finally {
      s.running = false;
    }
  })();
}

export function indexerEnabled(): boolean {
  const v = process.env.PHOTO_INDEXER;
  if (v === "off") return false;
  if (v === "on") return true;
  return (process.env.NEXT_PUBLIC_APP_MODE ?? "local") === "local";
}
