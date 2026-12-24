import { z } from "zod";
import { isBridge } from "@/backend/events/live";
import { one } from "@/backend/database/query";
import { verifyPassword } from "@/backend/auth/password";
import { rateLimit } from "@/backend/auth/rate-limit";

export const runtime = "nodejs";

const Body = z.object({ username: z.string().max(80), password: z.string().max(200) });

/**
 * Used only by backend/ftp-bridge/ftp-bridge.ts. Each FTP login must belong to a paired camera.
 */
export async function POST(req: Request) {
  if (!isBridge(req)) return new Response("unauthorized", { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false }, { status: 400 });
  // Stops password guessing against an event's FTP login (the bridge forwards every attempt).
  if (!(await rateLimit(`ftp:${parsed.data.username.toLowerCase()}`, 20, 10 * 60_000))) return Response.json({ ok: false }, { status: 429 });
  const username = parsed.data.username.toLowerCase();
  const cam = await one<{ id: string; event_id: string; ftp_password_hash: string; is_public: boolean }>(
    `select d.id, d.event_id, d.ftp_password_hash, public.live_event_is_public(d.event_id) as is_public
       from public.paired_devices d
      where d.ftp_username = $1 and d.status = 'paired' and d.sync_expires_at > now()`,
    [username],
  );
  if (cam) {
    if (!(await verifyPassword(parsed.data.password.trim().toLowerCase(), cam.ftp_password_hash))) return Response.json({ ok: false }, { status: 401 });
    // The camera reached us: the studio's wizard flips from "waiting" to "connected".
    await one("update public.paired_devices set last_seen_at = now() where id = $1 returning id", [cam.id]);
    return Response.json({ ok: true, event_id: cam.event_id, device_id: cam.id, accepting_photos: cam.is_public });
  }
  return Response.json({ ok: false, error: "Pair this camera from Connect camera to get its own FTP login." }, { status: 401 });
}
