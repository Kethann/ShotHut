import "server-only";
import { slabById } from "@/shared/billing";
import { syncPlanCatalog, reloadPlanCatalog } from "@/backend/billing/plans";
import { cookies } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { IS_LOCAL } from "@/shared/config";
import { one } from "@/backend/database/query";
import { localSecret, SESSION_COOKIE, verifyToken } from "@/backend/auth/session-token";
import type { Profile, Tenant } from "@/shared/types";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface Session {
  userId: string;
  email: string | null;
  profile: Profile;
}

async function currentUserId(): Promise<{ id: string; email: string | null } | null> {
  if (IS_LOCAL) {
    const store = await cookies();
    const payload = await verifyToken<{ sub: string; email: string; exp: number }>(store.get(SESSION_COOKIE)?.value, localSecret());
    return payload ? { id: payload.sub, email: payload.email } : null;
  }
  const { supabaseServer } = await import("@/backend/auth/supabase");
  const { data } = await (await supabaseServer()).auth.getUser();
  return data.user ? { id: data.user.id, email: data.user.email ?? null } : null;
}

/**
 * Cached for the length of one request: a page, its layout and the components inside it all share
 * a single sign-in check and profile lookup instead of each making its own trip to Supabase.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const user = await currentUserId();
  if (!user) return null;
  const profile = await one<Profile>("select * from public.profiles where id = $1", [user.id]);
  if (!profile) return null;
  return { userId: user.id, email: user.email ?? profile.email, profile };
});

export async function loadTenant(id: string | null): Promise<Tenant | null> {
  if (!id) return null;
  const tenant = await one<Tenant>("select * from public.tenants where id = $1", [id]);
  if (tenant?.plan_slab_id && !slabById(tenant.plan_slab_id)) await reloadPlanCatalog();
  return tenant;
}

/** Pages: redirect when not allowed. */
export async function requireSuperAdminPage(): Promise<Session> {
  const [s] = await Promise.all([getSession(), syncPlanCatalog()]);
  if (!s) redirect("/login?next=/super-admin");
  if (s.profile.role !== "super_admin") redirect("/studio");
  return s;
}

export async function requireCreatorPage(): Promise<Session & { tenant: Tenant }> {
  const [s] = await Promise.all([getSession(), syncPlanCatalog()]);
  if (!s) redirect("/login?next=/studio");
  if (s.profile.role === "super_admin") redirect("/super-admin");
  const tenant = await loadTenant(s.profile.tenant_id);
  if (!tenant) redirect("/login?error=no-workspace");
  return { ...s, tenant };
}

/** Route handlers / server actions: throw HttpError. */
export async function requireCreator(): Promise<Session & { tenant: Tenant }> {
  const [s] = await Promise.all([getSession(), syncPlanCatalog()]);
  if (!s) throw new HttpError(401, "Please sign in again.");
  if (s.profile.role === "super_admin" || !s.profile.tenant_id) throw new HttpError(403, "Studio account required.");
  const tenant = await loadTenant(s.profile.tenant_id);
  if (!tenant) throw new HttpError(403, "Workspace not found.");
  return { ...s, tenant };
}

export async function requireSuperAdmin(): Promise<Session> {
  const [s] = await Promise.all([getSession(), syncPlanCatalog()]);
  if (!s) throw new HttpError(401, "Please sign in again.");
  if (s.profile.role !== "super_admin") throw new HttpError(403, "Super admin only.");
  return s;
}

/** Human-readable reason new uploads/projects are blocked, or null when allowed. */
export function writeBlockReason(t: Tenant): string | null {
  if (t.status === "suspended") return "Your workspace is suspended. Please contact support.";
  if (new Date(t.subscription_end).getTime() <= Date.now())
    return "Your plan has expired. Renew to upload again. Your published albums stay live.";
  if (t.storage_used_bytes >= t.storage_limit_bytes)
    return "Storage is full. Recharge to keep uploading. Your published albums stay live.";
  return null;
}

export function jsonError(e: unknown): Response {
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  if (e instanceof ZodError) return Response.json({ error: e.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  if (e instanceof SyntaxError) return Response.json({ error: "Invalid request body." }, { status: 400 });
  console.error(e);
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}
