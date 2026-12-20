"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { mountGlassBackdrop } from "./glass-renderer";
import styles from "./glass-backdrop.module.css";

export function GlassBackdrop() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const controller = useRef<ReturnType<typeof mountGlassBackdrop> | null>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!canvas.current) return;
    const instance = mountGlassBackdrop(canvas.current);
    controller.current = instance;
    return () => { instance.dispose(); controller.current = null; };
  }, []);

  return (
    <>
      <div className={styles.backdrop} aria-hidden="true">
        <div className={styles.still} />
        <canvas ref={canvas} className={styles.canvas} />
        <div className={styles.veil} />
      </div>
      <button
        type="button"
        className={styles.motion}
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
      </button>
    </>
  );
}
