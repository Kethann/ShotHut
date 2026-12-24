"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, MessageCircle, RefreshCw } from "lucide-react";
import { provisionTenant, type ProvisionInput } from "@/app/super-admin/actions";
import { Button } from "@/frontend/components/ui/button";
import { Card, SectionTitle } from "@/frontend/components/ui/card";
import { Sheet } from "@/frontend/components/ui/sheet";
import { Field, Input, Select, Toggle } from "@/frontend/components/ui/input";
import { useToast } from "@/frontend/components/ui/toast";
import { applyPlanCatalog, CATEGORY_LABEL, CURRENT_PLANS, customLabel, customQuote, formatInr, planSummary, termQuote, type CustomSpec, type PlanOverride, type TermSettings } from "@/shared/billing";
import { CustomPlanBuilder, DEFAULT_CUSTOM, YearPicker } from "@/frontend/components/billing/term-controls";
import { copyText } from "@/frontend/browser/clipboard";
import { THEME_PRESETS } from "@/shared/branding";
import type { FeatureFlags, PaymentGateway, TenantCategory, ThemePreset } from "@/shared/types";
import { cn, slugify } from "@/shared/utils";

function tempPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `${Array.from(bytes, (b) => chars[b % chars.length]).join("")}@1`;
}

const FLAG_LABELS: { key: keyof FeatureFlags; label: string; hint: string }[] = [
  { key: "enable_3d_shaders", label: "3D effects", hint: "Petals and sparkle over AR videos" },
  { key: "enable_360_webxr", label: "360° tours", hint: "Panorama projects" },
  { key: "enable_cta_analytics", label: "Buttons and clicks", hint: "WhatsApp and order buttons" },
  { key: "enable_sub_clients", label: "Sub-clients", hint: "For labs serving other photographers" },
];

export function ProvisionForm({ catalog, terms }: { catalog: PlanOverride[]; terms: TermSettings }) {
  applyPlanCatalog(catalog);
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [f, setF] = useState({
    studio_name: "",
    slug: "",
    category: "wedding_studio" as TenantCategory,
    owner_name: "",
    owner_email: "",
    owner_phone: "",
    password: "",
    slab_id: CURRENT_PLANS[0]!.id,
    amount_inr: CURRENT_PLANS[0]!.priceInr,
    gateway: "upi_manual" as PaymentGateway,
    payment_ref: "",
    custom_domain: "",
    primary_color: THEME_PRESETS[0]!.primary,
    theme_preset: THEME_PRESETS[0]!.id as ThemePreset,
    whatsapp: "",
    flags: { enable_3d_shaders: true, enable_360_webxr: false, enable_cta_analytics: true, enable_sub_clients: false } as FeatureFlags,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [done, setDone] = useState<{ id: string; text: string; phone: string } | null>(null);
  const [years, setYears] = useState(1);
  const [spec, setSpec] = useState<CustomSpec>(DEFAULT_CUSTOM);
  const isCustom = f.slab_id === "custom";
  const plan = CURRENT_PLANS.find((s) => s.id === f.slab_id);
  /** The suggested amount for a choice: the plan for the years chosen, less the multi-year discount. */
  const priceFor = (slabId: string, y: number, s: CustomSpec) => {
    if (slabId === "custom") return customQuote(s, y, terms).totalInr;
    const p = CURRENT_PLANS.find((x) => x.id === slabId);
    return p ? termQuote(p.priceInr * y, y, terms).totalInr : 0;
  };
  const choose = (slabId: string, y: number, s: CustomSpec) => {
    setYears(y);
    setSpec(s);
    setF((x) => ({ ...x, slab_id: slabId, amount_inr: priceFor(slabId, y, s) }));
  };

  // A strong temporary password is ready from the start; the admin can still type their own.
  useEffect(() => {
    setF((x) => (x.password ? x : { ...x, password: tempPassword() }));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const payload: ProvisionInput = { ...f, years, custom: isCustom ? spec : null, amount_inr: Number(f.amount_inr) || 0 };
    const res = await provisionTenant(payload);
    setBusy(false);
    if (!res.ok) return toast(res.error, "error");
    const link = `${window.location.origin}/login?studio=${f.slug}`;
    setDone({
      id: res.data.id,
      phone: f.owner_phone.replace(/\D/g, ""),
      text: `Your ${f.studio_name} login
${link}
Email: ${f.owner_email.trim().toLowerCase()}
Password: ${f.password}
Please change the password after you sign in.`,
    });
  }

  const openPartner = () => done && router.push(`/super-admin/tenants/${done.id}`);

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="space-y-4">
        <SectionTitle title="Studio" />
        <Field label="Studio name">
          <Input
            required
            value={f.studio_name}
            onChange={(e) => {
              set("studio_name", e.target.value);
              if (!slugTouched) set("slug", slugify(e.target.value).slice(0, 48));
            }}
            placeholder="Royal Frames Studio"
          />
        </Field>
        <Field label="Login address" hint={f.slug ? `Login page: /login?studio=${f.slug}` : "Lowercase letters, numbers and dashes"}>
          <Input
            required
            value={f.slug}
            onChange={(e) => {
              setSlugTouched(true);
              set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
            }}
            placeholder="royal-frames"
          />
        </Field>
        <div className="space-y-1.5">
          <span className="text-sm font-semibold text-white/85">Type</span>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Studio type">
            {(Object.keys(CATEGORY_LABEL) as TenantCategory[]).map((c) => (
              <button
                type="button"
                role="radio"
                aria-checked={f.category === c}
                key={c}
                onClick={() => set("category", c)}
                className={cn(
                  "min-h-12 rounded-2xl px-2 text-xs font-semibold leading-tight transition",
                  f.category === c ? "bg-white text-ink-950" : "bg-white/8 text-white/70 hover:bg-white/12",
                )}
              >
                {CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
        </div>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title="Owner login" />
        <Field label="Owner name">
          <Input required value={f.owner_name} onChange={(e) => set("owner_name", e.target.value)} placeholder="Arjun Mehta" />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Email">
            <Input required type="email" autoComplete="off" value={f.owner_email} onChange={(e) => set("owner_email", e.target.value)} placeholder="owner@studio.com" />
          </Field>
          <Field label="Phone (optional)">
            <Input type="tel" value={f.owner_phone} onChange={(e) => set("owner_phone", e.target.value)} placeholder="+91 98765 43210" />
          </Field>
        </div>
        <Field label="Temporary password" hint="The owner changes it after signing in.">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Input
                required
                minLength={8}
                maxLength={72}
                type={showPw ? "text" : "password"}
                autoComplete="new-password"
                value={f.password}
                onChange={(e) => set("password", e.target.value)}
                className="pr-12 font-mono"
              />
              <button type="button" onClick={() => setShowPw((s) => !s)} className="absolute right-0.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-white/60 hover:bg-white/10" aria-label={showPw ? "Hide password" : "Show password"}>
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <Button
              variant="glass"
              aria-label="New password"
              onClick={() => {
                set("password", tempPassword());
                setShowPw(true);
              }}
            >
              <RefreshCw className="h-4 w-4" /> <span className="hidden sm:inline">New</span>
            </Button>
          </div>
        </Field>
        <Field label="Support WhatsApp (optional)" hint="Shown to the studio's guests.">
          <Input type="tel" value={f.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} placeholder="+91 98765 43210" />
        </Field>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title="Plan and payment" />
        <div className="grid gap-2" role="radiogroup" aria-label="Plan">
          {CURRENT_PLANS.map((s) => (
            <button
              type="button"
              role="radio"
              aria-checked={f.slab_id === s.id}
              key={s.id}
              onClick={() => choose(s.id, isCustom ? 1 : years, spec)}
              className={cn(
                "flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition",
                f.slab_id === s.id ? "border-[var(--brand)] bg-white/10" : "border-edge bg-white/4 hover:bg-white/8",
              )}
            >
              <span className="min-w-0">
                <span className="block font-semibold">{s.label}</span>
                <span className="block text-xs text-white/55">{planSummary(s)}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2 font-bold tabular-nums">
                {formatInr(s.priceInr)}
                <Check className={cn("h-4 w-4 text-[var(--brand)]", f.slab_id !== s.id && "invisible")} />
              </span>
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={isCustom}
            onClick={() => choose("custom", Math.max(years, terms.customMinYears), spec)}
            className={cn(
              "flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition",
              isCustom ? "border-[var(--brand)] bg-white/10" : "border-edge bg-white/4 hover:bg-white/8",
            )}
          >
            <span className="min-w-0">
              <span className="block font-semibold">Custom plan</span>
              <span className="block text-xs text-white/55">Choose storage, cameras, AR albums and logins · {terms.customMinYears}+ years</span>
            </span>
            <Check className={cn("h-4 w-4 shrink-0 text-[var(--brand)]", !isCustom && "invisible")} />
          </button>
        </div>
        {isCustom ? (
          <CustomPlanBuilder spec={spec} onSpec={(s) => choose("custom", years, s)} years={years} onYears={(y) => choose("custom", y, spec)} terms={terms} />
        ) : (
          <YearPicker value={years} onChange={(y) => choose(f.slab_id, y, spec)} terms={terms} />
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Amount received (₹)" hint="0 for a free trial">
            <Input type="number" min={0} inputMode="numeric" value={f.amount_inr} onChange={(e) => set("amount_inr", Number(e.target.value))} />
          </Field>
          <Field label="Paid by">
            <Select value={f.gateway} onChange={(e) => set("gateway", e.target.value as PaymentGateway)}>
              <option value="upi_manual">UPI</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="razorpay">Razorpay</option>
            </Select>
          </Field>
        </div>
        <Field label="Payment reference (optional)">
          <Input value={f.payment_ref} onChange={(e) => set("payment_ref", e.target.value)} placeholder="UTR number" />
        </Field>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title="Look" hint="The studio can change this later." />
        <div className="grid grid-cols-2 gap-2">
          {THEME_PRESETS.map((p) => (
            <button
              type="button"
              aria-pressed={f.theme_preset === p.id}
              key={p.id}
              onClick={() => setF((x) => ({ ...x, theme_preset: p.id, primary_color: p.primary }))}
              className={cn(
                "flex min-h-12 items-center gap-3 rounded-2xl border px-3 py-2.5 text-left text-sm font-semibold transition",
                f.theme_preset === p.id ? "border-[var(--brand)] bg-white/10" : "border-edge bg-white/4 hover:bg-white/8",
              )}
            >
              <span className="flex shrink-0 -space-x-1.5">
                <span className="h-6 w-6 rounded-full ring-2 ring-black/30" style={{ background: p.primary }} />
                <span className="h-6 w-6 rounded-full ring-2 ring-black/30" style={{ background: p.accent }} />
              </span>
              <span className="min-w-0 leading-tight">{p.label}</span>
            </button>
          ))}
        </div>
        <Field label="Brand colour">
          <div className="flex gap-2">
            <input type="color" value={f.primary_color} onChange={(e) => set("primary_color", e.target.value)} className="h-12 w-14 shrink-0 cursor-pointer rounded-2xl border border-white/10 bg-transparent" aria-label="Pick brand colour" />
            <Input value={f.primary_color} onChange={(e) => set("primary_color", e.target.value)} pattern="^#[0-9a-fA-F]{6}$" />
          </div>
        </Field>
        <details className="group rounded-2xl border border-white/10 px-4 py-3">
          <summary className="cursor-pointer list-none text-sm font-semibold text-white/85">Extra features</summary>
          <div className="mt-3 space-y-1">
            {FLAG_LABELS.map((fl) => (
              <Toggle key={fl.key} label={fl.label} hint={fl.hint} checked={f.flags[fl.key]} onChange={(v) => set("flags", { ...f.flags, [fl.key]: v })} />
            ))}
          </div>
        </details>
      </Card>

      <div className="sticky bottom-24 z-30 flex items-center justify-between gap-3 rounded-3xl border border-edge bg-[var(--color-ink-800)] p-3 shadow-[0_-10px_30px_-12px_rgb(0_0_0/0.7)] md:bottom-4 lg:col-span-2">
        <p className="hidden min-w-0 truncate pl-2 text-sm text-white/65 sm:block">
          {isCustom ? customLabel(spec) : (plan?.label ?? "No plan")} · {years} year{years === 1 ? "" : "s"} · {formatInr(Number(f.amount_inr) || 0)}
        </p>
        <Button type="submit" size="lg" loading={busy} className="w-full sm:w-auto">
          Create partner
        </Button>
      </div>

      <Sheet open={done !== null} onClose={openPartner} title="Partner created">
        {done ? (
          <div className="space-y-4">
            <p className="text-sm text-white/65">Send these login details to the owner. The password isn&apos;t shown again.</p>
            <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl bg-white/6 p-4 font-mono text-sm leading-relaxed text-white/90 ring-1 ring-inset ring-white/10">{done.text}</pre>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="glass" onClick={async () => {
                  const ok = await copyText(done.text);
                  toast(ok ? "Login details copied" : "Couldn't copy. Select the text instead.", ok ? "success" : "error");
                }}>
                <Copy className="h-4 w-4" /> Copy details
              </Button>
              <a
                href={`https://wa.me/${done.phone}?text=${encodeURIComponent(done.text)}`}
                target="_blank"
                rel="noopener"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-white/[0.06] px-5 text-[15px] font-semibold ring-1 ring-inset ring-edge hover:bg-white/[0.1]"
              >
                <MessageCircle className="h-4 w-4" /> Send on WhatsApp
              </a>
            </div>
            <Button className="w-full" onClick={openPartner}>Open partner page</Button>
          </div>
        ) : null}
      </Sheet>
    </form>
  );
}
