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
  vm.runInNewContext(code, { exports, require: (name) => name in deps ? deps[name] : require(name), console, Date, Buffer, Response, URL });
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
  const tenant = await one("insert into tenants (name, slug, category, plan_slab_id, subscription_end, storage_limit_bytes) values ('Control test', 'control-test', 'wedding_studio', 'essential_12m', now() + interval '1 year', 1000000) returning *");
  const event = async (slug) => one("insert into live_events (tenant_id, title, event_slug, ftp_username, ftp_password_hash, ftp_password_encrypted) values ($1, 'Original', $2, $2, 'x', 'x') returning *", [tenant.id, slug]);
  const a = await event("controls-a"), b = await event("controls-b");
  const billing = load("../../shared/billing.ts");
  const auth = {
    HttpError, requireCreator: async () => ({ tenant, profile: { role: "creator_admin" } }),
    writeBlockReason: (t) => t.storage_used_bytes >= t.storage_limit_bytes ? "Storage is full." : null,
  };
  const gates = { requireLiveEvents: (t) => { if (!billing.entitlements(t.plan_slab_id).liveEvents) throw new HttpError(403, "Live events require a plan."); } };
  const pairing = load("../../backend/camera/pair.ts", { "server-only": {}, "@/backend/auth/session": auth, "@/shared/billing": billing, "@/backend/database/query": db, "@/backend/billing/plan-gates": gates });
  const refreshed = [];
  const actions = load("../../app/studio/events/actions.ts", {
    "next/cache": { revalidatePath: (path) => refreshed.push(path) }, "@/backend/auth/session": auth, "@/shared/billing": billing,
    "@/backend/database/query": { ...db, pgRaised: (e, message) => String(e?.message).includes(message) },
    "@/backend/camera/pair": pairing, "@/backend/auth/guest-access": { requirePrivateGallerySetup: () => {}, selfieOnlyReady: () => true },
    "@/backend/database/micro-cache": { forgetCached: () => {} }, "@/shared/expiry": {}, "@/backend/photo-ai/indexer": {},
    "@/backend/billing/plan-gates": gates, "@/backend/auth/password": { hashPassword: async () => "hash" }, "@/backend/auth/rate-limit": { rateLimit: async () => true },
    "@/backend/auth/secret-box": { randomSecret: () => "fixture", seal: () => "sealed" }, "@/backend/storage/storage": {}, "@/shared/utils": { slugify: () => "fixture" },
  });
  assert.equal((await actions.updateLiveEvent(a.id, { title: "Updated", couple_names: "Hosts", venue_name: "Venue", event_date: "2028-02-29" })).ok, true);
  let row = await one("select * from live_events where id = $1", [a.id]);
  assert.equal(row.title, "Updated");
  assert.equal(new Date(row.event_date).toISOString().slice(0, 10), "2028-02-29");
  assert.equal(row.event_slug, a.event_slug, "editing preserves existing links");
  assert.equal((await one("select title from live_events where id = $1", [b.id])).title, "Original");
  for (const date of ["2027-02-29", "2026-13-01", "bad", "0000-01-01"]) assert.equal((await actions.updateLiveEvent(a.id, { title: "Invalid", event_date: date })).ok, false);
  assert.equal((await one("select title from live_events where id = $1", [a.id])).title, "Updated");
  assert.equal((await actions.updateLiveEvent(a.id, { event_date: "", couple_names: "", venue_name: null })).ok, true);
  row = await one("select * from live_events where id = $1", [a.id]);
  assert.equal(row.event_date, null);
  assert.equal(row.couple_names, null);
  assert.equal(row.venue_name, null);
  assert.ok(refreshed.includes(`/gallery/${a.event_slug}`));
  assert.equal((await actions.updateLiveEvent(a.id, { guest_selfie_only: false })).ok, true);
  assert.equal((await actions.updateLiveEvent(a.id, { guest_selfie_only: true, face_search: true })).ok, true);
  const foreign = await one("insert into tenants (name, slug, category, subscription_end) values ('Other', 'control-other', 'wedding_studio', now() + interval '1 year') returning id");
  await q("update live_events set tenant_id = $2 where id = $1", [b.id, foreign.id]);
  assert.equal((await actions.updateLiveEvent(b.id, { title: "Forbidden" })).ok, false);
  await q("update live_events set tenant_id = $2 where id = $1", [b.id, tenant.id]);
  const noDate = await actions.createLiveEvent({ title: "No date", expiry: "never", allow_full_res_download: true, watermark_enabled: false });
  assert.equal(noDate.ok, true);
  assert.equal((await one("select event_date from live_events where id = $1", [noDate.data.id])).event_date, null);
  console.log("✓ Event edits persist, preserve links, validate real dates, clear optional fields and enforce studio ownership");

  // An event pass covers one event per term; a new term (renewal) allows the next one.
  const plain = { title: "Pass event", expiry: "never", allow_full_res_download: true, watermark_enabled: false };
  await q("update tenants set plan_slab_id = 'event_lite_3m', subscription_start = now() where id = $1", [tenant.id]);
  tenant.plan_slab_id = "event_lite_3m";
  assert.equal((await actions.createLiveEvent(plain)).ok, true, "a pass's first event");
  const passSecond = await actions.createLiveEvent(plain);
  assert.equal(passSecond.ok, false, "a pass's second event is refused");
  assert.match(passSecond.error, /event pass covers 1 event/);
  await q("update tenants set subscription_start = now() + interval '1 second' where id = $1", [tenant.id]);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await actions.createLiveEvent(plain)).ok, true, "the next pass term allows another event");
  await q("update tenants set plan_slab_id = 'essential_12m' where id = $1", [tenant.id]);
  tenant.plan_slab_id = "essential_12m";
  for (let i = 0; i < 3; i++) assert.equal((await actions.createLiveEvent(plain)).ok, true, "yearly plans: unlimited events");
  console.log("✓ Event passes allow one event per term; yearly plans are unlimited");

  const pending = async (n) => one("insert into paired_devices (device_code, user_code, code_expires_at) values ($1, $2, now() + interval '10 minutes') returning id", [`device-${n}`, String(n).padStart(6, "0")]);
  await pending(1);
  const first = await actions.pairCamera(a.id, "000001", "First");
  assert.equal(first.ok, true);
  const create = (n, ev) => one("select (public.create_camera_sync($1,$2,2,'Sony','Sony a7 IV','phone_bridge','Camera',$3,$4,null,'h','s')).id as id", [tenant.id, ev, String(n).padStart(6, "0"), `sync-${n}`]);
  const second = await create(2, a.id);
  await create(20, b.id);
  await create(21, b.id);
  await pending(3);
  const denied = await actions.pairCamera(a.id, "000003", "Third");
  assert.equal(denied.ok, false);
  assert.match(denied.error, /Disconnect a camera from this event/);
  await assert.rejects(create(4, a.id), /CAMERA_LIMIT/);
  await assert.rejects(create(22, b.id), /CAMERA_LIMIT/);
  assert.equal((await one("select status from paired_devices where user_code = '000003'")).status, "pending");
  assert.equal((await actions.disconnectCamera(a.id, second.id)).ok, true);
  assert.equal((await actions.pairCamera(a.id, "000003", "Replacement")).ok, true);
  assert.equal((await one("select count(*)::int n from paired_devices where event_id = $1 and status = 'paired'", [a.id])).n, 2);
  assert.equal((await one("select count(*)::int n from paired_devices where event_id = $1 and status = 'paired'", [b.id])).n, 2, "another event has its own full allowance");
  billing.applyPlanCatalog([{ ...billing.builtInPlan("essential_12m"), active: true, cameras: 3 }]);
  await q("update plan_settings set cameras = 3 where slab_id = 'essential_12m'");
  await pending(30);
  assert.equal((await actions.pairCamera(a.id, "000030", "Third on updated plan")).ok, true);
  await pending(31);
  assert.equal((await actions.pairCamera(a.id, "000031", "Fourth")).ok, false);
  billing.applyPlanCatalog([{ ...billing.builtInPlan("essential_12m"), active: true, cameras: 4 }]);
  await q("update plan_settings set cameras = 4 where slab_id = 'essential_12m'");
  assert.equal((await actions.pairCamera(a.id, "000031", "Fourth on updated plan")).ok, true);
  billing.applyPlanCatalog([]);
  await q("update plan_settings set cameras = 2 where slab_id = 'essential_12m'");
  await q("update paired_devices set status = 'revoked' where tenant_id = $1", [tenant.id]);
  const expiring = await create(5, a.id);
  await q("update paired_devices set sync_expires_at = now() - interval '1 minute' where id = $1", [expiring.id]);
  await create(6, a.id);
  assert.equal((await one("select status from paired_devices where id = $1", [expiring.id])).status, "expired");
  await pending(7);
  await q("update tenants set storage_used_bytes = storage_limit_bytes where id = $1", [tenant.id]);
  assert.equal((await actions.pairCamera(a.id, "000007", "Full storage")).ok, false);
  await assert.rejects(create(8, a.id), /STUDIO_BLOCKED/);
  await q("update tenants set storage_used_bytes = 0, status = 'active' where id = $1", [tenant.id]);
  await q("update live_events set status = 'paused' where id = $1", [a.id]);
  assert.equal((await actions.pairCamera(a.id, "000007", "Paused")).ok, false);
  await assert.rejects(create(8, a.id), /EVENT_CLOSED/);
  console.log("✓ Per-event camera limits follow two/three/four-camera plans; removal frees a slot, expiry and storage/event blocks enforced");

  const sync = load("../../backend/camera/sync.ts", {
    "server-only": {}, "@/backend/auth/session": auth, "@/shared/billing": billing,
    "@/backend/billing/plans": { syncPlanCatalog: async () => {} }, "@/shared/camera-catalog": load("../../shared/camera-catalog.ts"),
    "@/backend/database/query": { ...db, pgRaised: (e, message) => String(e.message).includes(message) },
    "@/backend/auth/password": { hashPassword: async () => "hash" }, "@/backend/auth/secret-box": { seal: () => "sealed", open: () => "password" },
  });
  const cameraOptions = { tenantId: tenant.id, eventId: b.id, planSlabId: "signature_12m", cameraId: "other-any" };
  const attempts = await Promise.allSettled([1, 2, 3].map(() => sync.createCameraSync(cameraOptions)));
  assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 2, "simultaneous pairing cannot exceed the current plan");
  assert.equal(attempts.find((r) => r.status === "rejected").reason.status, 409);
  await q("update tenants set plan_slab_id = 'professional_12m' where id = $1", [tenant.id]);
  await sync.createCameraSync({ ...cameraOptions, planSlabId: "essential_12m" });
  await sync.createCameraSync({ ...cameraOptions, planSlabId: "essential_12m" });
  assert.equal((await sync.listCameraSyncs(b.id, tenant.id)).length, 4, "sync reads the actual plan under its transaction lock");
  console.log("✓ Concurrent sync creation enforces the current database plan, including plan changes during a stale request");

  const jsonError = (e) => Response.json({ error: e.message }, { status: e.status ?? 500 });
  const ftp = load("../../app/api/device/ftp-auth/route.ts", {
    "@/backend/events/live": { isBridge: () => true }, "@/backend/database/query": db,
    "@/backend/auth/password": { verifyPassword: async () => true }, "@/backend/auth/rate-limit": { rateLimit: async () => true },
  });
  assert.equal((await ftp.POST(new Request("https://test/api/device/ftp-auth", { method: "POST", body: JSON.stringify({ username: a.ftp_username, password: "x" }) }))).status, 401, "shared event FTP login cannot bypass camera slots");
  let ingested = 0;
  const upload = load("../../app/api/events/[eventId]/photos/route.ts", {
    "@/backend/auth/guest-access": {}, "@/backend/database/micro-cache": {}, "@/backend/auth/session": { ...auth, jsonError }, "@/backend/database/query": db,
    "@/backend/camera/sync": { extendCameraSync: async () => {} },
    "@/backend/events/live": { isBridge: () => true, isUuid: (v) => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v), MAX_PHOTO_BYTES: 60000000, ingestPhoto: async () => { ingested++; return { id: "photo" }; } },
  });
  const post = (deviceId) => upload.POST(new Request("https://test/upload", { method: "POST", headers: deviceId ? { "x-device-id": deviceId } : {}, body: "test-photo" }), { params: Promise.resolve({ eventId: a.id }) });
  assert.equal((await post()).status, 401, "FTP must identify a paired camera");
  assert.equal((await post(second.id)).status, 401, "revoked camera cannot continue uploading");
  const liveDevice = await one("select id from paired_devices where event_id = $1 and status = 'paired'", [a.id]);
  assert.equal((await post(liveDevice.id)).status, 201);
  assert.equal(ingested, 1);
  console.log("✓ Shared FTP and revoked-camera uploads are rejected; a paired camera upload is accepted");
} finally {
  await pg.close();
}
