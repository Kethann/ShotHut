import "server-only";
import { HttpError } from "@/backend/auth/session";
import { CURRENT_PLANS, entitlements, slabById } from "@/shared/billing";
import { one } from "@/backend/database/query";
import type { Tenant } from "@/shared/types";

/**
 * Server-side plan gates. Every write path that a plan limits calls one of these, so the rules live
 * in one place (the plan list in shared/billing.ts) and the UI can't be used to get around them.
 * Existing guest links (galleries, AR albums) are never switched off by a gate.
 */

const upgradeTo = (need: (s: (typeof CURRENT_PLANS)[number]) => boolean) => CURRENT_PLANS.find(need)?.label ?? "a bigger plan";

/** Live event galleries, camera sync and selfie search. */
export function requireLiveEvents(tenant: Pick<Tenant, "plan_slab_id">): void {
  if (!entitlements(tenant.plan_slab_id).liveEvents) {
    throw new HttpError(403, `Your plan covers AR albums only. Live galleries and camera sync come with ${upgradeTo((s) => s.mode !== "ar_only")}.`);
  }
}

/** AR albums: allowed by the plan, and within its yearly allowance. */
export async function requireArAlbumSlot(tenant: Pick<Tenant, "id" | "plan_slab_id" | "subscription_end">): Promise<void> {
  const ent = entitlements(tenant.plan_slab_id);
  if (!ent.arAlbums) {
    throw new HttpError(403, `Your plan covers live galleries only. AR albums come with ${upgradeTo((s) => s.mode !== "live_only")}.`);
  }
  if (ent.arAlbumsPerYear === null) return;
  // The plan year is the 12 months (or plan length) ending at the subscription end.
  const months = slabById(tenant.plan_slab_id)?.months ?? 12;
  const r = await one<{ n: number }>(
    `select count(*)::int as n from public.projects
      where tenant_id = $1 and created_at > $2::timestamptz - make_interval(months => $3)`,
    [tenant.id, tenant.subscription_end, months],
  );
  if ((r?.n ?? 0) >= ent.arAlbumsPerYear) {
    throw new HttpError(
      403,
      `You've made ${ent.arAlbumsPerYear} AR albums this plan year, the most your plan includes. ${upgradeTo((s) => s.arAlbumsPerYear === null)} has unlimited albums.`,
    );
  }
}

/** Own domains aren't offered on any plan: every studio uses its ShotHut address. */
export function assertCustomDomainAllowed(planSlabId: string | null, domain: string | null): void {
  if (domain && !entitlements(planSlabId).customDomain) {
    throw new HttpError(403, "Own domains aren't available. Studios use their ShotHut address.");
  }
}
