"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { currentTier } from "@/frontend/browser/device-tier";

/**
 * Brings the silk backdrop to life as the page moves. The folds, their satin sheen and the gold on their crests are
 * one cloth, drawn as layers that move together:
 *   - it drifts up as you read down the page, and sways a little from side to side with every screen you scroll,
 *     while the sheen glides across the folds, as light does over satin that moves;
 *   - it has weight: it follows the scroll through a spring, so a fast scroll leaves it trailing, stretched, its sheen
 *     sliding along the folds, a slow scroll barely stirs it, and when the page stops it glides into place.
 * Out-of-focus lens lights (bokeh) float at two depths in front of the cloth and drift at their own speeds.
 * On mouse and trackpad a soft light also drifts after the pointer.
 *
 * With reduced motion the cloth still follows the scroll and its speed (the person is moving it themselves), but it
 * settles without swinging past, and there is no pointer light. Everything moves by transform only (no repaint),
 * sizes are measured only when they change, and nothing runs while the page is still. Until this mounts (and
 * without JavaScript) the CSS silk shows on its own; once mounted it adds .silk-live to the backdrop, which hands
 * those layers over to this.
 */
export function SilkBackdrop() {
  const pathname = usePathname();
  const [host, setHost] = useState<HTMLElement | null>(null);

  // The backdrop that fills the screen on this page: the deepest .app-bg as wide as the window.
  useEffect(() => {
    // The homepage owns its glass scene. Other routes keep their existing silk.
    if (pathname === "/") return;
    const frame = requestAnimationFrame(() => {
      // Pages that mount the glass backdrop get its light, not the old silk and bokeh on top of it.
      if (document.querySelector("[data-glass-backdrop]")) return setHost(null);
      const all = Array.from(document.querySelectorAll<HTMLElement>(".app-bg"));
      const full = all.filter((el) => el.getBoundingClientRect().width >= window.innerWidth * 0.9 && !el.closest(".theme-clean_light"));
      setHost(full[full.length - 1] ?? null);
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  return pathname !== "/" && host ? createPortal(<Layers key={pathname} host={host} />, host) : null;
}

/**
 * The cloth's weight. It follows the scroll through a spring, so it trails behind in proportion to how fast the page
 * moves and glides into place when it stops. Higher FREQ = it catches up faster; DAMPING below 1 lets it swing a
 * little past and back (only when motion is welcome), 1 settles without swinging.
 */
const FREQ = 7.5; // rad/s: catches up in about half a second
const DAMPING = { lively: 0.62, calm: 1 };
/** How far the trailing shows (px of cloth per px of scroll behind), and its limit. */
const DRAG = 0.09;
const DRAG_MAX = 70;
/** At full speed (px/s): how much the cloth stretches, and how far its sheen slides along the folds (px). */
const FAST = 3200;
const STRETCH = 0.06;
const SLIDE = 60;
/** Scroll distance (px) for one slow sway of the cloth; how far it sways (px) and how far its sheen glides (px). */
const SWAY_PERIOD = 650;
const SWAY = 26;
const GLIDE = 42;

function Layers({ host }: { host: HTMLElement }) {
  const [folds, setFolds] = useState<HTMLDivElement | null>(null);
  const [shine, setShine] = useState<HTMLDivElement | null>(null);
  const [gold, setGold] = useState<HTMLDivElement | null>(null);
  const [far, setFar] = useState<HTMLDivElement | null>(null);
  const [near, setNear] = useState<HTMLDivElement | null>(null);
  const [light, setLight] = useState<HTMLDivElement | null>(null);
  // Sections with their own colour (data-mood). The first is the cloth itself; each later one is a layer of its
  // colour that fades in as the page reaches it, so the cloth changes colour gradually, never at a line.
  const [sections] = useState(() => Array.from(document.querySelectorAll<HTMLElement>("[data-mood]")));
  const moods = useRef<(HTMLDivElement | null)[]>([]);
  // Low-end devices (see device-tier) get the still cloth too: it changes colour with the page but runs no spring.
  const [lite] = useState(() => currentTier() === "lite");
  const [reduced, setCalm] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const calm = reduced || lite;
  const [fine] = useState(() => window.matchMedia("(pointer: fine)").matches);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setCalm(preference.matches);
    preference.addEventListener("change", sync);
    return () => preference.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!folds || !shine || !gold || !far || !near) return;
    host.classList.add("silk-live");

    // Sizes, measured only when they change, so a frame never waits on layout.
    let travel = 0; // the extra height the cloth has to drift through
    let farTravel = 0, nearTravel = 0; // and the lens lights, which sit at their own depths
    let max = 1; // how far the page scrolls
    let tops: number[] = []; // where each section starts on the page
    const measure = () => {
      travel = Math.max(0, folds.offsetHeight - window.innerHeight);
      farTravel = Math.max(0, far.offsetHeight - window.innerHeight);
      nearTravel = Math.max(0, near.offsetHeight - window.innerHeight);
      max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      tops = sections.map((el) => el.getBoundingClientRect().top + window.scrollY);
    };

    // The cloth's own scroll position and speed, chasing the page's.
    let at = window.scrollY;
    let speed = 0; // px per second
    let raf = 0;
    let last = 0;
    const damping = calm ? DAMPING.calm : DAMPING.lively;

    const draw = () => {
      const sy = window.scrollY;
      const p = Math.min(1, Math.max(0, at / max));
      const phase = at / SWAY_PERIOD;
      const behind = Math.max(-DRAG_MAX, Math.min(DRAG_MAX, (sy - at) * DRAG)); // trailing the page, by its speed
      const fast = Math.min(1, Math.abs(speed) / FAST);
      const y = -p * travel + Math.sin(phase * 0.6) * 12 + behind;
      const x = Math.sin(phase) * SWAY;
      // Always a touch larger than the screen, breathing a little as it sways, so its edges never show; a fast
      // scroll stretches it along the way it is pulled.
      const scale = 1.03 + 0.02 * Math.sin(phase * 0.8 + 0.6);
      const size = `scale(${scale.toFixed(4)}, ${(scale * (1 + fast * STRETCH)).toFixed(4)})`;
      const cloth = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) ${size}`;
      folds.style.transform = cloth;
      gold.style.transform = cloth;
      const glide = Math.sin(phase * 1.4 + 1.2) * GLIDE + Math.sign(speed) * fast * SLIDE;
      shine.style.transform = `translate3d(${(x + glide).toFixed(2)}px, ${y.toFixed(2)}px, 0) ${size}`;
      // Lens lights: the far ones drift a little, the near ones sweep past faster and trail further on a fast
      // scroll, so the cloth seems to sit between them, as in a photograph taken wide open.
      far.style.transform = `translate3d(${(x * 0.5).toFixed(2)}px, ${(-p * farTravel + behind * 0.6).toFixed(2)}px, 0)`;
      near.style.transform = `translate3d(${(-x * 0.8).toFixed(2)}px, ${(-p * nearTravel + behind * 1.7).toFixed(2)}px, 0)`;
      if (calm) {
        for (const layer of [folds, gold, shine, far, near]) layer.style.transform = "none";
      }
      // Colour: a reading line that runs from mid-screen at the top of the page to the very bottom at its end, so
      // the last section (often the footer) still gets its turn. Each section's colour fades in over about two thirds of a
      // screen of scrolling as it arrives, following the cloth's own smoothed scroll.
      const vh = window.innerHeight;
      const line = at + vh * (0.5 + 0.5 * p);
      for (let k = 1; k < tops.length; k++) {
        const el = moods.current[k - 1];
        if (!el) continue;
        const t = Math.min(1, Math.max(0, (line - ((tops[k] ?? 0) - 0.4 * vh)) / (0.65 * vh)));
        el.style.opacity = (t * t * (3 - 2 * t)).toFixed(3);
      }
    };

    const step = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const target = window.scrollY;
      if (calm) { at = target; speed = 0; draw(); return; }
      // A damped spring, in small steps so it stays steady even when a frame runs late.
      const n = Math.ceil(dt / 0.008);
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        speed += (FREQ * FREQ * (target - at) - 2 * damping * FREQ * speed) * h;
        at += speed * h;
      }
      draw();
      if (Math.abs(target - at) < 0.2 && Math.abs(speed) < 2) { at = target; speed = 0; draw(); }
      else raf = requestAnimationFrame(step);
    };
    const wake = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(step);
    };
    const resize = () => { measure(); wake(); };

    measure();
    draw();
    const sizes = new ResizeObserver(resize);
    sizes.observe(document.documentElement);
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", resize, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      sizes.disconnect();
      window.removeEventListener("scroll", wake);
      window.removeEventListener("resize", resize);
      host.classList.remove("silk-live");
    };
  }, [host, folds, shine, gold, far, near, calm, sections]);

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
      {sections.slice(1).map((s, i) => (
        <div key={i} ref={(el) => { moods.current[i] = el; }} className="silk-layer silk-mood" data-m={s.dataset.mood} aria-hidden />
      ))}
      <div ref={setFolds} className="silk-layer silk-folds" aria-hidden />
      <div className="silk-layer silk-shade" aria-hidden />
      <div ref={setShine} className="silk-layer silk-sheen" aria-hidden />
      <div ref={setFar} className="silk-layer silk-bokeh silk-bokeh-far" aria-hidden />
      <div ref={setNear} className="silk-layer silk-bokeh silk-bokeh-near" aria-hidden />
      <div className="silk-layer silk-veil" aria-hidden />
      <div ref={setGold} className="silk-layer silk-gold" aria-hidden />
      {fine && !calm && <div ref={setLight} className="silk-light" aria-hidden />}
    </>
  );
}
