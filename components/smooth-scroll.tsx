"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** How quickly the page eases to where the wheel sends it: the time (s) to cover about two thirds of the way. */
const EASE = 0.11;

/**
 * Smooth wheel scrolling. A mouse wheel moves the page in hard steps (and browsers drop their own smoothing when the
 * system's animation effects are off); here each notch eases the page to its new place instead, and notches that
 * follow quickly add up into one long glide. Touch screens keep their own native momentum, untouched.
 *
 * It steps aside whenever the wheel belongs to something else: zooming (Ctrl/⌘), sideways scrolling, a list or panel
 * that can still scroll itself, form controls, and pages whose scrolling is locked (an open sheet). Keyboard,
 * scrollbar and links scroll natively; if any of them moves the page mid-glide, the glide gives way at once.
 */
export function SmoothScroll() {
  const pathname = usePathname();

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const root = document.documentElement;
    let target = window.scrollY;
    let current = window.scrollY;
    let raf = 0;
    let last = 0;

    const maxY = () => Math.max(0, root.scrollHeight - window.innerHeight);
    const locked = () => getComputedStyle(root).overflowY === "hidden" || getComputedStyle(document.body).overflowY === "hidden";
    // Would this wheel scroll something inside the page first (a list, a panel, a text box)?
    const scrollsInside = (from: EventTarget | null, dy: number) => {
      for (let el = from instanceof Element ? from : null; el && el !== document.body && el !== root; el = el.parentElement) {
        if (el.matches("input, select, textarea, [data-native-scroll]")) return true;
        const { overflowY } = getComputedStyle(el);
        if (!/(auto|scroll|overlay)/.test(overflowY) || el.scrollHeight <= el.clientHeight + 1) continue;
        if (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true;
      }
      return false;
    };

    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      current += (target - current) * (1 - Math.exp(-dt / EASE));
      if (Math.abs(target - current) < 0.5) current = target;
      window.scrollTo({ top: current, behavior: "instant" });
      raf = current === target ? 0 : requestAnimationFrame(step);
    };

    const onWheel = (e: WheelEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.deltaY === 0) return;
      const dy = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? window.innerHeight : 1);
      if (locked() || scrollsInside(e.target, dy)) return;
      e.preventDefault();
      if (!raf) {
        current = window.scrollY;
        target = current;
        last = performance.now();
        raf = requestAnimationFrame(step);
      }
      target = Math.min(maxY(), Math.max(0, target + dy));
    };
    // Something else moved the page mid-glide (keyboard, scrollbar, a link): let it lead.
    const onScroll = () => {
      if (raf && Math.abs(window.scrollY - current) > 3) stop();
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      stop();
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", onScroll);
    };
  }, [pathname]);

  return null;
}
