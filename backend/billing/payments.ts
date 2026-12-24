import "server-only";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { addonQuote, bestDiscount, isEventPass, customLabel, customQuote, customSpecError, DEFAULT_TERMS, formatGb, formatInr, GB, monthsLeft, purchaseScope, RECHARGE_PACKS, renewalQuote, renewalShortfall, slabById, type CustomSpec, type PlanSlab, type TermSettings } from "@/shared/billing";
import { one, tx } from "@/backend/database/query";
import { liveDiscountsFor, reloadPlanCatalog, termSettings } from "@/backend/billing/plans";
import { createCustomPlan, freezePlan, lockPlanCatalog, planForSale } from "@/backend/billing/plan-versions";
import { localSecret } from "@/backend/auth/session-token";
import type { BillingCycle, LedgerEvent, PaymentGateway, Tenant } from "@/shared/types";

export type Purchase =
  | { kind: "addon"; gb: number }
  | { kind: "renewal"; slabId: string; keepAddonGb: number; acceptShrink?: boolean; years?: number }
  | { kind: "custom"; spec: CustomSpec; years: number; acceptShrink?: boolean }
  | { kind: "upgrade"; slabId: string };

export interface PricedPurchase {
  amountInr: number;
  event: LedgerEvent;
  bytes: number;
  cycle: BillingCycle | null;
  slabId: string | null;
  keepAddonBytes: number | null;
  description: string;
  /** Years the plan is bought for (renewals and custom plans). */
  years?: number;
  /** A custom plan: saved as its own fixed plan at checkout. */
  custom?: CustomSpec & { yearlyInr: number };
  /** Set when a discount applied: the price before it, and which discount. */
  listInr?: number;
  discountId?: string;
}

type BillingState = Pick<Tenant, "subscription_end" | "plan_slab_id" | "plan_storage_bytes" | "addon_storage_bytes" | "bonus_storage_bytes" | "storage_used_bytes">;

/** Server-side source of truth for every price, from the tenant's current plan. The client only says what it wants. */
export function pricePurchase(p: Purchase, t: BillingState, now = Date.now(), selectedPlan?: PlanSlab, terms: TermSettings = DEFAULT_TERMS): PricedPurchase | { error: string } {
  if (p.kind === "addon") {
    const pack = RECHARGE_PACKS.find((x) => x.gb === p.gb);
    if (!pack) return { error: "Unknown storage pack." };
    if (monthsLeft(t.subscription_end, now) === 0) return { error: "Your plan has ended. Renew it first, then add storage." };
    const qt = addonQuote(pack.gb, t.subscription_end, now);
    return {
      amountInr: qt.amountInr,
      event: "storage_credit_recharge",
      bytes: pack.gb * GB,
      cycle: null,
      slabId: null,
      keepAddonBytes: null,
      description: `+${pack.gb} GB extra storage · ${qt.months} month${qt.months === 1 ? "" : "s"} (renews with plan)`,
    };
  }
  if (p.kind === "upgrade") return { error: "Schedule your new plan for the next renewal. There is no charge now." };
  if (new Date(t.subscription_end).getTime() > now) return { error: "Your current plan is still active. Schedule a change for the next renewal; no payment is due now." };
  if (p.kind === "custom") {
    const bad = customSpecError(p.spec);
    if (bad) return { error: bad };
    if (!Number.isInteger(p.years) || p.years < terms.customMinYears || p.years > terms.maxYears)
      return { error: `Custom plans run for ${terms.customMinYears} to ${terms.maxYears} years.` };
    const short = Math.max(0, t.storage_used_bytes - (p.spec.gb * GB + t.bonus_storage_bytes));
    if (short > 0 && !p.acceptShrink)
      return { error: `This leaves less storage than you use. ${formatGb(short)} GB of photos would have to be deleted. Confirm in the renewal window, or choose more storage.` };
    const qt = customQuote(p.spec, p.years, terms);
    return {
      amountInr: qt.totalInr,
      event: "plan_renewal",
      bytes: p.spec.gb * GB,
      cycle: "12_months",
      slabId: null,
      keepAddonBytes: 0,
      years: p.years,
      custom: { ...p.spec, yearlyInr: qt.yearlyInr },
      description: `${customLabel(p.spec)} · ${p.years} years${qt.offInr > 0 ? ` (multi-year −${formatInr(qt.offInr)})` : ""}`,
    };
  }
  const years = p.kind === "renewal" ? (p.years ?? 1) : 1;
  if (!Number.isInteger(years) || years < 1 || years > terms.maxYears) return { error: `Choose 1 to ${terms.maxYears} years.` };
  const slab = selectedPlan ?? slabById(p.slabId);
  if (!slab || slab.legacy) return { error: "Pick one of the current plans." };
  if (isEventPass(slab) && years !== 1) return { error: "An event pass is bought for one event at a time." };
  if (p.kind === "renewal") {
    const owned = Math.floor(t.addon_storage_bytes / GB);
    const keep = Math.max(0, Math.min(owned, Math.round(p.keepAddonGb)));
    const qt = renewalQuote(slab, keep, years, terms);
    const keepAddonBytes = keep >= owned ? t.addon_storage_bytes : keep * GB;
    const short = renewalShortfall(t.storage_used_bytes, slab, keepAddonBytes, t.bonus_storage_bytes);
    if (short > 0 && !p.acceptShrink)
      return { error: `This leaves less storage than you use. ${formatGb(short)} GB of photos would have to be deleted. Confirm in the renewal window, or keep more storage.` };
    return {
      amountInr: qt.totalInr,
      event: "plan_renewal",
      bytes: slab.baseGb * GB,
      cycle: slab.cycle,
      slabId: slab.id,
      keepAddonBytes,
      years,
      description: `${slab.label}${isEventPass(slab) ? ` · 1 event · ${slab.months} months` : ` renewal · ${slab.baseGb} GB${keep ? ` + ${keep} GB extra` : ""} · ${years} year${years === 1 ? "" : "s"}`}${qt.offInr > 0 ? ` (multi-year −${formatInr(qt.offInr)})` : ""}`,
    };
  }
  return { error: "Unknown purchase." };
}

/**
 * The price at checkout: pricePurchase, less the best discount running for this studio.
 * The wallet shows prices with the same bestDiscount(), so what the studio sees is what it pays.
 */
export async function priceForCheckout(p: Purchase, t: BillingState & { id: string }, now = Date.now()): Promise<PricedPurchase | { error: string }> {
  const [discounts, terms] = await Promise.all([liveDiscountsFor(t.id), termSettings()]);
  return tx(async (query) => {
    await lockPlanCatalog(query);
    const [fresh] = await query<Tenant>("select * from public.tenants where id = $1 for update", [t.id]);
    if (!fresh || fresh.status === "suspended") return { error: "This studio cannot make purchases right now." };
    const selected = p.kind === "renewal" ? await planForSale(query, p.slabId) : undefined;
    const priced = pricePurchase(p, fresh, now, selected, terms);
    if ("error" in priced) return priced;
    const best = bestDiscount(priced.amountInr, discounts, purchaseScope(p.kind === "custom" ? "renewal" : p.kind));
    if (best) {
      priced.listInr = priced.amountInr;
      priced.amountInr -= best.offInr;
      priced.discountId = best.discount.id;
      priced.description += ` · ${best.discount.label} −${formatInr(best.offInr)}`;
    }
    if (priced.slabId) priced.slabId = await freezePlan(query, priced.slabId);
    if (priced.custom) priced.slabId = await createCustomPlan(query, priced.custom, priced.custom.yearlyInr);
    return priced;
  });
}

/** Everything needed to apply the payment is fixed when the order is created (signed / stored at the gateway). */
export interface OrderNotes {
  tenant_id: string;
  user_id: string;
  event: LedgerEvent;
  bytes: string;
  amount_inr: string;
  cycle?: string;
  slab_id?: string;
  keep_addon_bytes?: string;
  discount_id?: string;
  years?: string;
  description: string;
}

export function notesFor(tenantId: string, userId: string, p: PricedPurchase): OrderNotes {
  return {
    tenant_id: tenantId,
    user_id: userId,
    event: p.event,
    bytes: String(p.bytes),
    amount_inr: String(p.amountInr),
    ...(p.cycle ? { cycle: p.cycle } : {}),
    ...(p.slabId ? { slab_id: p.slabId } : {}),
    ...(p.keepAddonBytes !== null ? { keep_addon_bytes: String(p.keepAddonBytes) } : {}),
    ...(p.discountId ? { discount_id: p.discountId } : {}),
    ...(p.years ? { years: String(p.years) } : {}),
    description: p.description.slice(0, 250),
  };
}

const EVENTS: LedgerEvent[] = ["storage_credit_recharge", "plan_renewal", "plan_upgrade"];

/**
 * Applies a paid order exactly once. `paymentId` is the idempotency key shared by the
 * checkout-callback path and the webhook path, whichever arrives first.
 */
export async function fulfilPayment(args: {
  notes: Partial<OrderNotes>;
  paymentId: string;
  paidPaise: number;
  gateway: PaymentGateway;
  orderId: string;
}): Promise<{ duplicate: boolean }> {
  const n = args.notes;
  const bytes = Number(n.bytes);
  const amount = Number(n.amount_inr);
  if (!n.tenant_id || !n.event || !EVENTS.includes(n.event) || !Number.isSafeInteger(bytes) || bytes < 0 || !Number.isFinite(amount) || amount <= 0
    || !Number.isSafeInteger(Math.round(amount * 100)) || !Number.isSafeInteger(args.paidPaise) || args.paidPaise <= 0 || !args.paymentId)
    throw new Error("Order details are invalid");
  if (args.paidPaise < Math.round(amount * 100)) throw new Error("Paid amount is lower than the price");
  const years = n.years ? Number(n.years) : 1;
  if (!Number.isInteger(years) || years < 1 || years > 10) throw new Error("Order details are invalid");

  const row = await one<{ r: { duplicate: boolean } }>(
    `select public.apply_billing_change($1::uuid, $2::public.ledger_event, $3::bigint, $4::numeric, $5::public.payment_gateway,
       $6::text, $7::text, $8::uuid, $9::public.billing_cycle, $10::text, $11::bigint, $12::int) as r`,
    [
      n.tenant_id,
      n.event,
      bytes,
      args.paidPaise / 100,
      args.gateway,
      args.paymentId,
      `${n.description ?? ""} · order ${args.orderId}`,
      n.user_id || null,
      n.cycle || null,
      n.slab_id || null,
      n.keep_addon_bytes ? Number(n.keep_addon_bytes) : null,
      years,
    ],
  );
  if (n.slab_id) await reloadPlanCatalog();
  return { duplicate: Boolean(row?.r.duplicate) };
}

// ---------- Mock gateway (local/testing) ----------
// The order id carries its own signed details, so no server-side order table is needed.

function b64(s: string): string {
  return Buffer.from(s).toString("base64url");
}

export function createMockOrder(notes: OrderNotes, amountInr: number): string {
  const body = b64(JSON.stringify({ ...notes, amount: Math.round(amountInr * 100), nonce: randomUUID() }));
  const sig = createHmac("sha256", localSecret()).update(body).digest("base64url");
  return `mock_${body}.${sig}`;
}

export function readMockOrder(orderId: string): { notes: OrderNotes; amount: number; paymentId: string } | null {
  const m = /^mock_([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(orderId);
  if (!m) return null;
  const expected = Buffer.from(createHmac("sha256", localSecret()).update(m[1]!).digest("base64url"));
  const given = Buffer.from(m[2]!);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const data = JSON.parse(Buffer.from(m[1]!, "base64url").toString()) as OrderNotes & { amount: number };
  // Deterministic payment id → paying the same order twice credits once.
  const paymentId = `mock_pay_${createHash("sha256").update(orderId).digest("hex").slice(0, 24)}`;
  return { notes: data, amount: data.amount, paymentId };
}
