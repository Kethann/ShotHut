import type { Metadata } from "next";
import { headers } from "next/headers";
import { LoginForm } from "@/frontend/components/auth/login-form";
import { IS_LOCAL } from "@/shared/config";
import { brandBySlug, resolveHostBrand } from "@/backend/auth/tenant-host";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; studio?: string }> }) {
  const sp = await searchParams;
  const brand = (await resolveHostBrand((await headers()).get("host")).catch(() => null)) ?? (await brandBySlug(sp.studio).catch(() => null));
  // Local mode lists every test login. A live site lists them only while SHOW_TEST_ACCOUNTS=1 (temporary, for
  // trying it out; created by scripts/tools/seed-cloud-test-accounts.mjs), and never the super admin: its password would
  // be on show to anyone.
  const showCloud = !IS_LOCAL && process.env.SHOW_TEST_ACCOUNTS === "1";
  const accounts =
    IS_LOCAL || showCloud
      ? (await import("@/backend/database/seed")).TEST_ACCOUNTS.filter((a) => IS_LOCAL || a.role !== "super_admin").map(({ email, password, label }) => ({ email, password, label }))
      : [];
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
