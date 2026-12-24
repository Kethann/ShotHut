"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { HttpError, requireCreator } from "@/backend/auth/session";
import { schedulePlan } from "@/backend/billing/plan-scheduling";

export async function scheduleNextPlan(planId: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { tenant, profile } = await requireCreator();
    if (profile.role !== "creator_admin") throw new HttpError(403, "Only the studio owner can change the plan.");
    await schedulePlan(tenant.id, z.string().min(1).max(40).nullable().parse(planId));
    revalidatePath("/studio/wallet");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof HttpError ? e.message : "Could not schedule this change. Please try again." };
  }
}
