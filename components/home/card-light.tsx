"use client";

import { useEffect } from "react";

/**
 * Lights the home page's feature cards: the glow follows the pointer across a card, and a tap on a phone gives the
 * card the same lifted, lit state a mouse gets on hover, for a moment, so touch visitors see what hover shows.
 * Cards opt in with data-light. Nothing runs for reduced motion beyond the static hover styles.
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
    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerdown", touch, { passive: true });
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerdown", touch);
      timers.forEach((t) => window.clearTimeout(t));
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
