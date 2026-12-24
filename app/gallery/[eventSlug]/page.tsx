import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Clock3, PauseCircle } from "lucide-react";
import { PrivateGallery } from "@/frontend/components/gallery/private-gallery";
import { guestMatch } from "@/backend/auth/guest-access";
import { GalleryView } from "@/frontend/components/gallery/gallery-view";
import { brandStyle, normaliseBranding, themeClass } from "@/shared/branding";
import { one, q } from "@/backend/database/query";
import { eventPhotosPage, publicEventBySlug } from "@/backend/events/live";
import { facesAvailable } from "@/backend/photo-ai/faces";
import { syncPlanCatalog } from "@/backend/billing/plans";
import { platformHome, studioPublicBase } from "@/backend/events/public-url";
import { entitlements } from "@/shared/billing";
import { cn, formatDate, normaliseWhatsapp } from "@/shared/utils";

export const dynamic = "force-dynamic";

const load = cache(async (slug: string) => {
  if (!/^[a-z0-9-]{3,80}$/.test(slug)) return null;
  const ev = await publicEventBySlug(slug);
  if (!ev) return null;
  const t = await one<{ slug: string; name: string; status: string; plan_slab_id: string | null; custom_domain: string | null; logo_url: string | null; whatsapp_number: string | null; instagram_handle: string | null; branding_config: Record<string, unknown> | null }>(
    "select slug, name, status, plan_slab_id, custom_domain, logo_url, whatsapp_number, instagram_handle, branding_config from public.tenants where id = $1",
    [ev.tenant_id],
  );
  if (!t) return null;
  const branding = normaliseBranding({ ...(t.branding_config ?? {}), logo_url: (t.branding_config?.logo_url as string | null | undefined) ?? t.logo_url }, t.name);
  await syncPlanCatalog();
  return { ev, customDomain: t.custom_domain, madeWith: entitlements(t.plan_slab_id).whiteLabelPwa ? null : platformHome(), studio: { slug: t.slug, name: t.name, whatsapp: t.whatsapp_number, instagram: t.instagram_handle, branding } };
});

export async function generateMetadata({ params }: { params: Promise<{ eventSlug: string }> }): Promise<Metadata> {
  const data = await load((await params).eventSlug);
  if (!data) return { title: "Gallery" };
  const title = data.ev.couple_names || data.ev.title;
  return {
    title: `${title} · Live photos`,
    description: `Live photos by ${data.studio.name}`,
    robots: { index: false, follow: false },
    // "Add to Home Screen" installs the studio's app, opening straight into this gallery.
    manifest: `/api/manifest/${data.studio.slug}?start=${encodeURIComponent(`/gallery/${data.ev.event_slug}`)}`,
    openGraph: { title: `${title} · Live photos`, description: `Every photo, as it's taken — by ${data.studio.name}` },
  };
}

export default async function GalleryPage({ params }: { params: Promise<{ eventSlug: string }> }) {
  const data = await load((await params).eventSlug);
  if (!data) notFound();
  const { ev, studio } = data;
  const b = studio.branding;
  const wrap = cn(themeClass(b.theme_preset), "app-bg min-h-dvh text-white");

  if (!ev.is_public) {
    const paused = ev.status === "paused";
    const wa = studio.whatsapp ? `https://wa.me/${normaliseWhatsapp(studio.whatsapp)}` : null;
    return (
      <div className={cn(wrap, "flex flex-col items-center justify-center px-6 text-center")} style={brandStyle(b)}>
        {b.logo_url ? (
          <img src={b.logo_url} alt="" className="h-20 w-20 rounded-3xl object-cover" />
        ) : (
          <div className="bg-brand-gradient text-on-brand grid h-20 w-20 place-items-center rounded-3xl text-3xl font-extrabold">{studio.name.slice(0, 1)}</div>
        )}
        <p className="mt-4 text-sm font-semibold text-white/60">{studio.name}</p>
        <h1 className="mt-1 font-display text-4xl italic leading-tight">{ev.couple_names || ev.title}</h1>
        <div className="glass mt-6 inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold">
          {paused ? <PauseCircle className="h-4 w-4 text-[var(--brand)]" /> : <Clock3 className="h-4 w-4 text-[var(--brand)]" />}
          {paused ? "Gallery paused" : ev.expires_at ? `Gallery ended ${formatDate(ev.expires_at)}` : "Gallery not available"}
        </div>
        <p className="mt-5 max-w-xs text-[15px] text-white/60">
          {paused ? "The photographer has paused this gallery for a moment. Check back soon." : "The photos are safe with the studio. Ask them to switch the gallery back on."}
        </p>
        {wa ? (
          <a href={wa} target="_blank" rel="noopener" className="bg-brand-gradient text-on-brand mt-8 flex h-14 w-full max-w-sm items-center justify-center rounded-2xl text-base font-semibold">
            Message {studio.name}
          </a>
        ) : null}
      </div>
    );
  }

  const personId = ev.guest_selfie_only ? await guestMatch(ev.id) : null;
  if (ev.guest_selfie_only) {
    const first = personId ? await eventPhotosPage(ev.id, ev.allow_full_res_download, null, 24, personId) : { photos: [], next: null };
    return <div className={wrap} style={brandStyle(b)}><PrivateGallery key={`${ev.id}:${personId ?? "locked"}`} eventId={ev.id} event={{ title: ev.title, couple_names: ev.couple_names, event_date: ev.event_date, venue_name: ev.venue_name }} studioName={studio.name} logo={b.logo_url} madeWith={data.madeWith} available={ev.face_search && facesAvailable()} matched={!!personId} allowDownload={ev.allow_full_res_download} initial={first} /></div>;
  }

  const [first] = await Promise.all([
    eventPhotosPage(ev.id, ev.allow_full_res_download, null),
    q("select public.increment_event_views($1)", [ev.id]).catch(() => undefined),
  ]);

  return (
    <div className={wrap} style={brandStyle(b)}>
      <GalleryView
        event={{
          id: ev.id,
          slug: ev.event_slug,
          title: ev.title,
          couple_names: ev.couple_names,
          event_date: ev.event_date,
          venue_name: ev.venue_name,
          total_photos: ev.total_photos,
          allow_download: ev.allow_full_res_download,
          face_search: ev.face_search && facesAvailable(),
        }}
        studio={{ name: studio.name, logo_url: b.logo_url, whatsapp: studio.whatsapp, instagram: studio.instagram }}
        initial={first}
        publicBase={await studioPublicBase(data.customDomain)}
        madeWith={data.madeWith}
      />
    </div>
  );
}
