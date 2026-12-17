"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";

/**
 * Brings the silk backdrop to life. The cloth's folds, the light on them and the gold are separate layers that
 * follow the page at different depths as it scrolls, and they carry momentum: a fast flick drags the cloth, a slow
 * scroll barely stirs it, and when the page stops the cloth swings back and settles, like satin that was tugged.
 * On mouse and trackpad a soft light also drifts after the pointer.
 *
 * Everything moves by transform only (no repaint) and the loop sleeps when nothing is moving. With reduced motion
 * this does nothing and the still silk drawn in CSS stays. Until it mounts (and without JavaScript) the CSS silk
 * shows on its own; once mounted it adds .silk-live to the backdrop, which hands those layers over to this.
 */
export function SilkBackdrop() {
  const pathname = usePathname();
  const [host, setHost] = useState<HTMLElement | null>(null);

  // The backdrop that fills the screen on this page: the deepest .app-bg as wide as the window.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const frame = requestAnimationFrame(() => {
      const all = Array.from(document.querySelectorAll<HTMLElement>(".app-bg"));
      const full = all.filter((el) => el.getBoundingClientRect().width >= window.innerWidth * 0.9 && !el.closest(".theme-clean_light"));
      setHost(full[full.length - 1] ?? null);
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  return host ? createPortal(<Layers host={host} />, host) : null;
}

/** How far momentum throws the cloth (px), and how far the sheen slides across it, as light does when satin moves. */
const SWING = 30;
const SLIDE = 44;
const STRETCH = 0.035;

function Layers({ host }: { host: HTMLElement }) {
  const [folds, setFolds] = useState<HTMLDivElement | null>(null);
  const [shine, setShine] = useState<HTMLDivElement | null>(null);
  const [gold, setGold] = useState<HTMLDivElement | null>(null);
  const [light, setLight] = useState<HTMLDivElement | null>(null);
  const [fine] = useState(() => window.matchMedia("(pointer: fine)").matches);

  // Scroll: parallax by page position, plus a spring that is pushed by scroll speed.
  useEffect(() => {
    if (!folds || !shine || !gold) return;
    host.classList.add("silk-live");

    let raf = 0;
    let last = performance.now();
    let lastY = window.scrollY;
    let speed = 0; // smoothed scroll speed, px per ms
    let pos = 0; // the spring's swing, about -1..1
    let vel = 0;

    const travel = (el: HTMLElement) => el.offsetHeight - window.innerHeight; // the extra height each layer has to drift

    const draw = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      // The folds, their sheen and the gold on their crests are one cloth: they move together. A fast scroll drags
      // it and stretches it a little from the side it is pulled; the sheen slides along the folds as it moves.
      const y = (-p * travel(folds) + pos * SWING).toFixed(2);
      const stretch = `scaleY(${(1 + Math.abs(pos) * STRETCH).toFixed(4)})`;
      const origin = pos >= 0 ? "50% 0%" : "50% 100%";
      for (const el of [folds, shine, gold]) el.style.transformOrigin = origin;
      folds.style.transform = `translate3d(0, ${y}px, 0) ${stretch}`;
      gold.style.transform = `translate3d(0, ${y}px, 0) ${stretch}`;
      shine.style.transform = `translate3d(${(pos * SLIDE).toFixed(2)}px, ${y}px, 0) ${stretch}`;
    };

    const step = (now: number) => {
      const dt = Math.min(48, Math.max(1, now - last));
      last = now;
      const y = window.scrollY;
      speed += ((y - lastY) / dt - speed) * 0.25;
      lastY = y;
      // An underdamped spring chasing the scroll speed: it leans with the scroll, then overshoots a little and settles.
      const target = Math.max(-1, Math.min(1, speed / 3));
      const t = dt / 16.67;
      vel += ((target - pos) * 0.06 - vel * 0.16) * t;
      pos += vel * t;
      draw();
      const resting = Math.abs(speed) < 0.002 && Math.abs(pos) < 0.0015 && Math.abs(vel) < 0.0015;
      if (resting) { speed = 0; pos = 0; vel = 0; draw(); raf = 0; }
      else raf = requestAnimationFrame(step);
    };
    const wake = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(step);
    };

    draw();
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", wake, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", wake);
      window.removeEventListener("resize", wake);
      host.classList.remove("silk-live");
    };
  }, [host, folds, shine, gold]);

  // Pointer: a soft light that eases after the mouse. Mouse and pen only.
  useEffect(() => {
    if (!light) return;
    let x = window.innerWidth * 0.7, y = window.innerHeight * 0.3; // where the light rests before the pointer moves
    let tx = x, ty = y, raf = 0;
    const place = () => {
      x += (tx - x) * 0.08;
      y += (ty - y) * 0.08;
      light.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.5 ? requestAnimationFrame(place) : 0;
    };
    const wake = () => { if (!raf) raf = requestAnimationFrame(place); };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      tx = e.clientX; ty = e.clientY;
      light.style.opacity = "1";
      wake();
    };
    const leave = () => { light.style.opacity = "0"; };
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
  }, [light]);

  // Painted in this order, all behind the page: folds blended into the cloth, edge shade, the satin sheen, the grain
  // and the shade pool behind the content, the gold, then the pointer light.
  return (
    <>
      <div ref={setFolds} className="silk-layer silk-folds" aria-hidden />
      <div className="silk-layer silk-shade" aria-hidden />
      <div ref={setShine} className="silk-layer silk-sheen" aria-hidden />
      <div className="silk-layer silk-veil" aria-hidden />
      <div ref={setGold} className="silk-layer silk-gold" aria-hidden />
      {fine && <div ref={setLight} className="silk-light" aria-hidden />}
    </>
  );
}
