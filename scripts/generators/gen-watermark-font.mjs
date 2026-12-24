// Builds backend/watermark/watermark-font.ts: glyph atlases of the site's own type for the photo credit watermark.
//   Name:  Cormorant Garamond italic 600  (the site's display serif)
//   Label: Plus Jakarta Sans 600          (the site's sans)
// Each glyph is drawn by headless Edge/Chrome, so its advance width, side bearing and kerning pairs are the font's
// real ones. Run from the repo root:  node scripts/generators/gen-watermark-font.mjs   (BROWSER=<path> to pick the browser)
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";

const root = process.cwd();
const browser = process.env.BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const fontUrl = (f) => `data:font/woff2;base64,${readFileSync(path.join(root, "frontend/assets/fonts", f)).toString("base64")}`;

const CHARS = [];
for (let c = 32; c < 127; c++) CHARS.push(c);
for (let c = 161; c < 256; c++) if (c !== 173) CHARS.push(c);
for (const ch of "–—‘’“”•…€™·") CHARS.push(ch.codePointAt(0));
const KERN_SET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,'’-&".split("");

const FONTS = [
  { key: "SERIF", family: "WmSerif", file: "cormorant-garamond-italic.woff2", style: "italic", weight: 600, size: 80 },
  { key: "SANS", family: "WmSans", file: "plus-jakarta-sans-normal.woff2", style: "normal", weight: 600, size: 44 },
];

// Runs in the page: returns metrics, glyph bitmaps (column-major alpha) and kerning for one font.
const pageJob = async ({ family, style, weight, size, chars, kernSet }) => {
  await document.fonts.load(`${style} ${weight} ${size}px ${family}`, "Ag");
  const font = `${style} ${weight} ${size}px ${family}`;
  const c = document.createElement("canvas");
  const W = size * 3, H = Math.ceil(size * 1.6), base = Math.ceil(size * 1.15), pen = size;
  c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.font = font; g.fontKerning = "normal";
  const glyphs = [], cols = [];
  let top = H, bottom = 0;
  const bitmaps = [];
  for (const code of chars) {
    const ch = String.fromCodePoint(code);
    g.clearRect(0, 0, W, H); g.fillStyle = "#fff"; g.textBaseline = "alphabetic"; g.fillText(ch, pen, base);
    const d = g.getImageData(0, 0, W, H).data;
    let l = W, r = -1;
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) { const a = d[(y * W + x) * 4 + 3]; if (a > 4) { if (x < l) l = x; if (x > r) r = x; if (y < top) top = y; if (y > bottom) bottom = y; } }
    bitmaps.push({ code, adv: g.measureText(ch).width, l, r, d });
  }
  // One shared vertical window for all glyphs of this font.
  top = Math.max(0, top - 1); bottom = Math.min(H - 1, bottom + 1);
  const rows = bottom - top + 1;
  for (const b of bitmaps) {
    if (b.r < 0) { glyphs.push([b.code, 0, 0, 0, Math.round(b.adv * 100) / 100]); continue; }
    const start = cols.length / rows;
    for (let x = b.l; x <= b.r; x++) for (let y = top; y <= bottom; y++) cols.push(b.d[(y * W + x) * 4 + 3]);
    glyphs.push([b.code, start, b.r - b.l + 1, b.l - pen, Math.round(b.adv * 100) / 100]);
  }
  const kern = [];
  const w1 = Object.fromEntries(kernSet.map((ch) => [ch, g.measureText(ch).width]));
  for (const a of kernSet) for (const b of kernSet) {
    const k = g.measureText(a + b).width - w1[a] - w1[b];
    if (Math.abs(k) >= 0.3) kern.push([a.codePointAt(0), b.codePointAt(0), Math.round(k * 100) / 100]);
  }
  const m = g.measureText("H");
  return { rows, baseline: base - top, capHeight: Math.round(m.actualBoundingBoxAscent * 100) / 100, glyphs, kern, cols };
};

const port = 9341;
const proc = spawn(browser, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), "wmfont-"))}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 60 && !ws; i++) {
  try { ws = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl; } catch {}
  if (!ws) await sleep(250);
}
const sock = new WebSocket(ws);
await new Promise((r) => sock.addEventListener("open", r));
let id = 0;
const pending = new Map();
sock.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
const run = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result.result.value;
};

const css = FONTS.map((f) => `@font-face{font-family:${f.family};src:url(${fontUrl(f.file)}) format("woff2");font-style:${f.style};font-weight:200 900}`).join("");
await run(`(() => { const s = document.createElement("style"); s.textContent = ${JSON.stringify(css)}; document.head.append(s); return true; })()`);

let out = `// Generated by scripts/generators/gen-watermark-font.mjs — do not edit by hand.
// Glyph atlases of the site's type for the photo credit watermark (backend/watermark/watermark-png.ts): column-major alpha,
// zlib-deflated, base64. Fonts: SIL Open Font License (public/fonts/*-OFL.txt).

export interface AtlasFont {
  /** Font size the atlas was drawn at, in px. */
  size: number;
  /** Atlas rows (every glyph column has this many). */
  rows: number;
  /** Row of the baseline, and the height of a capital H above it. */
  baseline: number;
  capHeight: number;
  /** [code point, first atlas column, ink width, ink offset from the pen, advance] */
  glyphs: ReadonlyArray<readonly [number, number, number, number, number]>;
  /** [left code point, right code point, kerning in px at \`size\`] */
  kern: ReadonlyArray<readonly [number, number, number]>;
  atlas: string;
}
`;
for (const f of FONTS) {
  const r = await run(`(${pageJob.toString()})(${JSON.stringify({ family: f.family, style: f.style, weight: f.weight, size: f.size, chars: CHARS, kernSet: KERN_SET })})`);
  const atlas = deflateSync(Buffer.from(r.cols), { level: 9 }).toString("base64");
  out += `\n/** ${f.file.replace(".woff2", "")}, weight ${f.weight} */\nexport const ${f.key}: AtlasFont = ${JSON.stringify({ size: f.size, rows: r.rows, baseline: r.baseline, capHeight: r.capHeight, glyphs: r.glyphs, kern: r.kern, atlas })};\n`;
  console.log(`${f.key}: ${r.glyphs.length} glyphs, ${r.kern.length} kerning pairs, ${r.rows} rows, ${(atlas.length / 1024).toFixed(0)} KB`);
}
writeFileSync(path.join(root, "backend/watermark/watermark-font.ts"), out);
sock.close();
spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" }).on("exit", () => process.exit(0));
