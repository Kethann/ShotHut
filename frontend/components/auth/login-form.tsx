"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, Eye, EyeOff, FlaskConical, LockKeyhole, Mail } from "lucide-react";
import { BrandedLoginView } from "@/frontend/components/auth/branded-login-view";
import { Button } from "@/frontend/components/ui/button";
import { Field, Input } from "@/frontend/components/ui/input";
import { DEFAULT_BRANDING } from "@/shared/branding";
import { COMPANY } from "@/shared/company";
import type { BrandingConfig } from "@/shared/types";

interface TestAccount { email: string; password: string; label: string }

const PLATFORM_BRANDING: BrandingConfig = {
  ...DEFAULT_BRANDING,
  portal_title: "ShotHut",
  login_heading: "Welcome back",
  login_subtext: "Sign in to manage your live galleries and AR albums.",
  primary_color: "#9A48C8",
  accent_color: "#F2D89B",
  theme_preset: "plum_gold",
};

export function LoginForm({
  next,
  studioSlug,
  branding,
  testAccounts,
  initialError,
}: {
  next: string | null;
  studioSlug: string | null;
  branding: BrandingConfig | null;
  testAccounts: TestAccount[];
  initialError: string | null;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  async function signIn(e?: React.FormEvent, creds?: TestAccount) {
    e?.preventDefault();
    const em = creds?.email ?? email;
    const pw = creds?.password ?? password;
    setBusy(true);
    setError(null);
    try {
      if (process.env.NEXT_PUBLIC_APP_MODE === "cloud") {
        const { supabaseBrowser, setRememberMe } = await import("@/frontend/browser/supabase");
        setRememberMe(remember);
        const { error: err } = await supabaseBrowser().auth.signInWithPassword({ email: em, password: pw });
        if (err) throw new Error("Wrong email or password.");
      } else {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: em, password: pw, remember }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? "Sign in failed.");
      }
      // Same check for both modes: this account must belong to this studio.
      const check = await fetch(`/api/auth/check${studioSlug ? `?studio=${encodeURIComponent(studioSlug)}` : ""}`);
      const result = (await check.json()) as { ok: boolean; home?: string; error?: string };
      if (!result.ok) {
        if (process.env.NEXT_PUBLIC_APP_MODE === "cloud") {
          const { supabaseBrowser } = await import("@/frontend/browser/supabase");
          await supabaseBrowser().auth.signOut();
        } else {
          await fetch("/api/auth/logout", { method: "POST" });
        }
        throw new Error(result.error ?? "This account can't sign in here.");
      }
      router.replace(next ?? result.home ?? "/studio");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
      setBusy(false);
    }
  }

  return (
    <BrandedLoginView
      branding={branding ?? PLATFORM_BRANDING}
      platform={!branding}
      top={
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-white/60 transition-colors hover:text-white">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to home
        </Link>
      }
    >
      <form onSubmit={signIn} className="grid gap-5">
        <Field label="Email">
          <div className="relative">
            <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" aria-hidden />
            <Input name="username" type="email" autoComplete="username" inputMode="email" disabled={busy} required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@studio.com" className="h-13 rounded-xl bg-ink-950/50 pl-11" />
          </div>
        </Field>
        <div className="space-y-1.5">
          <label htmlFor="login-password" className="text-sm font-semibold text-white/85">Password</label>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" aria-hidden />
            <Input id="login-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" disabled={busy} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" className="h-13 rounded-xl bg-ink-950/50 pl-11 pr-12" />
            <button type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? "Hide password" : "Show password"} aria-controls="login-password" aria-pressed={showPassword} className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-lg text-white/50 hover:text-white">
              {showPassword ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            </button>
          </div>
        </div>
        <label className="-my-1 grid min-h-11 cursor-pointer grid-cols-[1rem_1fr] items-center gap-3 text-sm leading-5 text-white/80">
          <input type="checkbox" name="remember" checked={remember} onChange={(e) => setRemember(e.target.checked)} disabled={busy} className="m-0 h-4 w-4 accent-[var(--brand)]" />
          <span>Remember me on this device</span>
        </label>
        {error ? <p className="rounded-2xl bg-bad/15 px-4 py-3 text-sm text-bad" role="alert">{error}</p> : null}
        <Button type="submit" size="lg" className="w-full rounded-xl" loading={busy}>Sign in <ArrowRight className="h-4 w-4" aria-hidden /></Button>
      </form>

      <details className="group mt-5 text-sm">
        <summary className="mx-auto flex w-fit cursor-pointer list-none items-center gap-1.5 font-semibold text-white/60 hover:text-white [&::-webkit-details-marker]:hidden">
          Forgot your password?
          <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" aria-hidden />
        </summary>
        <div className="mt-4 space-y-2 rounded-2xl bg-white/[0.05] p-4 text-white/70">
          <p><b className="text-white">Studio team members:</b> ask your studio owner to set a new password for you in Settings, under Team.</p>
          <p>
            <b className="text-white">Studio owners:</b> contact {COMPANY.brand} support
            {COMPANY.email.endsWith("example.com") ? "" : <> at <a className="font-semibold text-white underline underline-offset-4" href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a></>} and we&apos;ll set a new one for you.
          </p>
          <p className="text-xs text-white/50">After signing in, you can change it any time under Change password.</p>
        </div>
      </details>

      {testAccounts.length ? (
        <details className="group mt-7 border-t border-white/10 pt-5">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md text-xs font-medium text-white/50 hover:text-white/80 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" aria-hidden />
            <FlaskConical className="h-3.5 w-3.5" aria-hidden /> Test accounts
          </summary>
          <div className="mt-4 space-y-2">
            {testAccounts.map((a) => (
              <button
                key={a.email}
                disabled={busy}
                onClick={() => void signIn(undefined, a)}
                className="glass flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-2xl px-4 py-3 text-left hover:bg-white/10 disabled:opacity-50"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{a.label}</span>
                  <span className="block break-all text-xs text-white/50">{a.email}</span>
                </span>
                <span className="shrink-0 rounded-lg bg-white/8 px-2 py-1 font-mono text-[11px] text-white/60">{a.password}</span>
              </button>
            ))}
          </div>
        </details>
      ) : null}
    </BrandedLoginView>
  );
}
