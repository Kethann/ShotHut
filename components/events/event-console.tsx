"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ArrowLeft, CalendarPlus, CheckSquare, Download, Eye, FileArchive, ImagePlus, Images, Pause, Play, QrCode, Settings2, Trash2, Upload, Video, X } from "lucide-react";
import { QrSheet } from "@/components/gallery/qr-sheet";
import { Lightbox, type ViewerPhoto } from "@/components/gallery/lightbox";
import { PeopleRail } from "@/components/photos/people-rail";
import { PersonSheet } from "@/components/photos/person-sheet";
import { SmartGrid } from "@/components/photos/smart-grid";
import { usePeople } from "@/components/photos/use-people";
import { ViewTabs, type PhotoView } from "@/components/photos/view-tabs";
import { renameChapter } from "@/app/studio/events/people-actions";
import type { Person } from "@/lib/people";
import { deleteEventPhotos, deleteLiveEvent, extendLiveEvent, updateLiveEvent } from "@/app/studio/events/actions";
import { CameraList, FtpCard, PairBox, type DeviceRow } from "@/components/events/camera-panel";
import { CameraSyncWizard, type SavedCamera } from "@/components/studio/camera-sync-wizard";
import { DeviceBreakdown, type DeviceStatRow } from "@/components/studio/device-breakdown";
import { StatusTag } from "@/components/events/event-status";
import { liveState } from "@/components/events/events-list";
import { QrShareSheet } from "@/components/qr-share";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, SectionTitle } from "@/components/ui/card";
import { Toggle } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { StorageMeter } from "@/components/ui/storage-meter";
import { useToast } from "@/components/ui/toast";
import { formatBytes } from "@/lib/billing";
import { countdownLabel, EVENT_PRESETS, NO_EXPIRY_LABEL } from "@/lib/expiry";
import type { LiveEventStatus } from "@/lib/types";
import { cn, formatDate } from "@/lib/utils";

const ALBUM_MAX = 50;

interface ConsoleEvent {
  id: string;
  title: string;
  event_slug: string;
  couple_names: string | null;
  event_date: string | null;
  venue_name: string | null;
  status: LiveEventStatus;
  expires_at: string | null;
  allow_full_res_download: boolean;
  face_search: boolean;
  watermark_enabled: boolean;
  watermark_downloads: boolean;
  total_downloads: number;
  total_photos: number;
  total_size_bytes: number;
  total_guest_views: number;
  ftp_username: string;
}

interface StudioPhoto {
  id: string;
  thumb_url: string;
  original_filename: string | null;
  captured_at: string;
  device_id: string | null;
  download_count: number;
}

export interface DownloadRow {
  id: string;
  kind: "photo" | "zip";
  photo_count: number;
  created_at: string;
  thumb_url: string | null;
}

function timeAgo(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return formatDate(iso);
}

export function EventConsole({
  event: ev,
  photos,
  hasMore,
  shown,
  devices,
  publicBase,
  ftp,
  storage,
  downloads,
  viewDevices,
  cameras,
  isOwner,
  blockReason,
}: {
  event: ConsoleEvent;
  photos: StudioPhoto[];
  hasMore: boolean;
  shown: number;
  devices: DeviceRow[];
  publicBase: string | null;
  ftp: { host: string | null; port: number };
  storage: { used: number; limit: number };
  downloads: DownloadRow[];
  viewDevices: DeviceStatRow[];
  /** Cameras live now / the plan's limit / the studio's saved camera bodies. */
  cameras: { live: number; limit: number; saved: SavedCamera[] };
  isOwner: boolean;
  blockReason: string | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [qrOpen, setQrOpen] = useState(false);
  const [selectionQr, setSelectionQr] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [camCount, setCamCount] = useState<{ live: number; limit: number } | null>(null);
  const camLive = camCount?.live ?? cameras.live;
  const camLimit = camCount?.limit ?? cameras.limit;
  const onCamChange = useCallback((live: number, limit: number) => setCamCount({ live, limit }), []);
  const [extendOpen, setExtendOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [view, setView] = useState<PhotoView>("all");
  const [chosen, setChosen] = useState<string[]>([]);
  const [managing, setManaging] = useState<Person | null>(null);
  const [smartOpen, setSmartOpen] = useState<{ list: ViewerPhoto[]; index: number } | null>(null);
  const [gridKey, setGridKey] = useState(0);
  const { people, progress, refresh: refreshPeople } = usePeople(ev.id);
  const choosePerson = (id: string) => {
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id].slice(-2)));
    if (view === "all") setView("people");
  };
  const [upload, setUpload] = useState<{ done: number; total: number; failed: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const state = liveState(ev);
  const isLive = state.label === "Live";
  const [origin, setOrigin] = useState(publicBase ?? "");
  useEffect(() => {
    if (!publicBase) setOrigin(window.location.origin);
  }, [publicBase]);
  const galleryUrl = `${origin}/gallery/${ev.event_slug}`;

  // Keep the console fresh while the event is running (new photos, camera status).
  useEffect(() => {
    if (!isLive) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && !upload) router.refresh();
    }, 10_000);
    return () => clearInterval(t);
  }, [isLive, router, upload]);

  const toggle = useCallback((id: string) => {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 500 ? s : [...s, id]));
  }, []);

  async function uploadFiles(files: FileList | null) {
    const list = Array.from(files ?? []).filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
    if (!list.length) return toast("Choose JPG, PNG or WebP photos.", "error");
    let done = 0;
    let failed = 0;
    let lastError = "";
    setUpload({ done, total: list.length, failed });
    const queue = [...list];
    const worker = async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        const fd = new FormData();
        fd.set("file", f);
        try {
          const res = await fetch(`/api/events/${ev.id}/photos`, { method: "POST", body: fd });
          if (!res.ok) {
            failed++;
            lastError = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Upload failed.";
            if (res.status === 507 || res.status === 423) queue.length = 0; // storage full / locked: stop
          }
        } catch {
          failed++;
          lastError = "Network error.";
        }
        done++;
        setUpload({ done, total: list.length, failed });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setUpload(null);
    if (failed) toast(`${list.length - failed} uploaded, ${failed} failed. ${lastError}`, "error");
    else toast(`${list.length} photo${list.length > 1 ? "s" : ""} added.`);
    router.refresh();
  }

  function createAlbum() {
    if (!selected.length) return;
    if (selected.length > ALBUM_MAX) return toast(`An album can have up to ${ALBUM_MAX} photos. Unselect ${selected.length - ALBUM_MAX}.`, "error");
    const qs = new URLSearchParams({ fromEvent: ev.id, photos: selected.join(","), title: ev.couple_names || ev.title });
    router.push(`/studio/projects/new?${qs.toString()}`);
  }

  function removeSelected() {
    if (!selected.length || !confirm(`Delete ${selected.length} photo${selected.length > 1 ? "s" : ""}? Guests won't see them any more.`)) return;
    start(async () => {
      const r = await deleteEventPhotos(ev.id, selected);
      if (!r.ok) return toast(r.error, "error");
      toast(`${r.data.deleted} deleted. Storage returned.`);
      setSelected([]);
      setSelecting(false);
      router.refresh();
    });
  }

  function patch(input: Parameters<typeof updateLiveEvent>[1], ok: string) {
    start(async () => {
      const r = await updateLiveEvent(ev.id, input);
      if (!r.ok) return toast(r.error, "error");
      toast(ok);
      router.refresh();
    });
  }

  return (
    <>
      <ButtonLink href="/studio/events" variant="ghost" size="sm" className="-ml-3 mb-2">
        <ArrowLeft className="h-4 w-4" /> Live events
      </ButtonLink>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-2xl font-extrabold tracking-tight md:text-3xl">{ev.title}</h1>
            <StatusTag label={state.label} tone={state.tone} />
          </div>
          <p className="mt-1 text-sm text-white/55" suppressHydrationWarning>
            {[ev.couple_names, ev.event_date ? formatDate(ev.event_date) : null, ev.venue_name].filter(Boolean).join(" · ")}
            {ev.couple_names || ev.event_date || ev.venue_name ? " · " : ""}
            Gallery {countdownLabel(ev.expires_at).toLowerCase()}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="glass" onClick={() => setSyncOpen(true)} disabled={!isLive}>
            <Video className="h-5 w-5" /> Connect camera
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-bold tabular-nums", camLive ? "bg-emerald-400/15 text-emerald-200" : "bg-white/10 text-white/60")}>
              {camLive} / {camLimit}
            </span>
          </Button>
          <Button onClick={() => setQrOpen(true)}>
            <QrCode className="h-5 w-5" /> Guest QR
          </Button>
          <Button variant="glass" size="icon-lg" className="h-12 w-12" onClick={() => setSettingsOpen(true)} aria-label="Event settings">
            <Settings2 className="h-5 w-5" />
          </Button>
        </div>
      </div>

      <CameraSyncWizard
        eventId={ev.id}
        gallerySlug={ev.event_slug}
        open={syncOpen}
        onClose={() => {
          setSyncOpen(false);
          router.refresh();
        }}
        saved={cameras.saved}
        blockReason={blockReason}
        onChange={onCamChange}
      />

      {blockReason ? <Card className="mb-4 border-amber-400/30 bg-amber-400/10 text-sm">{blockReason}</Card> : null}
      {state.label === "Ended" ? (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 border-rose-400/30 bg-rose-500/10">
          <p className="text-sm">This gallery has ended. Guests see an “ended” page. Extend it to bring it back.</p>
          <Button size="sm" onClick={() => setExtendOpen(true)}>
            <CalendarPlus className="h-4 w-4" /> Extend
          </Button>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Photos */}
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs text-white/50">Photos</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{ev.total_photos}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-white/50">Size</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{formatBytes(ev.total_size_bytes)}</p>
            </Card>
            <Card className="p-4">
              <p className="flex items-center gap-1 text-xs text-white/50">
                <Eye className="h-3.5 w-3.5" /> Views
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{ev.total_guest_views}</p>
            </Card>
            <Card className="p-4">
              <p className="flex items-center gap-1 text-xs text-white/50">
                <Download className="h-3.5 w-3.5" /> Downloads
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{ev.total_downloads}</p>
            </Card>
          </div>

          <DeviceBreakdown rows={viewDevices} />

          <Card>
            <SectionTitle
              title="Photos"
              action={
                photos.length ? (
                  <Button
                    variant={selecting ? "white" : "glass"}
                    size="sm"
                    onClick={() => {
                      setSelecting((s) => !s);
                      setSelected([]);
                    }}
                  >
                    {selecting ? <X className="h-4 w-4" /> : <CheckSquare className="h-4 w-4" />}
                    {selecting ? "Done" : "Select"}
                  </Button>
                ) : null
              }
            />

            <div className="mb-3 flex flex-wrap gap-2">
              <Button variant="glass" size="sm" onClick={() => fileInput.current?.click()} disabled={!!upload || !!blockReason || !isLive}>
                <Upload className="h-4 w-4" /> {upload ? `Uploading ${upload.done}/${upload.total}…` : "Upload photos"}
              </Button>
              <Button variant="glass" size="sm" onClick={() => setSyncOpen(true)} disabled={!isLive}>
                <Video className="h-4 w-4" /> Live camera sync · {camLive}/{camLimit}
              </Button>
              <input
                ref={fileInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={(e) => {
                  void uploadFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              {selecting && view === "all" ? (
                <Button variant="ghost" size="sm" onClick={() => setSelected(selected.length === photos.length ? [] : photos.slice(0, 500).map((p) => p.id))}>
                  {selected.length === photos.length ? "Clear" : "Select all"}
                </Button>
              ) : null}
            </div>
            {upload ? (
              <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="bg-brand-gradient h-full transition-[width]" style={{ width: `${(upload.done / upload.total) * 100}%` }} />
              </div>
            ) : null}

            {photos.length ? (
              <div className="mb-4 space-y-4">
                <ViewTabs value={view} onChange={setView} allLabel="Latest" className="max-w-md" />
                <PeopleRail people={people} selected={chosen} onToggle={choosePerson} onManage={setManaging} progress={progress} />
              </div>
            ) : null}

            {view !== "all" && photos.length ? (
              view === "people" && !chosen.length ? (
                <p className="py-10 text-center text-sm text-white/55">
                  {people.length ? "Tap a face above to see their photos. Tap a second face to see them together." : progress && progress.done < progress.total ? "Recognising faces…" : "No faces found yet."}
                </p>
              ) : (
                <SmartGrid
                  eventId={ev.id}
                  view={view === "highlights" ? "highlights" : "all"}
                  people={chosen}
                  selecting={selecting}
                  selected={selected}
                  onToggle={toggle}
                  onOpen={(list, index) => setSmartOpen({ list, index })}
                  reloadKey={gridKey}
                  onRenameChapter={async (startsAt, title) => {
                    const r = await renameChapter(ev.id, startsAt, title);
                    if (!r.ok) toast(r.error, "error");
                    return r.ok;
                  }}
                  empty={<p className="py-10 text-center text-sm text-white/55">{chosen.length === 2 ? "No photos of these two together yet." : "No photos here yet."}</p>}
                />
              )
            ) : photos.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-12 text-center text-white/55">
                <ImagePlus className="h-8 w-8" />
                <p className="text-sm">No photos yet. Pair a camera, set up FTP, or upload photos.</p>
              </div>
            ) : (
              <div className="photo-grid">
                {photos.map((p) => {
                  const on = selected.includes(p.id);
                  const cls = cn(
                    "relative block aspect-square overflow-hidden rounded-xl bg-white/5",
                    on && "ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--color-ink-950)]",
                  );
                  const img = (
                    <>
                      <img src={p.thumb_url} alt="" loading="lazy" decoding="async" className={cn("h-full w-full object-cover transition", on && "scale-90 rounded-lg")} />
                      {p.download_count > 0 ? (
                        <span
                          className="absolute bottom-1.5 left-1.5 flex items-center gap-0.5 rounded-full bg-black/65 px-1.5 py-0.5 text-[10px] font-bold tabular-nums backdrop-blur"
                          title={`Downloaded ${p.download_count} time${p.download_count === 1 ? "" : "s"}`}
                        >
                          <Download className="h-2.5 w-2.5" /> {p.download_count}
                        </span>
                      ) : null}
                    </>
                  );
                  return selecting ? (
                    <button key={p.id} type="button" onClick={() => toggle(p.id)} aria-pressed={on} aria-label={p.original_filename ?? "Photo"} className={cls}>
                      {img}
                      <span
                        className={cn(
                          "absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full border-2 text-xs font-bold",
                          on ? "bg-brand-gradient text-on-brand border-transparent" : "border-white/80 bg-black/30",
                        )}
                      >
                        {on ? selected.indexOf(p.id) + 1 : ""}
                      </span>
                    </button>
                  ) : (
                    <a key={p.id} href={p.thumb_url} target="_blank" rel="noopener" aria-label={p.original_filename ?? "Photo"} className={cls}>
                      {img}
                    </a>
                  );
                })}
              </div>
            )}
            {hasMore && view === "all" ? (
              <div className="mt-4 text-center">
                <Link href={`/studio/events/${ev.id}?show=${shown + 240}`} scroll={false} className="text-sm font-semibold text-[var(--brand)]">
                  Show more photos
                </Link>
              </div>
            ) : null}
          </Card>
        </div>

        {/* Connect */}
        <div className="space-y-4">
          <PairBox eventId={ev.id} disabled={!isLive} />
          <CameraList eventId={ev.id} devices={devices} />
          <FtpCard eventId={ev.id} host={ftp.host} port={ftp.port} username={ev.ftp_username} isOwner={isOwner} />
          <Card>
            <SectionTitle title="Download history" hint={downloads.length ? `${ev.total_downloads} photos downloaded by guests` : "Guest downloads will show up here."} />
            {downloads.length ? (
              <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
                {downloads.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 rounded-2xl bg-white/5 px-2.5 py-2">
                    {d.kind === "photo" && d.thumb_url ? (
                      <img src={d.thumb_url} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white/8">
                        <FileArchive className="h-4 w-4" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{d.kind === "zip" ? `ZIP · ${d.photo_count} photos` : "Full HD photo"}</p>
                      <p className="text-xs text-white/50" suppressHydrationWarning>{timeAgo(d.created_at)}</p>
                    </div>
                    <Download className="h-4 w-4 shrink-0 text-white/40" />
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
          <Card>
            <SectionTitle title="Studio storage" hint={`This event uses ${formatBytes(ev.total_size_bytes)}`} />
            <StorageMeter used={storage.used} limit={storage.limit} compact />
          </Card>
        </div>
      </div>

      {/* Selection bar */}
      {selecting && selected.length ? (
        <div className="glass-strong animate-pop fixed inset-x-3 bottom-24 z-50 mx-auto flex max-w-xl items-center gap-2 rounded-3xl p-2.5 md:bottom-6">
          <p className="pl-2 text-sm font-semibold">{selected.length} selected</p>
          <div className="ml-auto flex gap-2">
            <Button variant="danger" size="sm" onClick={removeSelected} loading={pending} aria-label="Delete selected">
              <Trash2 className="h-4 w-4" />
            </Button>
            <Button
              variant="glass"
              size="sm"
              loading={sharing}
              onClick={async () => {
                if (selected.length > 200) return toast("A QR can hold up to 200 photos.", "error");
                setSharing(true);
                try {
                  const res = await fetch(`/api/events/${ev.id}/shares`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ photo_ids: selected }) });
                  const b = (await res.json()) as { url?: string; error?: string };
                  if (!res.ok || !b.url) toast(b.error ?? "Couldn't create the QR.", "error");
                  else setSelectionQr(b.url);
                } catch {
                  toast("No connection. Try again.", "error");
                } finally {
                  setSharing(false);
                }
              }}
            >
              <QrCode className="h-4 w-4" /> QR
            </Button>
            <Button size="sm" onClick={createAlbum} disabled={!!blockReason}>
              Create AR album
            </Button>
          </div>
        </div>
      ) : null}

      <QrShareSheet
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        url={ev.face_search ? `${galleryUrl}?find=me` : galleryUrl}
        title={ev.title}
        filename={ev.event_slug}
        whatsappTo={null}
        whatsappText={
          ev.face_search
            ? `Live photos from ${ev.couple_names || ev.title}! Open, take a quick selfie, and see every photo you're in:`
            : `Live photos from ${ev.couple_names || ev.title}! Open to see every picture as it's taken:`
        }
      />

      <PersonSheet
        eventId={ev.id}
        person={managing}
        people={people}
        onClose={() => setManaging(null)}
        onChanged={() => {
          refreshPeople();
          setChosen([]);
          setGridKey((k) => k + 1);
        }}
      />
      {smartOpen && smartOpen.list[smartOpen.index] ? (
        <Lightbox
          photos={smartOpen.list}
          index={smartOpen.index}
          onIndex={(i) => setSmartOpen((s) => (s ? { ...s, index: i } : s))}
          onClose={() => setSmartOpen(null)}
          eventId={ev.id}
          allowDownload
          shareText={`${ev.couple_names || ev.title}`}
          photoUrl={(id) => `${origin}/d/${id}`}
        />
      ) : null}

      <QrSheet
        open={!!selectionQr}
        onClose={() => setSelectionQr(null)}
        title={`QR for ${selected.length} photo${selected.length === 1 ? "" : "s"}`}
        url={selectionQr}
        filename={`${ev.event_slug}-selection`}
        shareText={`Your photos from ${ev.couple_names || ev.title}`}
      />

      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Event settings">
        <div className="space-y-3">
          <Toggle
            label="Guests can download Full HD"
            checked={ev.allow_full_res_download}
            onChange={(v) => patch({ allow_full_res_download: v }, v ? "Full HD downloads on." : "Full HD downloads off.")}
          />
          <Toggle
            label="Find photos by face"
            hint="Turning it off erases this event's face data."
            checked={ev.face_search}
            onChange={(v) => {
              if (!v && !confirm("Turn off face search? This erases the People groups and face data for this event.")) return;
              patch({ face_search: v }, v ? "Face search on. Faces are being found in all photos." : "Face search off. Face data erased.");
            }}
          />
          <Toggle
            label="Watermark downloads"
            
            checked={ev.watermark_downloads}
            onChange={(v) => patch({ watermark_downloads: v }, v ? "Downloads will be watermarked." : "Downloads are now clean originals.")}
          />
          <Toggle
            label="Watermark new previews"
            hint="New photos only"
            checked={ev.watermark_enabled}
            onChange={(v) => patch({ watermark_enabled: v }, v ? "Watermark on." : "Watermark off.")}
          />
          {state.label !== "Ended" ? (
            <Button
              variant="glass"
              className="w-full"
              loading={pending}
              onClick={() => patch({ status: ev.status === "paused" ? "active" : "paused" }, ev.status === "paused" ? "Event is live again." : "Event paused. Guests see a paused page.")}
            >
              {ev.status === "paused" ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              {ev.status === "paused" ? "Resume event" : "Pause event"}
            </Button>
          ) : null}
          <Button
            variant="glass"
            className="w-full"
            onClick={() => {
              setSettingsOpen(false);
              setExtendOpen(true);
            }}
          >
            <CalendarPlus className="h-4 w-4" /> Change how long the gallery stays online
          </Button>
          <ButtonLink href={galleryUrl.startsWith("http") ? galleryUrl : `/gallery/${ev.event_slug}`} target="_blank" variant="ghost" className="w-full">
            <Images className="h-4 w-4" /> Open guest gallery
          </ButtonLink>
          {isOwner ? (
            <Button
              variant="danger"
              className="w-full"
              loading={pending}
              onClick={() => {
                if (!confirm(`Delete “${ev.title}” and all ${ev.total_photos} photos? The QR stops working. This can't be undone.`)) return;
                start(async () => {
                  const r = await deleteLiveEvent(ev.id);
                  if (!r.ok) return toast(r.error, "error");
                  toast("Event deleted. Storage returned.");
                  router.replace("/studio/events");
                });
              }}
            >
              <Trash2 className="h-4 w-4" /> Delete event & reclaim {formatBytes(ev.total_size_bytes)}
            </Button>
          ) : null}
        </div>
      </Sheet>

      <Sheet open={extendOpen} onClose={() => setExtendOpen(false)} title="Gallery stays online">
        <p className="mb-3 text-sm text-white/60">Currently: {countdownLabel(ev.expires_at)}.</p>
        <div className="grid grid-cols-2 gap-2">
          {[...EVENT_PRESETS, { id: "never" as const, label: NO_EXPIRY_LABEL }].map((p) => (
            <Button
              key={p.id}
              className={p.id === "never" ? "col-span-2" : undefined}
              variant="glass"
              size="lg"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await extendLiveEvent(ev.id, p.id);
                  if (!r.ok) return toast(r.error, "error");
                  toast(r.data.expires_at ? `Online until ${formatDate(r.data.expires_at)}.` : "Gallery now has no expiry.");
                  setExtendOpen(false);
                  router.refresh();
                })
              }
            >
              {p.label}
            </Button>
          ))}
        </div>
      </Sheet>
    </>
  );
}
