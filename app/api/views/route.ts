import { z } from "zod";
import { clientIp, rateLimit } from "@/backend/auth/rate-limit";
import { DeviceFields, recordViewDevice } from "@/backend/events/view-devices";

export const runtime = "nodejs";

const Body = z.object({ eventId: z.string().uuid() }).merge(DeviceFields);

/** A guest opened an event gallery: count the visit by device type and system (no identity stored). */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  if (!(await rateLimit(`views:${clientIp(req)}`, 60, 60_000))) return new Response(null, { status: 429 });
  await recordViewDevice("event", parsed.data.eventId, parsed.data.device, parsed.data.os);
  return new Response(null, { status: 204 });
}
