import { randomBytes } from "node:crypto";
import { z } from "zod";
import { getSession, HttpError, jsonError } from "@/backend/auth/session";
import { one, pgRaised, q } from "@/backend/database/query";
import { isUuid } from "@/backend/events/live";
import { eventStudioById } from "@/backend/storage/photo-download";
import { studioPublicBase } from "@/backend/events/public-url";
import { clientIp, rateLimit } from "@/backend/auth/rate-limit";

export const runtime = "nodejs";

const Body = z.object({ photo_ids: z.array(z.string().uuid()).min(1, "Pick at least one photo.").max(200, "Pick up to 200 photos.") });
const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";

/** Creates a QR-able selection of photos (/s/<code>) on the studio's own domain. Guests and the studio can both create one. */
export async function POST(req: Request, ctx: { params: Promise<{ eventId: string }> }) {
  try {
    const { eventId } = await ctx.params;
    if (!isUuid(eventId)) throw new HttpError(404, "Event not found.");
    if (!(await rateLimit(`shares:${clientIp(req)}`, 30, 10 * 60_000)))
      throw new HttpError(429, "Too many share links created. Wait a few minutes and try again.");
    const studio = await eventStudioById(eventId);
    if (!studio) throw new HttpError(404, "Event not found.");
    const session = await getSession();
    const byStudio = !!session && session.profile.tenant_id === studio.tenant_id;
    if (!byStudio && !studio.is_public) throw new HttpError(404, "Event not found.");

    if (!byStudio && studio.guest_selfie_only) throw new HttpError(403, "Photo sharing is disabled for this private gallery.");
    const ids = [...new Set(Body.parse(await req.json()).photo_ids)];
    const valid = await q<{ id: string }>("select id from public.event_photos where event_id = $1 and id = any($2::uuid[])", [eventId, `{${ids.join(",")}}`]);
    if (!valid.length) throw new HttpError(400, "Those photos are no longer available.");
    const keep = new Set(valid.map((v) => v.id));
    const ordered = ids.filter((id) => keep.has(id));

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Array.from(randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join("");
      try {
        await one("insert into public.photo_shares (code, tenant_id, event_id, photo_ids, by_studio) values ($1, $2, $3, $4::uuid[], $5)", [
          code,
          studio.tenant_id,
          eventId,
          `{${ordered.join(",")}}`,
          byStudio,
        ]);
        const base = await studioPublicBase(studio.custom_domain);
        return Response.json({ code, url: `${base}/s/${code}`, count: ordered.length }, { status: 201 });
      } catch (e) {
        if (!pgRaised(e, "duplicate key")) throw e;
      }
    }
    throw new HttpError(503, "Please try again.");
  } catch (e) {
    return jsonError(e);
  }
}
