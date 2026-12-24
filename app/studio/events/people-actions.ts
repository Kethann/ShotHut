"use server";
import { revalidatePath } from "next/cache";
import { forgetCached } from "@/backend/database/micro-cache";
import { z } from "zod";
import { HttpError, requireCreator } from "@/backend/auth/session";
import { one, pgRaised, q } from "@/backend/database/query";
import { storage } from "@/backend/storage/storage";
import type { ActionResult } from "./actions";

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof HttpError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Please check the form." };
    if (pgRaised(e, "PERSON_NOT_FOUND") || pgRaised(e, "SAME_PERSON")) return { ok: false, error: "Pick two different people from this event." };
    console.error(e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const uuid = z.string().uuid();

async function ownPerson(tenantId: string, eventId: string, personId: string) {
  const p = await one<{ id: string; event_id: string }>(
    "select id, event_id from public.person_clusters where id = $1 and event_id = $2 and tenant_id = $3",
    [uuid.parse(personId), uuid.parse(eventId), tenantId],
  );
  if (!p) throw new HttpError(404, "Person not found.");
  return p;
}

const PersonInput = z.object({
  label: z.string().trim().max(80).optional().nullable(),
  role_tag: z.enum(["bride", "groom", "family", "guest"]).nullable().optional(),
  is_hidden: z.boolean().optional(),
});
export type PersonUpdate = z.input<typeof PersonInput>;

/** Name a person ("Priya – Bride"), tag their role, or hide a photobomber from guests. */
export async function updatePerson(eventId: string, personId: string, input: PersonUpdate): Promise<ActionResult> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const p = await ownPerson(tenant.id, eventId, personId);
    const d = PersonInput.parse(input);
    await q(
      `update public.person_clusters set
         label = case when $2::boolean then nullif($3, '') else label end,
         role_tag = case when $4::boolean then $5 else role_tag end,
         is_hidden = coalesce($6, is_hidden)
       where id = $1`,
      [p.id, d.label !== undefined, d.label ?? null, d.role_tag !== undefined, d.role_tag ?? null, d.is_hidden ?? null],
    );
    forgetCached(`ev:${p.event_id}:`);
    revalidatePath(`/studio/events/${p.event_id}`);
    return undefined;
  });
}

/** Folds `sourceId` into `targetId` (same person, different look). */
export async function mergePeople(eventId: string, sourceId: string, targetId: string): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const { tenant } = await requireCreator();
    await ownPerson(tenant.id, eventId, sourceId);
    const t = await ownPerson(tenant.id, eventId, targetId);
    const r = await one<{ r: { target_id: string; orphan_avatar_key: string | null } }>("select public.merge_person_clusters($1, $2, $3) as r", [
      sourceId,
      targetId,
      tenant.id,
    ]);
    const orphan = r?.r.orphan_avatar_key;
    if (orphan) await (await storage()).deleteObject(orphan).catch(() => undefined);
    forgetCached(`ev:${t.event_id}:`);
    revalidatePath(`/studio/events/${t.event_id}`);
    return { id: t.id };
  });
}

/**
 * Erases a person's face data (a guest's deletion request): their face templates, group and avatar.
 * Their photos stay in the gallery.
 */
export async function erasePerson(eventId: string, personId: string): Promise<ActionResult> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const p = await ownPerson(tenant.id, eventId, personId);
    const r = await one<{ r: { avatar_key: string | null } }>("select public.erase_person($1, $2) as r", [p.id, tenant.id]);
    if (r?.r.avatar_key) await (await storage()).deleteObject(r.r.avatar_key).catch(() => undefined);
    forgetCached(`ev:${p.event_id}:`);
    revalidatePath(`/studio/events/${p.event_id}`);
    return undefined;
  });
}

const ChapterInput = z.object({
  starts_at: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid chapter"),
  title: z.string().trim().max(80),
});

/** Renames an auto chapter ("Morning Muhurtam"). An empty title goes back to the automatic name. */
export async function renameChapter(eventId: string, startsAt: string, title: string): Promise<ActionResult> {
  return run(async () => {
    const { tenant } = await requireCreator();
    const ev = await one<{ id: string }>("select id from public.live_events where id = $1 and tenant_id = $2", [uuid.parse(eventId), tenant.id]);
    if (!ev) throw new HttpError(404, "Event not found.");
    const d = ChapterInput.parse({ starts_at: startsAt, title });
    if (!d.title) await q("delete from public.event_chapters where event_id = $1 and starts_at = $2::timestamptz", [ev.id, d.starts_at]);
    else
      await q(
        `insert into public.event_chapters (event_id, starts_at, title) values ($1, $2::timestamptz, $3)
         on conflict (event_id, starts_at) do update set title = excluded.title`,
        [ev.id, d.starts_at, d.title],
      );
    return undefined;
  });
}
