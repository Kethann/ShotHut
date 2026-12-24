import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import { dataPath } from "@/backend/storage/data-path";
import type { InferenceSession, Tensor } from "onnxruntime-node";

/**
 * Zero-API-cost face pipeline, all on our own CPU:
 *   YuNet (MIT)            → face boxes + 5 landmarks (whole photo + overlapping full-size tiles)
 *   5-point similarity warp → 112×112 aligned crop (ArcFace template)
 *   AuraFace v1 (Apache-2) → 512-d L2-normalised identity embedding
 *
 * Why these models: they are the most accurate face models whose licences allow commercial use.
 * InsightFace's buffalo_l / antelopev2 packs score a little higher on benchmarks but are licensed for
 * non-commercial research only, so a paid product can't ship them.
 *
 * Accuracy measures on top of the model:
 *   - flip test-time augmentation: each face is embedded as-is and mirrored, and the two are averaged
 *     (steadier embeddings, fewer misses on half-turned faces);
 *   - a quality score per face (size, head turn, blur, detector confidence), so poor faces never
 *     start or steer a person, and selfies get specific feedback instead of a wrong match.
 */
const MODEL_DIR = process.env.FACE_MODELS_DIR ?? dataPath(".models");
const DET = path.join(MODEL_DIR, "yunet.onnx");
const REC = path.join(MODEL_DIR, "auraface.onnx");
const DET_SIZE = 640;
export const MIN_FACE_CONFIDENCE = 0.75;
const MIN_FACE_PX = 36; // ignore tiny background faces
// Group photos: tiles find more faces, and each one costs a recogniser run (twice, with the mirror).
const MAX_FACES = Number(process.env.FACE_MAX_PER_PHOTO ?? 40);

export interface Face {
  /** in the working image's pixels */
  box: { x: number; y: number; w: number; h: number };
  /** normalised 0–1 */
  bbox: { x: number; y: number; width: number; height: number };
  score: number;
  landmarks: [number, number][];
  embedding: Float32Array;
  /** 0–1: how reliable this face's embedding is (see faceQuality). */
  quality: number;
  /** Parts of the quality score, for selfie feedback. */
  checks: FaceChecks;
}

export interface FaceChecks {
  /** distance between the eyes, in the working image's pixels */
  eyeDistancePx: number;
  /** 0 = facing the camera, ~0.5+ = side profile */
  turn: number;
  /** Laplacian variance of the aligned 112×112 crop (higher = sharper) */
  sharpness: number;
  /** mean brightness of the aligned crop, 0–255 */
  brightness: number;
  /** rows of dark iris/pupil found in the more-open eye (aligned crop); a shut eye shows only a thin lash line */
  eyeRows: number;
}

export interface RgbImage {
  data: Buffer;
  width: number;
  height: number;
}

export function facesAvailable(): boolean {
  return existsSync(DET) && existsSync(REC);
}

type Sessions = { det: InferenceSession; rec: InferenceSession; ort: typeof import("onnxruntime-node") };
const g = globalThis as { __faceSessions?: Promise<Sessions> };

function sessions(): Promise<Sessions> {
  g.__faceSessions ??= (async () => {
    const ort = await import("onnxruntime-node");
    const opts: InferenceSession.SessionOptions = { graphOptimizationLevel: "all", logSeverityLevel: 3, intraOpNumThreads: Number(process.env.FACE_THREADS ?? 2) };
    const [det, rec] = await Promise.all([ort.InferenceSession.create(DET, opts), ort.InferenceSession.create(REC, opts)]);
    return { det, rec, ort };
  })().catch((e: unknown) => {
    g.__faceSessions = undefined;
    throw e;
  });
  return g.__faceSessions;
}

const sigmoidClamp = (v: number) => Math.min(1, Math.max(0, v));

function iou(a: Face["box"], b: Face["box"]): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a.w * a.h + b.w * b.h - inter || 1);
}

type Detection = Pick<Face, "box" | "score" | "landmarks">;
type Region = { x: number; y: number; w: number; h: number };

/** Tiles overlap by this much (working-image px), so a face cut by one tile's edge sits whole in the next. */
const TILE_OVERLAP = 160;
/** Tile only when the whole-image pass shrinks the photo below this share of its size. */
const TILE_BELOW_SCALE = 0.8;

/**
 * Finds faces over the whole image, then (for big photos) over overlapping 640 px tiles at full
 * working resolution. The whole-image pass shrinks a 1600 px photo to 640 px, so back-row faces in
 * group shots drop to ~15 px and YuNet misses them; in a tile they keep their full size.
 */
async function detect(img: RgbImage, s: Sessions, tiles: boolean): Promise<Detection[]> {
  const found = await detectRegion(img, s, { x: 0, y: 0, w: img.width, h: img.height });
  if (tiles && DET_SIZE / Math.max(img.width, img.height) < TILE_BELOW_SCALE) {
    for (const r of tileGrid(img.width, img.height)) found.push(...(await detectRegion(img, s, r)));
  }
  return suppress(found);
}

/** Overlapping DET_SIZE squares covering the image, edge tiles shifted inwards (never padded). */
export function tileGrid(width: number, height: number, size = DET_SIZE, overlap = TILE_OVERLAP): Region[] {
  const starts = (len: number) => {
    if (len <= size) return [0];
    const n = Math.ceil((len - overlap) / (size - overlap));
    const step = (len - size) / (n - 1);
    return Array.from({ length: n }, (_, i) => Math.round(i * step));
  };
  const out: Region[] = [];
  for (const y of starts(height)) for (const x of starts(width)) out.push({ x, y, w: Math.min(size, width), h: Math.min(size, height) });
  return out;
}

/** Keeps the best of overlapping boxes, also when a smaller (partial) box sits mostly inside a bigger one. */
function suppress(found: Detection[]): Detection[] {
  found.sort((a, b) => b.score - a.score);
  const kept: Detection[] = [];
  for (const f of found) {
    if (kept.every((k) => iou(k.box, f.box) < 0.3 && overlapOfSmaller(k.box, f.box) < 0.6)) kept.push(f);
    if (kept.length >= MAX_FACES) break;
  }
  return kept;
}

function overlapOfSmaller(a: Face["box"], b: Face["box"]): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (Math.min(a.w * a.h, b.w * b.h) || 1);
}

/** Letterboxes one region of the image into 640×640 BGR (YuNet's input) and decodes its three stride heads. */
async function detectRegion(img: RgbImage, s: Sessions, region: Region): Promise<Detection[]> {
  const sharp = (await import("sharp")).default;
  const whole = region.x === 0 && region.y === 0 && region.w === img.width && region.h === img.height;
  const scale = Math.min(1, DET_SIZE / Math.max(region.w, region.h));
  const rw = Math.max(1, Math.round(region.w * scale));
  const rh = Math.max(1, Math.round(region.h * scale));
  let pipe = sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } });
  if (!whole) pipe = pipe.extract({ left: region.x, top: region.y, width: region.w, height: region.h });
  const small = await pipe
    .resize(rw, rh, { fit: "fill" })
    .extend({ right: DET_SIZE - rw, bottom: DET_SIZE - rh, background: { r: 0, g: 0, b: 0 } })
    .raw()
    .toBuffer();
  const plane = DET_SIZE * DET_SIZE;
  const input = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    input[i] = small[i * 3 + 2]!; // B
    input[plane + i] = small[i * 3 + 1]!; // G
    input[2 * plane + i] = small[i * 3]!; // R
  }
  const out = await s.det.run({ input: new s.ort.Tensor("float32", input, [1, 3, DET_SIZE, DET_SIZE]) });
  const t = (name: string) => (out[name] as Tensor).data as Float32Array;
  // In a tile, a face touching an inner edge is cut off: the neighbouring tile (or the whole-image pass) has it whole.
  const margin = 4;
  const cutAt = {
    left: !whole && region.x > 0,
    top: !whole && region.y > 0,
    right: !whole && region.x + region.w < img.width,
    bottom: !whole && region.y + region.h < img.height,
  };

  const found: Detection[] = [];
  for (const stride of [8, 16, 32]) {
    const cls = t(`cls_${stride}`);
    const obj = t(`obj_${stride}`);
    const bbox = t(`bbox_${stride}`);
    const kps = t(`kps_${stride}`);
    const cols = DET_SIZE / stride;
    for (let idx = 0; idx < cls.length; idx++) {
      const score = Math.sqrt(sigmoidClamp(cls[idx]!) * sigmoidClamp(obj[idx]!));
      if (score < MIN_FACE_CONFIDENCE) continue;
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const cx = (c + bbox[idx * 4]!) * stride;
      const cy = (r + bbox[idx * 4 + 1]!) * stride;
      const w = Math.exp(bbox[idx * 4 + 2]!) * stride;
      const h = Math.exp(bbox[idx * 4 + 3]!) * stride;
      const lx = (cx - w / 2) / scale, ly = (cy - h / 2) / scale, lw = w / scale, lh = h / scale;
      if (
        (cutAt.left && lx < margin) ||
        (cutAt.top && ly < margin) ||
        (cutAt.right && lx + lw > region.w - margin) ||
        (cutAt.bottom && ly + lh > region.h - margin)
      )
        continue;
      const box = { x: region.x + lx, y: region.y + ly, w: lw, h: lh };
      if (Math.min(box.w, box.h) < MIN_FACE_PX) continue;
      const landmarks: [number, number][] = [];
      for (let k = 0; k < 5; k++)
        landmarks.push([region.x + ((kps[idx * 10 + 2 * k]! + c) * stride) / scale, region.y + ((kps[idx * 10 + 2 * k + 1]! + r) * stride) / scale]);
      found.push({ box, score, landmarks });
    }
  }
  return found;
}

// ArcFace 112×112 reference points: left eye, right eye, nose, left mouth, right mouth (image left→right).
const TEMPLATE: [number, number][] = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

/** Least-squares similarity transform (scale + rotation + shift) from landmarks to the template. */
function similarity(src: [number, number][]) {
  const n = src.length;
  let msx = 0, msy = 0, mdx = 0, mdy = 0;
  for (let i = 0; i < n; i++) {
    msx += src[i]![0]; msy += src[i]![1]; mdx += TEMPLATE[i]![0]; mdy += TEMPLATE[i]![1];
  }
  msx /= n; msy /= n; mdx /= n; mdy /= n;
  let num1 = 0, num2 = 0, den = 0;
  for (let i = 0; i < n; i++) {
    const sx = src[i]![0] - msx, sy = src[i]![1] - msy;
    const dx = TEMPLATE[i]![0] - mdx, dy = TEMPLATE[i]![1] - mdy;
    num1 += sx * dx + sy * dy;
    num2 += sx * dy - sy * dx;
    den += sx * sx + sy * sy;
  }
  const a = num1 / (den || 1);
  const b = num2 / (den || 1);
  return { a, b, tx: mdx - (a * msx - b * msy), ty: mdy - (b * msx + a * msy) };
}

/**
 * Warps one face into the 112×112 RGB crop the recogniser expects, normalised to [-1, 1], CHW.
 * Also writes its mirror image at `flipOffset`, and returns the crop's sharpness and brightness.
 */
function alignedCrop(img: RgbImage, lm: [number, number][], out: Float32Array, offset: number, flipOffset: number): { sharpness: number; brightness: number; eyeRows: number } {
  const { a, b, tx, ty } = similarity(lm);
  const det = a * a + b * b || 1;
  const plane = 112 * 112;
  const grey = new Float32Array(plane);
  for (let v = 0; v < 112; v++) {
    for (let u = 0; u < 112; u++) {
      const du = u - tx, dv = v - ty;
      const x = (a * du + b * dv) / det;
      const y = (-b * du + a * dv) / det;
      const x0 = Math.floor(x), y0 = Math.floor(y);
      const fx = x - x0, fy = y - y0;
      const o = v * 112 + u;
      const mirrored = v * 112 + (111 - u);
      let g = 0;
      for (let ch = 0; ch < 3; ch++) {
        const px = (xx: number, yy: number) =>
          xx < 0 || yy < 0 || xx >= img.width || yy >= img.height ? 0 : img.data[(yy * img.width + xx) * 3 + ch]!;
        const val =
          px(x0, y0) * (1 - fx) * (1 - fy) + px(x0 + 1, y0) * fx * (1 - fy) + px(x0, y0 + 1) * (1 - fx) * fy + px(x0 + 1, y0 + 1) * fx * fy;
        const n = (val - 127.5) / 127.5;
        out[offset + ch * plane + o] = n;
        out[flipOffset + ch * plane + mirrored] = n;
        g += val * (ch === 1 ? 0.587 : ch === 0 ? 0.299 : 0.114);
      }
      grey[o] = g;
    }
  }
  // Brightness over the inner face; sharpness = variance of the Laplacian there (edges of the crop are padding).
  let sum = 0, lsum = 0, lsq = 0, n = 0;
  for (let v = 20; v < 100; v++) {
    for (let u = 20; u < 92; u++) {
      const o = v * 112 + u;
      sum += grey[o]!;
      const lap = grey[o - 1]! + grey[o + 1]! + grey[o - 112]! + grey[o + 112]! - 4 * grey[o]!;
      lsum += lap;
      lsq += lap * lap;
      n++;
    }
  }
  const mean = lsum / n;
  return { sharpness: lsq / n - mean * mean, brightness: sum / n, eyeRows: Math.max(eyeRowsAt(grey, TEMPLATE[0]!), eyeRowsAt(grey, TEMPLATE[1]!)) };
}

/**
 * Eye openness on the aligned 112×112 grey crop. An open eye shows a dark iris/pupil several rows tall
 * against the skin of the cheek below it; a shut eye shows only a thin dark lash line (1–3 rows).
 * Returns the number of rows (within ±7 px of the eye centre) holding a run of dark pixels.
 */
function eyeRowsAt(grey: Float32Array, [cx, cy]: [number, number]): number {
  const x0 = Math.round(cx - 9), x1 = Math.round(cx + 9);
  const y0 = Math.round(cy - 7), y1 = Math.round(cy + 7);
  // skin reference: cheek just below the eye
  let skin = 0, sn = 0;
  for (let y = Math.round(cy + 12); y < Math.round(cy + 20); y++) {
    for (let x = x0; x <= x1; x++) {
      skin += grey[y * 112 + x]!;
      sn++;
    }
  }
  skin /= sn || 1;
  let min = 255;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) min = Math.min(min, grey[y * 112 + x]!);
  if (skin - min < 18) return 0; // no contrast at all: lid closed over the eye (or a very flat crop)
  const dark = min + 0.45 * (skin - min);
  let rows = 0;
  for (let y = y0; y <= y1; y++) {
    let run = 0, best = 0;
    for (let x = x0; x <= x1; x++) {
      run = grey[y * 112 + x]! < dark ? run + 1 : 0;
      best = Math.max(best, run);
    }
    if (best >= 3) rows++;
  }
  return rows;
}

/** Rows at or below this (in both eyes) read as closed. Tune with EYES_CLOSED_MAX_ROWS. */
const EYES_CLOSED_MAX_ROWS = Number(process.env.EYES_CLOSED_MAX_ROWS ?? 3);

/**
 * True when a face that is big, frontal and sharp enough to judge has its eyes shut.
 * Small, turned or blurred faces are never flagged: a wrong "closed eyes" is worse than a miss.
 */
export function eyesLookClosed(f: Pick<Face, "checks">): boolean {
  const c = f.checks;
  if (c.eyeDistancePx < 24 || c.turn > 0.28 || c.sharpness < 25 || c.brightness < 40 || c.brightness > 230) return false;
  return c.eyeRows <= EYES_CLOSED_MAX_ROWS;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Head turn from the landmarks: how far the nose sits from the middle of the eyes, relative to eye distance. */
function headTurn(lm: [number, number][]): { eyeDistancePx: number; turn: number } {
  const [le, re, nose] = lm as [[number, number], [number, number], [number, number]];
  const eyeDistancePx = Math.hypot(re[0] - le[0], re[1] - le[1]);
  const midX = (le[0] + re[0]) / 2;
  const midY = (le[1] + re[1]) / 2;
  // project the nose offset onto the eye line, so a tilted (rolled) head isn't mistaken for a turned one
  const ex = (re[0] - le[0]) / (eyeDistancePx || 1);
  const ey = (re[1] - le[1]) / (eyeDistancePx || 1);
  const along = (nose[0] - midX) * ex + (nose[1] - midY) * ey;
  return { eyeDistancePx, turn: Math.abs(along) / (eyeDistancePx || 1) };
}

/**
 * 0–1 reliability of a face's embedding. Recognisers need roughly 30+ px between the eyes, a face
 * turned less than ~45°, and a sharp crop; below that, similarities get noisy and matches go wrong.
 */
export function faceQuality(c: FaceChecks, detScore: number): number {
  const size = clamp01((c.eyeDistancePx - 10) / 30); // 10 px → 0, 40 px+ → 1
  const pose = clamp01(1 - (c.turn - 0.12) / 0.38); // frontal → 1, profile (~0.5) → 0
  const sharp = clamp01((c.sharpness - 10) / 90);
  const light = clamp01((c.brightness - 25) / 35) * clamp01((250 - c.brightness) / 25);
  const det = clamp01((detScore - MIN_FACE_CONFIDENCE) / (0.95 - MIN_FACE_CONFIDENCE));
  return Math.round(Math.min(size, pose, sharp, light) * (0.75 + 0.25 * det) * 1000) / 1000;
}

function l2(v: Float32Array): Float32Array {
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return v.map((x) => x / n);
}

/**
 * Faces with identity embeddings and quality. Returns [] when the models aren't installed.
 * `embed: false` skips the recogniser (counting faces / checking eyes only): embedding is then empty.
 * `tiles: false` skips the tiled pass (selfies: the guest's face is big, and background faces only add noise).
 */
export async function findFaces(img: RgbImage, opts: { embed?: boolean; tiles?: boolean } = {}): Promise<Face[]> {
  if (!facesAvailable()) return [];
  const s = await sessions();
  const dets = await detect(img, s, opts.tiles !== false && process.env.FACE_TILES !== "0");
  if (!dets.length) return [];
  const per = 3 * 112 * 112;
  // Batch: every face, then every face mirrored.
  const batch = new Float32Array(dets.length * 2 * per);
  const stats = dets.map((d, i) => alignedCrop(img, d.landmarks, batch, i * per, (dets.length + i) * per));
  const embed = opts.embed !== false;
  const emb = embed
    ? ((await s.rec.run({ [s.rec.inputNames[0]!]: new s.ort.Tensor("float32", batch, [dets.length * 2, 3, 112, 112]) }))[s.rec.outputNames[0]!] as Tensor).data as Float32Array
    : new Float32Array(0);
  const dim = embed ? emb.length / (dets.length * 2) : 0;
  return dets.map((d, i) => {
    const a = l2(emb.slice(i * dim, (i + 1) * dim));
    const b = l2(emb.slice((dets.length + i) * dim, (dets.length + i + 1) * dim));
    const checks: FaceChecks = { ...headTurn(d.landmarks), ...stats[i]! };
    return {
      ...d,
      bbox: {
        x: Math.max(0, d.box.x / img.width),
        y: Math.max(0, d.box.y / img.height),
        width: Math.min(1, d.box.w / img.width),
        height: Math.min(1, d.box.h / img.height),
      },
      embedding: l2(a.map((x, k) => x + b[k]!)),
      quality: faceQuality(checks, d.score),
      checks,
    };
  });
}

export type SelfieIssue = "no_face" | "several_faces" | "too_far" | "turned" | "blurry" | "too_dark" | "too_bright";

/**
 * Picks the guest's face from a selfie and says what's wrong with it, if anything, so the guest can
 * retake it instead of getting someone else's photos (or none). `issue` set = don't search.
 */
export async function analyseSelfie(img: RgbImage): Promise<{ face: Face | null; issue: SelfieIssue | null }> {
  const faces = (await findFaces(img, { tiles: false })).sort((x, y) => y.box.w * y.box.h - x.box.w * x.box.h);
  const face = faces[0];
  if (!face) return { face: null, issue: "no_face" };
  // A second face nearly as big: we can't tell which one is the guest.
  const second = faces[1];
  if (second && second.box.w * second.box.h > 0.55 * face.box.w * face.box.h) return { face, issue: "several_faces" };
  const c = face.checks;
  if (c.eyeDistancePx < 22) return { face, issue: "too_far" };
  if (c.turn > 0.3) return { face, issue: "turned" };
  if (c.brightness < 35) return { face, issue: "too_dark" };
  if (c.brightness > 235) return { face, issue: "too_bright" };
  if (c.sharpness < 12) return { face, issue: "blurry" };
  return { face, issue: null };
}

export function vectorLiteral(v: Float32Array): string {
  return `[${Array.from(v, (x) => (Number.isFinite(x) ? x.toFixed(6) : "0")).join(",")}]`;
}
