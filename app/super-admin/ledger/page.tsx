import type { Metadata } from "next";
import { PageHeader } from "@/frontend/components/layout/app-shell";
import { LedgerTable } from "@/frontend/components/admin/ledger-table";
import { Card, Stat } from "@/frontend/components/ui/card";
import { Input, Select } from "@/frontend/components/ui/input";
import { Button } from "@/frontend/components/ui/button";
import { requireSuperAdminPage } from "@/backend/auth/session";
import { EVENT_LABEL, formatBytes, formatInr } from "@/shared/billing";
import { q } from "@/backend/database/query";
import type { LedgerEvent, LedgerRow } from "@/shared/types";

export const metadata: Metadata = { title: "Ledger" };
export const dynamic = "force-dynamic";

export default async function LedgerPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string }> }) {
  await requireSuperAdminPage();
  const sp = await searchParams;
  const term = (sp.q ?? "").trim().slice(0, 100);
  const type = sp.type && sp.type in EVENT_LABEL ? (sp.type as LedgerEvent) : null;
  const rows = await q<LedgerRow & { tenant_name: string | null }>(
    `select l.*, t.name as tenant_name
       from public.storage_and_billing_ledger l
       left join public.tenants t on t.id = l.tenant_id
      where ($1 = '' or t.name ilike '%' || $1 || '%' or l.external_payment_id ilike '%' || $1 || '%' or l.notes ilike '%' || $1 || '%')
        and ($2::text is null or l.event_type::text = $2)
      order by l.created_at desc
      limit 500`,
    [term, type],
  );
  const names = Object.fromEntries(rows.map((r) => [r.tenant_id, r.tenant_name ?? "Deleted partner"]));
  const revenue = rows.reduce((s, r) => s + r.amount_inr, 0);
  const bytes = rows.reduce((s, r) => s + r.storage_bytes_added, 0);
  return (
    <>
      <PageHeader title="Ledger" />
      <form className="mb-4 flex flex-col gap-2 sm:flex-row" role="search">
        <Input name="q" defaultValue={term} placeholder="Search partner, UTR or note" aria-label="Search ledger" className="sm:flex-1" />
        <Select name="type" defaultValue={type ?? ""} aria-label="Entry type" className="sm:w-56">
          <option value="">All entries</option>
          {Object.entries(EVENT_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="glass">
          Search
        </Button>
      </form>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Entries" value={rows.length} sub={rows.length === 500 ? "Showing latest 500" : undefined} />
        <Stat label="Received" value={formatInr(revenue)} />
        <Stat label="Storage granted" value={formatBytes(Math.max(0, bytes))} />
      </div>
      <Card>
        <LedgerTable rows={rows} tenantNames={names} />
      </Card>
    </>
  );
}
