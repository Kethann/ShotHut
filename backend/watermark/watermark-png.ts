import { SANS, SERIF, type AtlasFont } from "@/backend/watermark/watermark-font";

/**
 * The photo credit watermark, drawn as a transparent PNG with the site's own type (glyph atlases in
 * backend/watermark/watermark-font.ts). Plain Web APIs only, so it runs the same on a Node server and on Cloudflare Workers.
 *
 *            ───  PHOTOGRAPHS BY        Plus Jakarta Sans 600, spaced capitals
 *        Royal Frames Studio            Cormorant Garamond italic 600, kerned
 *                 royalframes.in        (optional) Plus Jakarta Sans, lightly spaced
 *
 * Lines are right-aligned on their ink, so the italic's overhang doesn't push the block off the edge.
 */

const LABEL = "PHOTOGRAPHS BY";

interface Prepared {
  font: AtlasFont;
  alpha: Uint8Array;
  glyphs: Map<number, readonly [number, number, number, number, number]>;
  kern: Map<number, number>;
}

const prepared = new Map<AtlasFont, Promise<Prepared>>();

async function streamBytes(input: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([input as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function prepare(font: AtlasFont): Promise<Prepared> {
  let p = prepared.get(font);
  if (!p) {
    p = streamBytes(Uint8Array.from(atob(font.atlas), (c) => c.charCodeAt(0)), new DecompressionStream("deflate")).then((alpha) => ({
      font,
      alpha,
      glyphs: new Map(font.glyphs.map((g) => [g[0], g])),
      kern: new Map(font.kern.map(([a, b, k]) => [a * 65536 + b, k])),
    }));
    prepared.set(font, p);
  }
  return p;
}

/** A line of text as coverage (0..1), drawn at `px` font size. `left`/`right` are its ink edges; `baseline` its row. */
interface Line {
  cov: Float32Array;
  width: number;
  height: number;
  baseline: number;
  capHeight: number;
}

/** Ink extent of `text` at the atlas size, with kerning and `tracking` (em). null if nothing would be drawn. */
function layout(p: Prepared, text: string, tracking: number) {
  const items: { g: readonly [number, number, number, number, number]; x: number }[] = [];
  let pen = 0;
  let prev = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  const track = tracking * p.font.size;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    const g = p.glyphs.get(code);
    if (!g) continue; // outside the atlas (non-Latin script): skipped
    if (prev) pen += p.kern.get(prev * 65536 + code) ?? 0;
    if (g[2] > 0) {
      items.push({ g, x: pen });
      minX = Math.min(minX, pen + g[3]);
      maxX = Math.max(maxX, pen + g[3] + g[2]);
    }
    pen += g[4] + track;
    prev = code;
  }
  return items.length ? { items, minX, maxX } : null;
}

/** Draws a laid-out line into a coverage buffer at `px` font size (area-averaged when shrinking, bilinear when growing). */
function rasterize(p: Prepared, l: NonNullable<ReturnType<typeof layout>>, px: number): Line {
  const { font, alpha } = p;
  const rows = font.rows;
  // 1. At atlas size, whole pixels.
  const sw = Math.ceil(l.maxX - l.minX) + 2;
  const src = new Float32Array(sw * rows);
  for (const { g, x } of l.items) {
    const left = Math.round(x + g[3] - l.minX) + 1;
    for (let c = 0; c < g[2]; c++) {
      const dx = left + c;
      if (dx < 0 || dx >= sw) continue;
      const col = (g[1] + c) * rows;
      for (let y = 0; y < rows; y++) {
        const v = (alpha[col + y] ?? 0) / 255;
        const i = y * sw + dx;
        if (v > (src[i] ?? 0)) src[i] = v;
      }
    }
  }
  // 2. To the requested size.
  const s = px / font.size;
  const width = Math.max(1, Math.ceil(sw * s));
  const height = Math.max(1, Math.ceil(rows * s));
  const cov = new Float32Array(width * height);
  const n = Math.max(1, Math.ceil(1 / s)); // samples per axis per output pixel
  const at = (x: number, y: number) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const get = (cx: number, cy: number) => (cx < 0 || cy < 0 || cx >= sw || cy >= rows ? 0 : (src[cy * sw + cx] ?? 0));
    return (get(x0, y0) * (1 - fx) + get(x0 + 1, y0) * fx) * (1 - fy) + (get(x0, y0 + 1) * (1 - fx) + get(x0 + 1, y0 + 1) * fx) * fy;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) sum += at((x + (i + 0.5) / n) / s - 0.5, (y + (j + 0.5) / n) / s - 0.5);
      cov[y * width + x] = sum / (n * n);
    }
  }
  return { cov, width, height, baseline: font.baseline * s, capHeight: font.capHeight * s };
}

/** Separable box blur, run twice (close to a Gaussian). */
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  let a = src;
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += x >= 0 && x < w ? (a[y * w + x] ?? 0) : 0;
      for (let x = 0; x < w; x++) {
        b[y * w + x] = acc / (2 * r + 1);
        const add = x + r + 1, sub = x - r;
        if (add < w) acc += a[y * w + add] ?? 0;
        if (sub >= 0) acc -= a[y * w + sub] ?? 0;
      }
    }
    const c = new Float32Array(w * h);
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += y >= 0 && y < h ? (b[y * w + x] ?? 0) : 0;
      for (let y = 0; y < h; y++) {
        c[y * w + x] = acc / (2 * r + 1);
        const add = y + r + 1, sub = y - r;
        if (add < h) acc += b[add * w + x] ?? 0;
        if (sub >= 0) acc -= b[sub * w + x] ?? 0;
      }
    }
    a = c;
  }
  return a;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

async function encodePng(width: number, height: number, rgba: Uint8Array): Promise<Uint8Array> {
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", await streamBytes(raw, new CompressionStream("deflate"))),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export interface CreditMark {
  png: Uint8Array;
  width: number;
  height: number;
  /** Where the block's ink sits inside the PNG: right edge, left edge, top of the label, and the last baseline. */
  inkRight: number;
  inkLeft: number;
  inkTop: number;
  baseline: number;
}

/**
 * The credit block for `name` (and optional `website`), with the name set at `size` px, never wider than
 * `maxWidth` (it shrinks to fit). null when the name has no drawable characters.
 */
export async function creditMark(opts: {
  name: string;
  website?: string | null;
  size: number;
  maxWidth: number;
  /** "light": white with a soft shadow (default, for mid and dark corners). "dark": charcoal with a soft light halo. */
  ink?: "light" | "dark";
}): Promise<CreditMark | null> {
  const [serif, sans] = await Promise.all([prepare(SERIF), prepare(SANS)]);
  const name = opts.name.replace(/\s+/g, " ").trim().slice(0, 60);
  const site = (opts.website ?? "").trim().toLowerCase().slice(0, 60);
  const nameL = layout(serif, name, 0.01);
  if (!nameL) return null;
  const labelL = layout(sans, LABEL, 0.26)!;
  const siteL = site ? layout(sans, site, 0.06) : null;

  // Shrink the whole block if the name would be wider than allowed.
  let size = opts.size;
  const nameW = ((nameL.maxX - nameL.minX) * size) / serif.font.size;
  if (nameW > opts.maxWidth) size = Math.max(10, (size * opts.maxWidth) / nameW);
  const small = Math.max(9.5, size * 0.3);

  const nameLine = rasterize(serif, nameL, size);
  const label = rasterize(sans, labelL, small);
  const siteLine = siteL ? rasterize(sans, siteL, small * 1.05) : null;

  // Vertical rhythm, from the top of the label's capitals.
  const ruleGap = Math.max(5, small * 0.95);
  const ruleLen = Math.max(small * 2.4, size * 1.15);
  const yLabel = label.capHeight; // baseline of the label
  const yName = yLabel + size * 0.3 + nameLine.capHeight;
  const ySite = siteLine ? yName + size * 0.42 + siteLine.capHeight : yName;

  const shadowR = Math.max(2, Math.round(size / 8));
  const shadowDy = Math.max(1, Math.round(size / 26));
  const pad = shadowR * 3 + shadowDy;
  const blockW = Math.ceil(Math.max(nameLine.width, label.width + ruleGap + ruleLen, siteLine?.width ?? 0));
  const descent = Math.max(nameLine.height - nameLine.baseline, siteLine ? siteLine.height - siteLine.baseline : 0);
  const width = blockW + pad * 2;
  const height = Math.ceil(ySite + descent + label.baseline) + pad * 2; // label.baseline: room above the label's caps
  const top = pad + label.baseline - label.capHeight; // canvas row of y = 0 (top of the label's capitals)
  const right = pad + blockW; // the shared right ink edge

  const cov = new Float32Array(width * height);
  const put = (line: Line, baselineY: number, opacity = 1) => {
    const x0 = Math.round(right - line.width);
    const y0 = Math.round(top + baselineY - line.baseline);
    for (let y = 0; y < line.height; y++) {
      const dy = y0 + y;
      if (dy < 0 || dy >= height) continue;
      for (let x = 0; x < line.width; x++) {
        const dx = x0 + x;
        if (dx < 0 || dx >= width) continue;
        const v = (line.cov[y * line.width + x] ?? 0) * opacity;
        const i = dy * width + dx;
        if (v > (cov[i] ?? 0)) cov[i] = v;
      }
    }
    return x0;
  };
  put(nameLine, yName);
  const labelLeft = put(label, yLabel, 0.92);
  if (siteLine) put(siteLine, ySite, 0.74);

  // Hairline rule before the label, centred on its capitals, with soft (sub-pixel) edges.
  const thick = Math.max(1, size / 34);
  const ruleY = top + yLabel - label.capHeight / 2;
  const rx1 = labelLeft - ruleGap;
  const rx0 = rx1 - ruleLen;
  for (let y = Math.floor(ruleY - thick); y <= Math.ceil(ruleY + thick); y++) {
    const vy = Math.max(0, Math.min(1, thick / 2 + 0.5 - Math.abs(y + 0.5 - ruleY)));
    for (let x = Math.floor(rx0); x <= Math.ceil(rx1); x++) {
      const vx = Math.max(0, Math.min(1, x + 1 - rx0, rx1 - x));
      const i = y * width + x;
      if (y >= 0 && y < height && x >= 0 && x < width) cov[i] = Math.max(cov[i] ?? 0, vx * vy * 0.85);
    }
  }

  // Two shadows under the ink, in the opposite tone: a tight one that keeps small capitals crisp and a wide soft
  // one that separates the credit from busy backgrounds.
  const dark = opts.ink === "dark";
  const ink = dark ? [34, 29, 40] : [255, 255, 255];
  const halo = dark ? [255, 252, 246] : [0, 0, 0];
  const inkAlpha = dark ? 0.86 : 0.94;
  const tight = blur(cov, width, height, Math.max(1, Math.round(size / 36)));
  const soft = blur(cov, width, height, shadowR);
  const dy = dark ? 0 : shadowDy;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = (cov[y * width + x] ?? 0) * inkAlpha;
      const sy = y - dy;
      const s0 = sy >= 0 ? Math.min(1, (tight[sy * width + x] ?? 0) * (dark ? 0.55 : 0.4) + (soft[sy * width + x] ?? 0) * (dark ? 0.4 : 0.38)) : 0;
      const a = t + s0 * (1 - t);
      if (a <= 0.002) continue;
      const o = (y * width + x) * 4;
      const k = t / a; // share of the ink in this pixel
      rgba[o] = Math.round(ink[0]! * k + halo[0]! * (1 - k));
      rgba[o + 1] = Math.round(ink[1]! * k + halo[1]! * (1 - k));
      rgba[o + 2] = Math.round(ink[2]! * k + halo[2]! * (1 - k));
      rgba[o + 3] = Math.round(a * 255);
    }
  }

  const inkLeft = Math.min(right - nameLine.width, rx0, siteLine ? right - siteLine.width : Infinity);
  return { png: await encodePng(width, height, rgba), width, height, inkRight: width - right, inkLeft: Math.floor(inkLeft), inkTop: Math.round(top), baseline: Math.round(top + ySite) };
}

/**
 * Which ink reads best under the credit (raw 8-bit pixels; `size` and `margin` as passed to creditMark and used for
 * placing it): charcoal when that patch is bright (white dresses, skies, studio backdrops), white otherwise.
 */
export function cornerInk(pixels: Uint8Array, width: number, height: number, channels: number, size: number, margin: number): "light" | "dark" {
  const x0 = Math.max(0, Math.floor(width - margin - Math.min(width * 0.5, size * 9)));
  const y0 = Math.max(0, Math.floor(height - margin - size * 2.2));
  const x1 = Math.max(x0 + 1, width - Math.floor(margin / 2));
  const y1 = Math.max(y0 + 1, height - Math.floor(margin / 2));
  const step = Math.max(1, Math.floor(size / 8));
  let sum = 0;
  let n = 0;
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const i = (y * width + x) * channels;
      sum += (0.2126 * (pixels[i] ?? 0) + 0.7152 * (pixels[i + 1] ?? 0) + 0.0722 * (pixels[i + 2] ?? 0)) / 255;
      n++;
    }
  }
  return n && sum / n > 0.6 ? "dark" : "light";
}
