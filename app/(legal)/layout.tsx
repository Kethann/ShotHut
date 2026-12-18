import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { LegalNav } from "@/components/legal/legal-nav";
import { COMPANY, shown } from "@/lib/company";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto min-h-dvh max-w-2xl px-5 pb-10 safe-top">
      <header className="flex items-center justify-between py-3">
        <Link href="/" className="-my-1 flex h-11 items-center gap-2">
          <BrandMark className="h-9 w-9" />
          <span className="text-sm font-bold">{COMPANY.brand}</span>
        </Link>
        <Link href="/login" className="flex h-10 items-center rounded-full bg-white/8 px-4 text-xs font-semibold text-white/75 hover:bg-white/12">
          Studio login
        </Link>
      </header>
      <div className="mt-3">
        <LegalNav />
      </div>
      <main className="mt-10">{children}</main>
      <footer className="mt-12 border-t border-white/8 pt-6 text-xs leading-relaxed text-white/40">
        {/* placeholders are never shown to visitors: only the details that have been filled in */}
        {[`© ${new Date().getFullYear()} ${shown(COMPANY.legalName) || COMPANY.brand}`, shown(COMPANY.address), COMPANY.gstin && `GSTIN ${COMPANY.gstin}`].filter(Boolean).join(" · ")}
      </footer>
    </div>
  );
}
