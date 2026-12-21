"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { mountGlassBackdrop } from "./glass-renderer";
import styles from "./glass-backdrop.module.css";

/** `control={false}` drops the floating motion switch, for short pages (sign-in) where it would only be clutter. */
export function GlassBackdrop({ control = true }: { control?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const controller = useRef<ReturnType<typeof mountGlassBackdrop> | null>(null);
  const [paused, setPaused] = useState(false);
  // The motion switch floats in the bottom corner; at the end of the page it would sit on the footer's links, so it
  // steps aside while the footer is in view and comes back as soon as the visitor scrolls up.
  const [atFooter, setAtFooter] = useState(false);
  useEffect(() => {
    const footer = document.querySelector("footer");
    if (!footer) return;
    const io = new IntersectionObserver(([e]) => setAtFooter(!!e?.isIntersecting));
    io.observe(footer);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!canvas.current) return;
    const instance = mountGlassBackdrop(canvas.current);
    controller.current = instance;
    return () => { instance.dispose(); controller.current = null; };
  }, []);

  return (
    <>
      <div className={styles.backdrop} data-glass-backdrop="" aria-hidden="true">
        <div className={styles.still} />
        <canvas ref={canvas} className={styles.canvas} />
        <div className={styles.veil} />
      </div>
      {control ? <button
        type="button"
        className={styles.motion}
        data-away={atFooter || undefined}
        tabIndex={atFooter ? -1 : undefined}
        aria-label={paused ? "Resume background motion" : "Pause background motion"}
        aria-pressed={paused}
        title={paused ? "Resume background motion" : "Pause background motion"}
        onClick={() => {
          controller.current?.pause(!paused);
          setPaused(!paused);
        }}
      >
        {paused ? <Play size={13} aria-hidden /> : <Pause size={13} aria-hidden />}
        <span>{paused ? "Motion paused" : "Motion on"}</span>
      </button> : null}
    </>
  );
}
