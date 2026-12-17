"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";

/**
 * A soft light that drifts after the pointer across the silk backdrop, as light moves over satin when you move.
 * It eases toward the pointer (never snaps), moves by transform only (no repaint), and fades when the pointer leaves.
 * Mouse and trackpad only, and off for people who prefer reduced motion. It sits inside the page's own backdrop
 * (the full-screen .app-bg), above the cloth and below everything on the page.
 */
export function SilkLight() {
  const pathname = usePathname();
  const [host, setHost] = useState<HTMLElement | null>(null);

  // The backdrop that fills the screen on this page: the deepest .app-bg as wide as the window.
  useEffect(() => {
    const fine = window.matchMedia("(pointer: fine)").matches;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!fine || calm) return;
    const frame = requestAnimationFrame(() => {
      const all = Array.from(document.querySelectorAll<HTMLElement>(".app-bg"));
      const full = all.filter((el) => el.getBoundingClientRect().width >= window.innerWidth * 0.9 && !el.closest(".theme-clean_light"));
      setHost(full[full.length - 1] ?? null);
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  return host ? createPortal(<Light />, host) : null;
}

function Light() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!el) return;
    let x = window.innerWidth * 0.7, y = window.innerHeight * 0.3; // where the light rests before the pointer moves
    let tx = x, ty = y, raf = 0;
    const place = () => {
      x += (tx - x) * 0.08;
      y += (ty - y) * 0.08;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.5 ? requestAnimationFrame(place) : 0;
    };
    const wake = () => { if (!raf) raf = requestAnimationFrame(place); };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      tx = e.clientX; ty = e.clientY;
      el.style.opacity = "1";
      wake();
    };
    const leave = () => { el.style.opacity = "0"; };
    place();
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("blur", leave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("blur", leave);
    };
  }, [el]);

  return <div ref={setEl} className="silk-light" aria-hidden />;
}
