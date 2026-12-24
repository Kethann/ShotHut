"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { HttpError, requireSuperAdmin } from "@/backend/auth/session";
import { customLabel, customSpecError, formatGb, GB, CURRENT_PLANS, isEventPass } from "@/shared/billing";
import { DEFAULT_BRANDING, normaliseBranding, THEME_PRESETS } from "@/shared/branding";
import { IS_LOCAL } from "@/shared/config";
import { one, pgRaised, q, tx } from "@/backend/database/query";
import { createCustomPlan, freezePlan, lockPlanCatalog, planForSale } from "@/backend/billing/plan-versions";
import { schedulePlan } from "@/backend/billing/plan-scheduling";
import { reloadPlanCatalog, termSettings } from "@/backend/billing/plans";
import { hashPassword } from "@/backend/auth/password";
import { setUserPassword } from "@/backend/auth/account";
import { assertCustomDomainAllowed } from "@/backend/billing/plan-gates";
import { storage } from "@/backend/storage/storage";
import { invalidateBrandCache } from "@/backend/auth/tenant-host";
import type { BrandingConfig, FeatureFlags, Tenant } from "@/shared/types";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof HttpError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Please check the form." };
    if (pgRaised(e, "tenants_slug_key")) return { ok: false, error: "That subdomain is already taken." };
    if (pgRaised(e, "tenants_custom_domain_key")) return { ok: false, error: "That custom domain is used by another studio." };
    if (pgRaised(e, "users_email_key") || pgRaised(e, "already been registered")) return { ok: false, error: "A login with this email already exists." };
    console.error(e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const uuid = z.string().uuid();
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colour must look like #FF4F8B");
const domain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Enter a domain like albums.studio.com")
  .optional()
  .nullable()
  .or(z.literal(""))
  .transform((v) => v || null);
const flagsSchema = z.object({
  enable_3d_shaders: z.boolean(),
  enable_360_webxr: z.boolean(),
  enable_cta_analytics: z.boolean(),
  enable_sub_clients: z.boolean(),
});

async function tenantOrThrow(id: string): Promise<Tenant> {
  const t = await one<Tenant>("select * from public.tenants where id = $1", [uuid.parse(id)]);
  if (!t) throw new HttpError(404, "Partner not found.");
  return t;
}

// ---------- One-click provisioning ----------
const Provision = z.object({
  studio_name: z.string().trim().min(2, "Studio name is required").max(120),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/, "Subdomain: 3–48 lowercase letters, numbers or dashes"),
  category: z.enum(["wedding_studio", "album_lab", "commercial_printer"]),
  owner_name: z.string().trim().min(2, "Owner name is required").max(120),
  owner_email: z.string().trim().toLowerCase().email("Enter a valid email"),
  owner_phone: z.string().trim().max(30).optional().default(""),
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
  slab_id: z.string(),
  /** Years the plan is bought for; custom plans need at least the custom minimum. */
  years: z.number().int().min(1).max(10).default(1),
  /** Set when slab_id is "custom". */
  custom: z.object({ gb: z.number().int(), cameras: z.number().int(), arAlbumsPerYear: z.number().int().nullable(), teamLogins: z.number().int(), live: z.boolean().optional(), selfie: z.boolean().optional(), aiSort: z.boolean().optional() }).nullable().optional(),
  amount_inr: z.number().min(0),
  gateway: z.enum(["razorpay", "upi_manual", "bank_transfer"]),
  payment_ref: z.string().trim().max(100).optional().default(""),
  custom_domain: domain,
  primary_color: hex,
  theme_preset: z.enum(["plum_gold", "ruby_gold", "luxury_dark", "clean_light", "royal_editorial", "modern_print"]),
  whatsapp: z.string().trim().max(30).optional().default(""),
  flags: flagsSchema,
});
export type ProvisionInput = z.input<typeof Provision>;

export async function provisionTenant(input: ProvisionInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const d = Provision.parse(input);
    const terms = await termSettings();
    const custom = d.slab_id === "custom" ? (d.custom ?? null) : null;
    if (d.slab_id === "custom") {
      if (!custom) throw new HttpError(400, "Choose what the custom plan includes.");
      const bad = customSpecError(custom);
      if (bad) throw new HttpError(400, bad);
      if (d.years < terms.customMinYears || d.years > terms.maxYears) throw new HttpError(400, `Custom plans run for ${terms.customMinYears} to ${terms.maxYears} years.`);
    } else {
      const slab = CURRENT_PLANS.find((s) => s.id === d.slab_id);
      if (!slab) throw new HttpError(400, "Pick a plan.");
      if (d.years > terms.maxYears) throw new HttpError(400, `Choose 1 to ${terms.maxYears} years.`);
      if (isEventPass(slab) && d.years !== 1) throw new HttpError(400, "An event pass covers one event: choose 1.");
      assertCustomDomainAllowed(slab.id, d.custom_domain);
    }
    if (d.custom_domain) throw new HttpError(400, "Own domains aren't available. Studios use their ShotHut address.");

    // 1) Login (cloud: Supabase Auth; local: auth.users inside the same transaction below)
    let cloudUserId: string | null = null;
    if (!IS_LOCAL) {
      const { supabaseAdmin } = await import("@/backend/auth/supabase");
      const { data, error } = await supabaseAdmin().auth.admin.createUser({ email: d.owner_email, password: d.password, email_confirm: true });
      if (error || !data.user) throw new HttpError(400, error?.message ?? "Could not create the login.");
      cloudUserId = data.user.id;
    }

    try {
      const id = await tx(async (t) => {
        await lockPlanCatalog(t);
        // A custom plan is priced by the admin's amount; its yearly price is stored for renewals and reports.
        const slab = custom
          ? { label: customLabel(custom), baseGb: custom.gb, cycle: "12_months" as const }
          : await planForSale(t, d.slab_id);
        const versionId = custom ? await createCustomPlan(t, custom, d.amount_inr / d.years) : await freezePlan(t, d.slab_id);
        let userId = cloudUserId;
        if (!userId) {
          const [u] = await t<{ id: string }>("insert into auth.users (email, encrypted_password) values ($1, $2) returning id", [d.owner_email, await hashPassword(d.password)]);
          userId = u!.id;
        }
        const branding: BrandingConfig = {
          ...DEFAULT_BRANDING,
          portal_title: d.studio_name,
          primary_color: d.primary_color,
          accent_color: THEME_PRESETS.find((p) => p.id === d.theme_preset)?.accent ?? DEFAULT_BRANDING.accent_color,
          theme_preset: d.theme_preset,
          support_whatsapp: d.whatsapp || null,
        };
        const [tenant] = await t<{ id: string }>(
          `insert into public.tenants (name, slug, custom_domain, primary_color, whatsapp_number, category, plan_tier, billing_cycle,
             subscription_end, feature_flags, branding_config)
           values ($1, $2, $3, $4, $5, $6::public.tenant_category, 'founding_common', $7::public.billing_cycle, now(), $8::jsonb, $9::jsonb)
           returning id`,
          [d.studio_name, d.slug, d.custom_domain, d.primary_color, d.whatsapp || null, d.category, slab.cycle, JSON.stringify(d.flags), JSON.stringify(branding)],
        );
        await t(
          "insert into public.profiles (id, role, tenant_id, full_name, email, phone) values ($1, 'creator_admin', $2, $3, $4, $5)",
          [userId, tenant!.id, d.owner_name, d.owner_email, d.owner_phone || null],
        );
        await t(
          `select public.apply_billing_change($1::uuid, 'initial_plan_activation', $2::bigint, $3::numeric,
             $4::public.payment_gateway, $5::text, $6::text, $7::uuid, $8::public.billing_cycle, $9::text, null, $10::int)`,
          [tenant!.id, slab.baseGb * GB, d.amount_inr, d.gateway, d.payment_ref || null,
            `${slab.label} activation · ${d.years} year${d.years === 1 ? "" : "s"}`, admin.userId, slab.cycle, versionId, d.years],
        );
        return tenant!.id;
      });
      await reloadPlanCatalog();
      revalidatePath("/super-admin");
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

// ---------- Billing quick actions ----------
const Allot = z.object({
  tenant_id: uuid,
  /** paid = extra storage they paid for (renews with plan) · free = bonus · remove = take storage back */
  mode: z.enum(["paid", "free", "remove"]),
  gb: z.number().positive("Enter how many GB").max(100000),
  amount_inr: z.number().min(0),
  gateway: z.enum(["razorpay", "upi_manual", "bank_transfer"]).nullable(),
  payment_ref: z.string().trim().max(100).optional().default(""),
  notes: z.string().trim().max(300).optional().default(""),
});
export type AllotInput = z.input<typeof Allot>;

export async function adminAllotStorage(input: AllotInput): Promise<ActionResult> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const d = Allot.parse(input);
    const t = await tenantOrThrow(d.tenant_id);
    const bytes = Math.round(d.gb * GB);
    let event: "storage_credit_recharge" | "admin_storage_adjustment" = "admin_storage_adjustment";
    let delta = bytes;
    if (d.mode === "paid") event = "storage_credit_recharge";
    else if (d.mode === "remove") {
      const removable = Math.max(0, t.bonus_storage_bytes) + t.addon_storage_bytes;
      if (bytes > removable) throw new HttpError(400, `Only ${formatGb(removable)} GB of extra/bonus storage can be removed. Change the plan to go lower.`);
      delta = -bytes;
    }
    const r = await one<{ r: { duplicate: boolean } }>(
      `select public.apply_billing_change($1::uuid, $2::public.ledger_event, $3::bigint, $4::numeric,
         $5::public.payment_gateway, $6::text, $7::text, $8::uuid, null, null, null) as r`,
      [t.id, event, delta, d.mode === "paid" ? d.amount_inr : 0, d.mode === "paid" ? d.gateway : null, d.mode === "paid" ? d.payment_ref || null : null, d.notes || null, admin.userId],
    );
    if (r?.r.duplicate) throw new HttpError(409, "This payment reference was already recorded.");
    revalidatePath(`/super-admin/tenants/${d.tenant_id}`);
    revalidatePath("/super-admin");
    return undefined;
  });
}

const PlanChange = z.object({
  tenant_id: uuid,
  kind: z.enum(["renew", "upgrade"]),
  slab_id: z.string().min(1).max(40),
  keep_addon_gb: z.number().int().min(0).max(100000).optional().default(0),
  amount_inr: z.number().min(0),
  gateway: z.enum(["razorpay", "upi_manual", "bank_transfer"]),
  payment_ref: z.string().trim().max(100).optional().default(""),
  years: z.number().int().min(1).max(10).optional().default(1),
});
export type PlanChangeInput = z.input<typeof PlanChange>;

/** Active subscriptions schedule the next plan; expired subscriptions can record a renewal. */
export async function adminChangePlan(input: PlanChangeInput): Promise<ActionResult> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const d = PlanChange.parse(input);
    const tenant = await tenantOrThrow(d.tenant_id);
    if (new Date(tenant.subscription_end).getTime() > Date.now()) {
      await schedulePlan(tenant.id, d.slab_id);
    } else {
      await tx(async (query) => {
        await lockPlanCatalog(query);
        const slab = await planForSale(query, d.slab_id);
        const terms = await termSettings();
        if (d.years > terms.maxYears) throw new HttpError(400, `Choose 1 to ${terms.maxYears} years.`);
        if (isEventPass(slab) && d.years !== 1) throw new HttpError(400, "An event pass covers one event: choose 1.");
        const [fresh] = await query<Tenant>("select * from public.tenants where id = $1 for update", [tenant.id]);
        if (!fresh || new Date(fresh.subscription_end).getTime() > Date.now()) throw new HttpError(409, "This plan has already been renewed. Refresh to schedule another change.");
        const owned = Math.floor(fresh.addon_storage_bytes / GB);
        const keep = d.keep_addon_gb >= owned ? fresh.addon_storage_bytes : d.keep_addon_gb * GB;
        const version = await freezePlan(query, slab.id);
        const [row] = await query<{ r: { duplicate: boolean } }>(
          `select public.apply_billing_change($1::uuid, 'plan_renewal', $2::bigint, $3::numeric,
            $4::public.payment_gateway, $5::text, $6::text, $7::uuid, $8::public.billing_cycle, $9::text, $10::bigint, $11::int) as r`,
          [tenant.id, slab.baseGb * GB, d.amount_inr, d.gateway, d.payment_ref || null,
            `${slab.label} renewal · ${d.years} year${d.years === 1 ? "" : "s"}`, admin.userId, slab.cycle, version, keep, d.years],
        );
        if (row?.r.duplicate) throw new HttpError(409, "This payment reference was already recorded.");
      });
      await reloadPlanCatalog();
    }
    revalidatePath(`/super-admin/tenants/${tenant.id}`);
    revalidatePath("/super-admin");
    revalidatePath("/studio/wallet");
    return undefined;
  });
}

export async function setUploadsLocked(tenantId: string, locked: boolean): Promise<ActionResult> {
  return run(async () => {
    await requireSuperAdmin();
    const t = await tenantOrThrow(tenantId);
    await q("update public.tenants set uploads_locked = $2 where id = $1", [t.id, locked]);
    revalidatePath(`/super-admin/tenants/${t.id}`);
    revalidatePath("/super-admin");
    return undefined;
  });
}

/** Sets a new temporary password for anyone in a studio's team, e.g. an owner who forgot theirs. */
export async function adminResetMemberPassword(tenantId: string, profileId: string, newPassword: string): Promise<ActionResult> {
  return run(async () => {
    await requireSuperAdmin();
    const t = await tenantOrThrow(tenantId);
    const m = await one<{ id: string }>("select id from public.profiles where id = $1 and tenant_id = $2", [z.string().uuid().parse(profileId), t.id]);
    if (!m) throw new HttpError(404, "Team member not found.");
    await setUserPassword(m.id, newPassword);
    return undefined;
  });
}

/** Extends a studio's plan by some days (default 30), e.g. while a renewal payment clears. Logged in the ledger. */
export async function adminExtendPlan(tenantId: string, days = 30): Promise<ActionResult<{ subscription_end: string }>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const n = z.number().int().min(1, "At least 1 day.").max(366, "At most 366 days.").parse(days);
    const t = await tenantOrThrow(tenantId);
    const r = await one<{ r: { subscription_end: string } }>("select public.admin_extend_plan($1::uuid, $2::int, $3::uuid, null) as r", [t.id, n, admin.userId]);
    invalidateBrandCache();
    revalidatePath(`/super-admin/tenants/${t.id}`);
    revalidatePath("/super-admin");
    return { subscription_end: r!.r.subscription_end };
  });
}

/** Suspension takes the studio's albums offline; lifting it restores the computed status. */
export async function setSuspended(tenantId: string, suspended: boolean): Promise<ActionResult> {
  return run(async () => {
    await requireSuperAdmin();
    const t = await tenantOrThrow(tenantId);
    if (suspended) await q("update public.tenants set status = 'suspended' where id = $1", [t.id]);
    else
      await q(
        `update public.tenants set status = case when subscription_end <= now() then 'expired'::public.tenant_status
           when storage_used_bytes >= storage_limit_bytes then 'quota_locked'::public.tenant_status else 'active'::public.tenant_status end
         where id = $1`,
        [t.id],
      );
    invalidateBrandCache();
    revalidatePath(`/super-admin/tenants/${t.id}`);
    revalidatePath("/super-admin");
    return undefined;
  });
}

// ---------- Login & UI customizer ----------
const Customize = z.object({
  tenant_id: uuid,
  branding: z.object({
    portal_title: z.string().trim().min(1, "Portal title is required").max(80),
    login_heading: z.string().trim().min(1).max(80),
    login_subtext: z.string().trim().max(200),
    login_banner_url: z.string().trim().max(500).nullable(),
    logo_url: z.string().trim().max(500).nullable(),
    primary_color: hex,
    accent_color: hex,
    theme_preset: z.enum(["plum_gold", "ruby_gold", "luxury_dark", "clean_light", "royal_editorial", "modern_print"]),
    support_whatsapp: z.string().trim().max(30).nullable(),
  }),
  custom_domain: domain,
  website_url: z.string().trim().max(200).optional().nullable().transform((v) => (v ? (/^https?:\/\//i.test(v) ? v : `https://${v}`) : null)).refine((v) => v === null || /^https?:\/\/[^\s.]+\.[^\s]+$/.test(v), "Enter a website like www.yourstudio.com"),
  feature_flags: flagsSchema,
});
export type CustomizeInput = z.input<typeof Customize>;

export async function saveCustomization(input: CustomizeInput): Promise<ActionResult> {
  return run(async () => {
    await requireSuperAdmin();
    const d = Customize.parse(input);
    const t = await tenantOrThrow(d.tenant_id);
    assertCustomDomainAllowed(t.plan_slab_id, d.custom_domain);
    const b = normaliseBranding({ ...d.branding, support_whatsapp: d.branding.support_whatsapp || null }, t.name);
    for (const u of [b.logo_url, b.login_banner_url]) {
      if (u && !/^(https:\/\/|\/api\/local-media\/file\/)/.test(u)) throw new HttpError(400, "Images must be uploaded or use an https:// link.");
    }
    // Columns mirror the config so every existing read path stays consistent.
    await q(
      `update public.tenants set branding_config = $2::jsonb, custom_domain = $3, logo_url = $4, primary_color = $5,
         feature_flags = $6::jsonb, website_url = $7 where id = $1`,
      [t.id, JSON.stringify(b), d.custom_domain, b.logo_url, b.primary_color, JSON.stringify(d.feature_flags), d.website_url ?? null],
    );
    invalidateBrandCache();
    revalidatePath(`/super-admin/tenants/${t.id}`);
    revalidatePath(`/super-admin/tenants/${t.id}/customize`);
    return undefined;
  });
}

/** Logo / login banner upload → normalised WebP in the tenant's branding folder. */
export async function uploadBrandingImage(form: FormData): Promise<ActionResult<{ url: string }>> {
  return run(async () => {
    await requireSuperAdmin();
    const tenantId = uuid.parse(form.get("tenant_id"));
    const kind = z.enum(["logo", "banner"]).parse(form.get("kind"));
    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Choose an image.");
    if (file.size > 8 * 1024 * 1024) throw new HttpError(413, "Image must be under 8 MB.");
    await tenantOrThrow(tenantId);
    const sharp = (await import("sharp")).default;
    const input = Buffer.from(await file.arrayBuffer());
    const img = sharp(input, { failOn: "error" }).rotate();
    const out =
      kind === "logo"
        ? await img.resize(512, 512, { fit: "cover" }).webp({ quality: 90 }).toBuffer()
        : await img.resize({ width: 1920, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    const key = `tenants/${tenantId}/branding/${crypto.randomUUID()}.webp`;
    const store = await storage();
    await store.putObject(key, out, "image/webp");
    return { url: store.publicUrl(key) };
  }).catch(() => ({ ok: false as const, error: "That file isn't a valid image." }));
}

export async function updateFlags(tenantId: string, flags: FeatureFlags): Promise<ActionResult> {
  return run(async () => {
    await requireSuperAdmin();
    const t = await tenantOrThrow(tenantId);
    await q("update public.tenants set feature_flags = $2::jsonb where id = $1", [t.id, JSON.stringify(flagsSchema.parse(flags))]);
    revalidatePath(`/super-admin/tenants/${t.id}`);
    return undefined;
  });
}
