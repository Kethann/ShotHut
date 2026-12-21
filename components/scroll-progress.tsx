"use client";

import { useEffect, useRef } from "react";
import styles from "./scroll-progress.module.css";

/**
 * Reading progress for the public pages: a thread of gold across the top that opens out from the centre as the
 * visitor scrolls, in place of the browser's side scrollbar (hidden while this is mounted; wheel, touch, keys and
 * the scrollbar's own gestures all still scroll). Pages too short to scroll show nothing.
 */
export function ScrollProgress() {
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const hide = styles.hideScrollbar ?? "";
    if (hide) root.classList.add(hide);
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = bar.current;
      if (!el) return;
      const max = root.scrollHeight - window.innerHeight;
      const p = max > 4 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      el.style.setProperty("--p", p.toFixed(4));
      el.toggleAttribute("data-on", max > 4 && p > 0.002);
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    // content that loads late (images, the gallery strip) changes the page height without a scroll
    const ro = new ResizeObserver(queue);
    ro.observe(document.body);
    return () => {
      if (hide) root.classList.remove(hide);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={bar} className={styles.track} aria-hidden="true">
      <div className={styles.glow} />
      <div className={styles.line} />
      <div className={styles.spark} />
    </div>
  );
}
