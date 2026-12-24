"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Layers, Loader2, Pencil } from "lucide-react";
import type { ViewerPhoto } from "@/frontend/components/gallery/lightbox";
import type { TimelinePhoto } from "@/backend/events/people";
import { groupChapters } from "@/shared/timeline";
import { cn } from "@/shared/utils";

interface Page {
  photos: TimelinePhoto[];
  next: string | null;
  chapters?: { starts_at: string; title: string }[];
}

/**
 * Oldest-first capture timeline with day + auto-chapter headers (45-minute gaps),
 * burst stacks and a right-edge scrubber. Used by the guest gallery and the studio console.
 */
export function SmartGrid({
  eventId,
  view,
  people,
  selecting,
  selected,
  onToggle,
  onOpen,
  onRenameChapter,
  reloadKey = 0,
  empty,
}: {
  eventId: string;
  view: "all" | "highlights";
  people: string[];
  selecting: boolean;
  selected: string[];
  onToggle: (id: string) => void;
  onOpen: (list: ViewerPhoto[], index: number) => void;
  onRenameChapter?: (startsAt: string, title: string) => Promise<boolean>;
  reloadKey?: number;
  empty: React.ReactNode;
}) {
  const [photos, setPhotos] = useState<TimelinePhoto[]>([]);
  const [titles, setTitles] = useState<{ starts_at: string; title: string }[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const peopleKey = people.join(",");
  const base = `/api/events/${eventId}/timeline?view=${view}${peopleKey ? `&people=${peopleKey}` : ""}`;

  useEffect(() => {
    let alive = true;
    setState("loading");
    setPhotos([]);
    setNext(null);
    fetch(base)
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const page = (await r.json()) as Page;
        if (!alive) return;
        setPhotos(page.photos);
        setNext(page.next);
        setTitles(page.chapters ?? []);
        setState("ready");
      })
      .catch(() => alive && setState("error"));
    return () => {
      alive = false;
    };
  }, [base, reloadKey]);

  const loadMore = useCallback(async () => {
    if (!next || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = await fetch(`${base}&cursor=${encodeURIComponent(next)}`);
      if (r.ok) {
        const page = (await r.json()) as Page;
        setPhotos((cur) => {
          const seen = new Set(cur.map((p) => p.id));
          return [...cur, ...page.photos.filter((p) => !seen.has(p.id))];
        });
        setNext(page.next);
      }
    } finally {
      setLoadingMore(false);
    }
  }, [base, next, loadingMore]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !next) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && void loadMore(), { rootMargin: "1200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore, next]);

  const chapters = useMemo(() => groupChapters(photos, titles), [photos, titles]);
  const indexOf = useMemo(() => new Map(photos.map((p, i) => [p.id, i])), [photos]);
  const sectionRefs = useRef<(HTMLElement | null)[]>([]);

  if (state === "loading")
    return (
      <div className="photo-grid" aria-busy>
        {Array.from({ length: 15 }, (_, i) => (
          <div key={i} className="aspect-square animate-pulse rounded-md bg-white/[0.05] sm:rounded-xl" />
        ))}
      </div>
    );
  if (state === "error") return <p className="py-16 text-center text-sm text-white/55">Couldn&apos;t load photos. Pull to refresh.</p>;
  if (!photos.length) return <>{empty}</>;

  let dayShown = "";
  return (
    <div className="relative">
      {chapters.map((c, ci) => {
        const newDay = c.day !== dayShown;
        dayShown = c.day;
        return (
          <section key={c.startsAt} ref={(el) => void (sectionRefs.current[ci] = el)} className="scroll-mt-28 pb-5" data-label={`${c.day} · ${c.title}`}>
            {newDay ? <p className="px-2.5 pb-1 pt-3 text-xs font-semibold text-white/40 sm:px-0">{c.day}</p> : null}
            <div className="flex items-end gap-2 px-2.5 pb-2.5 sm:px-0">
              {editing === c.startsAt && onRenameChapter ? (
                <ChapterEditor
                  initial={c.custom ? c.title : ""}
                  placeholder={c.title}
                  onDone={async (v) => {
                    if (v !== null && (await onRenameChapter(c.startsAt, v))) {
                      setTitles((t) => [...t.filter((x) => Date.parse(x.starts_at) !== Date.parse(c.startsAt)), ...(v ? [{ starts_at: c.startsAt, title: v }] : [])]);
                    }
                    setEditing(null);
                  }}
                />
              ) : (
                <h3 className="min-w-0 truncate text-xl font-bold tracking-tight">{c.title}</h3>
              )}
              <span className="shrink-0 pb-0.5 text-xs tabular-nums text-white/45">
                {c.timeRange} · {c.photos.length}
              </span>
              {onRenameChapter && editing !== c.startsAt ? (
                <button onClick={() => setEditing(c.startsAt)} className="hit relative ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/50 transition active:scale-90 hover:bg-white/10 hover:text-white" aria-label={`Rename ${c.title}`}>
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            <div className="photo-grid">
              {c.photos.map((p) => {
                const on = selecting && selected.includes(p.id);
                return (
                  <button
                    key={p.id}
                    onClick={() => (selecting ? onToggle(p.id) : onOpen(photos, indexOf.get(p.id) ?? 0))}
                    aria-pressed={selecting ? on : undefined}
                    className={cn("relative aspect-square overflow-hidden rounded-md bg-white/5 sm:rounded-xl", on && "ring-2 ring-[var(--brand)]")}
                  >
                    <img src={p.thumb_url} alt="" loading="lazy" decoding="async" className={cn("h-full w-full object-cover transition duration-300", on ? "scale-90 rounded-lg" : "hover:scale-[1.03]")} />
                    {p.burst_count > 1 ? (
                      <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur">
                        <Layers className="h-3 w-3" /> {p.burst_count}
                      </span>
                    ) : null}
                    {selecting ? (
                      <span className={cn("absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full border-2", on ? "bg-brand-gradient text-on-brand border-transparent" : "border-white/90 bg-black/30")}>
                        {on ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
      <div ref={sentinel} className="flex h-16 items-center justify-center">
        {loadingMore ? <Loader2 className="h-5 w-5 animate-spin text-white/50" /> : null}
      </div>
      {chapters.length >= 3 ? <Scrubber labels={chapters.map((c) => ({ day: c.day, title: c.title }))} sections={sectionRefs} /> : null}
    </div>
  );
}

function ChapterEditor({ initial, placeholder, onDone }: { initial: string; placeholder: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(initial);
  return (
    <form
      className="min-w-0 flex-1"
      onSubmit={(e) => {
        e.preventDefault();
        onDone(v.trim());
      }}
    >
      <input
        autoFocus
        value={v}
        maxLength={80}
        placeholder={placeholder}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => onDone(v.trim() === initial ? null : v.trim())}
        onKeyDown={(e) => e.key === "Escape" && onDone(null)}
        className="w-full rounded-xl bg-white/10 px-3 py-1.5 text-lg font-bold outline-none ring-1 ring-white/20 focus:ring-[var(--brand)]"
        aria-label="Chapter name"
      />
    </form>
  );
}

/** Drag along the right edge to jump between days and chapters (like Photos' scrubber). */
function Scrubber({ labels, sections }: { labels: { day: string; title: string }[]; sections: React.RefObject<(HTMLElement | null)[]> }) {
  const [active, setActive] = useState<number | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  const jump = (clientY: number) => {
    const r = rail.current?.getBoundingClientRect();
    if (!r) return;
    const i = Math.min(labels.length - 1, Math.max(0, Math.floor(((clientY - r.top) / r.height) * labels.length)));
    setActive(i);
    sections.current?.[i]?.scrollIntoView({ block: "start" });
  };
  return (
    <div
      ref={rail}
      className="fixed bottom-24 right-1 top-28 z-30 flex w-7 touch-none select-none flex-col items-center justify-between py-2 sm:right-3"
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        jump(e.clientY);
      }}
      onPointerMove={(e) => active !== null && jump(e.clientY)}
      onPointerUp={() => setActive(null)}
      onPointerCancel={() => setActive(null)}
      aria-label="Timeline scrubber"
      role="slider"
      aria-valuemin={0}
      aria-valuemax={labels.length - 1}
      aria-valuenow={active ?? 0}
    >
      {labels.map((l, i) => (
        <span key={i} className={cn("h-1 rounded-full transition-all", active === i ? "w-4 bg-white" : "w-1.5 bg-white/30")} />
      ))}
      {active !== null && labels[active] ? (
        <span
          className="glass-strong pointer-events-none absolute right-9 whitespace-nowrap rounded-2xl px-3 py-1.5 text-xs font-semibold shadow-xl"
          style={{ top: `${((active + 0.5) / labels.length) * 100}%`, transform: "translateY(-50%)" }}
        >
          {labels[active].day} · {labels[active].title}
        </span>
      ) : null}
    </div>
  );
}
