"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Eye, EyeOff, RefreshCw } from "lucide-react";
import { provisionTenant, type ProvisionInput } from "@/app/super-admin/actions";
import { Button } from "@/components/ui/button";
import { Card, SectionTitle } from "@/components/ui/card";
import { Field, Input, Select, Toggle } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { applyPlanCatalog, CATEGORY_LABEL, formatInr, CURRENT_PLANS, type PlanOverride } from "@/lib/billing";
import { THEME_PRESETS } from "@/lib/branding";
import type { FeatureFlags, PaymentGateway, TenantCategory, ThemePreset } from "@/lib/types";
import { cn, slugify } from "@/lib/utils";

function tempPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `${Array.from(bytes, (b) => chars[b % chars.length]).join("")}@1`;
}

const FLAG_LABELS: { key: keyof FeatureFlags; label: string; hint: string }[] = [
  { key: "enable_3d_shaders", label: "3D effects", hint: "Petals, bokeh and gold dust over videos" },
  { key: "enable_360_webxr", label: "360° tours", hint: "Panorama / VR projects" },
  { key: "enable_cta_analytics", label: "Buttons & analytics", hint: "WhatsApp / order buttons with click tracking" },
  { key: "enable_sub_clients", label: "Sub-clients", hint: "Labs managing albums for many photographers" },
];

export function ProvisionForm({ catalog }: { catalog: PlanOverride[] }) {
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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const payload: ProvisionInput = { ...f, amount_inr: Number(f.amount_inr) || 0 };
    const res = await provisionTenant(payload);
    setBusy(false);
    if (!res.ok) return toast(res.error, "error");
    toast(`${f.studio_name} is live. Share the login details with the owner.`);
    router.push(`/super-admin/tenants/${res.data.id}?created=1`);
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="space-y-4">
        <SectionTitle title="1 · Partner" />
        <Field label="Studio / business name">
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
        <Field label="Subdomain" >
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
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Partner type">
            {(Object.keys(CATEGORY_LABEL) as TenantCategory[]).map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => set("category", c)}
                className={cn(
                  "min-h-12 rounded-2xl px-2 text-xs font-semibold transition",
                  f.category === c ? "bg-white text-ink-950" : "bg-white/8 text-white/70 hover:bg-white/12",
                )}
              >
                {CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
        </div>
        <Field label="Custom domain (optional)">
          <Input value={f.custom_domain} onChange={(e) => set("custom_domain", e.target.value)} placeholder="albums.royalframes.in" />
        </Field>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title="2 · Owner login" />
        <Field label="Owner name">
          <Input required value={f.owner_name} onChange={(e) => set("owner_name", e.target.value)} placeholder="Arjun Mehta" />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Email">
            <Input required type="email" autoComplete="off" value={f.owner_email} onChange={(e) => set("owner_email", e.target.value)} placeholder="owner@studio.com" />
          </Field>
          <Field label="Phone (optional)">
            <Input type="tel" value={f.owner_phone} onChange={(e) => set("owner_phone", e.target.value)} placeholder="+91 98xxxxxx" />
          </Field>
        </div>
        <Field label="Temporary password" hint="Min 8 characters">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Input
                required
                minLength={8}
                type={showPw ? "text" : "password"}
                autoComplete="new-password"
                value={f.password}
                onChange={(e) => set("password", e.target.value)}
                className="pr-12"
              />
              <button type="button" onClick={() => setShowPw((s) => !s)} className="absolute right-0.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-white/60 hover:bg-white/10" aria-label={showPw ? "Hide password" : "Show password"}>
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <Button
              variant="glass"
              onClick={() => {
                set("password", tempPassword());
                setShowPw(true);
              }}
            >
              <RefreshCw className="h-4 w-4" /> Generate
            </Button>
          </div>
        </Field>
        <Field label="WhatsApp for support (optional)">
          <Input type="tel" value={f.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} placeholder="+91 98xxxxxx" />
        </Field>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title="3 · Plan & payment" />
        <div className="grid gap-2">
          {CURRENT_PLANS.map((s) => (
            <button
              type="button"
              key={s.id}
              onClick={() => setF((x) => ({ ...x, slab_id: s.id, amount_inr: s.priceInr }))}
              className={cn(
                "flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition",
                f.slab_id === s.id ? "border-[var(--brand)] bg-white/10" : "border-edge bg-white/4 hover:bg-white/8",
              )}
            >
              <span>
                <span className="block font-semibold">{s.label}</span>
                <span className="text-xs text-white/55">
                  {s.baseGb} GB · {s.bestFor}
                </span>
              </span>
              <span className="flex items-center gap-2 font-bold tabular-nums">
                {formatInr(s.priceInr)}
                {f.slab_id === s.id ? <Check className="h-4 w-4 text-[var(--brand)]" /> : null}
              </span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Amount received (₹)" hint="Enter 0 for a free trial">
            <Input type="number" min={0} inputMode="numeric" value={f.amount_inr} onChange={(e) => set("amount_inr", Number(e.target.value))} />
          </Field>
          <Field label="Paid via">
            <Select value={f.gateway} onChange={(e) => set("gateway", e.target.value as PaymentGateway)}>
              <option value="upi_manual">UPI</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="razorpay">Razorpay</option>
            </Select>
          </Field>
        </div>
        <Field label="Payment reference (optional)">
          <Input value={f.payment_ref} onChange={(e) => set("payment_ref", e.target.value)} placeholder="UTR 4123…" />
        </Field>
      </Card>

      <Card className="space-y-4">
        <SectionTitle title="4 · Look & features"  />
        <div className="grid grid-cols-2 gap-2">
          {THEME_PRESETS.map((p) => (
            <button
              type="button"
              key={p.id}
              onClick={() => setF((x) => ({ ...x, theme_preset: p.id, primary_color: p.primary }))}
              className={cn(
                "flex items-center gap-3 rounded-2xl border px-3 py-3 text-left text-sm font-semibold transition",
                f.theme_preset === p.id ? "border-[var(--brand)] bg-white/10" : "border-edge bg-white/4 hover:bg-white/8",
              )}
            >
              <span className="flex shrink-0 -space-x-1.5">
                <span className="h-6 w-6 rounded-full ring-2 ring-black/30" style={{ background: p.primary }} />
                <span className="h-6 w-6 rounded-full ring-2 ring-black/30" style={{ background: p.accent }} />
              </span>
              {p.label}
            </button>
          ))}
        </div>
        <Field label="Brand colour">
          <div className="flex gap-2">
            <input type="color" value={f.primary_color} onChange={(e) => set("primary_color", e.target.value)} className="h-12 w-14 shrink-0 cursor-pointer rounded-2xl border border-white/10 bg-transparent" aria-label="Pick brand colour" />
            <Input value={f.primary_color} onChange={(e) => set("primary_color", e.target.value)} pattern="^#[0-9a-fA-F]{6}$" />
          </div>
        </Field>
        <div className="space-y-1">
          {FLAG_LABELS.map((fl) => (
            <Toggle key={fl.key} label={fl.label} hint={fl.hint} checked={f.flags[fl.key]} onChange={(v) => set("flags", { ...f.flags, [fl.key]: v })} />
          ))}
        </div>
      </Card>

      <div className="sticky bottom-24 z-30 flex items-center justify-between gap-3 rounded-3xl border border-edge bg-[var(--color-ink-800)] p-3 shadow-[0_-10px_30px_-12px_rgb(0_0_0/0.7)] md:bottom-4 lg:col-span-2">
        <p className="hidden pl-2 text-sm text-white/60 sm:block">
          {CURRENT_PLANS.find((s) => s.id === f.slab_id)?.baseGb} GB · {formatInr(Number(f.amount_inr) || 0)} received
        </p>
        <Button type="submit" size="lg" loading={busy} className="w-full sm:w-auto">
          Create partner
        </Button>
      </div>
    </form>
  );
}
