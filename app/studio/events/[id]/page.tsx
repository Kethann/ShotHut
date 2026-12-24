import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventConsole, type DownloadRow } from "@/frontend/components/events/event-console";
import { requireCreatorPage, writeBlockReason } from "@/backend/auth/session";
import { one, q } from "@/backend/database/query";
import { isUuid } from "@/backend/events/live";
import type { LiveEvent } from "@/shared/types";
import { cameraLimit } from "@/shared/billing";
import { deviceStats } from "@/backend/events/view-devices";
import { selfieOnlyReady } from "@/backend/auth/guest-access";

export const metadata: Metadata = { title: "Live event" };
export const dynamic = "force-dynamic";

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ show?: string }> }) {
  const { tenant, profile } = await requireCreatorPage();
  const { id } = await params;
  const { show } = await searchParams;
  if (!isUuid(id)) notFound();
  const ev = await one<LiveEvent>("select * from public.live_events where id = $1 and tenant_id = $2", [id, tenant.id]);
  if (!ev) notFound();
  const limit = Math.floor(Math.min(Math.max(Number(show) || 120, 120), 2000));
  const [photos, devices, downloads, viewDevices, liveCameras, savedCameras, unsorted] = await Promise.all([
    q<{ id: string; thumb_url: string; original_filename: string | null; captured_at: string; device_id: string | null; download_count: number }>(
      `select id, thumb_url, original_filename, captured_at, device_id, download_count from public.event_photos
        where event_id = $1 order by captured_at desc, id desc limit $2`,
      [ev.id, limit],
    ),
    q<{ id: string; camera_label: string | null; last_seen_at: string | null; last_upload_at: string | null; created_at: string; uploads: number }>(
      `select d.id, d.camera_label, d.last_seen_at, d.last_upload_at, d.created_at,
              (select count(*) from public.event_photos ph where ph.device_id = d.id)::int as uploads
         from public.paired_devices d where d.event_id = $1 and d.status = 'paired' and (d.sync_expires_at is null or d.sync_expires_at > now()) order by d.created_at`,
      [ev.id],
    ),
    q<DownloadRow>(
      `select d.id, d.kind, d.photo_count, d.created_at, ph.thumb_url
         from public.photo_downloads d left join public.event_photos ph on ph.id = d.photo_id
        where d.event_id = $1 order by d.created_at desc limit 50`,
      [ev.id],
    ),
    deviceStats("event", ev.id, tenant.id),
    // Cameras live now: the plan's limit counts these (a sync past its 48 hours is already over).
    one<{ n: number }>(
      "select count(*)::int as n from public.paired_devices where event_id = $1 and status = 'paired' and (sync_expires_at is null or sync_expires_at > now())",
      [ev.id],
    ),
    q<{ id: string; model_id: string; label: string }>("select id, model_id, label from public.studio_cameras where tenant_id = $1 order by created_at", [tenant.id]),
    // Uploaded "as they are": offered "Sort with AI" later.
    one<{ n: number }>("select count(*)::int as n from public.event_photos where event_id = $1 and index_status = 'skipped'", [ev.id]),
  ]);

  const site = tenant.custom_domain ? `https://${tenant.custom_domain}` : (process.env.NEXT_PUBLIC_SITE_URL ?? null);

  return (
    <EventConsole
      event={{
        id: ev.id,
        title: ev.title,
        event_slug: ev.event_slug,
        couple_names: ev.couple_names,
        event_date: ev.event_date,
        venue_name: ev.venue_name,
        status: ev.status,
        expires_at: ev.expires_at,
        allow_full_res_download: ev.allow_full_res_download,
        face_search: ev.face_search,
        guest_selfie_only: ev.guest_selfie_only,
        watermark_enabled: ev.watermark_enabled,
        watermark_downloads: ev.watermark_downloads,
        total_downloads: ev.total_downloads,
        total_photos: ev.total_photos,
        total_size_bytes: ev.total_size_bytes,
        total_guest_views: ev.total_guest_views,
      }}
      photos={photos}
      hasMore={ev.total_photos > photos.length}
      shown={limit}
      devices={devices}
      publicBase={site}
      storage={{ used: tenant.storage_used_bytes, limit: tenant.storage_limit_bytes }}
      downloads={downloads}
      viewDevices={viewDevices}
      cameras={{ live: liveCameras?.n ?? 0, limit: cameraLimit(tenant.plan_slab_id), saved: savedCameras }}
      isOwner={profile.role === "creator_admin"}
      unsorted={unsorted?.n ?? 0}
      selfieReady={selfieOnlyReady()}
      blockReason={writeBlockReason(tenant) ?? (tenant.uploads_locked ? "Uploads are locked for your workspace. Contact support." : null)}
    />
  );
}
