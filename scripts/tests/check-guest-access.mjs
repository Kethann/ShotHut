import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";

const require = createRequire(import.meta.url);
function load(file, mocks = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, require: (n) => n in mocks ? mocks[n] : require(n), Buffer, Response, URL, TextEncoder, TextDecoder, btoa, atob, crypto: webcrypto, process: { env: {} } });
  return exports;
}
const pg = new PGlite();
try {
  await pg.exec(`create table event_photos (id uuid primary key, event_id uuid, thumb_url text, full_res_url text, thumb_r2_key text, full_res_r2_key text, width int, height int, captured_at timestamptz);
    create table person_clusters (id uuid primary key, event_id uuid, is_hidden boolean, avatar_r2_key text);
    create table detected_faces (event_id uuid, photo_id uuid, person_cluster_id uuid);`);
  const eventId = "11111111-1111-4111-8111-111111111111", tenantId = "22222222-2222-4222-8222-222222222222";
  const personA = "33333333-3333-4333-8333-333333333333", personB = "44444444-4444-4444-8444-444444444444";
  const photoA = "55555555-5555-4555-8555-555555555555", photoB = "66666666-6666-4666-8666-666666666666";
  const prefix = `tenants/${tenantId}/events/${eventId}/`;
  for (const [person, photo] of [[personA, photoA], [personB, photoB]]) {
    await pg.query("insert into person_clusters values ($1,$2,false,$3)", [person, eventId, `${prefix}${person}.webp`]);
    await pg.query("insert into event_photos values ($1,$2,'thumb','full',$3,$4,100,100,now())", [photo, eventId, `${prefix}${photo}.webp`, `${prefix}${photo}.jpg`]);
    await pg.query("insert into detected_faces values ($1,$2,$3)", [eventId, photo, person]);
  }
  const db = { q: async (sql, params) => (await pg.query(sql, params)).rows, one: async (sql, params) => (await pg.query(sql, params)).rows[0] ?? null };
  let session = null;
  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  const auth = { HttpError, getSession: async () => session, jsonError: (e) => Response.json({ error: e.message }, { status: e.status ?? 500 }) };
  const jar = new Map();
  const tokens = load("../../backend/auth/session-token.ts");
  const guest = load("../../backend/auth/guest-access.ts", {
    "server-only": {}, "next/headers": { cookies: async () => ({ get: (key) => jar.has(key) ? { value: jar.get(key) } : undefined, set: (key, value, options) => { assert.equal(options.httpOnly, true); jar.set(key, value); } }) },
    "@/backend/auth/session": auth, "@/shared/config": { IS_LOCAL: true }, "@/backend/database/query": db, "@/backend/auth/session-token": tokens,
    "@/backend/photo-ai/faces": { facesAvailable: () => true },
  });
  const live = load("../../backend/events/live.ts", { "server-only": {}, "@/backend/auth/session": auth, "@/backend/database/query": db, "@/backend/events/live-feed": {}, "@/backend/photo-ai/indexer": {}, "@/backend/auth/secret-box": {}, "@/backend/storage/storage": {} });
  const studio = { event_id: eventId, tenant_id: tenantId, guest_selfie_only: true, is_public: true, allow_full_res_download: true };
  const photoRoute = load("../../app/api/events/[eventId]/photos/route.ts", {
    "@/backend/auth/guest-access": guest, "@/backend/database/micro-cache": { cached: (_key, _ttl, fn) => fn() }, "@/backend/auth/session": auth,
    "@/backend/camera/sync": {}, "@/backend/events/live": live,
    "@/backend/database/query": { ...db, one: async (sql, params) => sql.includes("select e.*") ? { ...studio, id: eventId } : db.one(sql, params) },
  });
  const list = (query = "") => photoRoute.GET(new Request(`https://test.local/api/events/${eventId}/photos${query}`), { params: Promise.resolve({ eventId }) });
  assert.equal((await list()).status, 403, "unmatched guests cannot list photos");
  assert.equal(await guest.guestPhotoAllowed(studio, photoA), false);
  await guest.grantGuestMatch(eventId, personA, new Request("https://test.local"));
  const valid = jar.get(`shothut_guest_${eventId}`);
  assert.equal(await guest.guestMatch(eventId), personA);
  assert.equal(await guest.guestPhotoAllowed(studio, photoA), true);
  assert.equal(await guest.guestPhotoAllowed(studio, photoB), false);
  const matchedList = await list(`?people=${personB}`);
  assert.equal(matchedList.status, 200);
  assert.deepEqual((await matchedList.json()).photos.map((p) => p.id), [photoA], "client person IDs never change access");
  const first = await live.eventPhotosPage(eventId, true, null, 1, personA);
  assert.equal(first.photos.length, 1);
  assert.equal(first.photos[0].id, photoA);
  assert.equal(first.next, null);
  assert.equal((await live.eventPhotosPage(eventId, true, null)).photos.length, 2, "unrestricted galleries can show all photos");
  jar.set(`shothut_guest_${eventId}`, valid + "tampered");
  assert.equal(await guest.guestMatch(eventId), null);
  jar.set(`shothut_guest_${eventId}`, await tokens.signToken({ purpose: "guest-match", eventId, personId: personA, exp: 1 }, tokens.localSecret()));
  assert.equal(await guest.guestMatch(eventId), null);
  jar.set(`shothut_guest_${eventId}`, valid);
  const media = load("../../app/api/event-media/[...key]/route.ts", { "@/backend/auth/session": auth, "@/backend/database/query": db, "@/backend/auth/guest-access": guest,
    "@/backend/storage/photo-download": { eventStudioById: async () => studio }, "@/backend/storage/storage": { storage: async () => ({ getObject: async () => Buffer.from("image") }), CONTENT_TYPE_BY_EXT: { webp: "image/webp", jpg: "image/jpeg" } } });
  const get = (key) => media.GET(new Request("https://test.local"), { params: Promise.resolve({ key: key.split("/") }) });
  assert.equal((await get(`${prefix}${photoA}.webp`)).status, 200);
  assert.equal((await get(`${prefix}${photoB}.webp`)).status, 404, "guessed thumbnail keys cannot bypass selfie access");
  assert.equal((await get(`${prefix}${personB}.webp`)).status, 404, "other people's avatars remain hidden");
  studio.allow_full_res_download = false;
  assert.equal((await get(`${prefix}${photoA}.jpg`)).status, 404);
  assert.equal((await get(`${prefix}${photoA}.webp`)).headers.get("cache-control"), "private, no-store");
  await pg.query("update person_clusters set is_hidden = true where id = $1", [personA]);
  assert.equal(await guest.guestMatch(eventId), null);
  session = { profile: { tenant_id: tenantId } };
  assert.equal((await get(`${prefix}${photoB}.jpg`)).status, 200, "the owning studio retains access");
  session = null;
  studio.guest_selfie_only = false;
  jar.clear();
  assert.equal((await (await list()).json()).photos.length, 2, "unrestricted listing requires no selfie cookie");
  assert.equal((await get(`${prefix}${photoB}.webp`)).status, 200, "turning off the restriction makes selfie optional");
  console.log("✓ Guest match grants, tamper/expiry rejection, SQL photo isolation, protected media, downloads and unrestricted mode");
} finally { await pg.close(); }
