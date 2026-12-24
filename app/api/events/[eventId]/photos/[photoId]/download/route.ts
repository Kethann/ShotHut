import { getSession } from "@/backend/auth/session";
import { guestPhotoAllowed } from "@/backend/auth/guest-access";
import { q } from "@/backend/database/query";
import { isUuid } from "@/backend/events/live";
import { downloadBytes, downloadName, photoWithStudio } from "@/backend/storage/photo-download";
import { CONTENT_TYPE_BY_EXT } from "@/backend/storage/storage";

export const runtime = "nodejs";
export const maxDuration = 60;

/** "Download Full HD": the original photo, stamped with the studio's watermark when enabled. */
export async function GET(_req: Request, ctx: { params: Promise<{ eventId: string; photoId: string }> }) {
  const { eventId, photoId } = await ctx.params;
  if (!isUuid(eventId) || !isUuid(photoId)) return new Response("Not found", { status: 404 });
  const found = await photoWithStudio(photoId);
  if (!found || found.photo.event_id !== eventId) return new Response("Not found", { status: 404 });
  const { photo, studio } = found;
  // The owning studio can always download its own photos, and isn't counted as a guest download.
  const session = await getSession();
  const isStudio = !!session && session.profile.tenant_id === studio.tenant_id;
  if (!isStudio && !studio.is_public) return new Response("Not found", { status: 404 });
  if (!isStudio && !studio.allow_full_res_download) return new Response("Downloads are turned off for this gallery.", { status: 403 });

  if (!isStudio && !await guestPhotoAllowed(studio, photoId)) return new Response("Not found", { status: 404 });
  const bytes = await downloadBytes(photo, studio);
  if (!bytes) return new Response("Not found", { status: 404 });
  if (!isStudio) await q("select public.record_photo_download($1, $2::uuid[], 'photo', null)", [eventId, `{${photo.id}}`]).catch(() => undefined);
  const name = downloadName(photo, studio, studio.watermark_downloads);
  const ext = name.split(".").pop() ?? "jpg";
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": CONTENT_TYPE_BY_EXT[ext] ?? "image/jpeg",
      "Content-Length": String(bytes.length),
      "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
