import { HttpError, jsonError } from "@/backend/auth/session";
import { burstFrames, eventAccess } from "@/backend/events/people";

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ eventId: string; groupId: string }> }) {
  try {
    const { eventId, groupId } = await ctx.params;
    const access = await eventAccess(eventId);
    if (!access) throw new HttpError(404, "Gallery not found.");
    return Response.json({ frames: await burstFrames(eventId, groupId, access.studio.allow_full_res_download || access.isStudio) });
  } catch (e) {
    return jsonError(e);
  }
}
