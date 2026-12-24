import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const id = "22222222-2222-4222-8222-222222222222";
let project = { id, expires_at: null, project_type: "vr_360_tour", mind_file_url: null, scene_config: { panorama_url: "panorama", published_targets: [] } };
let directWrites = [];
let transactions = [];
const dependencies = {
  zod: { z }, "next/cache": { revalidatePath: () => {} },
  "@/backend/auth/session": { HttpError, requireCreator: async () => ({ tenant: { id: "studio" }, userId: "user" }) },
  "@/backend/database/query": {
    one: async () => project,
    q: async (sql, params) => { directWrites.push({ sql, params }); return []; },
    asUser: async (_user, fn) => { const writes = []; await fn(async (sql, params) => { writes.push({ sql, params }); return []; }); transactions.push(writes); },
  },
  "@/shared/expiry": { MAX_EXPIRY_YEARS: 10 },
  "@/shared/branding": {}, "@/backend/billing/plan-gates": {}, "@/backend/storage/storage": {}, "@/backend/auth/secret-box": {}, "@/backend/events/public-endpoint": {}, "@/shared/utils": {},
};
const exports = {};
const code = ts.transpileModule(readFileSync(new URL("../../app/studio/actions.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
vm.runInNewContext(code, { exports, require: (name) => {
  if (!(name in dependencies)) throw new Error(`Unexpected dependency ${name}`);
  return dependencies[name];
}, console });

assert.equal((await exports.setProjectArchived(id, false)).ok, true);
assert.equal(directWrites.at(-1).params[1], "published", "restored published panoramas stay live");
project = { ...project, scene_config: { panorama_url: "draft-panorama" } };
assert.equal((await exports.setProjectArchived(id, false)).ok, true);
assert.equal(directWrites.at(-1).params[1], "draft", "restoring an unpublished panorama must not publish it");
directWrites = [];
const invalid = await exports.updateProjectDetails(id, { title: "Changed title", expires_at: "2000-01-01T00:00:00Z" });
assert.equal(invalid.ok, false);
assert.equal(directWrites.length + transactions.length, 0, "invalid expiry saves nothing");
const valid = await exports.updateProjectDetails(id, { title: "Changed title", expires_at: new Date(Date.now() + 86_400_000).toISOString() });
assert.equal(valid.ok, true);
assert.equal(directWrites.length, 0);
assert.equal(transactions.length, 1);
assert.equal(transactions[0].length, 2, "details and audited expiry change use one transaction");
console.log("✓ Panorama archive restoration and atomic album details/expiry updates");
