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
  await pg.exec(readFileSync("data/database/local/00_auth_shim.sql", "utf8"));
  for (const f of readdirSync("data/database/migrations").filter((f) => f.endsWith(".sql")).sort()) await pg.exec(readFileSync(`data/database/migrations/${f}`, "utf8"));
  const q = async (sql, params) => (await pg.query(sql, params)).rows;
  const one = async (sql, params) => (await q(sql, params))[0] ?? null;
  const db = { q, one, tx: (fn) => pg.transaction((t) => fn(async (sql, params) => (await t.query(sql, params)).rows)) };
  const user = await one("insert into auth.users (email, encrypted_password) values ('plans@test.local', 'test') returning id");
  await q("insert into profiles (id, role, full_name, email) values ($1, 'super_admin', 'Test', 'plans@test.local')", [user.id]);
  let allowed = true;
  const auth = { HttpError, requireSuperAdmin: async () => { if (!allowed) throw new HttpError(403, "Super admin only."); return { userId: user.id, profile: { id: user.id } }; } };
  const billing = load("../../shared/billing.ts");
  const deps = { "server-only": {}, "@/backend/auth/session": auth, "@/backend/database/query": db, "@/shared/billing": billing };
  const versions = load("../../backend/billing/plan-versions.ts", deps);
  deps["@/backend/billing/plan-versions"] = versions;
  const plans = load("../../backend/billing/plans.ts", deps);
  deps["@/backend/billing/plans"] = plans;
  const actions = load("../../app/super-admin/plans/actions.ts", { ...deps, "next/cache": { revalidatePath() {} } });
  const scheduling = load("../../backend/billing/plan-scheduling.ts", deps);
  const payments = load("../../backend/billing/payments.ts", { ...deps, "@/backend/auth/session-token": { localSecret: () => "test-only" } });
  await plans.reloadPlanCatalog();
  const { GB } = billing;
  const tenant = await one("insert into tenants (name, slug, category, plan_slab_id, renewal_plan_id, subscription_end, plan_storage_bytes) values ('Plan test', 'plan-test', 'wedding_studio', 'essential_12m', 'essential_12m', now() + interval '1 year', $1) returning *", [300 * GB]);
  const state = () => one("select * from tenants where id = $1", [tenant.id]);
  let creatorRole = "creator_admin";
  const wallet = load("../../app/studio/wallet/actions.ts", { ...deps,
    "next/cache": { revalidatePath() {} }, "@/backend/billing/plan-scheduling": scheduling,
    "@/backend/auth/session": { ...auth, requireCreator: async () => ({ tenant: await state(), profile: { role: creatorRole } }) },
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
  assert.equal(billing.slabById(fresh.plan_slab_id).priceInr, 12999);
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
  const adminActions = load("../../app/super-admin/actions.ts", { ...deps,
    "next/cache": { revalidatePath() {} }, "@/backend/billing/plan-scheduling": scheduling,
    "@/shared/branding": {}, "@/shared/config": {}, "@/backend/auth/password": {}, "@/backend/auth/account": {}, "@/backend/billing/plan-gates": {},
    "@/backend/storage/storage": {}, "@/backend/auth/tenant-host": {},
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
  assert.equal(purchase.amountInr, 24999);
  assert.match(purchase.slabId, /^paid_/);
  assert.equal((await actions.savePlan({ ...billing.builtInPlan("professional_12m"), active: true, priceInr: 60000, cameras: 8 })).ok, true);
  assert.equal((await actions.deletePlan("professional_12m")).ok, true);
  const args = { notes: payments.notesFor(tenant.id, user.id, purchase), paymentId: "plan-test-payment", paidPaise: 2499900, gateway: "razorpay", orderId: "test-order" };
  assert.equal((await payments.fulfilPayment(args)).duplicate, false);
  assert.equal((await payments.fulfilPayment(args)).duplicate, true);
  fresh = await state();
  assert.equal(fresh.plan_slab_id, purchase.slabId);
  assert.equal(fresh.scheduled_plan_id, null);
  assert.equal(fresh.renewal_plan_id, "professional_12m");
  assert.equal(fresh.plan_storage_bytes, 1000 * GB);
  assert.equal(billing.cameraLimit(fresh.plan_slab_id), 4);
  assert.equal(billing.slabById(fresh.plan_slab_id).priceInr, 24999);
  assert.equal((await one("select count(*)::int n from storage_and_billing_ledger where tenant_id = $1", [tenant.id])).n, 1);
  // Event pass: bought at checkout for one term only; runs 3 months and keeps its one-event limit when frozen.
  const passT = await one("insert into tenants (name, slug, category, plan_slab_id, renewal_plan_id, subscription_end, plan_storage_bytes) values ('Pass', 'pass-test', 'wedding_studio', 'essential_12m', 'essential_12m', now() - interval '1 day', $1) returning *", [0]);
  assert.ok("error" in await payments.priceForCheckout({ kind: "renewal", slabId: "event_lite_3m", keepAddonGb: 0, years: 2 }, passT), "a pass is one term");
  const pass = await payments.priceForCheckout({ kind: "renewal", slabId: "event_lite_3m", keepAddonGb: 0, years: 1 }, passT);
  assert.ok(!("error" in pass), JSON.stringify(pass));
  assert.equal(pass.amountInr, 799);
  assert.equal(pass.cycle, "3_months");
  await payments.fulfilPayment({ notes: payments.notesFor(passT.id, user.id, pass), paymentId: "pass-pay", paidPaise: 79900, gateway: "razorpay", orderId: "pass-order" });
  const afterPass = await one("select * from tenants where id = $1", [passT.id]);
  const monthsRun = (+new Date(afterPass.subscription_end) - Date.now()) / (30.44 * 86_400_000);
  assert.ok(monthsRun > 2.9 && monthsRun < 3.1, `pass runs ${monthsRun.toFixed(2)} months`);
  assert.equal(Number(afterPass.storage_limit_bytes), 30 * GB);
  assert.equal((await one("select max_events from plan_settings where slab_id = $1", [afterPass.plan_slab_id])).max_events, 1, "frozen pass keeps its limit");
  await plans.reloadPlanCatalog?.();
  assert.equal(billing.entitlements(afterPass.plan_slab_id).maxEvents, 1, "the studio's frozen pass allows one event");

  for (const id of ["signature_12m", "starter_12m", "event_lite_3m", "event_standard_3m", "event_wedding_6m"]) assert.equal((await actions.deletePlan(id)).ok, true, `remove ${id}`);
  assert.equal((await actions.deletePlan("essential_12m")).ok, false, "cannot remove the last available plan");

  // Multi-year renewal: N years of the plan, less the multi-year discount; the term runs N years.
  const T = await plans.termSettings(true);
  assert.equal(T.multiYearPercent, 10);
  const multi = await one("insert into tenants (name, slug, category, plan_slab_id, renewal_plan_id, subscription_end, plan_storage_bytes) values ('Multi', 'multi-test', 'wedding_studio', 'essential_12m', 'essential_12m', now() - interval '1 day', $1) returning *", [300 * GB]);
  const three = await payments.priceForCheckout({ kind: "renewal", slabId: "essential_12m", keepAddonGb: 0, years: 3 }, multi);
  assert.ok(!("error" in three), JSON.stringify(three));
  assert.equal(three.amountInr, Math.round(billing.slabById("essential_12m").priceInr * 3 * 0.9));
  assert.equal(three.years, 3);
  assert.ok("error" in await payments.priceForCheckout({ kind: "renewal", slabId: "essential_12m", keepAddonGb: 0, years: 9 }, multi), "longer than the longest term");
  await payments.fulfilPayment({ notes: payments.notesFor(multi.id, user.id, three), paymentId: "multi-pay", paidPaise: three.amountInr * 100, gateway: "razorpay", orderId: "multi-order" });
  const afterMulti = await one("select subscription_end from tenants where id = $1", [multi.id]);
  const yearsRun = (+new Date(afterMulti.subscription_end) - Date.now()) / (365.25 * 86_400_000);
  assert.ok(yearsRun > 2.95 && yearsRun < 3.05, `3-year renewal runs ${yearsRun.toFixed(2)} years`);


  // Custom plan: from 1 year, priced from the rates, frozen as its own plan.
  const spec = { gb: 500, cameras: 3, arAlbumsPerYear: 30, teamLogins: 5 };
  const cust = await one("insert into tenants (name, slug, category, plan_slab_id, renewal_plan_id, subscription_end, plan_storage_bytes) values ('Cust', 'cust-test', 'wedding_studio', 'essential_12m', 'essential_12m', now() - interval '1 day', $1) returning *", [300 * GB]);
  assert.ok("error" in await payments.priceForCheckout({ kind: "custom", spec, years: 0 }, cust), "at least 1 year");
  assert.ok("error" in await payments.priceForCheckout({ kind: "custom", spec, years: 9 }, cust), "not longer than the longest term");
  assert.ok("error" in await payments.priceForCheckout({ kind: "custom", spec: { ...spec, gb: 250 }, years: 2 }, cust));
  const cq = await payments.priceForCheckout({ kind: "custom", spec, years: 2 }, cust);
  assert.ok(!("error" in cq), JSON.stringify(cq));
  assert.equal(cq.amountInr, billing.customQuote(spec, 2, T).totalInr);
  assert.match(cq.slabId, /^byo_/);
  await payments.fulfilPayment({ notes: payments.notesFor(cust.id, user.id, cq), paymentId: "cust-pay", paidPaise: cq.amountInr * 100, gateway: "razorpay", orderId: "cust-order" });
  const afterCust = await one("select * from tenants where id = $1", [cust.id]);
  assert.equal(afterCust.plan_slab_id, cq.slabId);
  assert.equal(afterCust.plan_storage_bytes, 500 * GB);
  assert.equal(billing.cameraLimit(afterCust.plan_slab_id), 3);
  assert.equal(billing.entitlements(afterCust.plan_slab_id).teamLogins, 5);
  await assert.rejects(q("update plan_settings set cameras = 9 where slab_id = $1", [cq.slabId]), /PAID_PLAN_IMMUTABLE/);
  assert.ok(!billing.CURRENT_PLANS.some((s) => s.id === cq.slabId), "a custom plan is never listed for sale");
  // AR-only custom plan: no cameras, AR albums on, live galleries off.
  const lab = await one("insert into tenants (name, slug, category, plan_slab_id, renewal_plan_id, subscription_end, plan_storage_bytes) values ('Lab', 'lab-test', 'album_lab', 'essential_12m', 'essential_12m', now() - interval '1 day', $1) returning *", [100 * GB]);
  const arSpec = { gb: 100, cameras: 0, arAlbumsPerYear: 60, teamLogins: 2, live: false };
  assert.ok("error" in await payments.priceForCheckout({ kind: "custom", spec: { ...arSpec, cameras: 2 }, years: 1 }, lab), "AR-only plans have no cameras");
  const lq = await payments.priceForCheckout({ kind: "custom", spec: arSpec, years: 1 }, lab);
  assert.ok(!("error" in lq), JSON.stringify(lq));
  assert.equal(lq.amountInr, billing.customQuote(arSpec, 1, T).totalInr);
  await payments.fulfilPayment({ notes: payments.notesFor(lab.id, user.id, lq), paymentId: "lab-pay", paidPaise: lq.amountInr * 100, gateway: "razorpay", orderId: "lab-order" });
  const afterLab = await one("select * from tenants where id = $1", [lab.id]);
  const labPlan = billing.entitlements(afterLab.plan_slab_id);
  assert.equal(labPlan.mode, "ar_only");
  assert.equal(labPlan.liveEvents, false);
  assert.equal(labPlan.arAlbums, true);
  assert.equal(labPlan.cameras, 0);
  assert.equal(T.customPer100GbBulkInr, 2349, "bulk storage rate comes from the database");
  assert.equal(T.customSelfieInr, 999, "selfie search rate comes from the database");
  assert.equal(T.customAiSortInr, 799, "AI Sort rate comes from the database");
  // A custom plan without selfie search or AI Sort: saved with the features off, so the studio gets neither.
  const lean = await one("insert into tenants (name, slug, category, plan_slab_id, renewal_plan_id, subscription_end, plan_storage_bytes) values ('Lean', 'lean-test', 'wedding_studio', 'essential_12m', 'essential_12m', now() - interval '1 day', 0) returning *");
  const leanSpec = { gb: 100, cameras: 0, arAlbumsPerYear: 0, teamLogins: 1, live: true, selfie: false, aiSort: false };
  const leanQ = await payments.priceForCheckout({ kind: "custom", spec: leanSpec, years: 1 }, lean);
  assert.ok(!("error" in leanQ), JSON.stringify(leanQ));
  assert.equal(leanQ.amountInr, billing.CUSTOM_MIN_YEARLY_INR, "the smallest custom plan pays the minimum");
  await payments.fulfilPayment({ notes: payments.notesFor(lean.id, user.id, leanQ), paymentId: "lean-pay", paidPaise: leanQ.amountInr * 100, gateway: "razorpay", orderId: "lean-order" });
  const leanRow = await one("select t.plan_slab_id, f.* from tenants t, public.tenant_ai_features(t.id) f where t.id = $1", [lean.id]);
  assert.equal(leanRow.selfie_search, false);
  assert.equal(leanRow.ai_sort, false);
  const leanEnt = billing.entitlements(leanRow.plan_slab_id);
  assert.ok(leanEnt.liveEvents && !leanEnt.selfieSearch && !leanEnt.aiSort, "plan catalog sees the features off");
  assert.equal((await one("select f.selfie_search from tenants t, public.tenant_ai_features(t.id) f where t.id = $1", [tenant.id])).selfie_search, true, "ready plans keep selfie search");
  // The AI worker leaves that studio's photos alone; other studios' photos still wait for it.
  const photoFor = async (tenantId, slug) => {
    const ev = await one("insert into live_events (tenant_id, title, event_slug, ftp_username, ftp_password_hash, ftp_password_encrypted) values ($1, 'AI', $2, $2, 'x', 'x') returning id", [tenantId, slug]);
    return one(`insert into event_photos (tenant_id, event_id, file_hash, full_res_r2_key, full_res_url, full_res_bytes, thumb_r2_key, thumb_url, thumb_bytes, width, height, index_status)
      values ($1, $2, md5($3) || md5($3), 'k', 'u', 1, 't', 'u', 1, 10, 10, 'pending') returning id`, [tenantId, ev.id, slug]);
  };
  const leanPhoto = await photoFor(lean.id, "ai-lean"), fullPhoto = await photoFor(tenant.id, "ai-full");
  assert.ok((await one("select public.skip_photos_without_ai() as n")).n >= 1);
  assert.equal((await one("select index_status from event_photos where id = $1", [leanPhoto.id])).index_status, "skipped", "no AI work for a plan without AI");
  assert.equal((await one("select index_status from event_photos where id = $1", [fullPhoto.id])).index_status, "pending", "plans with AI still get it");
  assert.equal((await actions.saveTermSettings({ ...T, customMinYears: 0 })).ok, false, "custom plans run for at least 1 year");
  assert.equal((await actions.saveTermSettings({ ...T, customPer100GbBulkInr: 0 })).ok, false, "bulk storage must have a price");
  assert.equal((await actions.saveTermSettings({ ...T, multiYearPercent: 60 })).ok, false);
  assert.equal((await actions.saveTermSettings({ ...T, multiYearPercent: 15 })).ok, true);
  assert.equal((await plans.termSettings(true)).multiYearPercent, 15);

  // Abandoned direct uploads: files never recorded in an album are removed after a day; recorded ones are kept.
  {
    const removedKeys = [];
    const uploads = load("../../backend/storage/upload-reservations.ts", { ...deps, "@/backend/storage/storage": { storage: async () => ({ deleteObject: async (k) => { removedKeys.push(k); } }) } });
    const proj = await one("insert into projects (tenant_id, title) values ($1, 'Sweep') returning id", [tenant.id]);
    const keyFor = (n) => `tenants/${tenant.id}/projects/${proj.id}/target_crop/${n}.jpg`;
    for (const n of ["lost", "kept", "fresh"]) await uploads.reserveUpload(tenant.id, keyFor(n), 1000);
    await q("insert into media_assets (tenant_id, project_id, asset_type, r2_key, public_url, file_size_bytes) values ($1, $2, 'target_crop', $3, 'x', 1000)", [tenant.id, proj.id, keyFor("kept")]);
    await q("update upload_reservations set created_at = now() - interval '2 days' where r2_key <> $1", [keyFor("fresh")]);
    assert.equal(await uploads.sweepAbandonedUploads(), 1);
    assert.deepEqual(removedKeys, [keyFor("lost")], "only the never-recorded upload is deleted from storage");
    assert.deepEqual((await q("select r2_key from upload_reservations")).map((r) => r.r2_key), [keyFor("fresh")], "today's upload is left alone");
  }

  // Team logins are limited by the plan, owner included (Essential: 3).
  const small = await one("insert into tenants (name, slug, category, plan_slab_id, subscription_end) values ('Team test', 'team-test', 'wedding_studio', 'essential_12m', now() + interval '1 year') returning *");
  const ownerUser = await one("insert into auth.users (email, encrypted_password) values ('owner@team.test', 'x') returning id");
  await q("insert into profiles (id, role, tenant_id, full_name, email) values ($1, 'creator_admin', $2, 'Owner', 'owner@team.test')", [ownerUser.id, small.id]);
  const { z } = require("zod");
  const team = load("../../app/studio/team-actions.ts", {
    "next/cache": { revalidatePath() {} },
    "@/backend/auth/session": { HttpError, requireCreator: async () => ({ tenant: await one("select * from tenants where id = $1", [small.id]), profile: { role: "creator_admin" } }) },
    "@/shared/config": { IS_LOCAL: true },
    "@/backend/database/query": { ...db, pgRaised: () => false },
    "@/backend/auth/account": { NewPassword: z.string().min(8), setUserPassword: async () => {} },
    "@/backend/auth/password": { hashPassword: async () => "x" },
    "@/shared/billing": billing,
  });
  const member = (n) => ({ full_name: `Editor ${n}`, email: `editor${n}@team.test`, role: "creator_editor", password: "Temp@12345" });
  assert.equal(billing.entitlements("essential_12m").teamLogins, 3);
  assert.equal((await team.addTeamMember(member(1))).ok, true);
  assert.equal((await team.addTeamMember(member(2))).ok, true);
  const over = await team.addTeamMember(member(3));
  assert.equal(over.ok, false, "a 4th login on Essential is refused");
  assert.match(over.error, /includes 3 logins/);
  assert.equal((await one("select count(*)::int n from profiles where tenant_id = $1", [small.id])).n, 3);
  await q("update tenants set plan_slab_id = 'signature_12m' where id = $1", [small.id]);
  assert.equal((await team.addTeamMember(member(3))).ok, true, "a bigger plan allows more logins");
  console.log("✓ Plan CRUD, authorization, immutable paid terms, renewal scheduling without charges, checkout snapshots payment idempotency, multi-year and custom plans, and team login limits");
} finally { await pg.close(); }
