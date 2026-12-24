import { z } from "zod";
import { HttpError, jsonError, requireCreator } from "@/backend/auth/session";
import { AR_VIDEO } from "@/shared/ar-video-rules";
import { one, pgFloatArray, pgRaised } from "@/backend/database/query";
import { MP4_HEADER_BYTES, mp4InfoFromChunk } from "@/shared/mp4-info";
import { ASSET_RULES, storage, tenantProjectPrefix } from "@/backend/storage/storage";
import type { MediaAsset } from "@/shared/types";
import { clearUploadReservation } from "@/backend/storage/upload-reservations";

export const runtime = "nodejs";

/**
 * AR videos must fit the album limits (shared/ar-video-rules.ts): H.264, up to 1080p (720p by default, Full HD if the uploader chooses it), moderate bitrate.
 * The album builder compresses to fit; this stops anything that skipped it. Reads only the header.
 */
async function checkArVideo(store: Awaited<ReturnType<typeof storage>>, key: string, size: number): Promise<string | null> {
  const head = await store.getRange(key, 0, Math.min(size, MP4_HEADER_BYTES) - 1);
  let info = head ? mp4InfoFromChunk(head) : null;
  if (!info && size > MP4_HEADER_BYTES) {
    const tail = await store.getRange(key, Math.max(0, size - MP4_HEADER_BYTES), size - 1);
    info = tail ? mp4InfoFromChunk(tail) : null;
  }
  if (!info) return "This doesn't look like an MP4 video. Add it through the album builder, which prepares it for you.";
  const shortSide = Math.min(info.width, info.height);
  if (info.codec && !AR_VIDEO.codecs.includes(info.codec)) return "Videos must be H.264 MP4 (HEVC / H.265 doesn't play on many phones). Add it through the album builder to convert it.";
  if (shortSide > AR_VIDEO.maxShortSide + AR_VIDEO.shortSideTolerance) return `Videos can be up to Full HD (1080p). This one is ${info.width}×${info.height}; add it through the album builder to resize it.`;
  if (info.durationSec > AR_VIDEO.maxSeconds) return `Videos can be up to ${AR_VIDEO.maxSeconds / 60} minutes long.`;
  if (info.durationSec > 0 && (size * 8) / info.durationSec > AR_VIDEO.maxBitrate) return "This video's file is too heavy for smooth playback on phones. Add it through the album builder to compress it.";
  return null;
}

const Body = z.object({
  projectId: z.string().uuid(),
  key: z.string().min(10).max(400),
  assetType: z.enum(["target_crop", "video_mp4", "vr_360_panorama", "mind_bundle", "vit_index"]),
  targetIndex: z.number().int().min(0).max(999).nullable().optional(),
  vitEmbedding: z.array(z.number().finite()).max(2048).nullable().optional(),
  trackability: z.number().int().min(1).max(5).nullable().optional(),
});

export async function POST(req: Request) {
  try {
    const { tenant } = await requireCreator();
    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) throw new HttpError(400, "Invalid completion request.");
    const b = body.data;

    const prefix = `${tenantProjectPrefix(tenant.id, b.projectId)}${b.assetType}/`;
    if (!b.key.startsWith(prefix) || b.key.includes("..")) throw new HttpError(403, "Upload does not belong to this album.");

    // A lost response must be safe to retry, even if the studio has since filled its quota.
    const existing = await one<MediaAsset>("select * from public.media_assets where r2_key = $1 and tenant_id = $2 and project_id = $3 and asset_type = $4", [b.key, tenant.id, b.projectId, b.assetType]);
    if (existing) {
      await clearUploadReservation(b.key);
      return Response.json({ asset: existing });
    }

    const store = await storage();
    // Exact size comes from storage, never from the client.
    const size = await store.headSize(b.key);
    if (!size) throw new HttpError(409, "Upload not found in storage. Please retry.");
    if (size > ASSET_RULES[b.assetType].maxBytes) throw new HttpError(413, "File exceeds the size limit for this upload type.");
    if (b.assetType === "video_mp4") {
      const problem = await checkArVideo(store, b.key, size);
      if (problem) {
        await store.deleteObject(b.key).catch(() => undefined);
        throw new HttpError(422, problem);
      }
    }

    try {
      const asset = await one<MediaAsset>(
        `select * from public.commit_uploaded_media_asset($1::uuid, $2::uuid, $3::public.asset_type, $4, $5, $6::bigint,
           $7::int, $8::float4[], $9::int)`,
        [tenant.id, b.projectId, b.assetType, b.key, store.publicUrl(b.key), size, b.targetIndex ?? null, pgFloatArray(b.vitEmbedding), b.trackability ?? null],
      );
      await clearUploadReservation(b.key);
      return Response.json({ asset });
    } catch (e) {
      // The database may have committed before the connection failed. Keep the object so a
      // retry can recover it; deleting here can destroy an already-published album asset.
      if (pgRaised(e, "QUOTA_EXCEEDED")) throw new HttpError(402, "Storage is full. Recharge to continue.");
      if (pgRaised(e, "TENANT_LOCKED")) throw new HttpError(402, "Uploads are locked. Renew your plan to continue.");
      if (pgRaised(e, "PROJECT_NOT_FOUND")) throw new HttpError(404, "Album not found.");
      throw e;
    }
  } catch (e) {
    return jsonError(e);
  }
}
