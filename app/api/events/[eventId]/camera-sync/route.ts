import { z } from "zod";
import { HttpError, jsonError, requireCreator, writeBlockReason } from "@/backend/auth/session";
import { cameraLimit } from "@/shared/billing";
import { createCameraSync, disconnectCameraSync, ftpEndpoint, listCameraSyncs } from "@/backend/camera/sync";
import { one } from "@/backend/database/query";
import { isUuid } from "@/backend/events/live";
import { requireLiveEvents } from "@/backend/billing/plan-gates";
import { rateLimit } from "@/backend/auth/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function ownEvent(eventId: string, tenantId: string) {
  if (!isUuid(eventId)) throw new HttpError(404, "Event not found.");
  const ev = await one<{ id: string }>("select id from public.live_events where id = $1 and tenant_id = $2", [eventId, tenantId]);
  if (!ev) throw new HttpError(404, "Event not found.");
  return ev;
}

function siteOrigin(req: Request, customDomain: string | null): string {
  if (customDomain) return `https://${customDomain}`;
  return (process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin).replace(/\/$/, "");
}

/** Cameras live on this event, the plan's limit, and where cameras connect. */
export async function GET(req: Request, ctx: { params: Promise<{ eventId: string }> }) {
  try {
    const { tenant } = await requireCreator();
    const ev = await ownEvent((await ctx.params).eventId, tenant.id);
    const cameras = await listCameraSyncs(ev.id, tenant.id);
    return Response.json(
      { cameras, limit: cameraLimit(tenant.plan_slab_id), ftp: ftpEndpoint(req.headers.get("host")), syncBase: `${siteOrigin(req, tenant.custom_domain)}/camera` },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return jsonError(e);
  }
}

const Create = z.object({
  camera_id: z.string().regex(/^[a-z0-9-]{2,60}$/),
  label: z.string().trim().max(60).optional(),
  /** Use the phone bridge even if the camera has built-in FTP. */
  phone_bridge: z.boolean().optional(),
});

/** Connects one camera: returns its sync code, FTP login (FTP cameras) and phone-bridge link. */
export async function POST(req: Request, ctx: { params: Promise<{ eventId: string }> }) {
  try {
    const { tenant } = await requireCreator();
    const ev = await ownEvent((await ctx.params).eventId, tenant.id);
    const blocked = writeBlockReason(tenant) ?? (tenant.uploads_locked ? "Uploads are locked for your workspace. Contact support." : null);
    if (blocked) throw new HttpError(403, blocked);
    requireLiveEvents(tenant);
    if (!(await rateLimit(`camsync:${tenant.id}`, 30, 10 * 60_000))) throw new HttpError(429, "Too many cameras connected in a short time. Wait a few minutes.");
    const b = Create.parse(await req.json());
    const camera = await createCameraSync({ tenantId: tenant.id, planSlabId: tenant.plan_slab_id, eventId: ev.id, cameraId: b.camera_id, label: b.label, phoneBridge: b.phone_bridge });
    return Response.json({ camera, limit: cameraLimit(tenant.plan_slab_id) }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}

/** Disconnects one camera (?id=<cameraId>): its login and code stop working at once. */
export async function DELETE(req: Request, ctx: { params: Promise<{ eventId: string }> }) {
  try {
    const { tenant } = await requireCreator();
    const ev = await ownEvent((await ctx.params).eventId, tenant.id);
    const id = new URL(req.url).searchParams.get("id");
    if (!isUuid(id)) throw new HttpError(400, "Choose a camera.");
    if (!(await disconnectCameraSync(ev.id, tenant.id, id))) throw new HttpError(404, "That camera is already disconnected.");
    return new Response(null, { status: 204 });
  } catch (e) {
    return jsonError(e);
  }
}
