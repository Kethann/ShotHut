import Link from "next/link";
import { BrandMark } from "@/frontend/components/ui/brand-mark";
import { COMPANY } from "@/shared/company";
import { Mail } from "lucide-react";
import styles from "./site-footer.module.css";

const POLICIES = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/refunds", label: "Refunds" },
] as const;

/** The homepage needs only a contact route and the essential policies. */
export function SiteFooter() {
  return (
    <footer className={styles.footer} data-mood="close">
      <div className={styles.inner}>
        <div className={styles.brand}>
          <Link href="/" className={`font-wordmark ${styles.wordmark}`} aria-label={`${COMPANY.brand} home`}>
            <BrandMark className="h-7 w-7" />
            <span>{COMPANY.brand}<i>.</i></span>
          </Link>
          <p>© {new Date().getFullYear()} {COMPANY.brand}</p>
        </div>
        <div className={styles.links}>
          <Link href="/contact" className={styles.contact}><Mail size={15} strokeWidth={1.7} aria-hidden />Contact</Link>
          <nav aria-label="Footer policies">
            {POLICIES.map((link) => <Link key={link.href} href={link.href}>{link.label}</Link>)}
          </nav>
        </div>
      </div>
    </footer>
  );
}
