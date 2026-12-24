import { HttpError, jsonError } from "@/backend/auth/session";
import { grantGuestMatch, requirePrivateGallerySetup } from "@/backend/auth/guest-access";
import { one } from "@/backend/database/query";
import { eventAccess, type Person } from "@/backend/events/people";
import { analyseSelfie, facesAvailable, vectorLiteral } from "@/backend/photo-ai/faces";
import { clientIp, rateLimit } from "@/backend/auth/rate-limit";

export const runtime = "nodejs";

const MAX_SELFIE_BYTES = 12 * 1024 * 1024;
/**
 * Cosine similarity a face in the event needs to count as "this could be you". Selfie vs. event photo
 * differ in expression, make-up, light and angle, so it sits below the grouping threshold; precision
 * comes from votes across many photos instead of a single comparison.
 */
const SELFIE_MATCH = Number(process.env.SELFIE_MATCH_THRESHOLD ?? 0.45);
/** One strong face is enough on its own; a weaker best face needs a second photo agreeing. */
const STRONG_MARGIN = 0.07;

/**
 * "Find my photos": matches a selfie to the event's people. The selfie is never stored or logged:
 * it's read in memory, turned into a face embedding, compared, and dropped.
 *
 * Matching: every face in the event (not just each person's average) is compared with the selfie.
 * A person scores by their best face, their centre and saved looks, plus how many of their photos agree.
 * A person matches when one face is strong (≥ threshold + margin) or two or more faces agree.
 */
export async function POST(req: Request, ctx: { params: Promise<{ eventId: string }> }) {
  try {
    const { eventId } = await ctx.params;
    const access = await eventAccess(eventId, true);
    if (!access) throw new HttpError(404, "Gallery not found.");
    if (!(await rateLimit(`selfie:${clientIp(req)}`, 8, 60_000))) throw new HttpError(429, "Too many tries. Wait a minute and try again.");
    if (Number(req.headers.get("content-length")) > MAX_SELFIE_BYTES + 1024 * 1024) throw new HttpError(413, "That photo is too large.");

    const form = await req.formData().catch(() => null);
    const file = form?.get("selfie");
    if (!(file instanceof File) || !file.size) throw new HttpError(400, "Take or choose a selfie first.");
    if (file.size > MAX_SELFIE_BYTES) throw new HttpError(413, "That photo is too large.");
    const ev = await one<{ face_search: boolean; selfie_search: boolean }>(
      "select e.face_search, coalesce((select f.selfie_search from public.tenant_ai_features(e.tenant_id) f), true) as selfie_search from public.live_events e where e.id = $1",
      [eventId],
    );
    if (!facesAvailable() || !ev?.face_search || !ev.selfie_search) throw new HttpError(503, "Face search isn't switched on for this gallery.");

    const sharp = (await import("sharp")).default;
    let img: { data: Buffer; width: number; height: number };
    try {
      const { data, info } = await sharp(Buffer.from(await file.arrayBuffer()), { failOn: "error" })
        .rotate()
        .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
        .removeAlpha()
        .toColourspace("srgb")
        .raw()
        .toBuffer({ resolveWithObject: true });
      img = { data, width: info.width, height: info.height };
    } catch {
      throw new HttpError(415, "Couldn't read that photo. Try a JPEG or PNG.");
    }
    const { face, issue } = await analyseSelfie(img);
    if (!face || issue) return Response.json({ person: null, reason: issue ?? "no_face" });

    const best = await one<Person & { score: number; votes: number }>(
      `with probe as (select $2::vector(512) as v),
       near as (
         select f.person_cluster_id as cid, f.photo_id, (1 - (f.embedding <=> p.v))::float8 as sim
           from public.detected_faces f cross join probe p
          where f.event_id = $1 and f.person_cluster_id is not null and (f.embedding <=> p.v) <= 1 - $3::float8
       ),
       agg as (select cid, count(distinct photo_id)::int as votes, max(sim) as best from near group by cid)
       select c.id, c.label, c.role_tag, c.avatar_url, c.photo_count, c.is_hidden, a.votes,
              greatest(a.best, 1 - (c.centroid_embedding <=> p.v),
                       coalesce((select max(1 - ((e.value)::text::vector(512) <=> p.v)) from jsonb_array_elements(c.exemplar_embeddings) e), -1))::float8 as score
         from agg a join public.person_clusters c on c.id = a.cid cross join probe p
        where not c.is_hidden and c.avatar_url is not null
        order by 2 * (greatest(a.best, 1 - (c.centroid_embedding <=> p.v))) + least(a.votes, 5) * 0.01 desc
        limit 1`,
      [eventId, vectorLiteral(face.embedding), SELFIE_MATCH],
    );
    if (!best || !(best.score >= SELFIE_MATCH + STRONG_MARGIN || (best.votes >= 2 && best.score >= SELFIE_MATCH))) {
      return Response.json({ person: null, reason: "no_match" });
    }
    const { score: _score, votes: _votes, ...person } = best;
    void _score;
    void _votes;
    if (access.studio.guest_selfie_only && !access.isStudio) {
      requirePrivateGallerySetup();
      await grantGuestMatch(eventId, person.id, req);
    }
    return Response.json({ person }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
