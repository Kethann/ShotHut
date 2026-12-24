import { randomBytes, randomInt } from "node:crypto";
import { z } from "zod";
import { jsonError } from "@/backend/auth/session";
import { pgRaised, q } from "@/backend/database/query";
import { clientIp, rateLimit } from "@/backend/auth/rate-limit";

export const runtime = "nodejs";

const Body = z.object({ camera_label: z.string().trim().max(60).optional() }).catch({});

/**
 * RFC 8628 §3.1 Device Authorization Request. A camera app calls this, shows the 6-digit
 * user_code, and polls /api/device/token while the studio enters the code on the event page.
 */
export async function POST(req: Request) {
  try {
    if (!(await rateLimit(`devcode:${clientIp(req)}`, 20, 60_000))) return Response.json({ error: "slow_down" }, { status: 429 });
    const body = Body.parse(await req.json().catch(() => ({})));
    // Free up codes whose 15-minute window has passed.
    await q("update public.paired_devices set status = 'expired' where status = 'pending' and code_expires_at <= now()");
    for (let attempt = 0; attempt < 8; attempt++) {
      const userCode = String(randomInt(0, 1_000_000)).padStart(6, "0");
      const deviceCode = randomBytes(32).toString("base64url");
      try {
        await q("insert into public.paired_devices (device_code, user_code, camera_label) values ($1, $2, $3)", [
          deviceCode,
          userCode,
          body.camera_label || null,
        ]);
        const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
        return Response.json(
          {
            device_code: deviceCode,
            user_code: userCode,
            verification_uri: `${origin}/studio/events`,
            expires_in: 900,
            interval: 5,
          },
          { headers: { "Cache-Control": "no-store" } },
        );
      } catch (e) {
        if (!pgRaised(e, "paired_devices_pending_code_idx") && !pgRaised(e, "duplicate key")) throw e;
      }
    }
    return Response.json({ error: "temporarily_unavailable" }, { status: 503 });
  } catch (e) {
    return jsonError(e);
  }
}
