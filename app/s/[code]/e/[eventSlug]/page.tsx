import { notFound, redirect } from "next/navigation";
import { one } from "@/backend/database/query";

export const dynamic = "force-dynamic";

/**
 * Studio-scoped QR link: /s/<studioSlug>/e/<eventSlug> → the event's guest gallery.
 * (Shares the /s/<code> segment with photo-share links; here it holds the studio's slug.)
 * The event must belong to that studio, so one studio's link can't open another's gallery.
 */
export default async function StudioEventLink({ params }: { params: Promise<{ code: string; eventSlug: string }> }) {
  const { code: studioSlug, eventSlug } = await params;
  if (!/^[a-z0-9-]{3,48}$/.test(studioSlug) || !/^[a-z0-9-]{3,80}$/.test(eventSlug)) notFound();
  const hit = await one<{ ok: boolean }>(
    `select true as ok from public.live_events e join public.tenants t on t.id = e.tenant_id
      where e.event_slug = $1 and t.slug = $2`,
    [eventSlug, studioSlug],
  );
  if (!hit) notFound();
  redirect(`/gallery/${eventSlug}`);
}
