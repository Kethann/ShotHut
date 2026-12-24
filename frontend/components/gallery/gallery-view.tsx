"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Camera, CheckSquare, Download, Instagram, Loader2, MessageCircle, QrCode, ScanFace, Smartphone, Users, X } from "lucide-react";
import { Lightbox, type ViewerPhoto } from "@/frontend/components/gallery/lightbox";
import { EventCover, PlatformStrip, StudioBar } from "@/frontend/components/gallery/gallery-hero";
import { QrSheet } from "@/frontend/components/gallery/qr-sheet";
import { PeopleRail, personName } from "@/frontend/components/photos/people-rail";
import { SelfieSheet } from "@/frontend/components/photos/selfie-sheet";
import { LegalFooter } from "@/frontend/components/legal/legal-links";
import { MadeWithShotHut } from "@/frontend/components/gallery/made-with";
import { SmartGrid } from "@/frontend/components/photos/smart-grid";
import { usePeople } from "@/frontend/components/photos/use-people";
import { ViewTabs, type PhotoView } from "@/frontend/components/photos/view-tabs";
import { InstallBanner } from "@/frontend/components/platform/pwa";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";
import { canShareImages, downloadPhotosDirect, fetchPhotoFiles, SHARE_MAX_FILES, shareFiles } from "@/frontend/browser/save-to-phone";
import { trackGalleryView } from "@/frontend/browser/telemetry";
import type { PublicPhoto } from "@/shared/types";
import { cn, normaliseWhatsapp } from "@/shared/utils";

interface GalleryEvent {
  id: string;
  slug: string;
  title: string;
  couple_names: string | null;
  event_date: string | null;
  venue_name: string | null;
  total_photos: number;
  allow_download: boolean;
  /** Studio switched face search on for this event (and the server has the models). */
  face_search: boolean;
}

interface Studio {
  name: string;
  logo_url: string | null;
  whatsapp: string | null;
  instagram: string | null;
}

type Live = "connecting" | "live" | "offline";

/** "Save to phone": fetching the photos, then a tap to open the share sheet (browsers need a fresh tap). */
type SaveState = { phase: "fetching"; done: number; total: number } | { phase: "ready"; files: File[] } | null;

/** The guest's own match, kept for this visit (tab) so new photos of them can be announced. Never the face itself. */
interface Me {
  id: string;
  count: number;
}

interface QrState {
  title: string;
  hint: string;
  url: string | null;
  filename: string;
}

export function GalleryView({
  event,
  studio,
  initial,
  publicBase,
  madeWith,
}: {
  event: GalleryEvent;
  studio: Studio;
  initial: { photos: PublicPhoto[]; next: string | null };
  /** The studio's own domain (or the platform URL) — every QR points here. */
  publicBase: string;
  /** ShotHut's home for the footer credit; null for white-label studios. */
  madeWith: string | null;
}) {
  const toast = useToast();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [qr, setQr] = useState<QrState | null>(null);
  const [sharing, setSharing] = useState(false);
  const [photos, setPhotos] = useState<PublicPhoto[]>(initial.photos);
  const [next, setNext] = useState<string | null>(initial.next);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<number>(0);
  const [live, setLive] = useState<Live>("connecting");
  const [open, setOpen] = useState<number | null>(null);
  const [total, setTotal] = useState(event.total_photos);
  const [view, setView] = useState<PhotoView>("all");
  const [chosen, setChosen] = useState<string[]>([]);
  const [selfie, setSelfie] = useState(false);
  const [smartOpen, setSmartOpen] = useState<{ list: ViewerPhoto[]; index: number } | null>(null);
  const { people, progress, setPeople, refresh: refreshPeople } = usePeople(event.id);
  const [canSave, setCanSave] = useState(false);
  const [save, setSave] = useState<SaveState>(null);
  const saveAbort = useRef<AbortController | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [meNew, setMeNew] = useState(0);
  const [gridKey, setGridKey] = useState(0);
  const meKey = `arl.me.${event.id}`;
  const peopleRefresh = useRef(refreshPeople);
  peopleRefresh.current = refreshPeople;
  const choosePerson = (id: string) => {
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id].slice(-2)));
    if (view === "all") setView("people");
  };
  const sentinel = useRef<HTMLDivElement>(null);
  const newestId = useRef<string | null>(initial.photos[0]?.id ?? null);
  const known = useRef<Set<string>>(new Set(initial.photos.map((p) => p.id)));
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const title = event.couple_names || event.title;

  // Views by device (anonymous: device type and system only), once per visit.
  useEffect(() => {
    trackGalleryView(event.id);
    setCanSave(canShareImages());
  }, [event.id]);

  // The event QR opens straight on "Find my photos" (?find=me): scan, selfie, see your photos.
  // Closing the sheet shows the whole gallery. The flag is dropped from the address so a reload doesn't reopen it.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("find") !== "me") return;
    url.searchParams.delete("find");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    if (event.face_search) setSelfie(true);
  }, [event.face_search]);

  // ---------- "New photos of you" (the match from an earlier selfie this visit) ----------
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(meKey);
      if (raw) setMe(JSON.parse(raw) as Me);
    } catch {
      /* storage blocked or bad value */
    }
  }, [meKey]);

  useEffect(() => {
    if (!me) return;
    const p = people.find((x) => x.id === me.id);
    if (p && p.photo_count > me.count) setMeNew(p.photo_count - me.count);
  }, [people, me]);

  const rememberMe = useCallback(
    (id: string, count: number) => {
      const v = { id, count };
      setMe(v);
      setMeNew(0);
      try {
        sessionStorage.setItem(meKey, JSON.stringify(v));
      } catch {
        /* storage blocked: works for this page only */
      }
    },
    [meKey],
  );

  // ---------- Live updates (Server-Sent Events, auto-reconnect with Last-Event-ID) ----------
  useEffect(() => {
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let peopleTimer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const connect = () => {
      if (stopped) return;
      const since = newestId.current ? `?since=${newestId.current}` : "";
      es = new EventSource(`/api/events/${event.id}/stream${since}`);
      es.onopen = () => setLive("live");
      es.addEventListener("photos", (e) => {
        const incoming = JSON.parse((e as MessageEvent<string>).data) as PublicPhoto[];
        if (!incoming.length) return;
        newestId.current = incoming[0]!.id;
        const add = incoming.filter((p) => !known.current.has(p.id));
        if (!add.length) return;
        for (const p of add) known.current.add(p.id);
        setPhotos((cur) => [...add, ...cur]);
        setTotal((t) => t + add.length);
        setFresh((f) => new Set([...f, ...add.map((p) => p.id)]));
        clearTimeout(peopleTimer);
        peopleTimer = setTimeout(() => peopleRefresh.current(), 15_000 + Math.random() * 15_000);
        setNotice((n) => n + add.length);
        clearTimeout(noticeTimer.current);
        noticeTimer.current = setTimeout(() => setNotice(0), 4500);
        // keep the lightbox on the same photo when new ones arrive above it
        setOpen((o) => (o === null ? o : o + add.length));
      });
      es.onerror = () => {
        // 404 = gallery paused/ended; otherwise the browser retries by itself.
        if (es?.readyState === EventSource.CLOSED) {
          setLive("offline");
          retry = setTimeout(connect, 15_000);
        } else setLive("connecting");
      };
    };
    connect();
    const onVisible = () => {
      if (document.visibilityState === "visible" && es?.readyState === EventSource.CLOSED) {
        clearTimeout(retry);
        connect();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(peopleTimer);
      clearTimeout(noticeTimer.current);
      es?.close();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [event.id]);

  // ---------- Infinite scroll ----------
  const loadMore = useCallback(async () => {
    if (!next || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/events/${event.id}/photos?cursor=${next}`);
      if (res.ok) {
        const page = (await res.json()) as { photos: PublicPhoto[]; next: string | null };
        const add = page.photos.filter((p) => !known.current.has(p.id));
        for (const p of add) known.current.add(p.id);
        setPhotos((cur) => [...cur, ...add]);
        setNext(page.next);
      }
    } finally {
      setLoadingMore(false);
    }
  }, [event.id, next, loadingMore]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !next) return;
    const io = new IntersectionObserver((entries) => entries[0]?.isIntersecting && void loadMore(), { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore, next, view]);

  // Deep link: /gallery/slug?p=<photoId>
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("p");
    if (!id) return;
    const i = initial.photos.findIndex((p) => p.id === id);
    if (i >= 0) setOpen(i);
  }, [initial.photos]);

  const albumUrl = `${publicBase}/gallery/${event.slug}`;
  const photoUrl = (id: string) => `${publicBase}/d/${id}`;

  const selectedSet = new Set(selected);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 200 ? s : [...s, id]));

  /** Saves the selection as a short link (/s/<code>) on the studio's domain. */
  async function createShare(): Promise<{ code: string; url: string } | null> {
    setSharing(true);
    try {
      const res = await fetch(`/api/events/${event.id}/shares`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ photo_ids: selected }),
      });
      const body = (await res.json()) as { code?: string; url?: string; error?: string };
      if (!res.ok || !body.code || !body.url) {
        toast(body.error ?? "Couldn't create the link. Try again.", "error");
        return null;
      }
      return { code: body.code, url: body.url };
    } catch {
      toast("No connection. Try again.", "error");
      return null;
    } finally {
      setSharing(false);
    }
  }
  async function prepareSave() {
    saveAbort.current?.abort();
    const ac = new AbortController();
    saveAbort.current = ac;
    const ids = [...selected];
    setSave({ phase: "fetching", done: 0, total: ids.length });
    try {
      const files = await fetchPhotoFiles(event.id, ids, (done, total) => !ac.signal.aborted && setSave({ phase: "fetching", done, total }), ac.signal);
      if (!ac.signal.aborted) setSave({ phase: "ready", files });
    } catch (e) {
      if (ac.signal.aborted) return;
      setSave(null);
      toast(e instanceof Error && e.message ? e.message : "Couldn't get the photos. Try again.", "error");
    }
  }
  const closeSave = () => {
    saveAbort.current?.abort();
    setSave(null);
  };

  const studioWa = studio.whatsapp ? `https://wa.me/${normaliseWhatsapp(studio.whatsapp)}?text=${encodeURIComponent(`Hi ${studio.name}! I saw your photos at ${title}`)}` : null;

  return (
    <div className="mx-auto min-h-dvh max-w-6xl 2xl:max-w-7xl min-[1900px]:max-w-[1600px]">
      {/* ShotHut, then the studio as host */}
      <PlatformStrip href={madeWith} />
      <StudioBar name={studio.name} logo={studio.logo_url}>
        <button
          onClick={() => setQr({ title: "Album QR", hint: "Scan to open every photo from this event.", url: albumUrl, filename: event.slug })}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/15"
          aria-label="Album QR code"
        >
          <QrCode className="h-5 w-5" />
        </button>
        <span
          className={cn(
            "flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold tracking-wide",
            live === "live" ? "bg-[var(--brand)] text-on-brand" : "bg-white/10 text-white/60",
          )}
          aria-live="polite"
        >
          <span className={cn("h-2 w-2 rounded-full", live === "live" ? "animate-pulse bg-white" : "bg-white/40")} />
          {live === "live" ? "LIVE" : live === "connecting" ? "Connecting" : "Offline"}
        </span>
      </StudioBar>

      {/* New-photo notice */}
      {notice > 0 ? (
        <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+76px)] z-40 flex justify-center">
          <button
            onClick={() => {
              window.scrollTo({ top: 0, behavior: "smooth" });
              setNotice(0);
            }}
            className="text-on-brand animate-pop pointer-events-auto flex items-center gap-2 rounded-full bg-[var(--brand)] px-4 py-2.5 text-sm font-semibold shadow-2xl"
          >
            <ArrowUp className="h-4 w-4" /> {notice === 1 ? "1 new photo" : `${notice} new photos`}
          </button>
        </div>
      ) : null}

      {/* New photos of the guest (after a selfie match this visit) */}
      {meNew > 0 && me ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+20px)] z-40 flex justify-center px-3">
          <button
            onClick={() => {
              const p = people.find((x) => x.id === me.id);
              rememberMe(me.id, p?.photo_count ?? me.count + meNew);
              setChosen([me.id]);
              setView("people");
              setGridKey((k) => k + 1);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="text-on-brand animate-pop pointer-events-auto flex items-center gap-2 rounded-full bg-[var(--brand)] px-5 py-3 text-sm font-semibold shadow-2xl"
          >
            View {meNew} new photo{meNew === 1 ? "" : "s"} of you
          </button>
        </div>
      ) : null}

      <main className="px-1.5 pb-10 sm:px-4">
        <EventCover title={event.title} coupleNames={event.couple_names} date={event.event_date} venue={event.venue_name} photos={total}>
          {photos.length && (event.face_search || event.allow_download) ? (
            <div className="grid max-w-md grid-cols-2 gap-2">
              {event.face_search ? (
                <button onClick={() => setSelfie(true)} className={cn("bg-brand-gradient text-on-brand flex h-12 items-center justify-center gap-2 rounded-2xl text-sm font-semibold", !event.allow_download && "col-span-2")}>
                  <ScanFace className="h-4 w-4" aria-hidden /> Find my photos
                </button>
              ) : null}
              {event.allow_download ? (
                <button
                  onClick={() => {
                    setSelecting(true);
                    setSelected([]);
                  }}
                  className={cn("glass flex h-12 items-center justify-center gap-2 rounded-2xl text-sm font-semibold", !event.face_search && "col-span-2")}
                >
                  <Download className="h-4 w-4" aria-hidden /> Download photos
                </button>
              ) : null}
            </div>
          ) : null}
        </EventCover>

        {photos.length ? (
          <div className="mb-4 px-2.5 sm:px-0">
            <ViewTabs value={view} onChange={setView} allLabel="Latest" className="max-w-md" />
            <div className="mt-3 flex min-h-10 items-center justify-between gap-2">
              <p className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">
                {selecting
                  ? `${selected.length} of ${Math.min(photos.length, 200)} picked`
                  : view === "all"
                    ? "Newest first"
                    : view === "highlights"
                      ? "The best of the day"
                      : view === "people"
                        ? "Photos by person"
                        : "In the order of the day"}
              </p>
              <div className="flex shrink-0 items-center gap-2">
                {selecting && view === "all" ? (
                  <button
                    onClick={() => setSelected(selected.length ? [] : photos.slice(0, 200).map((p) => p.id))}
                    className="flex h-10 items-center rounded-full bg-white/10 px-3.5 text-sm font-semibold hover:bg-white/15"
                  >
                    {selected.length ? "Clear" : photos.length > 200 ? "Pick 200" : "Pick all"}
                  </button>
                ) : null}
                <button
                  onClick={() => {
                    setSelecting((v) => !v);
                    setSelected([]);
                  }}
                  aria-pressed={selecting}
                  className={cn(
                    "flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition",
                    selecting ? "bg-white text-ink-950" : "bg-white/10 hover:bg-white/15",
                  )}
                >
                  {selecting ? <X className="h-4 w-4" aria-hidden /> : <CheckSquare className="h-4 w-4" aria-hidden />}
                  {selecting ? "Done" : "Select"}
                </button>
              </div>
            </div>
            {selecting ? (
              <p className="mt-1 text-[13px] text-white/60">
                Tap photos to pick them, then download them{canSave ? ", save them to your phone" : ""} or get one QR for all of them.
              </p>
            ) : null}
          </div>
        ) : null}

        {photos.length && (people.length || (progress && progress.done < progress.total)) ? (
          <div className="mb-5 px-2.5 sm:px-0">
            <PeopleRail people={people} selected={chosen} onToggle={choosePerson} onFindMe={event.face_search ? () => setSelfie(true) : undefined} progress={progress} />
          </div>
        ) : null}

        {view !== "all" && photos.length ? (
          view === "people" && !chosen.length ? (
            <PeoplePicker people={people} onPick={choosePerson} onFindMe={event.face_search ? () => setSelfie(true) : undefined} indexing={!!progress && progress.done < progress.total} />
          ) : (
            <SmartGrid
              key={gridKey}
              eventId={event.id}
              view={view === "highlights" ? "highlights" : "all"}
              people={chosen}
              selecting={selecting}
              selected={selected}
              onToggle={toggle}
              onOpen={(list, index) => setSmartOpen({ list, index })}
              empty={<p className="py-16 text-center text-sm text-white/55">{chosen.length === 2 ? "No photos of these two together yet." : "No photos here yet."}</p>}
            />
          )
        ) : photos.length === 0 ? (
          <div className="glass mx-1.5 flex flex-col items-center gap-3 rounded-3xl px-6 py-16 text-center">
            <div className="grid h-16 w-16 place-items-center rounded-full bg-white/8">
              <Camera className="h-7 w-7" />
            </div>
            <p className="text-lg font-bold">The first photos are on their way</p>
            <p className="max-w-xs text-sm text-white/60">New photos appear here as {studio.name} shoots.</p>
          </div>
        ) : (
          <div className="photo-grid">
            {photos.map((p, i) => {
              const on = selecting && selectedSet.has(p.id);
              return (
                <button
                  key={p.id}
                  onClick={() => (selecting ? toggle(p.id) : setOpen(i))}
                  aria-pressed={selecting ? on : undefined}
                  className={cn(
                    "relative aspect-square overflow-hidden rounded-md bg-white/5 sm:rounded-xl",
                    fresh.has(p.id) && !selecting && "animate-pop ring-2 ring-[var(--brand)]",
                    on && "ring-2 ring-[var(--brand)]",
                  )}
                  aria-label={selecting ? `Select photo ${i + 1}` : `Open photo ${i + 1}`}
                >
                  <img
                    src={p.thumb_url}
                    alt=""
                    loading={i < 12 ? "eager" : "lazy"}
                    decoding="async"
                    className={cn("h-full w-full object-cover transition duration-300", on ? "scale-90 rounded-lg" : "hover:scale-105")}
                  />
                  {selecting ? (
                    <span
                      className={cn(
                        "absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full border-2 text-[11px] font-bold",
                        on ? "bg-brand-gradient text-on-brand border-transparent" : "border-white/90 bg-black/30",
                      )}
                    >
                      {on ? selected.indexOf(p.id) + 1 : ""}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}

        {view === "all" ? (
          <div ref={sentinel} className="flex h-20 items-center justify-center">
            {loadingMore ? <Loader2 className="h-5 w-5 animate-spin text-white/50" /> : null}
          </div>
        ) : null}

        {/* Studio CTA */}
        <footer className="glass mx-1.5 mt-4 rounded-3xl p-5 text-center sm:mx-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-white/50">Loved these photos?</p>
          <p className="mt-1.5 font-display text-3xl italic leading-tight">{studio.name}</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-white/60">Planning a celebration? Get photos like these — live on every guest&apos;s phone.</p>
          <div className="mx-auto mt-4 grid max-w-sm gap-2">
            {studioWa ? (
              <a href={studioWa} target="_blank" rel="noopener" className="bg-brand-gradient text-on-brand flex h-12 items-center justify-center gap-2 rounded-2xl font-semibold">
                <MessageCircle className="h-4 w-4" /> Book {studio.name}
              </a>
            ) : null}
            {studio.instagram ? (
              <a href={`https://instagram.com/${studio.instagram.replace(/^@/, "")}`} target="_blank" rel="noopener" className="glass flex h-12 items-center justify-center gap-2 rounded-2xl font-semibold">
                <Instagram className="h-4 w-4" /> @{studio.instagram.replace(/^@/, "")}
              </a>
            ) : null}
          </div>
          <LegalFooter className="mt-5" only={["/privacy", "/terms"]} />
          <MadeWithShotHut href={madeWith} />
        </footer>
      </main>

      {/* Selection bar */}
      {selecting && selected.length ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-3 safe-bottom">
          <div className="glass-strong animate-pop pointer-events-auto flex w-full max-w-lg items-center gap-2 rounded-3xl p-2.5">
            <p className="pl-2 text-sm font-semibold">{selected.length} selected</p>
            <div className="ml-auto flex gap-2">
              <button
                disabled={sharing}
                onClick={async () => {
                  const s = await createShare();
                  if (s) setQr({ title: `QR for ${selected.length} photo${selected.length > 1 ? "s" : ""}`, hint: "Scan to open these photos.", url: s.url, filename: `${event.slug}-${s.code}` });
                }}
                className="glass flex h-11 items-center gap-1.5 rounded-2xl px-4 text-sm font-semibold disabled:opacity-50"
              >
                {sharing ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />} QR
              </button>
              {event.allow_download && canSave && selected.length <= SHARE_MAX_FILES ? (
                <button
                  disabled={sharing || !!save}
                  onClick={() => void prepareSave()}
                  className="glass flex h-11 items-center gap-1.5 rounded-2xl px-4 text-sm font-semibold disabled:opacity-50"
                  aria-label="Save to phone gallery"
                >
                  <Smartphone className="h-4 w-4" /> Save
                </button>
              ) : null}
              {event.allow_download ? (
                <button
                  onClick={async () => {
                    // Each photo downloads as its own image file (no ZIP).
                    if (selected.length > 1) toast(`Downloading ${selected.length} photos…`, "info");
                    await downloadPhotosDirect(event.id, selected);
                  }}
                  className="bg-brand-gradient text-on-brand flex h-11 items-center gap-1.5 rounded-2xl px-4 text-sm font-semibold disabled:opacity-50"
                >
                  <Download className="h-4 w-4" /> Download
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <QrSheet
        open={!!qr}
        onClose={() => setQr(null)}
        title={qr?.title ?? ""}
        hint={qr?.hint ?? ""}
        url={qr?.url ?? null}
        filename={qr?.filename ?? "qr"}
        shareText={`${title}: photos by ${studio.name}`}
      />

      <Sheet open={!!save} onClose={closeSave} title="Save to your phone">
        {save?.phase === "fetching" ? (
          <div className="space-y-3 py-2 text-center">
            <p className="text-sm text-white/70">
              Preparing {Math.min(save.done + 1, save.total)} of {save.total} photo{save.total === 1 ? "" : "s"}…
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={save.done} aria-valuemin={0} aria-valuemax={save.total}>
              <div className="bg-brand-gradient h-full rounded-full transition-[width]" style={{ width: `${(save.done / Math.max(1, save.total)) * 100}%` }} />
            </div>
          </div>
        ) : save?.phase === "ready" ? (
          <div className="space-y-3 py-2 text-center">
            <p className="text-sm text-white/70">Then choose “Save Image” (iPhone) or “Save to Photos / Gallery”.</p>
            <button
              onClick={async () => {
                try {
                  const r = await shareFiles(save.files, title);
                  if (r === "shared") {
                    closeSave();
                    setSelecting(false);
                    setSelected([]);
                  }
                } catch {
                  toast("Your phone couldn't open the share menu. Use Download instead.", "error");
                }
              }}
              className="bg-brand-gradient text-on-brand flex h-14 w-full items-center justify-center gap-2 rounded-2xl font-semibold"
            >
              <Smartphone className="h-5 w-5" /> Save {save.files.length} photo{save.files.length === 1 ? "" : "s"}
            </button>
          </div>
        ) : null}
      </Sheet>

      {!selecting && !meNew ? <InstallBanner studioName={studio.name} /> : null}

      <SelfieSheet
        eventId={event.id}
        open={selfie}
        onClose={() => setSelfie(false)}
        onFound={(p) => {
          rememberMe(p.id, p.photo_count);
          setPeople((cur) => (cur.some((x) => x.id === p.id) ? cur : [p, ...cur]));
          setChosen([p.id]);
          setView("people");
          toast(`Found you in ${p.photo_count} photo${p.photo_count === 1 ? "" : "s"}`);
        }}
      />

      {smartOpen && smartOpen.list[smartOpen.index] ? (
        <Lightbox
          photos={smartOpen.list}
          index={smartOpen.index}
          onIndex={(i) => setSmartOpen((s) => (s ? { ...s, index: i } : s))}
          onClose={() => setSmartOpen(null)}
          eventId={event.id}
          allowDownload={event.allow_download}
          shareText={`${title}: photo by ${studio.name}`}
          photoUrl={photoUrl}
        />
      ) : null}

      {view === "all" && open !== null && photos[open] ? (
        <Lightbox
          photos={photos}
          index={open}
          onIndex={(i) => {
            setOpen(i);
            if (i >= photos.length - 4) void loadMore();
          }}
          onClose={() => setOpen(null)}
          eventId={event.id}
          allowDownload={event.allow_download}
          shareText={`${title}: photo by ${studio.name}`}
          photoUrl={photoUrl}
        />
      ) : null}
    </div>
  );
}

function PeoplePicker({ people, onPick, onFindMe, indexing }: { people: import("@/backend/events/people").Person[]; onPick: (id: string) => void; onFindMe?: () => void; indexing: boolean }) {
  if (!people.length)
    return (
      <div className="glass mx-1.5 flex flex-col items-center gap-3 rounded-3xl px-6 py-14 text-center sm:mx-0">
        <div className="grid h-16 w-16 place-items-center rounded-full bg-white/8">
          <Users className="h-7 w-7" />
        </div>
        <p className="text-lg font-bold">{indexing ? "Recognising faces…" : "No faces found yet"}</p>
        <p className="max-w-xs text-sm text-white/60">{indexing ? "People appear here as photos are sorted." : "People appear here as photos with faces arrive."}</p>
        {onFindMe ? (
          <button onClick={onFindMe} className="bg-brand-gradient text-on-brand mt-1 h-12 rounded-2xl px-5 font-semibold">
            Find photos of me
          </button>
        ) : null}
      </div>
    );
  return (
    <div className="grid grid-cols-3 gap-x-3 gap-y-5 px-2.5 sm:grid-cols-5 sm:px-0 lg:grid-cols-6 2xl:grid-cols-8">
      {people.map((p) => (
        <button key={p.id} onClick={() => onPick(p.id)} className="group flex flex-col items-center gap-2">
          <span className="aspect-square w-full overflow-hidden rounded-full ring-1 ring-white/10 transition group-hover:ring-2 group-hover:ring-[var(--brand)]">
            {p.avatar_url ? <img src={p.avatar_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
          </span>
          <span className="w-full truncate text-center text-sm font-semibold">{personName(p) || " "}</span>
          <span className="-mt-1.5 text-xs text-white/45">{p.photo_count} photo{p.photo_count === 1 ? "" : "s"}</span>
        </button>
      ))}
    </div>
  );
}
