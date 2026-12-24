"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { HttpError, requireCreator, writeBlockReason } from "@/backend/auth/session";
import { fillTemplate } from "@/shared/branding";
import { asUser, one, pgRaised, q } from "@/backend/database/query";
import { applyPreset, MAX_EXPIRY_YEARS, type ExpiryChoice, type ExpiryPreset } from "@/shared/expiry";
import { requireArAlbumSlot } from "@/backend/billing/plan-gates";
import { storage, tenantProjectPrefix } from "@/backend/storage/storage";
import { assertPublicHttpsUrl } from "@/backend/events/public-endpoint";
import { seal } from "@/backend/auth/secret-box";
import { formatDate, normaliseWhatsapp } from "@/shared/utils";
import type { MediaAsset, Project, SceneConfig } from "@/shared/types";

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
const optionalText = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

const ProjectDetails = z.object({
  title: z.string().trim().min(1, "Album title is required").max(160),
  client_name: optionalText(120),
  client_whatsapp: optionalText(30),
  event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")).transform((v) => v || null),
  sub_client_name: optionalText(120),
  project_type: z.enum(["wedding_album", "commercial_print", "vr_360_tour"]).default("wedding_album"),
  // Required for new albums (no lifetime). Null is only accepted to leave an older no-end-date album as it is.
  expires_at: z.string().datetime({ offset: true }).nullable(),
  auto_whatsapp_remind: z.boolean().default(true),
});
export type ProjectDetailsInput = z.input<typeof ProjectDetails>;

async function ownProject(tenantId: string, id: string): Promise<Project> {
  const p = await one<Project>("select * from public.projects where id = $1 and tenant_id = $2", [uuid.parse(id), tenantId]);
  if (!p) throw new HttpError(404, "Album not found.");
  return p;
}

// ---------- Albums ----------
export async function createProject(input: ProjectDetailsInput): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const block = writeBlockReason(tenant) ?? (tenant.uploads_locked ? "New albums are locked for your workspace. Contact support." : null);
    if (block) throw new HttpError(402, block);
    await requireArAlbumSlot(tenant);
    const d = ProjectDetails.parse(input);
    checkExpiry(d.expires_at);
    const row = await one<{ id: string }>(
      `insert into public.projects (tenant_id, title, client_name, client_whatsapp, event_date, sub_client_name, project_type, expires_at, auto_whatsapp_remind)
       values ($1, $2, $3, $4, $5::date, $6, $7::public.project_type, $8::timestamptz, $9) returning id`,
      [tenant.id, d.title, d.client_name, d.client_whatsapp, d.event_date, tenant.feature_flags.enable_sub_clients ? d.sub_client_name : null, d.project_type, d.expires_at, d.auto_whatsapp_remind],
    );
    revalidatePath("/studio");
    return { id: row!.id };
  });
}

export async function updateProjectDetails(id: string, input: ProjectDetailsInput): Promise<ActionResult> {
  return run(async () => {
    const { tenant, userId } = await requireCreator();
    const p = await ownProject(tenant.id, id);
    const d = ProjectDetails.parse(input);
    const before = p.expires_at ? new Date(p.expires_at).getTime() : null;
    const after = d.expires_at ? new Date(d.expires_at).getTime() : null;
    if (before !== after) checkExpiry(d.expires_at);
    // Save details and the audited expiry change together: failures must not save half the form.
    await asUser(userId, async (query) => {
      await query(
        `update public.projects set title = $2, client_name = $3, client_whatsapp = $4, event_date = $5::date,
           sub_client_name = $6, auto_whatsapp_remind = $7 where id = $1`,
        [p.id, d.title, d.client_name, d.client_whatsapp, d.event_date, d.sub_client_name, d.auto_whatsapp_remind],
      );
      if (before !== after) await query("select id from public.extend_project_expiry($1::uuid, $2::timestamptz)", [p.id, d.expires_at]);
    });
    revalidatePath(`/studio/projects/${p.id}`);
    return undefined;
  });
}

/** Every album needs an end date in the future, at most MAX_EXPIRY_YEARS ahead. */
/** null = No expiry. A date must be in the future and within the hand-picked limit. */
function checkExpiry(expiresAt: string | null) {
  if (!expiresAt) return;
  const t = new Date(expiresAt).getTime();
  if (t <= Date.now()) throw new HttpError(400, "Expiry must be in the future.");
  if (t > Date.now() + MAX_EXPIRY_YEARS * 366 * 86_400_000) throw new HttpError(400, `Expiry can be at most ${MAX_EXPIRY_YEARS} years ahead. Renew later to extend.`);
}

async function setExpiryInternal(projectId: string, expiresAt: string | null) {
  const { userId } = await requireCreator();
  try {
    await asUser(userId, (t) => t("select id from public.extend_project_expiry($1::uuid, $2::timestamptz)", [projectId, expiresAt]));
  } catch (e) {
    if (pgRaised(e, "EXPIRY_IN_PAST")) throw new HttpError(400, "Expiry must be in the future.");
    if (pgRaised(e, "NOT_YOUR_PROJECT") || pgRaised(e, "PROJECT_NOT_FOUND")) throw new HttpError(404, "Album not found.");
    throw e;
  }
}

/** Renew / extend from the dashboard popup or album card. */
export async function extendProjectExpiry(id: string, preset: ExpiryChoice): Promise<ActionResult<{ expires_at: string | null }>> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const p = await ownProject(tenant.id, id);
    const choice = z.enum(["6m", "1y", "2y", "7d", "30d", "never"]).parse(preset);
    const next = choice === "never" ? null : applyPreset(choice as ExpiryPreset, p.expires_at);
    await setExpiryInternal(p.id, next?.toISOString() ?? null);
    revalidatePath("/studio");
    return { expires_at: next?.toISOString() ?? null };
  });
}

/** Builds the pre-filled wa.me link from the studio template and logs the reminder. */
export async function whatsappReminder(id: string): Promise<ActionResult<{ url: string }>> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const p = await ownProject(tenant.id, id);
    if (!p.client_whatsapp) throw new HttpError(400, "Add the client's WhatsApp number to this album first.");
    const text = fillTemplate(tenant.whatsapp_reminder_template, {
      client_name: p.client_name ?? "there",
      album_title: p.title,
      studio_name: tenant.name,
      expiry_date: p.expires_at ? formatDate(p.expires_at) : "—",
    });
    await q("update public.projects set last_reminded_at = now() where id = $1", [p.id]);
    revalidatePath("/studio");
    return { url: `https://wa.me/${normaliseWhatsapp(p.client_whatsapp)}?text=${encodeURIComponent(text)}` };
  });
}

/** Deletes every file of the album and gives the storage back. */
export async function deleteProject(id: string): Promise<ActionResult> {
  return run(async () => {
    const { tenant, profile } = await requireCreator();
    if (profile.role !== "creator_admin") throw new HttpError(403, "Only the studio owner can delete albums.");
    const p = await ownProject(tenant.id, id);
    await (await storage()).deletePrefix(tenantProjectPrefix(tenant.id, p.id));
    // Row delete cascades media_assets; the trigger returns total_size_bytes to the tenant.
    await q("delete from public.projects where id = $1 and tenant_id = $2", [p.id, tenant.id]);
    revalidatePath("/studio");
    return undefined;
  });
}

// ---------- Scene editing ----------
const SceneInput = z.object({
  targets: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        label: z.string().max(120),
        crop_asset_id: uuid,
        width: z.number().int().positive().max(20000),
        height: z.number().int().positive().max(20000),
        trackability: z.number().int().min(1).max(5),
        video_asset_id: uuid.nullable(),
        effect: z.enum(["none", "petals", "bokeh", "gold_dust"]),
        feather: z.number().min(0).max(0.25),
      }),
    )
    .max(200),
  ctas: z
    .array(z.object({ id: z.string().min(1).max(40), kind: z.enum(["whatsapp", "order", "call", "website", "instagram"]), label: z.string().trim().min(1).max(40), value: z.string().trim().min(1).max(300) }))
    .max(4),
  panorama_asset_id: uuid.nullable().optional(),
});
export type SceneInputT = z.input<typeof SceneInput>;

/** Saves the editor state. Media URLs are always rebuilt from this album's own asset records. */
export async function saveScene(id: string, input: SceneInputT, opts: { targetsChanged: boolean }): Promise<ActionResult<SceneConfig>> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const p = await ownProject(tenant.id, id);
    const s = SceneInput.parse(input);
    const assets = await q<MediaAsset>("select * from public.media_assets where project_id = $1 and tenant_id = $2", [p.id, tenant.id]);
    const byId = new Map(assets.map((a) => [a.id, a]));

    const targets = s.targets.map((t) => {
      const crop = byId.get(t.crop_asset_id);
      if (!crop || crop.asset_type !== "target_crop") throw new HttpError(400, "A photo is missing. Please re-upload it.");
      const video = t.video_asset_id ? byId.get(t.video_asset_id) : undefined;
      if (t.video_asset_id && (!video || video.asset_type !== "video_mp4")) throw new HttpError(400, "A video is missing. Please re-attach it.");
      return {
        ...t,
        crop_url: crop.public_url,
        video_url: video?.public_url ?? null,
        poster_url: crop.public_url,
        effect: tenant.feature_flags.enable_3d_shaders ? t.effect : "none",
      };
    });
    const pano = s.panorama_asset_id ? byId.get(s.panorama_asset_id) : undefined;
    // Live swap: mirror video/effect/label edits into the published snapshot (same .mind order).
    const byTarget = new Map(targets.map((t) => [t.id, t]));
    const published = p.scene_config.published_targets?.map((old) => {
      const cur = byTarget.get(old.id);
      const videoId = cur ? cur.video_asset_id : old.video_asset_id;
      const video = videoId ? byId.get(videoId) : undefined;
      return {
        ...old,
        label: cur?.label ?? old.label,
        effect: cur?.effect ?? old.effect,
        feather: cur?.feather ?? old.feather,
        video_asset_id: video ? video.id : null,
        video_url: video?.public_url ?? null,
      };
    });
    const scene: SceneConfig = {
      version: 1,
      targets,
      ...(published ? { published_targets: published } : {}),
      ctas: s.ctas,
      needs_compile: opts.targetsChanged ? true : (p.scene_config.needs_compile ?? false),
      panorama_asset_id: pano?.id ?? null,
      panorama_url: pano?.asset_type === "vr_360_panorama" ? pano.public_url : null,
    };
    await q("update public.projects set scene_config = $2::jsonb where id = $1", [p.id, JSON.stringify(scene)]);
    return scene;
  });
}

/** Points the album at a freshly compiled .mind + ViT index, reclaims the old bundle, and goes live. */
export async function publishProject(id: string, mindAssetId: string | null, vitAssetId: string | null): Promise<ActionResult<{ url: string }>> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const p = await ownProject(tenant.id, id);
    const assets = await q<MediaAsset>("select * from public.media_assets where project_id = $1 and tenant_id = $2", [p.id, tenant.id]);
    const mind = mindAssetId ? assets.find((a) => a.id === mindAssetId && a.asset_type === "mind_bundle") : undefined;
    const vit = vitAssetId ? assets.find((a) => a.id === vitAssetId && a.asset_type === "vit_index") : undefined;

    if (p.project_type === "vr_360_tour") {
      if (!p.scene_config.panorama_url) throw new HttpError(400, "Upload a 360° panorama first.");
    } else {
      if (!mind) throw new HttpError(400, "Compile the album before publishing.");
      if (!p.scene_config.targets.length) throw new HttpError(400, "Add at least one photo.");
    }

    const scene: SceneConfig = { ...p.scene_config, needs_compile: false, published_targets: p.scene_config.targets };
    await q(
      `update public.projects set mind_file_url = $2, vit_embeddings_url = $3, scene_config = $4::jsonb,
         status = 'published' where id = $1`,
      [p.id, mind?.public_url ?? null, vit?.public_url ?? null, JSON.stringify(scene)],
    );

    // Old bundles are never used again: give their storage back.
    const stale = assets.filter((a) => (a.asset_type === "mind_bundle" && a.id !== mind?.id) || (a.asset_type === "vit_index" && a.id !== vit?.id));
    const store = await storage();
    for (const a of stale) {
      const row = await one<{ k: string }>("select public.delete_media_asset_and_reclaim_storage($1::uuid, $2::uuid) as k", [a.id, tenant.id]).catch(() => null);
      if (row) await store.deleteObject(row.k).catch(() => undefined);
    }
    revalidatePath("/studio");
    revalidatePath(`/studio/projects/${p.id}`);
    return { url: `/v/${p.id}` };
  });
}

export async function setProjectArchived(id: string, archived: boolean): Promise<ActionResult> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const p = await ownProject(tenant.id, id);
    const hasPublishedContent = p.project_type === "vr_360_tour"
      ? !!p.scene_config.panorama_url && p.scene_config.published_targets !== undefined
      : !!p.mind_file_url;
    const status = archived ? "archived" : hasPublishedContent ? "published" : "draft";
    await q("update public.projects set status = $2::public.project_status where id = $1", [p.id, status]);
    revalidatePath("/studio");
    return undefined;
  });
}

// ---------- Notifications ----------
export async function markNotificationsRead(): Promise<ActionResult> {
  return run(async () => {
    const { tenant } = await requireCreator();
    await q("update public.creator_notifications set is_read = true where tenant_id = $1 and not is_read", [tenant.id]);
    revalidatePath("/studio");
    return undefined;
  });
}

// ---------- Studio settings (owner) ----------
const Settings = z.object({
  whatsapp_number: optionalText(30),
  instagram_handle: optionalText(60),
  whatsapp_reminder_template: z.string().trim().min(10, "Reminder message is too short").max(1000),
  whatsapp_webhook_url: z.string().trim().url().startsWith("https://", "Webhook must use https").optional().nullable().or(z.literal("")).transform((v) => v || null),
  whatsapp_api_token: z.string().trim().max(500).optional().nullable(),
  website_url: z.string().trim().max(200).optional().nullable().transform((v) => (v ? (/^https?:\/\//i.test(v) ? v : `https://${v}`) : null)).refine((v) => v === null || /^https?:\/\/[^\s.]+\.[^\s]+$/.test(v), "Enter a website like www.yourstudio.com"),
});
export type SettingsInput = z.input<typeof Settings>;

export async function updateStudioSettings(input: SettingsInput): Promise<ActionResult> {
  return run(async () => {
    const { tenant, profile } = await requireCreator();
    if (profile.role !== "creator_admin") throw new HttpError(403, "Only the studio owner can change settings.");
    const s = Settings.parse(input);
    if (s.whatsapp_webhook_url) {
      try {
        await assertPublicHttpsUrl(s.whatsapp_webhook_url);
      } catch (e) {
        throw new HttpError(400, `Webhook URL: ${e instanceof Error ? e.message : "not allowed."}`);
      }
    }
    await q(
      `update public.tenants set whatsapp_number = $2, instagram_handle = $3, whatsapp_reminder_template = $4,
         whatsapp_webhook_url = $5,
         whatsapp_api_token = case when $6::text is null then whatsapp_api_token when $6::text = '' then null else $6::text end,
         website_url = $7
       where id = $1`,
      [
        tenant.id,
        s.whatsapp_number,
        s.instagram_handle?.replace(/^@/, "") ?? null,
        s.whatsapp_reminder_template,
        s.whatsapp_webhook_url,
        // Encrypted at rest; '' clears it, null keeps the current one.
        s.whatsapp_api_token == null ? null : s.whatsapp_api_token === "" ? "" : seal(s.whatsapp_api_token),
        s.website_url ?? null,
      ],
    );
    revalidatePath("/studio/settings");
    return undefined;
  });
}

// ---------- Studio banner (Live events page) ----------
/** The object key of a banner we stored for this studio, or null for anything else (never delete what isn't ours).
 *  Only setStudioBanner writes studio_banner_url, so a key found there is always a banner, never the logo. */
function ownBannerKey(tenantId: string, url: string | null): string | null {
  const m = url ? /tenants\/[0-9a-f-]{36}\/branding\/[0-9a-f-]{36}\.webp$/.exec(url) : null;
  return m && m[0].startsWith(`tenants/${tenantId}/`) ? m[0] : null;
}

/** Owner uploads a new banner (form field "file"), or clears it (no file). Returns the new URL, or null. */
export async function setStudioBanner(form: FormData): Promise<ActionResult<{ url: string | null }>> {
  return run(async () => {
    const { tenant, profile } = await requireCreator();
    if (profile.role !== "creator_admin") throw new HttpError(403, "Only the studio owner can change the banner.");
    const file = form.get("file");
    const store = await storage();
    let url: string | null = null;
    if (file instanceof File && file.size > 0) {
      if (file.size > 12 * 1024 * 1024) throw new HttpError(413, "Banner image must be under 12 MB.");
      const sharp = (await import("sharp")).default;
      let out: Buffer;
      try {
        out = await sharp(Buffer.from(await file.arrayBuffer()), { failOn: "error" })
          .rotate()
          // Whole picture kept (the page crops it to the banner's shape), capped at 2400px wide.
          .resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer();
      } catch {
        throw new HttpError(400, "That file isn't a valid image.");
      }
      // Same key shape as every branding image (the storage layer accepts only these).
      const key = `tenants/${tenant.id}/branding/${crypto.randomUUID()}.webp`;
      await store.putObject(key, out, "image/webp");
      url = store.publicUrl(key);
    }
    const old = await one<{ studio_banner_url: string | null }>(
      "select studio_banner_url from public.tenants where id = $1",
      [tenant.id],
    );
    await q("update public.tenants set studio_banner_url = $2 where id = $1", [tenant.id, url]);
    const oldKey = ownBannerKey(tenant.id, old?.studio_banner_url ?? null);
    if (oldKey) await store.deleteObject(oldKey).catch(() => undefined);
    revalidatePath("/studio/events");
    return { url };
  });
}
