// Safety checks: studio webhooks can't reach private networks, and selfie-only galleries are refused
// (or not defaulted to) when this server can't match selfies. Run: node scripts/tests/check-account-safety.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(rel, deps = {}) {
  const code = ts.transpileModule(readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const require = (name) => {
    if (name in deps) return deps[name];
    throw new Error(`Unexpected dependency ${name}`);
  };
  vm.runInNewContext(code, { exports, require, Buffer, URL, Error, Promise, console, process: { env: {} } });
  return exports;
}

// ---- webhook addresses -------------------------------------------------------------------------
const net = await import("node:net");
let resolved = [];
const ep = load("backend/events/public-endpoint.ts", {
  "server-only": {},
  "node:net": net,
  "node:dns/promises": { lookup: async () => resolved },
});

for (const ip of ["127.0.0.1", "10.2.3.4", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"])
  assert.equal(ep.isPrivateAddress(ip), true, `${ip} is private`);
for (const ip of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700::1111", "::ffff:1.1.1.1"]) assert.equal(ep.isPrivateAddress(ip), false, `${ip} is public`);

const rejects = async (url, msg) => assert.rejects(() => ep.assertPublicHttpsUrl(url), undefined, msg);
await rejects("http://api.example.com/send", "plain http");
await rejects("https://localhost/send", "localhost");
await rejects("https://127.0.0.1/send", "loopback literal");
await rejects("https://[::1]/send", "IPv6 loopback literal");
await rejects("https://user:pw@api.example.com/send", "credentials in the URL");
resolved = [{ address: "10.0.0.7" }];
await rejects("https://sneaky.example.com/send", "a public name that resolves to a private address");
resolved = [{ address: "93.184.216.34" }, { address: "10.0.0.7" }];
await rejects("https://mixed.example.com/send", "any private address in the answer");
resolved = [];
await rejects("https://nowhere.example.com/send", "a name that doesn't resolve");
resolved = [{ address: "93.184.216.34" }];
assert.equal((await ep.assertPublicHttpsUrl("https://api.example.com/send")).hostname, "api.example.com");
console.log("✓ Studio webhooks must be public https addresses; private, loopback and metadata hosts are refused");

// ---- selfie-only readiness ----------------------------------------------------------------------
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const guestWith = (faces, local = true) =>
  load("backend/auth/guest-access.ts", {
    "server-only": {}, "next/headers": {}, "@/backend/auth/session": { HttpError, getSession: async () => null },
    "@/shared/config": { IS_LOCAL: local }, "@/backend/database/query": {}, "@/backend/auth/session-token": { localSecret: () => "x".repeat(40) },
    "@/backend/photo-ai/faces": { facesAvailable: () => faces },
  });
assert.equal(guestWith(true).selfieOnlyReady(), true);
assert.equal(guestWith(false).selfieOnlyReady(), false, "no face models, no selfie-only galleries");
assert.throws(() => guestWith(false).requirePrivateGallerySetup(), /Selfie matching isn't set up/);
console.log("✓ Selfie-only galleries need working face matching; without it they can't be chosen");
