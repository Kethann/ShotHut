import { getSession, jsonError } from "@/backend/auth/session";
import { one } from "@/backend/database/query";
import { guestMatch, guestPhotoAllowed, requirePrivateGallerySetup } from "@/backend/auth/guest-access";
import { eventStudioById } from "@/backend/storage/photo-download";
import { storage, CONTENT_TYPE_BY_EXT } from "@/backend/storage/storage";

export const runtime = "nodejs";
export async function GET(_req: Request, ctx: { params: Promise<{ key: string[] }> }) {
  try {
    const key = (await ctx.params).key.join("/");
    const match = /^tenants\/([a-f0-9-]{36})\/events\/([a-f0-9-]{36})\/[\w./-]+$/i.exec(key);
    if (!match || key.includes("..")) return new Response("Not found", { status: 404 });
    const studio = await eventStudioById(match[2]!);
    if (!studio || studio.tenant_id !== match[1]) return new Response("Not found", { status: 404 });
    const session = await getSession();
    const owner = session?.profile.tenant_id === studio.tenant_id;
    if (!owner && !studio.is_public) return new Response("Not found", { status: 404 });
    const photo = await one<{ id: string; full: boolean }>("select id, full_res_r2_key = $2 as full from public.event_photos where event_id = $1 and (thumb_r2_key = $2 or full_res_r2_key = $2)", [studio.event_id, key]);
    if (photo) {
      if (!owner && ((photo.full && !studio.allow_full_res_download) || !await guestPhotoAllowed(studio, photo.id))) return new Response("Not found", { status: 404 });
    } else {
      const person = await one<{ id: string; is_hidden: boolean }>("select id, is_hidden from public.person_clusters where event_id = $1 and avatar_r2_key = $2", [studio.event_id, key]);
      if (!person || (!owner && person.is_hidden)) return new Response("Not found", { status: 404 });
      if (!owner && studio.guest_selfie_only) {
        requirePrivateGallerySetup();
        if (await guestMatch(studio.event_id) !== person.id) return new Response("Not found", { status: 404 });
      }
    }
    const bytes = await (await storage()).getObject(key);
    if (!bytes) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": CONTENT_TYPE_BY_EXT[key.split(".").pop() ?? ""] ?? "application/octet-stream", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (e) { return jsonError(e); }
}
