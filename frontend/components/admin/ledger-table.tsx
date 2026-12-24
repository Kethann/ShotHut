import { EVENT_LABEL, formatBytes, formatInr } from "@/shared/billing";
import type { LedgerRow } from "@/shared/types";
import { formatDate } from "@/shared/utils";

const GATEWAY: Record<string, string> = { razorpay: "Razorpay", upi_manual: "UPI", bank_transfer: "Bank" };

export function LedgerTable({ rows, tenantNames }: { rows: LedgerRow[]; tenantNames?: Record<string, string> }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-white/50">No entries yet.</p>;
  return (
    <ul className="divide-y divide-white/8">
      {rows.map((l) => (
        <li key={l.id} className="flex items-start justify-between gap-3 py-3 text-sm">
          <div className="min-w-0">
            <p className="font-semibold">
              {EVENT_LABEL[l.event_type]}
              {tenantNames ? <span className="font-normal text-white/60"> · {tenantNames[l.tenant_id] ?? "Deleted partner"}</span> : null}
            </p>
            <p className="truncate text-xs text-white/50">
              {formatDate(l.created_at)}
              {l.payment_gateway ? ` · ${GATEWAY[l.payment_gateway]}` : ""}
              {l.external_payment_id ? ` · ${l.external_payment_id}` : ""}
              {l.notes ? ` · ${l.notes}` : ""}
            </p>
          </div>
          <div className="shrink-0 text-right tabular-nums">
            <p className={l.storage_bytes_added < 0 ? "font-semibold text-bad" : "font-semibold"}>
              {l.storage_bytes_added < 0 ? "−" : "+"}
              {formatBytes(Math.abs(l.storage_bytes_added))}
            </p>
            <p className="text-xs text-white/50">{l.amount_inr > 0 ? formatInr(l.amount_inr) : "Free"}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
