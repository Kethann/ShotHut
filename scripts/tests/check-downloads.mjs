import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getEventListeners } from "node:events";
import vm from "node:vm";
import ts from "typescript";

const compile = (file) => ts.transpileModule(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const code = compile("frontend/browser/save-to-phone.ts");
const compatCode = compile("frontend/browser/compat.ts");
function load(globals) {
  const exports = {};
  const require = (name) => {
    if (name === "@/frontend/browser/native/platform") return { isMobileApp: () => false };
    if (name === "@/frontend/browser/native/files") return { shareFilesNative: () => { throw new Error("Browser test invoked native sharing"); } };
    if (name === "@/frontend/browser/compat") {
      const compat = {};
      vm.runInNewContext(compatCode, { exports: compat, AbortController, AbortSignal, DOMException, setTimeout });
      return compat;
    }
    throw new Error(`Unexpected dependency ${name}`);
  };
  vm.runInNewContext(code, { exports, require, AbortController, File, setTimeout, ...globals });
  return exports;
}

const controller = new AbortController();
let requested = 0, aborted = 0;
const failing = load({ fetch: async (_url, { signal }) => {
  requested++;
  if (requested === 1) return new Response("denied", { status: 403 });
  return new Promise((_resolve, reject) => signal.addEventListener("abort", () => { aborted++; reject(signal.reason); }, { once: true }));
} });
await assert.rejects(failing.fetchPhotoFiles("event", Array.from({ length: 12 }, (_, i) => String(i)), () => {}, controller.signal), /turned off/);
assert.equal(requested, 6);
assert.equal(aborted, 5, "a failed photo cancels the other in-flight downloads");
assert.equal(getEventListeners(controller.signal, "abort").length, 0);
controller.abort();
await assert.rejects(failing.fetchPhotoFiles("event", ["1"], () => {}, controller.signal));
assert.equal(requested, 6, "pre-cancelled batches never fetch");

const success = load({ fetch: async (url) => new Response(url, { headers: { "content-type": "image/jpeg" } }) });
const progress = [];
const files = await success.fetchPhotoFiles("event", ["a", "b"], (done) => progress.push(done));
assert.equal(files.length, 2);
assert.match(await files[0].text(), /\/a\/download$/);
assert.deepEqual(progress, [0, 1, 2]);

let removed = 0, clicks = 0;
const direct = load({ document: {
  createElement: () => ({ click() { clicks++; throw new Error("browser blocked"); }, remove() { removed++; } }),
  body: { appendChild() {} },
} });
await assert.rejects(direct.downloadPhotosDirect("event", ["a", "b"], 0), /browser blocked/);
assert.equal(clicks, 1);
assert.equal(removed, 1, "failed direct downloads remove their temporary link");
await direct.downloadPhotosDirect("event", [], 0);
console.log("✓ Photo batch failure cancellation, abort cleanup, ordered results and direct-download error recovery");
