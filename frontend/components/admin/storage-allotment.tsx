"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Gift, HardDrive, IndianRupee, MinusCircle, Plus } from "lucide-react";
import { adminAllotStorage } from "@/app/super-admin/actions";
import { Button } from "@/frontend/components/ui/button";
import { Card, SectionTitle } from "@/frontend/components/ui/card";
import { Field, Input, Select } from "@/frontend/components/ui/input";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";
import { addonQuote, formatGb, formatInr, GB } from "@/shared/billing";
import type { PaymentGateway } from "@/shared/types";
import { cn } from "@/shared/utils";

export interface AllotmentBreakdown {
  limit: number;
  used: number;
  plan: number;
  purchased: number;
  bonus: number;
  subscription_end: string;
  albums: number;
  events: number;
  paid_inr: number;
}

type Mode = "paid" | "free" | "remove";
const QUICK_GB = [10, 50, 100, 250, 500];

function Bar({ parts, total }: { parts: { value: number; className: string; label: string }[]; total: number }) {
  return (
    <div className="flex h-3 w-full overflow-hidden rounded-full bg-white/10" role="img" aria-label={parts.map((p) => `${p.label} ${formatGb(p.value)} GB`).join(", ")}>
      {parts.map((p) =>
        p.value > 0 ? <div key={p.label} className={cn("h-full", p.className)} style={{ width: `${Math.max(1, (p.value / Math.max(total, 1)) * 100)}%` }} /> : null,
      )}
    </div>
  );
}

function Legend({ items }: { items: { className: string; label: string; value: string }[] }) {
  return (
    <ul className="mt-2.5 grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-3">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-2">
          <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", i.className)} />
          <span className="text-white/60">{i.label}</span>
          <span className="ml-auto font-semibold tabular-nums sm:ml-0">{i.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** Super admin: what a partner was given, what they use, and one clear "Allot storage" flow. */
export function StorageAllotment({ tenantId, tenantName, b }: { tenantId: string; tenantName: string; b: AllotmentBreakdown }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("paid");
  const [gb, setGb] = useState(100);
  const price = (v: number) => addonQuote(v, b.subscription_end).amountInr;
  const [amount, setAmount] = useState(() => price(100));
  const [gateway, setGateway] = useState<PaymentGateway>("upi_manual");
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  const free = Math.max(0, b.limit - b.used);
  const other = Math.max(0, b.used - b.albums - b.events);
  const delta = (mode === "remove" ? -1 : 1) * gb * GB;
  const after = Math.max(0, b.limit + delta);
  const belowUsed = after < b.used;

  function pickGb(v: number) {
    setGb(v);
    if (mode === "paid") setAmount(price(v));
  }

  function openSheet(m: Mode) {
    setMode(m);
    setGb(m === "remove" ? 10 : 100);
    setAmount(m === "paid" ? price(100) : 0);
    setRef("");
    setNote("");
    setOpen(true);
  }

  function submit() {
    if (!(gb > 0)) return toast("Enter how many GB.", "error");
    start(async () => {
      const r = await adminAllotStorage({
        tenant_id: tenantId,
        mode,
        gb,
        amount_inr: mode === "paid" ? amount : 0,
        gateway: mode === "paid" ? gateway : null,
        payment_ref: mode === "paid" ? ref : "",
        notes: note || (mode === "free" ? "Free bonus storage" : mode === "remove" ? "Storage removed" : ""),
      });
      if (!r.ok) return toast(r.error, "error");
      toast(mode === "remove" ? `${gb} GB removed from ${tenantName}.` : `${gb} GB allotted to ${tenantName}.`);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Card>
      <SectionTitle
        title="Storage allotment"
        hint={`${formatInr(b.paid_inr)} paid`}
        action={
          <Button size="sm" onClick={() => openSheet("paid")}>
            <Plus className="h-4 w-4" /> Allot storage
          </Button>
        }
      />

      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: "Allotted", value: b.limit },
          { label: "Used", value: b.used },
          { label: "Free", value: free },
        ].map((x) => (
          <div key={x.label} className="rounded-2xl bg-white/5 px-2 py-3">
            <p className="text-xs text-white/50">{x.label}</p>
            <p className="mt-0.5 text-xl font-bold tabular-nums">
              {formatGb(x.value)} <span className="text-sm font-medium text-white/50">GB</span>
            </p>
          </div>
        ))}
      </div>

      <p className="mb-2 mt-5 text-sm font-semibold">Where the allotment came from</p>
      <Bar
        total={b.limit}
        parts={[
          { value: b.plan, className: "bg-[var(--gold)]", label: "Plan" },
          { value: b.purchased, className: "bg-[var(--brand)]", label: "Extra (paid)" },
          { value: Math.max(0, b.bonus), className: "bg-ok", label: "Free bonus" },
        ]}
      />
      <Legend
        items={[
          { className: "bg-[var(--gold)]", label: "Plan", value: `${formatGb(b.plan)} GB` },
          { className: "bg-[var(--brand)]", label: "Extra (paid)", value: `${formatGb(b.purchased)} GB` },
          { className: "bg-ok", label: b.bonus < 0 ? "Adjusted" : "Free bonus", value: `${b.bonus < 0 ? "−" : ""}${formatGb(Math.abs(b.bonus))} GB` },
        ]}
      />

      <p className="mb-2 mt-5 text-sm font-semibold">What it&apos;s used for</p>
      <Bar
        total={Math.max(b.limit, b.used)}
        parts={[
          { value: b.albums, className: "bg-[var(--brand)]", label: "AR albums" },
          { value: b.events, className: "bg-[var(--gold)]", label: "Live events" },
          { value: other, className: "bg-white/40", label: "Other" },
        ]}
      />
      <Legend
        items={[
          { className: "bg-[var(--brand)]", label: "AR albums", value: `${formatGb(b.albums)} GB` },
          { className: "bg-[var(--gold)]", label: "Live events", value: `${formatGb(b.events)} GB` },
          { className: "bg-white/10", label: "Free", value: `${formatGb(free)} GB` },
        ]}
      />

      <div className="mt-5 grid grid-cols-3 gap-2">
        <Button variant="glass" size="sm" onClick={() => openSheet("paid")}>
          <IndianRupee className="h-4 w-4" /> Paid
        </Button>
        <Button variant="glass" size="sm" onClick={() => openSheet("free")}>
          <Gift className="h-4 w-4" /> Free bonus
        </Button>
        <Button variant="ghost" size="sm" onClick={() => openSheet("remove")}>
          <MinusCircle className="h-4 w-4" /> Remove
        </Button>
      </div>

      <Sheet open={open} onClose={() => setOpen(false)} title={`Allot storage · ${tenantName}`}>
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white/6 p-1" role="tablist">
            {(
              [
                ["paid", "Paid", IndianRupee],
                ["free", "Free bonus", Gift],
                ["remove", "Remove", MinusCircle],
              ] as const
            ).map(([m, label, Icon]) => (
              <button
                key={m}
                role="tab"
                aria-selected={mode === m}
                onClick={() => {
                  setMode(m);
                  setAmount(m === "paid" ? price(gb) : 0);
                }}
                className={cn("flex h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold transition", mode === m ? "bg-white text-ink-950" : "text-white/65")}
              >
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold text-white/85">{mode === "remove" ? "How much to remove" : "How much storage"}</p>
            <div className="grid grid-cols-5 gap-1.5">
              {QUICK_GB.map((v) => (
                <button
                  key={v}
                  onClick={() => pickGb(v)}
                  className={cn("h-12 rounded-xl text-sm font-bold transition", gb === v ? "bg-brand-gradient text-on-brand" : "bg-white/8 hover:bg-white/12")}
                >
                  {v} GB
                </button>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <Input type="number" min={1} step={1} inputMode="numeric" value={gb} onChange={(e) => pickGb(Math.max(0, Math.round(Number(e.target.value))))} aria-label="GB" />
              <span className="shrink-0 text-sm text-white/55">GB = {Math.round((gb / 10) * 100) / 100} credits</span>
            </div>
          </div>

          {mode === "paid" ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Amount received (₹)">
                  <Input type="number" min={0} inputMode="numeric" value={amount} onChange={(e) => setAmount(Math.max(0, Number(e.target.value)))} />
                </Field>
                <Field label="Paid via">
                  <Select value={gateway} onChange={(e) => setGateway(e.target.value as PaymentGateway)}>
                    <option value="upi_manual">UPI</option>
                    <option value="bank_transfer">Bank transfer</option>
                    <option value="razorpay">Razorpay</option>
                  </Select>
                </Field>
              </div>
              <Field label="Payment reference (UTR)" hint="Optional">
                <Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Optional" />
              </Field>
            </>
          ) : (
            <Field label="Reason">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === "free" ? "Festive bonus / goodwill" : "Correction"} />
            </Field>
          )}

          <div className={cn("flex items-center gap-3 rounded-2xl px-4 py-3", belowUsed ? "bg-bad/15" : "bg-white/6")}>
            <HardDrive className="h-5 w-5 shrink-0 text-white/60" />
            <p className="text-sm">
              Allotted <b className="tabular-nums">{formatGb(b.limit)} GB</b> → <b className="tabular-nums">{formatGb(after)} GB</b>
              {belowUsed ? <span className="block text-xs text-bad-soft">Below what they already use ({formatGb(b.used)} GB) — their uploads will stop until they free space.</span> : null}
            </p>
          </div>

          <Button size="lg" variant={mode === "remove" ? "danger" : "primary"} className="w-full" loading={pending} disabled={!(gb > 0)} onClick={submit}>
            {mode === "paid" ? `Add ${gb} GB · ${formatInr(amount)}` : mode === "free" ? `Give ${gb} GB free` : `Remove ${gb} GB`}
          </Button>
        </div>
      </Sheet>
    </Card>
  );
}
