import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { Download, Images } from "lucide-react";
import { StudioFrame, UnavailablePage } from "@/frontend/components/gallery/studio-frame";
import { isUuid } from "@/backend/events/live";
import { photoWithStudio } from "@/backend/storage/photo-download";

export const dynamic = "force-dynamic";

const load = cache(async (id: string) => (isUuid(id) ? photoWithStudio(id) : null));

export async function generateMetadata({ params }: { params: Promise<{ photoId: string }> }): Promise<Metadata> {
  const f = await load((await params).photoId);
  return { title: f ? `Photo · ${f.studio.studio_name}` : "Photo", robots: { index: false } };
}

/** Opened by scanning a single photo's QR: one photo, one big download button, studio branding. */
export default async function PhotoPage({ params }: { params: Promise<{ photoId: string }> }) {
  const f = await load((await params).photoId);
  if (!f) notFound();
  const { photo, studio } = f;
  if (studio.guest_selfie_only) redirect(`/gallery/${studio.event_slug}`);
  if (!studio.is_public) return <UnavailablePage studio={studio} text="This gallery isn't available right now. Please contact the studio." />;
  return (
    <StudioFrame studio={studio}>
      <h1 className="mb-3 px-1 text-xl font-extrabold">{studio.couple_names || studio.event_title}</h1>
      <div className="overflow-hidden rounded-3xl bg-black/40">
        <img src={photo.thumb_url} alt="" className="mx-auto max-h-[70dvh] w-auto object-contain" />
      </div>
      <div className="mx-auto mt-4 grid max-w-md gap-2">
        {studio.allow_full_res_download ? (
          <a href={`/api/events/${studio.event_id}/photos/${photo.id}/download`} className="bg-brand-gradient text-on-brand flex h-14 items-center justify-center gap-2 rounded-2xl text-base font-semibold">
            <Download className="h-5 w-5" /> Download Full HD
          </a>
        ) : (
          <a href={photo.thumb_url} download className="bg-brand-gradient text-on-brand flex h-14 items-center justify-center gap-2 rounded-2xl text-base font-semibold">
            <Download className="h-5 w-5" /> Save photo
          </a>
        )}
        <a href={`/gallery/${studio.event_slug}`} className="glass flex h-12 items-center justify-center gap-2 rounded-2xl font-semibold">
          <Images className="h-4 w-4" /> See all event photos
        </a>
      </div>
    </StudioFrame>
  );
}
