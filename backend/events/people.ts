import "server-only";
import { getSession } from "@/backend/auth/session";
import { one, q } from "@/backend/database/query";
import { isUuid } from "@/backend/events/live";
import { eventStudioById } from "@/backend/storage/photo-download";
import type { PublicPhoto } from "@/shared/types";

export interface Person {
  id: string;
  label: string | null;
  role_tag: PersonRole | null;
  avatar_url: string | null;
  photo_count: number;
  is_hidden: boolean;
}
export type PersonRole = "bride" | "groom" | "family" | "guest";

export interface TimelinePhoto extends PublicPhoto {
  /** capture time from the camera (falls back to upload time) */
  taken_at: string;
  burst_group_id: string | null;
  burst_count: number;
}

export interface Chapter {
  starts_at: string;
  title: string;
}

export interface IndexProgress {
  total: number;
  done: number;
}

/**
 * Who may browse an event's People / Timeline: guests while the gallery is public,
 * and the owning studio always (so they can curate before sharing).
 */
export async function eventAccess(eventId: string, allowSelfie = false) {
  if (!isUuid(eventId)) return null;
  const studio = await eventStudioById(eventId);
  if (!studio) return null;
  const session = await getSession();
  const isStudio = !!session && session.profile.tenant_id === studio.tenant_id;
  if (!isStudio && !studio.is_public) return null;
  if (!isStudio && studio.guest_selfie_only && !allowSelfie) return null;
  return { studio, isStudio };
}

export async function eventPeople(eventId: string, includeHidden: boolean): Promise<Person[]> {
  return q<Person>(
    `select id, label, role_tag, avatar_url, photo_count, is_hidden from public.person_clusters
      where event_id = $1 and ($2::boolean or not is_hidden) and avatar_url is not null
      order by (role_tag in ('bride', 'groom')) desc nulls last, photo_count desc, created_at
      limit 300`,
    [eventId, includeHidden],
  );
}

export async function indexProgress(eventId: string): Promise<IndexProgress> {
  const r = await one<IndexProgress>(
    "select count(*)::int as total, count(*) filter (where index_status in ('done', 'failed', 'skipped'))::int as done from public.event_photos where event_id = $1",
    [eventId],
  );
  return r ?? { total: 0, done: 0 };
}

export async function eventChapters(eventId: string): Promise<Chapter[]> {
  return q<Chapter>("select starts_at, title from public.event_chapters where event_id = $1 order by starts_at", [eventId]);
}

export const TIMELINE_PAGE = 240;

/**
 * Oldest-first capture timeline. Bursts collapse to their sharpest frame.
 * "highlights" also drops the blurriest 20 % of indexed frames. `people` = photos containing ALL of them.
 * Keyset cursor "<iso>|<id>" keeps paging stable while new photos arrive.
 */
export async function timelinePage(opts: {
  eventId: string;
  allowFull: boolean;
  view: "all" | "highlights";
  people: string[];
  includeHidden: boolean;
  cursor: string | null;
}): Promise<{ photos: TimelinePhoto[]; next: string | null }> {
  const [cAt, cId] = (opts.cursor ?? "").split("|");
  const cursorOk = !!cAt && !Number.isNaN(Date.parse(cAt)) && isUuid(cId);
  const people = opts.people.filter(isUuid).slice(0, 3);
  const rows = await q<TimelinePhoto & { full_res_url: string }>(
    `with cut as (
       select coalesce(percentile_cont(0.2) within group (order by sharpness_score), 0) as v
         from public.event_photos where event_id = $1 and index_status = 'done'
     ),
     allowed as (
       select id from public.person_clusters where event_id = $1 and id = any($5::uuid[]) and ($6::boolean or not is_hidden)
     )
     select p.id, p.thumb_url, p.full_res_url, p.width, p.height, p.captured_at,
            coalesce(p.captured_at_original, p.captured_at) as taken_at,
            case when p.burst_group_id is null then null else p.burst_group_id end as burst_group_id,
            case when p.burst_group_id is null then 1
                 else (select count(*)::int from public.event_photos b where b.burst_group_id = p.burst_group_id) end as burst_count
       from public.event_photos p
      where p.event_id = $1
        and (p.burst_group_id is null or p.is_burst_cover)
        and ($2 <> 'highlights' or p.index_status <> 'done' or p.sharpness_score >= (select v from cut))
        and (cardinality($5::uuid[]) = 0 or (
              (select count(*) from allowed) = cardinality($5::uuid[])
              and (select count(distinct f.person_cluster_id) from public.detected_faces f
                    where f.photo_id = p.id and f.person_cluster_id in (select id from allowed)) = cardinality($5::uuid[])))
        and (not $7::boolean or (coalesce(p.captured_at_original, p.captured_at), p.id) > ($3::timestamptz, $4::uuid))
      order by coalesce(p.captured_at_original, p.captured_at), p.id
      limit ${TIMELINE_PAGE + 1}`,
    [
      opts.eventId,
      opts.view,
      cursorOk ? cAt : new Date(0).toISOString(),
      cursorOk ? cId : "00000000-0000-0000-0000-000000000000",
      `{${people.join(",")}}`,
      opts.includeHidden,
      cursorOk,
    ],
  );
  const more = rows.length > TIMELINE_PAGE;
  const page = rows.slice(0, TIMELINE_PAGE).map((r) => ({ ...r, full_res_url: opts.allowFull ? r.full_res_url : null, burst_group_id: r.burst_count > 1 ? r.burst_group_id : null }));
  const last = page[page.length - 1];
  return { photos: page, next: more && last ? `${last.taken_at}|${last.id}` : null };
}

export async function burstFrames(eventId: string, groupId: string, allowFull: boolean): Promise<TimelinePhoto[]> {
  if (!isUuid(groupId)) return [];
  const rows = await q<TimelinePhoto & { full_res_url: string }>(
    `select id, thumb_url, full_res_url, width, height, captured_at, coalesce(captured_at_original, captured_at) as taken_at,
            burst_group_id, 1 as burst_count
       from public.event_photos where event_id = $1 and burst_group_id = $2
      order by coalesce(captured_at_original, captured_at), id limit 60`,
    [eventId, groupId],
  );
  return rows.map((r) => ({ ...r, full_res_url: allowFull ? r.full_res_url : null }));
}
