"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowDown, RefreshCw, ScanFace, ShieldCheck } from "lucide-react";
import { SelfieSheet } from "@/frontend/components/photos/selfie-sheet";
import { Lightbox } from "@/frontend/components/gallery/lightbox";
import { EventCover, PlatformStrip, StudioBar } from "@/frontend/components/gallery/gallery-hero";
import { MadeWithShotHut } from "@/frontend/components/gallery/made-with";
import { Button } from "@/frontend/components/ui/button";
import type { PublicPhoto } from "@/shared/types";

/** Restricted galleries never mount the full-gallery browser or people directory. */
export function PrivateGallery({ eventId, event, studioName, logo, madeWith, available, matched, allowDownload, initial }: {
  eventId: string;
  event: { title: string; couple_names: string | null; event_date: string | null; venue_name: string | null };
  studioName: string; logo: string | null;
  /** ShotHut's home for the top strip and footer credit; null for white-label studios. */
  madeWith: string | null;
  available: boolean; matched: boolean; allowDownload: boolean; initial: { photos: PublicPhoto[]; next: string | null };
}) {
  const title = event.couple_names || event.title;
  const router = useRouter();
  const [selfie, setSelfie] = useState(false);
  const [photos, setPhotos] = useState(initial.photos);
  const [next, setNext] = useState(initial.next);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);

  async function loadMore(refresh = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/events/${eventId}/photos${!refresh && next ? `?cursor=${encodeURIComponent(next)}` : ""}`, { cache: "no-store" });
      if (!res.ok) {
        if (res.status === 403 || res.status === 410) { setPhotos([]); setNext(null); setOpen(null); router.refresh(); }
        throw new Error("Couldn't load your photos. Please try again.");
      }
      const data = await res.json() as { photos: PublicPhoto[]; next: string | null };
      setPhotos((current) => refresh ? data.photos : [...current, ...data.photos.filter((p) => !current.some((c) => c.id === p.id))]);
      setNext(data.next);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load photos."); }
    finally { setBusy(false); }
  }

  return (
    <div className="mx-auto min-h-dvh max-w-6xl 2xl:max-w-7xl">
    <PlatformStrip href={madeWith} />
    <StudioBar name={studioName} logo={logo}>
      <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/75">
        <ShieldCheck className="h-3.5 w-3.5 text-[var(--gold,var(--brand))]" aria-hidden /> Private
      </span>
    </StudioBar>
    <main className="px-1.5 pb-16 sm:px-4">
      <EventCover title={event.title} coupleNames={event.couple_names} date={event.event_date} venue={event.venue_name} photos={null} />
      {!matched ? (
        <section className="glass mx-2.5 flex max-w-xl flex-col items-start rounded-3xl px-6 py-8 sm:mx-0 sm:px-8">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/[0.06] text-[var(--gold,var(--brand))]"><ShieldCheck className="h-6 w-6" aria-hidden /></span>
          <h2 className="mt-5 font-display text-[2rem] italic leading-tight">Your moments, kept for you.</h2>
          <p className="mt-3 max-w-sm text-[15px] leading-relaxed text-white/70">{studioName} keeps this gallery private: each guest sees only the photos they appear in. Take a quick selfie to see yours.</p>
          <Button className="mt-6 w-full sm:w-auto sm:px-8" size="lg" onClick={() => setSelfie(true)} disabled={!available}><ScanFace className="h-5 w-5" aria-hidden /> Find my photos</Button>
          <p className="mt-4 text-xs leading-relaxed text-white/55">{available ? "Your selfie is only used to find your photos. It isn't saved." : "Selfie search is paused for a moment. Please try again later or contact the studio."}</p>
        </section>
      ) : (
        <section className="px-2.5 pb-2 sm:px-0">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-white/50">{photos.length ? `${photos.length}${next ? "+" : ""} photo${photos.length === 1 && !next ? "" : "s"}` : "Your gallery"}</p>
              <h2 className="mt-1 font-display text-[2rem] italic leading-tight">Photos of you</h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="glass" size="sm" loading={busy} onClick={() => void loadMore(true)}><RefreshCw className="h-4 w-4" aria-hidden /> Refresh</Button>
              <Button variant="glass" size="sm" onClick={() => setSelfie(true)} disabled={!available}><ScanFace className="h-4 w-4" aria-hidden /> New selfie</Button>
            </div>
          </div>
          {error && <p role="alert" className="mb-4 text-sm text-bad">{error}</p>}
          {!photos.length && <p className="py-12 text-center text-white/60">No matching photos are available yet. Try refreshing a little later.</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((p, i) => <button key={p.id} type="button" onClick={() => setOpen(i)} className="overflow-hidden rounded-2xl bg-white/5" aria-label={`Open your photo ${i + 1}`}><img src={p.thumb_url} alt="" loading="lazy" className="aspect-[4/5] w-full object-cover" /></button>)}
          </div>
          {next && <Button variant="glass" className="mx-auto mt-6 flex" loading={busy} onClick={() => void loadMore()}><ArrowDown className="h-4 w-4" aria-hidden /> More photos</Button>}
        </section>
      )}
      <SelfieSheet eventId={eventId} open={selfie} onClose={() => setSelfie(false)} onFound={() => { setSelfie(false); router.refresh(); }} />
      {open !== null && <Lightbox photos={photos} index={open} onClose={() => setOpen(null)} onIndex={setOpen} eventId={eventId} allowDownload={allowDownload} shareText={title} photoUrl={(id) => `/d/${id}`} allowShare={false} />}
      <MadeWithShotHut href={madeWith} />
    </main>
    </div>
  );
}
