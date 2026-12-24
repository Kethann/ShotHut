"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { HttpError, requireCreator } from "@/backend/auth/session";
import { entitlements } from "@/shared/billing";
import { q } from "@/backend/database/query";
import { INSIGHTS_VERSION, kickIndexer } from "@/backend/photo-ai/indexer";
import { deleteEventPhotos, type ActionResult } from "./events/actions";

const uuid = z.string().uuid();

/** Re-runs AI analysis (closed eyes, exposure, faces) on photos analysed by an older version. */
export async function reanalysePhotos(eventId: string | null): Promise<ActionResult<{ queued: number }>> {
  try {
    const { tenant } = await requireCreator();
    const ent = entitlements(tenant.plan_slab_id);
    if (!ent.aiSort && !ent.selfieSearch) throw new HttpError(403, "AI Sort isn't part of your plan.");
    const ev = eventId ? uuid.parse(eventId) : null;
    const rows = await q<{ id: string }>(
      `update public.event_photos set index_status = 'pending', index_attempts = 0, index_claimed_at = null
        where tenant_id = $1 and ($2::uuid is null or event_id = $2::uuid) and index_status in ('done', 'failed') and insights_version < $3
        returning id`,
      [tenant.id, ev, INSIGHTS_VERSION],
    );
    kickIndexer();
    revalidatePath("/studio");
    return { ok: true, data: { queued: rows.length } };
  } catch (e) {
    if (e instanceof HttpError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "Invalid event." };
    console.error(e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

/** Deletes picked photos (blurry, duplicates …) across events, reclaiming their storage. */
export async function cleanupPhotos(photos: { id: string; event_id: string }[]): Promise<ActionResult<{ deleted: number }>> {
  const parsed = z.array(z.object({ id: uuid, event_id: uuid })).max(500).safeParse(photos);
  if (!parsed.success) return { ok: false, error: "Invalid selection." };
  const byEvent = new Map<string, string[]>();
  for (const p of parsed.data) byEvent.set(p.event_id, [...(byEvent.get(p.event_id) ?? []), p.id]);
  let deleted = 0;
  for (const [eventId, ids] of byEvent) {
    const r = await deleteEventPhotos(eventId, ids); // checks the studio owns each event
    if (!r.ok) {
      // Earlier events' photos are already gone: say so and refresh, rather than a bare error.
      if (deleted) revalidatePath("/studio");
      return { ok: false, error: deleted ? `${deleted} photo${deleted === 1 ? " was" : "s were"} deleted, then it stopped: ${r.error}` : r.error };
    }
    deleted += r.data.deleted;
  }
  revalidatePath("/studio");
  return { ok: true, data: { deleted } };
}
