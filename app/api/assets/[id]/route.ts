import { HttpError, jsonError, requireCreator } from "@/backend/auth/session";
import { one, pgRaised } from "@/backend/database/query";
import { storage } from "@/backend/storage/storage";

export const runtime = "nodejs";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { tenant } = await requireCreator();
    const { id } = await ctx.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new HttpError(400, "Invalid file id.");
    let key: string;
    try {
      const row = await one<{ k: string }>("select public.delete_media_asset_and_reclaim_storage($1::uuid, $2::uuid) as k", [id, tenant.id]);
      key = row!.k;
    } catch (e) {
      if (pgRaised(e, "ASSET_NOT_FOUND")) throw new HttpError(404, "File already removed.");
      throw e;
    }
    await (await storage()).deleteObject(key).catch((e: unknown) => console.error("storage delete failed", key, e));
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
