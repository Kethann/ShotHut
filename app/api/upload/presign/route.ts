import { z } from "zod";
import { HttpError, jsonError, requireCreator, writeBlockReason } from "@/backend/auth/session";
import { one } from "@/backend/database/query";
import { ASSET_RULES, buildKey, IMMUTABLE_CACHE, storage } from "@/backend/storage/storage";
import { formatBytes } from "@/shared/billing";
import { reserveUpload } from "@/backend/storage/upload-reservations";

export const runtime = "nodejs";

const Body = z.object({
  projectId: z.string().uuid(),
  assetType: z.enum(["target_crop", "video_mp4", "vr_360_panorama", "mind_bundle", "vit_index"]),
  contentType: z.string().min(3).max(100),
  size: z.number().int().positive(),
});

export async function POST(req: Request) {
  try {
    const { tenant } = await requireCreator();
    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) throw new HttpError(400, "Invalid upload request.");
    const { projectId, assetType, contentType, size } = body.data;

    const block = writeBlockReason(tenant);
    if (block) throw new HttpError(402, block);

    const rule = ASSET_RULES[assetType];
    if (!rule.types.includes(contentType)) throw new HttpError(415, "This file type is not supported here.");
    if (size > rule.maxBytes) throw new HttpError(413, `File is too large (max ${formatBytes(rule.maxBytes)}).`);

    const free = tenant.storage_limit_bytes - tenant.storage_used_bytes;
    if (size > free)
      throw new HttpError(402, `Not enough storage: ${formatBytes(free)} left, this file needs ${formatBytes(size)}. Recharge to continue.`);

    const project = await one("select id from public.projects where id = $1 and tenant_id = $2", [projectId, tenant.id]);
    if (!project) throw new HttpError(404, "Album not found.");

    const key = buildKey(tenant.id, projectId, assetType, contentType);
    await reserveUpload(tenant.id, key, size);
    const url = await (await storage()).presignPut(key, contentType, size);
    return Response.json({ url, key, headers: { "Content-Type": contentType, "Cache-Control": IMMUTABLE_CACHE } });
  } catch (e) {
    return jsonError(e);
  }
}
