/** Grayscale images, Harris corners, patch descriptors and mutual matching. Pure TS, no deps. */
import type { Pt } from "./homography";

export interface Gray {
  w: number;
  h: number;
  data: Float32Array;
}

export interface Features {
  pts: Pt[];
  /** normalised 64-d descriptors (zero mean, unit length) */
  desc: Float32Array[];
}

export function toGray(img: ImageData): Gray {
  const { width: w, height: h, data } = img;
  const out = new Float32Array(w * h);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = 0.299 * data[j]! + 0.587 * data[j + 1]! + 0.114 * data[j + 2]!;
  return { w, h, data: out };
}

function blur3(g: Gray): Gray {
  const { w, h, data } = g;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const l = data[y * w + Math.max(0, x - 1)]!;
      const r = data[y * w + Math.min(w - 1, x + 1)]!;
      tmp[y * w + x] = (l + 2 * data[y * w + x]! + r) / 4;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = tmp[Math.max(0, y - 1) * w + x]!;
      const d = tmp[Math.min(h - 1, y + 1) * w + x]!;
      out[y * w + x] = (u + 2 * tmp[y * w + x]! + d) / 4;
    }
  return { w, h, data: out };
}

/** Sobel gradients. Returns Ix, Iy and mean gradient magnitude (texture/edge richness). */
export function gradients(g: Gray): { ix: Float32Array; iy: Float32Array; meanMag: number } {
  const { w, h, data } = g;
  const ix = new Float32Array(w * h);
  const iy = new Float32Array(w * h);
  let mag = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = data[i - w - 1]!, b = data[i - w]!, c = data[i - w + 1]!;
      const d = data[i - 1]!, f = data[i + 1]!;
      const gg = data[i + w - 1]!, hh = data[i + w]!, k = data[i + w + 1]!;
      const gx = c + 2 * f + k - a - 2 * d - gg;
      const gy = gg + 2 * hh + k - a - 2 * b - c;
      ix[i] = gx;
      iy[i] = gy;
      mag += Math.hypot(gx, gy);
    }
  return { ix, iy, meanMag: mag / Math.max(1, (w - 2) * (h - 2)) };
}

const PATCH = 8; // descriptor half-size → 16x16 patch

/** Harris corners with 7x7 non-maximum suppression; strongest `max` kept. */
export function harris(g: Gray, max = 200): Pt[] {
  const s = blur3(g);
  const { w, h } = s;
  const { ix, iy } = gradients(s);
  const R = new Float32Array(w * h);
  let rMax = 0;
  const r = 2; // 5x5 window
  for (let y = PATCH + 1; y < h - PATCH - 1; y++)
    for (let x = PATCH + 1; x < w - PATCH - 1; x++) {
      let sxx = 0, syy = 0, sxy = 0;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const i = (y + dy) * w + x + dx;
          const gx = ix[i]!, gy = iy[i]!;
          sxx += gx * gx;
          syy += gy * gy;
          sxy += gx * gy;
        }
      const v = sxx * syy - sxy * sxy - 0.04 * (sxx + syy) ** 2;
      R[y * w + x] = v;
      if (v > rMax) rMax = v;
    }
  const thr = rMax * 0.01;
  const cand: { x: number; y: number; v: number }[] = [];
  for (let y = PATCH + 1; y < h - PATCH - 1; y++)
    for (let x = PATCH + 1; x < w - PATCH - 1; x++) {
      const v = R[y * w + x]!;
      if (v <= thr) continue;
      let isMax = true;
      for (let dy = -3; dy <= 3 && isMax; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          if ((dx || dy) && R[(y + dy) * w + x + dx]! > v) {
            isMax = false;
            break;
          }
        }
      if (isMax) cand.push({ x, y, v });
    }
  cand.sort((a, b) => b.v - a.v);
  return cand.slice(0, max).map((c) => [c.x, c.y] as Pt);
}

/** 16x16 patch averaged 2x2 → 8x8 = 64 values, normalised for lighting invariance. */
export function describe(g: Gray, pts: Pt[]): Features {
  const s = blur3(g);
  const outPts: Pt[] = [];
  const desc: Float32Array[] = [];
  for (const [px, py] of pts) {
    const d = new Float32Array(64);
    let k = 0;
    for (let by = -PATCH; by < PATCH; by += 2)
      for (let bx = -PATCH; bx < PATCH; bx += 2) {
        const i = (py + by) * s.w + px + bx;
        d[k++] = (s.data[i]! + s.data[i + 1]! + s.data[i + s.w]! + s.data[i + s.w + 1]!) / 4;
      }
    let mean = 0;
    for (const v of d) mean += v;
    mean /= 64;
    let norm = 0;
    for (let i = 0; i < 64; i++) {
      d[i]! -= mean;
      norm += d[i]! * d[i]!;
    }
    norm = Math.sqrt(norm);
    if (norm < 1e-3) continue; // flat patch: not distinctive
    for (let i = 0; i < 64; i++) d[i]! /= norm;
    outPts.push([px, py]);
    desc.push(d);
  }
  return { pts: outPts, desc };
}

export function extract(g: Gray, max = 200): Features {
  return describe(g, harris(g, max));
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

/** Mutual-best matches with a minimum correlation and a distinctiveness margin. */
export function matchFeatures(a: Features, b: Features, minScore = 0.75, margin = 0.04): { src: Pt[]; dst: Pt[] } {
  const bestA = new Int32Array(a.desc.length).fill(-1);
  const scoreA = new Float32Array(a.desc.length);
  const bestB = new Int32Array(b.desc.length).fill(-1);
  const scoreB = new Float32Array(b.desc.length).fill(-2);
  for (let i = 0; i < a.desc.length; i++) {
    let s1 = -2, s2 = -2, j1 = -1;
    for (let j = 0; j < b.desc.length; j++) {
      const s = dot(a.desc[i]!, b.desc[j]!);
      if (s > s1) {
        s2 = s1;
        s1 = s;
        j1 = j;
      } else if (s > s2) s2 = s;
      if (s > scoreB[j]!) {
        scoreB[j] = s;
        bestB[j] = i;
      }
    }
    if (s1 >= minScore && s1 - s2 >= margin) {
      bestA[i] = j1;
      scoreA[i] = s1;
    }
  }
  const src: Pt[] = [];
  const dst: Pt[] = [];
  for (let i = 0; i < a.desc.length; i++) {
    const j = bestA[i]!;
    if (j >= 0 && bestB[j] === i) {
      src.push(a.pts[i]!);
      dst.push(b.pts[j]!);
    }
  }
  return { src, dst };
}

/** Shannon entropy of the 32-bin intensity histogram (0..5 bits). */
export function entropy(g: Gray): number {
  const bins = new Float64Array(32);
  for (const v of g.data) bins[Math.min(31, Math.max(0, Math.floor(v / 8)))]!++;
  let e = 0;
  for (const c of bins) {
    if (!c) continue;
    const p = c / g.data.length;
    e -= p * Math.log2(p);
  }
  return e;
}
