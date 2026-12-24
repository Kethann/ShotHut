"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Pause, Pencil, Play, Plus, RotateCcw, Tag, Trash2 } from "lucide-react";
import {
  createDiscount,
  createPlan,
  deletePlan,
  deleteDiscount,
  resetPlan,
  savePlan,
  setDiscountActive,
  type PlanActionResult,
} from "@/app/super-admin/plans/actions";
import { Badge } from "@/frontend/components/ui/badge";
import { Button } from "@/frontend/components/ui/button";
import { Card, SectionTitle } from "@/frontend/components/ui/card";
import { Field, Input, Select, Toggle } from "@/frontend/components/ui/input";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";
import { discountText, FEATURE_MODE_LABEL, formatInr, STORAGE_MARGIN, storageMargin, type FeatureMode, formatPlanStorage } from "@/shared/billing";
import { cn, formatDate } from "@/shared/utils";

export interface PlanView {
  id: string;
  label: string;
  months: number;
  priceInr: number;
  baseGb: number;
  cameras: number;
  arAlbumsPerYear: number | null;
  customDomain: boolean;
  whiteLabelPwa: boolean;
  teamLogins: number;
  bestFor: string;
  mode: FeatureMode;
  active: boolean;
  edited: boolean;
  builtIn: { label: string; priceInr: number; baseGb: number } | null;
  studios: number;
}

export interface DiscountRowView {
  id: string;
  label: string;
  percentOff: number | null;
  amountOffInr: number | null;
  appliesTo: "plans" | "storage" | "all";
  tenantName: string | null;
  endsAt: string | null;
  state: "running" | "paused" | "ended";
}

const SCOPE_LABEL: Record<DiscountRowView["appliesTo"], string> = {
  plans: "Plans",
  storage: "Extra storage",
  all: "Plans and extra storage",
};

function useAction() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  function act(fn: () => Promise<PlanActionResult>, done: string, after?: () => void) {
    start(async () => {
      try {
      const r = await fn();
      if (!r.ok) return toast(r.error, "error");
      toast(done);
      after?.();
      router.refresh();
      } catch {
        toast("Couldn't save. Check your connection and try again.", "error");
      }
    });
  }
  return { pending, act };
}

export function PlansManager({
  plans,
  discounts,
  tenants,
}: {
  plans: PlanView[];
  discounts: DiscountRowView[];
  tenants: { id: string; name: string }[];
}) {
  const [editing, setEditing] = useState<PlanView | null>(null);
  const [newPlan, setNewPlan] = useState(false);
  const [showOlder, setShowOlder] = useState(false);
  const [creating, setCreating] = useState(false);
  const { pending, act } = useAction();

  return (
    <div className="grid gap-6">
      <section>
        <SectionTitle title="Plans" hint="Changes apply to new purchases and renewals." action={<Button onClick={() => setNewPlan(true)}><Plus className="size-4" /> Add plan</Button>} />
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {plans.filter((p) => showOlder || p.active).map((p) => (
            <Card key={p.id} className={cn("flex flex-col gap-3", !p.active && "opacity-70")}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-lg font-bold">{p.label}</p>
                  <p className="text-xs text-white/50">{FEATURE_MODE_LABEL[p.mode]}</p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  {p.edited ? <Badge tone="warn">Edited</Badge> : null}
                  {p.active ? <Badge>On sale</Badge> : <Badge tone="bad">Off sale</Badge>}
                </div>
              </div>
              <p className="text-2xl font-extrabold tabular-nums">
                {formatInr(p.priceInr)}
                <span className="ml-1 text-sm font-medium text-white/45">/ {p.months === 12 ? "year" : `${p.months} months`}</span>
              </p>
              <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <Fact label="Storage" value={formatPlanStorage(p.baseGb)} />
                <Fact label="Cameras" value={String(p.cameras)} />
                <Fact label="AR albums" value={p.arAlbumsPerYear === null ? "Unlimited" : String(p.arAlbumsPerYear)} />
                <Fact label="Logins" value={String(p.teamLogins)} />
              </dl>
              <p className="text-xs text-white/50">
                {p.studios === 0 ? "No studios on this plan" : `${p.studios} studio${p.studios === 1 ? "" : "s"} on this plan`}
              </p>
              <div className="mt-auto flex gap-2">
                <Button variant="glass" size="sm" className="flex-1" onClick={() => setEditing(p)}>
                  <Pencil className="size-4" /> Edit
                </Button>
                {p.edited && p.builtIn ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => {
                      if (confirm(`Restore the defaults for ${p.label}? Existing paid subscriptions stay unchanged.`))
                        act(() => resetPlan(p.id), "Plan reset");
                    }}
                  >
                    <RotateCcw className="size-4" /> Reset
                  </Button>
                ) : null}
                <Button variant="danger" size="sm" disabled={pending} aria-label={`Delete ${p.label}`} onClick={() => {
                  if (confirm(`Remove ${p.label} from sale? Studios already on it keep what they paid for.`)) act(() => deletePlan(p.id), "Plan removed. Existing paid subscriptions are unchanged.");
                }}><Trash2 className="size-4" /></Button>
              </div>
            </Card>
          ))}
          <button type="button" onClick={() => setNewPlan(true)} className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-white/20 bg-white/[0.02] p-6 text-sm font-semibold transition hover:border-[var(--brand)] hover:bg-white/5"><Plus className="size-8" /> Add a new plan</button>
        </div>
        {plans.some((p) => !p.active) ? <Button variant="ghost" size="sm" className="mt-3" onClick={() => setShowOlder((v) => !v)}>{showOlder ? "Hide off-sale plans" : "Show older / off-sale plans"}</Button> : null}
      </section>

      <section>
        <SectionTitle
          title="Discounts"
          hint="Applied at checkout. The biggest saving wins."
          action={
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus className="size-4" /> New discount
            </Button>
          }
        />
        <Card className="p-0">
          {discounts.length === 0 ? (
            <p className="p-5 text-sm text-white/55">No discounts yet.</p>
          ) : (
            <ul className="divide-y divide-white/8">
              {discounts.map((d) => (
                <li key={d.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-3", d.state !== "running" && "opacity-65")}>
                  <Tag className="size-4 shrink-0 text-[var(--gold)]" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {d.label} <span className="font-bold text-[var(--gold)]">{discountText(d)}</span>
                    </p>
                    <p className="truncate text-xs text-white/50">
                      {SCOPE_LABEL[d.appliesTo]}, {d.tenantName ? `only ${d.tenantName}` : "every studio"},{" "}
                      {d.endsAt ? `${d.state === "ended" ? "ended" : "until"} ${formatDate(d.endsAt)}` : "no end date"}
                    </p>
                  </div>
                  {d.state === "running" ? <Badge tone="good">Running</Badge> : d.state === "paused" ? <Badge>Paused</Badge> : <Badge>Ended</Badge>}
                  <div className="flex gap-1">
                    {d.state !== "ended" ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={pending}
                        aria-label={d.state === "running" ? `Pause ${d.label}` : `Resume ${d.label}`}
                        onClick={() =>
                          act(() => setDiscountActive(d.id, d.state !== "running"), d.state === "running" ? "Discount paused" : "Discount resumed")
                        }
                      >
                        {d.state === "running" ? <Pause className="size-4" /> : <Play className="size-4" />}
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      aria-label={`Delete ${d.label}`}
                      onClick={() => {
                        if (confirm(`Delete “${d.label}”? Past payments keep their record.`)) act(() => deleteDiscount(d.id), "Discount deleted");
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      {editing ? <PlanEditor key={editing.id} plan={editing} onClose={() => setEditing(null)} /> : null}
      {newPlan ? <PlanEditor plan={null} onClose={() => setNewPlan(false)} /> : null}
      <DiscountCreator open={creating} tenants={tenants} onClose={() => setCreating(false)} />
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="text-xs text-white/50">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

const int = (v: string) => (v.trim() === "" ? NaN : Math.floor(Number(v)));

function PlanEditor({ plan: existing, onClose }: { plan: PlanView | null; onClose: () => void }) {
  const plan = existing ?? { id: "", label: "", priceInr: 19999, baseGb: 500, cameras: 2, arAlbumsPerYear: 30, customDomain: false, whiteLabelPwa: false, teamLogins: 3, bestFor: "", active: true, months: 12, mode: "all_in_one" as FeatureMode, studios: 0 };
  const { pending, act } = useAction();
  const [f, setF] = useState({
    label: plan.label,
    price: String(plan.priceInr),
    gb: String(plan.baseGb),
    cameras: String(plan.cameras),
    ar: plan.arAlbumsPerYear === null ? "" : String(plan.arAlbumsPerYear),
    logins: String(plan.teamLogins),
    bestFor: plan.bestFor,
    active: plan.active,
    months: plan.months as 3 | 6 | 12,
    mode: plan.mode,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const price = int(f.price);
  const gb = int(f.gb);
  const margin = price > 0 && gb > 0 ? storageMargin(price, gb, f.months) : null;

  function save(e: React.FormEvent) {
    e.preventDefault();
    act(
      () =>
        (existing ? savePlan : createPlan)({
          id: plan.id,
          label: f.label,
          priceInr: price,
          baseGb: gb,
          cameras: int(f.cameras),
          arAlbumsPerYear: f.ar.trim() === "" ? null : int(f.ar),
          teamLogins: int(f.logins),
          bestFor: f.bestFor,
          active: f.active,
          months: f.months,
          mode: f.mode,
        }),
      existing ? "Plan updated. Existing paid subscriptions keep their current terms." : "Plan created",
      onClose,
    );
  }

  return (
    <Sheet open onClose={() => { if (!pending) onClose(); }} title={existing ? `Edit ${plan.label}` : "Add plan"}>
      <form onSubmit={save}><fieldset disabled={pending} className="grid gap-4">
        <Field label="Name">
          <Input value={f.label} maxLength={60} required onChange={(e) => set("label", e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Billing period"><Select value={f.months} onChange={(e) => set("months", Number(e.target.value) as 3 | 6 | 12)}><option value={3}>3 months (event pass)</option><option value={6}>6 months</option><option value={12}>12 months</option></Select></Field>
          <Field label="Includes"><Select value={f.mode} onChange={(e) => set("mode", e.target.value as FeatureMode)}>{Object.entries(FEATURE_MODE_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</Select></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Price for ${f.months} months (₹)`}>
            <Input inputMode="numeric" value={f.price} required onChange={(e) => set("price", e.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field label="Storage (GB)">
            <Input inputMode="numeric" value={f.gb} required onChange={(e) => set("gb", e.target.value.replace(/\D/g, ""))} />
          </Field>
        </div>
        {margin !== null ? (
          <p
            className={cn(
              "rounded-xl px-3 py-2 text-xs ring-1 ring-inset",
              margin < 1
                ? "bg-[color-mix(in_srgb,var(--brand)_16%,transparent)] text-white ring-[color-mix(in_srgb,var(--brand)_55%,transparent)]"
                : margin < STORAGE_MARGIN
                  ? "bg-[color-mix(in_srgb,var(--gold)_12%,transparent)] text-[var(--gold)] ring-[color-mix(in_srgb,var(--gold)_40%,transparent)]"
                  : "bg-white/[0.04] text-white/60 ring-edge",
            )}
          >
            {margin < 1
              ? "This price is below the cost of storage when full. It can't be saved."
              : `Covers full-storage cost ${margin.toFixed(1)}×${margin < STORAGE_MARGIN ? `, under the ${STORAGE_MARGIN}× safety line` : ""}.`}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Paired cameras per event">
            <Input inputMode="numeric" value={f.cameras} required onChange={(e) => set("cameras", e.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field label="AR albums a year" hint="Leave empty for unlimited">
            <Input inputMode="numeric" value={f.ar} placeholder="Unlimited" onChange={(e) => set("ar", e.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field label="Team logins" hint="Owner included">
            <Input inputMode="numeric" value={f.logins} required onChange={(e) => set("logins", e.target.value.replace(/\D/g, ""))} />
          </Field>
        </div>
        <Field label="Who it's for">
          <Input value={f.bestFor} maxLength={160} onChange={(e) => set("bestFor", e.target.value)} />
        </Field>
        <Toggle
          checked={f.active}
          onChange={(v) => set("active", v)}
          label="On sale"
          hint={plan.studios > 0 && !f.active ? `${plan.studios} studio${plan.studios === 1 ? "" : "s"} on it keep it until they change plan` : undefined}
        />
        <p className="text-xs text-white/55">No extra charge for existing subscribers. New terms apply when they purchase or renew.</p>
        <Button type="submit" loading={pending} disabled={margin !== null && margin < 1}>
          {existing ? "Save changes" : "Create plan"}
        </Button>
      </fieldset></form>
    </Sheet>
  );
}

function DiscountCreator({ open, tenants, onClose }: { open: boolean; tenants: { id: string; name: string }[]; onClose: () => void }) {
  const { pending, act } = useAction();
  const blank = { label: "", kind: "percent" as "percent" | "amount", value: "", appliesTo: "all" as DiscountRowView["appliesTo"], tenantId: "", ends: "" };
  const [f, setF] = useState(blank);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  function save(e: React.FormEvent) {
    e.preventDefault();
    act(
      () =>
        createDiscount({
          label: f.label,
          kind: f.kind,
          value: Number(f.value),
          appliesTo: f.appliesTo,
          tenantId: f.tenantId || null,
          // End of the chosen day, in the admin's time zone.
          endsAt: f.ends ? new Date(`${f.ends}T23:59:59`).toISOString() : null,
        }),
      "Discount added",
      () => {
        setF(blank);
        onClose();
      },
    );
  }

  return (
    <Sheet open={open} onClose={onClose} title="New discount">
      <form onSubmit={save} className="grid gap-4">
        <Field label="Name" hint="Studios see this at checkout">
          <Input value={f.label} maxLength={60} required placeholder="Diwali offer" onChange={(e) => set("label", e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <Select value={f.kind} onChange={(e) => set("kind", e.target.value as "percent" | "amount")}>
              <option value="percent">Percent off</option>
              <option value="amount">Rupees off</option>
            </Select>
          </Field>
          <Field label={f.kind === "percent" ? "Percent (1–90)" : "Amount (₹)"}>
            <Input
              inputMode="decimal"
              value={f.value}
              required
              onChange={(e) => set("value", e.target.value.replace(f.kind === "percent" ? /[^\d.]/g : /\D/g, ""))}
            />
          </Field>
        </div>
        <Field label="Applies to">
          <Select value={f.appliesTo} onChange={(e) => set("appliesTo", e.target.value as DiscountRowView["appliesTo"])}>
            <option value="all">{SCOPE_LABEL.all}</option>
            <option value="plans">{SCOPE_LABEL.plans}</option>
            <option value="storage">{SCOPE_LABEL.storage}</option>
          </Select>
        </Field>
        <Field label="Studios">
          <Select value={f.tenantId} onChange={(e) => set("tenantId", e.target.value)}>
            <option value="">Every studio</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Ends" hint="Leave empty to run until you pause it">
          <Input type="date" value={f.ends} min={new Date().toISOString().slice(0, 10)} onChange={(e) => set("ends", e.target.value)} />
        </Field>
        <Button type="submit" loading={pending}>
          Add discount
        </Button>
      </form>
    </Sheet>
  );
}
