import "server-only";
import { HttpError, writeBlockReason } from "@/backend/auth/session";
import { tx } from "@/backend/database/query";
import type { Tenant } from "@/shared/types";

/** Both the API and the studio's pairing button use the same locked quota check. */
export async function pairWaitingCamera(tenantId: string, eventId: string, code: string, label?: string) {
  return tx(async (query) => {
    // All camera creation paths lock the studio first, including create_camera_sync.
    const [tenant] = await query<Tenant>("select * from public.tenants where id = $1 for update", [tenantId]);
    if (!tenant) throw new HttpError(404, "Studio not found.");
    const blocked = writeBlockReason(tenant) ?? (tenant.uploads_locked ? "Uploads are locked for your workspace. Contact support." : null);
    if (blocked) throw new HttpError(403, blocked);
    const [plan] = await query<{ cameras: number; mode: string }>("select cameras, mode from public.plan_settings where slab_id = $1", [tenant.plan_slab_id]);
    if (!plan || plan.mode === "ar_only") throw new HttpError(403, "Your plan does not include live events.");
    const [event] = await query<{ id: string; status: string; expires_at: string | null }>(
      "select id, status, expires_at from public.live_events where id = $1 and tenant_id = $2 for update", [eventId, tenantId],
    );
    if (!event) throw new HttpError(404, "Event not found.");
    if (event.status !== "active" || (event.expires_at && new Date(event.expires_at).getTime() <= Date.now()))
      throw new HttpError(409, "Resume or extend this event before pairing a camera.");
    const [count] = await query<{ n: number }>(
      "select count(*)::int as n from public.paired_devices where event_id = $1 and status = 'paired' and (sync_expires_at is null or sync_expires_at > now())", [eventId],
    );
    const limit = plan.cameras;
    if ((count?.n ?? 0) >= limit) throw new HttpError(409, `Your plan allows ${limit} paired cameras per event. Disconnect a camera from this event before pairing another, or upgrade your plan.`);
    const [device] = await query<{ id: string; camera_label: string | null }>(
      `update public.paired_devices
          set status = 'paired', tenant_id = $2, event_id = $3, camera_label = coalesce(nullif($4, ''), camera_label, 'Camera'), last_seen_at = now()
        where user_code = $1 and status = 'pending' and code_expires_at > now()
        returning id, camera_label`, [code, tenantId, eventId, label ?? null],
    );
    if (!device) throw new HttpError(404, "Code not found or expired. Ask the camera to show a new code.");
    return device;
  });
}
