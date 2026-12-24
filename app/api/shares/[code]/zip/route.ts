import { one, q } from "@/backend/database/query";
import { downloadBytes, downloadName, eventStudioById, photosByIds } from "@/backend/storage/photo-download";
import { clientIp, rateLimit } from "@/backend/auth/rate-limit";
import { zipStream } from "@/backend/storage/zip";

export const runtime = "nodejs";
export const maxDuration = 300;

/** "Download all": a ZIP of the selected photos (Full HD, watermarked when enabled). */
export async function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  if (!/^[a-z0-9]{8}$/.test(code)) return new Response("Not found", { status: 404 });
  // ZIPs are CPU- and bandwidth-heavy (watermarking every photo): cap per device.
  if (!(await rateLimit(`zip:${clientIp(req)}`, 20, 10 * 60_000))) return new Response("Too many downloads at once. Try again in a few minutes.", { status: 429 });
  const share = await one<{ event_id: string; photo_ids: string[] }>("select event_id, photo_ids from public.photo_shares where code = $1", [code]);
  if (!share) return new Response("Not found", { status: 404 });
  const studio = await eventStudioById(share.event_id);
  if (!studio?.is_public) return new Response("This gallery is not available.", { status: 404 });
  if (studio.guest_selfie_only) return new Response("Open the gallery and match your selfie to download your photos.", { status: 403 });
  if (!studio.allow_full_res_download) return new Response("Downloads are turned off for this gallery.", { status: 403 });

  const photos = await photosByIds(share.event_id, share.photo_ids);
  if (!photos.length) return new Response("Not found", { status: 404 });
  await q("select public.record_photo_download($1, $2::uuid[], 'zip', $3)", [share.event_id, `{${photos.map((p) => p.id).join(",")}}`, code]).catch(() => undefined);
  const stream = zipStream(photos.map((p) => ({ name: downloadName(p, studio, studio.watermark_downloads), load: () => downloadBytes(p, studio), date: new Date(p.captured_at) })));
  const zipName = `${(studio.couple_names || studio.event_title).replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "photos"} - ${studio.studio_name.replace(/[^\w\- ]+/g, "").trim()}.zip`;
  return new Response(stream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zipName}"; filename*=UTF-8''${encodeURIComponent(zipName)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
