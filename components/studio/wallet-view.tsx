"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, ArrowUpCircle, CalendarClock, ChevronRight, CreditCard, FlaskConical, HardDrive, Receipt, Tag, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, SectionTitle } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { StorageMeter } from "@/components/ui/storage-meter";
import { useToast } from "@/components/ui/toast";
import {
  addonQuote, addonRatePerGbYear, applyPlanCatalog, bestDiscount, CURRENT_PLANS, discountText, EVENT_LABEL, formatBytes, formatGb, formatInr, GB, RECHARGE_PACKS,
  renewalQuote, renewalShortfall, slabById, upgradeOptions, upgradeQuote, type Discount, type PlanOverride,
} from "@/lib/billing";
import { cn, daysUntil, formatDate } from "@/lib/utils";
import type { LedgerRow } from "@/lib/types";

type Purchase = { kind: "addon"; gb: number } | { kind: "renewal"; slabId: string; keepAddonGb: number; acceptShrink?: boolean } | { kind: "upgrade"; slabId: string };

interface OrderResponse {
  mode: "mock" | "razorpay";
  orderId: string;
  amount: number;
  currency: string;
  description: string;
  studioName: string;
  keyId?: string;
  prefill?: Record<string, string | undefined>;
  error?: string;
}

declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (ev: string, cb: (r: unknown) => void) => void };
  }
}

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Couldn't open the payment window. Check your connection."));
    document.body.appendChild(s);
  });
}

/** A full-size camera JPEG is about 10 MB, so 1 GB holds about 100. Shown as a rough guide only. */
const PHOTOS_PER_GB = 100;

export interface WalletPlan {
  used: number;
  limit: number;
  plan: number;
  addon: number;
  bonus: number;
  slabId: string | null;
  subscriptionEnd: string;
}

export function WalletView({
  p,
  canPay,
  paymentsMode,
  brandColor,
  ledger,
  catalog,
  discounts,
}: {
  p: WalletPlan;
  canPay: boolean;
  paymentsMode: "mock" | "razorpay";
  brandColor: string;
  ledger: LedgerRow[];
  /** The super admin's plan edits, so prices here match checkout. */
  catalog: PlanOverride[];
  /** Discounts running for this studio; checkout applies the same best one. */
  discounts: Discount[];
}) {
  applyPlanCatalog(catalog);
  /** What the studio pays for an amount, after the best discount (same rule as checkout). */
  const offer = (amountInr: number, scope: "plans" | "storage") => {
    const b = bestDiscount(amountInr, discounts, scope);
    return { pay: amountInr - (b?.offInr ?? 0), was: b ? amountInr : null, off: b?.offInr ?? 0, label: b?.discount.label ?? null };
  };
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [mock, setMock] = useState<OrderResponse | null>(null);
  const [renewOpen, setRenewOpen] = useState(false);
  const days = daysUntil(p.subscriptionEnd);
  const ended = days < 0;
  const current = slabById(p.slabId);
  const addonGb = Math.floor(p.addon / GB);
  const bigger = upgradeOptions(current, p.plan);
  // Extra storage: the plain per-GB rate (packs save against it) and the smallest pack that brings usage under 75%.
  const baseRate = addonRatePerGbYear(1);
  const fitGb = p.used / Math.max(1, p.limit) < 0.75 ? null : (RECHARGE_PACKS.find((pk) => p.used / (p.limit + pk.gb * GB) < 0.75)?.gb ?? RECHARGE_PACKS.at(-1)!.gb);

  // Renewal sheet state: defaults to "same plan, keep all extra storage".
  const [renewSlab, setRenewSlab] = useState((current && !current.legacy ? current.id : CURRENT_PLANS[0]!.id));
  const [keepGb, setKeepGb] = useState(addonGb);
  const renewQ = renewalQuote(slabById(renewSlab) ?? CURRENT_PLANS[0]!, keepGb);
  const defaultQ = renewalQuote(current ?? CURRENT_PLANS[0]!, addonGb);
  const defaultOffer = offer(defaultQ.totalInr, "plans");
  const renewOffer = offer(renewQ.totalInr, "plans");
  // A bigger plan that already covers plan + extra storage for less money.
  const betterDeal = CURRENT_PLANS.find((s) => s.id !== current?.id && s.baseGb * GB >= p.plan + p.addon && s.priceInr < defaultQ.totalInr && addonGb > 0);
  const renewPlan = slabById(renewSlab) ?? CURRENT_PLANS[0]!;
  const keptBytes = keepGb >= addonGb ? p.addon : keepGb * GB;
  const afterRenew = renewPlan.baseGb * GB + keptBytes + p.bonus;
  const shortfall = renewalShortfall(p.used, renewPlan, keptBytes, p.bonus);
  // Tied to the exact choice, so a tick given for a small shortfall never carries over to a bigger one.
  const [shrinkOk, setShrinkOk] = useState<string | null>(null);
  const shrinkKey = renewSlab + ":" + keepGb;
  const shrinkAccepted = shortfall === 0 || shrinkOk === shrinkKey;

  async function verify(body: Record<string, string>) {
    const res = await fetch("/api/payments/razorpay/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json()) as { ok?: boolean; duplicate?: boolean; error?: string };
    if (!res.ok) throw new Error(data.error ?? "Payment could not be verified.");
    toast(data.duplicate ? "Payment already applied." : "Payment received. Storage updated.");
    setRenewOpen(false);
    router.refresh();
  }

  async function buy(purchase: Purchase, key: string) {
    setBusy(key);
    try {
      const res = await fetch("/api/payments/razorpay/order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(purchase) });
      const order = (await res.json()) as OrderResponse;
      if (!res.ok) throw new Error(order.error ?? "Couldn't start the payment.");
      if (order.mode === "mock") {
        setMock(order);
        return;
      }
      await loadRazorpay();
      const rz = new window.Razorpay!({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        order_id: order.orderId,
        name: order.studioName,
        description: order.description,
        prefill: order.prefill,
        theme: { color: brandColor },
        handler: (r: Record<string, string>) =>
          void verify({ razorpay_order_id: r.razorpay_order_id!, razorpay_payment_id: r.razorpay_payment_id!, razorpay_signature: r.razorpay_signature! }).catch((e: unknown) =>
            toast(e instanceof Error ? e.message : "Verification failed", "error"),
          ),
      });
      rz.on("payment.failed", () => toast("Payment failed. No money was taken.", "error"));
      rz.open();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Payment error", "error");
    } finally {
      setBusy(null);
    }
  }

  const parts = [
    { label: "Plan", value: p.plan, cls: "bg-[var(--gold)]" },
    { label: "Extra", value: p.addon, cls: "bg-[var(--brand)]" },
    { label: "Bonus", value: Math.max(0, p.bonus), cls: "bg-[var(--color-white)]" },
  ];

  return (
    <div className="space-y-6">
      {/* 1 · Plan + storage */}
      <Card className="overflow-hidden p-0">
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="p-5 md:p-6">
            <p className="flex items-center gap-2 text-sm font-semibold text-white/60"><HardDrive className="h-4 w-4" /> Your storage</p>
            <div className="mt-3"><StorageMeter used={p.used} limit={p.limit} /></div>
            <p className="mt-4 text-xs font-semibold text-white/40">Your {formatGb(p.limit)} GB limit is made of</p>
            <div className="mt-1.5 flex h-1 w-full gap-px overflow-hidden rounded-full bg-white/10" aria-hidden>
              {parts.map((x) => (x.value > 0 ? <div key={x.label} className={cn("h-full", x.cls)} style={{ width: `${(x.value / Math.max(p.limit, 1)) * 100}%` }} /> : null))}
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/60">
              {parts.map((x) => (
                <li key={x.label} className="flex items-center gap-1.5">
                  <span className={cn("h-2 w-2 rounded-full", x.cls)} /> {x.label} <b className="tabular-nums text-white/85">{formatGb(x.value)} GB</b>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-white/45">Uploads pause at the limit. Nothing is deleted.</p>
          </div>
          <div className="flex flex-col justify-between gap-4 border-t border-white/8 bg-white/[0.03] p-5 md:border-l md:border-t-0 md:p-6">
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold text-white/60"><CalendarClock className="h-4 w-4" /> {current?.label ?? "Your plan"}</p>
              <p className={cn("mt-2 text-3xl font-extrabold", ended ? "text-rose-300" : days <= 15 ? "text-amber-200" : "")}>
                {ended ? "Plan ended" : `${days} days left`}
              </p>
              <p className="text-xs text-white/55">{ended ? "Ended" : "Renews"} {formatDate(p.subscriptionEnd)}</p>
            </div>
            <div className="rounded-2xl bg-white/6 p-3.5 text-sm">
              <p className="mb-1.5 text-xs font-semibold text-white/45">Next renewal</p>
              <p className="flex justify-between"><span className="text-white/60">{current?.label ?? "Plan"}</span><span className="tabular-nums">{formatInr(defaultQ.planInr)}</span></p>
              {addonGb > 0 ? (
                <p className="flex justify-between"><span className="text-white/60">Extra {addonGb} GB</span><span className="tabular-nums">{formatInr(defaultQ.addonInr)}</span></p>
              ) : null}
              {defaultOffer.off ? (
                <p className="flex justify-between text-[var(--gold)]"><span>{defaultOffer.label}</span><span className="tabular-nums">−{formatInr(defaultOffer.off)}</span></p>
              ) : null}
              <p className="mt-1.5 flex justify-between border-t border-white/10 pt-1.5 font-bold"><span>Total</span><span className="tabular-nums">{formatInr(defaultOffer.pay)}</span></p>
            </div>
            <Button disabled={!canPay} onClick={() => { setRenewSlab((current && !current.legacy ? current.id : CURRENT_PLANS[0]!.id)); setKeepGb(addonGb); setRenewOpen(true); }}>
              {ended ? "Renew now" : "Renew early"}
            </Button>
          </div>
        </div>
      </Card>

      {betterDeal ? (
        <button
          onClick={() => { setRenewSlab(betterDeal.id); setKeepGb(0); setRenewOpen(true); }}
          disabled={!canPay}
          className="flex w-full items-center gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--gold)_10%,transparent)] px-4 py-3 text-left text-sm text-white/90 ring-1 ring-inset ring-edge transition hover:bg-[color-mix(in_srgb,var(--gold)_16%,transparent)]"
        >
          <TrendingUp className="h-5 w-5 shrink-0 text-[var(--gold)]" />
          <span className="flex-1">
            <b>{betterDeal.label}</b> gives you {betterDeal.baseGb} GB for {formatInr(betterDeal.priceInr)} — less than renewing your plan + extra storage ({formatInr(defaultQ.totalInr)}).
          </span>
          <ChevronRight className="h-4 w-4 shrink-0" />
        </button>
      ) : null}

      {discounts.length ? (
        <ul className="space-y-2">
          {discounts.map((d) => (
            <li key={d.id} className="flex items-center gap-3 rounded-2xl bg-[var(--brand)] px-4 py-3 text-sm text-white">
              <Tag className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">
                <b>{d.label}</b>: {discountText(d)} {d.appliesTo === "plans" ? "plans and renewals" : d.appliesTo === "storage" ? "extra storage" : "everything"}
                {d.endsAt ? <span className="text-white/75">, until {formatDate(d.endsAt)}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {paymentsMode === "mock" ? (
        <p className="flex items-center gap-2 rounded-2xl bg-[color-mix(in_srgb,var(--gold)_10%,transparent)] px-4 py-3 text-sm text-[var(--gold)] ring-1 ring-inset ring-edge">
          <FlaskConical className="h-4 w-4 shrink-0" /> Test mode: payments are simulated locally. No real money is charged.
        </p>
      ) : null}
      {!canPay ? <p className="text-sm text-white/55">Only the studio owner can buy storage or renew.</p> : null}

      {/* 2 · Extra storage (the sidebar's "Buy storage" lands here) */}
      <section id="buy-storage" className="scroll-mt-24">
        <SectionTitle
          title="Add extra storage"
          hint={ended ? "Renew your plan first" : `Lasts until your plan ends on ${formatDate(p.subscriptionEnd)}`}
        />
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
          {RECHARGE_PACKS.map((pk) => {
            const qt = addonQuote(pk.gb, p.subscriptionEnd);
            const o = offer(qt.amountInr, "storage");
            const perGb = Math.round(pk.priceInr / pk.gb);
            const save = Math.round((1 - pk.priceInr / pk.gb / baseRate) * 100);
            const fits = pk.gb === fitGb;
            const tag = fits ? "Fits your usage" : pk.tag;
            // A bigger plan can give at least this much storage for no more money: say so instead of hiding it.
            const viaUpgrade = ended
              ? null
              : bigger
                  .map((b) => ({ b, q: upgradeQuote(current, b, p.subscriptionEnd) }))
                  .find(({ b, q }) => b.baseGb - (current?.baseGb ?? 0) >= pk.gb && q.amountInr > 0 && q.amountInr <= qt.amountInr);
            return (
              <Card key={pk.gb} className={cn("relative flex flex-col gap-3", tag && "ring-1 ring-[var(--gold)]")}>
                {tag ? <Badge tone="gold" className="absolute -top-2.5 right-3">{tag}</Badge> : null}
                <div>
                  <p className="text-3xl font-extrabold tabular-nums">+{pk.gb} <span className="text-base font-semibold text-white/55">GB</span></p>
                  <p className="text-sm text-white/60">About {(pk.gb * PHOTOS_PER_GB).toLocaleString("en-IN")} full-size photos</p>
                </div>
                <dl className="grid gap-1 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-white/50">Per GB a year</dt>
                    <dd className="tabular-nums">
                      ₹{perGb}
                      {save > 0 ? <span className="ml-1.5 font-semibold text-[var(--gold)]">save {save}%</span> : null}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-white/50">Your storage becomes</dt>
                    <dd className="tabular-nums">{formatGb(p.limit + pk.gb * GB)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-white/50">At renewal</dt>
                    <dd className="tabular-nums">{formatInr(qt.yearly)} a year, optional</dd>
                  </div>
                </dl>
                <Button className="mt-auto" disabled={!canPay || ended} loading={busy === `a${pk.gb}`} onClick={() => void buy({ kind: "addon", gb: pk.gb }, `a${pk.gb}`)}>
                  Add for <Price o={o} />
                </Button>
                {viaUpgrade ? (
                  <a href="#upgrade" className="text-xs leading-snug text-[var(--gold)] underline-offset-2 hover:underline">
                    {viaUpgrade.b.label} gives +{viaUpgrade.b.baseGb - (current?.baseGb ?? 0)} GB for {formatInr(viaUpgrade.q.amountInr)}, plus everything in the plan
                  </a>
                ) : null}
              </Card>
            );
          })}
        </div>
      </section>

      {/* 3 · Upgrade */}
      {bigger.length && !ended ? (
        <section id="upgrade" className="scroll-mt-24">
          <SectionTitle title="Upgrade plan" hint="Pay only the difference for the months left" />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {bigger.map((s) => {
              const qt = upgradeQuote(current, s, p.subscriptionEnd);
              const o = offer(qt.amountInr, "plans");
              return (
                <Card key={s.id} className="flex flex-col gap-2">
                  <p className="font-bold">{s.label}</p>
                  <p className="text-sm text-white/55">{s.baseGb} GB · {s.bestFor}</p>
                  <p className="text-xs text-white/45">Renews at {formatInr(s.priceInr)} / {s.months} months</p>
                  <Button variant="glass" className="mt-auto" disabled={!canPay || qt.amountInr < 1} loading={busy === `u${s.id}`} onClick={() => void buy({ kind: "upgrade", slabId: s.id }, `u${s.id}`)}>
                    <ArrowUpCircle className="h-4 w-4" /> Upgrade · <Price o={o} />
                  </Button>
                </Card>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* 4 · History */}
      <section>
        <SectionTitle title="Billing history" />
        <Card className="p-0">
          {ledger.length === 0 ? (
            <p className="p-6 text-center text-sm text-white/55">No payments yet.</p>
          ) : (
            <ul className="divide-y divide-white/8">
              {ledger.map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-5 py-3.5">
                  <Receipt className="h-5 w-5 shrink-0 text-white/40" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{EVENT_LABEL[l.event_type]}{l.storage_bytes_added ? ` · ${l.storage_bytes_added > 0 ? "+" : "−"}${formatBytes(Math.abs(l.storage_bytes_added))}` : ""}</p>
                    <p className="truncate text-xs text-white/50">{formatDate(l.created_at)} · {l.payment_gateway?.replace("_", " ") ?? "—"}{l.notes ? ` · ${l.notes}` : ""}</p>
                  </div>
                  <p className="shrink-0 font-semibold tabular-nums">{formatInr(l.amount_inr)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <Sheet open={renewOpen} onClose={() => setRenewOpen(false)} title="Renew your plan">
        <div className="space-y-4">
          <div className="grid gap-2">
            {CURRENT_PLANS.map((s) => (
              <button
                key={s.id}
                onClick={() => setRenewSlab(s.id)}
                className={cn("flex items-center justify-between rounded-2xl border px-4 py-3 text-left transition", renewSlab === s.id ? "border-[var(--brand)] bg-white/10" : "border-white/10 bg-white/4 hover:bg-white/8")}
              >
                <span>
                  <span className="block font-semibold">{s.label}{s.id === current?.id ? <span className="ml-2 text-xs font-medium text-white/50">current</span> : null}</span>
                  <span className="block text-xs text-white/55">{s.baseGb} GB · {s.months} months · {s.bestFor}</span>
                </span>
                <span className="font-bold tabular-nums">{formatInr(s.priceInr)}</span>
              </button>
            ))}
          </div>
          {addonGb > 0 ? (
            <div className="rounded-2xl bg-white/6 p-4">
              <p className="text-sm font-semibold">Keep extra storage</p>
              <p className="mb-3 text-xs text-white/55">Extra storage: {addonGb} GB</p>
              <div className="flex items-center gap-3">
                <input type="range" min={0} max={addonGb} step={Math.min(10, addonGb)} value={keepGb} onChange={(e) => setKeepGb(Number(e.target.value))} className="flex-1 accent-[var(--brand)]" aria-label="Extra GB to keep" />
                <span className="w-16 text-right font-bold tabular-nums">{keepGb} GB</span>
              </div>
            </div>
          ) : null}
          <div className="space-y-1.5 rounded-2xl bg-white/6 px-4 py-3 text-sm">
            <p className="flex justify-between"><span className="text-white/60">Plan</span><span className="tabular-nums">{formatInr(renewQ.planInr)}</span></p>
            {keepGb > 0 ? <p className="flex justify-between"><span className="text-white/60">Extra {keepGb} GB</span><span className="tabular-nums">{formatInr(renewQ.addonInr)}</span></p> : null}
            {renewOffer.off ? <p className="flex justify-between text-[var(--gold)]"><span>{renewOffer.label}</span><span className="tabular-nums">−{formatInr(renewOffer.off)}</span></p> : null}
            <p className="flex justify-between border-t border-white/10 pt-1.5 font-bold"><span>Total</span><span className="tabular-nums">{formatInr(renewOffer.pay)}</span></p>
            <p className="text-xs text-white/50">Storage after renewal: {formatGb(afterRenew)} GB · you use {formatGb(p.used)} GB</p>
          </div>
          {shortfall > 0 ? (
            <div role="alert" className="space-y-3 rounded-2xl bg-rose-500/12 p-4 text-sm text-rose-100 ring-1 ring-rose-400/40">
              <p className="flex items-start gap-2 font-semibold">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {formatGb(shortfall)} GB of your photos won&apos;t fit and will have to be deleted.
              </p>
              <p className="text-xs text-rose-100/80">
                This choice gives {formatGb(afterRenew)} GB, but you already store {formatGb(p.used)} GB. Until you delete {formatGb(shortfall)} GB, no new
                photos can be uploaded, including live event uploads. Deleted photos can&apos;t be recovered. To avoid this, keep more extra storage or
                pick a bigger plan.
              </p>
              <label className="flex cursor-pointer items-start gap-2.5 text-xs font-medium">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-rose-400"
                  checked={shrinkOk === shrinkKey}
                  onChange={(e) => setShrinkOk(e.target.checked ? shrinkKey : null)}
                />
                I understand I must delete {formatGb(shortfall)} GB of photos after renewing.
              </label>
            </div>
          ) : null}
          <Button
            size="lg"
            className="w-full"
            disabled={!shrinkAccepted}
            loading={busy === "renew"}
            onClick={() => void buy({ kind: "renewal", slabId: renewSlab, keepAddonGb: keepGb, acceptShrink: shortfall > 0 }, "renew")}
          >
            Pay {formatInr(renewOffer.pay)}
          </Button>
        </div>
      </Sheet>

      <Sheet open={!!mock} onClose={() => setMock(null)} title="Test payment">
        {mock ? (
          <div className="space-y-4">
            <div className="rounded-3xl bg-white/6 p-5 text-center">
              <CreditCard className="mx-auto h-8 w-8 text-[var(--brand)]" />
              <p className="mt-2 text-sm text-white/60">{mock.description}</p>
              <p className="text-3xl font-extrabold">{formatInr(mock.amount / 100)}</p>
              <p className="mt-1 text-xs text-white/45">Simulated checkout · local testing only</p>
            </div>
            <Button
              size="lg"
              className="w-full"
              loading={busy === "mock"}
              onClick={async () => {
                setBusy("mock");
                try {
                  await verify({ mock_order_id: mock.orderId });
                  setMock(null);
                } catch (e) {
                  toast(e instanceof Error ? e.message : "Failed", "error");
                } finally {
                  setBusy(null);
                }
              }}
            >
              Pay {formatInr(mock.amount / 100)} (test)
            </Button>
            <Button variant="ghost" className="w-full" onClick={() => { setMock(null); toast("Payment cancelled. Nothing was charged.", "info"); }}>
              Cancel
            </Button>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}

/** A price after discount, with the original struck through when a discount applies. */
function Price({ o }: { o: { pay: number; was: number | null } }) {
  return (
    <span className="inline-flex items-baseline gap-1.5 tabular-nums">
      {o.was !== null ? <s className="text-[0.85em] font-medium opacity-60">{formatInr(o.was)}</s> : null}
      {formatInr(o.pay)}
    </span>
  );
}
