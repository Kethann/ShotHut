"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, GalleryVerticalEnd, Images, ScanFace, X, ZoomIn } from "lucide-react";
import { newEvening, type DemoEvening } from "@/shared/home-demo";
import { lockScroll } from "@/frontend/browser/scroll-lock";
import styles from "./live-demo.module.css";

// arrive, selfie, search, found, sorted: each long enough to read its caption and see what changed
const STEPS = [3000, 2100, 2200, 2300, 3400];
// The story in three chapters; each owns a run of steps, and its thread fills across them as they play.
const CHAPTERS = [
  { label: "Live photos", icon: Images, from: 0, to: 0 },
  { label: "Selfie match", icon: ScanFace, from: 1, to: 3 },
  { label: "Your gallery", icon: GalleryVerticalEnd, from: 4, to: 4 },
] as const;
const chapterOf = (step: number) => CHAPTERS.findIndex((c) => step >= c.from && step <= c.to);
/** How far through its chapter the story is at the start (and end) of a step, 0 to 1. */
function chapterSpan(step: number) {
  const c = CHAPTERS[chapterOf(step)]!;
  const steps = STEPS.slice(c.from, c.to + 1);
  const total = steps.reduce((a, b) => a + b, 0);
  const before = steps.slice(0, step - c.from).reduce((a, b) => a + b, 0);
  return { from: before / total, to: (before + STEPS[step]!) / total };
}
// Jewel-toned resins that sit with the site's plum and gold: rosewood, burgundy, midnight ink, aubergine, mulberry.
const RESINS = [
  ["#b35d74", "#842f4f", "#4a1429"],
  ["#a34052", "#702036", "#3b0b1b"],
  ["#565c98", "#33366c", "#17183a"],
  ["#7a559c", "#4f2d74", "#271240"],
  ["#9b4a7c", "#6a2556", "#36102e"],
] as const;

/** Self-contained invitation card: simulated arrivals, selfie matching, and sorting.
 * Can be placed in any layout; every instance has independent playback and SVG IDs. */
export function LiveDemo({ first, className = "" }: { first: DemoEvening; className?: string }) {
  const prefix = `gallery-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [evening, setEvening] = useState(first);
  const [resin, setResin] = useState(0);
  const [step, setStep] = useState(0);
  const [loop, setLoop] = useState(0);
  const [selection, setSelection] = useState(0);
  // A complete, shaped card is present in server HTML, before measurement or JS.
  const [size, setSize] = useState({ w: 400, h: 520 });
  const shape = useMemo(() => drawPlaque(size.w, size.h, prefix), [size, prefix]);
  const [count, setCount] = useState(first.total);
  const [visible, setVisible] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  const [calm, setCalm] = useState(false);
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cells = useRef<(HTMLElement | null)[]>([]);
  const before = useRef<DOMRect[] | null>(null);
  const arrived = useRef(new Set<string>());
  const stopAt = useRef(STEPS.length - 1);
  const playing = visible && tabVisible && !paused && selected === null;
  const found = evening.photos.filter((p) => p.you).length;

  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const measure = () => {
      const w = el.offsetWidth, h = el.offsetHeight;
      if (w <= 0 || h <= 0) return;
      setSize((s) => Math.abs(s.w - w) < 1 && Math.abs(s.h - h) < 1 ? s : { w, h });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      setCalm(preference.matches);
      // Reduced motion holds the story still; turning the setting off lets it play again.
      setPaused(preference.matches);
      stopAt.current = STEPS.length - 1;
    };
    sync();
    preference.addEventListener("change", sync);
    return () => preference.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const sync = () => setTabVisible(!document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!playing || leaving) return;
    // Reduced motion: a chosen chapter plays through its own steps, then rests on the last one.
    if (calm && step >= stopAt.current) { setPaused(true); return; }
    const id = window.setTimeout(() => {
      if (step === 3) before.current = cells.current.map((c) => c?.getBoundingClientRect() ?? new DOMRect());
      if (step === STEPS.length - 1) setLeaving(true);
      else setStep(step + 1);
    }, STEPS[step] ?? 2000);
    return () => window.clearTimeout(id);
  }, [step, playing, leaving, loop, selection, calm]);

  useEffect(() => {
    if (!leaving || !playing) return;
    const id = window.setTimeout(() => {
      const next = newEvening();
      arrived.current.clear();
      setResin((r) => (r + 1 + Math.floor(Math.random() * (RESINS.length - 1))) % RESINS.length);
      setEvening(next);
      setCount(next.total);
      setStep(0);
      setLoop((n) => n + 1);
      setLeaving(false);
    }, calm ? 0 : 900);
    return () => window.clearTimeout(id);
  }, [leaving, calm, playing]);

  useEffect(() => {
    if (!playing) return;
    const ids = evening.photos.filter((p) => !arrived.current.has(p.id)).map((p) => window.setTimeout(() => {
      arrived.current.add(p.id);
      setCount((c) => c + 1);
    }, 520 + p.arrive * 170));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [evening, playing, loop]);

  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    if (!was || calm) return;
    const animations = cells.current.flatMap((c, i) => {
      const from = was[i];
      if (!c || !from) return [];
      const to = c.getBoundingClientRect();
      const dx = from.left - to.left, dy = from.top - to.top;
      if (Math.abs(dx) + Math.abs(dy) < 1) return [];
      return [c.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: 850, easing: "cubic-bezier(0.45, 0, 0.2, 1)" },
      )];
    });
    return () => animations.forEach((animation) => animation.cancel());
  }, [step, calm]);

  useEffect(() => {
    if (selected !== null && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [selected]);

  const viewingPhoto = selected !== null;
  useEffect(() => {
    if (viewingPhoto) return lockScroll();
  }, [viewingPhoto]);

  const chooseChapter = (index: number) => {
    const { from, to } = CHAPTERS[index]!;
    before.current = cells.current.map((c) => c?.getBoundingClientRect() ?? new DOMRect());
    setLeaving(false);
    setStep(from);
    // Selecting a chapter restarts its timer, even when it is already selected. With reduced motion
    // the story stays still on its own, but a chosen chapter plays its steps once and stops.
    if (calm) { stopAt.current = to; setPaused(false); }
    setSelection((n) => n + 1);
  };
  const closePhoto = () => dialog.current?.close();
  const photos = evening.photos;
  const order = step === 4 ? [...photos.keys()].sort((a, b) => Number(photos[b]!.you) - Number(photos[a]!.you) || a - b) : [...photos.keys()];
  const caption = ["New photos arriving live", "A guest takes a selfie", "Looking for their face…", `${found} photos of them, found`, "Their photos, first in line"][step];
  const chapter = chapterOf(step);
  const span = chapterSpan(step);
  const selectedPhoto = selected === null ? null : photos[selected];

  return (
    <div className={`${styles.root} ${className}`} role="region" aria-label="Interactive gallery demo" data-paused={!playing || undefined}>
      <p className="sr-only">A preview with sample photos. Choose a step to explore, or play the whole story. Select any photo to enlarge it.</p>
      <div ref={card} id={`${prefix}-gallery`} className={`demo plaque ${styles.card}`} data-drawn data-step={step} data-leaving={leaving && playing || undefined} style={{ ["--band" as string]: RESINS[resin]![2], ["--band-light" as string]: RESINS[resin]![1] }}>
        <Plaque resin={RESINS[resin]!} layer="back" prefix={prefix} size={size} shape={shape} />
        <div className={styles.content}>
          <div className={styles.cardHeading}>
            {/* A lacquered nameplate: near-black, tinted by the resin, with a sweep of gold foil like a pressed card. */}
            <svg className={styles.foil} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <defs>
                <linearGradient id={`${prefix}-foil`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#fff2c6" />
                  <stop offset="0.3" stopColor="#e6bd5c" />
                  <stop offset="0.62" stopColor="#a8761f" />
                  <stop offset="0.85" stopColor="#f2d38a" />
                  <stop offset="1" stopColor="#c08f34" />
                </linearGradient>
              </defs>
              <path d="M74,0 C80,20 88,36 100,46 L100,52 C86,42 77,24 70,0 Z" fill={`url(#${prefix}-foil)`} opacity="0.92" />
              <path d="M82,0 C87,12 93,20 100,25 L100,26.6 C92,21.6 86,13 80.6,0 Z" fill={`url(#${prefix}-foil)`} opacity="0.7" />
            </svg>
            <p key={`t${loop}`} className={`plaque-names text-gold demo-caption ${styles.names}`}>{evening.title}</p>
            <div className={styles.eventRow}>
              <p key={`e${loop}`} className={`demo-caption ${styles.event}`}>{evening.event}</p>
              <div className={styles.liveStatus}>
                <span className="live-badge"><span className="live-dot" aria-hidden />Live</span>
                <span>{count.toLocaleString("en-IN")} photos</span>
              </div>
            </div>
          </div>
          <div className={styles.grid} key={loop}>
            <span className="sheet-scan" aria-hidden />
            {order.map((i, at) => {
              const p = photos[i]!;
              return (
                <figure key={p.id} ref={(el) => { cells.current[i] = el; }} className="demo-frame" data-you={p.you || undefined} style={{ ["--i" as string]: p.arrive, ["--row" as string]: Math.floor(at / 3) }}>
                  <button type="button" className={styles.photoButton} aria-label={`View demo photo taken at ${p.t}`} onClick={() => setSelected(i)}>
                    <span className="sheet-photo" style={{ background: p.paint }} />
                    <span className={styles.zoomHint} aria-hidden><ZoomIn size={15} strokeWidth={1.8} /></span>
                    {p.you && step >= 3 && <span className={styles.youBadge}>You</span>}
                  </button>
                  <figcaption className={styles.time}>{p.t}</figcaption>
                </figure>
              );
            })}
          </div>
          <div className={`plaque-panel ${styles.panel}`}>
            <span className="demo-selfie" style={{ background: evening.selfie }} data-on={step >= 1 || undefined} aria-hidden />
            <p key={step} className={`demo-caption ${styles.caption}`} data-gold={step >= 3 || undefined} aria-live={paused ? "polite" : "off"}>{caption}</p>
            <span className={styles.stepNo} aria-hidden>{step + 1}<small> / {STEPS.length}</small></span>
            {/* Like a short film's scrubber: done steps full, the current one filling over its own length. */}
            <span className={styles.progress} aria-hidden>
              {STEPS.map((ms, i) => (
                <i key={i} data-done={i < step || undefined} data-now={i === step || undefined}>
                  {i === step && <b key={`${loop}-${selection}`} style={{ animationDuration: `${ms}ms` }} />}
                </i>
              ))}
            </span>
          </div>
        </div>
        <Plaque resin={RESINS[resin]!} layer="front" prefix={prefix} size={size} shape={shape} />
      </div>
      {/* Chapters of the story, not buttons on a player: it plays on its own, round after round, each time for a new
          couple in a new colour. Each chapter's gold thread fills while it plays; choosing one jumps there and the
          story carries on from it. */}
      <nav className={styles.chapters} aria-label="Demo chapters" data-leaving={leaving && playing || undefined}>
        {CHAPTERS.map(({ label, icon: Icon }, i) => (
          <button
            type="button"
            key={label}
            aria-controls={`${prefix}-gallery`}
            aria-current={chapter === i ? "step" : undefined}
            data-done={i < chapter || undefined}
            title={chapter === i ? undefined : label}
            onClick={() => chooseChapter(i)}
          >
            <Icon className={styles.chapterIcon} size={17} strokeWidth={1.6} aria-hidden />
            {/* the label is always there for screen readers; on screen it opens out only for the chapter that's playing */}
            <span className={styles.chapterLabel}><span>{label}</span></span>
            <span className={styles.thread} aria-hidden>
              {i === chapter && (
                <b
                  key={`${loop}-${selection}-${step}`}
                  style={{ ["--from" as string]: span.from, ["--to" as string]: span.to, animationDuration: `${STEPS[step]}ms` }}
                />
              )}
            </span>
          </button>
        ))}
      </nav>
      <dialog ref={dialog} className={styles.viewer} onClose={() => setSelected(null)} onClick={(e) => { if (e.target === e.currentTarget) closePhoto(); }} onKeyDown={(e) => {
        if (e.key === "ArrowLeft") setSelected((i) => i === null ? null : (i + photos.length - 1) % photos.length);
        if (e.key === "ArrowRight") setSelected((i) => i === null ? null : (i + 1) % photos.length);
      }} aria-label="Demo photo preview">
        <div className={styles.viewerHeader}><span>{evening.title}<small>Sample gallery · {selectedPhoto?.t}</small></span><button type="button" onClick={closePhoto} aria-label="Close photo preview" autoFocus><X size={20} /></button></div>
        <div className={styles.viewerPhoto} role="img" aria-label={`Celebration scene at ${selectedPhoto?.t ?? ""}`} style={{ background: selectedPhoto?.paint }} />
        <div className={styles.viewerNav}>
          <button type="button" aria-label="Previous photo" onClick={() => setSelected((i) => i === null ? null : (i + photos.length - 1) % photos.length)}><ChevronLeft size={19} /></button>
          <span>{(selected ?? 0) + 1} / {photos.length}</span>
          <button type="button" aria-label="Next photo" onClick={() => setSelected((i) => i === null ? null : (i + 1) % photos.length)}><ChevronRight size={19} /></button>
        </div>
      </dialog>
    </div>
  );
}

/** A small seeded random, so the plaque's edge and flowers are the same piece every time it is drawn. */
function seeded(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The plaque, drawn to the card's real size: a rounded panel whose edge waves like poured resin, a row of pearls set
 * along that edge, and clusters of dried flowers, leaves, baby's breath and pearls in two opposite corners.
 */
function Plaque({ resin, layer, prefix, size, shape }: {
  resin: readonly [string, string, string];
  layer: "back" | "front";
  prefix: string;
  size: { w: number; h: number };
  shape: ReturnType<typeof drawPlaque>;
}) {
  // The flowers are glued on top of the plaque, over everything in it, with a little shadow beneath them.
  if (layer === "front") {
    return (
      <svg viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" className="plaque-flowers pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible" aria-hidden>
        {shape.flowers}
      </svg>
    );
  }
  return (
    <svg viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={`${prefix}-resin`} x1="0" y1="0" x2="0.35" y2="1">
          {/* the colour blends to the next resin (style, so CSS can transition it) */}
          <stop offset="0" className="resin-stop" style={{ stopColor: resin[0] }} />
          <stop offset="0.5" className="resin-stop" style={{ stopColor: resin[1] }} />
          <stop offset="1" className="resin-stop" style={{ stopColor: resin[2] }} />
        </linearGradient>
        <radialGradient id={`${prefix}-gloss`} cx="0.22" cy="0.12" r="0.75">
          <stop offset="0" stopColor="#fff" stopOpacity="0.3" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0.06" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${prefix}-pearl`} cx="0.35" cy="0.32" r="0.7">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor="#f4ece6" />
          <stop offset="1" stopColor="#c9b5ae" />
        </radialGradient>
        <radialGradient id={`${prefix}-glint`}>
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.35" stopColor="#fff6dc" stopOpacity="0.85" />
          <stop offset="1" stopColor="#ffe2a8" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${prefix}-plaque-clip`}><path d={shape.edge} /></clipPath>
        {/* marbling: slow white veils drawn through the resin as it was poured */}
        <filter id={`${prefix}-resin-veins`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.006 0.018" numOctaves="4" seed="7" />
          <feColorMatrix values="0 0 0 0 1  0 0 0 0 0.95  0 0 0 0 0.92  2.6 0 0 0 -1.25" />
        </filter>
        {/* the fine, uneven surface of cured resin */}
        <filter id={`${prefix}-resin-grain`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        {/* gold leaf: a metallic face that catches the light along one side */}
        <linearGradient id={`${prefix}-leaf`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff3c4" />
          <stop offset="0.35" stopColor="#e9c46a" />
          <stop offset="0.7" stopColor="#b8862f" />
          <stop offset="1" stopColor="#f6dc95" />
        </linearGradient>
        <filter id={`${prefix}-plaque-shadow`} x="-10%" y="-10%" width="120%" height="125%">
          <feDropShadow dx="0" dy="14" stdDeviation="16" floodColor="#12030a" floodOpacity="0.55" />
        </filter>
      </defs>
      {
        <>
          <path d={shape.edge} fill={`url(#${prefix}-resin)`} filter={`url(#${prefix}-plaque-shadow)`} />
          <g clipPath={`url(#${prefix}-plaque-clip)`}>
            <rect width={size.w} height={size.h} filter={`url(#${prefix}-resin-veins)`} opacity="0.28" style={{ mixBlendMode: "soft-light" }} />
            <rect width={size.w} height={size.h} filter={`url(#${prefix}-resin-grain)`} opacity="0.16" style={{ mixBlendMode: "overlay" }} />
            {shape.flakes.map((f, i) => (
              <polygon key={i} points={f.points} fill={`url(#${prefix}-leaf)`} opacity={f.o} />
            ))}
          </g>
          <path d={shape.edge} fill={`url(#${prefix}-gloss)`} />
          <path d={shape.edge} fill="none" stroke="#ffe9ef" strokeOpacity="0.35" strokeWidth="1.2" />
          {shape.pearls.map((p, i) => (
            <g key={i}>
              <circle cx={svgNumber(p.x + 0.5)} cy={svgNumber(p.y + 1)} r={svgNumber(p.r)} fill="#3c0a1c" fillOpacity="0.35" />
              <circle cx={svgNumber(p.x)} cy={svgNumber(p.y)} r={svgNumber(p.r)} fill={`url(#${prefix}-pearl)`} />
              {p.glint && <circle className="pearl-glint" cx={svgNumber(p.x)} cy={svgNumber(p.y)} r={svgNumber(p.r * 3.2)} fill={`url(#${prefix}-glint)`} style={p.glint} />}
            </g>
          ))}
        </>
      }
    </svg>
  );
}

// Server and browser math can differ in the final floating-point digits.
// Serialize SVG geometry at subpixel precision so hydration sees identical attributes.
function svgNumber(value: number) { return Number(value.toFixed(3)); }

function drawPlaque(w: number, h: number, prefix: string) {
  const rnd = seeded(20261217);
  const m = 12, r = 30;
  // walk around a rounded rectangle, noting each point and the way out from it
  const pts: { x: number; y: number; nx: number; ny: number }[] = [];
  const line = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 4));
    for (let i = 0; i < n; i++) pts.push({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n, nx, ny });
  };
  const arc = (cx: number, cy: number, a0: number) => {
    const n = Math.ceil((Math.PI / 2) * r / 4);
    for (let i = 0; i < n; i++) {
      const a = a0 + (Math.PI / 2) * (i / n);
      pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) });
    }
  };
  line(m + r, m, w - m - r, m, 0, -1); arc(w - m - r, m + r, -Math.PI / 2);
  line(w - m, m + r, w - m, h - m - r, 1, 0); arc(w - m - r, h - m - r, 0);
  line(w - m - r, h - m, m + r, h - m, 0, 1); arc(m + r, h - m - r, Math.PI / 2);
  line(m, h - m - r, m, m + r, -1, 0); arc(m + r, m + r, Math.PI);

  // the poured edge: waves whose lengths fit the perimeter exactly, so the outline closes without a seam
  const L = pts.length;
  const waves = [
    { k: Math.max(2, Math.round((L * 4) / 210)), a: 3.2, p: rnd() * 6.28 },
    { k: Math.max(3, Math.round((L * 4) / 95)), a: 3.4, p: rnd() * 6.28 },
    { k: Math.max(5, Math.round((L * 4) / 41)), a: 1.1, p: rnd() * 6.28 },
  ];
  const wavy = pts.map((q, i) => {
    const d = waves.reduce((s, v) => s + v.a * Math.sin((2 * Math.PI * v.k * i) / L + v.p), 0);
    return { x: q.x + q.nx * d, y: q.y + q.ny * d };
  });
  const edge = `M${wavy.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join("L")}Z`;

  // pearls, evenly spaced along the wavy edge
  // about one pearl in four catches the light now and then, each on its own random beat, like fairy lights
  const pearls: { x: number; y: number; r: number; glint?: { animationDuration: string; animationDelay: string } }[] = [];
  let carry = 0;
  for (let i = 0; i < wavy.length; i++) {
    const a = wavy[i]!, b = wavy[(i + 1) % wavy.length]!;
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    let t = carry;
    while (t < seg) {
      pearls.push({
        x: a.x + ((b.x - a.x) * t) / seg,
        y: a.y + ((b.y - a.y) * t) / seg,
        r: 3.1 + rnd() * 0.8,
        glint: rnd() < 0.26 ? { animationDuration: `${(2.2 + rnd() * 4.5).toFixed(2)}s`, animationDelay: `${(-rnd() * 6).toFixed(2)}s` } : undefined,
      });
      t += 9.4;
    }
    carry = t - seg;
  }

  // dried flowers in two opposite corners
  const PETALS = ["#7d1d3f", "#7d1d3f", "#a8507a", "#d98aa8", "#f2e4d4", "#5e1230"];
  const cluster = (cx: number, cy: number, dirX: number, dirY: number, key: string) => {
    const items: React.ReactNode[] = [];
    const at = () => {
      // spread mostly along the two edges that meet at this corner
      const along = rnd() < 0.5;
      // dense at the corner, thinning along the edges: further along the top and bottom, less down the sides,
      // so the flowers never cover the Live badge or the guest's selfie
      const d = 4 + rnd() ** 1.4 * (along ? 92 : 44);
      return along ? { x: cx - dirX * d, y: cy + (rnd() - 0.5) * 20 } : { x: cx + (rnd() - 0.5) * 20, y: cy - dirY * d };
    };
    for (let i = 0; i < 12; i++) {
      const p = at();
      items.push(<ellipse key={`${key}l${i}`} cx={svgNumber(p.x)} cy={svgNumber(p.y)} rx={svgNumber(8 + rnd() * 5)} ry={2.8} fill="#4a1026" fillOpacity="0.85" transform={`rotate(${(rnd() * 180).toFixed(0)} ${p.x.toFixed(1)} ${p.y.toFixed(1)})`} />);
    }
    for (let i = 0; i < 18; i++) {
      const p = at();
      const s = 6 + rnd() * 7;
      const colour = PETALS[Math.floor(rnd() * PETALS.length)]!;
      const turn = rnd() * 72;
      items.push(
        <g key={`${key}f${i}`} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${turn.toFixed(0)})`}>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx={svgNumber(s * 0.5)} cy={0} rx={svgNumber(s * 0.55)} ry={svgNumber(s * 0.34)} fill={colour} transform={`rotate(${a})`} />
          ))}
          <circle r={svgNumber(s * 0.2)} fill="#e8c27a" />
        </g>,
      );
    }
    for (let i = 0; i < 40; i++) {
      const p = at();
      items.push(<circle key={`${key}b${i}`} cx={svgNumber(p.x + (rnd() - 0.5) * 10)} cy={svgNumber(p.y + (rnd() - 0.5) * 10)} r={svgNumber(0.9 + rnd() * 1.1)} fill="#fbf1e6" fillOpacity="0.9" />);
    }
    for (let i = 0; i < 8; i++) {
      const p = at();
      items.push(<circle key={`${key}p${i}`} cx={svgNumber(p.x)} cy={svgNumber(p.y)} r={svgNumber(2.6 + rnd())} fill={`url(#${prefix}-pearl)`} />);
    }
    return items;
  };
  // gold leaf flakes, torn into small irregular pieces, drifting in a loose band from the top left to the bottom
  // right and gathering a little where the band meets the edge, as leaf does when it is laid into wet resin
  const flakes: { points: string; o: number }[] = [];
  for (let i = 0; i < 90; i++) {
    const t = rnd();
    const spread = (rnd() - 0.5) * (rnd() < 0.7 ? 0.22 : 0.6);
    const x = m + (w - 2 * m) * Math.min(1, Math.max(0, t + spread * 0.6));
    const y = m + (h - 2 * m) * Math.min(1, Math.max(0, t * 0.9 + spread));
    const size = rnd() < 0.8 ? 1.2 + rnd() * 2.4 : 3.5 + rnd() * 4.5;
    const sides = 3 + Math.floor(rnd() * 3);
    const turn = rnd() * Math.PI * 2;
    const pts = Array.from({ length: sides }, (_, k) => {
      const a = turn + (k / sides) * Math.PI * 2 + (rnd() - 0.5) * 0.9;
      const rr = size * (0.5 + rnd() * 0.7);
      return `${(x + Math.cos(a) * rr).toFixed(1)},${(y + Math.sin(a) * rr * (0.6 + rnd() * 0.5)).toFixed(1)}`;
    });
    flakes.push({ points: pts.join(" "), o: +(0.55 + rnd() * 0.45).toFixed(2) });
  }
  const flowers = [...cluster(w - m - 10, m + 10, 1, -1, "tr"), ...cluster(m + 10, h - m - 10, -1, 1, "bl")];
  return { edge, pearls, flowers, flakes };
}
