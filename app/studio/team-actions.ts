"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { HttpError, requireCreator } from "@/backend/auth/session";
import { IS_LOCAL } from "@/shared/config";
import { one, pgRaised, q, tx } from "@/backend/database/query";
import { NewPassword, setUserPassword } from "@/backend/auth/account";
import { hashPassword } from "@/backend/auth/password";
import { entitlements, planName } from "@/shared/billing";
import type { ActionResult } from "./actions";


async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof HttpError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Please check the form." };
    if (pgRaised(e, "duplicate key") || pgRaised(e, "already been registered") || pgRaised(e, "already registered"))
      return { ok: false, error: "That email already has an account." };
    console.error(e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

async function requireOwner() {
  const s = await requireCreator();
  if (s.profile.role !== "creator_admin") throw new HttpError(403, "Only the studio owner can manage the team.");
  return s;
}

const role = z.enum(["creator_admin", "creator_editor"]);
const password = NewPassword;

const Member = z.object({
  full_name: z.string().trim().min(2, "Enter their name").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  phone: z.string().trim().max(30).optional().default(""),
  role,
  password,
});
export type MemberInput = z.input<typeof Member>;

/** Owner adds an editor (or a co-owner) who signs in on the studio's own login page. */
export async function addTeamMember(input: MemberInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const { tenant } = await requireOwner();
    const d = Member.parse(input);
    // Logins are limited by the plan (owner included). Checked here for a quick answer, and again under a lock below.
    const limit = entitlements(tenant.plan_slab_id).teamLogins;
    const full = `Your ${planName(tenant.plan_slab_id)} includes ${limit} login${limit === 1 ? "" : "s"}. Remove someone or move to a bigger plan to add more.`;
    const count = await one<{ n: number }>("select count(*)::int as n from public.profiles where tenant_id = $1", [tenant.id]);
    if ((count?.n ?? 0) >= limit) throw new HttpError(400, full);

    let cloudUserId: string | null = null;
    if (!IS_LOCAL) {
      const { supabaseAdmin } = await import("@/backend/auth/supabase");
      const { data, error } = await supabaseAdmin().auth.admin.createUser({ email: d.email, password: d.password, email_confirm: true });
      if (error || !data.user) throw new HttpError(400, error?.message?.includes("registered") ? "That email already has an account." : (error?.message ?? "Could not create the login."));
      cloudUserId = data.user.id;
    }
    try {
      const id = await tx(async (t) => {
        // Two owners adding people at the same moment can't both take the last login.
        await t("select id from public.tenants where id = $1 for update", [tenant.id]);
        const [now] = await t<{ n: number }>("select count(*)::int as n from public.profiles where tenant_id = $1", [tenant.id]);
        if ((now?.n ?? 0) >= limit) throw new HttpError(400, full);
        let uid = cloudUserId;
        if (!uid) {
          const [u] = await t<{ id: string }>("insert into auth.users (email, encrypted_password) values ($1, $2) returning id", [d.email, await hashPassword(d.password)]);
          uid = u!.id;
        }
        await t("insert into public.profiles (id, role, tenant_id, full_name, email, phone) values ($1, $2::public.user_role, $3, $4, $5, $6)", [
          uid,
          d.role,
          tenant.id,
          d.full_name,
          d.email,
          d.phone || null,
        ]);
        return uid;
      });
      revalidatePath("/studio/settings");
      return { id };
    } catch (e) {
      if (cloudUserId) {
        const { supabaseAdmin } = await import("@/backend/auth/supabase");
        await supabaseAdmin().auth.admin.deleteUser(cloudUserId).catch(() => undefined);
      }
      throw e;
    }
  });
}

async function memberOf(tenantId: string, id: string) {
  const m = await one<{ id: string; role: string }>("select id, role from public.profiles where id = $1 and tenant_id = $2", [z.string().uuid().parse(id), tenantId]);
  if (!m) throw new HttpError(404, "Team member not found.");
  return m;
}

async function ownerCount(tenantId: string) {
  return (await one<{ n: number }>("select count(*)::int as n from public.profiles where tenant_id = $1 and role = 'creator_admin'", [tenantId]))?.n ?? 0;
}

export async function setTeamRole(memberId: string, newRole: "creator_admin" | "creator_editor"): Promise<ActionResult> {
  return run(async () => {
    const { tenant, userId } = await requireOwner();
    const m = await memberOf(tenant.id, memberId);
    const r = role.parse(newRole);
    if (m.id === userId && r !== "creator_admin") throw new HttpError(400, "You can't remove your own owner access. Ask another owner.");
    if (m.role === "creator_admin" && r !== "creator_admin" && (await ownerCount(tenant.id)) <= 1) throw new HttpError(400, "A studio needs at least one owner.");
    await q("update public.profiles set role = $2::public.user_role where id = $1", [m.id, r]);
    revalidatePath("/studio/settings");
    return undefined;
  });
}

/** Sets a new temporary password (the owner shares it with the member). */
export async function resetTeamPassword(memberId: string, newPassword: string): Promise<ActionResult> {
  return run(async () => {
    const { tenant } = await requireOwner();
    const m = await memberOf(tenant.id, memberId);
    await setUserPassword(m.id, newPassword);
    return undefined;
  });
}

/** Removes the member's login entirely. Their uploads stay with the studio. */
export async function removeTeamMember(memberId: string): Promise<ActionResult> {
  return run(async () => {
    const { tenant, userId } = await requireOwner();
    const m = await memberOf(tenant.id, memberId);
    if (m.id === userId) throw new HttpError(400, "You can't remove yourself.");
    if (m.role === "creator_admin" && (await ownerCount(tenant.id)) <= 1) throw new HttpError(400, "A studio needs at least one owner.");
    if (IS_LOCAL) await q("delete from auth.users where id = $1", [m.id]); // cascades to the profile
    else {
      const { supabaseAdmin } = await import("@/backend/auth/supabase");
      const { error } = await supabaseAdmin().auth.admin.deleteUser(m.id);
      if (error) throw new HttpError(400, error.message);
    }
    revalidatePath("/studio/settings");
    return undefined;
  });
}
