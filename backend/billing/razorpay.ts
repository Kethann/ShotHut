import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/backend/env";

/** Thin Razorpay REST client (no SDK needed). */
export interface RazorpayOrder {
  id: string;
  amount: number; // paise
  currency: string;
  status: string;
  amount_paid?: number;
  notes: Record<string, string>;
}

export interface RazorpayPayment {
  id: string;
  order_id: string;
  amount: number; // paise
  currency: string;
  /** created → authorized → captured (or failed / refunded) */
  status: string;
}

function authHeader(): string {
  return "Basic " + Buffer.from(`${serverEnv.razorpayKeyId}:${serverEnv.razorpayKeySecret}`).toString("base64");
}

export async function createRazorpayOrder(amountInr: number, receipt: string, notes: Record<string, string>): Promise<RazorpayOrder> {
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { Authorization: authHeader(), "Content-Type": "application/json" },
    body: JSON.stringify({ amount: Math.round(amountInr * 100), currency: "INR", receipt, notes }),
  });
  if (!res.ok) throw new Error(`Razorpay order failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as RazorpayOrder;
}

export async function fetchRazorpayOrder(orderId: string): Promise<RazorpayOrder> {
  const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`, { headers: { Authorization: authHeader() } });
  if (!res.ok) throw new Error(`Razorpay order lookup failed: ${res.status}`);
  return (await res.json()) as RazorpayOrder;
}

export async function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPayment> {
  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, { headers: { Authorization: authHeader() } });
  if (!res.ok) throw new Error(`Razorpay payment lookup failed: ${res.status}`);
  return (await res.json()) as RazorpayPayment;
}

/**
 * Makes sure the money is actually taken. Payments are normally auto-captured; if the account has
 * auto-capture off, an authorized payment is captured here (otherwise Razorpay refunds it after a few days).
 */
export async function ensureCaptured(p: RazorpayPayment): Promise<RazorpayPayment> {
  if (p.status === "captured") return p;
  if (p.status !== "authorized") throw new Error(`Payment is ${p.status}, not paid`);
  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(p.id)}/capture`, {
    method: "POST",
    headers: { Authorization: authHeader(), "Content-Type": "application/json" },
    body: JSON.stringify({ amount: p.amount, currency: p.currency }),
  });
  if (res.ok) return (await res.json()) as RazorpayPayment;
  // Captured in parallel (webhook / auto-capture) between our two calls: fine.
  const again = await fetchRazorpayPayment(p.id);
  if (again.status === "captured") return again;
  throw new Error(`Razorpay capture failed: ${res.status}`);
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean {
  const expected = createHmac("sha256", serverEnv.razorpayKeySecret).update(`${orderId}|${paymentId}`).digest("hex");
  return safeEqual(expected, signature);
}

export function verifyWebhookSignature(rawBody: string, signature: string): boolean {
  const expected = createHmac("sha256", serverEnv.razorpayWebhookSecret).update(rawBody).digest("hex");
  return safeEqual(expected, signature);
}
