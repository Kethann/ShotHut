"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Layers, Loader2, MessageCircle, QrCode, X } from "lucide-react";
import { qrPng } from "@/frontend/browser/qr";
import { lockScroll } from "@/frontend/browser/scroll-lock";
import type { PublicPhoto } from "@/shared/types";
import { cn } from "@/shared/utils";

/** When a photo was taken, as the time of day ("8:42 pm"); nothing if the date is missing or unreadable. */
function clockOf(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** A photo the viewer can show; timeline photos also carry their burst stack. */
export type ViewerPhoto = PublicPhoto & { burst_group_id?: string | null; burst_count?: number };

export function Lightbox({
  photos,
  index,
  onIndex,
  onClose,
  eventId,
  allowDownload,
  shareText,
  photoUrl,
  allowShare = true,
}: {
  photos: ViewerPhoto[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  eventId: string;
  allowDownload: boolean;
  shareText: string;
  allowShare?: boolean;
  photoUrl: (id: string) => string;
}) {
  const base = photos[index]!;
  const [frames, setFrames] = useState<ViewerPhoto[] | null>(null);
  const [frameId, setFrameId] = useState<string | null>(null);
  const [loadingFrames, setLoadingFrames] = useState(false);
  const p = (frameId && frames?.find((f) => f.id === frameId)) || base;
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<{ s: number; x: number; y: number }>({ s: 1, x: 0, y: 0 });
  const lastTap = useRef(0);
  const [touching, setTouching] = useState(false);
  const burstCount = base.burst_count ?? 1;
  useEffect(() => {
    setFrames(null);
    setFrameId(null);
    setZoom({ s: 1, x: 0, y: 0 });
  }, [base.id]);
  async function openBurst() {
    if (!base.burst_group_id) return;
    if (frames) return setFrames(null);
    setLoadingFrames(true);
    try {
      const res = await fetch(`/api/events/${eventId}/bursts/${base.burst_group_id}`);
      if (res.ok) setFrames(((await res.json()) as { frames: ViewerPhoto[] }).frames);
    } finally {
      setLoadingFrames(false);
    }
  }
  const [showQr, setShowQr] = useState(false);
  const [qrImg, setQrImg] = useState<string | null>(null);
  const link = photoUrl(p.id);
  useEffect(() => {
    setQrImg(null);
    if (showQr) void qrPng(link, 640).then(setQrImg);
  }, [showQr, link]);
  const start = useRef<{ x: number; y: number; t: number; zx: number; zy: number; id: number } | null>(null);
  const prev = index > 0 ? index - 1 : null;
  const nxt = index < photos.length - 1 ? index + 1 : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && prev !== null) onIndex(prev);
      if (e.key === "ArrowRight" && nxt !== null) onIndex(nxt);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, onIndex, prev, nxt]);
  useEffect(() => lockScroll(), []);

  // Preload neighbours so swiping feels instant.
  useEffect(() => {
    for (const i of [prev, nxt]) if (i !== null && photos[i]) new Image().src = photos[i]!.thumb_url;
  }, [prev, nxt, photos]);

  // Gestures: swipe left/right = next/previous, swipe down = close, double-tap = zoom (drag pans while zoomed).
  const onPointerDown = (e: React.PointerEvent) => {
    if (start.current) return; // ignore a second finger
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY, t: Date.now(), zx: zoom.x, zy: zoom.y, id: e.pointerId };
    setTouching(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    if (zoom.s > 1) return setZoom((z) => ({ ...z, x: s.zx + mx, y: s.zy + my }));
    if (Math.abs(mx) > Math.abs(my)) setDrag({ x: mx, y: 0 });
    else setDrag({ x: 0, y: Math.max(0, my) });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    start.current = null;
    setTouching(false);
    setDrag({ x: 0, y: 0 });
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    const dt = Date.now() - s.t;
    const tap = Math.abs(mx) < 8 && Math.abs(my) < 8 && dt < 250;
    if (tap) {
      if (Date.now() - lastTap.current < 300) {
        lastTap.current = 0;
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const cx = e.clientX - r.left - r.width / 2;
        const cy = e.clientY - r.top - r.height / 2;
        setZoom((z) => (z.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: -cx * 1.5, y: -cy * 1.5 }));
      } else lastTap.current = Date.now();
      return;
    }
    if (zoom.s > 1) return;
    const fast = dt < 300;
    if (my > 110 && my > Math.abs(mx)) return onClose();
    if ((mx < -60 || (fast && mx < -25)) && nxt !== null) onIndex(nxt);
    else if ((mx > 60 || (fast && mx > 25)) && prev !== null) onIndex(prev);
  };

  const wa = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${link}`)}`;

  return (
    <div className="animate-fade fixed inset-0 z-[90] flex flex-col bg-black" role="dialog" aria-modal="true" aria-label="Photo viewer">
      <div className="flex items-center justify-between px-3 pb-2 safe-top">
        <span className="flex items-center gap-2 px-2 text-sm font-semibold text-white/70 tabular-nums">
          {index + 1} / {photos.length}
          {burstCount > 1 ? (
            <button
              onClick={() => void openBurst()}
              className={cn("flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition active:scale-95", frames ? "bg-white text-ink-950" : "bg-white/12 text-white")}
              aria-expanded={!!frames}
            >
              {loadingFrames ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5" />} Burst · {burstCount}
            </button>
          ) : null}
        </span>
        <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full bg-white/10 transition active:scale-90" aria-label="Close">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div
        className={cn("relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden", zoom.s > 1 ? "cursor-grab" : "cursor-zoom-in")}
        style={drag.y ? { backgroundColor: `rgb(0 0 0 / ${Math.max(0.3, 1 - drag.y / 500)})` } : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          start.current = null;
          setTouching(false);
          setDrag({ x: 0, y: 0 });
        }}
      >
        <img
          key={p.id}
          src={p.thumb_url}
          alt=""
          draggable={false}
          className="max-h-full max-w-full object-contain"
          style={{
            transform: zoom.s > 1 ? `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})` : `translate(${drag.x}px, ${drag.y}px) scale(${1 - drag.y / 2000})`,
            transition: touching ? "none" : "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)",
          }}
        />
        {showQr ? (
          <div className="absolute inset-0 grid place-items-center bg-black/55 p-6 backdrop-blur-sm" onPointerDown={(e) => e.stopPropagation()} onClick={() => setShowQr(false)}>
            <div className="animate-pop w-64 rounded-3xl bg-white p-4 text-center text-ink-950" onClick={(e) => e.stopPropagation()}>
              {qrImg ? <img src={qrImg} alt="QR code for this photo" className="w-full" /> : <div className="aspect-square animate-pulse rounded-2xl bg-black/10" />}
              <p className="mt-2 text-sm font-bold">Scan to download this photo</p>
              <p className="text-xs text-black/55">Point another phone&apos;s camera here</p>
            </div>
          </div>
        ) : null}
        {prev !== null ? (
          <button onClick={() => onIndex(prev)} className="absolute left-3 top-1/2 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/10 hover:bg-white/20 md:grid" aria-label="Previous photo">
            <ChevronLeft className="h-6 w-6" />
          </button>
        ) : null}
        {nxt !== null ? (
          <button onClick={() => onIndex(nxt)} className="absolute right-3 top-1/2 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/10 hover:bg-white/20 md:grid" aria-label="Next photo">
            <ChevronRight className="h-6 w-6" />
          </button>
        ) : null}
      </div>

      {frames ? (
        <div className="flex gap-1.5 overflow-x-auto px-3 pb-1 pt-2 [scrollbar-width:none]" role="listbox" aria-label="Burst frames">
          {frames.map((f) => {
            const on = (frameId ?? base.id) === f.id;
            return (
              <button
                key={f.id}
                role="option"
                aria-selected={on}
                onClick={() => setFrameId(f.id === base.id ? null : f.id)}
                className={cn("h-16 w-12 shrink-0 overflow-hidden rounded-lg transition", on ? "ring-2 ring-white" : "opacity-60 hover:opacity-100")}
              >
                <img src={f.thumb_url} alt="" className="h-full w-full object-cover" loading="lazy" />
              </button>
            );
          })}
        </div>
      ) : photos.length > 1 ? (
        // The film strip: the photo on screen opens into a card with its place and time; its neighbours wait either
        // side as small prints, so the next photo is always in sight and one tap away.
        <div className="flex items-center justify-center gap-2 px-3 pt-2" aria-label="Nearby photos">
          {[-3, -2, -1, 0, 1, 2, 3].map((d) => {
            const i = index + d;
            const ph = photos[i];
            if (!ph) return <span key={d} aria-hidden className={cn("w-12 shrink-0", Math.abs(d) > 1 && "hidden sm:block")} />;
            if (d === 0) {
              return (
                <div key={d} className="animate-fade flex h-[72px] w-[208px] shrink-0 items-center gap-3 rounded-2xl bg-white/[0.08] p-1.5 pr-2 ring-1 ring-inset ring-white/15 backdrop-blur" aria-current="true">
                  <img src={ph.thumb_url} alt="" draggable={false} className="h-full w-14 rounded-xl object-cover" />
                  <span className="min-w-0 flex-1 leading-tight">
                    <b className="block text-sm font-semibold tabular-nums">{index + 1} of {photos.length}</b>
                    <span className="text-xs text-white/60 tabular-nums">{clockOf(ph.captured_at)}</span>
                  </span>
                  {nxt !== null && (
                    <button onClick={() => onIndex(nxt)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-ink-950 transition active:scale-90" aria-label="Next photo">
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            }
            return (
              <button
                key={ph.id}
                onClick={() => onIndex(i)}
                aria-label={`Photo ${i + 1}`}
                className={cn("h-[60px] w-12 shrink-0 overflow-hidden rounded-xl ring-1 ring-inset ring-white/10 transition hover:opacity-100", Math.abs(d) > 1 ? "hidden opacity-35 sm:block" : "opacity-60")}
              >
                <img src={ph.thumb_url} alt="" draggable={false} loading="lazy" className="h-full w-full object-cover" />
              </button>
            );
          })}
        </div>
      ) : null}

      <div className={cn("grid gap-2 p-3 safe-bottom sm:mx-auto sm:w-full sm:max-w-md", allowShare ? "grid-cols-[1fr_auto_auto]" : "grid-cols-1")}>
        {allowDownload && p.full_res_url ? (
          <a href={`/api/events/${eventId}/photos/${p.id}/download`} className="bg-brand-gradient text-on-brand flex h-14 items-center justify-center gap-2 rounded-2xl font-semibold">
            <Download className="h-5 w-5" /> Full HD
          </a>
        ) : (
          <a href={p.thumb_url} download className="glass flex h-14 items-center justify-center gap-2 rounded-2xl font-semibold">
            <Download className="h-5 w-5" /> Save
          </a>
        )}
        {allowShare && <><button
          onClick={() => setShowQr((v) => !v)}
          className={cn("flex h-14 items-center justify-center gap-2 rounded-2xl px-4 font-semibold", showQr ? "bg-white text-ink-950" : "glass")}
          aria-pressed={showQr}
        >
          <QrCode className="h-5 w-5" /> QR
        </button>
        <a href={wa} target="_blank" rel="noopener" className="flex h-14 w-14 items-center justify-center gap-2 rounded-2xl bg-[#25D366] font-semibold text-white transition active:scale-95" aria-label="Share on WhatsApp">
          <MessageCircle className="h-5 w-5" />
        </a></>}
      </div>
    </div>
  );
}
