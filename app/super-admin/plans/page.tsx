import type { Metadata } from "next";
import { PageHeader } from "@/frontend/components/layout/app-shell";
import { PlansManager, type DiscountRowView, type PlanView } from "@/frontend/components/admin/plans-manager";
import { PublicPricingCard } from "@/frontend/components/admin/public-pricing-card";
import { TermsCard } from "@/frontend/components/admin/terms-card";
import { requireSuperAdminPage } from "@/backend/auth/session";
import { builtInPlan, PLAN_SLABS } from "@/shared/billing";
import { q } from "@/backend/database/query";
import { planCatalog, publicPricing, termSettings } from "@/backend/billing/plans";

export const metadata: Metadata = { title: "Plans & discounts" };
export const dynamic = "force-dynamic";

export default async function PlansPage() {
  await requireSuperAdminPage();
  const [catalog, discounts, tenants, onPlan, terms, pricingPage] = await Promise.all([
    planCatalog(),
    q<{
      id: string;
      label: string;
      percent_off: string | number | null;
      amount_off_inr: number | null;
      applies_to: "plans" | "storage" | "all";
      tenant_id: string | null;
      tenant_name: string | null;
      ends_at: string | Date | null;
      is_active: boolean;
    }>(
      `select d.id, d.label, d.percent_off, d.amount_off_inr, d.applies_to, d.tenant_id, t.name as tenant_name, d.ends_at, d.is_active
         from public.discounts d left join public.tenants t on t.id = d.tenant_id
        order by d.is_active desc, d.created_at desc
        limit 200`,
    ),
    q<{ id: string; name: string }>("select id, name from public.tenants order by name limit 2000"),
    q<{ plan_slab_id: string; n: number }>(
      "select coalesce(renewal_plan_id, plan_slab_id) as plan_slab_id, count(*)::int as n from public.tenants where plan_slab_id is not null group by coalesce(renewal_plan_id, plan_slab_id)",
    ),
    termSettings(true),
    publicPricing(),
  ]);
  const studios = Object.fromEntries(onPlan.map((r) => [r.plan_slab_id, Number(r.n)]));

  const plans: PlanView[] = catalog.filter((p) => !p.frozen && !p.deleted).map((o) => {
    const id = o.id;
    const s = PLAN_SLABS.find((x) => x.id === id)!;
    const b = builtInPlan(id);
    return {
      id,
      label: s.label,
      months: s.months,
      priceInr: s.priceInr,
      baseGb: s.baseGb,
      cameras: s.cameras,
      arAlbumsPerYear: s.arAlbumsPerYear,
      customDomain: s.customDomain,
      whiteLabelPwa: s.whiteLabelPwa,
      teamLogins: s.teamLogins,
      bestFor: s.bestFor,
      mode: s.mode,
      active: o ? o.active : true,
      edited: !!b && (b.label !== s.label || b.priceInr !== s.priceInr || b.baseGb !== s.baseGb || b.cameras !== s.cameras || b.arAlbumsPerYear !== s.arAlbumsPerYear || b.teamLogins !== s.teamLogins || b.months !== s.months || b.mode !== s.mode),
      builtIn: b ? { label: b.label, priceInr: b.priceInr, baseGb: b.baseGb } : null,
      studios: studios[id] ?? 0,
    };
  });

  const now = Date.now();
  const rows: DiscountRowView[] = discounts.map((d) => {
    const ends = d.ends_at === null ? null : new Date(d.ends_at).toISOString();
    return {
      id: d.id,
      label: d.label,
      percentOff: d.percent_off === null ? null : Number(d.percent_off),
      amountOffInr: d.amount_off_inr === null ? null : Number(d.amount_off_inr),
      appliesTo: d.applies_to,
      tenantName: d.tenant_id ? (d.tenant_name ?? "Deleted studio") : null,
      endsAt: ends,
      state: !d.is_active ? "paused" : ends && new Date(ends).getTime() <= now ? "ended" : "running",
    };
  });

  return (
    <>
      <PageHeader title="Plans & discounts" />
      <PlansManager plans={plans} discounts={rows} tenants={tenants} />
      <div className="mt-6">
        <TermsCard initial={terms} />
      </div>
      <div className="mt-6">
        <PublicPricingCard initial={pricingPage} />
      </div>
    </>
  );
}
