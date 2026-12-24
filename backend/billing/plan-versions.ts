import "server-only";
import { randomUUID } from "node:crypto";
import { HttpError } from "@/backend/auth/session";
import type { Query } from "@/backend/database/query";
import { customFeatures, customLabel, customMode, type CustomSpec, type PlanSlab } from "@/shared/billing";

export async function planForSale(query: Query, id: string): Promise<PlanSlab> {
  const [plan] = await query<PlanSlab>(`select slab_id as id, label, price_inr as "priceInr", base_gb as "baseGb",
    cameras, ar_albums_per_year as "arAlbumsPerYear", custom_domain as "customDomain", white_label as "whiteLabelPwa", team_logins as "teamLogins",
    best_for as "bestFor", months, mode, max_events as "maxEvents", selfie_search as "selfieSearch", ai_sort as "aiSort",
    case months when 3 then '3_months' when 6 then '6_months' else '12_months' end as cycle
    from public.plan_settings where slab_id = $1 and is_active and not is_deleted and not is_frozen`, [id]);
  if (!plan) throw new HttpError(400, "That plan is no longer available. Choose a current plan.");
  return plan;
}

/** The catalog, checkout and provisioning share this lock before taking tenant locks. */
export async function lockPlanCatalog(query: Query) {
  await query("select pg_advisory_xact_lock(hashtext('shothut-plan-catalog'))");
}

/** An immutable copy used by paid subscriptions and orders already at checkout. */
export async function freezePlan(query: Query, id: string): Promise<string> {
  const version = `paid_${randomUUID().replace(/-/g, "")}`;
  const rows = await query<{ slab_id: string }>(
    `insert into public.plan_settings (slab_id, label, price_inr, base_gb, cameras, ar_albums_per_year,
       custom_domain, white_label, team_logins, best_for, is_active, months, mode, is_frozen, source_slab_id, max_events, selfie_search, ai_sort)
     select $2, label, price_inr, base_gb, cameras, ar_albums_per_year, custom_domain, white_label, team_logins, best_for,
       false, months, mode, true, coalesce(source_slab_id, slab_id), max_events, selfie_search, ai_sort
       from public.plan_settings where slab_id = $1 and not is_frozen and not is_deleted
     returning slab_id`, [id, version],
  );
  if (!rows.length) throw new HttpError(400, "That plan is no longer available. Choose a current plan.");
  return version;
}

/** A studio's own custom plan, fixed at the yearly price quoted: a frozen plan row that is never sold to anyone else. */
export async function createCustomPlan(query: Query, spec: CustomSpec, yearlyInr: number): Promise<string> {
  // "byo_" (build your own), so a studio's custom plan never looks like a catalog plan the super admin created (custom_…).
  const id = `byo_${randomUUID().replace(/-/g, "")}`;
  await query(
    `insert into public.plan_settings (slab_id, label, price_inr, base_gb, cameras, ar_albums_per_year, custom_domain, white_label,
       team_logins, best_for, is_active, months, mode, is_frozen, selfie_search, ai_sort)
     values ($1, 'Custom', $2, $3, $4, $5, false, false, $6, $7, false, 12, $8, true, $9, $10)`,
    [id, Math.max(1, Math.round(yearlyInr)), spec.gb, customFeatures(spec).cameras, spec.arAlbumsPerYear, spec.teamLogins, customLabel(spec).slice(0, 160),
      customMode(spec), customFeatures(spec).selfie, customFeatures(spec).aiSort],
  );
  return id;
}
