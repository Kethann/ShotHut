import { HttpError, jsonError, requireCreator } from "@/backend/auth/session";
import { isUuid } from "@/backend/events/live";
import { isInsightCategory } from "@/shared/insight-categories";
import { categoryPhotos, insightSummary } from "@/backend/events/insights";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Studio-only AI sort. Signed-in studio users see their own workspace's photos; guests and the
 * public QR gallery never reach this (requireCreator → 401/403).
 *   GET ?event=<id>                     summary (counts, previews, recent photos)
 *   GET ?c=<category>&event=&offset=    one bucket's photos, 60 at a time
 */
export async function GET(req: Request) {
  try {
    const { tenant } = await requireCreator();
    const url = new URL(req.url);
    const ev = url.searchParams.get("event");
    if (ev && !isUuid(ev)) throw new HttpError(400, "Invalid event.");
    const eventId = ev || null;
    const c = url.searchParams.get("c");
    const headers = { "cache-control": "private, no-store" };
    if (!c) return Response.json(await insightSummary(tenant.id, eventId), { headers });
    if (!isInsightCategory(c)) throw new HttpError(400, "Unknown category.");
    const offset = Number(url.searchParams.get("offset") ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) throw new HttpError(400, "Invalid page offset.");
    return Response.json(await categoryPhotos(tenant.id, c, eventId, offset), { headers });
  } catch (e) {
    return jsonError(e);
  }
}
