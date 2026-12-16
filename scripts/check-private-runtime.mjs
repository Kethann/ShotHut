// Isolated review fixture only. Stop its server before restrict/restore; check needs it running on 3100.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

const mode = process.argv[2];
assert.ok(["restrict", "restore", "check"].includes(mode));
const root = path.resolve(".local-data/review-runtime/.local-data");
const fixtureFile = path.join(root, "private-check.json");
const eventId = "11111111-2222-4333-8444-555555555555";
if (mode === "check") {
  const { photo, share } = JSON.parse(readFileSync(fixtureFile, "utf8"));
  const get = (url) => fetch(new URL(url, "http://localhost:3100"), { redirect: "manual", signal: AbortSignal.timeout(15000) });
  const page = await get("/gallery/review-test-gallery");
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes("Your moments, just for you."));
  assert.ok(!html.includes(photo.id), "unmatched page must not embed photos in HTML or RSC data");
  assert.equal((await get(`/api/events/${eventId}/photos`)).status, 403);
  for (const suffix of ["people", "timeline", "stream", `bursts/${photo.id}`, `photos/${photo.id}/download`])
    assert.equal((await get(`/api/events/${eventId}/${suffix}`)).status, 404, suffix);
  assert.equal((await get(photo.thumb_url)).status, 404);
  assert.equal((await get(`/api/local-media/file/${photo.thumb_r2_key}`)).status, 404, "old local image URL also enforces access");
  const single = await get(`/d/${photo.id}`);
  assert.equal(single.status, 307);
  if (share) {
    assert.equal((await get(`/s/${share.code}`)).status, 307);
    assert.equal((await get(`/api/shares/${share.code}/zip`)).status, 403);
  }
  console.log("Private production runtime: gate renders without photos; list, people, timeline, feed, downloads, old media URLs and shares cannot bypass it.");
} else {
  const lock = path.join(root, "pglite.lock");
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, "utf8").trim());
    if (pid) {
      let alive = true;
      try { process.kill(pid, 0); } catch (e) { if (e.code === "ESRCH") alive = false; }
      assert.equal(alive, false, "Stop the isolated review server first.");
    }
  }
  assert.ok(existsSync(path.join(root, "pglite")));
  const pg = await PGlite.create({ dataDir: path.join(root, "pglite"), extensions: { vector } });
  try {
    const one = async (sql, params = []) => (await pg.query(sql, params)).rows[0];
    const ev = await one("select event_slug, guest_selfie_only from live_events where id = $1", [eventId]);
    assert.equal(ev?.event_slug, "review-test-gallery");
    if (mode === "restrict") {
      assert.equal(ev.guest_selfie_only, false, "Fixture should start unrestricted.");
      const photo = await one("select id, thumb_url, thumb_r2_key from event_photos where event_id = $1 limit 1", [eventId]);
      const share = await one("select code from photo_shares where event_id = $1 limit 1", [eventId]);
      assert.ok(photo);
      writeFileSync(fixtureFile, JSON.stringify({ photo, share }));
    }
    await pg.query("update live_events set guest_selfie_only = $2 where id = $1", [eventId, mode === "restrict"]);
    console.log(`Isolated gallery fixture: ${mode}`);
  } finally { await pg.close(); }
}
