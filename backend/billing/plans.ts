import "server-only";
import { applyPlanCatalog, DEFAULT_TERMS, slabById, type Discount, type DiscountScope, type PlanOverride, type TermSettings } from "@/shared/billing";
import { q } from "@/backend/database/query";

/**
 * The super admin's plan edits and discounts, read from the database.
 * Plans are applied in place to shared/billing's PLAN_SLABS (see applyPlanCatalog), refreshed at most every
 * 30 seconds per server instance and at once after a save on this instance.
 */

const TTL_MS = 30_000;
let loadedAt = 0;
let rows: PlanOverride[] = [];
let pending: Promise<void> | null = null;

interface PlanRow {
  slab_id: string;
  label: string;
  price_inr: number;
  base_gb: number;
  cameras: number;
  ar_albums_per_year: number | null;
  custom_domain: boolean;
  white_label: boolean;
  team_logins: number | null;
  best_for: string;
  is_active: boolean;
  months: number;
  mode: PlanOverride["mode"];
  is_frozen: boolean;
  is_deleted: boolean;
  source_slab_id: string | null;
  max_events?: number | null;
  selfie_search?: boolean | null;
  ai_sort?: boolean | null;
}

async function load(): Promise<void> {
  try {
    const r = await q<PlanRow>("select * from public.plan_settings");
    rows = r.map((x) => ({
      id: x.slab_id,
      label: x.label,
      priceInr: Number(x.price_inr),
      baseGb: Number(x.base_gb),
      cameras: Number(x.cameras),
      arAlbumsPerYear: x.ar_albums_per_year === null ? null : Number(x.ar_albums_per_year),
      customDomain: x.custom_domain,
      whiteLabelPwa: x.white_label,
      ...(x.team_logins ? { teamLogins: Number(x.team_logins) } : {}),
      bestFor: x.best_for,
      active: x.is_active,
      months: x.months,
      mode: x.mode,
      frozen: x.is_frozen,
      deleted: x.is_deleted,
      sourceId: x.source_slab_id,
      ...(x.max_events !== undefined ? { maxEvents: x.max_events === null ? null : Number(x.max_events) } : {}),
      ...(x.selfie_search != null ? { selfieSearch: x.selfie_search } : {}),
      ...(x.ai_sort != null ? { aiSort: x.ai_sort } : {}),
    }));
    applyPlanCatalog(rows);
    loadedAt = Date.now();
  } catch (e) {
    // Before the migration runs (or if the database blips), keep serving the last known plans.
    console.error("[plans] could not load plan settings:", e instanceof Error ? e.message : e);
    loadedAt = Date.now() - TTL_MS + 5_000;
  }
}

/** Makes sure plans reflect the super admin's latest edits. Cheap: cached for 30 s. */
export async function syncPlanCatalog(planId?: string | null): Promise<void> {
  if (Date.now() - loadedAt < TTL_MS && (!planId || slabById(planId))) return;
  pending ??= load().finally(() => {
    pending = null;
  });
  await pending;
}

/** The edits, for client components (they call applyPlanCatalog with them before rendering prices). */
export async function planCatalog(): Promise<PlanOverride[]> {
  await syncPlanCatalog();
  return rows;
}

/** Call after a save so this instance shows it at once (others pick it up within 30 s). */
export async function reloadPlanCatalog(): Promise<void> {
  loadedAt = 0;
  await syncPlanCatalog();
}

interface DiscountRow {
  id: string;
  label: string;
  percent_off: string | number | null;
  amount_off_inr: number | null;
  applies_to: DiscountScope;
  tenant_id: string | null;
  ends_at: string | Date | null;
}

function toDiscount(r: DiscountRow): Discount {
  return {
    id: r.id,
    label: r.label,
    percentOff: r.percent_off === null ? null : Number(r.percent_off),
    amountOffInr: r.amount_off_inr === null ? null : Number(r.amount_off_inr),
    appliesTo: r.applies_to,
    tenantId: r.tenant_id,
    endsAt: r.ends_at === null ? null : new Date(r.ends_at).toISOString(),
  };
}

/** Discounts running right now for this studio: its own, and the ones for everyone. */
export async function liveDiscountsFor(tenantId: string): Promise<Discount[]> {
  try {
    const r = await q<DiscountRow>(
      `select id, label, percent_off, amount_off_inr, applies_to, tenant_id, ends_at from public.discounts
        where is_active and starts_at <= now() and (ends_at is null or ends_at > now())
          and (tenant_id is null or tenant_id = $1)`,
      [tenantId],
    );
    return r.map(toDiscount);
  } catch (e) {
    console.error("[plans] could not load discounts:", e instanceof Error ? e.message : e);
    return [];
  }
}

/** Discounts for everyone, running now (the public pricing page shows the best one for plans). */
export async function liveDiscountsForEveryone(): Promise<Discount[]> {
  try {
    const r = await q<DiscountRow>(
      `select id, label, percent_off, amount_off_inr, applies_to, tenant_id, ends_at from public.discounts
        where is_active and tenant_id is null and starts_at <= now() and (ends_at is null or ends_at > now())`,
    );
    return r.map(toDiscount);
  } catch {
    return [];
  }
}

// ---------- Multi-year terms and custom plan rates ----------

interface TermRow {
  max_years: number;
  multi_year_percent: string | number;
  custom_min_years: number;
  custom_base_inr: number;
  custom_per_100gb_inr: number;
  custom_per_100gb_bulk_inr?: number | null;
  custom_per_camera_inr: number;
  custom_per_10_ar_inr: number;
  custom_unlimited_ar_inr: number;
  custom_per_login_inr: number;
  custom_selfie_inr?: number | null;
  custom_ai_sort_inr?: number | null;
}

let terms: TermSettings = DEFAULT_TERMS;
let termsAt = 0;

/** The super admin's term settings (multi-year discount, longest term, custom plan rates). Cached for 30 s. */
export async function termSettings(fresh = false): Promise<TermSettings> {
  if (!fresh && Date.now() - termsAt < TTL_MS) return terms;
  try {
    const r = await q<TermRow>("select * from public.billing_settings where id");
    const x = r[0];
    terms = x
      ? {
          maxYears: Number(x.max_years),
          multiYearPercent: Number(x.multi_year_percent),
          customMinYears: Number(x.custom_min_years),
          customBaseInr: Number(x.custom_base_inr),
          customPer100GbInr: Number(x.custom_per_100gb_inr),
          customPer100GbBulkInr: Number(x.custom_per_100gb_bulk_inr ?? x.custom_per_100gb_inr),
          customPerCameraInr: Number(x.custom_per_camera_inr),
          customPer10ArInr: Number(x.custom_per_10_ar_inr),
          customUnlimitedArInr: Number(x.custom_unlimited_ar_inr),
          customPerLoginInr: Number(x.custom_per_login_inr),
          customSelfieInr: Number(x.custom_selfie_inr ?? DEFAULT_TERMS.customSelfieInr),
          customAiSortInr: Number(x.custom_ai_sort_inr ?? DEFAULT_TERMS.customAiSortInr),
        }
      : DEFAULT_TERMS;
    termsAt = Date.now();
  } catch (e) {
    console.error("[plans] could not load term settings:", e instanceof Error ? e.message : e);
  }
  return terms;
}

/** What the public pricing page shows, as the super admin set it (table billing_settings). */
export interface PublicPricing {
  /** The table comparing the plans side by side. */
  compare: boolean;
  /** Buying for several years, and the discount for it. */
  multiYear: boolean;
  /** The custom plan calculator, which reveals the per-unit rates custom plans are priced from. */
  customBuilder: boolean;
  /** The price list for extra storage. */
  storagePrices: boolean;
}

/** Until the super admin decides, rates and add-on prices stay private; the plans and their comparison are shown. */
export const DEFAULT_PUBLIC_PRICING: PublicPricing = { compare: true, multiYear: true, customBuilder: false, storagePrices: false };

interface PublicRow {
  public_compare?: boolean | null;
  public_multi_year?: boolean | null;
  public_custom_builder?: boolean | null;
  public_storage_prices?: boolean | null;
}

/** The public pricing page's switches. Falls back to the private defaults if the settings can't be read. */
export async function publicPricing(): Promise<PublicPricing> {
  try {
    const x = (await q<PublicRow>("select * from public.billing_settings where id"))[0];
    if (!x) return DEFAULT_PUBLIC_PRICING;
    const d = DEFAULT_PUBLIC_PRICING;
    return {
      compare: x.public_compare ?? d.compare,
      multiYear: x.public_multi_year ?? d.multiYear,
      customBuilder: x.public_custom_builder ?? d.customBuilder,
      storagePrices: x.public_storage_prices ?? d.storagePrices,
    };
  } catch (e) {
    console.error("[plans] could not load pricing visibility:", e instanceof Error ? e.message : e);
    return DEFAULT_PUBLIC_PRICING;
  }
}
