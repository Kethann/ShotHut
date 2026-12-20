import { ATLAS, FONT_HEIGHT, GLYPHS } from "@/lib/watermark-font";

/**
 * A watermark text as a small transparent PNG, drawn with the built-in glyph atlas. Used on Cloudflare Workers, where
 * Cloudflare Images places it on the preview but can't draw text itself. Plain Web APIs only (no native code).
 */
const FONT_SIZE = 32; // the atlas was rendered at this font size
const BASELINE = 31;

let atlas: Promise<Uint8Array> | null = null;
const glyphs = new Map(GLYPHS.map((g) => [g[0], g]));

async function streamBytes(input: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([input as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function atlasBytes(): Promise<Uint8Array> {
  atlas ??= streamBytes(Uint8Array.from(atob(ATLAS), (c) => c.charCodeAt(0)), new DecompressionStream("deflate"));
  return atlas;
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

/**
 * `text` at `size` px (font size), white at 75 % with a soft dark shadow. Returns the PNG and where its baseline sits,
 * so the caller can line it up like the sharp version (baseline `size` px above the bottom edge).
 */
export async function watermarkPng(text: string, size: number): Promise<{ png: Uint8Array; width: number; height: number; pad: number; baseline: number } | null> {
  const chars = [...text.replace(/[<>&"']/g, "").slice(0, 60)].map((c) => glyphs.get(c.charCodeAt(0))).filter((g) => g !== undefined);
  if (!chars.some((g) => g[2] > 0)) return null;
  const a = await atlasBytes();
  const s = size / FONT_SIZE;
  const shadow = Math.max(1, Math.round(size / 18));
  const pad = shadow + 1;
  const textW = Math.ceil(chars.reduce((n, g) => n + g[3], 0) * s);
  const width = textW + pad * 2;
  const height = Math.ceil(FONT_HEIGHT * s) + pad * 2;
  const alpha = new Float32Array(width * height); // text coverage, 0..1

  let penX = pad;
  for (const [, col, inkW, advance] of chars) {
    const gw = Math.ceil(inkW * s);
    for (let x = 0; x < gw; x++) {
      const sx = Math.min(inkW - 1, (x + 0.5) / s - 0.5);
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(inkW - 1, x0 + 1);
      const fx = Math.max(0, sx - x0);
      for (let y = 0; y < height - pad * 2; y++) {
        const sy = Math.min(FONT_HEIGHT - 1, (y + 0.5) / s - 0.5);
        const y0 = Math.max(0, Math.floor(sy));
        const y1 = Math.min(FONT_HEIGHT - 1, y0 + 1);
        const fy = Math.max(0, sy - y0);
        const p = (cx: number, cy: number) => (a[(col + cx) * FONT_HEIGHT + cy] ?? 0) / 255;
        const v = (p(x0, y0) * (1 - fx) + p(x1, y0) * fx) * (1 - fy) + (p(x0, y1) * (1 - fx) + p(x1, y1) * fx) * fy;
        const i = (y + pad) * width + Math.round(penX) + x;
        if (v > 0 && i < alpha.length) alpha[i] = Math.max(alpha[i] ?? 0, v);
      }
    }
    penX += advance * s;
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = (alpha[y * width + x] ?? 0) * 0.75;
      const sh = x >= shadow && y >= shadow ? (alpha[(y - shadow) * width + (x - shadow)] ?? 0) * 0.35 : 0;
      const out = t + sh * (1 - t); // white text over its shadow
      const o = (y * width + x) * 4;
      if (out <= 0) continue;
      const white = (t * 255) / out;
      rgba[o] = rgba[o + 1] = rgba[o + 2] = Math.round(white);
      rgba[o + 3] = Math.round(out * 255);
    }
  }
  return { png: await encodePng(width, height, rgba), width, height, pad, baseline: pad + Math.round(BASELINE * s) };
}
