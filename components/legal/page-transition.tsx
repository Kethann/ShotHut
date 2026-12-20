"use client";

import { useLayoutEffect, useRef } from "react";
import styles from "./legal-layout.module.css";

const DIRECTIONS = ["translateX(12px)", "translateX(-12px)", "translateY(10px)", "translateY(-10px)"];
let lastDirection = -1;

/** A short entrance for each new page; the navigation itself stays still. */
export function LegalPageTransition({ children }: { children: React.ReactNode }) {
  const content = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const node = content.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!node || typeof node.animate !== "function" || motion.matches || document.hidden) return;

    // Vary the direction once per page, never on rerenders or while reading.
    lastDirection = lastDirection < 0
      ? Math.floor(Math.random() * DIRECTIONS.length)
      : (lastDirection + 1 + Math.floor(Math.random() * (DIRECTIONS.length - 1))) % DIRECTIONS.length;
    const animation = node.animate([
      { opacity: 0, transform: DIRECTIONS[lastDirection] },
      { opacity: 1, transform: "none" },
    ], { duration: 320, easing: "cubic-bezier(.22, 1, .36, 1)" });
    const stop = () => { if (motion.matches || document.hidden) animation.cancel(); };
    motion.addEventListener("change", stop);
    document.addEventListener("visibilitychange", stop);
    return () => {
      animation.cancel();
      motion.removeEventListener("change", stop);
      document.removeEventListener("visibilitychange", stop);
    };
  }, []);

  return <div ref={content} className={styles.pageContent}>{children}</div>;
}
