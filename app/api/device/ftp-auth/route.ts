import { z } from "zod";
import { isBridge } from "@/lib/live";
import { one } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

const Body = z.object({ username: z.string().max(80), password: z.string().max(200) });

/**
 * Used only by workers/ftp-bridge.ts to check a camera's FTP login. Two kinds of login:
 *  - a camera's own sync login (Connect Camera wizard): photos are credited to that camera
 *  - the event's shared login (older set-up): photos are credited to the event only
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
  const ev = await one<{ id: string; ftp_password_hash: string; is_public: boolean }>(
    "select id, ftp_password_hash, public.live_event_is_public(id) as is_public from public.live_events where ftp_username = $1",
    [username],
  );
  if (!ev || !(await verifyPassword(parsed.data.password, ev.ftp_password_hash))) return Response.json({ ok: false }, { status: 401 });
  return Response.json({ ok: true, event_id: ev.id, accepting_photos: ev.is_public });
}
