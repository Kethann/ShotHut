// Renders printable ASCII, Latin-1 and common punctuation (bold sans) into a compact alpha atlas for lib/watermark-font.ts.
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
const root = process.argv[2] ?? process.cwd(); // run from the repo root: node scripts/gen-watermark-font.mjs
const require = createRequire(root + "/package.json");
const sharp = require("sharp");
const H = 40, FS = 32, BASE = 31, BOX = 56;
const glyphs = [];
const cols = [];
const codes = [];
for (let c = 32; c < 127; c++) codes.push(c);
for (let c = 161; c < 256; c++) if (c !== 173) codes.push(c);
for (const ch of "–—‘’“”•…€™") codes.push(ch.codePointAt(0));
for (const c of codes) {
  const ch = String.fromCharCode(c);
  const esc = ch.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${BOX}" height="${H}"><text x="2" y="${BASE}" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${FS}" fill="#fff" xml:space="preserve">${esc}</text></svg>`;
  const { data, info } = await sharp(Buffer.from(svg)).extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  let left = BOX, right = -1;
  for (let x = 0; x < info.width; x++) for (let y = 0; y < H; y++) if (data[y * info.width + x] > 8) { left = Math.min(left, x); right = Math.max(right, x); }
  if (right < 0) { glyphs.push([c, 0, 0, 9]); continue; } // space
  const w = right - left + 1;
  for (let x = left; x <= right; x++) for (let y = 0; y < H; y++) cols.push(data[y * info.width + x]);
  glyphs.push([c, cols.length / H - w, w, w + 3]); // char, column offset in atlas, ink width, advance
}
const atlas = deflateSync(Buffer.from(cols), { level: 9 }).toString("base64");
const out = `// Generated: bold sans glyphs for ASCII, Latin-1 and common punctuation as an alpha atlas (column-major, ${H} px tall, baseline ${BASE}).
// Used to draw live-event watermarks on Cloudflare Workers, where there is no font renderer.
export const FONT_HEIGHT = ${H};
/** [char code, first atlas column, ink width, advance] */
export const GLYPHS: ReadonlyArray<readonly [number, number, number, number]> = ${JSON.stringify(glyphs)};
/** zlib-deflated alpha bytes, column by column, FONT_HEIGHT per column. */
export const ATLAS = "${atlas}";
`;
writeFileSync(root + "/lib/watermark-font.ts", out);
console.log("glyphs", glyphs.length, "atlas cols", cols.length / H, "b64", atlas.length);
