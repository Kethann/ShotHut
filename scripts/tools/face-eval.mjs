// Measures face-matching accuracy on your own photos, with the exact pipeline the app uses
// (backend/photo-ai/faces.ts: YuNet + AuraFace + flip averaging + quality checks).
//
//   npm run faces:eval -- <folder>
//
// <folder> laid out one sub-folder per person, a few photos each (any names):
//   eval/
//     asha/   1.jpg 2.jpg 3.jpg …   (selfies and event photos of Asha)
//     ravi/   …
// Each photo should show that person as its largest face. 10+ people with 4+ photos each gives
// useful numbers; more is better. Use photos you have permission to use, and delete them afterwards.
//
// Prints:
//   - genuine (same person) vs impostor (different people) similarity spread;
//   - for each threshold: true-match rate (TAR) and false-match rate (FAR);
//   - the threshold to use for SELFIE_MATCH_THRESHOLD / FACE_MATCH_THRESHOLD at a 0.1 % false-match rate;
//   - rank-1 accuracy: for each photo, is the most similar other photo the same person?
// A folder with plain images (no sub-folders) just lists the faces found in each and their quality.
import { readdirSync, statSync } from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = pathToFileURL(path.resolve(import.meta.dirname, "..", "..") + path.sep).href;
// Resolve the app's "@/…" imports to its .ts files, so this runs the real pipeline without a build.
register(
  "data:text/javascript," +
    encodeURIComponent(`
      export async function resolve(spec, ctx, next) {
        if (spec.startsWith("@/")) return next(new URL(spec.slice(2) + ".ts", ${JSON.stringify(root)}).href, ctx);
        return next(spec, ctx);
      }`),
);
const { findFaces, facesAvailable } = await import("../../backend/photo-ai/faces.ts");
const sharp = (await import("sharp")).default;

const dir = process.argv[2];
if (!dir) {
  console.error("Usage: npm run faces:eval -- <folder>");
  process.exit(1);
}
if (!facesAvailable()) {
  console.error("Face models are missing. Run: npm run models:fetch");
  process.exit(1);
}

const IMAGE = /\.(jpe?g|png|webp)$/i;
const isDir = (p) => statSync(p).isDirectory();

async function load(file, max = 1600) {
  const { data, info } = await sharp(file, { failOn: "none" })
    .rotate()
    .resize({ width: max, height: max, fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

const dot = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const fmt = (x) => x.toFixed(3);

const people = readdirSync(dir).filter((n) => isDir(path.join(dir, n)));

if (!people.length) {
  // Smoke test: faces per image.
  for (const f of readdirSync(dir).filter((n) => IMAGE.test(n))) {
    const faces = await findFaces(await load(path.join(dir, f)));
    console.log(
      f,
      faces.length ? faces.map((x) => `q=${fmt(x.quality)} eyes=${x.checks.eyeDistancePx.toFixed(0)}px turn=${fmt(x.checks.turn)} sharp=${x.checks.sharpness.toFixed(0)} light=${x.checks.brightness.toFixed(0)}`).join(" | ") : "no face",
    );
  }
  process.exit(0);
}

/** @type {{ person: string, file: string, emb: Float32Array, quality: number }[]} */
const samples = [];
let skipped = 0;
for (const person of people) {
  for (const f of readdirSync(path.join(dir, person)).filter((n) => IMAGE.test(n))) {
    const faces = await findFaces(await load(path.join(dir, person, f)));
    const face = faces.sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0];
    if (!face) {
      skipped++;
      console.log(`  no face: ${person}/${f}`);
      continue;
    }
    samples.push({ person, file: f, emb: face.embedding, quality: face.quality });
  }
}
console.log(`\n${samples.length} faces from ${people.length} people (${skipped} photos without a face)\n`);
if (samples.length < 4) process.exit(0);

const genuine = [];
const impostor = [];
for (let i = 0; i < samples.length; i++) {
  for (let j = i + 1; j < samples.length; j++) {
    (samples[i].person === samples[j].person ? genuine : impostor).push(dot(samples[i].emb, samples[j].emb));
  }
}
genuine.sort((a, b) => a - b);
impostor.sort((a, b) => a - b);
const q = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(p * arr.length))] ?? NaN;
console.log(`same person   (${genuine.length} pairs): min ${fmt(genuine[0])}  5% ${fmt(q(genuine, 0.05))}  median ${fmt(q(genuine, 0.5))}`);
console.log(`different     (${impostor.length} pairs): median ${fmt(q(impostor, 0.5))}  99% ${fmt(q(impostor, 0.99))}  max ${fmt(impostor[impostor.length - 1])}\n`);

console.log("threshold   true matches (TAR)   false matches (FAR)");
for (let t = 0.3; t <= 0.701; t += 0.05) {
  const tar = genuine.filter((s) => s >= t).length / (genuine.length || 1);
  const far = impostor.filter((s) => s >= t).length / (impostor.length || 1);
  console.log(`  ${t.toFixed(2)}       ${pct(tar).padStart(6)}               ${pct(far).padStart(6)}`);
}

// Lowest threshold keeping false matches at or under 0.1 %.
const farTarget = 0.001;
const cut = impostor[Math.min(impostor.length - 1, Math.ceil(impostor.length * (1 - farTarget)))] ?? 0.5;
const tarAtCut = genuine.filter((s) => s > cut).length / (genuine.length || 1);
console.log(`\nAt FAR ≤ 0.1 %: threshold ${fmt(cut)} → ${pct(tarAtCut)} of same-person pairs match.`);

// Rank-1: each face as the "selfie", every other face as the gallery.
let hit = 0;
let lowQ = 0;
for (let i = 0; i < samples.length; i++) {
  let best = -2;
  let who = "";
  for (let j = 0; j < samples.length; j++) {
    if (i === j) continue;
    const s = dot(samples[i].emb, samples[j].emb);
    if (s > best) [best, who] = [s, samples[j].person];
  }
  if (who === samples[i].person) hit++;
  if (samples[i].quality < 0.35) lowQ++;
}
console.log(`Rank-1 accuracy: ${pct(hit / samples.length)} (${hit}/${samples.length}); ${lowQ} faces scored low quality (< 0.35).`);
console.log("\nSet SELFIE_MATCH_THRESHOLD near the FAR 0.1 % threshold, and FACE_MATCH_THRESHOLD a little above it.");
process.exit(0); // the ONNX runtime keeps worker threads alive
