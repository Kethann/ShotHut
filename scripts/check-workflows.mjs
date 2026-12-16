// Runs only against the review fixtures; creates and removes its own assets/camera pairings.
import assert from "node:assert/strict";
import sharp from "sharp";

const base = process.env.WORKFLOW_URL ?? "http://localhost:3100";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname), "Use an isolated local runtime.");
const eventId = "11111111-2222-4333-8444-555555555555";
const projectId = "22222222-2222-4333-8444-555555555555";
const request = (url, init = {}) => fetch(new URL(url, base), { ...init, signal: AbortSignal.timeout(15_000) });
const login = await request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "studio@local.test", password: "Studio@123" }) });
assert.equal(login.status, 200);
const cookie = login.headers.get("set-cookie").split(";")[0];
const json = (url, body, signedIn = true) => request(url, {
  method: "POST", headers: { "content-type": "application/json", ...(signedIn ? { cookie } : {}) }, body: JSON.stringify(body),
});
const fixture = await request("/gallery/review-test-gallery");
assert.equal(fixture.status, 200, "Seed review fixtures before running the workflow checks.");

for (const body of [null, [], 1, "invalid"]) {
  const r = await json("/api/device/token", body, false);
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, "invalid_request");
}
console.log("✓ Device token endpoint rejects malformed JSON shapes");

let assetId;
const cameras = [];
try {
  const bytes = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#85aacc" } }).jpeg().toBuffer();
  const presign = await json("/api/upload/presign", { projectId, assetType: "target_crop", contentType: "image/jpeg", size: bytes.length });
  assert.equal(presign.status, 200);
  const signed = await presign.json();
  assert.equal((await request(signed.url, { method: "PUT", headers: signed.headers, body: bytes })).status, 200);
  const body = { projectId, assetType: "target_crop", key: signed.key };
  const results = await Promise.all([json("/api/upload/complete", body), json("/api/upload/complete", body)]);
  for (const r of results) assert.equal(r.status, 200, "concurrent completion requests succeed");
  const [first, second] = await Promise.all(results.map((r) => r.json()));
  assetId = first.asset.id;
  assert.equal(second.asset.id, assetId);
  const third = await json("/api/upload/complete", body);
  assert.equal((await third.json()).asset.id, assetId);
  const stored = await request(first.asset.public_url);
  assert.equal(stored.status, 200);
  assert.deepEqual(Buffer.from(await stored.arrayBuffer()), bytes, "retries preserve the original object");
  console.log("✓ Presign → PUT → concurrent completion → retry preserves one asset and its bytes");

  const list = await request(`/api/events/${eventId}/camera-sync`, { headers: { cookie } });
  assert.equal(list.status, 200);
  const current = await list.json();
  const slots = current.limit - current.cameras.length;
  assert.ok(slots > 0 && slots <= 10, "Use the isolated fixture event with free camera slots.");
  for (let i = 0; i <= slots; i++) {
    const codeResponse = await json("/api/device/code", { camera_label: "Workflow test camera" }, false);
    assert.equal(codeResponse.status, 200);
    const code = await codeResponse.json();
    const pair = await json("/api/device/pair", { user_code: code.user_code, event_id: eventId });
    if (i === slots) {
      assert.equal(pair.status, 409, "legacy pairing enforces the plan's camera limit");
      continue;
    }
    assert.equal(pair.status, 200);
    cameras.push((await pair.json()).device.id);
    const token = await json("/api/device/token", { device_code: code.device_code }, false);
    assert.equal(token.status, 200);
    assert.ok((await token.json()).access_token);
    assert.equal((await json("/api/device/token", { device_code: code.device_code }, false)).status, 400, "a camera token is issued only once");
  }
  console.log("✓ Camera code → pair → single-use token; extra pairing is rejected at the limit");
} finally {
  for (const id of cameras) {
    const r = await request(`/api/events/${eventId}/camera-sync?id=${id}`, { method: "DELETE", headers: { cookie } });
    assert.equal(r.status, 204, "test pairing disconnected");
  }
  if (assetId) assert.equal((await request(`/api/assets/${assetId}`, { method: "DELETE", headers: { cookie } })).status, 200, "test asset removed");
}
