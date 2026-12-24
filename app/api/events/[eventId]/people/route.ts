import { HttpError, jsonError } from "@/backend/auth/session";
import { cached } from "@/backend/database/micro-cache";
import { eventAccess, eventPeople, indexProgress } from "@/backend/events/people";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ eventId: string }> }) {
  try {
    const { eventId } = await ctx.params;
    const access = await eventAccess(eventId);
    if (!access) throw new HttpError(404, "Gallery not found.");
    const load = () => Promise.all([eventPeople(eventId, access.isStudio), indexProgress(eventId)]);
    // Guests all see the same list: share it for a few seconds. The studio always gets it fresh.
    const [people, progress] = access.isStudio ? await load() : await cached(`ev:${eventId}:people`, 5000, load);
    return Response.json({ people, progress }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
