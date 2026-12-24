import Link from "next/link";
import { ChevronRight, CircleCheck, Clock3, HardDrive, Lock, PauseCircle, Plus, ScanSearch, Users } from "lucide-react";
import { PageHeader } from "@/frontend/components/layout/app-shell";
import { LedgerTable } from "@/frontend/components/admin/ledger-table";
import { PartnerList, type PartnerRow } from "@/frontend/components/admin/partner-list";
import { Badge } from "@/frontend/components/ui/badge";
import { ButtonLink } from "@/frontend/components/ui/button";
import { Card, EmptyState, SectionTitle, Stat } from "@/frontend/components/ui/card";
import { StorageMeter } from "@/frontend/components/ui/storage-meter";
import { requireSuperAdminPage } from "@/backend/auth/session";
import { CURRENT_PLANS, formatBytes, formatInr, GB, r2MonthlyCostInr, renewalQuote, slabById } from "@/shared/billing";
import { q } from "@/backend/database/query";
import type { LedgerRow } from "@/shared/types";
import { daysUntil, formatDate } from "@/shared/utils";

export const dynamic = "force-dynamic";

interface Attention {
  id: string | null;
  name: string;
  reason: string;
  tone: "warn" | "bad";
  icon: "storage" | "plan" | "suspended" | "locked" | "photos";
}

type Row = Omit<PartnerRow, "plan_label" | "renewal_inr"> & { plan_slab_id: string | null; renewal_plan_id: string | null; addon_storage_bytes: number };

/**
 * The super admin's one-page view of the business, in the order it's needed:
 * money (earned, recurring, due soon, storage bill), what needs action, who renews next,
 * plan mix and recent payments, how guests use the platform, then every partner.
 */
export default async function SuperAdminHome() {
  await requireSuperAdminPage();
  await q("select public.refresh_tenant_statuses()");
  const [raw, recent, activity, month, photos] = await Promise.all([
    q<Row>(
      `select t.id, t.name, t.slug, t.custom_domain, t.category, t.status, t.uploads_locked, t.subscription_end,
              t.storage_used_bytes, t.storage_limit_bytes, t.billing_cycle, t.plan_slab_id, t.renewal_plan_id, t.addon_storage_bytes,
              coalesce(t.branding_config->>'logo_url', t.logo_url) as logo_url,
              coalesce(t.branding_config->>'primary_color', t.primary_color) as primary_color,
              (select count(*) from public.projects p where p.tenant_id = t.id)::int as projects,
              (select count(*) from public.live_events e where e.tenant_id = t.id)::int as events,
              coalesce((select sum(l.amount_inr) from public.storage_and_billing_ledger l where l.tenant_id = t.id), 0)::float8 as revenue_inr
         from public.tenants t
        order by t.created_at desc`,
    ),
    q<LedgerRow & { tenant_name: string | null }>(
      `select l.*, t.name as tenant_name from public.storage_and_billing_ledger l
         left join public.tenants t on t.id = l.tenant_id order by l.created_at desc limit 6`,
    ),
    q<{ albums_live: number; scans: number; events_live: number; downloads: number; views: number }>(
      `select (select count(*) from public.projects where status = 'published')::int as albums_live,
              (select coalesce(sum(total_scans), 0) from public.projects)::float8 as scans,
              (select count(*) from public.live_events where public.live_event_is_public(id))::int as events_live,
              (select coalesce(sum(total_downloads), 0) from public.live_events)::float8 as downloads,
              (select coalesce(sum(total_guest_views), 0) from public.live_events)::float8 as views`,
    ),
    q<{ revenue: number }>(
      "select coalesce(sum(amount_inr), 0)::float8 as revenue from public.storage_and_billing_ledger where created_at >= date_trunc('month', now())",
    ),
    q<{ total: number; waiting: number; failed: number }>(
      `select count(*)::float8 as total,
              count(*) filter (where index_status in ('pending', 'processing'))::float8 as waiting,
              count(*) filter (where index_status = 'failed')::float8 as failed
         from public.event_photos`,
    ),
  ]);

  // What each partner pays at its next renewal: its plan plus the extra storage it keeps.
  const rows: PartnerRow[] = raw.map((r) => {
    const slab = slabById(r.plan_slab_id);
    return {
      ...r,
      plan_label: slab?.label ?? "No plan",
      renewal_inr: slab ? renewalQuote(slab, Math.floor(r.addon_storage_bytes / GB)).totalInr : 0,
    };
  });

  const totalUsed = rows.reduce((s, r) => s + r.storage_used_bytes, 0);
  const totalLimit = rows.reduce((s, r) => s + r.storage_limit_bytes, 0);
  const revenue = rows.reduce((s, r) => s + r.revenue_inr, 0);
  const monthlyCost = r2MonthlyCostInr(totalUsed);
  // Storage held by studios whose plan has ended: still on the bill, not earning until they renew.
  const idleUsed = rows.filter((r) => daysUntil(r.subscription_end) < 0).reduce((s, r) => s + r.storage_used_bytes, 0);
  const paying = rows.filter((r) => r.status !== "suspended" && r.renewal_inr > 0);
  // Renewals are per plan period; a 6-month plan renews twice a year.
  const yearly = paying.reduce((s, r) => s + r.renewal_inr * (12 / (slabById(raw.find((x) => x.id === r.id)?.plan_slab_id)?.months ?? 12)), 0);
  const upcoming = rows
    .map((r) => ({ r, days: daysUntil(r.subscription_end) }))
    .filter(({ r, days }) => r.status !== "suspended" && days >= -30 && days <= 60)
    .sort((x, y) => x.days - y.days);
  const due30 = upcoming.filter((x) => x.days >= 0 && x.days <= 30);
  const due30Inr = due30.reduce((s, x) => s + x.r.renewal_inr, 0);
  const a = activity[0]!;
  const ph = photos[0]!;
  const names = Object.fromEntries(recent.map((r) => [r.tenant_id, r.tenant_name ?? "Deleted partner"]));

  // Partners per plan, current plans first, then custom and older plans. A paid studio sits on a frozen copy of
  // its plan (paid_…); renewal_plan_id names the catalog plan that copy came from (a custom plan is its own).
  const planOf = (r: Row) => (slabById(r.plan_slab_id) ? (r.renewal_plan_id ?? r.plan_slab_id) : null);
  const isCustom = (id: string | null) => !!id?.startsWith("byo_");
  const planMix = [
    ...CURRENT_PLANS.map((p) => ({ label: p.label, price: p.priceInr, count: raw.filter((r) => planOf(r) === p.id).length })),
    { label: "Custom plans", price: null, count: raw.filter((r) => isCustom(planOf(r))).length },
    { label: "Older plans", price: null, count: raw.filter((r) => { const id = planOf(r); return !!id && !isCustom(id) && !CURRENT_PLANS.some((p) => p.id === id); }).length },
    { label: "No plan yet", price: null, count: raw.filter((r) => !planOf(r)).length },
  ].filter((x) => x.count > 0 || x.price !== null);
  const mixMax = Math.max(1, ...planMix.map((x) => x.count));

  // What needs the super admin's attention, most urgent first.
  const attention: Attention[] = [];
  for (const r of rows) {
    const pct = r.storage_limit_bytes > 0 ? r.storage_used_bytes / r.storage_limit_bytes : 1;
    const days = daysUntil(r.subscription_end);
    if (r.status === "suspended") attention.push({ id: r.id, name: r.name, reason: "Suspended. Albums are offline.", tone: "bad", icon: "suspended" });
    else if (days < 0) attention.push({ id: r.id, name: r.name, reason: `Plan ended ${-days} day${days === -1 ? "" : "s"} ago`, tone: "bad", icon: "plan" });
    else if (pct >= 0.95) attention.push({ id: r.id, name: r.name, reason: `Storage ${Math.round(pct * 100)}% full`, tone: "bad", icon: "storage" });
    else if (days <= 15) attention.push({ id: r.id, name: r.name, reason: `Plan ends in ${days} day${days === 1 ? "" : "s"}`, tone: "warn", icon: "plan" });
    else if (pct >= 0.8) attention.push({ id: r.id, name: r.name, reason: `Storage ${Math.round(pct * 100)}% full`, tone: "warn", icon: "storage" });
    if (r.uploads_locked) attention.push({ id: r.id, name: r.name, reason: "Uploads locked by you", tone: "warn", icon: "locked" });
  }
  if (ph.failed > 0)
    attention.push({ id: null, name: "AI Sort", reason: `${ph.failed.toLocaleString("en-IN")} photo${ph.failed === 1 ? "" : "s"} could not be checked`, tone: "warn", icon: "photos" });
  attention.sort((x, y) => (x.tone === y.tone ? 0 : x.tone === "bad" ? -1 : 1));
  const iconFor = { storage: HardDrive, plan: Clock3, suspended: PauseCircle, locked: Lock, photos: ScanSearch };

  return (
    <>
      <PageHeader
        title="Dashboard"
        action={
          <ButtonLink href="/super-admin/tenants/new" className="hidden md:inline-flex">
            <Plus className="h-5 w-5" /> Add partner
          </ButtonLink>
        }
      />

      {/* Money */}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Earned this month" value={formatInr(month[0]?.revenue ?? 0)} sub={`${formatInr(revenue)} in total`} />
        <Stat label="Yearly recurring" value={formatInr(yearly)} sub={`If all ${paying.length} paying partner${paying.length === 1 ? "" : "s"} renew`} />
        <Stat
          label="Due in 30 days"
          value={formatInr(due30Inr)}
          sub={due30.length ? `${due30.length} partner${due30.length === 1 ? "" : "s"} renewing` : "No renewals due"}
        />
        <Stat label="Storage bill this month" value={formatInr(monthlyCost)} sub={`${formatBytes(totalUsed)} stored on Cloudflare R2${idleUsed > 0 ? ` · ${formatBytes(idleUsed)} by studios whose plan ended` : ""}`} />
      </div>

      <Card className="mb-4">
        <SectionTitle title="Storage given to partners" />
        <StorageMeter used={totalUsed} limit={Math.max(totalLimit, 1)} />
      </Card>

      {/* Action */}
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle title="Needs attention" hint={attention.length ? `${attention.length} item${attention.length === 1 ? "" : "s"}` : undefined} />
          {attention.length ? (
            <ul className="space-y-1.5">
              {attention.slice(0, 8).map((x, i) => {
                const Icon = iconFor[x.icon];
                const body = (
                  <>
                    <span className={x.tone === "bad" ? "text-bad" : "text-warn"}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{x.name}</span>
                      <span className="block truncate text-xs text-white/60">{x.reason}</span>
                    </span>
                    <Badge tone={x.tone}>{x.tone === "bad" ? "Urgent" : "Soon"}</Badge>
                  </>
                );
                return (
                  <li key={`${x.id}-${i}`}>
                    {x.id ? (
                      <Link href={`/super-admin/tenants/${x.id}`} className="flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5 transition hover:bg-white/10">
                        {body}
                        <ChevronRight className="h-4 w-4 shrink-0 text-white/30" />
                      </Link>
                    ) : (
                      <div className="flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="flex items-center gap-2 py-6 text-sm text-white/60">
              <CircleCheck className="h-4 w-4 text-ok" /> No partner is near a limit or a renewal.
            </p>
          )}
        </Card>

        <Card>
          <SectionTitle title="Renewals coming up" />
          {upcoming.length ? (
            <ul className="divide-y divide-white/[0.07]">
              {upcoming.slice(0, 8).map(({ r, days }) => (
                <li key={r.id}>
                  <Link href={`/super-admin/tenants/${r.id}`} className="flex items-center gap-3 py-2.5 transition hover:opacity-80">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{r.name}</span>
                      <span className="block truncate text-xs text-white/60">
                        {r.plan_label}, {days < 0 ? `ended ${formatDate(r.subscription_end)}` : `renews ${formatDate(r.subscription_end)}`}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block text-sm font-semibold tabular-nums">{r.renewal_inr ? formatInr(r.renewal_inr) : "Not set"}</span>
                      <span className={days < 0 ? "block text-xs text-bad" : days <= 15 ? "block text-xs text-warn-soft" : "block text-xs text-white/50"}>
                        {days < 0 ? `${-days}d overdue` : days === 0 ? "today" : `in ${days}d`}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-sm text-white/60">No renewals in the next 60 days.</p>
          )}
        </Card>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle title="Partners by plan" hint={`${rows.length} partner${rows.length === 1 ? "" : "s"} in total`} />
          <ul className="space-y-3">
            {planMix.map((x) => (
              <li key={x.label}>
                <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-semibold">
                    {x.label}
                    {x.price ? <span className="ml-2 text-xs font-normal text-white/50">{formatInr(x.price)} a year</span> : null}
                  </span>
                  <span className="tabular-nums text-white/80">{x.count}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/[0.07]">
                  <div className="h-full rounded-full bg-[var(--brand)]" style={{ width: `${(x.count / mixMax) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <SectionTitle
            title="Recent payments"
            action={
              <Link href="/super-admin/ledger" className="hit relative text-sm font-semibold text-[var(--brand)]">
                View all
              </Link>
            }
          />
          <LedgerTable rows={recent} tenantNames={names} />
        </Card>
      </div>

      {/* Usage */}
      <SectionTitle title="How guests use ShotHut" />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Live AR albums" value={a.albums_live.toLocaleString("en-IN")} />
        <Stat label="Album scans" value={a.scans.toLocaleString("en-IN")} />
        <Stat label="Events live now" value={a.events_live.toLocaleString("en-IN")} />
        <Stat label="Gallery visits" value={a.views.toLocaleString("en-IN")} />
        <Stat label="Photo downloads" value={a.downloads.toLocaleString("en-IN")} />
        <Stat
          label="Event photos"
          value={ph.total.toLocaleString("en-IN")}
          sub={ph.waiting ? `${ph.waiting.toLocaleString("en-IN")} waiting for AI Sort` : "All checked by AI Sort"}
        />
      </div>

      {/* Partners */}
      <SectionTitle title="Partners" />
      {rows.length ? (
        <PartnerList rows={rows} />
      ) : (
        <EmptyState
          icon={<Users className="h-7 w-7" />}
          title="No partners yet"
          text="Add a studio to give them a login and storage."
          action={
            <Link href="/super-admin/tenants/new" className="font-semibold text-[var(--brand)]">
              Add partner
            </Link>
          }
        />
      )}
    </>
  );
}
