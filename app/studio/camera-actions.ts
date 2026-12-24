"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { HttpError, requireCreator } from "@/backend/auth/session";
import { cameraById } from "@/shared/camera-catalog";
import { one, q } from "@/backend/database/query";
import type { ActionResult } from "./actions";

/** A studio keeps up to this many camera bodies on its list. */
const MAX_SAVED = 30;

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof HttpError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Please check the form." };
    console.error(e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const Save = z.object({
  model_id: z.string().regex(/^[a-z0-9-]{2,60}$/),
  label: z.string().trim().min(1, "Give the camera a name").max(60),
});

/** Saves one of the studio's camera bodies, so it can be connected in one tap on the wedding day. */
export async function saveStudioCamera(input: { model_id: string; label: string }): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const { tenant, profile } = await requireCreator();
    if (profile.role !== "creator_admin") throw new HttpError(403, "Only the studio owner can change saved cameras.");
    const b = Save.parse(input);
    if (!cameraById(b.model_id)) throw new HttpError(400, "Choose a camera from the list.");
    const n = await one<{ n: number }>("select count(*)::int as n from public.studio_cameras where tenant_id = $1", [tenant.id]);
    if ((n?.n ?? 0) >= MAX_SAVED) throw new HttpError(409, `You can save up to ${MAX_SAVED} cameras.`);
    const row = await one<{ id: string }>("insert into public.studio_cameras (tenant_id, model_id, label) values ($1, $2, $3) returning id", [tenant.id, b.model_id, b.label]);
    revalidatePath("/studio/settings");
    return { id: row!.id };
  });
}

export async function removeStudioCamera(id: string): Promise<ActionResult> {
  return run(async () => {
    const { tenant, profile } = await requireCreator();
    if (profile.role !== "creator_admin") throw new HttpError(403, "Only the studio owner can change saved cameras.");
    await q("delete from public.studio_cameras where id = $1 and tenant_id = $2", [z.string().uuid().parse(id), tenant.id]);
    revalidatePath("/studio/settings");
    return undefined;
  });
}
