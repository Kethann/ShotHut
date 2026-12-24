"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { BookOpen, Images, Mail, Menu, ScanLine, Tag, X } from "lucide-react";

export function MobileMenu({ className }: { className?: string }) {
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && menu.current && !menu.current.contains(event.target)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", outside, { passive: true });
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  return (
    <details ref={menu} className={className} onKeyDown={(event) => {
      if (event.key === "Escape" && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      }
    }} onClick={(event) => {
      if (event.target instanceof Element && event.target.closest("a") && menu.current) menu.current.open = false;
    }}>
      <summary aria-label="Navigation menu"><Menu size={21} strokeWidth={1.7} data-menu-icon aria-hidden /><X size={21} strokeWidth={1.7} data-close-icon aria-hidden /></summary>
      <nav aria-label="Mobile navigation">
        <a href="#experience"><Images size={18} strokeWidth={1.7} aria-hidden />Experience</a>
        <a href="#albums"><BookOpen size={18} strokeWidth={1.7} aria-hidden />AR albums</a>
        <Link href="/pricing"><Tag size={18} strokeWidth={1.7} aria-hidden />Pricing</Link>
        <Link href="/scan"><ScanLine size={18} strokeWidth={1.7} aria-hidden />Scan</Link>
        <Link href="/contact"><Mail size={18} strokeWidth={1.7} aria-hidden />Contact</Link>
      </nav>
    </details>
  );
}
