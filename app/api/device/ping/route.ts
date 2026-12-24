import { deviceFromRequest } from "@/backend/events/live";
import { one } from "@/backend/database/query";

export const runtime = "nodejs";

/** Camera heartbeat: keeps the studio's "online" dot green and tells the camera if it was disconnected. */
export async function POST(req: Request) {
  const device = await deviceFromRequest(req);
  if (!device) return Response.json({ error: "invalid_token" }, { status: 401 });
  const ev = await one<{ title: string; is_public: boolean }>(
    "select title, public.live_event_is_public(id) as is_public from public.live_events where id = $1",
    [device.event_id],
  );
  return Response.json({ ok: true, event_id: device.event_id, event_title: ev?.title ?? null, accepting_photos: !!ev?.is_public });
}
