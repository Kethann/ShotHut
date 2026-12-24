"use client";

import { useEffect } from "react";

/**
 * Lights the home page's feature cards: the glow follows the pointer across a card, and a tap on a phone gives the
 * card the same lifted, lit state a mouse gets on hover, for a moment, so touch visitors see what hover shows.
 * Cards opt in with data-light. Pieces marked data-reveal play their entrance once, when they scroll into view: they
 * are only "armed" (held in their starting pose) when they start below the fold and motion is welcome, so without
 * JavaScript, or with reduced motion, everything is simply shown.
 */
export function CardLight() {
  useEffect(() => {
    let frame = 0;
    const timers = new Map<HTMLElement, number>();
    const move = (e: PointerEvent) => {
      const card = (e.target as Element | null)?.closest<HTMLElement>("[data-light]");
      if (!card || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
        card.style.setProperty("--my", `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
        card.style.setProperty("--px", ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
        card.style.setProperty("--py", ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
      });
    };
    const touch = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      const card = (e.target as Element | null)?.closest<HTMLElement>("[data-light]");
      if (!card) return;
      move(e);
      card.setAttribute("data-touched", "");
      window.clearTimeout(timers.get(card));
      timers.set(card, window.setTimeout(() => card.removeAttribute("data-touched"), 1600));
    };
    const leave = (e: PointerEvent) => {
      const card = (e.target as Element | null)?.closest<HTMLElement>("[data-light]");
      if (card && !card.contains(e.relatedTarget as Node | null)) { card.style.setProperty("--px", "0"); card.style.setProperty("--py", "0"); }
    };
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const reveal = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.setAttribute("data-inview", "");
        reveal.unobserve(e.target);
      }
    }, { threshold: 0.35 });
    document.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => {
      if (calm || el.getBoundingClientRect().top < window.innerHeight * 0.8) return;
      el.setAttribute("data-armed", "");
      reveal.observe(el);
    });
    document.addEventListener("pointerout", leave, { passive: true });
    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerdown", touch, { passive: true });
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerdown", touch);
      document.removeEventListener("pointerout", leave);
      reveal.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
