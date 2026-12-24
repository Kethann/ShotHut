import { z } from "zod";
import { HttpError, jsonError, requireCreator } from "@/backend/auth/session";
import { PAYMENTS_MODE } from "@/shared/config";
import { fulfilPayment, readMockOrder, type OrderNotes } from "@/backend/billing/payments";

export const runtime = "nodejs";

const RazorpayBody = z.object({
  razorpay_order_id: z.string().min(5).max(64),
  razorpay_payment_id: z.string().min(5).max(64),
  razorpay_signature: z.string().min(10).max(256),
});
const MockBody = z.object({ mock_order_id: z.string().min(10).max(2000) });

export async function POST(req: Request) {
  try {
    const { tenant, profile } = await requireCreator();
    if (profile && profile.role !== "creator_admin") throw new HttpError(403, "Only the studio owner can make payments.");
    const json: unknown = await req.json().catch(() => null);

    if (PAYMENTS_MODE === "mock") {
      const b = MockBody.safeParse(json);
      if (!b.success) throw new HttpError(400, "Invalid payment response.");
      const order = readMockOrder(b.data.mock_order_id);
      if (!order) throw new HttpError(400, "Payment could not be verified.");
      if (order.notes.tenant_id !== tenant.id) throw new HttpError(403, "This payment belongs to another workspace.");
      const r = await fulfilPayment({ notes: order.notes, paymentId: order.paymentId, paidPaise: order.amount, gateway: "razorpay", orderId: "mock" });
      return Response.json({ ok: true, duplicate: r.duplicate });
    }

    const b = RazorpayBody.safeParse(json);
    if (!b.success) throw new HttpError(400, "Invalid payment response.");
    const { verifyCheckoutSignature, fetchRazorpayOrder, fetchRazorpayPayment, ensureCaptured } = await import("@/backend/billing/razorpay");
    if (!verifyCheckoutSignature(b.data.razorpay_order_id, b.data.razorpay_payment_id, b.data.razorpay_signature))
      throw new HttpError(400, "Payment signature mismatch.");
    const order = await fetchRazorpayOrder(b.data.razorpay_order_id);
    if (order.notes?.tenant_id !== tenant.id) throw new HttpError(403, "This payment belongs to another workspace.");
    // Credit only money actually taken for this order.
    const pending = await fetchRazorpayPayment(b.data.razorpay_payment_id);
    if (pending.order_id !== order.id || pending.currency !== "INR" || order.currency !== "INR" || pending.amount !== order.amount)
      throw new HttpError(400, "Payment does not match this order.");
    const payment = await ensureCaptured(pending).catch(() => null);
    if (!payment || payment.status !== "captured" || payment.id !== pending.id || payment.order_id !== order.id || payment.currency !== "INR" || payment.amount !== order.amount)
      throw new HttpError(402, "Payment isn't complete yet. If money was taken, your plan updates within a few minutes.");
    const r = await fulfilPayment({
      notes: order.notes as Partial<OrderNotes>,
      paymentId: payment.id,
      paidPaise: payment.amount,
      gateway: "razorpay",
      orderId: order.id,
    });
    return Response.json({ ok: true, duplicate: r.duplicate });
  } catch (e) {
    return jsonError(e);
  }
}
