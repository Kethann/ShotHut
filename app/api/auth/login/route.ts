import { cookies } from "next/headers";
import { z } from "zod";
import { IS_LOCAL } from "@/shared/config";
import { one } from "@/backend/database/query";
import { verifyPassword } from "@/backend/auth/password";
import { clientIp, rateLimit } from "@/backend/auth/rate-limit";
import { localSecret, SESSION_COOKIE, SESSION_TTL_S, signToken } from "@/backend/auth/session-token";

export const runtime = "nodejs";

const Body = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200), remember: z.boolean().default(false) });

/** Local mode only. Cloud mode signs in with Supabase Auth in the browser. */
export async function POST(req: Request) {
  if (!IS_LOCAL) return new Response("Not found", { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter a valid email and password." }, { status: 400 });
  const ip = clientIp(req);
  if (!(await rateLimit(`login:${ip}:${parsed.data.email.toLowerCase()}`, 10, 10 * 60_000)) || !(await rateLimit(`login-ip:${ip}`, 40, 10 * 60_000)))
    return Response.json({ error: "Too many attempts. Wait 10 minutes and try again." }, { status: 429 });

  const user = await one<{ id: string; email: string; encrypted_password: string; role: string }>(
    `select u.id, u.email, u.encrypted_password, p.role from auth.users u join public.profiles p on p.id = u.id
      where lower(u.email) = lower($1)`,
    [parsed.data.email],
  );
  if (!user || !(await verifyPassword(parsed.data.password, user.encrypted_password)))
    return Response.json({ error: "Wrong email or password." }, { status: 401 });

  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_S;
  const token = await signToken({ sub: user.id, email: user.email, exp }, localSecret());
  // Secure on https (incl. behind a proxy); plain http stays usable for phones testing on the LAN.
  const https = (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "")) === "https";
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", ...(parsed.data.remember ? { maxAge: SESSION_TTL_S } : {}), secure: https });
  return Response.json({ ok: true });
}
