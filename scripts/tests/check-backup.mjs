// Event backup: folder layout, AI sorting, download parts, the photo index, and the ZIP writer (folders,
// dates, ZIP64). Run: node scripts/tests/check-backup.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const TZ = "Asia/Kolkata";
const cache = new Map();
function load(rel) {
  if (cache.has(rel)) return cache.get(rel);
  const code = ts.transpileModule(readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const require = (name) => {
    if (name === "server-only") return {};
    if (name === "@/shared/utils") return { APP_TZ: TZ };
    if (name === "@/shared/timeline") return load("shared/timeline.ts");
    throw new Error(`Unexpected dependency ${name}`);
  };
  vm.runInNewContext(code, { exports, require, Buffer, Intl, Date, Math, Number, String, Map, Set, BigInt, ReadableStream, console });
  cache.set(rel, exports);
  return exports;
}

const plan = load("shared/backup-plan.ts");
const { zipStream, zipPath } = load("backend/storage/zip.ts");

// ---- layout -------------------------------------------------------------------------------------
const at = (h, m) => new Date(Date.UTC(2026, 11, 14, h - 5, m - 30)).toISOString(); // IST wall clock
let n = 0;
const photo = (time, extra = {}) => ({
  id: `00000000-0000-0000-0000-${String(++n).padStart(12, "0")}`,
  key: `e/full/${n}.jpg`,
  bytes: 10,
  original_filename: `DSC_${1000 + n}.JPG`,
  taken_at: time,
  width: 6000,
  height: 4000,
  burst_group_id: null,
  is_burst_cover: false,
  sharpness_score: 50,
  eyes_closed_count: 0,
  index_status: "done",
  people: [],
  ...extra,
});
const bride = "11111111-1111-1111-1111-111111111111";
const guest = "22222222-2222-2222-2222-222222222222";
const photos = [
  photo(at(10, 0), { people: [bride], original_filename: "first:shot?.jpg" }),
  photo(at(10, 5), { burst_group_id: "b1", is_burst_cover: true, people: [bride, guest] }),
  photo(at(10, 5), { burst_group_id: "b1", is_burst_cover: false }),
  photo(at(10, 10), { eyes_closed_count: 1 }),
  photo(at(10, 20), { sharpness_score: 1 }),
  photo(at(19, 30), { index_status: "pending", people: [] }),
  photo(at(19, 40), { original_filename: "=cmd()" }),
];
const people = [
  { id: guest, label: null, role_tag: null, is_hidden: false, photo_count: 9 },
  { id: bride, label: "Priya", role_tag: "bride", is_hidden: false, photo_count: 2 },
];
const base = { eventTitle: "Priya & Arjun", studioName: "Lens: Studio", photos, people, chapterTitles: [{ starts_at: at(19, 30), title: "Sangeet" }], asOf: at(20, 0) };

const m = plan.buildBackupPlan({ ...base, mode: "moments" });
assert.equal(m.root, "Priya & Arjun - Lens. Studio", "no ':' in folder names (Windows)");
assert.equal(m.photoCount, 7);
assert.equal(m.files.length, 7, "moments: every photo exactly once");
const paths = m.files.map((f) => f.path.slice(m.root.length + 1));
assert.match(paths[0], /^01 Morning \(10\.00 am - 10\.20 am\)\/0001 first\.shot_\.jpg$/i, paths[0]);
assert.ok(paths[2].includes("/Review - blurry, eyes closed, extra frames/"), "extra burst frame set aside");
assert.ok(paths[3].includes("/Review"), "eyes closed set aside");
assert.ok(paths[4].includes("/Review"), "blurriest frame set aside");
assert.ok(!paths[1].includes("/Review"), "burst cover stays a keeper");
assert.ok(paths[5].startsWith("02 Sangeet ("), "custom chapter title, new moment after a 45-minute gap");
assert.ok(!paths[5].includes("Review"), "unscanned photos are never set aside");
assert.match(m.readme, /7 original photos/);
assert.match(m.csv, /"'=cmd\(\)"/, "CSV cells can't run spreadsheet formulas");
assert.match(m.csv, /Priya; Person 002|Priya;/);

const p = plan.buildBackupPlan({ ...base, mode: "people" });
const pp = p.files.map((f) => f.path.slice(p.root.length + 1));
assert.ok(pp.some((x) => x.startsWith("People/001 Priya/")), "bride first, named");
assert.ok(pp.some((x) => x.startsWith("People/002 Person 002/")), "unnamed person numbered");
assert.equal(pp.filter((x) => x.endsWith("0002 DSC_1002.jpg")).length, 2, "a group photo is in each person's folder");
assert.ok(pp.some((x) => x.startsWith("Not scanned yet/")));
assert.ok(pp.some((x) => x.startsWith("Nobody recognised/")));

const d = plan.buildBackupPlan({ ...base, mode: "date" });
assert.ok(d.files.every((f) => f.path.includes("/2026-12-14/")), "date folders use the event's time zone");

const split = plan.buildBackupPlan({ ...base, mode: "moments", partBytes: 25 });
assert.deepEqual([...split.parts.map((x) => x.files.length)], [2, 2, 2, 1], "parts stay under the size, in order");
assert.equal(split.parts.flatMap((x) => x.files).length, 7);
assert.equal(plan.blurCutoff(photos.slice(0, 3)), -Infinity, "too few photos to judge blur");

// ---- ZIP writer ---------------------------------------------------------------------------------
assert.equal(zipPath("a/../b:c/ d. /e?.jpg", "x"), "a/b_c/d/e_.jpg");
async function bytes(stream) {
  const chunks = [];
  for (const r = stream.getReader(); ; ) {
    const { value, done } = await r.read();
    if (done) break;
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}
/** Independent reader: EOCD (or ZIP64 EOCD) → central directory → each local file. */
function readZip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocd >= 0, "end record");
  let count = buf.readUInt16LE(eocd + 10);
  let cdOffset = buf.readUInt32LE(eocd + 16);
  let zip64 = false;
  if (count === 0xffff || cdOffset === 0xffffffff) {
    const loc = eocd - 20;
    assert.equal(buf.readUInt32LE(loc), 0x07064b50, "ZIP64 locator");
    const z = Number(buf.readBigUInt64LE(loc + 8));
    assert.equal(buf.readUInt32LE(z), 0x06064b50, "ZIP64 end record");
    count = Number(buf.readBigUInt64LE(z + 32));
    cdOffset = Number(buf.readBigUInt64LE(z + 48));
    zip64 = true;
  }
  const files = [];
  let o = cdOffset;
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(o), 0x02014b50, "central header");
    const size = buf.readUInt32LE(o + 20), nl = buf.readUInt16LE(o + 28), xl = buf.readUInt16LE(o + 30), cl = buf.readUInt16LE(o + 32);
    const date = buf.readUInt16LE(o + 14), crc = buf.readUInt32LE(o + 16), local = buf.readUInt32LE(o + 42);
    const name = buf.toString("utf8", o + 46, o + 46 + nl);
    assert.equal(buf.readUInt32LE(local), 0x04034b50, `local header for ${name}`);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    files.push({ name, data: buf.subarray(start, start + size), crc, year: 1980 + (date >> 9) });
    o += 46 + nl + xl + cl;
  }
  return { files, zip64 };
}
const { crc32 } = load("backend/storage/zip.ts");
const z = readZip(
  await bytes(
    zipStream([
      { name: "Root/01 Morning/a.jpg", load: async () => Buffer.from("AAA"), date: new Date(2026, 11, 14, 10) },
      { name: "Root/01 Morning/a.jpg", load: async () => Buffer.from("BBB") },
      { name: "Root/missing.jpg", load: async () => null },
      { name: "Root/../evil.txt", load: async () => Buffer.from("x") },
    ]),
  ),
);
assert.deepEqual(z.files.map((f) => f.name), ["Root/01 Morning/a.jpg", "Root/01 Morning/a (2).jpg", "Root/evil.txt"], "folders kept, duplicates renamed, '..' removed, missing skipped");
assert.equal(z.files[0].year, 2026, "file keeps the photo's date");
assert.ok(z.files.every((f) => crc32(f.data) === f.crc), "CRCs match");
assert.equal(z.zip64, false);

const many = readZip(await bytes(zipStream(Array.from({ length: 70_000 }, (_, i) => ({ name: `p/${i}.txt`, load: async () => Buffer.from(String(i)) })))));
assert.equal(many.zip64, true, "over 65,535 files switches to ZIP64");
assert.equal(many.files.length, 70_000);
assert.equal(many.files[69_999].data.toString(), "69999");

console.log("Backup checks passed: layouts, AI review folder, parts, CSV safety, ZIP folders/dates/ZIP64.");
