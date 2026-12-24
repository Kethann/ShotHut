import "server-only";
import { one, q } from "@/backend/database/query";
import { INSIGHTS_VERSION } from "@/backend/photo-ai/indexer";
import { INSIGHT_CATEGORIES, type InsightCategory, type InsightPhoto, type InsightSummary } from "@/shared/insight-categories";

/**
 * Studio-only AI sort over the signals the indexer stores (sharpness, burst groups, faces, closed eyes,
 * brightness). Never used by guest routes.
 *
 * Blur is judged against each event's own median sharpness as well as an absolute floor, so a soft-lens
 * or low-light event doesn't flag every frame, and a crisp event still catches its shaky ones.
 */
const BLUR_ABS = Number(process.env.BLUR_THRESHOLD ?? 60);
const BLUR_REL = 0.35;
const DARK = 38;
const BRIGHT = 225;

/** One row per analysed photo with its flags. $1 tenant, $2 event or null. */
const FLAGGED = `
  with scope as (
    select p.* from public.event_photos p
     where p.tenant_id = $1 and p.index_status = 'done' and ($2::uuid is null or p.event_id = $2::uuid)
  ), med as (
    select event_id, percentile_cont(0.5) within group (order by sharpness_score) as m from scope group by event_id
  ), flagged as (
    select s.id, s.event_id, s.thumb_url, s.full_res_url, s.captured_at, s.face_count, s.sharpness_score, coalesce(med.m, 0) as med,
           (s.sharpness_score < least(${BLUR_ABS}, ${BLUR_REL} * coalesce(med.m, 0))) as blurry,
           (s.eyes_closed_count > 0) as eyes_closed,
           (s.burst_group_id is not null and not s.is_burst_cover) as duplicate,
           (s.brightness is not null and (s.brightness < ${DARK} or s.brightness > ${BRIGHT})) as exposure
      from scope s left join med on med.event_id = s.event_id
  )`;

const WHERE: Record<InsightCategory, string> = {
  best: "not blurry and not eyes_closed and not duplicate and not exposure and face_count > 0 and sharpness_score >= med",
  group: "face_count >= 3 and not duplicate",
  couple: "face_count = 2 and not duplicate",
  portrait: "face_count = 1 and not duplicate",
  scenery: "face_count = 0 and not duplicate",
  eyes_closed: "eyes_closed",
  blurry: "blurry",
  duplicates: "duplicate",
  exposure: "exposure",
};

const COLS = "id, event_id, thumb_url, full_res_url, captured_at, face_count, blurry, eyes_closed, duplicate, exposure";

export async function insightSummary(tenantId: string, eventId: string | null = null): Promise<InsightSummary> {
  const countCols = INSIGHT_CATEGORIES.map((c) => `count(*) filter (where ${WHERE[c.id]})::int as "${c.id}"`).join(", ");
  const sampleCols = INSIGHT_CATEGORIES.map(
    (c) => `(select coalesce(json_agg(thumb_url), '[]') from (select thumb_url from flagged where ${WHERE[c.id]} order by captured_at desc limit 3) x) as "s_${c.id}"`,
  ).join(", ");

  const [row, recent, queue, events] = await Promise.all([
    one<Record<string, unknown>>(`${FLAGGED} select count(*)::int as analysed, ${countCols}, ${sampleCols} from flagged`, [tenantId, eventId]),
    q<InsightPhoto>(`${FLAGGED} select ${COLS} from flagged order by captured_at desc limit 18`, [tenantId, eventId]),
    one<{ pending: number; outdated: number }>(
      `select count(*) filter (where index_status in ('pending', 'processing'))::int as pending,
              count(*) filter (where index_status = 'done' and insights_version < $3)::int as outdated
         from public.event_photos where tenant_id = $1 and ($2::uuid is null or event_id = $2::uuid)`,
      [tenantId, eventId, INSIGHTS_VERSION],
    ),
    q<{ id: string; title: string }>(
      `select e.id, e.title from public.live_events e
        where e.tenant_id = $1 and exists (select 1 from public.event_photos p where p.event_id = e.id)
        order by e.created_at desc limit 30`,
      [tenantId],
    ),
  ]);

  const counts = {} as InsightSummary["counts"];
  const samples = {} as InsightSummary["samples"];
  for (const c of INSIGHT_CATEGORIES) {
    counts[c.id] = Number(row?.[c.id] ?? 0);
    const s = row?.[`s_${c.id}`];
    samples[c.id] = (typeof s === "string" ? (JSON.parse(s) as string[]) : ((s as string[] | undefined) ?? [])).slice(0, 3);
  }
  return {
    counts,
    samples,
    recent,
    analysed: Number(row?.analysed ?? 0),
    pending: queue?.pending ?? 0,
    outdated: queue?.outdated ?? 0,
    events,
  };
}

export async function categoryPhotos(tenantId: string, category: InsightCategory, eventId: string | null, offset: number, limit = 60): Promise<{ photos: InsightPhoto[]; next: number | null }> {
  const rows = await q<InsightPhoto>(
    `${FLAGGED} select ${COLS} from flagged where ${WHERE[category]} order by ${category === "best" ? "sharpness_score desc," : ""} captured_at desc, id limit $3 offset $4`,
    [tenantId, eventId, limit + 1, offset],
  );
  return { photos: rows.slice(0, limit), next: rows.length > limit ? offset + limit : null };
}
