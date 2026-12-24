// Runs the real live query against disposable Postgres and the real SSE handler.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";

const require = createRequire(import.meta.url);
function load(file, mocks) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports, require: (name) => name in mocks ? mocks[name] : require(name),
    Buffer, Response, URL, ReadableStream, TextEncoder, setInterval, clearInterval, setTimeout, clearTimeout,
  }, { filename: file });
  return exports;
}

const pg = new PGlite();
try {
  await pg.exec(`create table event_photos (
    id uuid primary key, event_id uuid, thumb_url text, full_res_url text,
    width int, height int, captured_at timestamptz
  )`);
  const eventId = "11111111-1111-1111-1111-111111111111";
  const photoId = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
  // Tied timestamps exercise the UUID tie-breaker as well as the batch boundary.
  await pg.query(`insert into event_photos
    select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, $1::uuid,
      'thumb', 'original', 100, 100, '2026-01-01'::timestamptz
    from generate_series(1, 251) n`, [eventId]);
  const db = {
    q: async (sql, params) => (await pg.query(sql, params)).rows,
    one: async (sql, params) => (await pg.query(sql, params)).rows[0] ?? null,
  };
  const live = load("../../backend/events/live.ts", {
    "server-only": {}, "@/backend/auth/session": {}, "@/backend/database/query": db, "@/backend/events/live-feed": {},
    "@/backend/photo-ai/indexer": {}, "@/backend/auth/secret-box": {}, "@/backend/storage/storage": {},
  });
  let unsubscribed = 0;
  let accessReads = 0;
  let visible = true;
  let restricted = false;
  let revokeOnSubscribe = false;
  const route = load("../../app/api/events/[eventId]/stream/route.ts", {
    "@/backend/database/query": { one: async () => ({ is_public: visible, guest_selfie_only: restricted, allow_full_res_download: ++accessReads === 1 }) },
    "@/backend/events/live": live,
    "@/backend/events/live-feed": { subscribeEventPhotos: () => {
      if (revokeOnSubscribe) visible = false;
      return () => { unsubscribed++; };
    } },
  });
  const response = await route.GET(new Request(`http://localhost/api/events/${eventId}/stream`, {
    headers: { "last-event-id": photoId(1) },
  }), { params: Promise.resolve({ eventId }) });
  const reader = response.body.getReader();
  const timeout = setTimeout(() => { void reader.cancel(); }, 5000);
  const batches = [];
  try {
    while (batches.length < 3) {
      const { value, done } = await reader.read();
      assert.equal(done, false, "backlog drains without another upload notification");
      const data = /data: (.+)/.exec(new TextDecoder().decode(value));
      if (data) batches.push(JSON.parse(data[1]));
    }
  } finally {
    clearTimeout(timeout);
    await reader.cancel();
  }
  assert.deepEqual(batches.map((b) => b.length), [100, 100, 50]);
  const photos = batches.flat();
  assert.equal(new Set(photos.map((p) => p.id)).size, 250);
  assert.deepEqual(photos.map((p) => p.id).sort(), Array.from({ length: 250 }, (_, i) => photoId(i + 2)));
  assert.ok(photos.every((p) => p.full_res_url === null), "download restriction preserved");
  assert.equal(unsubscribed, 1, "cancelling releases the feed subscription");
  console.log("✓ SSE reconnect drains 250 photos, with tied timestamps, without skips or duplicates");
  assert.ok(accessReads >= 4, "download settings are re-read for each batch");

  revokeOnSubscribe = true;
  const revoked = await route.GET(new Request(`http://localhost/api/events/${eventId}/stream`), { params: Promise.resolve({ eventId }) });
  const revokedReader = revoked.body.getReader();
  await revokedReader.read(); // initial retry directive
  assert.equal((await revokedReader.read()).done, true, "an open stream closes when access is revoked");
  const denied = await route.GET(new Request(`http://localhost/api/events/${eventId}/stream`), { params: Promise.resolve({ eventId }) });
  assert.equal(denied.status, 404);

  visible = true;
  restricted = true;
  assert.equal((await route.GET(new Request(`http://localhost/api/events/${eventId}/stream`), { params: Promise.resolve({ eventId }) })).status, 404, "restricted guests cannot open an unfiltered stream");
  restricted = false;
  const signal = AbortSignal.abort();
  const aborted = await route.GET(new Request(`http://localhost/api/events/${eventId}/stream`, { signal }), { params: Promise.resolve({ eventId }) });
  assert.equal((await aborted.body.getReader().read()).done, true, "already aborted requests never subscribe");
  assert.equal(unsubscribed, 2);
  console.log("✓ SSE refreshes download permissions, denies hidden events and cleans up aborted requests");
} finally {
  await pg.close();
}
