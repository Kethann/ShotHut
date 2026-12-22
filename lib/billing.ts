import type { BillingCycle, LedgerEvent, PlanTier, TenantCategory, TenantStatus } from "./types";

/** Decimal gigabyte (10^9 bytes): the unit Cloudflare R2 bills in, so quotas and invoices match. */
export const GB = 1_000_000_000;
/** 1 Storage Credit = 10 GB */
export const BYTES_PER_CREDIT = 10 * GB;

/** What a plan unlocks. */
export type FeatureMode = "live_only" | "ar_only" | "all_in_one";

export interface PlanSlab {
  id: string;
  label: string;
  cycle: BillingCycle;
  months: number;
  baseGb: number;
  priceInr: number;
  bestFor: string;
  /** Live galleries + camera sync, AR albums, or both. */
  mode: FeatureMode;
  /** Paired cameras per event (FTP cameras and phone bridges together). */
  cameras: number;
  /** AR albums per plan year; null = unlimited. */
  arAlbumsPerYear: number | null;
  /** The studio's own domain (albums.studioname.in). Not offered on any plan today (see entitlements). */
  customDomain: boolean;
  /** Installable app under the studio's own name and icon. Not offered on any plan today (see entitlements). */
  whiteLabelPwa: boolean;
  /** Logins the studio can have, owner included. */
  teamLogins: number;
  /** Kept only so existing studios on it keep working; never offered. */
  legacy?: boolean;
}

/**
 * The plans: the single source of truth for prices, storage and what each plan unlocks.
 * Payments, the wallet, the pricing page and the super-admin portal all read this list.
 *
 * Pricing (revised 22 Dec 2026), set against the Indian market (yearly, per studio, + taxes):
 *   Samaro 100 GB ~₹11.5k · 500 GB ~₹23k · 1 TB ~₹40k · 8 TB ~₹87k (live galleries only) ·
 *   Kwikpic ₹3,490–₹37,990 by photo count (live galleries only) · AR-only tools ~₹25k+/yr for ~20 AR photos.
 * Three plans, each with every feature (live + selfie AI, AR albums, AI Sort, camera sync), yet storage costs less
 * per GB than Samaro at each size: ₹19,999 for 500 GB (Essential), ₹36,999 for 1 TB (Professional), ₹69,999 for
 * 2 TB (Signature). Smaller or unusual needs: a custom plan from about ₹10k (see customYearlyInr).
 * Every studio uses the shared ShotHut address and app; no plan has its own domain or own-branded app.
 * GST: not charged today (no GSTIN set). Prices are what the studio pays. When NEXT_PUBLIC_COMPANY_GSTIN is
 * set, the pricing page says "Prices include GST", so the same prices then include it.
 * Storage safety: every plan and extra-storage price, after taking 18% GST out AND after the multi-year discount, covers at
 * least STORAGE_MARGIN × its full-capacity R2 cost (enforced by `npm run test:logic`). Studios rarely fill a plan (half full
 * is typical), so the real storage margin is about twice that, and the rest pays for servers, payments and support.
 * No lifetime anything: every byte we store is paid for by a plan that renews.
 */
export const PLAN_SLABS: PlanSlab[] = [
  {
    id: "essential_12m", label: "Essential", cycle: "12_months", months: 12, baseGb: 500, priceInr: 19999,
    bestFor: "Solo photographers starting with live galleries and AR albums", mode: "all_in_one", cameras: 2, arAlbumsPerYear: 30, customDomain: false, whiteLabelPwa: false, teamLogins: 3,
  },
  {
    id: "professional_12m", label: "Professional", cycle: "12_months", months: 12, baseGb: 1000, priceInr: 36999,
    bestFor: "Busy wedding studios with a small team", mode: "all_in_one", cameras: 4, arAlbumsPerYear: 100, customDomain: false, whiteLabelPwa: false, teamLogins: 8,
  },
  {
    id: "signature_12m", label: "Signature", cycle: "12_months", months: 12, baseGb: 2000, priceInr: 69999,
    bestFor: "Album labs, agencies and multi-team studios", mode: "all_in_one", cameras: 10, arAlbumsPerYear: null, customDomain: false, whiteLabelPwa: false, teamLogins: 20,
  },
  // Earlier plans: existing studios keep their features until they renew onto a current plan.
  { id: "basic_live_12m", label: "Basic · Live (old plan)", cycle: "12_months", months: 12, baseGb: 200, priceInr: 16990, bestFor: "", mode: "live_only", cameras: 1, arAlbumsPerYear: 0, customDomain: false, whiteLabelPwa: false, teamLogins: 25, legacy: true },
  { id: "basic_ar_12m", label: "Basic · AR (old plan)", cycle: "12_months", months: 12, baseGb: 100, priceInr: 16990, bestFor: "", mode: "ar_only", cameras: 0, arAlbumsPerYear: 15, customDomain: false, whiteLabelPwa: false, teamLogins: 25, legacy: true },
  { id: "studio_pro_12m", label: "Studio Pro (old plan)", cycle: "12_months", months: 12, baseGb: 500, priceInr: 29990, bestFor: "", mode: "all_in_one", cameras: 3, arAlbumsPerYear: null, customDomain: false, whiteLabelPwa: false, teamLogins: 25, legacy: true },
  { id: "luxury_12m", label: "Luxury Agency (old plan)", cycle: "12_months", months: 12, baseGb: 1000, priceInr: 49990, bestFor: "", mode: "all_in_one", cameras: 6, arAlbumsPerYear: null, customDomain: false, whiteLabelPwa: false, teamLogins: 25, legacy: true },
  { id: "starter_6m", label: "Studio · 6 months (old plan)", cycle: "6_months", months: 6, baseGb: 50, priceInr: 12000, bestFor: "", mode: "all_in_one", cameras: 2, arAlbumsPerYear: null, customDomain: false, whiteLabelPwa: false, teamLogins: 25, legacy: true },
  { id: "studio_12m", label: "Studio · 1 year (old plan)", cycle: "12_months", months: 12, baseGb: 100, priceInr: 20000, bestFor: "", mode: "all_in_one", cameras: 2, arAlbumsPerYear: null, customDomain: false, whiteLabelPwa: false, teamLogins: 25, legacy: true },
  { id: "lab_12m", label: "Lab / Press · 1 year (old plan)", cycle: "12_months", months: 12, baseGb: 500, priceInr: 45000, bestFor: "", mode: "all_in_one", cameras: 6, arAlbumsPerYear: null, customDomain: false, whiteLabelPwa: false, teamLogins: 25, legacy: true },
];

/** Plans a studio can buy or switch to. Kept in step with the super admin's edits by applyPlanCatalog. */
export const CURRENT_PLANS: PlanSlab[] = PLAN_SLABS.filter((s) => !s.legacy);

// ---------- Super-admin plan edits ----------

/** A super-admin edit to one of the current plans (table plan_settings). Plans without one keep their built-in values. */
export interface PlanOverride {
  id: string;
  label: string;
  priceInr: number;
  baseGb: number;
  cameras: number;
  arAlbumsPerYear: number | null;
  customDomain: boolean;
  whiteLabelPwa: boolean;
  /** Older saved edits have none: the plan keeps its built-in number. */
  teamLogins?: number;
  bestFor: string;
  active: boolean;
  months?: number;
  mode?: FeatureMode;
  frozen?: boolean;
  deleted?: boolean;
  sourceId?: string | null;
}

const BUILT_IN: readonly PlanSlab[] = PLAN_SLABS.map((s) => ({ ...s }));

/** The plan as shipped, before any edit (for "Reset" and the editor's placeholders). */
export function builtInPlan(id: string): PlanSlab | null {
  const s = BUILT_IN.find((x) => x.id === id);
  return s ? { ...s } : null;
}

/** Plans the super admin may edit: the current line-up (older plans stay as they were for the studios on them). */
export const EDITABLE_PLAN_IDS: readonly string[] = BUILT_IN.filter((s) => !s.legacy).map((s) => s.id);

/**
 * Applies the super admin's plan edits in place, so every reader of PLAN_SLABS / CURRENT_PLANS / slabById /
 * entitlements sees the same plans. Idempotent: starts again from the built-in values each time.
 * The server calls it (lib/plans.ts) before handling a request; client components call it with the rows the
 * server rendered them with, so browser and checkout always agree on prices.
 */
export function applyPlanCatalog(rows: readonly PlanOverride[]): void {
  PLAN_SLABS.splice(0, PLAN_SLABS.length, ...BUILT_IN.map((s) => ({ ...s })));
  for (const r of rows) {
    let s = PLAN_SLABS.find((x) => x.id === r.id);
    if (!s) {
      if (![6, 12].includes(r.months ?? 0) || !r.mode) continue;
      s = { id: r.id, months: r.months!, cycle: r.months === 6 ? "6_months" : "12_months", mode: r.mode, teamLogins: 25 } as PlanSlab;
      PLAN_SLABS.push(s);
    }
    Object.assign(s, {
      label: r.label,
      priceInr: r.priceInr,
      baseGb: r.baseGb,
      cameras: r.cameras,
      arAlbumsPerYear: r.arAlbumsPerYear,
      customDomain: r.customDomain,
      whiteLabelPwa: r.whiteLabelPwa,
      ...(r.teamLogins ? { teamLogins: r.teamLogins } : {}),
      bestFor: r.bestFor,
      ...(r.months ? { months: r.months, cycle: r.months === 6 ? "6_months" : "12_months" } : {}),
      ...(r.mode ? { mode: r.mode } : {}),
    });
    // A plan taken off sale keeps working for the studios on it, like the older plans.
    if (!r.active || r.frozen || r.deleted) s.legacy = true;
    else delete s.legacy;
  }
  CURRENT_PLANS.splice(0, CURRENT_PLANS.length, ...PLAN_SLABS.filter((s) => !s.legacy));
}

// ---------- Discounts ----------

export type DiscountScope = "plans" | "storage" | "all";

/** A discount as checkout sees it (table discounts, already filtered to live ones for the studio). */
export interface Discount {
  id: string;
  label: string;
  percentOff: number | null;
  amountOffInr: number | null;
  appliesTo: DiscountScope;
  /** Only this studio (null = every studio). */
  tenantId: string | null;
  endsAt: string | null;
}

/** What a purchase counts as: renewals and upgrades are "plans", extra storage is "storage". */
export function purchaseScope(kind: "addon" | "renewal" | "upgrade"): "plans" | "storage" {
  return kind === "addon" ? "storage" : "plans";
}

/**
 * The best discount for an amount, and what it takes off. Never brings a price below ₹1 (the gateway minimum).
 * Shared by the wallet and checkout, so the price a studio sees is the price it pays.
 */
export function bestDiscount(amountInr: number, discounts: readonly Discount[], scope: "plans" | "storage"): { discount: Discount; offInr: number } | null {
  let best: { discount: Discount; offInr: number } | null = null;
  for (const d of discounts) {
    if (d.appliesTo !== "all" && d.appliesTo !== scope) continue;
    const raw = d.percentOff !== null ? Math.round((amountInr * d.percentOff) / 100) : (d.amountOffInr ?? 0);
    const offInr = Math.max(0, Math.min(raw, Math.floor(amountInr) - 1));
    if (offInr > 0 && (!best || offInr > best.offInr)) best = { discount: d, offInr };
  }
  return best;
}

/** "20% off" / "₹5,000 off". */
export function discountText(d: Pick<Discount, "percentOff" | "amountOffInr">): string {
  return d.percentOff !== null ? `${+d.percentOff}% off` : `${formatInr(d.amountOffInr ?? 0)} off`;
}

export type Entitlements = Pick<PlanSlab, "mode" | "cameras" | "arAlbumsPerYear" | "customDomain" | "whiteLabelPwa" | "teamLogins"> & {
  /** Live event galleries (and camera sync, selfie search) are part of the plan. */
  liveEvents: boolean;
  /** AR albums are part of the plan. */
  arAlbums: boolean;
};

/** Studios without a known plan (never activated): everything off until the super admin activates one. */
const NO_PLAN: Entitlements = { mode: "all_in_one", cameras: 0, arAlbumsPerYear: 0, customDomain: false, whiteLabelPwa: false, teamLogins: 1, liveEvents: false, arAlbums: false };

/** What a studio's plan unlocks. */
export function entitlements(planSlabId: string | null | undefined): Entitlements {
  const s = slabById(planSlabId);
  if (!s) return NO_PLAN;
  return {
    mode: s.mode,
    cameras: s.cameras,
    arAlbumsPerYear: s.arAlbumsPerYear,
    // Own domains and own-branded apps are not offered on any plan, including older and already-paid ones:
    // every studio works on the shared ShotHut address and app.
    customDomain: false,
    whiteLabelPwa: false,
    teamLogins: s.teamLogins ?? 25,
    liveEvents: s.mode !== "ar_only",
    arAlbums: s.mode !== "live_only" && s.arAlbumsPerYear !== 0,
  };
}

/** Cameras that can be paired to each event at the same time. */
export function cameraLimit(planSlabId: string | null | undefined): number {
  return entitlements(planSlabId).cameras;
}

export const FEATURE_MODE_LABEL: Record<FeatureMode, string> = {
  live_only: "Live galleries + selfie AI",
  ar_only: "AR albums",
  all_in_one: "All-in-one",
};

/** "100 GB", "2 TB". */
export function formatPlanStorage(gb: number): string {
  return gb >= 1000 && gb % 100 === 0 ? `${gb / 1000} TB` : `${gb} GB`;
}

/** "Unlimited AR albums", "30 AR albums a year". */
export function arAlbumsText(n: number | null): string {
  return n === null ? "Unlimited AR albums" : `${n} AR album${n === 1 ? "" : "s"} a year`;
}

/**
 * What sets a plan apart, shortest first: "300 GB · 2 cameras · 30 AR albums · 3 logins". Used wherever plans are
 * listed side by side (wallet, add partner), so a studio compares the same facts everywhere.
 */
export function planSummary(s: Pick<PlanSlab, "baseGb" | "cameras" | "arAlbumsPerYear" | "teamLogins" | "mode">): string {
  const parts = [formatPlanStorage(s.baseGb)];
  if (s.mode !== "ar_only") parts.push(`${s.cameras} camera${s.cameras === 1 ? "" : "s"}`);
  if (s.mode !== "live_only") parts.push(s.arAlbumsPerYear === null ? "unlimited AR" : `${s.arAlbumsPerYear} AR albums`);
  parts.push(`${s.teamLogins} login${s.teamLogins === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

export interface RechargePack {
  credits: number;
  gb: number;
  /** Price for a full year. Bought mid-plan, the studio pays only for the months left. */
  priceInr: number;
  tag?: string;
}

/** Extra storage, priced per year. Prices are server-authoritative: the order API reads from here, never from the client. */
export const RECHARGE_PACKS: RechargePack[] = [
  { credits: 10, gb: 100, priceInr: 3499, tag: "Popular" },
  { credits: 25, gb: 250, priceInr: 8499 },
  { credits: 50, gb: 500, priceInr: 15999 },
  { credits: 100, gb: 1000, priceInr: 31499, tag: "Best value" },
];

/**
 * ₹ per GB per year for extra storage, cheaper the more a studio keeps (matches the packs above).
 * Never below the storage-cost floor (see STORAGE_MARGIN). The wallet suggests a bigger plan whenever
 * one covers plan + extra storage for less than renewing both.
 */
export function addonRatePerGbYear(gb: number): number {
  if (gb >= 1000) return 31499 / 1000;
  if (gb >= 500) return 15999 / 500;
  if (gb >= 250) return 8499 / 250;
  if (gb >= 100) return 3499 / 100;
  return 36;
}

/** A year of `gb` extra storage: the pack price when it is a pack, otherwise by the per-GB rate. */
export function addonYearlyInr(gb: number): number {
  const pack = RECHARGE_PACKS.find((p) => p.gb === gb);
  return pack ? pack.priceInr : Math.round(addonRatePerGbYear(gb) * gb);
}

const MONTH_MS = 30.4375 * 24 * 3600 * 1000;

/**
 * Whole months left on the plan (1–132: up to a 10-year term plus an early renewal), 0 when it has ended. Rounded up, but a part-month of about a
 * week or less isn't counted, so a fresh 1-year plan (365/366 days) is 12 months, not 13.
 */
export function monthsLeft(subscriptionEnd: string | Date, now = Date.now()): number {
  const ms = new Date(subscriptionEnd).getTime() - now;
  if (ms <= 0) return 0;
  return Math.min(132, Math.max(1, Math.ceil(ms / MONTH_MS - 0.25)));
}

export function slabById(id: string | null | undefined): PlanSlab | null {
  return PLAN_SLABS.find((s) => s.id === id) ?? null;
}

/** How a studio's plan is named in the app: "Professional plan", or "No active plan". */
export function planName(id: string | null | undefined): string {
  const s = slabById(id);
  if (!s) return "No active plan";
  return /plan/i.test(s.label) ? s.label : `${s.label} plan`;
}

/**
 * A mid-plan upgrade must keep everything the studio has now and add storage: same or wider
 * features (live / AR), at least as many cameras, custom domain kept. Switching between the two
 * Basic plans (live ↔ AR) is a change of plan, done at renewal, not an upgrade.
 */
export function canUpgrade(from: PlanSlab | null, to: PlanSlab, currentPlanBytes: number): boolean {
  if (to.legacy || to.baseGb * GB <= currentPlanBytes) return false;
  if (!from) return true;
  const covers = to.mode === "all_in_one" || to.mode === from.mode;
  const arOk = from.arAlbumsPerYear === 0 || to.arAlbumsPerYear === null || (from.arAlbumsPerYear !== null && to.arAlbumsPerYear >= from.arAlbumsPerYear);
  return covers && arOk && to.cameras >= from.cameras && (!from.customDomain || to.customDomain) && to.priceInr >= from.priceInr;
}

/** Plans a studio on `from` can upgrade to now, smallest first. */
export function upgradeOptions(from: PlanSlab | null, currentPlanBytes: number): PlanSlab[] {
  return CURRENT_PLANS.filter((s) => canUpgrade(from, s, currentPlanBytes));
}

/** Extra storage bought mid-plan: pay only for the months left, then it renews with the plan. */
export function addonQuote(gb: number, subscriptionEnd: string | Date, now = Date.now()) {
  // Extra storage lasts until the plan ends (up to 24 months after an early renewal), so it is priced for all of it.
  const months = monthsLeft(subscriptionEnd, now);
  const yearly = addonYearlyInr(gb);
  return { gb, months, yearly, amountInr: Math.round((yearly * months) / 12) };
}

/** What the next renewal costs: the plan plus whatever extra storage the studio keeps. */
export function renewalQuote(slab: PlanSlab, keepAddonGb: number, years = 1, terms: TermSettings = DEFAULT_TERMS) {
  const gb = Math.max(0, keepAddonGb);
  const planInr = slab.priceInr * years;
  const addonInr = Math.round(addonYearlyInr(gb) * (slab.months / 12)) * years;
  const term = termQuote(planInr + addonInr, years, terms);
  return { planInr, addonInr, addonGb: gb, years, listInr: term.listInr, offInr: term.offInr, totalInr: term.totalInr, totalGb: slab.baseGb + gb };
}

// ---------- Multi-year terms and custom plans ----------

/** The super admin's term settings (table billing_settings). */
export interface TermSettings {
  /** Longest term on offer, in years. */
  maxYears: number;
  /** Off the whole price when a plan is bought for 2 years or more. */
  multiYearPercent: number;
  /** Custom plans are sold for at least this many years. */
  customMinYears: number;
  /** Yearly rates a custom plan is priced from. Storage: customPer100GbInr up to CUSTOM_BULK_FROM_GB, then the bulk rate. */
  customBaseInr: number;
  customPer100GbInr: number;
  customPer100GbBulkInr: number;
  customPerCameraInr: number;
  customPer10ArInr: number;
  customUnlimitedArInr: number;
  customPerLoginInr: number;
}

export const DEFAULT_TERMS: TermSettings = {
  maxYears: 5,
  multiYearPercent: 20,
  customMinYears: 1,
  customBaseInr: 2999,
  customPer100GbInr: 3499,
  customPer100GbBulkInr: 3199,
  customPerCameraInr: 1000,
  customPer10ArInr: 800,
  customUnlimitedArInr: 12000,
  customPerLoginInr: 250,
};

/** Years a plan can be bought for: 1 up to the longest term. */
export function termChoices(terms: TermSettings, min = 1): number[] {
  return Array.from({ length: Math.max(0, terms.maxYears - min + 1) }, (_, i) => min + i);
}

/** A price for several years: the multi-year discount comes off the whole amount from 2 years. */
export function termQuote(totalForYearsInr: number, years: number, terms: TermSettings = DEFAULT_TERMS) {
  const offInr = years >= 2 ? Math.round((totalForYearsInr * terms.multiYearPercent) / 100) : 0;
  return { years, listInr: totalForYearsInr, offInr, totalInr: totalForYearsInr - offInr };
}

/**
 * What a studio builds for itself. AR albums: 0 = none, null = unlimited.
 * live: live galleries, camera sync and selfie AI (default on). Off = an AR-only plan with no cameras.
 */
export interface CustomSpec {
  gb: number;
  cameras: number;
  arAlbumsPerYear: number | null;
  teamLogins: number;
  live?: boolean;
}

/** Storage above this many GB in a custom plan is priced at the bulk rate. */
export const CUSTOM_BULK_FROM_GB = 500;

/** What a custom plan unlocks: live galleries, AR albums, or both. */
export function customMode(spec: Pick<CustomSpec, "live" | "arAlbumsPerYear">): FeatureMode {
  if (spec.live === false) return "ar_only";
  return spec.arAlbumsPerYear === 0 ? "live_only" : "all_in_one";
}

export const CUSTOM_LIMITS = {
  gbStep: 100,
  minGb: 100,
  maxGb: 10_000,
  minCameras: 1,
  maxCameras: 20,
  arStep: 10,
  maxAr: 500,
  minLogins: 1,
  maxLogins: 50,
} as const;

/** Problems with a custom plan, in the words shown to the studio; null when it's fine. */
export function customSpecError(spec: CustomSpec): string | null {
  const L = CUSTOM_LIMITS;
  const live = spec.live !== false;
  if (!Number.isInteger(spec.gb) || spec.gb < L.minGb || spec.gb > L.maxGb || spec.gb % L.gbStep) return `Storage: ${L.minGb}–${L.maxGb} GB, in steps of ${L.gbStep}.`;
  if (!live && spec.arAlbumsPerYear === 0) return "Choose live galleries, AR albums, or both.";
  if (!live && spec.cameras !== 0) return "Cameras come with live galleries.";
  if (live && (!Number.isInteger(spec.cameras) || spec.cameras < L.minCameras || spec.cameras > L.maxCameras)) return `Cameras: ${L.minCameras}–${L.maxCameras}.`;
  if (spec.arAlbumsPerYear !== null && (!Number.isInteger(spec.arAlbumsPerYear) || spec.arAlbumsPerYear < 0 || spec.arAlbumsPerYear > L.maxAr || spec.arAlbumsPerYear % L.arStep))
    return `AR albums: none, unlimited, or up to ${L.maxAr} in steps of ${L.arStep}.`;
  if (!Number.isInteger(spec.teamLogins) || spec.teamLogins < L.minLogins || spec.teamLogins > L.maxLogins) return `Team logins: ${L.minLogins}–${L.maxLogins}.`;
  return null;
}

/** A custom plan's storage for a year: up to CUSTOM_BULK_FROM_GB at the standard rate, the rest at the bulk rate. */
export function customStorageInr(gb: number, terms: TermSettings = DEFAULT_TERMS): number {
  const standard = Math.min(gb, CUSTOM_BULK_FROM_GB);
  const bulk = Math.max(0, gb - CUSTOM_BULK_FROM_GB);
  return (standard / 100) * terms.customPer100GbInr + (bulk / 100) * (terms.customPer100GbBulkInr || terms.customPer100GbInr);
}

/** One year of a custom plan, before any multi-year discount. */
export function customYearlyInr(spec: CustomSpec, terms: TermSettings = DEFAULT_TERMS): number {
  const ar = spec.arAlbumsPerYear === null ? terms.customUnlimitedArInr : (spec.arAlbumsPerYear / CUSTOM_LIMITS.arStep) * terms.customPer10ArInr;
  const cameras = spec.live === false ? 0 : spec.cameras;
  return Math.round(terms.customBaseInr + customStorageInr(spec.gb, terms) + cameras * terms.customPerCameraInr + ar + spec.teamLogins * terms.customPerLoginInr);
}

/**
 * The cheapest plan on sale that gives at least everything in the custom spec, when it costs less for the same years.
 * The builder suggests it, so a studio never pays more for a custom plan than a ready plan that covers it.
 */
export function cheaperPlanFor(spec: CustomSpec, years: number, terms: TermSettings = DEFAULT_TERMS, plans: readonly PlanSlab[] = CURRENT_PLANS): { plan: PlanSlab; totalInr: number; savesInr: number } | null {
  const custom = customQuote(spec, years, terms).totalInr;
  const mode = customMode(spec);
  let best: { plan: PlanSlab; totalInr: number; savesInr: number } | null = null;
  for (const p of plans) {
    if (p.months !== 12) continue;
    const modeOk = p.mode === "all_in_one" || p.mode === mode;
    const arOk = spec.arAlbumsPerYear === 0 || p.arAlbumsPerYear === null || (spec.arAlbumsPerYear !== null && p.arAlbumsPerYear >= spec.arAlbumsPerYear);
    const camOk = spec.live === false || p.cameras >= spec.cameras;
    if (!modeOk || !arOk || !camOk || p.baseGb < spec.gb || p.teamLogins < spec.teamLogins) continue;
    const totalInr = termQuote(p.priceInr * years, years, terms).totalInr;
    if (totalInr < custom && (!best || totalInr < best.totalInr)) best = { plan: p, totalInr, savesInr: custom - totalInr };
  }
  return best;
}

/**
 * A custom plan for `years`. Never below STORAGE_MARGIN × the full-storage cost for the whole term (GST counted),
 * whatever the rates and discount, so a custom plan can't lose money on storage.
 */
export function customQuote(spec: CustomSpec, years: number, terms: TermSettings = DEFAULT_TERMS) {
  const term = termQuote(customYearlyInr(spec, terms) * years, years, terms);
  const floor = Math.ceil(STORAGE_MARGIN * r2YearlyCostInr(spec.gb) * years * (1 + GST_RATE));
  const totalInr = Math.max(term.totalInr, floor);
  const listInr = Math.max(term.listInr, totalInr);
  return { ...term, listInr, offInr: listInr - totalInr, totalInr, yearlyInr: Math.round(totalInr / years) };
}

/** "Custom · 500 GB · 3 cameras · 20 AR albums · 5 logins". */
export function customLabel(spec: CustomSpec): string {
  return `Custom · ${planSummary({ baseGb: spec.gb, cameras: spec.cameras, arAlbumsPerYear: spec.arAlbumsPerYear, teamLogins: spec.teamLogins, mode: customMode(spec) })}`;
}

/**
 * Photos (bytes) that won't fit after renewing onto a smaller storage total: plan + kept extra + bonus.
 * Above zero, the studio must delete that much before uploads work again, so the wallet warns and asks
 * for confirmation, and the server refuses the renewal without it.
 */
export function renewalShortfall(usedBytes: number, slab: PlanSlab, keepAddonBytes: number, bonusBytes: number): number {
  return Math.max(0, usedBytes - (slab.baseGb * GB + Math.max(0, keepAddonBytes) + bonusBytes));
}

/**
 * Switching to a bigger plan mid-way, for the months left: the higher of
 * (a) the monthly price difference and (b) the extra GB at the extra-storage rate.
 * (b) keeps it fair when the bigger plan is a longer, cheaper-per-month cycle.
 */
export function upgradeQuote(from: PlanSlab | null, to: PlanSlab, subscriptionEnd: string | Date, now = Date.now()) {
  const months = monthsLeft(subscriptionEnd, now);
  const byPrice = (to.priceInr / to.months - (from ? from.priceInr / from.months : 0)) * months;
  const extraGb = Math.max(0, to.baseGb - (from?.baseGb ?? 0));
  const byStorage = (addonYearlyInr(extraGb) * months) / 12;
  // Normally the studio pays the price gap for the months left. Only when the plans cost the same per
  // month (old plans) does the extra storage set the price, and never more than the new plan itself.
  const amount = byPrice > 0.5 ? byPrice : Math.min(byStorage, (to.priceInr / to.months) * months);
  return { months, amountInr: Math.max(0, Math.round(amount)) };
}

export const CATEGORY_LABEL: Record<TenantCategory, string> = {
  wedding_studio: "Wedding Studios",
  album_lab: "Album Labs",
  commercial_printer: "Printers & Agencies",
};

export const PLAN_LABEL: Record<PlanTier, string> = {
  founding_common: "Founding Partner",
  core_ar: "Core AR",
  cinema_3d_commercial: "Cinema 3D",
  spatial_360_lab: "Spatial 360",
};

export const STATUS_LABEL: Record<TenantStatus, string> = {
  active: "Active",
  quota_locked: "Storage full",
  expired: "Plan expired",
  suspended: "Suspended",
};

export const EVENT_LABEL: Record<LedgerEvent, string> = {
  initial_plan_activation: "Plan activated",
  plan_renewal: "Plan renewed",
  storage_credit_recharge: "Extra storage",
  admin_storage_adjustment: "Admin adjustment",
  plan_upgrade: "Plan upgraded",
};

/** Cloudflare R2 standard storage: $0.015 / GB-month, converted at ₹93/USD */
export const R2_USD_PER_GB_MONTH = 0.015;
export const INR_PER_USD = 93;

/**
 * GST rate assumed for the storage-safety check (18%). Not charged today; the check assumes it anyway,
 * so prices stay safe on the day GST registration starts and the same prices begin to include it.
 */
export const GST_RATE = 0.18;
/**
 * Minimum (price less 18% GST, less the multi-year discount) ÷ (R2 cost with the storage completely full) for any plan,
 * extra storage or custom plan. Above 1 even in the worst case (every byte used, longest discount); for a typical
 * half-full plan it is about 2.5×.
 */
export const STORAGE_MARGIN = 1.25;

/** R2 cost of keeping `gb` full for a year. */
export function r2YearlyCostInr(gb: number): number {
  return gb * R2_USD_PER_GB_MONTH * INR_PER_USD * 12;
}

/** How many times its full-storage cost a yearly price covers, counting it as GST-inclusive (the safe case). */
export function storageMargin(priceInr: number, gb: number, months = 12): number {
  return priceInr / (1 + GST_RATE) / (r2YearlyCostInr(gb) * (months / 12));
}

export function r2MonthlyCostInr(usedBytes: number): number {
  return (usedBytes / GB) * R2_USD_PER_GB_MONTH * INR_PER_USD;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1000;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

/** Rounded down, so storage is never overstated (and "Extra 353 GB" reads the same everywhere). */
export function formatGb(bytes: number): string {
  const gb = bytes / GB;
  return gb >= 100 ? String(Math.floor(gb)) : (Math.floor(gb * 10) / 10).toFixed(1);
}

/** Storage bar colour by fill level, shared by the sidebar and the wallet: gold, then amber-red, then ruby. */
export const USAGE_BAR: Record<UsageLevel, string> = {
  ok: "bg-[var(--gold)]",
  warn: "bg-[color-mix(in_oklab,var(--gold)_55%,var(--brand))]",
  critical: "bg-[var(--brand)]",
  full: "bg-[var(--brand)]",
};

export function formatInr(n: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
}

export function usagePercent(used: number, limit: number): number {
  if (limit <= 0) return 100;
  return Math.min(100, Math.round((used / limit) * 1000) / 10);
}

export type UsageLevel = "ok" | "warn" | "critical" | "full";
export function usageLevel(pct: number): UsageLevel {
  if (pct >= 100) return "full";
  if (pct >= 95) return "critical";
  if (pct >= 80) return "warn";
  return "ok";
}
