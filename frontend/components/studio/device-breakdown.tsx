import { Monitor, Smartphone, Tablet } from "lucide-react";
import { Card, SectionTitle } from "@/frontend/components/ui/card";

export interface DeviceStatRow {
  device: "phone" | "tablet" | "desktop";
  os: string;
  views: number;
}

const KINDS = [
  { id: "phone", label: "Phones", Icon: Smartphone },
  { id: "tablet", label: "Tablets", Icon: Tablet },
  { id: "desktop", label: "Computers", Icon: Monitor },
] as const;

/** Visits by device type and system. Anonymous counts only: nobody's identity is known or stored. */
export function DeviceBreakdown({ rows, hint }: { rows: DeviceStatRow[]; hint?: string }) {
  const total = rows.reduce((s, r) => s + r.views, 0);
  const byKind = (id: string) => rows.filter((r) => r.device === id).reduce((s, r) => s + r.views, 0);
  const systems = new Map<string, number>();
  for (const r of rows) systems.set(r.os, (systems.get(r.os) ?? 0) + r.views);
  const sortedSystems = [...systems.entries()].sort((a, b) => b[1] - a[1]);
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);

  return (
    <Card>
      <SectionTitle title="Views by device" hint={hint} />
      {total === 0 ? (
        <p className="text-sm text-white/50">No views yet. They appear here once guests open it.</p>
      ) : (
        <>
          <ul className="space-y-3">
            {KINDS.map(({ id, label, Icon }) => {
              const n = byKind(id);
              return (
                <li key={id}>
                  <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                    <span className="flex items-center gap-2 font-medium">
                      <Icon className="h-4 w-4 text-white/60" aria-hidden /> {label}
                    </span>
                    <span className="tabular-nums text-white/70">
                      {n} <span className="text-white/40">· {pct(n)}%</span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/8" role="presentation">
                    <div className="bg-brand-gradient h-full rounded-full" style={{ width: `${pct(n)}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2" aria-label="Systems">
            {sortedSystems.map(([os, n]) => (
              <span key={os} className="rounded-full bg-white/8 px-3 py-1 text-xs text-white/70">
                {os} <span className="tabular-nums text-white/45">{n}</span>
              </span>
            ))}
          </div>
          <p className="mt-3 text-xs text-white/40">{total} visits counted. Only the type of device is recorded, never who the guest is.</p>
        </>
      )}
    </Card>
  );
}
