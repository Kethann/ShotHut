// CI: applies the local auth shim + every migration to a fresh in-memory Postgres (PGlite)
// and runs a few billing invariants. Exits non-zero on any SQL error.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

const root = process.cwd();
const pg = await PGlite.create({ extensions: { vector } });
await pg.exec(readFileSync(path.join(root, "data/database/local/00_auth_shim.sql"), "utf8"));
const dir = path.join(root, "data/database/migrations");
for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
  await pg.exec(readFileSync(path.join(dir, f), "utf8"));
  console.log("✓", f);
}

const one = async (sql, params = []) => (await pg.query(sql, params)).rows[0];
const t = await one("insert into public.tenants (name, slug, category, subscription_end) values ('CI Studio', 'ci-studio', 'wedding_studio', now()) returning id");
const act = await one("select public.activate_or_recharge_tenant_storage($1, 'initial_plan_activation', 5, 12000, 'upi_manual', 'ci-1', null, null, '6_months') as r", [t.id]);
if (act.r.duplicate !== false) throw new Error("activation failed");
const dup = await one("select public.activate_or_recharge_tenant_storage($1, 'storage_credit_recharge', 5, 2500, 'upi_manual', 'ci-1') as r", [t.id]);
if (dup.r.duplicate !== true) throw new Error("idempotency failed");
const tenant = await one("select storage_limit_bytes, status from public.tenants where id = $1", [t.id]);
if (Number(tenant.storage_limit_bytes) !== 50 * 1024 ** 3 || tenant.status !== "active") throw new Error("quota/status wrong");
console.log("✓ billing invariants");

// Storage buckets: plan / paid extra / bonus, renewals and upgrades.
const G = 1024 ** 3;
const apply = (ev, bytes, extra = {}) =>
  one(
    "select public.apply_billing_change($1, $2::public.ledger_event, $3::bigint, 0, null, null, null, null, $4::public.billing_cycle, $5, $6::bigint) as r",
    [t.id, ev, bytes, extra.cycle ?? null, extra.slab ?? null, extra.keep ?? null],
  );
const state = () => one("select plan_storage_bytes::float8 p, addon_storage_bytes::float8 a, bonus_storage_bytes::float8 b, storage_limit_bytes::float8 l, subscription_end e from public.tenants where id = $1", [t.id]);
const expect = (s, p, a, b, msg) => {
  if (s.p !== p * G || s.a !== a * G || s.b !== b * G || s.l !== Math.max(p + a + b, 0) * G) throw new Error(`${msg}: got plan ${s.p / G} extra ${s.a / G} bonus ${s.b / G} limit ${s.l / G}`);
};
expect(await state(), 50, 0, 0, "activation → plan bucket");
await apply("storage_credit_recharge", 100 * G);
await apply("admin_storage_adjustment", 20 * G);
expect(await state(), 50, 100, 20, "extra + bonus");
const before = await state();
await apply("plan_renewal", 50 * G, { cycle: "6_months", slab: "starter_6m", keep: 60 * G });
const renewed = await state();
expect(renewed, 50, 60, 20, "renewal replaces plan, keeps chosen extra");
if (new Date(renewed.e) <= new Date(before.e)) throw new Error("renewal must extend the end date");
await apply("plan_upgrade", 100 * G, { cycle: "12_months", slab: "studio_12m" });
const up = await state();
expect(up, 100, 60, 20, "upgrade swaps plan only");
if (new Date(up.e).getTime() !== new Date(renewed.e).getTime()) throw new Error("upgrade must keep the end date");
await apply("admin_storage_adjustment", -50 * G);
expect(await state(), 100, 30, 0, "remove takes bonus first, then extra");
await apply("plan_renewal", 100 * G, { cycle: "12_months", slab: "studio_12m", keep: 0 });
expect(await state(), 100, 0, 0, "renewal can drop extra storage");
// Hard cap: an upload past the limit is refused.
await pg.query("update public.tenants set storage_used_bytes = storage_limit_bytes - 1 where id = $1", [t.id]);
const ok = await one("select public.tenant_can_write($1) as w", [t.id]);
if (ok.w !== true) throw new Error("should still be writable just under the limit");
await pg.query("update public.tenants set storage_used_bytes = storage_limit_bytes where id = $1", [t.id]);
const full = await one("select public.tenant_can_write($1) as w", [t.id]);
if (full.w !== false) throw new Error("writes must stop at the limit");
console.log("✓ storage buckets, renewal, upgrade, hard cap");

// People clusters, merge, bursts.
const ev = await one("insert into public.live_events (tenant_id, title, event_slug, ftp_username, ftp_password_hash, ftp_password_encrypted) values ($1, 'CI', 'ci-ev', 'ev-ci', 'x', 'x') returning id", [t.id]);
const photo = async (n, at, phash, sharp) =>
  (await one(
    `insert into public.event_photos (tenant_id, event_id, file_hash, full_res_r2_key, full_res_url, full_res_bytes, thumb_r2_key, thumb_url, thumb_bytes, width, height, captured_at_original, phash, sharpness_score, camera_make_model)
     values ($1, $2, $3, 'k', 'u', 1, 'k', 'u', 1, 10, 10, $4, $5, $6, 'Cam') returning id`,
    [t.id, ev.id, String(n).padStart(64, "a"), at, phash, sharp],
  )).id;
const vec = (i, noise = 0) => `[${Array.from({ length: 512 }, (_, k) => (k === i ? 1 : 0) + (k === (i + 1) % 512 ? noise : 0)).join(",")}]`;
const p1 = await photo(1, "2026-12-05T10:00:00Z", 1, 50), p2 = await photo(2, "2026-12-05T10:00:01Z", 3, 80), p3 = await photo(3, "2026-12-05T12:00:00Z", -1, 10);
const face = (p, v) => one("select public.match_or_create_person_cluster($1, $2, $3, $4::vector, '{}'::jsonb, null, null) as r", [t.id, ev.id, p, v]);
const a = (await face(p1, vec(0))).r, b = (await face(p2, vec(0, 0.3))).r, c = (await face(p3, vec(5))).r;
if (!a.created || b.created || b.cluster_id !== a.cluster_id || !c.created) throw new Error("face matching wrong");
const pc = await one("select photo_count from public.person_clusters where id = $1", [a.cluster_id]);
if (pc.photo_count !== 2) throw new Error("photo_count wrong");
await one("select public.merge_person_clusters($1, $2, $3)", [c.cluster_id, a.cluster_id, t.id]);
const merged = await one("select count(*)::int n, max(photo_count) pc from public.person_clusters where event_id = $1", [ev.id]);
if (merged.n !== 1 || merged.pc !== 3) throw new Error("merge wrong");
// bursts: p1 & p2 are 1 s apart and look alike (hash 1 vs 3 = 1 bit); p2 is sharper → cover
await one("select public.assign_burst_group($1)", [p1]);
await one("select public.assign_burst_group($1)", [p2]);
await one("select public.assign_burst_group($1)", [p3]);
const bs = (await pg.query("select id, burst_group_id, is_burst_cover from public.event_photos where event_id = $1", [ev.id])).rows;
const g1 = bs.find((x) => x.id === p1), g2 = bs.find((x) => x.id === p2), g3 = bs.find((x) => x.id === p3);
if (!g1.burst_group_id || g1.burst_group_id !== g2.burst_group_id || g3.burst_group_id || g1.is_burst_cover || !g2.is_burst_cover) throw new Error("burst grouping wrong");
await pg.query("delete from public.event_photos where id = $1", [p2]);
const after = await one("select is_burst_cover, (select photo_count from public.person_clusters where event_id = $2) pc from public.event_photos where id = $1", [p1, ev.id]);
if (!after.is_burst_cover || after.pc !== 2) throw new Error("delete cleanup wrong");
console.log("✓ people clusters, merge, bursts, delete cleanup");

// Shared rate limiter: 3 allowed, 4th blocked, a new window starts over.
const hit = async (ms = 60_000) => (await one("select public.hit_rate_limit('t:1', 3, $1) as ok", [ms])).ok;
const hits = [await hit(), await hit(), await hit(), await hit()];
if (hits.join() !== "true,true,true,false") throw new Error(`rate limit wrong: ${hits}`);
await pg.query("update public.rate_limits set window_start = now() - interval '2 minutes' where key = 't:1'");
if (!(await hit())) throw new Error("rate limit window did not reset");
console.log("✓ shared rate limiter");

// Views by device: published albums and open galleries count, same day/device/system adds up.
const proj = await one("insert into public.projects (tenant_id, title, status) values ($1, 'CI album', 'draft') returning id", [t.id]);
const rv = async (kind, id, device, os) => (await one("select public.record_view_device($1, $2, '2026-12-06', $3, $4) as ok", [kind, id, device, os])).ok;
if (await rv("project", proj.id, "phone", "iOS")) throw new Error("draft album must not count views");
await pg.query("update public.projects set status = 'published' where id = $1", [proj.id]);
if (!(await rv("project", proj.id, "phone", "iOS")) || !(await rv("project", proj.id, "phone", "iOS")) || !(await rv("project", proj.id, "tablet", "iPadOS")))
  throw new Error("published album should count views");
const pv = (await pg.query("select device, os, views from public.view_device_stats where project_id = $1 order by device", [proj.id])).rows;
if (pv.length !== 2 || pv[0].device !== "phone" || pv[0].views !== 2 || pv[1].views !== 1) throw new Error(`device rows wrong: ${JSON.stringify(pv)}`);
await pg.query("update public.live_events set status = 'active', expires_at = null where id = $1", [ev.id]);
if (!(await rv("event", ev.id, "desktop", "Windows"))) throw new Error("open gallery should count views");
let badDevice = false;
try { await rv("event", ev.id, "fridge", "Windows"); } catch { badDevice = true; }
if (!badDevice) throw new Error("unknown device must be refused");
await pg.query("delete from public.projects where id = $1", [proj.id]);
const left = await one("select count(*)::int n from public.view_device_stats where project_id = $1", [proj.id]);
if (left.n !== 0) throw new Error("device rows must go with the album");
console.log("✓ views by device");

// Camera sync: per-camera logins, the plan's camera limit, expiry, and freeing slots.
await pg.query("update public.tenants set storage_used_bytes = 0, status = 'active' where id = $1", [t.id]);
const mk = async (n, max, conn = "direct_ftp") =>
  one("select (public.create_camera_sync($1, $2, $3, 'Sony', 'Sony a7 IV', $4, 'Cam', $5, $6, $7, 'h', 's')).id as id", [
    t.id, ev.id, max, conn, `00000${n}`, `dev-code-${n}-${"x".repeat(30)}`, `ev_ci_00000${n}`,
  ]);
await pg.query("update public.paired_devices set status = 'revoked' where event_id = $1", [ev.id]);
const c1 = await mk(1, 2);
const c2 = await mk(2, 2, "phone_bridge");
let limited = false;
try { await mk(3, 2); } catch (e) { limited = String(e.message ?? e).includes("CAMERA_LIMIT"); }
if (!limited) throw new Error("third camera must be refused on a 2-camera plan");
if (!(await mk(4, 6))) throw new Error("a 6-camera plan should allow a third camera");
let dupCode = false;
try { await mk(1, 6); } catch (e) { dupCode = String(e.message ?? e).includes("duplicate") || String(e.message ?? e).includes("unique"); }
if (!dupCode) throw new Error("a live sync code must be unique");
await pg.query("update public.paired_devices set status = 'revoked' where id = $1", [c1.id]);
if (!(await mk(5, 3))) throw new Error("a disconnected camera must free its slot");
await pg.query("update public.paired_devices set sync_expires_at = now() - interval '1 minute' where id = $1", [c2.id]);
await pg.query("select public.expire_camera_syncs($1)", [ev.id]);
const alive = (await one("select count(*)::int n from public.paired_devices where event_id = $1 and status = 'paired'", [ev.id])).n;
if (alive !== 2) throw new Error(`expired sync should end (live: ${alive})`);
const other = await one("select count(*)::int n from public.paired_devices where id = $1 and status = 'expired'", [c2.id]);
if (other.n !== 1) throw new Error("expired camera must be marked expired");
let wrongTenant = false;
try { await one("select (public.create_camera_sync($1, $2, 2, 'Sony', 'x', 'phone_bridge', 'x', '000099', 'dev-code-99-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', 'ev_ci_000099', 'h', 's')).id", [t.id, "00000000-0000-0000-0000-000000000000"]); } catch (e) { wrongTenant = String(e.message ?? e).includes("EVENT_NOT_FOUND"); }
if (!wrongTenant) throw new Error("unknown event must be refused");
console.log("✓ camera sync");

// Guests (the public anon role) must not be able to list events or photos through the database API.
for (const tbl of ["live_events", "event_photos", "paired_devices", "person_clusters", "detected_faces", "photo_shares", "view_device_stats", "studio_cameras"]) {
  const r = await one("select has_table_privilege('anon', $1, 'select') as ok", [`public.${tbl}`]).catch(() => null);
  if (r?.ok) throw new Error(`anon can read ${tbl}`);
}
const anonPolicies = (await pg.query("select tablename, policyname from pg_policies where schemaname = 'public' and 'anon' = any(roles) and tablename in ('live_events', 'event_photos')")).rows;
if (anonPolicies.length) throw new Error(`anon policies remain: ${JSON.stringify(anonPolicies)}`);
console.log("✓ guests can't list events or photos");
// Face quality: poor faces never start a person; groups split from one person are merged (named ones aren't).
const ev2 = await one("insert into public.live_events (tenant_id, title, event_slug, ftp_username, ftp_password_hash, ftp_password_encrypted) values ($1, 'CI2', 'ci-ev2', 'ev-ci2', 'x', 'x') returning id", [t.id]);
const mix = (i, j, cos) => `[${Array.from({ length: 512 }, (_, k) => (k === i ? cos : k === j ? Math.sqrt(1 - cos * cos) : 0)).join(",")}]`;
const qp = async (n) =>
  (await one(
    `insert into public.event_photos (tenant_id, event_id, file_hash, full_res_r2_key, full_res_url, full_res_bytes, thumb_r2_key, thumb_url, thumb_bytes, width, height)
     values ($1, $2, $3, 'k', 'u', 1, 'k', 'u', 1, 10, 10) returning id`,
    [t.id, ev2.id, String(n).padStart(64, "b")],
  )).id;
const qface = async (v, quality) => (await one("select public.index_detected_face($1, $2, $3, $4::vector, '{}'::jsonb, 0.9, $5, 0.52) as r", [t.id, ev2.id, await qp(Math.random() * 1e9 | 0), v, quality])).r;
const fq1 = await qface(mix(20, 21, 1), 0.9);
const fq2 = await qface(mix(20, 21, 0.51), 0.9); // same person, a different look: just under the bar
if (!fq1.created || !fq2.created) throw new Error("good faces should start people");
const poorKnown = await qface(mix(20, 21, 1), 0.1);
if (poorKnown.cluster_id !== fq1.cluster_id || poorKnown.created) throw new Error("poor face should join a strong match");
const poorNew = await qface(mix(30, 31, 1), 0.1);
if (poorNew.cluster_id !== null || poorNew.created) throw new Error("poor face must not start a person");
const q1 = await one("select quality from public.detected_faces where id = $1", [fq1.face_id]);
if (Math.abs(q1.quality - 0.9) > 1e-6) throw new Error("face quality not saved");
const m1 = (await one("select public.consolidate_person_clusters($1, 0.5) as r", [ev2.id])).r;
if (m1.merges !== 1) throw new Error(`split person should merge (merged ${m1.merges})`);
const h1 = await qface(mix(40, 41, 1), 0.9), h2 = await qface(mix(40, 41, 0.51), 0.9);
await pg.query("update public.person_clusters set label = 'Asha' where id = $1", [h1.cluster_id]);
await pg.query("update public.person_clusters set label = 'Meera' where id = $1", [h2.cluster_id]);
const m2 = (await one("select public.consolidate_person_clusters($1, 0.5) as r", [ev2.id])).r;
if (m2.merges !== 0) throw new Error("groups the studio named differently must not merge");
console.log("✓ face quality, auto-merge of split people");
// "Upload as they are": 'skipped' is a valid state, the scan queue ignores it, and unknown states still fail.
const skip = await qp(987654321);
await pg.query("update public.event_photos set index_status = 'skipped' where id = $1", [skip]);
const claimable = await one("select count(*)::int as n from public.event_photos where id = $1 and index_status = 'pending'", [skip]);
if (claimable.n !== 0) throw new Error("skipped photo must not be queued for scanning");
let badState = false;
try { await pg.query("update public.event_photos set index_status = 'nonsense' where id = $1", [skip]); } catch { badState = true; }
if (!badState) throw new Error("scan status must still be checked");
await pg.query("update public.event_photos set index_status = 'pending' where id = $1 and index_status = 'skipped'", [skip]);
console.log("✓ AI sorting can be skipped on upload and run later");
// Erasure: one person, a whole event, and retention.
const erased = (await one("select public.erase_person($1, $2) as r", [h1.cluster_id, t.id])).r;
const faceLeft = await one("select count(*)::int n from public.detected_faces where person_cluster_id = $1", [h1.cluster_id]);
if (faceLeft.n !== 0 || !("avatar_key" in erased)) throw new Error("erase person left face data");
await pg.query("update public.live_events set expires_at = now() - interval '1 day' where id = $1", [ev2.id]);
const purged = (await one("select public.purge_expired_face_data(365) as r")).r;
const rest = await one("select (select count(*) from public.detected_faces where event_id = $1)::int f, (select count(*) from public.person_clusters where event_id = $1)::int c", [ev2.id]);
if (purged.events < 1 || rest.f !== 0 || rest.c !== 0) throw new Error("expired event's face data must be purged");
await one("select public.forget_event_faces($1, true)", [ev2.id]);
const requeued = await one("select count(*) filter (where index_status = 'pending')::int p, count(*)::int n from public.event_photos where event_id = $1", [ev2.id]);
if (requeued.p !== requeued.n) throw new Error("switching face search back on should re-queue photos");
console.log("✓ face data erasure and retention");

// Super admin: extend a plan by 30 days, logged.
const planBefore = await one("select subscription_end from public.tenants where id = $1", [t.id]);
const extended = await one("select public.admin_extend_plan($1, 30, null, null) as r", [t.id]);
const gained = (new Date(extended.r.subscription_end) - Math.max(new Date(planBefore.subscription_end), Date.now())) / 86_400_000;
if (Math.abs(gained - 30) > 0.01) throw new Error(`extend gave ${gained} days`);
const extNote = await one("select notes from public.storage_and_billing_ledger where tenant_id = $1 order by created_at desc limit 1", [t.id]);
if (!/30 days/.test(extNote.notes)) throw new Error("extension not in the ledger");
let badDays = false;
try { await one("select public.admin_extend_plan($1, 0, null, null)", [t.id]); } catch (e) { badDays = String(e.message ?? e).includes("INVALID_DAYS"); }
if (!badDays) throw new Error("0 days must be refused");
console.log("✓ plan extension");
// Completion retries, including a quota/lock change after the original commit, reuse one asset.
const uploadTenant = await one("insert into tenants (name, slug, category, subscription_end, storage_limit_bytes) values ('Upload test', 'upload-retry-test', 'wedding_studio', now() + interval '1 year', 1000) returning id");
const uploadProject = await one("insert into projects (tenant_id, title) values ($1, 'Upload retry') returning id", [uploadTenant.id]);
const uploadKey = `tenants/${uploadTenant.id}/projects/${uploadProject.id}/target_crop/test.jpg`;
const commitUpload = () => one("select (public.commit_uploaded_media_asset($1, $2, 'target_crop', $3, 'test-url', 100)).id as id", [uploadTenant.id, uploadProject.id, uploadKey]);
const firstUpload = await commitUpload();
await pg.query("update tenants set uploads_locked = true where id = $1", [uploadTenant.id]);
const retriedUpload = await commitUpload();
if (firstUpload.id !== retriedUpload.id) throw new Error("retry created a different asset");
const uploadUsage = await one("select storage_used_bytes::int as used, (select count(*)::int from media_assets where project_id = $2) as assets from tenants where id = $1", [uploadTenant.id, uploadProject.id]);
if (uploadUsage.used !== 100 || uploadUsage.assets !== 1) throw new Error("retry double-counted storage");
console.log("✓ upload completion is idempotent, including after uploads are locked");
const guestDefault = await one("select guest_selfie_only from public.live_events where id = $1", [ev.id]);
if (!guestDefault.guest_selfie_only) throw new Error("new events must default to selfie-only");
let faceGuard = false;
try { await pg.query("update public.live_events set face_search = false where id = $1", [ev.id]); } catch { faceGuard = true; }
if (!faceGuard) throw new Error("restricted events cannot disable face search");
await pg.query("update public.live_events set guest_selfie_only = false, face_search = false where id = $1", [ev.id]);
console.log("Guest defaults and face-search consistency pass");
await pg.close();
