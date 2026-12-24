import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, Palette } from "lucide-react";
import { PageHeader } from "@/frontend/components/layout/app-shell";
import { LedgerTable } from "@/frontend/components/admin/ledger-table";
import { ResetMemberPassword } from "@/frontend/components/admin/reset-member-password";
import { StorageAllotment } from "@/frontend/components/admin/storage-allotment";
import { TenantActions } from "@/frontend/components/admin/tenant-actions";
import { Badge } from "@/frontend/components/ui/badge";
import { ButtonLink } from "@/frontend/components/ui/button";
import { Card, SectionTitle, Stat } from "@/frontend/components/ui/card";
import { requireSuperAdminPage } from "@/backend/auth/session";
import { CATEGORY_LABEL, STATUS_LABEL } from "@/shared/billing";
import { q } from "@/backend/database/query";
import { planCatalog, termSettings } from "@/backend/billing/plans";
import type { LedgerRow, Profile, Tenant } from "@/shared/types";
import { daysUntil, formatDate } from "@/shared/utils";

export const metadata: Metadata = { title: "Partner" };
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function TenantPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  await requireSuperAdminPage();
  const { id } = await params;
  const { created } = await searchParams;
  if (!UUID.test(id)) notFound();
  const [tenant] = await q<Tenant>("select * from public.tenants where id = $1", [id]);
  if (!tenant) notFound();
  const [team, ledger, counts] = await Promise.all([
    q<Profile>("select * from public.profiles where tenant_id = $1 order by created_at", [id]),
    q<LedgerRow>("select * from public.storage_and_billing_ledger where tenant_id = $1 order by created_at desc limit 200", [id]),
    q<{ projects: number; published: number; scans: number; events: number; photos: number }>(
      `select (select count(*) from public.projects where tenant_id = $1)::int as projects,
              (select count(*) from public.projects where tenant_id = $1 and status = 'published')::int as published,
              (select coalesce(sum(total_scans), 0) from public.projects where tenant_id = $1)::int as scans,
              (select count(*) from public.live_events where tenant_id = $1)::int as events,
              (select count(*) from public.event_photos where tenant_id = $1)::int as photos`,
      [id],
    ),
  ]);
  const c = counts[0]!;
  const [alloc] = await q<{ paid_inr: number; albums: number; events: number }>(
    `select
       coalesce((select sum(amount_inr) from public.storage_and_billing_ledger where tenant_id = $1), 0)::float8 as paid_inr,
       coalesce((select sum(total_size_bytes) from public.projects where tenant_id = $1), 0)::float8 as albums,
       coalesce((select sum(total_size_bytes) from public.live_events where tenant_id = $1), 0)::float8 as events`,
    [id],
  );
  const days = daysUntil(tenant.subscription_end);
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const loginUrl = tenant.custom_domain ? `https://${tenant.custom_domain}/login` : `${site}/login?studio=${tenant.slug}`;

  return (
    <>
      <ButtonLink href="/super-admin" variant="ghost" size="sm" className="-ml-3 mb-2">
        <ArrowLeft className="h-4 w-4" /> Partners
      </ButtonLink>
      <PageHeader
        title={tenant.name}
        subtitle={`${CATEGORY_LABEL[tenant.category]} · ${tenant.custom_domain ?? tenant.slug}`}
        action={
          <ButtonLink href={`/super-admin/tenants/${tenant.id}/customize`} variant="glass">
            <Palette className="h-4 w-4" /> Customize login & look
          </ButtonLink>
        }
      />
      {created ? (
        <Card className="mb-4 border-ok/30 bg-ok/10">
          <p className="font-semibold">Partner created ✓</p>
          <p className="mt-1 text-sm text-white/70">
            Send the owner their login link: <span className="break-all font-mono text-white">{loginUrl}</span> with the email and temporary password you set.
          </p>
        </Card>
      ) : null}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Status" value={<Badge tone={tenant.status === "active" ? "good" : tenant.status === "quota_locked" ? "warn" : "bad"}>{STATUS_LABEL[tenant.status]}</Badge>} sub={tenant.uploads_locked ? "Uploads locked by admin" : undefined} />
        <Stat label="Plan ends" value={formatDate(tenant.subscription_end)} sub={days >= 0 ? `${days} days left` : `${-days} days ago`} />
        <Stat label="Albums" value={c.projects} sub={`${c.published} live · ${c.scans} scans`} />
        <Stat label="Live events" value={c.events} sub={`${c.photos} photos`} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <StorageAllotment
            tenantId={tenant.id}
            tenantName={tenant.name}
            b={{
              ...alloc!,
              limit: tenant.storage_limit_bytes,
              used: tenant.storage_used_bytes,
              plan: tenant.plan_storage_bytes,
              purchased: tenant.addon_storage_bytes,
              bonus: tenant.bonus_storage_bytes,
              subscription_end: tenant.subscription_end,
            }}
          />
          <Card>
            <SectionTitle title="Team" />
            <ul className="divide-y divide-white/8">
              {team.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{p.full_name ?? "—"}</span>
                    <span className="block truncate text-white/50">{p.email}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge>{p.role === "creator_admin" ? "Owner" : "Editor"}</Badge>
                    <ResetMemberPassword tenantId={tenant.id} member={{ id: p.id, name: p.full_name ?? p.email ?? "this member", email: p.email }} />
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <SectionTitle title="Payments & storage history" />
            <LedgerTable rows={ledger} />
          </Card>
        </div>
        <TenantActions
          catalog={await planCatalog()}
          terms={await termSettings()}
          tenant={{
            id: tenant.id,
            name: tenant.name,
            status: tenant.status,
            uploads_locked: tenant.uploads_locked,
            feature_flags: tenant.feature_flags,
            plan_slab_id: tenant.plan_slab_id,
            plan_storage_bytes: tenant.plan_storage_bytes,
            addon_storage_bytes: tenant.addon_storage_bytes,
            bonus_storage_bytes: tenant.bonus_storage_bytes,
            storage_used_bytes: tenant.storage_used_bytes,
            subscription_end: tenant.subscription_end,
          }}
        />
      </div>
    </>
  );
}
