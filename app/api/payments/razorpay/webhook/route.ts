import { z } from "zod";
import { PAYMENTS_MODE } from "@/shared/config";
import { fulfilPayment, type OrderNotes } from "@/backend/billing/payments";

export const runtime = "nodejs";

const Payment = z.object({
  id: z.string().min(1), order_id: z.string().min(1), amount: z.number().int().positive().safe(),
  currency: z.literal("INR"), status: z.string(),
});

export async function POST(req: Request) {
  if (PAYMENTS_MODE !== "razorpay") return new Response("Webhooks disabled in mock mode", { status: 404 });
  const { verifyWebhookSignature, fetchRazorpayOrder } = await import("@/backend/billing/razorpay");
  const raw = await req.text();
  const sig = req.headers.get("x-razorpay-signature") ?? "";
  if (!sig || !verifyWebhookSignature(raw, sig)) return new Response("invalid signature", { status: 401 });

  let body: { event: string; payload?: unknown };
  try {
    body = z.object({ event: z.string(), payload: z.unknown().optional() }).parse(JSON.parse(raw));
  } catch {
    return new Response("invalid payload", { status: 400 });
  }
  if (body.event !== "payment.captured" && body.event !== "order.paid") return Response.json({ ignored: body.event });

  const parsed = z.object({ payment: z.object({ entity: Payment }) }).safeParse(body.payload);
  if (!parsed.success) return new Response("invalid payment payload", { status: 400 });
  const payment = parsed.data.payment.entity;
  if (payment.status !== "captured") return Response.json({ ignored: "not captured" });
  try {
    // payment.captured carries only the payment: the purchase details live on the order.
    const order = await fetchRazorpayOrder(payment.order_id);
    if (order.id !== payment.order_id || order.currency !== payment.currency || order.amount !== payment.amount)
      return new Response("payment does not match order", { status: 400 });
    const notes = order.notes as Partial<OrderNotes>;
    const r = await fulfilPayment({ notes, paymentId: payment.id, paidPaise: payment.amount, gateway: "razorpay", orderId: payment.order_id });
    return Response.json({ ok: true, duplicate: r.duplicate });
  } catch (e) {
    console.error("razorpay webhook", e);
    // 500 → Razorpay retries; the RPC is idempotent on payment id.
    return new Response("fulfilment failed", { status: 500 });
  }
}
