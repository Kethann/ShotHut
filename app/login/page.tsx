import type { Metadata } from "next";
import { headers } from "next/headers";
import { LoginForm } from "@/components/login-form";
import { IS_LOCAL } from "@/lib/config";
import { brandBySlug, resolveHostBrand } from "@/lib/tenant-host";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; studio?: string }> }) {
  const sp = await searchParams;
  const brand = (await resolveHostBrand((await headers()).get("host")).catch(() => null)) ?? (await brandBySlug(sp.studio).catch(() => null));
  const accounts = IS_LOCAL ? (await import("@/lib/seed")).TEST_ACCOUNTS.map(({ email, password, label }) => ({ email, password, label })) : [];
  const next = sp.next && sp.next.startsWith("/") && !/^\/[\/\\]/.test(sp.next) ? sp.next : null;
  return (
    <LoginForm
      next={next}
      studioSlug={brand?.slug ?? null}
      branding={brand?.branding ?? null}
      testAccounts={accounts}
      initialError={sp.error === "no-workspace" ? "This login has no studio workspace yet. Contact your administrator." : null}
    />
  );
}
