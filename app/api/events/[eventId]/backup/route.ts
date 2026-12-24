import { HttpError, jsonError, requireCreator } from "@/backend/auth/session";
import { BACKUP_MODES, buildBackupPlan, type BackupMode, type BackupPerson, type BackupPhoto } from "@/shared/backup-plan";
import { one, q } from "@/backend/database/query";
import { isUuid } from "@/backend/events/live";
import { eventChapters } from "@/backend/events/people";
import { rateLimit } from "@/backend/auth/rate-limit";
import { storage } from "@/backend/storage/storage";
import { zipStream, type ZipEntry } from "@/backend/storage/zip";

export const runtime = "nodejs";
// A part is up to 2 GB of originals; on a slow link that takes a while.
export const maxDuration = 800;

type Ctx = { params: Promise<{ eventId: string }> };

/**
 * Studio backup of an event: every original photo (full resolution, never watermarked), sorted into folders.
 *   ?mode=moments|people|date&info=1          → JSON: the parts to download and their sizes
 *   ?mode=…&asof=<from info>&part=<1..n>      → that part as a ZIP
 * `asof` freezes the photo list, so photos arriving mid-download can't shift files between parts.
 */
export async function GET(req: Request, ctx: Ctx) {
  try {
    const { eventId } = await ctx.params;
    if (!isUuid(eventId)) throw new HttpError(404, "Event not found.");
    const { tenant, userId } = await requireCreator();
    const event = await one<{ id: string; title: string; couple_names: string | null }>(
      "select id, title, couple_names from public.live_events where id = $1 and tenant_id = $2",
      [eventId, tenant.id],
    );
    if (!event) throw new HttpError(404, "Event not found.");

    const url = new URL(req.url);
    const mode = (url.searchParams.get("mode") ?? "moments") as BackupMode;
    if (!BACKUP_MODES.includes(mode)) throw new HttpError(400, "Unknown backup layout.");
    const info = url.searchParams.has("info");
    const asOfRaw = url.searchParams.get("asof");
    const asOf = info || !asOfRaw ? new Date().toISOString() : asOfRaw;
    if (Number.isNaN(Date.parse(asOf))) throw new HttpError(400, "Start the backup again.");
    if (!info && !(await rateLimit(`backup:${userId}`, 40, 60 * 60_000))) throw new HttpError(429, "Too many backup downloads. Try again in an hour.");

    const [photos, people, chapterTitles] = await Promise.all([
      q<BackupPhoto>(
        `select p.id, p.full_res_r2_key as key, p.full_res_bytes::float8 as bytes, p.original_filename,
                coalesce(p.captured_at_original, p.captured_at) as taken_at, p.width, p.height,
                p.burst_group_id, coalesce(p.is_burst_cover, false) as is_burst_cover,
                coalesce(p.sharpness_score, 0)::float8 as sharpness_score, coalesce(p.eyes_closed_count, 0) as eyes_closed_count,
                coalesce(p.index_status, 'pending') as index_status,
                coalesce((select array_agg(distinct f.person_cluster_id) from public.detected_faces f
                           where f.photo_id = p.id and f.person_cluster_id is not null), '{}') as people
           from public.event_photos p
          where p.event_id = $1 and p.captured_at <= $2::timestamptz`,
        [event.id, asOf],
      ),
      q<BackupPerson>(
        `select id, label, role_tag, is_hidden, photo_count from public.person_clusters
          where event_id = $1 and avatar_url is not null`,
        [event.id],
      ),
      eventChapters(event.id),
    ]);
    if (!photos.length) throw new HttpError(404, "This event has no photos yet.");

    const plan = buildBackupPlan({
      mode,
      eventTitle: event.couple_names || event.title,
      studioName: tenant.name,
      photos: photos.map((p) => ({ ...p, taken_at: new Date(p.taken_at).toISOString(), bytes: Number(p.bytes), people: p.people ?? [] })),
      people,
      chapterTitles: chapterTitles.map((c) => ({ ...c, starts_at: new Date(c.starts_at).toISOString() })),
      asOf,
    });

    if (info) {
      return Response.json(
        {
          asOf,
          photoCount: plan.photoCount,
          totalBytes: plan.totalBytes,
          parts: plan.parts.map((p, i) => ({ part: i + 1, files: p.files.length, bytes: p.bytes })),
        },
        { headers: { "cache-control": "no-store" } },
      );
    }

    const n = Number(url.searchParams.get("part") ?? "1");
    if (!Number.isInteger(n) || n < 1 || n > plan.parts.length) throw new HttpError(404, "That part doesn't exist. Start the backup again.");
    const store = await storage();
    const entries: ZipEntry[] = [];
    if (n === 1) {
      const now = new Date(asOf);
      entries.push({ name: `${plan.root}/README.txt`, load: async () => Buffer.from(plan.readme, "utf8"), date: now });
      // BOM so Excel opens names in any language correctly.
      entries.push({ name: `${plan.root}/photo-index.csv`, load: async () => Buffer.from(`﻿${plan.csv}`, "utf8"), date: now });
    }
    for (const f of plan.parts[n - 1]!.files) entries.push({ name: f.path, load: () => store.getObject(f.key), date: new Date(f.date) });

    const label = plan.parts.length > 1 ? ` - backup part ${n} of ${plan.parts.length}` : " - backup";
    const zipName = `${plan.root}${label}.zip`;
    const ascii = zipName.replace(/[^\x20-\x7e]+/g, "_").replace(/"/g, "");
    return new Response(zipStream(entries), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(zipName)}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return jsonError(e);
  }
}
