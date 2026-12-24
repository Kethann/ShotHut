import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(file, mocks) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, require: (name) => name in mocks ? mocks[name] : require(name), Response, Buffer, console: { error() {} } });
  return exports;
}

let writes = 0;
const payments = load("../../backend/billing/payments.ts", {
  "server-only": {}, "@/shared/billing": {}, "@/backend/billing/plans": {}, "@/backend/billing/plan-versions": {},
  "@/backend/auth/session-token": { localSecret: () => "test-only-secret" },
  "@/backend/database/query": { one: async () => { writes++; return { r: { duplicate: false } }; } },
});
const notes = { tenant_id: "tenant", user_id: "user", event: "storage_credit_recharge", bytes: "100", amount_inr: "10", description: "test" };
const args = { notes, paymentId: "pay_test", paidPaise: 1000, gateway: "razorpay", orderId: "order_test" };
for (const paidPaise of [NaN, Infinity, -1, 0, 1.5, 999]) await assert.rejects(payments.fulfilPayment({ ...args, paidPaise }));
for (const amount_inr of ["0", "-10", "NaN", "Infinity"]) await assert.rejects(payments.fulfilPayment({ ...args, notes: { ...notes, amount_inr } }));
await assert.rejects(payments.fulfilPayment({ ...args, notes: { ...notes, bytes: "1.5" } }));
assert.equal(writes, 0, "invalid payment values cannot reach billing writes");
await payments.fulfilPayment(args);
assert.equal(writes, 1);
const orders = Array.from({ length: 100 }, () => payments.createMockOrder(notes, 10));
assert.equal(new Set(orders).size, 100);
assert.equal(payments.readMockOrder(orders[0]).paymentId, payments.readMockOrder(orders[0]).paymentId);
assert.equal(payments.readMockOrder(orders[0] + "x"), null);

let credits = 0, captures = 0, lookups = 0;
let signature = true;
let order = { id: "order_test", amount: 1000, currency: "INR", notes };
let payment = { id: "pay_test", order_id: "order_test", amount: 1000, currency: "INR", status: "authorized" };
const gateway = {
  verifyWebhookSignature: () => signature, verifyCheckoutSignature: () => signature,
  fetchRazorpayOrder: async () => { lookups++; return order; },
  fetchRazorpayPayment: async () => payment,
  ensureCaptured: async (p) => { captures++; return { ...p, status: "captured" }; },
};
const fulfil = async ({ notes: n }) => { assert.equal(n, notes); credits++; return { duplicate: credits > 1 }; };
const webhook = load("../../app/api/payments/razorpay/webhook/route.ts", {
  "@/shared/config": { PAYMENTS_MODE: "razorpay" }, "@/backend/billing/payments": { fulfilPayment: fulfil }, "@/backend/billing/razorpay": gateway,
});
const hook = (raw) => webhook.POST(new Request("http://localhost/test", { method: "POST", headers: { "x-razorpay-signature": "test" }, body: raw }));
for (const raw of ["{", "null", "[]", JSON.stringify({ event: "payment.captured" }), JSON.stringify({ event: "payment.captured", payload: {} })]) assert.equal((await hook(raw)).status, 400);
assert.equal((await hook(JSON.stringify({ event: "unrelated" }))).status, 200);
signature = false;
assert.equal((await hook("{}")).status, 401);
signature = true;
const payload = () => JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { ...payment, status: "captured", notes: { tenant_id: "wrong" } } } } });
order = { ...order, amount: 2000 };
assert.equal((await hook(payload())).status, 400);
assert.equal(credits, 0);
order = { ...order, amount: 1000 };
assert.equal((await hook(payload())).status, 200);
assert.equal((await (await hook(payload())).json()).duplicate, true);
assert.equal(lookups, 3, "fulfilment always loads the authoritative order");

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const verify = load("../../app/api/payments/razorpay/verify/route.ts", {
  "@/shared/config": { PAYMENTS_MODE: "razorpay" }, "@/backend/billing/payments": { fulfilPayment: fulfil }, "@/backend/billing/razorpay": gateway,
  "@/backend/auth/session": { HttpError, requireCreator: async () => ({ tenant: { id: "tenant" } }), jsonError: (e) => Response.json({ error: e.message }, { status: e.status ?? 500 }) },
});
const checkout = () => verify.POST(new Request("http://localhost/test", { method: "POST", body: JSON.stringify({ razorpay_order_id: "order_test", razorpay_payment_id: "pay_test", razorpay_signature: "test-signature" }) }));
for (const mismatch of [{ order_id: "other" }, { currency: "USD" }, { amount: 999 }]) {
  const original = payment;
  payment = { ...payment, ...mismatch };
  assert.equal((await checkout()).status, 400);
  payment = original;
}
assert.equal(captures, 0, "mismatched payments are rejected before capture");
assert.equal((await checkout()).status, 200);
assert.equal(captures, 1);
console.log("✓ Payment validation, authoritative order lookup, capture checks, webhook retry delegation and unique mock orders");
