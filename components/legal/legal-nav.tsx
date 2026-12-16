"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { LEGAL_LINKS } from "@/components/legal/legal-links";
import { cn } from "@/lib/utils";

/** Policy pages: one scrolling row on phones (the current page scrolled into view), wrapping rows on wider screens. */
export function LegalNav() {
  const path = usePathname();
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = row.current;
    const on = nav?.querySelector<HTMLElement>("[aria-current=page]");
    if (!nav || !on || nav.scrollWidth <= nav.clientWidth) return;
    // Centre the current page's pill without moving the page itself.
    nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
  }, [path]);
  return (
    <nav
      ref={row}
      aria-label="Pages"
      className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
    >
      {LEGAL_LINKS.map((l) => {
        const on = path === l.href;
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={on ? "page" : undefined}
            className={cn("h-10 shrink-0 rounded-full px-4 text-sm font-semibold leading-10 transition active:scale-95", on ? "bg-white text-ink-950" : "bg-white/6 text-white/65 hover:bg-white/10 hover:text-white")}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
