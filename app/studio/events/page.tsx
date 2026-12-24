import type { Metadata } from "next";
import { EventsList, type EventCard } from "@/frontend/components/events/events-list";
import { StudioBanner } from "@/frontend/components/events/studio-banner";
import { requireCreatorPage, writeBlockReason } from "@/backend/auth/session";
import { planName } from "@/shared/billing";
import { normaliseBranding } from "@/shared/branding";
import { q } from "@/backend/database/query";
import { selfieOnlyReady } from "@/backend/auth/guest-access";

export const metadata: Metadata = { title: "Live events" };
export const dynamic = "force-dynamic";

export default async function EventsPage() {
  const { tenant } = await requireCreatorPage();
  const b = normaliseBranding(tenant.branding_config, tenant.name);
  const events = await q<EventCard>(
    `select e.id, e.title, e.event_slug, e.couple_names, e.event_date, e.venue_name, e.status, e.expires_at,
            e.total_photos, e.total_size_bytes, e.total_guest_views, e.created_at,
            (select ph.thumb_url from public.event_photos ph where ph.event_id = e.id order by ph.captured_at desc limit 1) as cover_url,
            (select count(*) from public.paired_devices d where d.event_id = e.id and d.status = 'paired'
                and d.last_seen_at > now() - interval '2 minutes')::int as cameras_online
       from public.live_events e where e.tenant_id = $1
      order by e.created_at desc`,
    [tenant.id],
  );
  const block = writeBlockReason(tenant) ?? (tenant.uploads_locked ? "Uploads are locked for your workspace. Contact support." : null);
  return (
    <>
      <StudioBanner
        name={tenant.name}
        logoUrl={b.logo_url ?? tenant.logo_url}
        bannerUrl={tenant.studio_banner_url ?? null}
        planLabel={planName(tenant.plan_slab_id)}
        className="mb-6"
      />
      <EventsList events={events} blockReason={block} selfieReady={selfieOnlyReady()} />
    </>
  );
}
