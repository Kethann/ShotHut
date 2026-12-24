import { z } from "zod";
import { HttpError, jsonError, requireCreator, writeBlockReason } from "@/backend/auth/session";
import { pairWaitingCamera } from "@/backend/camera/pair";
import { requireLiveEvents } from "@/backend/billing/plan-gates";
import { rateLimit } from "@/backend/auth/rate-limit";

export const runtime = "nodejs";

const Body = z.object({
  user_code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code shown on the camera app."),
  event_id: z.string().uuid(),
  camera_label: z.string().trim().max(60).optional(),
});

/** Studio approves a waiting camera (RFC 8628 user interaction step) and links it to an event. */
export async function POST(req: Request) {
  try {
    const { tenant } = await requireCreator();
    const blocked = writeBlockReason(tenant) ?? (tenant.uploads_locked ? "Uploads are locked for your workspace. Contact support." : null);
    if (blocked) throw new HttpError(403, blocked);
    requireLiveEvents(tenant);
    if (!(await rateLimit(`pair:${tenant.id}`, 20, 10 * 60_000))) throw new HttpError(429, "Too many codes tried. Wait a few minutes.");
    const b = Body.parse(await req.json());
    const device = await pairWaitingCamera(tenant.id, b.event_id, b.user_code, b.camera_label);
    return Response.json({ device });
  } catch (e) {
    return jsonError(e);
  }
}
