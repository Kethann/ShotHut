import Link from "next/link";
import { cn } from "@/shared/utils";

export const LEGAL_LINKS = [
  { href: "/pricing", label: "Pricing" },
  { href: "/contact", label: "Contact" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/refunds", label: "Refunds" },
  { href: "/licenses", label: "Licences" },
  { href: "/delete-account", label: "Delete account" },
] as const;

/** Small footer row of policy links — for the home page, galleries and anywhere Razorpay expects them. */
export function LegalFooter({ className, only }: { className?: string; only?: readonly string[] }) {
  const links = only ? LEGAL_LINKS.filter((l) => only.includes(l.href)) : LEGAL_LINKS;
  return (
    <nav aria-label="Policies" className={cn("flex flex-wrap items-center justify-center gap-x-5 gap-y-3 text-xs text-white/45", className)}>
      {links.map((l) => (
        <Link key={l.href} href={l.href} className="hit relative hover:text-white/80">
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
