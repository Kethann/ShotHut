// /api/metrics: hidden without METRICS_TOKEN, refuses a wrong token, and reports the platform figures.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

const require = createRequire(import.meta.url);
const pg = await PGlite.create({ extensions: { vector } });
try {
  await pg.exec(readFileSync("data/database/local/00_auth_shim.sql", "utf8"));
  for (const f of readdirSync("data/database/migrations").filter((f) => f.endsWith(".sql")).sort()) await pg.exec(readFileSync(`data/database/migrations/${f}`, "utf8"));
  await pg.query("insert into tenants (name, slug, category, subscription_end, storage_used_bytes) values ('Metrics', 'metrics-test', 'wedding_studio', now() + interval '1 year', 12345)");
  const one = async (sql, params) => (await pg.query(sql, params)).rows[0] ?? null;
  const code = ts.transpileModule(readFileSync("app/api/metrics/route.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const route = {};
  vm.runInNewContext(code, { exports: route, require: (n) => (n === "@/backend/database/query" ? { one } : require(n)), process, Buffer, Response, Date });
  const call = (auth) => route.GET(new Request("http://localhost/api/metrics", { headers: auth ? { authorization: auth } : {} }));

  delete process.env.METRICS_TOKEN;
  assert.equal((await call()).status, 404, "hidden unless METRICS_TOKEN is set");
  process.env.METRICS_TOKEN = "test-token";
  assert.equal((await call()).status, 401);
  assert.equal((await call("Bearer wrong-token")).status, 401);
  const body = await (await call("Bearer test-token")).text();
  for (const line of [/^shothut_up 1$/m, /^shothut_db_up 1$/m, /^shothut_studios\{status="active"\} 1$/m, /^shothut_storage_used_bytes 12345$/m, /^shothut_index_queue 0$/m, /^shothut_events_live 0$/m, /^shothut_uploads_in_progress 0$/m])
    assert.match(body, line);
  console.log("✓ Metrics endpoint: hidden without a token, rejects wrong tokens, reports health, studios, storage and queues");
} finally {
  delete process.env.METRICS_TOKEN;
  await pg.close();
}
