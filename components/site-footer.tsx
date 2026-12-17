import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { COMPANY } from "@/lib/company";

const MAIN = [
  { href: "/pricing", label: "Pricing" },
  { href: "/scan", label: "Scan an album" },
  { href: "/contact", label: "Contact" },
  { href: "/login", label: "Studio login" },
] as const;
/** The policies stay together and in reach (Razorpay checks them), but quieter than the main links. */
const POLICIES = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/refunds", label: "Refunds" },
  { href: "/licenses", label: "Licences" },
  { href: "/delete-account", label: "Delete account" },
] as const;

/** The platform's footer: the brand and where to go next, then the policies. It rests on calm, solid plum. */
export function SiteFooter() {
  return (
    <footer className="site-footer mt-16" data-mood="close">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 pb-8 pt-12 sm:px-8 md:flex-row md:items-center md:justify-between">
        <Link href="/" className="inline-flex items-center gap-2.5 self-start md:self-auto" aria-label={`${COMPANY.brand} home`}>
          <BrandMark className="h-8 w-8" />
          <span className="font-display text-2xl leading-none">{COMPANY.brand}</span>
        </Link>
        <nav aria-label="Footer" className="-mx-3 flex flex-wrap">
          {MAIN.map((l) => (
            <Link key={l.href} href={l.href} className="rounded-full px-3 py-2 text-sm text-white/70 transition-colors hover:text-white">{l.label}</Link>
          ))}
        </nav>
      </div>
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 pb-8 text-xs text-white/45 sm:px-8 md:flex-row md:items-center md:justify-between">
        <p>© {new Date().getFullYear()} {COMPANY.brand}</p>
        <nav aria-label="Policies" className="-mx-2 flex flex-wrap">
          {POLICIES.map((l) => (
            <Link key={l.href} href={l.href} className="px-2 py-1.5 transition-colors hover:text-white/80">{l.label}</Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
