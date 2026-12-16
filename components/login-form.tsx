"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, FlaskConical } from "lucide-react";
import { BrandedLoginView } from "@/components/branded-login-view";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { DEFAULT_BRANDING } from "@/lib/branding";
import type { BrandingConfig } from "@/lib/types";

interface TestAccount { email: string; password: string; label: string }

const PLATFORM_BRANDING: BrandingConfig = {
  ...DEFAULT_BRANDING,
  portal_title: "ShotHut",
  login_heading: "Welcome back",
  login_subtext: "Sign in to manage your live galleries and AR albums.",
  primary_color: "#E0112B",
  accent_color: "#F2D89B",
  theme_preset: "ruby_gold",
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
        const { supabaseBrowser } = await import("@/lib/supabase/browser");
        const { error: err } = await supabaseBrowser().auth.signInWithPassword({ email: em, password: pw });
        if (err) throw new Error("Wrong email or password.");
      } else {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: em, password: pw }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? "Sign in failed.");
      }
      // Same check for both modes: this account must belong to this studio.
      const check = await fetch(`/api/auth/check${studioSlug ? `?studio=${encodeURIComponent(studioSlug)}` : ""}`);
      const result = (await check.json()) as { ok: boolean; home?: string; error?: string };
      if (!result.ok) {
        if (process.env.NEXT_PUBLIC_APP_MODE === "cloud") {
          const { supabaseBrowser } = await import("@/lib/supabase/browser");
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
      top={
        <Link href="/" className="glass mb-6 grid h-11 w-11 place-items-center rounded-full" aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </Link>
      }
    >
      <form onSubmit={signIn} className="space-y-4">
        <Field label="Email">
          <Input type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@studio.com" />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
        </Field>
        {error ? <p className="rounded-2xl bg-rose-500/15 px-4 py-3 text-sm text-rose-300" role="alert">{error}</p> : null}
        <Button type="submit" size="lg" className="w-full" loading={busy}>Sign in</Button>
      </form>

      {testAccounts.length ? (
        <div className="mt-8">
          <p className="mb-3 flex items-center gap-2 text-xs font-bold text-white/50">
            <FlaskConical className="h-3.5 w-3.5" /> Local test accounts. Tap one to sign in.
          </p>
          <div className="space-y-2">
            {testAccounts.map((a) => (
              <button
                key={a.email}
                disabled={busy}
                onClick={() => void signIn(undefined, a)}
                className="glass flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left hover:bg-white/10 disabled:opacity-50"
              >
                <span>
                  <span className="block text-sm font-semibold">{a.label}</span>
                  <span className="block text-xs text-white/50">{a.email}</span>
                </span>
                <span className="rounded-lg bg-white/8 px-2 py-1 font-mono text-[11px] text-white/60">{a.password}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </BrandedLoginView>
  );
}
