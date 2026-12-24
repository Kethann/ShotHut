"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { ChevronDown } from "lucide-react";
import { LEGAL_LINKS } from "@/frontend/components/legal/legal-links";
import styles from "./legal-layout.module.css";

const MAIN = LEGAL_LINKS.filter((link) => link.href === "/pricing" || link.href === "/contact");
const POLICIES = LEGAL_LINKS.filter((link) => ["/privacy", "/terms", "/refunds"].includes(link.href));
const MORE = LEGAL_LINKS.filter((link) => link.href === "/licenses" || link.href === "/delete-account");

/** Keep the top navigation focused on the two useful next steps. */
export function LegalNav() {
  const path = usePathname();
  return (
    <nav aria-label="Information pages" className={styles.nav}>
      {MAIN.map((link) => <Link key={link.href} href={link.href} aria-current={path === link.href ? "page" : undefined}>{link.label}</Link>)}
    </nav>
  );
}

/** Policies remain easy to reach without taking over the page header. */
export function LegalPolicyNav() {
  const path = usePathname();
  const more = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (more.current) more.current.open = false;
  }, [path]);
  return (
    <nav aria-label="Policies and information" className={styles.policies}>
      {POLICIES.map((link) => <Link key={link.href} href={link.href} aria-current={path === link.href ? "page" : undefined}>{link.label}</Link>)}
      <details ref={more} className={styles.more}>
        <summary>More <ChevronDown size={13} strokeWidth={1.7} aria-hidden /></summary>
        <div>
          {MORE.map((link) => <Link key={link.href} href={link.href} aria-current={path === link.href ? "page" : undefined}>{link.label}</Link>)}
        </div>
      </details>
    </nav>
  );
}
