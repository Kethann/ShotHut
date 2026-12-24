import { z } from "zod";
import { HttpError, jsonError, requireCreator } from "@/backend/auth/session";
import { PAYMENTS_MODE } from "@/shared/config";
import { createMockOrder, notesFor, priceForCheckout } from "@/backend/billing/payments";

export const runtime = "nodejs";

const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("addon"), gb: z.number().int().positive() }),
  z.object({ kind: z.literal("renewal"), slabId: z.string().min(1).max(40), keepAddonGb: z.number().int().min(0).max(100000), acceptShrink: z.boolean().optional(), years: z.number().int().min(1).max(10).optional() }),
  z.object({
    kind: z.literal("custom"),
    spec: z.object({ gb: z.number().int(), cameras: z.number().int(), arAlbumsPerYear: z.number().int().nullable(), teamLogins: z.number().int(), live: z.boolean().optional(), selfie: z.boolean().optional(), aiSort: z.boolean().optional() }),
    years: z.number().int().min(1).max(10),
    acceptShrink: z.boolean().optional(),
  }),
  z.object({ kind: z.literal("upgrade"), slabId: z.string().min(1).max(40) }),
]);

export async function POST(req: Request) {
  try {
    const { tenant, userId, email, profile } = await requireCreator();
    if (profile.role !== "creator_admin") throw new HttpError(403, "Only the studio owner can make payments.");
    if (tenant.status === "suspended") throw new HttpError(403, "Workspace suspended. Please contact support.");
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, "Invalid purchase.");
    const priced = await priceForCheckout(parsed.data, tenant);
    if ("error" in priced) throw new HttpError(400, priced.error);
    if (priced.amountInr < 1) throw new HttpError(400, "Nothing to pay for this change.");
    const notes = notesFor(tenant.id, userId, priced);
    const common = { amount: Math.round(priced.amountInr * 100), currency: "INR", description: priced.description, studioName: tenant.name };

    if (PAYMENTS_MODE === "mock") {
      return Response.json({ mode: "mock", orderId: createMockOrder(notes, priced.amountInr), ...common });
    }
    const { createRazorpayOrder } = await import("@/backend/billing/razorpay");
    const { serverEnv } = await import("@/backend/env");
    const order = await createRazorpayOrder(priced.amountInr, `t_${tenant.id.slice(0, 8)}_${Date.now()}`, { ...notes } as Record<string, string>);
    return Response.json({
      mode: "razorpay",
      keyId: serverEnv.razorpayKeyId,
      orderId: order.id,
      ...common,
      prefill: { email: email ?? undefined, contact: profile.phone ?? undefined, name: profile.full_name ?? undefined },
    });
  } catch (e) {
    return jsonError(e);
  }
}
