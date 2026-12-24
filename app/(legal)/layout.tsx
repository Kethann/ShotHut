import Link from "next/link";
import { ArrowLeft, LogIn } from "lucide-react";
import { BrandMark } from "@/frontend/components/ui/brand-mark";
import { LegalNav, LegalPolicyNav } from "@/frontend/components/legal/legal-nav";
import { ScrollProgress } from "@/frontend/components/layout/scroll-progress";
import { GlassBackdrop } from "@/frontend/components/home/glass-backdrop";
import { COMPANY, shown } from "@/shared/company";
import { editorialFont } from "@/frontend/fonts/editorial-font";
import styles from "@/frontend/components/legal/legal-layout.module.css";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${editorialFont.variable} ${styles.layout} safe-top`}>
      <GlassBackdrop control={false} />
      <ScrollProgress />
      <a href="#information-content" className={styles.skipLink}>Skip to content</a>
      <header className={styles.header}>
        <Link href="/" className={`font-wordmark ${styles.wordmark}`} aria-label={`${COMPANY.brand} home`}>
          <BrandMark className="h-7 w-7" />
          <span>{COMPANY.brand}<i>.</i></span>
        </Link>
        <Link href="/login" className={styles.login}>
          <LogIn size={16} strokeWidth={1.7} aria-hidden /> Studio login
        </Link>
      </header>
      <div className={styles.navigation}>
        <Link href="/" className={styles.back}><ArrowLeft size={17} strokeWidth={1.7} aria-hidden /> Back to home</Link>
        <LegalNav />
      </div>
      <main id="information-content" className={styles.main} tabIndex={-1}>{children}</main>
      <footer className={styles.footer}>
        <LegalPolicyNav />
        {/* placeholders are never shown to visitors: only the details that have been filled in */}
        <p>{[`© ${new Date().getFullYear()} ${shown(COMPANY.legalName) || COMPANY.brand}`, shown(COMPANY.address), COMPANY.gstin && `GSTIN ${COMPANY.gstin}`].filter(Boolean).join(" · ")}</p>
      </footer>
    </div>
  );
}
