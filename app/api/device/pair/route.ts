import { z } from "zod";
import { HttpError, jsonError, requireCreator, writeBlockReason } from "@/lib/auth";
import { cameraLimit } from "@/lib/billing";
import { tx } from "@/lib/db";
import { requireLiveEvents } from "@/lib/plan-gates";
import { rateLimit } from "@/lib/rate-limit";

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
    const device = await tx(async (query) => {
      // Use the same event lock as create_camera_sync so both pairing routes share the limit.
      const [ev] = await query<{ id: string }>("select id from public.live_events where id = $1 and tenant_id = $2 for update", [b.event_id, tenant.id]);
      if (!ev) throw new HttpError(404, "Event not found.");
      await query("select public.expire_camera_syncs($1)", [ev.id]);
      const [count] = await query<{ n: number }>("select count(*)::int as n from public.paired_devices where event_id = $1 and status = 'paired'", [ev.id]);
      const limit = cameraLimit(tenant.plan_slab_id);
      if ((count?.n ?? 0) >= limit) throw new HttpError(409, `Your plan connects up to ${limit} cameras on one event. Disconnect one before pairing another.`);
      const [paired] = await query<{ id: string; camera_label: string | null }>(
      `update public.paired_devices
          set status = 'paired', tenant_id = $2, event_id = $3, camera_label = coalesce($4, camera_label), last_seen_at = now()
        where user_code = $1 and status = 'pending' and code_expires_at > now()
        returning id, camera_label`,
      [b.user_code, tenant.id, ev.id, b.camera_label || null],
      );
      return paired;
    });
    if (!device) throw new HttpError(404, "Code not found or expired. Ask the camera to show a new code.");
    return Response.json({ device });
  } catch (e) {
    return jsonError(e);
  }
}
