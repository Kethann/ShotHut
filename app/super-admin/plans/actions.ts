"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { HttpError, requireSuperAdmin } from "@/lib/auth";
import { builtInPlan, EDITABLE_PLAN_IDS, formatInr, r2YearlyCostInr, GST_RATE, storageMargin } from "@/lib/billing";
import { q } from "@/lib/db";
import { reloadPlanCatalog } from "@/lib/plans";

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
  id: z.string().refine((v) => EDITABLE_PLAN_IDS.includes(v), "Unknown plan."),
  label: z.string().trim().min(1, "Give the plan a name.").max(60, "Keep the name under 60 characters."),
  priceInr: z.number().int("Price must be whole rupees.").min(1, "Price must be at least ₹1.").max(10_000_000),
  baseGb: z.number().int("Storage must be whole GB.").min(1, "Storage must be at least 1 GB.").max(1_000_000),
  cameras: z.number().int().min(0).max(100, "At most 100 cameras."),
  arAlbumsPerYear: z.number().int().min(0).max(100_000).nullable(),
  customDomain: z.boolean(),
  whiteLabelPwa: z.boolean(),
  bestFor: z.string().trim().max(160, "Keep the description under 160 characters."),
  active: z.boolean(),
});
export type PlanInput = z.infer<typeof PlanInput>;

export async function savePlan(input: PlanInput): Promise<PlanActionResult> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const d = PlanInput.parse(input);
    const months = builtInPlan(d.id)!.months;
    if (storageMargin(d.priceInr, d.baseGb, months) < 1) {
      const floor = Math.ceil(r2YearlyCostInr(d.baseGb) * (months / 12) * (1 + GST_RATE));
      throw new HttpError(400, `At ${d.baseGb} GB this plan costs more to store than it earns. Charge at least ${formatInr(floor)}, or give less storage.`);
    }
    if (!d.active) {
      const off = new Set((await q<{ slab_id: string }>("select slab_id from public.plan_settings where not is_active")).map((r) => r.slab_id));
      if (!EDITABLE_PLAN_IDS.some((id) => id !== d.id && !off.has(id))) throw new HttpError(400, "Keep at least one plan on sale.");
    }
    await q(
      `insert into public.plan_settings
         (slab_id, label, price_inr, base_gb, cameras, ar_albums_per_year, custom_domain, white_label, best_for, is_active, updated_at, updated_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now(), $11)
       on conflict (slab_id) do update set
         label = excluded.label, price_inr = excluded.price_inr, base_gb = excluded.base_gb, cameras = excluded.cameras,
         ar_albums_per_year = excluded.ar_albums_per_year, custom_domain = excluded.custom_domain,
         white_label = excluded.white_label, best_for = excluded.best_for, is_active = excluded.is_active,
         updated_at = now(), updated_by = excluded.updated_by`,
      [d.id, d.label, d.priceInr, d.baseGb, d.cameras, d.arAlbumsPerYear, d.customDomain, d.whiteLabelPwa, d.bestFor, d.active, admin.profile.id],
    );
    await reloadPlanCatalog();
  });
}

/** Back to the built-in values. Refused if that would take the last plan off sale (it never does: built-ins are on sale). */
export async function resetPlan(id: string): Promise<PlanActionResult> {
  return run(async () => {
    await requireSuperAdmin();
    if (!EDITABLE_PLAN_IDS.includes(id)) throw new HttpError(400, "Unknown plan.");
    await q("delete from public.plan_settings where slab_id = $1", [id]);
    await reloadPlanCatalog();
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
