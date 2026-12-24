"use server";
import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { HttpError, requireSuperAdmin } from "@/backend/auth/session";
import { builtInPlan, formatInr, r2YearlyCostInr, GST_RATE, storageMargin, type TermSettings } from "@/shared/billing";
import { q, tx } from "@/backend/database/query";
import { freezePlan, lockPlanCatalog } from "@/backend/billing/plan-versions";
import { reloadPlanCatalog, termSettings, type PublicPricing } from "@/backend/billing/plans";

export type PlanActionResult = { ok: true } | { ok: false; error: string };

async function run(fn: () => Promise<void>): Promise<PlanActionResult> {
  try {
    await fn();
    // Prices and limits show in the studio app, the partner screens and the public pricing page.
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    if (e instanceof HttpError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Please check the form." };
    console.error(e);
    return { ok: false, error: "Could not save. Please try again." };
  }
}

const PlanInput = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/, "Unknown plan."),
  label: z.string().trim().min(1, "Give the plan a name.").max(60, "Keep the name under 60 characters."),
  priceInr: z.number().int("Price must be whole rupees.").min(1, "Price must be at least ₹1.").max(10_000_000),
  baseGb: z.number().int("Storage must be whole GB.").min(1, "Storage must be at least 1 GB.").max(1_000_000),
  cameras: z.number().int().min(0).max(100, "At most 100 cameras."),
  arAlbumsPerYear: z.number().int().min(0).max(100_000).nullable(),
  // Own domains and own apps aren't offered: always saved as off, whatever is sent.
  customDomain: z.boolean().optional().transform(() => false),
  whiteLabelPwa: z.boolean().optional().transform(() => false),
  teamLogins: z.number().int("Team logins must be a whole number.").min(1, "Allow at least 1 login (the owner).").max(500, "At most 500 logins.").default(25),
  bestFor: z.string().trim().max(160, "Keep the description under 160 characters."),
  active: z.boolean(),
  months: z.union([z.literal(3), z.literal(6), z.literal(12)]).default(12),
  mode: z.enum(["all_in_one", "live_only", "ar_only"]).default("all_in_one"),
});
export type PlanInput = z.input<typeof PlanInput>;

async function persistPlan(input: PlanInput, creating = false) {
    const admin = await requireSuperAdmin();
    const d = PlanInput.parse(input);
    if (d.mode === "ar_only") d.cameras = 0;
    if (d.mode === "live_only") d.arAlbumsPerYear = 0;
    if (storageMargin(d.priceInr, d.baseGb, d.months) < 1) {
      const floor = Math.ceil(r2YearlyCostInr(d.baseGb) * (d.months / 12) * (1 + GST_RATE));
      throw new HttpError(400, `At ${d.baseGb} GB this plan costs more to store than it earns. Charge at least ${formatInr(floor)}, or give less storage.`);
    }
    await tx(async (query) => {
      await lockPlanCatalog(query);
      if (!creating) {
        const [existing] = await query("select slab_id from public.plan_settings where slab_id = $1 and not is_frozen and not is_deleted", [d.id]);
        if (!existing) throw new HttpError(404, "Plan not found.");
        const version = await freezePlan(query, d.id);
        // Repoint existing subscribers to the unchanged version. No money or storage is touched.
        await query("update public.tenants set plan_slab_id = $2 where plan_slab_id = $1", [d.id, version]);
      }
      if (!d.active) {
        const [other] = await query("select slab_id from public.plan_settings where slab_id <> $1 and is_active and not is_frozen and not is_deleted limit 1", [d.id]);
        if (!other) throw new HttpError(400, "Keep at least one plan on sale.");
      }
      await query(
      `insert into public.plan_settings
         (slab_id, label, price_inr, base_gb, cameras, ar_albums_per_year, custom_domain, white_label, best_for, is_active, updated_at, updated_by, months, mode, team_logins)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now(), $11,$12,$13,$14)
       on conflict (slab_id) do update set
         label = excluded.label, price_inr = excluded.price_inr, base_gb = excluded.base_gb, cameras = excluded.cameras,
         ar_albums_per_year = excluded.ar_albums_per_year, custom_domain = excluded.custom_domain,
         white_label = excluded.white_label, best_for = excluded.best_for, is_active = excluded.is_active,
         updated_at = now(), updated_by = excluded.updated_by, months = excluded.months, mode = excluded.mode,
         team_logins = excluded.team_logins`,
      [d.id, d.label, d.priceInr, d.baseGb, d.cameras, d.arAlbumsPerYear, d.customDomain, d.whiteLabelPwa, d.bestFor, d.active, admin.profile.id, d.months, d.mode, d.teamLogins],
    );
    });
    await reloadPlanCatalog();
}

export async function savePlan(input: PlanInput): Promise<PlanActionResult> {
  return run(() => persistPlan(input));
}

export async function createPlan(input: Omit<PlanInput, "id">): Promise<PlanActionResult> {
  return run(() => persistPlan({ ...input, id: `custom_${randomUUID().replace(/-/g, "")}` }, true));
}

export async function deletePlan(id: string): Promise<PlanActionResult> {
  return run(async () => {
    await requireSuperAdmin();
    await tx(async (query) => {
      await lockPlanCatalog(query);
      const [other] = await query("select slab_id from public.plan_settings where slab_id <> $1 and is_active and not is_frozen and not is_deleted limit 1", [id]);
      if (!other) throw new HttpError(400, "Keep at least one plan on sale.");
      const rows = await query("update public.plan_settings set is_active = false, is_deleted = true, updated_at = now() where slab_id = $1 and not is_frozen returning slab_id", [id]);
      if (!rows.length) throw new HttpError(404, "Plan not found.");
    });
    await reloadPlanCatalog();
  });
}

/** Back to the built-in values. Refused if that would take the last plan off sale (it never does: built-ins are on sale). */
export async function resetPlan(id: string): Promise<PlanActionResult> {
  return run(async () => {
    const plan = builtInPlan(id);
    if (!plan) throw new HttpError(400, "This custom plan has no built-in defaults.");
    await persistPlan({ ...plan, months: plan.months as 3 | 6 | 12, active: !plan.legacy });
  });
}

const DiscountInput = z
  .object({
    label: z.string().trim().min(1, "Name the offer, e.g. Diwali offer.").max(60, "Keep the name under 60 characters."),
    kind: z.enum(["percent", "amount"]),
    value: z.number().positive("Enter how much off."),
    appliesTo: z.enum(["plans", "storage", "all"]),
    tenantId: z.string().uuid().nullable(),
    endsAt: z.string().datetime({ offset: true }).nullable(),
  })
  .superRefine((d, ctx) => {
    if (d.kind === "percent" && (d.value > 90 || d.value < 1))
      ctx.addIssue({ code: "custom", path: ["value"], message: "Percent off must be between 1 and 90." });
    if (d.kind === "amount" && (!Number.isInteger(d.value) || d.value > 10_000_000))
      ctx.addIssue({ code: "custom", path: ["value"], message: "Amount off must be whole rupees." });
    if (d.endsAt && new Date(d.endsAt).getTime() <= Date.now())
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "The end date has already passed." });
  });
export type DiscountInput = z.infer<typeof DiscountInput>;

export async function createDiscount(input: DiscountInput): Promise<PlanActionResult> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const d = DiscountInput.parse(input);
    if (d.tenantId) {
      const t = await q("select 1 from public.tenants where id = $1", [d.tenantId]);
      if (t.length === 0) throw new HttpError(404, "That studio no longer exists.");
    }
    await q(
      `insert into public.discounts (label, percent_off, amount_off_inr, applies_to, tenant_id, ends_at, created_by)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [
        d.label,
        d.kind === "percent" ? Math.round(d.value * 100) / 100 : null,
        d.kind === "amount" ? d.value : null,
        d.appliesTo,
        d.tenantId,
        d.endsAt,
        admin.profile.id,
      ],
    );
  });
}

export async function setDiscountActive(id: string, active: boolean): Promise<PlanActionResult> {
  return run(async () => {
    await requireSuperAdmin();
    z.string().uuid().parse(id);
    await q("update public.discounts set is_active = $2 where id = $1", [id, active]);
  });
}

export async function deleteDiscount(id: string): Promise<PlanActionResult> {
  return run(async () => {
    await requireSuperAdmin();
    z.string().uuid().parse(id);
    await q("delete from public.discounts where id = $1", [id]);
  });
}

const rupees = (label: string) => z.number().int(`${label}: whole rupees.`).min(0, `${label} can't be negative.`).max(10_000_000);
const TermInput = z
  .object({
    maxYears: z.number().int().min(2, "Offer at least 2 years.").max(10, "At most 10 years."),
    multiYearPercent: z.number().min(0).max(50, "Multi-year discount: at most 50%."),
    customMinYears: z.number().int().min(1, "Custom plans run for at least 1 year.").max(10),
    customBaseInr: rupees("Base price"),
    customPer100GbInr: rupees("Storage price").min(1, "Storage must have a price."),
    customPer100GbBulkInr: rupees("Bulk storage price").min(1, "Bulk storage must have a price."),
    customPerCameraInr: rupees("Camera price"),
    customPer10ArInr: rupees("AR album price"),
    customUnlimitedArInr: rupees("Unlimited AR price"),
    customPerLoginInr: rupees("Login price"),
    customSelfieInr: rupees("Selfie search price"),
    customAiSortInr: rupees("AI Sort price"),
  })
  .refine((d) => d.customMinYears <= d.maxYears, { message: "The custom plan minimum can't be longer than the longest term." });

/** Multi-year discount, longest term and custom plan rates. Applies to new purchases only. */
export async function saveTermSettings(input: TermSettings): Promise<PlanActionResult> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const d = TermInput.parse(input);
    await q(
      `insert into public.billing_settings (id, max_years, multi_year_percent, custom_min_years, custom_base_inr, custom_per_100gb_inr,
         custom_per_100gb_bulk_inr, custom_per_camera_inr, custom_per_10_ar_inr, custom_unlimited_ar_inr, custom_per_login_inr, updated_at, updated_by,
         custom_selfie_inr, custom_ai_sort_inr)
       values (true, $1, $2, $3, $4, $5, $11, $6, $7, $8, $9, now(), $10, $12, $13)
       on conflict (id) do update set max_years = excluded.max_years, multi_year_percent = excluded.multi_year_percent,
         custom_min_years = excluded.custom_min_years, custom_base_inr = excluded.custom_base_inr,
         custom_per_100gb_inr = excluded.custom_per_100gb_inr, custom_per_100gb_bulk_inr = excluded.custom_per_100gb_bulk_inr, custom_per_camera_inr = excluded.custom_per_camera_inr,
         custom_per_10_ar_inr = excluded.custom_per_10_ar_inr, custom_unlimited_ar_inr = excluded.custom_unlimited_ar_inr,
         custom_per_login_inr = excluded.custom_per_login_inr, custom_selfie_inr = excluded.custom_selfie_inr,
         custom_ai_sort_inr = excluded.custom_ai_sort_inr, updated_at = now(), updated_by = excluded.updated_by`,
      [d.maxYears, d.multiYearPercent, d.customMinYears, d.customBaseInr, d.customPer100GbInr, d.customPerCameraInr,
        d.customPer10ArInr, d.customUnlimitedArInr, d.customPerLoginInr, admin.profile.id, d.customPer100GbBulkInr, d.customSelfieInr, d.customAiSortInr],
    );
    await termSettings(true);
  });
}

const PublicInput = z.object({ compare: z.boolean(), multiYear: z.boolean(), customBuilder: z.boolean(), storagePrices: z.boolean() });

/** Which pricing details the public pricing page shows. */
export async function savePublicPricing(input: PublicPricing): Promise<PlanActionResult> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const d = PublicInput.parse(input);
    await q(
      `insert into public.billing_settings (id, public_compare, public_multi_year, public_custom_builder, public_storage_prices, updated_at, updated_by)
       values (true, $1, $2, $3, $4, now(), $5)
       on conflict (id) do update set public_compare = excluded.public_compare, public_multi_year = excluded.public_multi_year,
         public_custom_builder = excluded.public_custom_builder, public_storage_prices = excluded.public_storage_prices,
         updated_at = now(), updated_by = excluded.updated_by`,
      [d.compare, d.multiYear, d.customBuilder, d.storagePrices, admin.profile.id],
    );
  });
}
