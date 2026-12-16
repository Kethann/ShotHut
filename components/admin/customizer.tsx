"use client";
import { BrandMark } from "@/components/brand-mark";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Bell, Images, ImagePlus, Loader2, LogIn, Monitor, Plus, Radio, Settings, Smartphone, Trash2, Wallet } from "lucide-react";
import { saveCustomization, uploadBrandingImage } from "@/app/super-admin/actions";
import { BrandedLoginView } from "@/components/branded-login-view";
import { Button } from "@/components/ui/button";
import { Card, SectionTitle } from "@/components/ui/card";
import { Field, Input, Textarea, Toggle } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { brandStyle, THEME_PRESETS, themeClass } from "@/lib/branding";
import type { BrandingConfig, FeatureFlags } from "@/lib/types";
import { cn } from "@/lib/utils";

const FLAG_LABELS: { key: keyof FeatureFlags; label: string }[] = [
  { key: "enable_3d_shaders", label: "3D effects" },
  { key: "enable_360_webxr", label: "360° tours" },
  { key: "enable_cta_analytics", label: "Buttons & analytics" },
  { key: "enable_sub_clients", label: "Sub-clients" },
];

export function Customizer({
  tenantId,
  tenantName,
  initial,
}: {
  tenantId: string;
  tenantName: string;
  initial: { branding: BrandingConfig; custom_domain: string; website_url: string; feature_flags: FeatureFlags };
}) {
  const router = useRouter();
  const toast = useToast();
  const [b, setB] = useState(initial.branding);
  const [domain, setDomain] = useState(initial.custom_domain);
  const [flags, setFlags] = useState(initial.feature_flags);
  const [website, setWebsite] = useState(initial.website_url);
  const [view, setView] = useState<"login" | "dashboard">("login");
  const [device, setDevice] = useState<"phone" | "desktop">("phone");
  const [saving, start] = useTransition();
  const [uploading, setUploading] = useState<null | "logo" | "banner">(null);
  const dirty = JSON.stringify([b, domain, website, flags]) !== JSON.stringify([initial.branding, initial.custom_domain, initial.website_url, initial.feature_flags]);
  const set = <K extends keyof BrandingConfig>(k: K, v: BrandingConfig[K]) => setB((x) => ({ ...x, [k]: v }));

  async function upload(kind: "logo" | "banner", file: File | undefined) {
    if (!file) return;
    setUploading(kind);
    const fd = new FormData();
    fd.set("tenant_id", tenantId);
    fd.set("kind", kind);
    fd.set("file", file);
    const r = await uploadBrandingImage(fd);
    setUploading(null);
    if (!r.ok) return toast(r.error, "error");
    set(kind === "logo" ? "logo_url" : "login_banner_url", r.data.url);
  }

  function save() {
    start(async () => {
      const r = await saveCustomization({ tenant_id: tenantId, branding: b, custom_domain: domain, website_url: website, feature_flags: flags });
      if (!r.ok) return toast(r.error, "error");
      toast("Saved. The studio sees the new look on their next page load.");
      router.refresh();
    });
  }

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
      {/* Controls */}
      <div className="space-y-4">
        <h1 className="text-2xl font-extrabold tracking-tight">Login & UI customizer</h1>

        <Card className="space-y-4">
          <SectionTitle title="Theme" />
          <div className="grid grid-cols-2 gap-2">
            {THEME_PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => setB((x) => ({ ...x, theme_preset: p.id, primary_color: p.primary, accent_color: p.accent }))}
                className={cn(
                  "flex items-center gap-2.5 rounded-2xl border px-3 py-3 text-left text-sm font-semibold transition",
                  b.theme_preset === p.id ? "border-[var(--brand)] bg-white/10" : "border-edge bg-white/4 hover:bg-white/8",
                )}
              >
                <span className="flex shrink-0 -space-x-1.5">
                  <span className="h-6 w-6 rounded-full ring-2 ring-black/30" style={{ background: p.primary }} />
                  <span className="h-6 w-6 rounded-full ring-2 ring-black/30" style={{ background: p.accent }} />
                </span>
                <span className="leading-tight">{p.label}</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <ColorField label="Primary" value={b.primary_color} onChange={(v) => set("primary_color", v)} />
            <ColorField label="Accent" value={b.accent_color} onChange={(v) => set("accent_color", v)} />
          </div>
        </Card>

        <Card className="space-y-4">
          <SectionTitle title="Logo & banner" />
          <ImagePick label="Logo" hint="Square, at least 256 px" url={b.logo_url} busy={uploading === "logo"} onPick={(f) => upload("logo", f)} onClear={() => set("logo_url", null)} square />
          <ImagePick label="Login banner (optional)" hint="Wide photo" url={b.login_banner_url} busy={uploading === "banner"} onPick={(f) => upload("banner", f)} onClear={() => set("login_banner_url", null)} />
        </Card>

        <Card className="space-y-4">
          <SectionTitle title="Text" />
          <Field label="Portal title">
            <Input value={b.portal_title} maxLength={80} onChange={(e) => set("portal_title", e.target.value)} />
          </Field>
          <Field label="Login heading">
            <Input value={b.login_heading} maxLength={80} onChange={(e) => set("login_heading", e.target.value)} />
          </Field>
          <Field label="Login subtext">
            <Textarea value={b.login_subtext} maxLength={200} onChange={(e) => set("login_subtext", e.target.value)} />
          </Field>
          <Field label="Support WhatsApp" >
            <Input type="tel" value={b.support_whatsapp ?? ""} onChange={(e) => set("support_whatsapp", e.target.value || null)} placeholder="+91 98xxxxxx" />
          </Field>
        </Card>

        <Card className="space-y-4">
          <SectionTitle title="Domain & features" />
          <Field label="Studio website" >
            <Input value={website} onChange={(e) => setWebsite(e.target.value.trim())} placeholder="www.studio.com" />
          </Field>
          <Field label="Custom domain" hint="Optional">
            <Input value={domain} onChange={(e) => setDomain(e.target.value.trim().toLowerCase())} placeholder="albums.studio.com" />
          </Field>
          <div className="space-y-1">
            {FLAG_LABELS.map((f) => (
              <Toggle key={f.key} label={f.label} checked={flags[f.key]} onChange={(v) => setFlags((x) => ({ ...x, [f.key]: v }))} />
            ))}
          </div>
        </Card>

        <div className="sticky bottom-24 z-30 flex gap-2 rounded-3xl border border-edge bg-[var(--color-ink-800)] p-3 shadow-[0_-10px_30px_-12px_rgb(0_0_0/0.7)] md:bottom-4">
          <Button
            variant="ghost"
            disabled={!dirty || saving}
            onClick={() => {
              setB(initial.branding);
              setDomain(initial.custom_domain);
              setWebsite(initial.website_url);
              setFlags(initial.feature_flags);
            }}
          >
            Reset
          </Button>
          <Button size="lg" className="flex-1" loading={saving} disabled={!dirty || uploading !== null} onClick={save}>
            {dirty ? "Save & publish look" : "All changes saved"}
          </Button>
        </div>
      </div>

      {/* Live preview */}
      <div className="xl:sticky xl:top-6 xl:self-start">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { id: "login", label: "Login", icon: LogIn },
              { id: "dashboard", label: "Dashboard", icon: Images },
            ]}
          />
          <Segmented
            value={device}
            onChange={setDevice}
            options={[
              { id: "phone", label: "Phone", icon: Smartphone },
              { id: "desktop", label: "Desktop", icon: Monitor },
            ]}
          />
        </div>
        <div className={cn("mx-auto overflow-hidden border border-white/15 bg-black shadow-2xl transition-all", device === "phone" ? "h-[700px] max-w-[360px] rounded-[40px] border-[6px]" : "h-[620px] w-full rounded-2xl")}>
          {view === "login" ? (
            <BrandedLoginView branding={b} preview>
              <div className="pointer-events-none space-y-3" aria-hidden>
                <div className="glass flex h-12 items-center rounded-2xl px-4 text-sm text-white/40">Email</div>
                <div className="glass flex h-12 items-center rounded-2xl px-4 text-sm text-white/40">Password</div>
                <div className="bg-brand-gradient text-on-brand flex h-14 items-center justify-center rounded-2xl font-semibold">Sign in</div>
                {b.support_whatsapp ? <p className="pt-2 text-center text-sm text-white/55">Need help? WhatsApp us</p> : null}
              </div>
            </BrandedLoginView>
          ) : (
            <DashboardPreview branding={b} tenantName={tenantName} desktop={device === "desktop"} />
          )}
        </div>
      </div>
    </div>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; icon: typeof LogIn }[] }) {
  return (
    <div className="inline-flex rounded-full bg-white/8 p-1" role="tablist">
      {options.map((o) => (
        <button
          key={o.id}
          role="tab"
          aria-selected={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn("flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition", value === o.id ? "bg-white text-ink-950" : "text-white/65")}
        >
          <o.icon className="h-4 w-4" /> {o.label}
        </button>
      ))}
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <span className="text-sm font-semibold text-white/85">{label}</span>
      <div className="flex gap-2">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-12 w-12 shrink-0 cursor-pointer rounded-2xl border border-white/10 bg-transparent" aria-label={`${label} colour`} />
        <Input value={value} onChange={(e) => onChange(e.target.value)} maxLength={7} aria-label={`${label} hex`} />
      </div>
    </div>
  );
}

function ImagePick({ label, hint, url, busy, onPick, onClear, square }: { label: string; hint: string; url: string | null; busy: boolean; onPick: (f: File | undefined) => void; onClear: () => void; square?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-3">
      <button
        onClick={() => input.current?.click()}
        className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-2xl border border-dashed border-white/20 bg-white/5 hover:bg-white/10", square ? "h-16 w-16" : "h-16 w-28")}
        aria-label={`Upload ${label}`}
      >
        {url ? <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <ImagePlus className="h-5 w-5 text-white/50" />}
        {busy ? (
          <span className="absolute inset-0 grid place-items-center bg-black/60">
            <Loader2 className="h-5 w-5 animate-spin" />
          </span>
        ) : null}
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{label}</p>
        <p className="text-xs text-white/50">{hint}</p>
      </div>
      {url ? (
        <Button variant="ghost" size="icon" onClick={onClear} aria-label={`Remove ${label}`}>
          <Trash2 className="h-4 w-4" />
        </Button>
      ) : null}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          onPick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function DashboardPreview({ branding: b, tenantName, desktop }: { branding: BrandingConfig; tenantName: string; desktop: boolean }) {
  const nav = [
    { icon: Images, label: "Albums" },
    { icon: Radio, label: "Live" },
    { icon: Wallet, label: "Wallet" },
    { icon: Settings, label: "Settings" },
  ];
  const logo = b.logo_url ? (
    <img src={b.logo_url} alt="" className="h-9 w-9 rounded-xl object-cover" />
  ) : (
    <BrandMark className="h-9 w-9" />
  );
  const albums = ["Ananya & Rohan", "Meera & Kabir", "Sharma Family", "Corporate Gala"];
  return (
    <div className={cn(themeClass(b.theme_preset), "app-bg flex h-full text-white")} style={brandStyle(b)} aria-hidden>
      {desktop ? (
        <aside className="flex w-48 shrink-0 flex-col gap-4 border-r border-white/8 p-4">
          <div className="flex items-center gap-2">
            {logo}
            <p className="truncate text-sm font-bold">{b.portal_title}</p>
          </div>
          <div className="bg-brand-gradient text-on-brand flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold">
            <Plus className="h-4 w-4" /> New album
          </div>
          {nav.map((n, i) => (
            <div key={n.label} className={cn("flex h-9 items-center gap-2 rounded-xl px-3 text-sm font-semibold", i === 0 ? "bg-white/10" : "text-white/55")}>
              <n.icon className="h-4 w-4" /> {n.label}
            </div>
          ))}
        </aside>
      ) : null}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {!desktop ? (
          <div className="glass-strong flex items-center gap-2 px-4 py-3">
            {logo}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{b.portal_title}</p>
              <p className="truncate text-[11px] text-white/50">{tenantName}</p>
            </div>
            <Bell className="ml-auto h-5 w-5 text-white/60" />
          </div>
        ) : null}
        <div className="flex-1 space-y-3 overflow-hidden p-4">
          <p className="text-xl font-extrabold">Albums</p>
          <div className="glass rounded-2xl p-3">
            <div className="mb-1.5 flex justify-between text-xs">
              <span className="font-bold">32.4 / 100 GB</span>
              <span className="text-white/50">32%</span>
            </div>
            <div className="h-2 rounded-full bg-white/10">
              <div className="bg-brand-gradient h-full w-1/3 rounded-full" />
            </div>
          </div>
          <div className={cn("grid gap-3", desktop ? "grid-cols-3" : "grid-cols-2")}>
            {albums.map((a, i) => (
              <div key={a} className="glass overflow-hidden rounded-2xl">
                <div className="aspect-[4/3]" style={{ background: `linear-gradient(${120 + i * 40}deg, ${b.primary_color}, ${b.accent_color})`, opacity: 0.85 }} />
                <div className="p-2.5">
                  <p className="truncate text-xs font-bold">{a}</p>
                  <p className="text-[10px] text-white/50">{i === 1 ? "Expires in 3 days" : "Live · 128 scans"}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        {!desktop ? (
          <div className="glass-strong mx-3 mb-3 flex items-center justify-around rounded-[22px] py-2">
            {nav.slice(0, 2).map((n, i) => (
              <div key={n.label} className={cn("flex flex-col items-center text-[10px] font-semibold", i === 0 ? "text-white" : "text-white/45")}>
                <n.icon className={cn("h-4 w-4", i === 0 && "text-[var(--brand)]")} /> {n.label}
              </div>
            ))}
            <div className="bg-brand-gradient text-on-brand -mt-6 grid h-11 w-11 place-items-center rounded-full">
              <Plus className="h-5 w-5" />
            </div>
            {nav.slice(2).map((n) => (
              <div key={n.label} className="flex flex-col items-center text-[10px] font-semibold text-white/45">
                <n.icon className="h-4 w-4" /> {n.label}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
