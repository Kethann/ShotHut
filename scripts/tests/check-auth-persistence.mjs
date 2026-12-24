import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(file, mocks = {}, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, require: (name) => name in mocks ? mocks[name] : require(name), Response, URL, process, ...globals });
  return exports;
}
const policy = load("../../shared/auth-persistence.ts");
const persistent = { path: "/", sameSite: "lax", maxAge: 999999, expires: new Date(Date.now() + 86400000) };
assert.equal(policy.authCookieOptions(persistent, false).maxAge, undefined);
assert.equal(policy.authCookieOptions(persistent, false).expires, undefined);
assert.equal(policy.authCookieOptions(persistent, true).maxAge, policy.REMEMBER_TTL_S);
assert.equal(persistent.maxAge, 999999, "policy does not mutate SDK options");
for (const deletion of [{ maxAge: 0 }, { expires: new Date(0) }]) {
  for (const remember of [true, false]) assert.equal(policy.authCookieOptions(deletion, remember), deletion);
}

let written;
const route = load("../../app/api/auth/login/route.ts", {
  "next/headers": { cookies: async () => ({ set: (...args) => { written = args; } }) },
  "@/shared/config": { IS_LOCAL: true },
  "@/backend/database/query": { one: async () => ({ id: "user", email: "test@example.com", encrypted_password: "hash" }) },
  "@/backend/auth/password": { verifyPassword: async (password) => password === "correct" },
  "@/backend/auth/rate-limit": { clientIp: () => "test", rateLimit: async () => true },
  "@/backend/auth/session-token": { localSecret: () => "test", SESSION_COOKIE: "arl_session", SESSION_TTL_S: policy.REMEMBER_TTL_S, signToken: async () => "signed-token" },
});
for (const remember of [undefined, false, true]) {
  const result = await route.POST(new Request("https://example.com/api/auth/login", { method: "POST", body: JSON.stringify({ email: "test@example.com", password: "correct", remember }) }));
  assert.equal(result.status, 200);
  assert.equal(written[2].maxAge, remember ? policy.REMEMBER_TTL_S : undefined);
  assert.equal(written[2].httpOnly, true);
  assert.equal(written[2].secure, true);
}
written = undefined;
assert.equal((await route.POST(new Request("https://example.com", { method: "POST", body: JSON.stringify({ email: "test@example.com", password: "wrong", remember: true }) }))).status, 401);
assert.equal(written, undefined);

let cookieConfig;
const document = { cookie: `${policy.REMEMBER_COOKIE}=0` };
const sdk = require("@supabase/ssr");
const browser = load("../../frontend/browser/supabase.ts", {
  "@/shared/auth-persistence": policy,
  "@supabase/ssr": { ...sdk, createBrowserClient: (_url, _key, options) => { cookieConfig = options.cookies; return {}; } },
}, { document, location: { protocol: "https:" } });
browser.supabaseBrowser();
cookieConfig.setAll([{ name: "sb-test-auth-token", value: "test", options: persistent }]);
assert.doesNotMatch(document.cookie, /Max-Age|Expires/i, "cloud session cookies remain temporary on refresh");
browser.setRememberMe(true);
assert.match(document.cookie, /shothut_remember=1/);
cookieConfig.setAll([{ name: "sb-test-auth-token", value: "test", options: persistent }]);
assert.match(document.cookie, new RegExp(`Max-Age=${policy.REMEMBER_TTL_S}`));
cookieConfig.setAll([{ name: "sb-test-auth-token", value: "", options: { maxAge: 0, path: "/" } }]);
assert.match(document.cookie, /Max-Age=0/);
console.log("✓ Remember-me login cookies, password rejection, cloud refresh persistence and cookie deletion");
