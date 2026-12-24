// Builds the third-party licence notices for everything the product ships:
//   • npm packages reachable from package.json "dependencies" (not devDependencies — build tools aren't distributed)
//   • AI models, CDN-loaded libraries and fonts, listed by hand below
// Writes THIRD_PARTY_LICENSES.txt (full texts), public/third-party-licenses.txt (same, served) and
// data/generated/licenses.json (summary for the /licenses page). Run: npm run licenses
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));

/** Things the app uses that aren't npm dependencies. Keep in sync with frontend/browser/vision, frontend/browser/video-compress, scripts/fetch-models. */
const EXTRA = [
  {
    name: "YuNet face detector (face_detection_yunet_2023mar.onnx)",
    kind: "AI model",
    license: "MIT",
    author: "Shiqi Yu, Wei Wu and OpenCV contributors",
    url: "https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet",
    note: "Runs on our server to find faces in event photos.",
  },
  {
    name: "AuraFace v1 (glintr100.onnx)",
    kind: "AI model",
    license: "Apache-2.0",
    author: "fal.ai",
    url: "https://huggingface.co/fal/AuraFace-v1",
    note: "Runs on our server to group photos of the same person and for selfie search.",
  },
  {
    name: "DINOv2 small (Xenova/dinov2-small)",
    kind: "AI model",
    license: "Apache-2.0",
    author: "Meta Platforms, Inc.; ONNX conversion by Xenova",
    url: "https://huggingface.co/Xenova/dinov2-small",
    note: "Runs in the browser to recognise printed photos.",
  },
  {
    name: "Transformers.js 3.5.1 (@huggingface/transformers)",
    kind: "Library (loaded from CDN)",
    license: "Apache-2.0",
    author: "Hugging Face",
    url: "https://github.com/huggingface/transformers.js",
  },
  {
    name: "MindAR 1.2.5",
    kind: "Library (loaded from CDN)",
    license: "MIT",
    author: "HiuKim Yuen",
    url: "https://github.com/hiukim/mind-ar-js",
  },
  {
    name: "FFmpeg core for WebAssembly 0.12.10 (@ffmpeg/core)",
    kind: "Library (loaded from CDN, unmodified)",
    license: "GPL-2.0-or-later",
    author: "FFmpeg developers; ffmpeg.wasm by Jerome Wu",
    url: "https://github.com/ffmpegwasm/ffmpeg.wasm",
    note: "Runs in the browser as a separate program to compress videos before upload. Source code: https://github.com/ffmpegwasm/ffmpeg.wasm and https://ffmpeg.org/download.html. It is not linked into, and does not change the licence of, our own code.",
  },
  {
    name: "libvips (bundled inside sharp's prebuilt @img/sharp-* binaries)",
    kind: "Library (dynamically linked, unmodified)",
    license: "LGPL-3.0-or-later",
    author: "John Cupitt and libvips contributors",
    url: "https://github.com/libvips/libvips",
    note: "Used unmodified for image resizing on our server. Source code: https://github.com/libvips/libvips and https://github.com/lovell/sharp-libvips. You may replace it with your own build of libvips.",
  },
  {
    name: "Plus Jakarta Sans",
    kind: "Font",
    license: "OFL-1.1",
    author: "Tokotype",
    url: "https://github.com/tokotype/PlusJakartaSans",
    note: "Full font licence: /fonts/plus-jakarta-sans-OFL.txt",
  },
  {
    name: "Cormorant Garamond",
    kind: "Font",
    license: "OFL-1.1",
    author: "The Cormorant Project Authors; Christian Thalmann",
    url: "https://github.com/googlefonts/Cormorant",
    note: "Full font licence: /fonts/cormorant-garamond-OFL.txt",
  },
  {
    name: "Great Vibes",
    kind: "Font",
    license: "OFL-1.1",
    author: "The Great Vibes Pro Project Authors; Robert Leuschke",
    url: "https://github.com/googlefonts/great-vibes",
    note: "Full font licence: /fonts/great-vibes-OFL.txt",
  },
  {
    name: "Bodoni Moda",
    kind: "Font",
    license: "OFL-1.1",
    author: "The Bodoni Moda Project Authors; Owen Earl",
    url: "https://github.com/googlefonts/Bodoni",
    note: "Full font licence: /fonts/bodoni-moda-OFL.txt",
  },
  {
    name: "Anton",
    kind: "Font",
    license: "OFL-1.1",
    author: "The Anton Project Authors",
    url: "https://github.com/googlefonts/AntonFont",
    note: "Full font licence: /fonts/anton-OFL.txt",
  },
];

const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.|-|$)/i;

function findPackageDir(name, fromDir) {
  let dir = fromDir;
  for (;;) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function licenseOf(p) {
  if (typeof p.license === "string") return p.license;
  if (p.license?.type) return p.license.type;
  if (Array.isArray(p.licenses)) return p.licenses.map((l) => l.type ?? l).join(" OR ");
  return "UNKNOWN";
}

function authorOf(p) {
  const a = p.author;
  if (typeof a === "string") return a.replace(/\s*<[^>]*>/g, "").replace(/\s*\([^)]*\)/g, "").trim();
  return a?.name ?? "";
}

function repoOf(p) {
  const r = typeof p.repository === "string" ? p.repository : p.repository?.url;
  if (!r) return p.homepage ?? "";
  return r
    .replace(/^git\+/, "")
    .replace(/\.git$/, "")
    .replace(/^git:\/\//, "https://")
    .replace(/^github:/, "https://github.com/")
    .replace(/^(?!https?:)([\w-]+\/[\w.-]+)$/, "https://github.com/$1");
}

// Walk the production dependency tree.
const seen = new Map();
const queue = Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies }).map((name) => [name, ROOT]);
while (queue.length) {
  const [name, from] = queue.shift();
  const dir = findPackageDir(name, from);
  if (!dir) continue; // optional platform package not installed on this machine
  const p = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const id = `${p.name}@${p.version}`;
  if (seen.has(id)) continue;
  const files = readdirSync(dir).filter((f) => LICENSE_FILE.test(f));
  const text = files.map((f) => readFileSync(join(dir, f), "utf8").trim()).join("\n\n");
  seen.set(id, { name: p.name, version: p.version, license: licenseOf(p), author: authorOf(p), url: repoOf(p), text });
  for (const dep of Object.keys({ ...p.dependencies, ...p.optionalDependencies })) queue.push([dep, dir]);
}

const packages = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
const unknown = packages.filter((p) => p.license === "UNKNOWN");

// Full-text notices
const rule = "-".repeat(78);
const lines = [
  `Third-party software in ${pkg.name} ${pkg.version}`,
  `Generated ${new Date().toISOString().slice(0, 10)} by scripts/licenses.mjs`,
  "",
  "This product includes the following third-party components. Each is the property of its",
  "authors and is used under the licence shown. Full licence texts follow where the package ships one.",
  "",
  rule,
  "AI MODELS, CDN LIBRARIES AND FONTS",
  rule,
];
for (const e of EXTRA) {
  lines.push("", `${e.name}`, `  Type: ${e.kind}`, `  Licence: ${e.license}`, `  Copyright: ${e.author}`, `  Source: ${e.url}`);
  if (e.note) lines.push(`  Note: ${e.note}`);
}
lines.push("", rule, `NPM PACKAGES (${packages.length})`, rule);
for (const p of packages) {
  lines.push("", `${p.name} ${p.version}`, `  Licence: ${p.license}`);
  if (p.author) lines.push(`  Copyright: ${p.author}`);
  if (p.url) lines.push(`  Source: ${p.url}`);
  if (p.text) lines.push("", p.text.replace(/^/gm, "  "));
}
const txt = lines.join("\n") + "\n";
writeFileSync(join(ROOT, "THIRD_PARTY_LICENSES.txt"), txt);
writeFileSync(join(ROOT, "public", "third-party-licenses.txt"), txt);

// Summary for the page
mkdirSync(join(ROOT, "data", "generated"), { recursive: true });
writeFileSync(
  join(ROOT, "data", "generated", "licenses.json"),
  JSON.stringify(
    {
      generated: new Date().toISOString().slice(0, 10),
      extras: EXTRA,
      packages: packages.map(({ text: _t, ...rest }) => rest),
    },
    null,
    1,
  ) + "\n",
);

const counts = packages.reduce((m, p) => ((m[p.license] = (m[p.license] ?? 0) + 1), m), {});
console.log(`Licences: ${packages.length} packages + ${EXTRA.length} models/libraries/fonts`, counts);
if (unknown.length) console.log("No licence field:", unknown.map((p) => p.name).join(", "));
