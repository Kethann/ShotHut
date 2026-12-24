/** Planar homography estimation: 4-point DLT, least-squares refinement and RANSAC. */
export type Pt = [number, number];
/** Row-major 3x3, h[8] = 1 */
export type H3 = Float64Array;

/** Solves A x = b (n x n) with partial pivoting. Returns null when singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    if (Math.abs(M[p]![c]!) < 1e-10) return null;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = c + 1; r < n; r++) {
      const f = M[r]![c]! / M[c]![c]!;
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r]![n]!;
    for (let k = r + 1; k < n; k++) s -= M[r]![k]! * x[k]!;
    x[r] = s / M[r]![r]!;
  }
  return x;
}

function rows(s: Pt, d: Pt): [number[], number, number[], number] {
  const [x, y] = s;
  const [u, v] = d;
  return [[x, y, 1, 0, 0, 0, -u * x, -u * y], u, [0, 0, 0, x, y, 1, -v * x, -v * y], v];
}

/** Exact homography mapping src[i] → dst[i] for 4 correspondences. */
export function homography4(src: Pt[], dst: Pt[]): H3 | null {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [r1, b1, r2, b2] = rows(src[i]!, dst[i]!);
    A.push(r1, r2);
    b.push(b1, b2);
  }
  const h = solve(A, b);
  return h ? Float64Array.from([...h, 1]) : null;
}

/** Least-squares homography over n ≥ 4 correspondences (normal equations). */
export function homographyLS(src: Pt[], dst: Pt[]): H3 | null {
  const AtA = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const Atb = new Array<number>(8).fill(0);
  for (let i = 0; i < src.length; i++) {
    const [r1, b1, r2, b2] = rows(src[i]!, dst[i]!);
    for (const [r, bv] of [[r1, b1], [r2, b2]] as const) {
      for (let a = 0; a < 8; a++) {
        Atb[a]! += r[a]! * bv;
        for (let c = 0; c < 8; c++) AtA[a]![c]! += r[a]! * r[c]!;
      }
    }
  }
  const h = solve(AtA, Atb);
  return h ? Float64Array.from([...h, 1]) : null;
}

export function applyH(H: H3, p: Pt): Pt {
  const w = H[6]! * p[0] + H[7]! * p[1] + H[8]!;
  return [(H[0]! * p[0] + H[1]! * p[1] + H[2]!) / w, (H[3]! * p[0] + H[4]! * p[1] + H[5]!) / w];
}

function err2(H: H3, s: Pt, d: Pt): number {
  const [x, y] = applyH(H, s);
  return (x - d[0]) ** 2 + (y - d[1]) ** 2;
}

/** Rejects flipped / collapsed solutions (a real photo never mirrors). */
function plausible(H: H3): boolean {
  const det = H[0]! * H[4]! - H[1]! * H[3]!;
  return det > 0.05 && det < 20 && Math.abs(H[6]!) < 0.01 && Math.abs(H[7]!) < 0.01;
}

export interface RansacResult {
  H: H3;
  inliers: number;
  ratio: number;
  /** root-mean-square reprojection error of inliers, in pixels */
  rmse: number;
}

export function ransacHomography(src: Pt[], dst: Pt[], opts: { iterations?: number; threshold?: number } = {}): RansacResult | null {
  const n = src.length;
  if (n < 4) return null;
  const iters = opts.iterations ?? 400;
  const t2 = (opts.threshold ?? 4) ** 2;
  let best: { H: H3; mask: boolean[]; count: number } | null = null;

  // Deterministic LCG so the same frame gives the same answer.
  let seed = 1234567;
  const rnd = (k: number) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % k;
  };

  for (let it = 0; it < iters; it++) {
    const idx = new Set<number>();
    while (idx.size < 4) idx.add(rnd(n));
    const ids = [...idx];
    const H = homography4(ids.map((i) => src[i]!), ids.map((i) => dst[i]!));
    if (!H || !plausible(H)) continue;
    let count = 0;
    const mask = new Array<boolean>(n);
    for (let i = 0; i < n; i++) {
      mask[i] = err2(H, src[i]!, dst[i]!) < t2;
      if (mask[i]) count++;
    }
    if (!best || count > best.count) {
      best = { H, mask, count };
      if (count > n * 0.9) break;
    }
  }
  if (!best || best.count < 4) return null;

  const inS = src.filter((_, i) => best!.mask[i]);
  const inD = dst.filter((_, i) => best!.mask[i]);
  const refined = homographyLS(inS, inD) ?? best.H;
  const H = plausible(refined) ? refined : best.H;

  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const e = err2(H, src[i]!, dst[i]!);
    if (e < t2) {
      sum += e;
      count++;
    }
  }
  if (count < 4) return null;
  return { H, inliers: count, ratio: count / n, rmse: Math.sqrt(sum / count) };
}
