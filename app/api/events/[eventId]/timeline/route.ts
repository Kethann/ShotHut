import { HttpError, jsonError } from "@/backend/auth/session";
import { eventAccess, eventChapters, timelinePage } from "@/backend/events/people";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?view=all|highlights&people=<id>,<id>&cursor=<iso>|<id> — oldest-first capture timeline. */
export async function GET(req: Request, ctx: { params: Promise<{ eventId: string }> }) {
  try {
    const { eventId } = await ctx.params;
    const access = await eventAccess(eventId);
    if (!access) throw new HttpError(404, "Gallery not found.");
    const sp = new URL(req.url).searchParams;
    const view = sp.get("view") === "highlights" ? "highlights" : "all";
    const people = (sp.get("people") ?? "").split(",").filter(Boolean);
    const cursor = sp.get("cursor");
    const [page, chapters] = await Promise.all([
      timelinePage({ eventId, allowFull: access.studio.allow_full_res_download || access.isStudio, view, people, includeHidden: access.isStudio, cursor }),
      cursor ? Promise.resolve(undefined) : eventChapters(eventId),
    ]);
    return Response.json({ ...page, chapters }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
