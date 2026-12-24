"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Check, ChevronLeft, ChevronRight, ExternalLink, Loader2, Minus, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { cleanupPhotos } from "@/app/studio/insights-actions";
import { Button } from "@/frontend/components/ui/button";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";
import type { InsightCategoryInfo, InsightPhoto } from "@/shared/insight-categories";
import { cn } from "@/shared/utils";

/** Thumbnail sizes for the review grid (px, min tile width). Remembered per browser. */
const SIZES = [96, 140, 200, 280];
const SIZE_KEY = "arl.insight.tile";

/** One AI-sort bucket: review the photos, open them large, and bulk-delete the clean-up ones. */
export function InsightSheet(props: {
  category: InsightCategoryInfo | null;
  eventId: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  if (!props.category) return null;
  return <InsightSheetContent key={`${props.category.id}:${props.eventId ?? "all"}`} {...props} />;
}

function InsightSheetContent({
  category,
  eventId,
  onClose,
  onChanged,
}: {
  category: InsightCategoryInfo | null;
  eventId: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [photos, setPhotos] = useState<InsightPhoto[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [viewer, setViewer] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [size, setSize] = useState(1);
  const [deleting, startDelete] = useTransition();
  const [more, setMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const moreRequest = useRef<AbortController | null>(null);
  const toast = useToast();

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIZE_KEY);
      const s = saved === null ? 1 : Number(saved);
      if (Number.isInteger(s) && s >= 0 && s < SIZES.length) setSize(s);
    } catch { /* storage can be disabled by the browser */ }
    return () => moreRequest.current?.abort();
  }, []);
  const resize = (d: number) =>
    setSize((s) => {
      const v = Math.min(SIZES.length - 1, Math.max(0, s + d));
      try { localStorage.setItem(SIZE_KEY, String(v)); } catch { /* keep this session's size */ }
      return v;
    });

  const url = useCallback(
    (offset: number) => `/api/studio/insights?c=${category?.id}&offset=${offset}${eventId ? `&event=${eventId}` : ""}`,
    [category?.id, eventId],
  );

  useEffect(() => {
    if (!category) return;
    let alive = true;
    const controller = new AbortController();
    moreRequest.current?.abort();
    setState("loading");
    setNext(null);
    setViewer(null);
    setPhotos([]);
    setSelected(new Set());
    setConfirm(false);
    fetch(url(0), { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const page = (await r.json()) as { photos: InsightPhoto[]; next: number | null };
        if (!alive) return;
        setPhotos(page.photos);
        setNext(page.next);
        setState("ready");
      })
      .catch(() => alive && setState("error"));
    return () => {
      alive = false;
      controller.abort();
    };
  }, [category, url, revision]);

  const loadMore = async () => {
    if (next === null || moreRequest.current || deleting) return;
    const controller = new AbortController();
    moreRequest.current = controller;
    setMore(true);
    try {
      const r = await fetch(url(next), { cache: "no-store", signal: controller.signal });
      if (!r.ok) throw new Error("Couldn't load more photos. Please try again.");
      if (!controller.signal.aborted) {
        const page = (await r.json()) as { photos: InsightPhoto[]; next: number | null };
        if (controller.signal.aborted) return;
        setPhotos((cur) => [...cur, ...page.photos.filter((p) => !cur.some((c) => c.id === p.id))]);
        setNext(page.next);
      }
    } catch {
      if (!controller.signal.aborted) toast("Couldn't load more photos. Please try again.", "error");
    } finally {
      if (moreRequest.current === controller) moreRequest.current = null;
      setMore(false);
    }
  };

  if (!category) return null;
  const selecting = category.cleanup;
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else if (n.size < 500) n.add(id);
      return n;
    });
  const allOn = photos.length > 0 && selected.size === Math.min(photos.length, 500);

  const remove = () =>
    startDelete(async () => {
      moreRequest.current?.abort();
      try {
        const picked = photos.filter((p) => selected.has(p.id)).map((p) => ({ id: p.id, event_id: p.event_id }));
        const r = await cleanupPhotos(picked);
        if (!r.ok) {
          setRevision((v) => v + 1); // a multi-event cleanup may have partially succeeded
          onChanged();
          return toast(r.error, "error");
        }
        toast(`Deleted ${r.data.deleted} photo${r.data.deleted === 1 ? "" : "s"} · storage reclaimed`);
        setPhotos((cur) => cur.filter((p) => !selected.has(p.id)));
        setSelected(new Set());
        setConfirm(false);
        setRevision((v) => v + 1); // offsets change after deletion; reload before paging again
        onChanged();
      } catch {
        toast("Couldn't delete these photos. Please try again.", "error");
      }
    });

  return (
    <Sheet open onClose={onClose} title={category.label} className="sm:max-w-5xl">
      <div className="-mt-2 mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-white/60">{category.hint}{category.id === "eyes_closed" ? ". Check before deleting: AI can miss or mistake a blink." : ""}</p>
        <div className="flex items-center gap-1 rounded-full bg-white/[0.06] p-1 ring-1 ring-inset ring-white/10" role="group" aria-label="Photo size">
          <button onClick={() => resize(-1)} disabled={size === 0} className="grid h-9 w-9 place-items-center rounded-full transition hover:bg-white/10 active:scale-90 disabled:opacity-35" aria-label="Smaller photos">
            <Minus className="h-4 w-4" />
          </button>
          <button onClick={() => resize(1)} disabled={size === SIZES.length - 1} className="grid h-9 w-9 place-items-center rounded-full transition hover:bg-white/10 active:scale-90 disabled:opacity-35" aria-label="Bigger photos">
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {selecting && photos.length ? (
        <div className="sticky top-0 z-10 -mx-1 mb-3 flex items-center gap-2 rounded-2xl bg-[var(--color-ink-900)]/95 p-1 backdrop-blur">
          <Button variant="glass" size="sm" disabled={deleting} onClick={() => setSelected(allOn ? new Set() : new Set(photos.slice(0, 500).map((p) => p.id)))}>
            {allOn ? "Clear" : `Select ${Math.min(photos.length, 500)}`}
          </Button>
          <span className="flex-1 text-sm text-white/55">{selected.size ? `${selected.size} picked` : "Tap photos to pick"}</span>
          {!confirm ? (
            <Button variant="danger" size="sm" disabled={!selected.size} onClick={() => setConfirm(true)}>
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          ) : (
            <>
              <Button variant="glass" size="sm" onClick={() => setConfirm(false)}>Cancel</Button>
              <Button variant="danger" size="sm" loading={deleting} onClick={remove}>Delete {selected.size} for good</Button>
            </>
          )}
        </div>
      ) : null}

      {state === "loading" ? (
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${SIZES[size]}px, 1fr))` }} aria-busy>
          {Array.from({ length: 12 }, (_, i) => <div key={i} className="aspect-square animate-pulse rounded-xl bg-white/[0.05]" />)}
        </div>
      ) : state === "error" ? (
        <div className="py-12 text-center text-sm text-white/55">
          <p>Couldn&apos;t load these photos.</p>
          <Button variant="glass" className="mt-3" onClick={() => setRevision((v) => v + 1)}>Try again</Button>
        </div>
      ) : !photos.length ? (
        <p className="py-12 text-center text-sm text-white/55">Nothing here right now.</p>
      ) : (
        <>
          <div className="grid gap-1.5 transition-all" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${SIZES[size]}px, calc((100% - 6px) / 2)), 1fr))` }}>
            {photos.map((p, i) => {
              const on = selected.has(p.id);
              return (
                <div key={p.id} className="group relative aspect-square overflow-hidden rounded-xl bg-white/5">
                  <button disabled={deleting} onClick={() => (selecting && selected.size ? toggle(p.id) : setViewer(i))} className="block h-full w-full" aria-label="Open photo">
                    <img src={p.thumb_url} alt="" loading="lazy" decoding="async" className={cn("h-full w-full object-cover transition duration-300", on ? "scale-90 rounded-lg" : "group-hover:scale-[1.03]")} />
                  </button>
                  {selecting ? (
                    <button
                      disabled={deleting || (!on && selected.size >= 500)}
                      onClick={() => toggle(p.id)}
                      aria-pressed={on}
                      aria-label={on ? "Unpick" : "Pick"}
                      className={cn("absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full border-2 transition active:scale-90", on ? "bg-brand-gradient text-on-brand border-transparent" : "border-white/90 bg-black/35")}
                    >
                      {on ? <Check className="h-4 w-4" strokeWidth={3} /> : null}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
          {next !== null ? (
            <Button variant="glass" className="mt-4 w-full" loading={more} disabled={deleting} onClick={() => void loadMore()}>Show more</Button>
          ) : null}
        </>
      )}

      {viewer !== null && photos[viewer] ? (
        // portal: the sheet's blur/transform would otherwise trap a fixed overlay inside the panel
        createPortal(<Viewer photos={photos} index={viewer} onIndex={setViewer} onClose={() => setViewer(null)} />, document.body)
      ) : null}
    </Sheet>
  );
}

function Viewer({ photos, index, onIndex, onClose }: { photos: InsightPhoto[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const p = photos[index]!;
  const [loaded, setLoaded] = useState(false);
  useEffect(() => setLoaded(false), [p.id]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight" && index < photos.length - 1) onIndex(index + 1);
      if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [index, photos.length, onIndex, onClose]);
  return (
    <div className="animate-fade fixed inset-0 z-[80] flex flex-col bg-black/95" role="dialog" aria-label="Photo">
      <div className="flex items-center justify-between gap-2 p-3 safe-top">
        <span className="text-sm tabular-nums text-white/60">{index + 1} / {photos.length}</span>
        <div className="flex gap-2">
          <Link href={`/studio/events/${p.event_id}`} className="inline-flex h-11 items-center gap-2 rounded-full bg-white/10 px-4 text-sm font-semibold hover:bg-white/15">
            <ExternalLink className="h-4 w-4" /> Open event
          </Link>
          <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full bg-white/10 hover:bg-white/15" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <img src={p.thumb_url} alt="" className="absolute inset-0 h-full w-full object-contain blur-[2px]" aria-hidden style={{ opacity: loaded ? 0 : 1 }} />
        <img key={p.id} src={p.full_res_url || p.thumb_url} alt="" onLoad={() => setLoaded(true)} className="absolute inset-0 h-full w-full object-contain transition-opacity duration-300" style={{ opacity: loaded ? 1 : 0 }} />
        {index > 0 ? (
          <button onClick={() => onIndex(index - 1)} className="absolute left-2 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-black/50 backdrop-blur hover:bg-black/70" aria-label="Previous">
            <ChevronLeft className="h-6 w-6" />
          </button>
        ) : null}
        {index < photos.length - 1 ? (
          <button onClick={() => onIndex(index + 1)} className="absolute right-2 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-black/50 backdrop-blur hover:bg-black/70" aria-label="Next">
            <ChevronRight className="h-6 w-6" />
          </button>
        ) : null}
      </div>
      <div className="safe-bottom" />
      {/* loader while the full-size file arrives */}
      {!loaded ? <Loader2 className="pointer-events-none fixed bottom-8 left-1/2 h-5 w-5 -translate-x-1/2 animate-spin text-white/60" /> : null}
    </div>
  );
}
