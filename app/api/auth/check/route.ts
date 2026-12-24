import { getSession } from "@/backend/auth/session";
import { one } from "@/backend/database/query";

export const runtime = "nodejs";

/** After sign-in: confirms the account belongs to the studio whose login page was used. */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return Response.json({ ok: false, error: "Please sign in again." }, { status: 401 });
  const home = s.profile.role === "super_admin" ? "/super-admin" : "/studio";
  const studio = new URL(req.url).searchParams.get("studio");
  if (!studio || s.profile.role === "super_admin") return Response.json({ ok: true, home });

  const t = await one<{ id: string }>("select id from public.tenants where slug = $1", [studio]);
  if (!t || t.id !== s.profile.tenant_id)
    return Response.json({ ok: false, error: "This account belongs to a different studio. Use your own studio's login link." });
  return Response.json({ ok: true, home });
}
