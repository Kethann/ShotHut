import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { getEventListeners } from "node:events";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(file, mocks = {}, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, require: (name) => name in mocks ? mocks[name] : require(name), Response, Buffer, ...globals });
  return exports;
}

for (const stage of ["presign", "transfer", "complete", "success"]) {
  const controller = new AbortController();
  const calls = [];
  let sent = false;
  class Xhr {
    upload = {};
    status = 200;
    open() {}
    setRequestHeader() {}
    send() {
      sent = true;
      if (stage === "transfer") controller.abort();
      else this.onload();
    }
    abort() { this.onabort(); }
  }
  const client = load("../../frontend/browser/upload.ts", {}, {
    XMLHttpRequest: Xhr,
    fetch: async (url, options) => {
      calls.push(url);
      assert.equal(options.signal, controller.signal);
      if ((stage === "presign" && url.endsWith("presign")) || (stage === "complete" && url.endsWith("complete"))) controller.abort();
      options.signal.throwIfAborted();
      return Response.json(url.endsWith("presign") ? { url: "test", key: "test", headers: {} } : { asset: { id: "saved" } });
    },
  });
  const result = client.uploadAsset({ projectId: "project", assetType: "target_crop", blob: new Blob(["test"]), contentType: "image/jpeg", signal: controller.signal });
  if (stage === "success") assert.equal((await result).id, "saved");
  else await assert.rejects(result);
  if (stage === "presign") assert.equal(sent, false);
  if (stage === "transfer") assert.equal(calls.length, 1, "cancelled transfers never complete");
  assert.equal(getEventListeners(controller.signal, "abort").length, 0, "upload removes its abort listener");
}
console.log("✓ Upload cancellation at presign, transfer and completion; listeners are released");

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const tenant = "11111111-1111-4111-8111-111111111111";
const project = "22222222-2222-4222-8222-222222222222";
const key = `tenants/${tenant}/projects/${project}/target_crop/test.jpg`;
let existing = null;
let deletes = 0;
const cleared = [];
const route = load("../../app/api/upload/complete/route.ts", {
  "@/backend/auth/session": { HttpError, requireCreator: async () => ({ tenant: { id: tenant } }), jsonError: (e) => Response.json({ error: e.message }, { status: e.status ?? 500 }) },
  "@/shared/ar-video-rules": {}, "@/shared/mp4-info": {},
  "@/backend/storage/upload-reservations": { clearUploadReservation: async (k) => { cleared.push(k); } },
  "@/backend/database/query": { one: async (sql) => {
    if (sql.startsWith("select * from public.media_assets")) return existing;
    throw new Error("Connection lost after commit");
  }, pgFloatArray: () => null, pgRaised: () => false },
  "@/backend/storage/storage": {
    tenantProjectPrefix: (t, p) => `tenants/${t}/projects/${p}/`,
    ASSET_RULES: { target_crop: { maxBytes: 1000 } },
    storage: async () => ({ headSize: async () => 100, publicUrl: () => "test", deleteObject: async () => { deletes++; } }),
  },
});
const complete = () => route.POST(new Request("http://localhost/complete", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: project, key, assetType: "target_crop" }),
}));
assert.equal((await complete()).status, 500);
assert.equal(deletes, 0, "uncertain commit failures never delete stored bytes");
assert.deepEqual(cleared, [], "an unrecorded upload keeps its reservation, so the daily sweep can find it");
existing = { id: "already-committed" };
const retry = await complete();
assert.equal(retry.status, 200);
assert.equal((await retry.json()).asset.id, existing.id);
assert.deepEqual(cleared, [key], "a recorded upload clears its reservation");
console.log("✓ Completion preserves bytes on connection failure and recovers the saved asset on retry");
