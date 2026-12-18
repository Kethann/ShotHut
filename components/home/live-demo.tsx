"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { newEvening, type DemoEvening } from "@/lib/home-demo";

/**
 * The hero's live gallery, telling how ShotHut works in one loop: photos arrive live, a guest uploads a selfie, the
 * gallery looks for them, finds their photos and sorts them to the top of their gallery. Every loop is a new
 * celebration: new names, occasion, city, times, photos, and a different guest found in a different number of
 * photos. It is presented as a resin invitation plaque: a wavy edge set with pearls, dried flowers in two corners,
 * names in gold script. It plays only while on screen; with reduced motion the steps change by fading.
 */
const STEPS = [2900, 2000, 1900, 2100, 3300]; // ms, before a little randomness

/** Resin colours the plaque is poured in (light, middle, deep); a new one after each run of the story. */
const RESINS = [
  ["#c8657e", "#9d3b59", "#6c203c"], // wine rose
  ["#4f9c82", "#2a6b56", "#123f33"], // emerald
  ["#5a74b8", "#334c8c", "#14214a"], // midnight blue
  ["#9a7bd0", "#6a4aa6", "#3a2462"], // lavender
  ["#4a9aa3", "#277079", "#0f3a42"], // teal
  ["#c47a5a", "#9a4a32", "#5a2414"], // terracotta
] as const;

export function LiveDemo({ first, left }: { first: DemoEvening; left?: ReactNode }) {
  const [evening, setEvening] = useState(first);
  const [resin, setResin] = useState(0);
  const [step, setStep] = useState(0);
  const [loop, setLoop] = useState(0);
  const [count, setCount] = useState(first.total);
  const [visible, setVisible] = useState(false);
  const [calm, setCalm] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const cells = useRef<(HTMLElement | null)[]>([]);
  const before = useRef<DOMRect[] | null>(null);
  const found = evening.photos.filter((p) => p.you).length;

  useEffect(() => setCalm(window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);

  // Play only while the card is on screen (on phones it sits below the fold: the story starts when it is seen).
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || leaving) return;
    const id = window.setTimeout(() => {
      if (step === 3) before.current = cells.current.map((c) => c?.getBoundingClientRect() ?? new DOMRect());
      if (step === STEPS.length - 1) setLeaving(true); // let this celebration fade before the next one comes in
      else setStep(step + 1);
    }, (STEPS[step] ?? 2000) * (0.9 + Math.random() * 0.25));
    return () => window.clearTimeout(id);
  }, [step, visible, leaving]);

  // The hand-over between celebrations: once the old photos and names have faded, the next ones arrive.
  useEffect(() => {
    if (!leaving) return;
    const id = window.setTimeout(() => {
      const next = newEvening();
      setResin((r) => (r + 1 + Math.floor(Math.random() * (RESINS.length - 1))) % RESINS.length); // never the same twice
      setEvening(next);
      setCount(next.total);
      setStep(0);
      setLoop((n) => n + 1);
      setLeaving(false);
    }, calm ? 500 : 900);
    return () => window.clearTimeout(id);
  }, [leaving, calm]);

  // The gallery's photo count ticks up as each new photo lands.
  useEffect(() => {
    if (!visible) return;
    const ids = evening.photos.map((p) => window.setTimeout(() => setCount((c) => c + 1 + Math.floor(Math.random() * 3)), 520 + p.arrive * 170));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [evening, visible]);

  // The sorting slide: each photo starts where it was and glides to its new place.
  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    if (!was || calm) return;
    cells.current.forEach((c, i) => {
      const from = was[i];
      if (!c || !from) return;
      const to = c.getBoundingClientRect();
      const dx = from.left - to.left, dy = from.top - to.top;
      if (Math.abs(dx) + Math.abs(dy) < 1) return;
      c.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: `translate(${dx * 0.5}px, ${dy * 0.5}px) scale(1.04)`, offset: 0.5 }, { transform: "none" }],
        { duration: 1100, easing: "cubic-bezier(0.45, 0, 0.2, 1)" },
      );
    });
  }, [step, calm]);

  const photos = evening.photos;
  const order = step === 4 ? [...photos.keys()].sort((a, b) => Number(photos[b]!.you) - Number(photos[a]!.you) || a - b) : [...photos.keys()];
  const caption = ["New photos arrive live", "A guest uploads a selfie", "Looking for them…", `${found} photos found`, "Sorted to the top of their gallery"][step];

  const yours = photos.filter((p) => p.you).slice(0, 3);

  return (
    <div className="hero-stage grid gap-10 lg:grid-cols-[minmax(0,1fr)_460px_minmax(0,1fr)] lg:gap-8">
      {/* left: what a studio gets, then the album card (passed in from the page, so it stays server-rendered) */}
      <div className="stage-in order-2 lg:order-1" style={{ ["--d" as string]: "420ms" }}>{left}</div>

      <div className="stage-in order-1 lg:order-2" style={{ ["--d" as string]: "160ms" }}>
    <div className="relative mx-auto w-full max-w-[460px]" aria-hidden>
      <div ref={card} className="demo plaque" data-step={step} data-leaving={leaving || undefined}>
        <Plaque resin={RESINS[resin]!} layer="back" />
        <div className="relative px-8 pb-7 pt-8">
          <div className="mb-4 min-w-0">
            <p key={`t${loop}`} className="plaque-names demo-caption truncate pr-12">{evening.title}</p>
            <div className="mt-0.5 flex items-center justify-between gap-3">
              <p key={`e${loop}`} className="demo-caption min-w-0 truncate font-display text-[15px] italic text-[#fbe9d8]">{evening.event}</p>
              <p className="flex shrink-0 flex-col items-end gap-1 text-[11px] text-[#fbe9d8]/85">
                <span className="live-badge"><span className="live-dot" />Live</span>
                <span className="tabular-nums">{count.toLocaleString("en-IN")} photos</span>
              </p>
            </div>
          </div>

          <div className="relative grid grid-cols-3 gap-2" key={loop}>
            <span className="sheet-scan" />
            {photos.map((p, i) => (
              <figure
                key={p.id}
                ref={(el) => { cells.current[i] = el; }}
                className="demo-frame"
                data-you={p.you || undefined}
                style={{ order: order.indexOf(i), ["--i" as string]: p.arrive }}
              >
                <div className="sheet-photo" style={{ background: p.paint }} />
                <figcaption className="mt-1 text-[10px] tabular-nums text-[#fbe9d8]/70">{p.t}</figcaption>
              </figure>
            ))}
          </div>

          <div className="plaque-panel mt-3.5 rounded-2xl px-3.5 py-3">
            <div className="flex gap-1 lg:hidden">
              {STEPS.map((_, i) => <span key={i} className="demo-seg" data-on={i <= step || undefined} />)}
            </div>
            <div className="mt-2.5 flex h-7 items-center gap-2.5 lg:mt-0">
              <span className="demo-selfie" style={{ background: evening.selfie }} data-on={step >= 1 || undefined} />
              <span key={step} className="demo-caption truncate text-[13px] font-medium" data-gold={step >= 3 || undefined}>{caption}</span>
            </div>
          </div>
        </div>
        <Plaque resin={RESINS[resin]!} layer="front" />
      </div>

      <div className="demo-toast absolute -bottom-6 -right-2 flex lg:hidden items-center gap-2.5 rounded-2xl bg-[#fff8ec] px-3.5 py-2.5 text-[#2a0a0c] shadow-[0_18px_40px_-12px_rgb(0_0_0/0.6)] sm:-right-6" data-on={step >= 3 || undefined}>
        <span className="grid h-8 w-8 place-items-center rounded-full text-xs font-bold text-white transition-colors duration-700" style={{ background: RESINS[resin]![1] }}>{found}</span>
        <span className="text-[13px] leading-tight">
          <b className="block font-semibold">Photos of you</b>
          found from one selfie
        </span>
      </div>
    </div>
      </div>

      {/* right: where the story is, then the photos it found, stacked like contact prints */}
      <div className="stage-in order-3 hidden flex-col items-start justify-between gap-8 lg:flex" style={{ ["--d" as string]: "560ms" }} aria-hidden>
        {/* The story's steps, engraved like the distance scale on a lens's focus ring: the ring turns to bring the
            step playing now to the gold index mark; the rest stay readable, dimmed, above and below it. */}
        <div className="focus-scale">
          <span className="focus-grip" />
          <span className="focus-index" />
          <ol className="focus-ring" style={{ ["--step" as string]: step }}>
            {STEP_NAMES.map((name, i) => (
              <li key={name} data-on={i === step || undefined}>
                <span className="focus-no">{i + 1}</span>
                <span className="focus-name">{name}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="found-stack flex flex-col items-start gap-2.5 self-end" key={`y${loop}`} data-leaving={leaving || undefined}>
          <p className="found-label" data-on={step >= 3 || undefined}>Found from one selfie</p>
          {yours.map((p, i) => (
            <div key={p.id} className="found-card" data-on={step >= 3 || undefined} style={{ ["--i" as string]: i }}>
              <span className="found-photo" style={{ background: p.paint }} />
              <span className="min-w-0 text-[12px] leading-tight">
                <b className="block font-semibold text-white/90">{p.t}</b>
                <span className="text-white/55">You, in this one</span>
              </span>
              <span className="found-go"><ArrowUpRight className="h-3.5 w-3.5" /></span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const STEP_NAMES = ["Photos arrive live", "A guest takes a selfie", "Looking for them", "Their photos found", "Sorted to the top"];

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
function Plaque({ resin, layer }: { resin: readonly [string, string, string]; layer: "back" | "front" }) {
  const box = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const el = box.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const r = e?.contentRect;
      if (r) setSize((s) => (s && Math.abs(s.w - r.width) < 1 && Math.abs(s.h - r.height) < 1 ? s : { w: r.width, h: r.height }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const shape = size ? drawPlaque(size.w, size.h) : null;
  // Until it is drawn (before the page's script runs), the card shows a plain resin panel from the CSS instead.
  useEffect(() => {
    if (layer === "back") box.current?.parentElement?.toggleAttribute("data-drawn", !!shape);
  }, [shape, layer]);
  // The flowers are glued on top of the plaque, over everything in it, with a little shadow beneath them.
  if (layer === "front") {
    return (
      <svg ref={box} className="plaque-flowers pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible" aria-hidden>
        {shape?.flowers}
      </svg>
    );
  }
  return (
    <svg ref={box} className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
      <defs>
        <linearGradient id="resin" x1="0" y1="0" x2="0.35" y2="1">
          {/* the colour blends to the next resin (style, so CSS can transition it) */}
          <stop offset="0" className="resin-stop" style={{ stopColor: resin[0] }} />
          <stop offset="0.5" className="resin-stop" style={{ stopColor: resin[1] }} />
          <stop offset="1" className="resin-stop" style={{ stopColor: resin[2] }} />
        </linearGradient>
        <radialGradient id="gloss" cx="0.22" cy="0.12" r="0.75">
          <stop offset="0" stopColor="#fff" stopOpacity="0.3" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0.06" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="pearl" cx="0.35" cy="0.32" r="0.7">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor="#f4ece6" />
          <stop offset="1" stopColor="#c9b5ae" />
        </radialGradient>
        <radialGradient id="glint">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.35" stopColor="#fff6dc" stopOpacity="0.85" />
          <stop offset="1" stopColor="#ffe2a8" stopOpacity="0" />
        </radialGradient>
        <clipPath id="plaque-clip">{shape && <path d={shape.edge} />}</clipPath>
        {/* marbling: slow white veils drawn through the resin as it was poured */}
        <filter id="resin-veins" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.006 0.018" numOctaves="4" seed="7" />
          <feColorMatrix values="0 0 0 0 1  0 0 0 0 0.95  0 0 0 0 0.92  2.6 0 0 0 -1.25" />
        </filter>
        {/* the fine, uneven surface of cured resin */}
        <filter id="resin-grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        {/* gold leaf: a metallic face that catches the light along one side */}
        <linearGradient id="leaf" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff3c4" />
          <stop offset="0.35" stopColor="#e9c46a" />
          <stop offset="0.7" stopColor="#b8862f" />
          <stop offset="1" stopColor="#f6dc95" />
        </linearGradient>
        <filter id="plaque-shadow" x="-10%" y="-10%" width="120%" height="125%">
          <feDropShadow dx="0" dy="14" stdDeviation="16" floodColor="#12030a" floodOpacity="0.55" />
        </filter>
      </defs>
      {shape && (
        <>
          <path d={shape.edge} fill="url(#resin)" filter="url(#plaque-shadow)" />
          <g clipPath="url(#plaque-clip)">
            <rect width={size!.w} height={size!.h} filter="url(#resin-veins)" opacity="0.28" style={{ mixBlendMode: "soft-light" }} />
            <rect width={size!.w} height={size!.h} filter="url(#resin-grain)" opacity="0.16" style={{ mixBlendMode: "overlay" }} />
            {shape.flakes.map((f, i) => (
              <polygon key={i} points={f.points} fill="url(#leaf)" opacity={f.o} />
            ))}
          </g>
          <path d={shape.edge} fill="url(#gloss)" />
          <path d={shape.edge} fill="none" stroke="#ffe9ef" strokeOpacity="0.35" strokeWidth="1.2" />
          {shape.pearls.map((p, i) => (
            <g key={i}>
              <circle cx={p.x + 0.5} cy={p.y + 1} r={p.r} fill="#3c0a1c" fillOpacity="0.35" />
              <circle cx={p.x} cy={p.y} r={p.r} fill="url(#pearl)" />
              {p.glint && <circle className="pearl-glint" cx={p.x} cy={p.y} r={p.r * 3.2} fill="url(#glint)" style={p.glint} />}
            </g>
          ))}
        </>
      )}
    </svg>
  );
}

function drawPlaque(w: number, h: number) {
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
      items.push(<ellipse key={`${key}l${i}`} cx={p.x} cy={p.y} rx={8 + rnd() * 5} ry={2.8} fill="#4a1026" fillOpacity="0.85" transform={`rotate(${(rnd() * 180).toFixed(0)} ${p.x.toFixed(1)} ${p.y.toFixed(1)})`} />);
    }
    for (let i = 0; i < 18; i++) {
      const p = at();
      const s = 6 + rnd() * 7;
      const colour = PETALS[Math.floor(rnd() * PETALS.length)]!;
      const turn = rnd() * 72;
      items.push(
        <g key={`${key}f${i}`} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${turn.toFixed(0)})`}>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx={s * 0.5} cy={0} rx={s * 0.55} ry={s * 0.34} fill={colour} transform={`rotate(${a})`} />
          ))}
          <circle r={s * 0.2} fill="#e8c27a" />
        </g>,
      );
    }
    for (let i = 0; i < 40; i++) {
      const p = at();
      items.push(<circle key={`${key}b${i}`} cx={p.x + (rnd() - 0.5) * 10} cy={p.y + (rnd() - 0.5) * 10} r={0.9 + rnd() * 1.1} fill="#fbf1e6" fillOpacity="0.9" />);
    }
    for (let i = 0; i < 8; i++) {
      const p = at();
      items.push(<circle key={`${key}p${i}`} cx={p.x} cy={p.y} r={2.6 + rnd()} fill="url(#pearl)" />);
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
