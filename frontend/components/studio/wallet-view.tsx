"use client";
import { scheduleNextPlan } from "@/app/studio/wallet/actions";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowUpCircle, CalendarClock, CreditCard, FlaskConical, HardDrive, Receipt, Tag } from "lucide-react";
import { Badge } from "@/frontend/components/ui/badge";
import { Button } from "@/frontend/components/ui/button";
import { Card, SectionTitle } from "@/frontend/components/ui/card";
import { Sheet } from "@/frontend/components/ui/sheet";
import { StorageMeter } from "@/frontend/components/ui/storage-meter";
import { useToast } from "@/frontend/components/ui/toast";
import {
  addonQuote, addonRatePerGbYear, applyPlanCatalog, bestDiscount, CURRENT_PLANS, discountText, EVENT_LABEL, formatBytes, formatGb, formatInr, GB, RECHARGE_PACKS,
  customQuote, isEventPass, planSummary, renewalQuote, renewalShortfall, slabById, upgradeOptions, type CustomSpec, type Discount, type PlanOverride, type TermSettings,
} from "@/shared/billing";
import { cn, daysUntil, formatDate } from "@/shared/utils";
import { isMobileApp } from "@/frontend/browser/native/platform";
import type { LedgerRow } from "@/shared/types";
import { CustomPlanBuilder, DEFAULT_CUSTOM, YearPicker } from "@/frontend/components/billing/term-controls";

type Purchase =
  | { kind: "addon"; gb: number }
  | { kind: "renewal"; slabId: string; keepAddonGb: number; acceptShrink?: boolean; years?: number }
  | { kind: "custom"; spec: CustomSpec; years: number; acceptShrink?: boolean }
  | { kind: "upgrade"; slabId: string };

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
  renewalPlanId: string | null;
  scheduledPlanId: string | null;
}

export function WalletView({
  p,
  canPay: ownerCanPay,
  paymentsMode,
  brandColor,
  ledger,
  catalog,
  discounts,
  terms,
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
  /** Multi-year discount, longest term and custom plan rates. */
  terms: TermSettings;
}) {
  applyPlanCatalog(catalog);
  /** What the studio pays for an amount, after the best discount (same rule as checkout). */
  const offer = (amountInr: number, scope: "plans" | "storage") => {
    const b = bestDiscount(amountInr, discounts, scope);
    return { pay: amountInr - (b?.offInr ?? 0), was: b ? amountInr : null, off: b?.offInr ?? 0, label: b?.discount.label ?? null };
  };
  const router = useRouter();
  const toast = useToast();
  // Google Play and the App Store require their own billing for digital plans bought inside an app, and
  // forbid pointing to other ways to pay. So the phone apps show the plan but never sell it; the website
  // and the desktop app sell as usual. Checked after mount: the server render can't know.
  const [inMobileApp, setInMobileApp] = useState(false);
  useEffect(() => setInMobileApp(isMobileApp()), []);
  const canPay = ownerCanPay && !inMobileApp;
  const [busy, setBusy] = useState<string | null>(null);
  const [mock, setMock] = useState<OrderResponse | null>(null);
  const [renewOpen, setRenewOpen] = useState(false);
  const days = daysUntil(p.subscriptionEnd);
  const ended = new Date(p.subscriptionEnd).getTime() <= Date.now();
  const current = slabById(p.slabId);
  const nextPlan = CURRENT_PLANS.find((s) => s.id === (p.scheduledPlanId ?? p.renewalPlanId ?? p.slabId));
  const addonGb = Math.floor(p.addon / GB);
  const bigger = upgradeOptions(current, p.plan);
  // Extra storage: the plain per-GB rate (packs save against it) and the smallest pack that brings usage under 75%.
  const baseRate = addonRatePerGbYear(1);
  const fitGb = p.used / Math.max(1, p.limit) < 0.75 ? null : (RECHARGE_PACKS.find((pk) => p.used / (p.limit + pk.gb * GB) < 0.75)?.gb ?? RECHARGE_PACKS[RECHARGE_PACKS.length - 1]!.gb);

  // Renewal sheet state: defaults to "same plan, keep all extra storage".
  const [renewSlab, setRenewSlab] = useState((nextPlan?.id ?? CURRENT_PLANS[0]!.id));
  const [keepGb, setKeepGb] = useState(addonGb);
  const [years, setYears] = useState(1);
  const [spec, setSpec] = useState<CustomSpec>(() => ({ ...DEFAULT_CUSTOM, gb: Math.max(DEFAULT_CUSTOM.gb, Math.ceil(p.used / GB / 100) * 100) }));
  const [customYears, setCustomYears] = useState(terms.customMinYears);
  const isCustom = renewSlab === "custom";
  const customQ = customQuote(spec, customYears, terms);
  // An event pass is one event at a time: never several "years" of it.
  const renewYears = ended && !isEventPass(slabById(renewSlab)) ? years : 1;
  const renewQ = renewalQuote(slabById(renewSlab) ?? CURRENT_PLANS[0]!, isCustom ? 0 : keepGb, renewYears, terms);
  const defaultQ = renewalQuote(nextPlan ?? CURRENT_PLANS[0]!, addonGb);
  const defaultOffer = offer(defaultQ.totalInr, "plans");
  const renewOffer = offer(isCustom ? customQ.totalInr : renewQ.totalInr, "plans");
  const renewPlan = slabById(renewSlab) ?? CURRENT_PLANS[0]!;
  const keptBytes = isCustom ? 0 : keepGb >= addonGb ? p.addon : keepGb * GB;
  const afterRenew = (isCustom ? spec.gb : renewPlan.baseGb) * GB + keptBytes + p.bonus;
  const shortfall = isCustom ? Math.max(0, p.used - afterRenew) : renewalShortfall(p.used, renewPlan, keptBytes, p.bonus);
  // Tied to the exact choice, so a tick given for a small shortfall never carries over to a bigger one.
  const [shrinkOk, setShrinkOk] = useState<string | null>(null);
  const shrinkKey = isCustom ? `custom:${spec.gb}` : renewSlab + ":" + keepGb;
  const shrinkAccepted = shortfall === 0 || shrinkOk === shrinkKey;

  async function schedule(id: string | null) {
    setBusy("renew");
    try {
      const result = await scheduleNextPlan(id);
      if (!result.ok) throw new Error(result.error);
      toast(id ? "Plan scheduled for renewal. Nothing charged now." : "Scheduled change cancelled.");
      setRenewOpen(false);
      router.refresh();
    } catch (e) { toast(e instanceof Error ? e.message : "Could not save the change.", "error"); }
    finally { setBusy(null); }
  }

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
            <details className="mt-4"><summary className="cursor-pointer text-xs font-semibold text-white/60">Storage breakdown</summary>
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
            </details>
            <p className="mt-3 text-xs text-white/45">Uploads pause at the limit. Nothing is deleted.</p>
          </div>
          <div className="flex flex-col justify-between gap-4 border-t border-white/8 bg-white/[0.03] p-5 md:border-l md:border-t-0 md:p-6">
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold text-white/60"><CalendarClock className="h-4 w-4" /> {current?.label ?? "Your plan"}</p>
              <p className={cn("mt-2 text-3xl font-extrabold", ended ? "text-bad" : days <= 15 ? "text-warn-soft" : "")}>
                {ended ? "Plan ended" : `${days} days left`}
              </p>
              <p className="text-xs text-white/55">{ended ? "Ended" : "Renewal due"} {formatDate(p.subscriptionEnd)}</p>
            </div>
            {nextPlan ? <div className="rounded-2xl bg-white/6 p-3.5 text-sm">
              <p className="mb-1.5 text-xs font-semibold text-white/45">{p.scheduledPlanId ? "Scheduled for renewal" : "Next renewal estimate"}</p>
              <p className="flex justify-between gap-3"><span className="text-white/60">{nextPlan.label}</span><span className="shrink-0 tabular-nums">{formatInr(defaultQ.planInr)}</span></p>
              {addonGb > 0 ? (
                <p className="flex justify-between"><span className="text-white/60">Extra {addonGb} GB</span><span className="tabular-nums">{formatInr(defaultQ.addonInr)}</span></p>
              ) : null}
              {defaultOffer.off ? (
                <p className="flex justify-between text-[var(--gold)]"><span>{defaultOffer.label}</span><span className="tabular-nums">−{formatInr(defaultOffer.off)}</span></p>
              ) : null}
              <p className="mt-1.5 flex justify-between border-t border-white/10 pt-1.5 font-bold"><span>Total</span><span className="tabular-nums">{formatInr(defaultOffer.pay)}</span></p>
            </div> : null}
            <p className="text-xs text-white/50">{ended ? "Renew to start the selected plan." : `Starts when you renew on ${formatDate(p.subscriptionEnd)}.`} No automatic charges.</p>
            {p.scheduledPlanId && !ended ? <Button variant="ghost" disabled={!canPay || busy !== null} onClick={() => void schedule(null)}>Cancel scheduled change</Button> : null}
            {!nextPlan ? <p role="status" className="text-xs text-warn-soft">Your old plan is no longer sold. Choose a new one.</p> : null}
            <Button disabled={!canPay} onClick={() => { setRenewSlab((nextPlan?.id ?? CURRENT_PLANS[0]!.id)); setKeepGb(addonGb); setRenewOpen(true); }}>
              {ended ? "Renew now" : "Choose next plan"}
            </Button>
          </div>
        </div>
      </Card>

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
      {inMobileApp ? <p className="text-sm text-white/55">Plans and storage can’t be bought in the app.</p> : !canPay ? <p className="text-sm text-white/55">Only the studio owner can buy storage or renew.</p> : null}

      {/* 2 · Extra storage (the sidebar's "Buy storage" lands here) */}
      <section id="buy-storage" className="scroll-mt-24">
        <SectionTitle
          title="Add extra storage"
          hint={ended ? "Renew your plan first" : `Lasts until your plan ends on ${formatDate(p.subscriptionEnd)}`}
        />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {RECHARGE_PACKS.map((pk) => {
            const qt = addonQuote(pk.gb, p.subscriptionEnd);
            const o = offer(qt.amountInr, "storage");
            const perGb = Math.round(pk.priceInr / pk.gb);
            const save = Math.round((1 - pk.priceInr / pk.gb / baseRate) * 100);
            const fits = pk.gb === fitGb;
            const tag = fits ? "Fits your usage" : pk.tag;
            return (
              <Card key={pk.gb} className={cn("relative flex flex-col gap-3", tag && "ring-1 ring-[var(--gold)]")}>
                {tag ? <Badge tone="gold" className="absolute -top-2.5 right-3">{tag}</Badge> : null}
                <div>
                  <p className="text-3xl font-extrabold tabular-nums">+{pk.gb} <span className="text-base font-semibold text-white/55">GB</span></p>
                  <p className="text-sm text-white/60">About {(pk.gb * PHOTOS_PER_GB).toLocaleString("en-IN")} full-size photos</p>
                </div>
                <details><summary className="cursor-pointer text-xs text-white/60">Price and storage details</summary>
                <dl className="mt-2 grid gap-1 text-xs">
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
                </dl></details>
                <Button className="mt-auto" disabled={!canPay || ended} loading={busy === `a${pk.gb}`} onClick={() => void buy({ kind: "addon", gb: pk.gb }, `a${pk.gb}`)}>
                  Add for <Price o={o} />
                </Button>

              </Card>
            );
          })}
        </div>
      </section>

      {/* 3 · Upgrade */}
      {bigger.length && !ended ? (
        <details id="upgrade" className="scroll-mt-24 rounded-2xl border border-white/10 p-4">
          <summary className="cursor-pointer text-sm font-semibold">Compare upgrade options</summary><div className="mt-4">
          <SectionTitle title="Upgrade plan" hint="Starts at your next renewal. No charge now." />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {bigger.map((s) => {
              return (
                <Card key={s.id} className="flex flex-col gap-2">
                  <p className="font-bold">{s.label}</p>
                  <p className="text-sm text-white/55">{planSummary(s)}</p>
                  <p className="text-xs text-white/45">Renews at {formatInr(s.priceInr)} / {s.months} months</p>
                  <Button variant="glass" className="mt-auto" disabled={!canPay || busy !== null} loading={busy === `u${s.id}`} onClick={() => { setRenewSlab(s.id); setKeepGb(addonGb); setRenewOpen(true); }}>
                    <ArrowUpCircle className="h-4 w-4" /> Choose for renewal
                  </Button>
                </Card>
              );
            })}
          </div>
          </div>
        </details>
      ) : null}

      {/* 4 · History */}
      <details className="rounded-2xl border border-white/10 p-4">
        <summary className="cursor-pointer text-sm font-semibold">Billing history ({ledger.length})</summary><div className="mt-4">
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
        </div>
      </details>

      <Sheet open={renewOpen} onClose={() => { if (!busy) setRenewOpen(false); }} title={ended ? "Renew your plan" : "Choose your next plan"}>
        <div className="space-y-4">
          <p className="text-sm text-white/60">{ended ? "Choose a plan, check the total, then pay to renew." : "Choose a plan, then confirm. Nothing to pay today; you pay when you renew."}</p>
          <fieldset disabled={busy !== null} className="grid gap-2" aria-label="Choose a plan">
            {CURRENT_PLANS.map((s) => (
              <button
                key={s.id}
                onClick={() => setRenewSlab(s.id)}
                aria-pressed={renewSlab === s.id}
                className={cn("flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition", renewSlab === s.id ? "border-[var(--brand)] bg-white/10" : "border-white/10 bg-white/4 hover:bg-white/8")}
              >
                <span>
                  <span className="block font-semibold">{s.label}{s.id === current?.id ? <span className="ml-2 text-xs font-medium text-white/50">current</span> : null}</span>
                  <span className="block text-xs text-white/55">{planSummary(s)}</span>
                </span>
                <span className="shrink-0 font-bold tabular-nums">{formatInr(s.priceInr)}</span>
              </button>
            ))}
            {ended ? (
              <button
                onClick={() => setRenewSlab("custom")}
                aria-pressed={isCustom}
                className={cn("flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition", isCustom ? "border-[var(--brand)] bg-white/10" : "border-white/10 bg-white/4 hover:bg-white/8")}
              >
                <span>
                  <span className="block font-semibold">Custom plan</span>
                  <span className="block text-xs text-white/55">Pick the features, storage, cameras and logins you need{terms.customMinYears > 1 ? ` · ${terms.customMinYears}+ years` : ""}</span>
                </span>
              </button>
            ) : null}
          </fieldset>
          {isCustom ? (
            <CustomPlanBuilder spec={spec} onSpec={setSpec} years={customYears} onYears={setCustomYears} terms={terms} plans={CURRENT_PLANS.filter((s) => !isEventPass(s))} onChoosePlan={(id) => setRenewSlab(id)} />
          ) : ended && !isEventPass(slabById(renewSlab)) ? (
            <YearPicker value={years} onChange={setYears} terms={terms} />
          ) : null}
          {ended && addonGb > 0 && !isCustom ? (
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
            {isCustom ? (
              <>
                <p className="flex justify-between"><span className="text-white/60">Custom plan, {customYears} year{customYears === 1 ? "" : "s"}</span><span className="tabular-nums">{formatInr(customQ.listInr)}</span></p>
                {customQ.offInr > 0 ? <p className="flex justify-between text-ok"><span>Multi-year discount</span><span className="tabular-nums">−{formatInr(customQ.offInr)}</span></p> : null}
              </>
            ) : (
              <>
                <p className="flex justify-between"><span className="text-white/60">Plan{renewQ.years > 1 ? `, ${renewQ.years} years` : ""}</span><span className="tabular-nums">{formatInr(renewQ.planInr)}</span></p>
                {keepGb > 0 ? <p className="flex justify-between"><span className="text-white/60">Extra {keepGb} GB</span><span className="tabular-nums">{formatInr(renewQ.addonInr)}</span></p> : null}
                {renewQ.offInr > 0 ? <p className="flex justify-between text-ok"><span>Multi-year discount</span><span className="tabular-nums">−{formatInr(renewQ.offInr)}</span></p> : null}
              </>
            )}
            {renewOffer.off ? <p className="flex justify-between text-[var(--gold)]"><span>{renewOffer.label}</span><span className="tabular-nums">−{formatInr(renewOffer.off)}</span></p> : null}
            <p className="flex flex-wrap justify-between gap-2 border-t border-white/10 pt-1.5 font-bold"><span>{ended ? "Total to pay" : "Estimated renewal total"}</span><span className="tabular-nums">{formatInr(renewOffer.pay)}</span></p>
            <p className="text-xs text-white/50">Storage after renewal: {formatGb(afterRenew)} GB · you use {formatGb(p.used)} GB</p>
          </div>
          {ended && shortfall > 0 ? (
            <div role="alert" className="space-y-3 rounded-2xl bg-bad/12 p-4 text-sm text-bad-soft ring-1 ring-bad/40">
              <p className="flex items-start gap-2 font-semibold">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {formatGb(shortfall)} GB of your photos won&apos;t fit and will have to be deleted.
              </p>
              <p className="text-xs text-bad-soft/80">
                You&apos;d have {formatGb(afterRenew)} GB but already use {formatGb(p.used)} GB. Uploads stop until you delete the rest. Keep more
                storage or pick a bigger plan to avoid this.
              </p>
              <label className="flex cursor-pointer items-start gap-2.5 text-xs font-medium">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-bad"
                  checked={shrinkOk === shrinkKey}
                  onChange={(e) => setShrinkOk(e.target.checked ? shrinkKey : null)}
                />
                I understand I must delete {formatGb(shortfall)} GB of photos after renewing.
              </label>
            </div>
          ) : null}
          {!ended ? <p className="text-sm text-white/60">Starts when you renew on {formatDate(p.subscriptionEnd)}. Nothing changes until then.</p> : null}
          <Button
            size="lg"
            className="w-full"
            disabled={!canPay || (ended && !shrinkAccepted)}
            loading={busy === "renew"}
            onClick={() =>
              void (!ended
                ? schedule(renewSlab)
                : isCustom
                  ? buy({ kind: "custom", spec, years: customYears, acceptShrink: shortfall > 0 }, "renew")
                  : buy({ kind: "renewal", slabId: renewSlab, keepAddonGb: keepGb, acceptShrink: shortfall > 0, years: renewYears }, "renew"))
            }
          >
            {ended ? `Pay ${formatInr(renewOffer.pay)}` : "Confirm next plan"}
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
