"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ArrowUpCircle, CalendarClock, CalendarPlus, Lock, LockOpen, PauseCircle, PlayCircle } from "lucide-react";
import { adminChangePlan, adminExtendPlan, setSuspended, setUploadsLocked, updateFlags, type ActionResult } from "@/app/super-admin/actions";
import { Button } from "@/components/ui/button";
import { Card, SectionTitle } from "@/components/ui/card";
import { Field, Input, Select, Toggle } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { applyPlanCatalog, formatGb, formatInr, GB, CURRENT_PLANS, type PlanOverride, renewalQuote, slabById, upgradeQuote, upgradeOptions } from "@/lib/billing";
import type { FeatureFlags, PaymentGateway, TenantStatus } from "@/lib/types";
import { cn, formatDate } from "@/lib/utils";

const FLAG_LABELS: { key: keyof FeatureFlags; label: string }[] = [
  { key: "enable_3d_shaders", label: "3D effects" },
  { key: "enable_360_webxr", label: "360° tours" },
  { key: "enable_cta_analytics", label: "Buttons & analytics" },
  { key: "enable_sub_clients", label: "Sub-clients" },
];

export interface TenantPlanState {
  id: string;
  name: string;
  status: TenantStatus;
  uploads_locked: boolean;
  feature_flags: FeatureFlags;
  plan_slab_id: string | null;
  plan_storage_bytes: number;
  addon_storage_bytes: number;
  bonus_storage_bytes: number;
  storage_used_bytes: number;
  subscription_end: string;
}

export function TenantActions({ tenant, catalog }: { tenant: TenantPlanState; catalog: PlanOverride[] }) {
  applyPlanCatalog(catalog);
  const router = useRouter();
  const toast = useToast();
  const [sheet, setSheet] = useState<null | "renew" | "upgrade">(null);
  const [pending, start] = useTransition();
  const [flags, setFlags] = useState(tenant.feature_flags);

  const current = slabById(tenant.plan_slab_id);
  const ownedAddonGb = Math.floor(tenant.addon_storage_bytes / GB);
  const bigger = upgradeOptions(current, tenant.plan_storage_bytes);

  const [slabId, setSlabId] = useState((current && !current.legacy ? current.id : CURRENT_PLANS[0]!.id));
  const [keepGb, setKeepGb] = useState(ownedAddonGb);
  const [amount, setAmount] = useState(0);
  const [gateway, setGateway] = useState<PaymentGateway>("upi_manual");
  const [ref, setRef] = useState("");

  const slab = slabById(slabId) ?? CURRENT_PLANS[0]!;
  const quote = useMemo(() => {
    if (sheet === "upgrade") return { total: upgradeQuote(current, slab, tenant.subscription_end).amountInr, newLimit: slab.baseGb * GB + tenant.addon_storage_bytes + tenant.bonus_storage_bytes };
    const r = renewalQuote(slab, keepGb);
    return { total: r.totalInr, plan: r.planInr, addon: r.addonInr, newLimit: slab.baseGb * GB + Math.min(keepGb * GB, tenant.addon_storage_bytes) + tenant.bonus_storage_bytes };
  }, [sheet, current, slab, keepGb, tenant]);

  function openSheet(kind: "renew" | "upgrade") {
    const s = kind === "upgrade" ? (bigger[0] ?? CURRENT_PLANS[0]!) : (current && !current.legacy ? current : CURRENT_PLANS[0]!);
    setSlabId(s.id);
    setKeepGb(ownedAddonGb);
    setAmount(kind === "upgrade" ? upgradeQuote(current, s, tenant.subscription_end).amountInr : renewalQuote(s, ownedAddonGb).totalInr);
    setRef("");
    setSheet(kind);
  }
  function pick(id: string, keep = keepGb) {
    const s = slabById(id);
    if (!s) return;
    setSlabId(id);
    setAmount(sheet === "upgrade" ? upgradeQuote(current, s, tenant.subscription_end).amountInr : renewalQuote(s, keep).totalInr);
  }

  function act(fn: () => Promise<ActionResult>, ok: string) {
    start(async () => {
      const r = await fn();
      if (!r.ok) return toast(r.error, "error");
      toast(ok);
      setSheet(null);
      router.refresh();
    });
  }

  const big = "h-auto min-h-14 justify-start rounded-2xl px-4 py-3 text-left";
  const belowUsed = quote.newLimit < tenant.storage_used_bytes;

  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <SectionTitle title="Plan & access" hint={`${current?.label ?? "Custom plan"} · until ${formatDate(tenant.subscription_end)}`} />
        <Button variant="primary" className={cn(big, "w-full")} onClick={() => openSheet("renew")}>
          <CalendarPlus className="h-5 w-5" /> Renew plan
        </Button>
        {bigger.length ? (
          <Button variant="glass" className={cn(big, "w-full")} onClick={() => openSheet("upgrade")}>
            <ArrowUpCircle className="h-5 w-5" /> Upgrade plan now
          </Button>
        ) : null}
        <Button
          variant="glass"
          className={cn(big, "w-full")}
          onClick={() => {
            if (!confirm(`Give ${tenant.name} 30 more days? No payment is recorded; it's noted in the ledger.`)) return;
            act(async () => {
              const r = await adminExtendPlan(tenant.id, 30);
              return r.ok ? { ok: true, data: undefined } : r;
            }, "Plan extended by 30 days.");
          }}
        >
          <CalendarClock className="h-5 w-5" /> Extend 30 days
        </Button>
        <Button
          variant={tenant.uploads_locked ? "white" : "glass"}
          className={cn(big, "w-full")}
          loading={pending && sheet === null}
          onClick={() => act(() => setUploadsLocked(tenant.id, !tenant.uploads_locked), tenant.uploads_locked ? "Uploads unlocked." : "Uploads locked. Albums stay online.")}
        >
          {tenant.uploads_locked ? <LockOpen className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          {tenant.uploads_locked ? "Unlock uploads" : "Lock uploads"}
        </Button>
        <Button
          variant={tenant.status === "suspended" ? "white" : "danger"}
          className={cn(big, "w-full")}
          onClick={() => {
            if (tenant.status !== "suspended" && !confirm(`Suspend ${tenant.name}? Their albums and galleries go offline until you resume.`)) return;
            act(() => setSuspended(tenant.id, tenant.status !== "suspended"), tenant.status === "suspended" ? "Partner resumed." : "Partner suspended.");
          }}
        >
          {tenant.status === "suspended" ? <PlayCircle className="h-5 w-5" /> : <PauseCircle className="h-5 w-5" />}
          {tenant.status === "suspended" ? "Resume partner" : "Suspend partner"}
        </Button>
      </Card>

      <Card className="space-y-1">
        <SectionTitle title="Features" />
        {FLAG_LABELS.map((f) => (
          <Toggle
            key={f.key}
            label={f.label}
            checked={flags[f.key]}
            onChange={(v) => {
              const next = { ...flags, [f.key]: v };
              setFlags(next);
              start(async () => {
                const r = await updateFlags(tenant.id, next);
                if (!r.ok) {
                  setFlags(flags);
                  toast(r.error, "error");
                }
              });
            }}
          />
        ))}
      </Card>

      <Sheet open={sheet !== null} onClose={() => setSheet(null)} title={sheet === "upgrade" ? `Upgrade · ${tenant.name}` : `Renew · ${tenant.name}`}>
        <div className="space-y-4">
          <div className="grid gap-2">
            {(sheet === "upgrade" ? bigger : CURRENT_PLANS).map((s) => (
              <button
                key={s.id}
                onClick={() => pick(s.id)}
                className={cn(
                  "flex items-center justify-between rounded-2xl border px-4 py-3 text-left transition",
                  slabId === s.id ? "border-[var(--brand)] bg-white/10" : "border-edge bg-white/4 hover:bg-white/8",
                )}
              >
                <span>
                  <span className="block font-semibold">
                    {s.label}
                    {s.id === current?.id ? <span className="ml-2 text-xs font-medium text-white/50">current</span> : null}
                  </span>
                  <span className="block text-xs text-white/55">{s.baseGb} GB · {s.months} months</span>
                </span>
                <span className="font-bold tabular-nums">{formatInr(s.priceInr)}</span>
              </button>
            ))}
          </div>

          {sheet === "renew" && ownedAddonGb > 0 ? (
            <div className="rounded-2xl bg-white/6 p-4">
              <p className="text-sm font-semibold">Extra storage to keep</p>
              <p className="mb-3 text-xs text-white/55">They bought {ownedAddonGb} GB extra this term. It renews with the plan unless you drop it.</p>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={ownedAddonGb}
                  step={Math.min(10, ownedAddonGb)}
                  value={keepGb}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setKeepGb(v);
                    pick(slabId, v);
                  }}
                  className="flex-1 accent-[var(--brand)]"
                  aria-label="Extra GB to keep"
                />
                <span className="w-16 text-right font-bold tabular-nums">{keepGb} GB</span>
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5 rounded-2xl bg-white/6 px-4 py-3 text-sm">
            {sheet === "renew" && "plan" in quote ? (
              <>
                <p className="flex justify-between"><span className="text-white/60">{slab.label}</span><span className="tabular-nums">{formatInr(quote.plan ?? 0)}</span></p>
                {keepGb > 0 ? <p className="flex justify-between"><span className="text-white/60">Extra {keepGb} GB × {slab.months} months</span><span className="tabular-nums">{formatInr(quote.addon ?? 0)}</span></p> : null}
              </>
            ) : (
              <p className="flex justify-between"><span className="text-white/60">Difference for the months left</span><span className="tabular-nums">{formatInr(quote.total)}</span></p>
            )}
            <p className="flex justify-between border-t border-white/10 pt-1.5 font-bold"><span>Suggested price</span><span className="tabular-nums">{formatInr(quote.total)}</span></p>
            <p className={cn("text-xs", belowUsed ? "text-rose-200" : "text-white/50")}>
              Storage after: {formatGb(quote.newLimit)} GB{belowUsed ? ` — below the ${formatGb(tenant.storage_used_bytes)} GB they use, so uploads stop until they free space.` : ""}
              {sheet === "renew" ? " · Time is added after the current end date." : " · End date stays the same."}
            </p>
          </div>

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
          <Button
            size="lg"
            className="w-full"
            loading={pending}
            onClick={() =>
              act(
                () =>
                  adminChangePlan({
                    tenant_id: tenant.id,
                    kind: sheet === "upgrade" ? "upgrade" : "renew",
                    slab_id: slabId,
                    keep_addon_gb: keepGb,
                    amount_inr: amount,
                    gateway,
                    payment_ref: ref,
                  }),
                sheet === "upgrade" ? "Plan upgraded." : "Plan renewed.",
              )
            }
          >
            {sheet === "upgrade" ? `Upgrade · ${formatInr(amount)}` : `Renew · ${formatInr(amount)}`}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
