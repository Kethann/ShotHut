import "server-only";
import { one, q } from "@/backend/database/query";
import { entitlements } from "@/shared/billing";
import { normaliseBranding } from "@/shared/branding";
import { syncPlanCatalog } from "@/backend/billing/plans";
import { storage } from "@/backend/storage/storage";
import { watermarkPhoto, type StudioMark } from "@/backend/watermark/watermark";
import type { BrandingConfig } from "@/shared/types";

export interface DownloadablePhoto {
  id: string;
  event_id: string;
  full_res_r2_key: string;
  thumb_url: string;
  original_filename: string | null;
  width: number;
  height: number;
  captured_at: string;
}

export interface EventStudio {
  event_id: string;
  event_slug: string;
  event_title: string;
  couple_names: string | null;
  guest_selfie_only: boolean;
  allow_full_res_download: boolean;
  watermark_downloads: boolean;
  is_public: boolean;
  tenant_id: string;
  studio_name: string;
  custom_domain: string | null;
  whatsapp_number: string | null;
  instagram_handle: string | null;
  website_url: string | null;
  branding: BrandingConfig;
  /** Signature studios run white-label: no ShotHut credit on their pages. */
  white_label: boolean;
}

type RawEventStudio = Omit<EventStudio, "branding" | "white_label"> & { plan_slab_id: string | null; branding_config: Partial<BrandingConfig> | null; logo_url: string | null };

const EVENT_STUDIO_SQL = `
  select e.id as event_id, e.event_slug, e.title as event_title, e.couple_names, e.allow_full_res_download, e.watermark_downloads, e.guest_selfie_only,
         public.live_event_is_public(e.id) as is_public,
         t.id as tenant_id, t.name as studio_name, t.custom_domain, t.whatsapp_number, t.instagram_handle, t.website_url,
         t.branding_config, t.logo_url, t.plan_slab_id
    from public.live_events e join public.tenants t on t.id = e.tenant_id`;

function shape(r: RawEventStudio | null): EventStudio | null {
  if (!r) return null;
  const { branding_config, logo_url, plan_slab_id, ...rest } = r;
  return { ...rest, white_label: entitlements(plan_slab_id).whiteLabelPwa, branding: normaliseBranding({ ...(branding_config ?? {}), logo_url: branding_config?.logo_url ?? logo_url }, r.studio_name) };
}

export async function eventStudioById(eventId: string) {
  await syncPlanCatalog();
  const row = await one<RawEventStudio>(`${EVENT_STUDIO_SQL} where e.id = $1`, [eventId]);
  await syncPlanCatalog(row?.plan_slab_id);
  return shape(row);
}

export async function photoWithStudio(photoId: string) {
  const photo = await one<DownloadablePhoto>(
    "select id, event_id, full_res_r2_key, thumb_url, original_filename, width, height, captured_at from public.event_photos where id = $1",
    [photoId],
  );
  if (!photo) return null;
  const studio = await eventStudioById(photo.event_id);
  return studio ? { photo, studio } : null;
}

export async function photosByIds(eventId: string, ids: string[]) {
  if (!ids.length) return [];
  return q<DownloadablePhoto>(
    `select id, event_id, full_res_r2_key, thumb_url, original_filename, width, height, captured_at
       from public.event_photos where event_id = $1 and id = any($2::uuid[])
      order by captured_at desc, id desc`,
    [eventId, `{${ids.join(",")}}`],
  );
}

export function studioMark(s: EventStudio): StudioMark {
  return { name: s.studio_name, website: s.website_url ?? (s.custom_domain ? `https://${s.custom_domain}` : null), logoUrl: s.branding.logo_url };
}

export function downloadName(p: DownloadablePhoto, s: EventStudio, watermarked: boolean): string {
  const base = (p.original_filename?.replace(/\.[^.]+$/, "") || `${s.event_slug}-${p.id.slice(0, 8)}`).replace(/[^\w.\- ]+/g, "_").slice(0, 80);
  const ext = watermarked ? "jpg" : (p.full_res_r2_key.split(".").pop() ?? "jpg");
  return `${base}.${ext}`;
}

/** Full-resolution bytes for a guest download: watermarked with the studio's mark when the event asks for it. */
export async function downloadBytes(p: DownloadablePhoto, s: EventStudio): Promise<Buffer | null> {
  const original = await (await storage()).getObject(p.full_res_r2_key);
  if (!original) return null;
  return s.watermark_downloads ? watermarkPhoto(original, studioMark(s)) : original;
}
