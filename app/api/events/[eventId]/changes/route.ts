import { HttpError, jsonError, requireCreator } from "@/backend/auth/session";
import { one } from "@/backend/database/query";
import { isUuid } from "@/backend/events/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The studio's event page asks this every few seconds while the event is live, and re-renders only when the answer
 * changes: a new or deleted photo, a camera paired or removed, or a camera going quiet or coming back (by the minute).
 * One small query instead of re-rendering the whole page each time, which on Cloudflare's CPU limit got requests
 * killed mid-render ("Connection closed") while a camera was uploading.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ eventId: string }> }) {
  try {
    const { eventId } = await ctx.params;
    if (!isUuid(eventId)) throw new HttpError(404, "Event not found.");
    const { tenant } = await requireCreator();
    const row = await one<{ stamp: string }>(
      `select concat_ws(':', e.total_photos, e.status, e.expires_at,
                (select max(p.captured_at) from public.event_photos p where p.event_id = e.id),
                (select count(*) || '/' || coalesce(date_trunc('minute', max(d.last_seen_at))::text, '')
                   from public.paired_devices d where d.event_id = e.id and d.status = 'paired'
                    and (d.sync_expires_at is null or d.sync_expires_at > now()))) as stamp
         from public.live_events e where e.id = $1 and e.tenant_id = $2`,
      [eventId, tenant.id],
    );
    if (!row) throw new HttpError(404, "Event not found.");
    return Response.json({ stamp: row.stamp }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
