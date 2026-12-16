"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowDown, RefreshCw, ScanFace, ShieldCheck } from "lucide-react";
import { SelfieSheet } from "@/components/photos/selfie-sheet";
import { Lightbox } from "@/components/gallery/lightbox";
import { Button } from "@/components/ui/button";
import type { PublicPhoto } from "@/lib/types";

/** Restricted galleries never mount the full-gallery browser or people directory. */
export function PrivateGallery({ eventId, title, studioName, logo, available, matched, allowDownload, initial }: {
  eventId: string; title: string; studioName: string; logo: string | null;
  available: boolean; matched: boolean; allowDownload: boolean; initial: { photos: PublicPhoto[]; next: string | null };
}) {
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
    <main className="mx-auto max-w-6xl px-5 pb-16 pt-10 safe-top sm:px-8">
      <header className="flex items-center gap-3 border-b border-white/10 pb-6">
        {logo && <img src={logo} alt="" className="h-12 w-12 rounded-xl object-cover" />}
        <div><p className="text-sm text-white/60">{studioName}</p><h1 className="font-display text-3xl">{title}</h1></div>
      </header>
      {!matched ? (
        <section className="mx-auto flex max-w-md flex-col items-center py-16 text-center">
          <span className="mb-6 grid h-16 w-16 place-items-center rounded-2xl bg-white/5 text-[var(--gold)]"><ShieldCheck className="h-8 w-8" aria-hidden /></span>
          <h2 className="font-display text-4xl">Your moments, just for you.</h2>
          <p className="mt-4 text-sm leading-relaxed text-white/70">This gallery shows each guest only photos matched to their selfie. Upload a clear selfie to find yours.</p>
          <Button className="mt-7 w-full" size="lg" onClick={() => setSelfie(true)} disabled={!available}><ScanFace className="h-5 w-5" aria-hidden /> Find my photos</Button>
          <p className="mt-4 text-xs leading-relaxed text-white/55">{available ? "Your selfie is used for matching and is not saved." : "Selfie search is temporarily unavailable. Please contact the studio or try again later."}</p>
        </section>
      ) : (
        <section className="py-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <div><h2 className="font-display text-3xl">Photos of you</h2><p className="mt-1 text-sm text-white/60">Only your selfie matches appear here.</p></div>
            <div className="flex flex-wrap gap-2">
              <Button variant="glass" size="sm" loading={busy} onClick={() => void loadMore(true)}><RefreshCw className="h-4 w-4" aria-hidden /> Refresh</Button>
              <Button variant="glass" size="sm" onClick={() => setSelfie(true)} disabled={!available}><ScanFace className="h-4 w-4" aria-hidden /> New selfie</Button>
            </div>
          </div>
          {error && <p role="alert" className="mb-4 text-sm text-rose-300">{error}</p>}
          {!photos.length && <p className="py-12 text-center text-white/60">No matching photos are available yet. Try refreshing a little later.</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((p, i) => <button key={p.id} type="button" onClick={() => setOpen(i)} className="overflow-hidden rounded-2xl bg-white/5" aria-label={`Open your photo ${i + 1}`}><img src={p.thumb_url} alt="" loading="lazy" className="aspect-[4/5] w-full object-cover" /></button>)}
          </div>
          {next && <Button variant="glass" className="mx-auto mt-6 flex" loading={busy} onClick={() => void loadMore()}><ArrowDown className="h-4 w-4" aria-hidden /> More photos</Button>}
        </section>
      )}
      <SelfieSheet eventId={eventId} open={selfie} onClose={() => setSelfie(false)} onFound={() => { setSelfie(false); router.refresh(); }} />
      {open !== null && <Lightbox photos={photos} index={open} onClose={() => setOpen(null)} onIndex={setOpen} eventId={eventId} allowDownload={allowDownload} shareText={title} photoUrl={(id) => `/d/${id}`} allowShare={false} />}
    </main>
  );
}
