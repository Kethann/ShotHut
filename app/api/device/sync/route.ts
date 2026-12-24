import { randomBytes } from "node:crypto";
import { z } from "zod";
import { one } from "@/backend/database/query";
import { verifyPassword } from "@/backend/auth/password";
import { clientIp, rateLimit } from "@/backend/auth/rate-limit";
import { sha256Hex } from "@/backend/auth/secret-box";

export const runtime = "nodejs";

const Body = z.object({
  sync_code: z.string().transform((s) => s.replace(/\D/g, "")).pipe(z.string().regex(/^\d{6}$/)),
  password: z.string().trim().toLowerCase().min(6).max(40),
});

function err(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Phone bridge sign-in: the sync code + password the studio made for this camera (or the Sync QR)
 * become an upload token for the event. Signing in again on another phone moves the camera there.
 */
export async function POST(req: Request) {
  if (!(await rateLimit(`sync:${clientIp(req)}`, 10, 10 * 60_000))) return err("Too many tries. Wait a few minutes.", 429);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return err("Enter the 6-digit sync code and the password.", 400);
  const { sync_code, password } = parsed.data;
  if (!(await rateLimit(`sync:code:${sync_code}`, 10, 10 * 60_000))) return err("Too many tries. Wait a few minutes.", 429);

  const d = await one<{ id: string; event_id: string; ftp_password_hash: string; connection_type: string }>(
    `select id, event_id, ftp_password_hash, connection_type from public.paired_devices
      where sync_code = $1 and status = 'paired' and sync_expires_at > now()`,
    [sync_code],
  );
  if (!d || !(await verifyPassword(password, d.ftp_password_hash))) return err("That sync code or password isn't right, or the sync has ended.", 401);
  if (d.connection_type !== "phone_bridge") return err("This sync code is for a camera with built-in FTP. Ask the studio for a phone bridge code.", 409);

  const token = randomBytes(32).toString("base64url");
  const issued = await one<{ event_id: string; title: string; camera: string | null }>(
    `with u as (
       update public.paired_devices set access_token_hash = $2, last_seen_at = now()
        where id = $1 and status = 'paired' and sync_expires_at > now()
        returning event_id, coalesce(camera_label, camera_model) as camera)
     select u.event_id, u.camera, e.title from u join public.live_events e on e.id = u.event_id`,
    [d.id, sha256Hex(token)],
  );
  if (!issued) return err("The sync has ended. Ask the studio for a new code.", 401);
  return Response.json(
    {
      access_token: token,
      token_type: "Bearer",
      event_id: issued.event_id,
      event_title: issued.title,
      camera: issued.camera,
      upload_url: `/api/events/${issued.event_id}/photos`,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
