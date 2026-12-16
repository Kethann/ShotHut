import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

const require = createRequire(import.meta.url);
function load(file, deps = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, require: (name) => name in deps ? deps[name] : require(name), console, Date, Buffer });
  return exports;
}
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const pg = await PGlite.create({ extensions: { vector } });
try {
  await pg.exec(readFileSync("supabase/local/00_auth_shim.sql", "utf8"));
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) await pg.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  const q = async (sql, params) => (await pg.query(sql, params)).rows;
  const one = async (sql, params) => (await q(sql, params))[0] ?? null;
  const db = { q, one, tx: (fn) => pg.transaction((t) => fn(async (sql, params) => (await t.query(sql, params)).rows)) };
  const user = await one("insert into auth.users (email, encrypted_password) values ('plans@test.local', 'test') returning id");
  await q("insert into profiles (id, role, full_name, email) values ($1, 'super_admin', 'Test', 'plans@test.local')", [user.id]);
  let allowed = true;
  const auth = { HttpError, requireSuperAdmin: async () => { if (!allowed) throw new HttpError(403, "Super admin only."); return { userId: user.id, profile: { id: user.id } }; } };
  const billing = load("../lib/billing.ts");
  const deps = { "server-only": {}, "@/lib/auth": auth, "@/lib/db": db, "@/lib/billing": billing };
  const versions = load("../lib/plan-versions.ts", deps);
  deps["@/lib/plan-versions"] = versions;
  const plans = load("../lib/plans.ts", deps);
  deps["@/lib/plans"] = plans;
  const actions = load("../app/super-admin/plans/actions.ts", { ...deps, "next/cache": { revalidatePath() {} } });
  const scheduling = load("../lib/plan-scheduling.ts", deps);
  const payments = load("../lib/payments.ts", { ...deps, "@/lib/session-token": { localSecret: () => "test-only" } });
  await plans.reloadPlanCatalog();
  const { GB } = billing;
  const tenant = await one("insert into tenants (name, slug, category, plan_slab_id, renewal_plan_id, subscription_end, plan_storage_bytes) values ('Plan test', 'plan-test', 'wedding_studio', 'essential_12m', 'essential_12m', now() + interval '1 year', $1) returning *", [300 * GB]);
  const state = () => one("select * from tenants where id = $1", [tenant.id]);
  let creatorRole = "creator_admin";
  const wallet = load("../app/studio/wallet/actions.ts", { ...deps,
    "next/cache": { revalidatePath() {} }, "@/lib/plan-scheduling": scheduling,
    "@/lib/auth": { ...auth, requireCreator: async () => ({ tenant: await state(), profile: { role: creatorRole } }) },
  });
  creatorRole = "creator_staff";
  assert.equal((await wallet.scheduleNextPlan("professional_12m")).ok, false, "staff cannot schedule a purchase");
  assert.equal((await state()).scheduled_plan_id, null);
  creatorRole = "creator_admin";
  assert.equal((await wallet.scheduleNextPlan("professional_12m")).ok, true);
  assert.equal((await wallet.scheduleNextPlan(null)).ok, true);
  const input = { ...billing.builtInPlan("essential_12m"), active: true, priceInr: 30000, cameras: 3 };
  assert.equal((await actions.savePlan(input)).ok, true);
  let fresh = await state();
  assert.match(fresh.plan_slab_id, /^paid_/);
  assert.equal(fresh.renewal_plan_id, "essential_12m");
  assert.equal(billing.slabById(fresh.plan_slab_id).priceInr, 24999);
  assert.equal(billing.cameraLimit(fresh.plan_slab_id), 2);
  assert.equal(billing.slabById("essential_12m").priceInr, 30000);
  assert.equal(fresh.plan_storage_bytes, tenant.plan_storage_bytes);
  assert.equal(+new Date(fresh.subscription_end), +new Date(tenant.subscription_end));
  await assert.rejects(q("update plan_settings set cameras = 99 where slab_id = $1", [fresh.plan_slab_id]), /PAID_PLAN_IMMUTABLE/);
  await assert.rejects(q("delete from plan_settings where slab_id = $1", [fresh.plan_slab_id]), /PAID_PLAN_IMMUTABLE/);
  assert.equal((await actions.savePlan({ ...input, id: fresh.plan_slab_id })).ok, false);

  await scheduling.schedulePlan(tenant.id, "professional_12m");
  fresh = await state();
  assert.equal(fresh.scheduled_plan_id, "professional_12m");
  assert.equal(fresh.plan_storage_bytes, 300 * GB);
  assert.equal(billing.cameraLimit(fresh.plan_slab_id), 2);
  assert.equal((await one("select count(*)::int n from storage_and_billing_ledger where tenant_id = $1", [tenant.id])).n, 0);
  const adminActions = load("../app/super-admin/actions.ts", { ...deps,
    "next/cache": { revalidatePath() {} }, "@/lib/plan-scheduling": scheduling,
    "@/lib/branding": {}, "@/lib/config": {}, "@/lib/password": {}, "@/lib/plan-gates": {},
    "@/lib/storage": {}, "@/lib/tenant-host": {},
  });
  assert.equal((await adminActions.adminChangePlan({ tenant_id: tenant.id, kind: "upgrade", slab_id: "signature_12m", keep_addon_gb: 0, amount_inr: 10000, gateway: "upi_manual" })).ok, true);
  assert.equal((await state()).scheduled_plan_id, "signature_12m");
  assert.equal((await state()).plan_slab_id, fresh.plan_slab_id);
  assert.equal((await one("select count(*)::int n from storage_and_billing_ledger where tenant_id = $1", [tenant.id])).n, 0, "even an admin upgrade request cannot charge during the paid term");
  for (const purchase of [{ kind: "upgrade", slabId: "professional_12m" }, { kind: "renewal", slabId: "professional_12m", keepAddonGb: 0 }]) {
    assert.ok("error" in await payments.priceForCheckout(purchase, fresh));
  }
  await scheduling.schedulePlan(tenant.id, null);
  assert.equal((await state()).scheduled_plan_id, null);

  assert.equal((await actions.createPlan({ ...input, label: "Custom 6 months", months: 6, cameras: 4 })).ok, true);
  const custom = billing.CURRENT_PLANS.find((s) => s.label === "Custom 6 months");
  assert.ok(custom);
  assert.equal(custom.months, 6);
  assert.equal(custom.cameras, 4);
  await scheduling.schedulePlan(tenant.id, custom.id);
  assert.equal((await actions.deletePlan(custom.id)).ok, true);
  assert.ok(!billing.CURRENT_PLANS.some((s) => s.id === custom.id));
  await assert.rejects(scheduling.schedulePlan(tenant.id, custom.id), /no longer available/);
  allowed = false;
  for (const result of [await actions.createPlan(input), await actions.savePlan(input), await actions.deletePlan("essential_12m")]) assert.equal(result.ok, false);
  allowed = true;

  // The price and benefits agreed at checkout survive catalog edits and deletion.
  await q("update tenants set subscription_end = now() - interval '1 second', scheduled_plan_id = 'professional_12m' where id = $1", [tenant.id]);
  fresh = await state();
  await assert.rejects(scheduling.schedulePlan(tenant.id, "professional_12m"), /ended/);
  const purchase = await payments.priceForCheckout({ kind: "renewal", slabId: "professional_12m", keepAddonGb: 0 }, fresh);
  assert.ok(!("error" in purchase));
  assert.equal(purchase.amountInr, 44999);
  assert.match(purchase.slabId, /^paid_/);
  assert.equal((await actions.savePlan({ ...billing.builtInPlan("professional_12m"), active: true, priceInr: 60000, cameras: 8 })).ok, true);
  assert.equal((await actions.deletePlan("professional_12m")).ok, true);
  const args = { notes: payments.notesFor(tenant.id, user.id, purchase), paymentId: "plan-test-payment", paidPaise: 4499900, gateway: "razorpay", orderId: "test-order" };
  assert.equal((await payments.fulfilPayment(args)).duplicate, false);
  assert.equal((await payments.fulfilPayment(args)).duplicate, true);
  fresh = await state();
  assert.equal(fresh.plan_slab_id, purchase.slabId);
  assert.equal(fresh.scheduled_plan_id, null);
  assert.equal(fresh.renewal_plan_id, "professional_12m");
  assert.equal(fresh.plan_storage_bytes, 750 * GB);
  assert.equal(billing.cameraLimit(fresh.plan_slab_id), 4);
  assert.equal(billing.slabById(fresh.plan_slab_id).priceInr, 44999);
  assert.equal((await one("select count(*)::int n from storage_and_billing_ledger where tenant_id = $1", [tenant.id])).n, 1);
  assert.equal((await actions.deletePlan("signature_12m")).ok, true);
  assert.equal((await actions.deletePlan("essential_12m")).ok, false, "cannot remove the last available plan");
  console.log("✓ Plan CRUD, authorization, immutable paid terms, renewal scheduling without charges, checkout snapshots and payment idempotency");
} finally { await pg.close(); }
