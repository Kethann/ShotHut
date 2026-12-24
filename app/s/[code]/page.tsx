import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { Download, Images } from "lucide-react";
import { DownloadAllButton } from "@/frontend/components/gallery/download-all-button";
import { StudioFrame, UnavailablePage } from "@/frontend/components/gallery/studio-frame";
import { one } from "@/backend/database/query";
import { eventStudioById, photosByIds } from "@/backend/storage/photo-download";

export const dynamic = "force-dynamic";

const load = cache(async (code: string) => {
  if (!/^[a-z0-9]{8}$/.test(code)) return null;
  const share = await one<{ event_id: string; photo_ids: string[] }>("select event_id, photo_ids from public.photo_shares where code = $1", [code]);
  if (!share) return null;
  const studio = await eventStudioById(share.event_id);
  if (!studio) return null;
  if (studio.guest_selfie_only) redirect(`/gallery/${studio.event_slug}`);
  return { code, studio, photos: studio.is_public ? await photosByIds(share.event_id, share.photo_ids) : [] };
});

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const d = await load((await params).code);
  return { title: d ? `${d.photos.length} photos · ${d.studio.studio_name}` : "Photos", robots: { index: false } };
}

/** Opened by scanning a selection QR: the chosen photos, download one or all, studio branding + website. */
export default async function SharePage({ params }: { params: Promise<{ code: string }> }) {
  const d = await load((await params).code);
  if (!d) notFound();
  const { studio, photos } = d;
  if (!studio.is_public) return <UnavailablePage studio={studio} text="This gallery isn't available right now. Please contact the studio." />;
  if (!photos.length) return <UnavailablePage studio={studio} text="These photos are no longer available." />;
  const full = studio.allow_full_res_download;
  return (
    <StudioFrame studio={studio}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="text-xl font-extrabold sm:text-2xl">{studio.couple_names || studio.event_title}</h1>
          <p className="text-sm text-white/55">
            {photos.length} photo{photos.length === 1 ? "" : "s"} picked for you
          </p>
        </div>
        {full && photos.length > 1 ? (
          <DownloadAllButton eventId={studio.event_id} photoIds={photos.map((p) => p.id)} />
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {photos.map((p) => (
          <div key={p.id} className="relative overflow-hidden rounded-2xl bg-white/5">
            <img src={p.thumb_url} alt="" loading="lazy" decoding="async" className="aspect-square h-full w-full object-cover" />
            <a
              href={full ? `/api/events/${studio.event_id}/photos/${p.id}/download` : p.thumb_url}
              download={full ? undefined : ""}
              className="absolute bottom-2 right-2 flex h-10 items-center gap-1.5 rounded-full bg-black/60 px-3 text-sm font-semibold backdrop-blur"
              aria-label="Download photo"
            >
              <Download className="h-4 w-4" /> {full ? "HD" : "Save"}
            </a>
          </div>
        ))}
      </div>
      <a href={`/gallery/${studio.event_slug}`} className="glass mx-auto mt-5 flex h-12 max-w-md items-center justify-center gap-2 rounded-2xl font-semibold">
        <Images className="h-4 w-4" /> See all event photos
      </a>
    </StudioFrame>
  );
}
