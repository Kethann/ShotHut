/**
 * Hybrid exact-photo verification (zero wrong-video policy).
 *   Stage 1 – ViT: the rectified crop is ranked against ALL album stills.
 *   Stage 2 – Geometry: keypoints must agree on one homography (RANSAC, low reprojection error).
 *   Tie-break – if the ViT finds several near-identical stills (same outfit / pose), geometry
 *               is run against each and the photo with clearly more inliers wins.
 * Video plays only when the winner is the target MindAR is tracking. On any doubt the viewer
 * silently retries with a fresh frame instead of showing an error.
 */
import { extract, matchFeatures, toGray, type Features } from "./features";
import { ransacHomography } from "./homography";
import { dataToCanvas, imageToData, loadImage } from "./image";
import { cosine, embedCanvas } from "./vit";

export const RECT_SIDE = 256;

export interface Reference {
  w: number;
  h: number;
  feats: Features;
}

export async function prepareReference(url: string): Promise<Reference> {
  const img = await loadImage(url);
  const data = imageToData(img, RECT_SIDE);
  return { w: data.width, h: data.height, feats: extract(toGray(data), 250) };
}

export interface GeoScore {
  inliers: number;
  ratio: number;
  rmse: number;
}

export function geometryScore(live: Features, ref: Reference): GeoScore | null {
  const m = matchFeatures(live, ref.feats);
  const fit = ransacHomography(m.src, m.dst, { iterations: 400, threshold: 4 });
  return fit ? { inliers: fit.inliers, ratio: fit.ratio, rmse: fit.rmse } : null;
}

export interface VerifyResult {
  pass: boolean;
  /** index the evidence points to (may differ from the tracked one → reject) */
  winner: number | null;
  vit: { best: number; score: number; margin: number } | null;
  geo: GeoScore | null;
  reason: string;
}

const GEO_OK = (g: GeoScore | null) => !!g && g.inliers >= 10 && g.ratio >= 0.2 && g.rmse <= 3.2;
const GEO_STRICT = (g: GeoScore | null) => !!g && g.inliers >= 16 && g.ratio >= 0.3 && g.rmse <= 2.6;
/** stills whose ViT score is within this of the best are treated as look-alikes */
const LOOKALIKE_BAND = 0.035;
/** a geometric winner must beat the runner-up by this many inliers (and 25%) */
const GEO_WIN_GAP = 6;

export async function verifyExactPhoto(args: {
  targetIndex: number;
  rectified: ImageData;
  /** lazily prepared references, by target index */
  getReference: (i: number) => Promise<Reference>;
  vitVectors: number[][] | null;
  useVit: boolean;
  /** stills the studio's similarity check flagged as look-alikes of this target */
  knownLookalikes?: number[];
}): Promise<VerifyResult> {
  const { targetIndex, rectified, getReference, vitVectors, useVit, knownLookalikes = [] } = args;
  const live = extract(toGray(rectified), 300);
  const ownGeo = geometryScore(live, await getReference(targetIndex));

  // ---- Stage 1: ViT ranking ----
  let ranking: { i: number; s: number }[] | null = null;
  if (useVit && vitVectors && vitVectors.length) {
    try {
      const e = await embedCanvas(dataToCanvas(rectified));
      ranking = vitVectors.map((v, i) => ({ i, s: cosine(e, v) })).sort((a, b) => b.s - a.s);
    } catch {
      ranking = null; // model unavailable on this device → geometry-only rule
    }
  }

  if (!ranking) {
    if (!GEO_STRICT(ownGeo)) return { pass: false, winner: null, vit: null, geo: ownGeo, reason: "geometry-weak" };
    // No ViT on this device: still tie-break against the known look-alikes.
    const rivals = knownLookalikes.filter((i) => i !== targetIndex).slice(0, 3);
    for (const i of rivals) {
      const g = geometryScore(live, await getReference(i));
      if ((g?.inliers ?? 0) + GEO_WIN_GAP > ownGeo!.inliers) {
        return { pass: false, winner: null, vit: null, geo: ownGeo, reason: "lookalike-undecided" };
      }
    }
    return { pass: true, winner: targetIndex, vit: null, geo: ownGeo, reason: "ok-geometry-only" };
  }

  const top = ranking[0]!;
  const second = ranking[1];
  const vit = { best: top.i, score: top.s, margin: second ? top.s - second.s : 1 };
  if (top.s < 0.45) return { pass: false, winner: null, vit, geo: ownGeo, reason: "vit-low" };

  // Look-alike set: everything close to the best match.
  const lookalikes = ranking.filter((r) => top.s - r.s <= LOOKALIKE_BAND).slice(0, 4).map((r) => r.i);
  if (!lookalikes.includes(targetIndex)) return { pass: false, winner: top.i, vit, geo: ownGeo, reason: "vit-other-photo" };

  if (lookalikes.length === 1) {
    const pass = GEO_OK(ownGeo);
    return { pass, winner: pass ? targetIndex : null, vit, geo: ownGeo, reason: pass ? "ok" : "geometry-weak" };
  }

  // ---- Tie-break: geometry decides between near-identical stills ----
  const scored = await Promise.all(
    lookalikes.map(async (i) => ({ i, g: i === targetIndex ? ownGeo : geometryScore(live, await getReference(i)) })),
  );
  scored.sort((a, b) => (b.g?.inliers ?? 0) - (a.g?.inliers ?? 0));
  const w = scored[0]!;
  const runner = scored[1]?.g?.inliers ?? 0;
  const decisive = (w.g?.inliers ?? 0) - runner >= GEO_WIN_GAP && (w.g?.inliers ?? 0) >= runner * 1.25;
  const pass = w.i === targetIndex && decisive && GEO_OK(w.g);
  return { pass, winner: decisive ? w.i : null, vit, geo: ownGeo, reason: pass ? "ok-tiebreak" : "lookalike-undecided" };
}
