import "server-only";
import { HttpError } from "@/backend/auth/session";
import { tx } from "@/backend/database/query";
import { lockPlanCatalog } from "@/backend/billing/plan-versions";

/** Scheduling never changes paid benefits, subscription dates, or the ledger. */
export async function schedulePlan(tenantId: string, planId: string | null): Promise<void> {
  await tx(async (query) => {
    await lockPlanCatalog(query);
    const [tenant] = await query<{ subscription_end: string; status: string }>(
      "select subscription_end, status from public.tenants where id = $1 for update", [tenantId],
    );
    if (!tenant) throw new HttpError(404, "Studio not found.");
    if (tenant.status === "suspended") throw new HttpError(403, "This studio is suspended.");
    if (new Date(tenant.subscription_end).getTime() <= Date.now())
      throw new HttpError(400, "Your plan has ended. Renew on your chosen plan instead.");
    if (planId) {
      const plans = await query("select slab_id from public.plan_settings where slab_id = $1 and is_active and not is_frozen and not is_deleted", [planId]);
      if (!plans.length) throw new HttpError(400, "That plan is no longer available. Choose a current plan.");
    }
    await query("update public.tenants set scheduled_plan_id = $2 where id = $1", [tenantId, planId]);
  });
}
