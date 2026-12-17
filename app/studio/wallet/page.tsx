import type { Metadata } from "next";
import { PageHeader } from "@/components/app-shell";
import { WalletView } from "@/components/studio/wallet-view";
import { requireCreatorPage } from "@/lib/auth";
import { PAYMENTS_MODE } from "@/lib/config";
import { q } from "@/lib/db";
import { liveDiscountsFor, planCatalog, termSettings } from "@/lib/plans";
import type { LedgerRow } from "@/lib/types";

export const metadata: Metadata = { title: "Plan & billing" };

export default async function WalletPage() {
  const { tenant, profile } = await requireCreatorPage();
  const [ledger, catalog, discounts, terms] = await Promise.all([
    q<LedgerRow>("select * from public.storage_and_billing_ledger where tenant_id = $1 order by created_at desc limit 100", [tenant.id]),
    planCatalog(),
    liveDiscountsFor(tenant.id),
    termSettings(),
  ]);
  return (
    <>
      <PageHeader title="Plan & billing" />
      <WalletView
        p={{
          used: tenant.storage_used_bytes,
          limit: tenant.storage_limit_bytes,
          plan: tenant.plan_storage_bytes,
          addon: tenant.addon_storage_bytes,
          bonus: tenant.bonus_storage_bytes,
          slabId: tenant.plan_slab_id,
          subscriptionEnd: tenant.subscription_end,
          renewalPlanId: tenant.renewal_plan_id,
          scheduledPlanId: tenant.scheduled_plan_id,
        }}
        canPay={profile.role === "creator_admin" && tenant.status !== "suspended"}
        paymentsMode={PAYMENTS_MODE}
        terms={terms}
        brandColor={tenant.branding_config?.primary_color ?? tenant.primary_color}
        ledger={ledger}
        catalog={catalog}
        discounts={discounts}
      />
    </>
  );
}
