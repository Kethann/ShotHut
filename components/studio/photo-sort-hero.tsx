"use client";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { Loader2, Play, RefreshCw } from "lucide-react";
import { reanalysePhotos } from "@/app/studio/insights-actions";
import { useToast } from "@/components/ui/toast";
import {
  INSIGHT_CATEGORIES, primaryCategory, type InsightCategory, type InsightCategoryInfo, type InsightPhoto, type InsightSummary,
} from "@/lib/studio/insight-categories";
import { cn } from "@/lib/utils";
import { InsightSheet } from "./insight-sheet";

type Phase = "measure" | "enter" | "collage" | "scan" | "sort" | "settled";

/** Deterministic 0–1 noise per card, so the collage looks hand-scattered but never jumps between renders. */
const rnd = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

interface Box { x: number; y: number }

/**
 * Studio home hero (studio sign-in only; the public QR gallery never renders it).
 * New photos drop in as a scattered print collage, an AI scan passes over them and labels each one,
 * then every print flies into its bucket: Best shots, Group, Couple, Portraits, Décor, and the clean-up
 * buckets Closed eyes, Blurry, Duplicates, Too dark/bright. Tap any bucket to review it.
 */
export function PhotoSortHero({ initial }: { initial: InsightSummary }) {
  const [data, setData] = useState(initial);
  const [eventId, setEventId] = useState<string>("");
  const [open, setOpen] = useState<InsightCategoryInfo | null>(null);
  const [runKey, setRunKey] = useState(0);
  const toast = useToast();
  const [rechecking, startRecheck] = useTransition();

  const load = useCallback(async (ev: string) => {
    const r = await fetch(`/api/studio/insights${ev ? `?event=${ev}` : ""}`, { cache: "no-store" });
    if (r.ok) return (await r.json()) as InsightSummary;
    return null;
  }, []);

  // While photos are still being analysed, refresh the counts quietly (no re-animation).
  useEffect(() => {
    if (!data.pending) return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      const next = await load(eventId);
      if (next) setData((cur) => ({ ...next, recent: cur.recent.length ? cur.recent : next.recent }));
    }, 8000);
    return () => clearInterval(t);
  }, [data.pending, eventId, load]);

  const pickEvent = async (ev: string) => {
    setEventId(ev);
    const next = await load(ev);
    if (next) {
      setData(next);
      setRunKey((k) => k + 1);
    }
  };

  const moments = INSIGHT_CATEGORIES.filter((c) => !c.cleanup);
  const fixes = INSIGHT_CATEGORIES.filter((c) => c.cleanup);
  const issues = fixes.reduce((s, c) => s + data.counts[c.id], 0);

  return (
    <section aria-labelledby="ai-sort-title" className="relative mb-6 overflow-hidden rounded-[30px] border border-edge bg-[color-mix(in_srgb,var(--color-ink-900)_92%,transparent)] shadow-[0_30px_80px_-40px_rgb(0_0_0/0.8)]">

      <SortStage key={`${runKey}-${eventId}`} photos={data.recent} counts={data.counts} empty={!data.analysed && !data.pending}>
        {({ tileRef, landed }) => (
          <>
            <div data-sort-head className="relative z-30 flex flex-col gap-4 p-5 pb-0 md:p-7 md:pb-0">
              <div className="max-w-md">
                <h2 id="ai-sort-title" className="font-display text-[30px] leading-[1.04] md:text-[40px]">AI Sort</h2>
                <p className="mt-2 text-sm text-white/65">
                  {data.analysed
                    ? `${data.analysed.toLocaleString("en-IN")} photos checked. ${issues ? `${issues.toLocaleString("en-IN")} need a look.` : "Nothing needs fixing."}`
                    : data.pending
                      ? "Your photos are arriving. They sort themselves in a moment."
                      : "Photos from your live events land here and sort themselves: blinks, blur, duplicates, couples, groups."}
                </p>
                {data.pending ? (
                  <p className="mt-1.5 flex items-center gap-2 text-xs text-white/55">
                    <span className="animate-ai-pulse h-1.5 w-1.5 rounded-full bg-[var(--brand)]" /> Checking {data.pending.toLocaleString("en-IN")} new photo{data.pending === 1 ? "" : "s"}
                  </p>
                ) : null}
              </div>
              <div data-sort-controls className="flex flex-wrap items-center gap-2">
                {data.events.length > 1 ? (
                  <label className="relative">
                    <span className="sr-only">Event</span>
                    <select
                      value={eventId}
                      onChange={(e) => void pickEvent(e.target.value)}
                      className="h-11 max-w-[15rem] appearance-none truncate rounded-full bg-white/[0.08] pl-4 pr-9 text-sm font-semibold text-white ring-1 ring-inset ring-white/12 outline-none transition hover:bg-white/[0.12] focus-visible:ring-[var(--brand)]"
                    >
                      <option value="">All events</option>
                      {data.events.map((e) => (
                        <option key={e.id} value={e.id}>{e.title}</option>
                      ))}
                    </select>
                    <span aria-hidden className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-white/50">▾</span>
                  </label>
                ) : null}
                {data.recent.length ? (
                  <button onClick={() => setRunKey((k) => k + 1)} className="inline-flex h-11 items-center gap-2 rounded-full bg-white/[0.06] px-4 text-sm font-semibold text-white/80 ring-1 ring-inset ring-white/10 transition hover:bg-white/[0.1] active:scale-95">
                    <Play className="h-3.5 w-3.5" /> Replay
                  </button>
                ) : null}
                {data.outdated ? (
                  <button
                    disabled={rechecking}
                    onClick={() =>
                      startRecheck(async () => {
                        const r = await reanalysePhotos(eventId || null);
                        if (!r.ok) return toast(r.error, "error");
                        toast(`Re-checking ${r.data.queued} photos for closed eyes and lighting`);
                        setData((d) => ({ ...d, outdated: 0, pending: d.pending + r.data.queued }));
                      })
                    }
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-white/[0.06] px-4 text-sm font-semibold text-white/80 ring-1 ring-inset ring-white/10 transition hover:bg-white/[0.1] active:scale-95 disabled:opacity-50"
                  >
                    {rechecking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Deep-check {data.outdated.toLocaleString("en-IN")} older
                  </button>
                ) : null}
                {!data.analysed && !data.pending ? (
                  <Link href="/studio/events" className="text-on-brand inline-flex h-11 items-center rounded-full bg-[var(--brand)] px-5 text-sm font-semibold transition-colors hover:bg-[var(--brand-2)] active:scale-95">
                    Start a live event
                  </Link>
                ) : null}
              </div>
            </div>

            {/* the collage plays in this band */}
            <div aria-hidden className="h-48 md:h-28" />

            <div className="relative z-10 space-y-4 p-4 pt-2 md:p-7 md:pt-2">
              <TileGroup title="Moments" items={moments} data={data} tileRef={tileRef} landed={landed} onOpen={setOpen} />
              <TileGroup title="Needs a look" items={fixes} data={data} tileRef={tileRef} landed={landed} onOpen={setOpen} attention />
            </div>
          </>
        )}
      </SortStage>

      <InsightSheet category={open} eventId={eventId || null} onClose={() => setOpen(null)} onChanged={() => void pickEvent(eventId)} />
    </section>
  );
}

function TileGroup({
  title, items, data, tileRef, landed, onOpen, attention,
}: {
  title: string;
  items: InsightCategoryInfo[];
  data: InsightSummary;
  tileRef: (id: InsightCategory) => (el: HTMLElement | null) => void;
  landed: Partial<Record<InsightCategory, number>>;
  onOpen: (c: InsightCategoryInfo) => void;
  attention?: boolean;
}) {
  return (
    <div>
      <p className="mb-2 px-1 text-sm font-semibold text-white/70">{title}</p>
      <div className={cn("no-scrollbar -mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 md:mx-0 md:grid md:overflow-visible md:px-0", attention ? "md:grid-cols-4" : "md:grid-cols-5")}>
        {items.map((c, i) => (
          <Tile key={c.id} c={c} i={i} count={data.counts[c.id]} samples={data.samples[c.id]} bump={landed[c.id] ?? 0} attention={attention} ref={tileRef(c.id)} onOpen={() => onOpen(c)} />
        ))}
      </div>
    </div>
  );
}

function Tile({
  c, i, count, samples, bump, attention, ref, onOpen,
}: {
  c: InsightCategoryInfo;
  i: number;
  count: number;
  samples: string[];
  bump: number;
  attention?: boolean;
  ref: (el: HTMLElement | null) => void;
  onOpen: () => void;
}) {
  const shown = useCountUp(count, bump > 0);
  const hot = attention && count > 0;
  return (
    <button
      ref={ref}
      onClick={onOpen}
      style={{ "--i": i } as React.CSSProperties}
      className={cn(
        "animate-rise group relative flex min-h-[7.5rem] w-[9.5rem] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-[20px] p-3.5 text-left ring-1 ring-inset transition-[transform,background-color,box-shadow] duration-300 active:scale-[0.97] md:w-auto",
        hot
          ? "bg-[color-mix(in_oklab,var(--brand)_10%,var(--color-ink-800))] ring-[color-mix(in_oklab,var(--brand)_30%,transparent)] hover:bg-[color-mix(in_oklab,var(--brand)_16%,var(--color-ink-800))]"
          : "bg-white/[0.035] ring-edge hover:bg-white/[0.07]",
        bump > 0 && "ring-[color-mix(in_oklab,var(--gold)_45%,transparent)]",
      )}
    >
      {/* The category's own latest photos as small fanned prints (white border, like a lab print), so the tile
          shows what's inside instead of a stock icon. An empty category shows one blank print. */}
      <span aria-hidden className="relative block h-12 w-20">
        {(samples.length ? samples.slice(0, 3) : [null]).map((s, k) => (
          <span
            key={s ?? "blank"}
            className="absolute bottom-0 left-0 block h-11 w-9 rounded-[3px] bg-[var(--color-white)] p-[3px] pb-[7px] shadow-[0_4px_10px_-4px_rgb(0_0_0/0.7)] transition-transform duration-200 group-hover:-translate-y-0.5"
            style={{ left: k * 15, transform: `rotate(${(k - 1) * 6}deg)`, zIndex: 3 - k, opacity: s ? 1 : 0.14 }}
          >
            {s ? <img src={s} alt="" loading="lazy" decoding="async" className="h-full w-full rounded-[1px] object-cover" /> : null}
          </span>
        ))}
      </span>
      <div className="mt-3">
        <p className={cn("text-[26px] font-semibold leading-none tracking-tight tabular-nums", hot ? "text-white" : "text-[var(--gold)]", bump > 0 && "animate-pop")} key={bump}>
          {shown.toLocaleString("en-IN")}
        </p>
        <p className="mt-1 truncate text-[13px] font-semibold text-white/85">{c.label}</p>
      </div>
    </button>
  );
}

/** Counts up to `to` once `go` turns true (or immediately when motion is reduced). */
function useCountUp(to: number, go: boolean) {
  const [v, setV] = useState(to);
  const started = useRef(false);
  useEffect(() => {
    if (!go || started.current) {
      if (!go && !started.current) setV(to);
      else if (started.current) setV(to);
      return;
    }
    started.current = true;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || to < 2) return setV(to);
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 900);
      setV(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    setV(0);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, go]);
  return v;
}

const LABEL: Record<InsightCategory, string> = Object.fromEntries(INSIGHT_CATEGORIES.map((c) => [c.id, c.label])) as Record<InsightCategory, string>;

/**
 * Runs the collage → scan → sort sequence over the whole hero. Cards are absolutely positioned in px
 * (measured), and only transform/opacity animate, so it stays smooth on phones.
 */
function SortStage({
  photos,
  counts,
  empty,
  children,
}: {
  photos: InsightPhoto[];
  counts: Record<InsightCategory, number>;
  empty: boolean;
  children: (api: { tileRef: (id: InsightCategory) => (el: HTMLElement | null) => void; landed: Partial<Record<InsightCategory, number>> }) => React.ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const tiles = useRef(new Map<InsightCategory, HTMLElement>());
  // head: bottom of the title + buttons block; ctrlRight: right edge of the widest button row (both relative to the stage).
  const [size, setSize] = useState<{ w: number; h: number; wide: boolean; head: number; ctrlRight: number; tilesTop: number } | null>(null);
  const [targets, setTargets] = useState<Partial<Record<InsightCategory, Box>>>({});
  const [phase, setPhase] = useState<Phase>("measure");
  const [landed, setLanded] = useState<Partial<Record<InsightCategory, number>>>({});
  void counts;

  const tileRef = useCallback(
    (id: InsightCategory) => (el: HTMLElement | null) => {
      if (el) tiles.current.set(id, el);
      else tiles.current.delete(id);
    },
    [],
  );

  const measure = useCallback(() => {
    const r = root.current?.getBoundingClientRect();
    if (!r) return;
    const t: Partial<Record<InsightCategory, Box>> = {};
    let tilesTop = Infinity;
    for (const [id, el] of tiles.current) {
      const b = el.getBoundingClientRect();
      tilesTop = Math.min(tilesTop, b.top - r.top);
      t[id] = { x: b.left - r.left + b.width / 2, y: b.top - r.top + b.height / 2 };
    }
    setTargets(t);
    const head = root.current?.querySelector<HTMLElement>("[data-sort-head]")?.getBoundingClientRect();
    let ctrlRight = 0;
    for (const c of root.current?.querySelectorAll<HTMLElement>("[data-sort-head] > *") ?? []) {
      for (const k of c.children) ctrlRight = Math.max(ctrlRight, k.getBoundingClientRect().right - r.left);
    }
    setSize({ w: r.width, h: r.height, wide: r.width >= 720, head: head ? head.bottom - r.top : 150, ctrlRight, tilesTop });
  }, []);

  useLayoutEffect(() => {
    measure();
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const cards = useMemo(() => {
    if (!size) return [];
    const max = size.wide ? 18 : 10;
    const list: (InsightPhoto | null)[] = photos.length ? photos.slice(0, max) : empty ? Array.from({ length: size.wide ? 9 : 6 }, () => null) : [];
    const cw = size.wide ? Math.min(132, Math.max(96, size.w * 0.1)) : Math.min(92, Math.max(70, size.w * 0.2));
    const ch = cw * 1.22;
    // Collage band: right of the title and buttons on wide screens, the gap under them on phones.
    // Measured from the real layout, so prints never cover a button at any width or text size.
    const area = size.wide
      ? { x0: Math.max(size.w * 0.44, size.ctrlRight + cw * 0.62), x1: size.w - cw * 0.55, y0: ch * 0.55 + 8, y1: Math.min(size.h * 0.42, 300) }
      : { x0: cw * 0.5 + 6, x1: size.w - cw * 0.5 - 6, y0: size.head + ch * 0.5 + 22, y1: size.head + Math.max(ch * 0.5 + 22, 176 - ch * 0.5) }; // + room for the prints' tilt
    if (area.x1 < area.x0) area.x0 = area.x1;
    // The settled collage ends above the category tiles (the "Moments" label sits ~28px over the first row).
    if (Number.isFinite(size.tilesTop)) area.y1 = Math.min(area.y1, size.tilesTop - 34 - ch * 0.5);
    if (area.y1 < area.y0) area.y1 = area.y0;
    const cols = size.wide ? 6 : 5;
    const rows = Math.max(1, Math.ceil(list.length / cols));
    return list.map((p, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = area.x0 + ((col + 0.5) / cols) * (area.x1 - area.x0) + (rnd(i, 1) - 0.5) * cw * 0.45;
      const cy = area.y0 + (rows === 1 ? 0.5 : row / (rows - 1)) * (area.y1 - area.y0) + (rnd(i, 2) - 0.5) * ch * 0.25;
      return {
        key: p?.id ?? `ph-${i}`,
        p,
        cat: p ? primaryCategory(p) : null,
        w: cw,
        h: ch,
        x: cx,
        y: cy,
        rot: (rnd(i, 3) - 0.5) * 22,
        fromX: cx + (rnd(i, 4) - 0.5) * size.w * 0.5,
        fromY: -ch * 1.6 - rnd(i, 5) * 120,
        fromRot: (rnd(i, 6) - 0.5) * 70,
        z: Math.round(rnd(i, 7) * 10),
      };
    });
  }, [size, photos, empty]);

  // Sequence. Reduced motion: straight to the settled collage.
  useEffect(() => {
    if (!size || phase !== "measure") return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !cards.length) {
      setPhase("settled");
      return;
    }
    const n = cards.length;
    const sortable = cards.some((c) => c.cat);
    const timers: number[] = [];
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    setPhase("enter");
    at(60, () => setPhase("collage"));
    const collageDone = 60 + 900 + n * 55;
    if (!sortable) {
      at(collageDone + 400, () => setPhase("settled"));
    } else {
      at(collageDone, () => setPhase("scan"));
      at(collageDone + 1500, () => setPhase("sort"));
      // tiles light up as their prints arrive
      cards.forEach((c, i) => {
        if (!c.cat) return;
        at(collageDone + 1500 + i * 70 + 620, () => setLanded((l) => ({ ...l, [c.cat!]: (l[c.cat!] ?? 0) + 1 })));
      });
      at(collageDone + 1500 + n * 70 + 900, () => setPhase("settled"));
    }
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size !== null, cards.length]);

  return (
    <div ref={root} className="relative">
      {children({ tileRef, landed })}

      {/* print layer */}
      <div aria-hidden className={cn("pointer-events-none absolute inset-0 overflow-hidden", phase === "settled" ? "z-0" : "z-20")}>
        {/* AI scan beam */}
        {phase === "scan" && size ? (
          <div className="absolute inset-y-0 left-0 w-full overflow-hidden">
            <div
              className="absolute inset-y-0 w-40 bg-[linear-gradient(90deg,transparent,color-mix(in_oklab,var(--gold)_22%,transparent),color-mix(in_oklab,var(--brand)_35%,transparent),transparent)] blur-md"
              style={{ animation: "sweep 1.3s cubic-bezier(0.45,0,0.2,1) both", left: size.wide ? "40%" : "0%" }}
            />
          </div>
        ) : null}
        {cards.map((c, i) => {
          const t = c.cat ? targets[c.cat] : undefined;
          let x = c.x, y = c.y, rot = c.rot, scale = 1, opacity = 1;
          let transition = `transform 900ms var(--ease-spring) ${i * 55}ms, opacity 500ms ease ${i * 55}ms`;
          if (phase === "measure" || phase === "enter") {
            x = c.fromX; y = c.fromY; rot = c.fromRot; scale = 1.1; opacity = 0;
          } else if (phase === "sort" && t) {
            x = t.x; y = t.y; rot = 0; scale = 0.22; opacity = 0;
            transition = `transform 700ms cubic-bezier(0.6,0,0.25,1) ${i * 70}ms, opacity 260ms ease ${i * 70 + 460}ms`;
          } else if (phase === "settled") {
            opacity = empty ? 0.5 : 0.16;
            transition = "opacity 900ms ease";
          }
          const labelOn = phase === "scan" && c.cat;
          const labelDelay = size ? Math.max(0, ((c.x - (size.wide ? size.w * 0.4 : 0)) / size.w) * 1100) : 0;
          const issue = c.cat && INSIGHT_CATEGORIES.find((k) => k.id === c.cat)?.cleanup;
          return (
            <div
              key={c.key}
              className="absolute left-0 top-0 rounded-[6px] bg-[#f7f3ec] p-[5px] pb-[18px] shadow-[0_14px_30px_-10px_rgb(0_0_0/0.7)] will-change-transform"
              style={{
                width: c.w,
                height: c.h,
                zIndex: c.z,
                transform: `translate3d(${x - c.w / 2}px, ${y - c.h / 2}px, 0) rotate(${rot}deg) scale(${scale})`,
                opacity,
                transition,
              }}
            >
              {c.p ? (
                <img src={c.p.thumb_url} alt="" decoding="async" className="h-full w-full rounded-[3px] object-cover" />
              ) : (
                <div className="h-full w-full rounded-[3px] bg-[linear-gradient(150deg,color-mix(in_oklab,var(--brand)_55%,#000),color-mix(in_oklab,var(--gold)_45%,#000))]" />
              )}
              {c.cat ? (
                <span
                  className={cn(
                    "absolute inset-x-1 bottom-[3px] truncate rounded-full px-1.5 text-center text-[9px] font-bold leading-[13px] transition-[opacity,transform] duration-300",
                    issue ? "bg-[var(--brand)] text-white" : "bg-ink-950 text-[var(--gold)]",
                    labelOn ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0",
                  )}
                  style={{ transitionDelay: labelOn ? `${labelDelay}ms` : "0ms" }}
                >
                  {LABEL[c.cat]}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
