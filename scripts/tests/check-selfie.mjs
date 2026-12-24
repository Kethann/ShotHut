// Exercise selfie validation and distinct-photo voting with the actual route and SQL.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import sharp from "sharp";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

const pg = await PGlite.create({ extensions: { vector } });
try {
  await pg.exec(`create extension vector;
    create table detected_faces (person_cluster_id uuid, photo_id uuid, event_id uuid, embedding vector(512));
    create table person_clusters (id uuid, label text, role_tag text, avatar_url text, photo_count int,
      is_hidden boolean, centroid_embedding vector(512), exemplar_embeddings jsonb);`);
  const eventId = "11111111-1111-4111-8111-111111111111";
  const cluster = "22222222-2222-4222-8222-222222222222";
  const photo = "33333333-3333-4333-8333-333333333333";
  const embedding = [0.5, Math.sqrt(0.75), ...Array(510).fill(0)];
  await pg.query("insert into person_clusters values ($1,'Test person',null,'thumb',1,false,$2::vector,'[]')", [cluster, JSON.stringify(embedding)]);
  for (let i = 0; i < 2; i++) await pg.query("insert into detected_faces values ($1,$2,$3,$4::vector)", [cluster, photo, eventId, JSON.stringify(embedding)]);

  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  let modelsAvailable = true;
  let grants = 0;
  let planHasSelfie = true;
  const dependencies = {
    "@/backend/auth/session": { HttpError, jsonError: (e) => Response.json({ error: e.message }, { status: e.status ?? 500 }) },
    "@/backend/database/query": { one: async (sql, params) => sql.includes("tenant_ai_features") ? { face_search: true, selfie_search: planHasSelfie } : (await pg.query(sql, params)).rows[0] ?? null },
    "@/backend/events/people": { eventAccess: async () => ({ studio: { guest_selfie_only: true }, isStudio: false }) },
    "@/backend/auth/guest-access": { requirePrivateGallerySetup() {}, grantGuestMatch: async (event, person) => { assert.equal(event, eventId); assert.equal(person, cluster); grants++; } },
    "@/backend/photo-ai/faces": {
      facesAvailable: () => modelsAvailable,
      analyseSelfie: async () => ({ face: { embedding: [1, ...Array(511).fill(0)] } }),
      vectorLiteral: (v) => JSON.stringify(v),
    },
    "@/backend/auth/rate-limit": { clientIp: () => "test", rateLimit: async () => true },
    sharp: { default: sharp },
  };
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL("../../app/api/events/[eventId]/selfie/route.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, { exports, require: (name) => {
    if (!(name in dependencies)) throw new Error(`Unexpected dependency ${name}`);
    return dependencies[name];
  }, Buffer, File, Response, process: { env: {} } });
  const ctx = { params: Promise.resolve({ eventId }) };
  const send = (body, headers) => exports.POST(new Request("http://localhost/selfie", { method: "POST", body, headers }), ctx);
  modelsAvailable = false;
  assert.equal((await send("{}", { "content-type": "application/json" })).status, 400, "missing input is rejected even when models are unavailable");
  modelsAvailable = true;
  const bytes = await sharp({ create: { width: 16, height: 16, channels: 3, background: "white" } }).jpeg().toBuffer();
  const form = () => { const body = new FormData(); body.append("selfie", new File([bytes], "selfie.jpg", { type: "image/jpeg" })); return body; };
  planHasSelfie = false;
  assert.equal((await send(form())).status, 503, "no selfie search when the studio's plan doesn't include it");
  planHasSelfie = true;
  const singlePhoto = await send(form());
  assert.equal(singlePhoto.status, 200);
  assert.equal((await singlePhoto.json()).reason, "no_match", "two weak detections in one photo do not count as two photo votes");
  await pg.query("insert into detected_faces values ($1,$2,$3,$4::vector)", [cluster, "44444444-4444-4444-8444-444444444444", eventId, JSON.stringify(embedding)]);
  assert.equal(grants, 0, "failed matches never grant access");
  const twoPhotos = await send(form());
  assert.equal(twoPhotos.status, 200);
  assert.equal((await twoPhotos.json()).person?.id, cluster, "weak matches in two distinct photos can agree");
  assert.equal(grants, 1, "successful match grants only the matched person");
  console.log("✓ Selfie validation and distinct-photo match voting");
} finally { await pg.close(); }
