"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { forgetCached } from "@/backend/database/micro-cache";
import { z } from "zod";
import { HttpError, requireCreator, writeBlockReason } from "@/backend/auth/session";
import { requirePrivateGallerySetup, selfieOnlyReady } from "@/backend/auth/guest-access";
import { pairWaitingCamera } from "@/backend/camera/pair";
import { one, pgRaised, q, tx } from "@/backend/database/query";
import { applyPreset, type ExpiryChoice, type ExpiryPreset } from "@/shared/expiry";
import { kickIndexer } from "@/backend/photo-ai/indexer";
import { requireLiveEvents } from "@/backend/billing/plan-gates";
import { entitlements } from "@/shared/billing";
import { hashPassword } from "@/backend/auth/password";
import { rateLimit } from "@/backend/auth/rate-limit";
import { randomSecret, seal } from "@/backend/auth/secret-box";
import { eventPrefix, storage } from "@/backend/storage/storage";
import type { LiveEvent } from "@/shared/types";
import { slugify } from "@/shared/utils";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof HttpError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Please check the form." };
    console.error(e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const uuid = z.string().uuid();
const presetSchema = z.enum(["7d", "30d", "1y", "6m", "2y", "never"]);
const eventDate = z.string().refine((value) => {
  if (value === "") return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Enter a valid event date.").nullable().transform((value) => value || null);

/** "never" = No expiry (null). */
function expiryFor(choice: ExpiryChoice, current: string | null): Date | null {
  return choice === "never" ? null : applyPreset(choice as ExpiryPreset, current);
}

async function ownEvent(tenantId: string, id: string): Promise<LiveEvent> {
  const e = await one<LiveEvent>("select * from public.live_events where id = $1 and tenant_id = $2", [uuid.parse(id), tenantId]);
  if (!e) throw new HttpError(404, "Event not found.");
  return e;
}

const CreateEvent = z.object({
  title: z.string().trim().min(1, "Event name is required").max(160),
  couple_names: z.string().trim().max(160).optional().default(""),
  event_date: eventDate.optional(),
  venue_name: z.string().trim().max(160).optional().default(""),
  expiry: presetSchema,
  allow_full_res_download: z.boolean(),
  watermark_enabled: z.boolean(),
  watermark_downloads: z.boolean().default(true),
  // Left out: selfie-only where this server can match selfies, otherwise all photos.
  guest_selfie_only: z.boolean().optional(),
});
export type CreateEventInput = z.input<typeof CreateEvent>;

export async function createLiveEvent(input: CreateEventInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const block = writeBlockReason(tenant) ?? (tenant.uploads_locked ? "Uploads are locked for your workspace. Contact support." : null);
    if (block) throw new HttpError(402, block);
    requireLiveEvents(tenant);
    const parsed = CreateEvent.parse(input);
    const ent = entitlements(tenant.plan_slab_id);
    if (parsed.guest_selfie_only && !ent.selfieSearch) throw new HttpError(403, "Selfie search isn't part of your plan, so guests can't find photos by selfie.");
    const d = { ...parsed, guest_selfie_only: parsed.guest_selfie_only ?? (ent.selfieSearch && selfieOnlyReady()) };
    if (d.guest_selfie_only) requirePrivateGallerySetup();
    const expires = expiryFor(d.expiry, null);
    const password = randomSecret(10);
    const passwordHash = await hashPassword(password);
    const base = slugify(d.couple_names || d.title).slice(0, 60).replace(/-+$/, "") || "event";

    for (let attempt = 0; attempt < 6; attempt++) {
      // 10 hex characters: a gallery can't be found by guessing, only from its QR or link.
      const suffix = randomBytes(5).toString("hex");
      const slug = `${base}-${suffix}`.replace(/^-+/, "");
      const ftpUser = `ev-${randomBytes(4).toString("hex")}`;
      try {
        const maxEvents = ent.maxEvents;
        const row = await tx(async (t) => {
          // An event pass covers one event per term. The studio row is locked, so two tabs can't both take the last one.
          if (maxEvents !== null) {
            await t("select 1 from public.tenants where id = $1 for update", [tenant.id]);
            const [used] = await t<{ n: number }>(
              `select count(*)::int as n from public.live_events e, public.tenants s
                where s.id = $1 and e.tenant_id = s.id and e.created_at >= coalesce(s.subscription_start, '-infinity')`,
              [tenant.id],
            );
            if ((used?.n ?? 0) >= maxEvents)
              throw new HttpError(403, `Your event pass covers ${maxEvents} event${maxEvents === 1 ? "" : "s"}. Buy another pass or a yearly plan for more.`);
          }
          const [r] = await t<{ id: string }>(
          `insert into public.live_events (tenant_id, title, event_slug, couple_names, event_date, venue_name, expires_at,
             ftp_username, ftp_password_hash, ftp_password_encrypted, allow_full_res_download, watermark_enabled, watermark_downloads, guest_selfie_only,
             face_search)
           values ($1, $2, $3, $4, $5::date, $6, $7::timestamptz, $8, $9, $10, $11, $12, $13, $14, $15) returning id`,
          [
            tenant.id,
            d.title,
            slug,
            d.couple_names || null,
            d.event_date ?? null,
            d.venue_name || null,
            expires?.toISOString() ?? null,
            ftpUser,
            passwordHash,
            seal(password),
            d.allow_full_res_download,
            d.watermark_enabled,
            d.watermark_downloads,
            d.guest_selfie_only,
            ent.selfieSearch, // face search only on plans with selfie search
          ],
          );
          return r;
        });
        revalidatePath("/studio/events");
        return { id: row!.id };
      } catch (e) {
        if (!pgRaised(e, "duplicate key")) throw e;
      }
    }
    throw new HttpError(503, "Couldn't create the event. Please try again.");
  });
}

const UpdateEvent = z.object({
  title: z.string().trim().min(1, "Event name is required.").max(160).optional(),
  event_date: eventDate.optional(),
  couple_names: z.string().trim().max(160).nullable().optional(),
  venue_name: z.string().trim().max(160).nullable().optional(),
  allow_full_res_download: z.boolean().optional(),
  watermark_enabled: z.boolean().optional(),
  watermark_downloads: z.boolean().optional(),
  face_search: z.boolean().optional(),
  guest_selfie_only: z.boolean().optional(),
  status: z.enum(["active", "paused"]).optional(),
});
export type UpdateEventInput = z.input<typeof UpdateEvent>;

export async function updateLiveEvent(id: string, input: UpdateEventInput): Promise<ActionResult> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const ev = await ownEvent(tenant.id, id);
    const d = UpdateEvent.parse(input);
    if ((d.face_search || d.guest_selfie_only) && !entitlements(tenant.plan_slab_id).selfieSearch)
      throw new HttpError(403, "Selfie search isn't part of your plan. Add it with a plan that includes selfie search.");
    if (d.guest_selfie_only) requirePrivateGallerySetup();
    if ((d.guest_selfie_only ?? ev.guest_selfie_only) && !(d.face_search ?? ev.face_search))
      throw new HttpError(400, "Turn off selfie-only guest access before disabling face search.");
    await q(
      `update public.live_events set
         title = coalesce($2, title),
         couple_names = case when $3::boolean then $4 else couple_names end,
         venue_name = case when $5::boolean then $6 else venue_name end,
         allow_full_res_download = coalesce($7, allow_full_res_download),
         watermark_enabled = coalesce($8, watermark_enabled),
         status = coalesce($9::public.live_event_status, status),
         watermark_downloads = coalesce($10, watermark_downloads),
         face_search = coalesce($11, face_search),
         guest_selfie_only = coalesce($12, guest_selfie_only),
         event_date = case when $13::boolean then $14::date else event_date end
       where id = $1`,
      [
        ev.id,
        d.title ?? null,
        d.couple_names !== undefined,
        d.couple_names || null,
        d.venue_name !== undefined,
        d.venue_name || null,
        d.allow_full_res_download ?? null,
        d.watermark_enabled ?? null,
        d.status ?? null,
        d.watermark_downloads ?? null,
        d.face_search ?? null,
        d.guest_selfie_only ?? null,
        d.event_date !== undefined,
        d.event_date ?? null,
      ],
    );
    if (d.face_search !== undefined && d.face_search !== ev.face_search) {
      // Off: erase this event's face data now. On: find faces again in every photo.
      const r = await one<{ r: { avatar_keys: string[] } }>("select public.forget_event_faces($1, $2) as r", [ev.id, d.face_search]);
      const store = await storage();
      await Promise.all((r?.r.avatar_keys ?? []).map((k) => store.deleteObject(k).catch(() => undefined)));
      if (d.face_search) kickIndexer();
    }
    forgetCached(`ev:${ev.id}:`);
    revalidatePath(`/gallery/${ev.event_slug}`);
    revalidatePath(`/studio/events/${ev.id}`);
    revalidatePath("/studio/events");
    return undefined;
  });
}

export async function extendLiveEvent(id: string, preset: ExpiryChoice): Promise<ActionResult<{ expires_at: string | null }>> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const ev = await ownEvent(tenant.id, id);
    const next = expiryFor(presetSchema.parse(preset), ev.expires_at);
    await q(
      "update public.live_events set expires_at = $2::timestamptz, status = case when status = 'expired' then 'active' else status end where id = $1",
      [ev.id, next?.toISOString() ?? null],
    );
    revalidatePath(`/gallery/${ev.event_slug}`);
    revalidatePath(`/studio/events/${ev.id}`);
    revalidatePath("/studio/events");
    return { expires_at: next?.toISOString() ?? null };
  });
}

/** Deletes every photo of the event from storage and gives the space back. */
export async function deleteLiveEvent(id: string): Promise<ActionResult> {
  return run(async () => {
    const { tenant, profile } = await requireCreator();
    if (profile.role !== "creator_admin") throw new HttpError(403, "Only the studio owner can delete events.");
    const ev = await ownEvent(tenant.id, id);
    await q("update public.live_events set status = 'paused' where id = $1", [ev.id]); // stop new uploads first
    await (await storage()).deletePrefix(eventPrefix(tenant.id, ev.id));
    await q("delete from public.live_events where id = $1 and tenant_id = $2", [ev.id, tenant.id]); // trigger reclaims storage
    revalidatePath("/studio/events");
    return undefined;
  });
}

export async function deleteEventPhotos(eventId: string, photoIds: string[]): Promise<ActionResult<{ deleted: number }>> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const ev = await ownEvent(tenant.id, eventId);
    const ids = z.array(uuid).max(500).parse(photoIds);
    const store = await storage();
    // People in these photos: if a photo was someone's last, the database drops their group and we remove its face thumbnail.
    const people = await q<{ id: string; avatar_r2_key: string | null }>(
      `select distinct c.id, c.avatar_r2_key from public.detected_faces f join public.person_clusters c on c.id = f.person_cluster_id
        where f.event_id = $1 and f.photo_id = any($2::uuid[])`,
      [ev.id, `{${ids.join(",")}}`],
    );
    let deleted = 0;
    for (const pid of ids) {
      const owned = await one<{ id: string }>("select id from public.event_photos where id = $1 and event_id = $2", [pid, ev.id]);
      if (!owned) continue;
      const r = await one<{ r: { full: string; thumb: string } }>("select public.delete_event_photo_and_reclaim($1, $2) as r", [pid, tenant.id]);
      if (r) {
        await Promise.allSettled([store.deleteObject(r.r.full), store.deleteObject(r.r.thumb)]);
        deleted++;
      }
    }
    if (people.length) {
      const left = new Set((await q<{ id: string }>("select id from public.person_clusters where id = any($1::uuid[])", [`{${people.map((p) => p.id).join(",")}}`])).map((p) => p.id));
      await Promise.allSettled(people.filter((p) => !left.has(p.id) && p.avatar_r2_key).map((p) => store.deleteObject(p.avatar_r2_key!)));
    }
    forgetCached(`ev:${ev.id}:`);
    revalidatePath(`/gallery/${ev.event_slug}`);
    revalidatePath(`/studio/events/${ev.id}`);
    return { deleted };
  });
}

/** "Sort with AI" for photos uploaded "as they are": queue them for the face and quality scan. */
export async function sortEventWithAi(eventId: string): Promise<ActionResult<{ queued: number }>> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const ev = await ownEvent(tenant.id, eventId);
    const ent = entitlements(tenant.plan_slab_id);
    if (!ent.aiSort && !ent.selfieSearch) throw new HttpError(403, "AI Sort isn't part of your plan.");
    const rows = await q<{ id: string }>("update public.event_photos set index_status = 'pending' where event_id = $1 and index_status = 'skipped' returning id", [ev.id]);
    if (rows.length) kickIndexer();
    revalidatePath(`/studio/events/${ev.id}`);
    return { queued: rows.length };
  });
}

export async function disconnectCamera(eventId: string, deviceId: string): Promise<ActionResult> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const ev = await ownEvent(tenant.id, eventId);
    await q(
      "update public.paired_devices set status = 'revoked', access_token_hash = null where id = $1 and event_id = $2 and tenant_id = $3",
      [uuid.parse(deviceId), ev.id, tenant.id],
    );
    revalidatePath(`/gallery/${ev.event_slug}`);
    revalidatePath(`/studio/events/${ev.id}`);
    return undefined;
  });
}

/** Approves a camera showing a 6-digit code (same as POST /api/device/pair, for the studio UI). */
export async function pairCamera(eventId: string, userCode: string, label: string): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const ev = await ownEvent(tenant.id, eventId);
    if (!(await rateLimit(`pair:${tenant.id}`, 20, 10 * 60_000))) throw new HttpError(429, "Too many codes tried. Wait a few minutes.");
    const code = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code shown on the camera app.").parse(userCode);
    const name = z.string().trim().max(60).parse(label);
    const d = await pairWaitingCamera(tenant.id, ev.id, code, name);
    revalidatePath(`/gallery/${ev.event_slug}`);
    revalidatePath(`/studio/events/${ev.id}`);
    return { id: d.id };
  });
}
