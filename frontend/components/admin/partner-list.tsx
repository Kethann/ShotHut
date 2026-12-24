"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronRight, Lock, Search } from "lucide-react";
import { Badge } from "@/frontend/components/ui/badge";
import { Card } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { StorageMeter } from "@/frontend/components/ui/storage-meter";
import { CATEGORY_LABEL, formatInr, STATUS_LABEL } from "@/shared/billing";
import type { BillingCycle, TenantCategory, TenantStatus } from "@/shared/types";
import { cn, daysUntil, formatDate } from "@/shared/utils";

export interface PartnerRow {
  id: string;
  name: string;
  slug: string;
  custom_domain: string | null;
  category: TenantCategory;
  status: TenantStatus;
  uploads_locked: boolean;
  subscription_end: string;
  storage_used_bytes: number;
  storage_limit_bytes: number;
  billing_cycle: BillingCycle;
  logo_url: string | null;
  primary_color: string;
  projects: number;
  events: number;
  revenue_inr: number;
  /** The partner's plan name, e.g. "Professional". */
  plan_label: string;
  /** What the next renewal costs: plan plus kept extra storage. 0 without a plan. */
  renewal_inr: number;
}

type Tab = "all" | TenantCategory;
const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "wedding_studio", label: CATEGORY_LABEL.wedding_studio },
  { id: "album_lab", label: CATEGORY_LABEL.album_lab },
  { id: "commercial_printer", label: CATEGORY_LABEL.commercial_printer },
];

const statusTone: Record<TenantStatus, "good" | "warn" | "bad"> = { active: "good", quota_locked: "warn", expired: "bad", suspended: "bad" };

export function PartnerList({ rows }: { rows: PartnerRow[] }) {
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: rows.length, wedding_studio: 0, album_lab: 0, commercial_printer: 0 };
    for (const r of rows) c[r.category]++;
    return c;
  }, [rows]);
  const shown = useMemo(() => {
    const term = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (tab === "all" || r.category === tab) &&
        (!term || r.name.toLowerCase().includes(term) || r.slug.includes(term) || (r.custom_domain ?? "").includes(term)),
    );
  }, [rows, tab, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "h-10 shrink-0 rounded-full px-4 text-sm font-semibold transition",
                tab === t.id ? "bg-white text-ink-950" : "bg-white/8 text-white/70 hover:bg-white/12",
              )}
            >
              {t.label} <span className="opacity-60">{counts[t.id]}</span>
            </button>
          ))}
        </div>
        <label className="relative md:w-72">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search partners" className="pl-11" aria-label="Search partners" />
        </label>
      </div>

      {shown.length === 0 ? <p className="py-10 text-center text-sm text-white/50">No partners match.</p> : null}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {shown.map((r) => {
          const days = daysUntil(r.subscription_end);
          return (
            <Link key={r.id} href={`/super-admin/tenants/${r.id}`} className="group">
              <Card className="h-full transition group-hover:bg-white/10">
                <div className="flex items-start gap-3">
                  {r.logo_url ? (
                    <img src={r.logo_url} alt="" className="h-12 w-12 shrink-0 rounded-2xl object-cover" />
                  ) : (
                    <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-lg font-extrabold text-white" style={{ background: r.primary_color }}>
                      {r.name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-bold">{r.name}</p>
                      <Badge tone={statusTone[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                      {r.uploads_locked ? (
                        <Badge tone="warn">
                          <Lock className="h-3 w-3" /> Uploads locked
                        </Badge>
                      ) : null}
                    </div>
                    <p className="truncate text-sm text-white/75">{r.plan_label}</p>
                    <p className="truncate text-xs text-white/50">
                      {CATEGORY_LABEL[r.category]}, {r.projects} album{r.projects === 1 ? "" : "s"}, {r.events} live event{r.events === 1 ? "" : "s"}
                    </p>
                  </div>
                  <ChevronRight className="mt-3 h-5 w-5 shrink-0 text-white/30 transition group-hover:translate-x-0.5 group-hover:text-white/70" />
                </div>
                <StorageMeter used={r.storage_used_bytes} limit={r.storage_limit_bytes} compact className="mt-4" />
                <div className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-white/60">
                  <span className={days < 0 ? "text-bad" : days <= 15 ? "text-warn-soft" : undefined}>
                    {days >= 0 ? `Renews ${formatDate(r.subscription_end)}` : `Ended ${formatDate(r.subscription_end)}`}
                    {r.renewal_inr ? ` for ${formatInr(r.renewal_inr)}` : ""}
                  </span>
                  <span>Paid {formatInr(r.revenue_inr)} so far</span>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
