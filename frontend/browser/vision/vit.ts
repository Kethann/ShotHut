/**
 * Vision Transformer embeddings via transformers.js / onnxruntime-web.
 * Default: DINOv2-small (self-supervised → best at telling apart *instances*, e.g. two shots
 * of the same outfit; CLIP-style models match by meaning and confuse those). Any ONNX
 * image-feature-extraction model works via NEXT_PUBLIC_VIT_MODEL; the index records which
 * model built it and the viewer only compares like with like.
 * The model splits the image into patches, adds 2D positional encodings and runs multi-head
 * self-attention; we use [CLS ‖ mean(patch tokens)], L2-normalised.
 * WebGPU when available, WASM otherwise. Loaded at runtime (not bundled).
 */
export const VIT_MODEL = process.env.NEXT_PUBLIC_VIT_MODEL || "Xenova/dinov2-small";
const LIB_URL = process.env.NEXT_PUBLIC_TRANSFORMERS_URL || "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1";

interface Tensor {
  dims: number[];
  data: Float32Array;
}
type Extractor = (image: unknown) => Promise<Tensor>;
interface TransformersLib {
  pipeline: (task: string, model: string, opts: Record<string, unknown>) => Promise<Extractor>;
  RawImage: { fromCanvas: (c: HTMLCanvasElement | OffscreenCanvas) => unknown };
  env: { allowLocalModels: boolean };
}

let loading: Promise<{ lib: TransformersLib; run: Extractor; device: string }> | null = null;

async function load() {
  const lib = (await import(/* webpackIgnore: true */ LIB_URL)) as TransformersLib;
  lib.env.allowLocalModels = false;
  const hasGpu = typeof navigator !== "undefined" && "gpu" in navigator;
  if (hasGpu) {
    try {
      const run = await lib.pipeline("image-feature-extraction", VIT_MODEL, { device: "webgpu", dtype: "fp32" });
      return { lib, run, device: "webgpu" };
    } catch {
      /* fall through to WASM */
    }
  }
  const run = await lib.pipeline("image-feature-extraction", VIT_MODEL, { device: "wasm", dtype: "q8" });
  return { lib, run, device: "wasm" };
}

/** Starts (or reuses) the model download. Safe to call many times. */
export function loadVit() {
  if (!loading) {
    loading = load().catch((e: unknown) => {
      loading = null;
      throw e;
    });
  }
  return loading;
}

function normalise(v: Float32Array): Float32Array {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return v.map((x) => x / n);
}

/**
 * Index embedding for a reference still: averaged over light/crop variations so glossy
 * lamination glare, print colour shifts and slight framing differences still match.
 */
export async function embedReference(canvas: HTMLCanvasElement): Promise<Float32Array> {
  const variants: HTMLCanvasElement[] = [canvas];
  const make = (draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => {
    const c = document.createElement("canvas");
    c.width = canvas.width;
    c.height = canvas.height;
    const ctx = c.getContext("2d")!;
    draw(ctx, c.width, c.height);
    variants.push(c);
  };
  make((ctx, w, h) => {
    ctx.filter = "brightness(1.18) contrast(0.9)";
    ctx.drawImage(canvas, 0, 0, w, h);
  });
  make((ctx, w, h) => {
    ctx.filter = "brightness(0.85) saturate(1.15)";
    ctx.drawImage(canvas, 0, 0, w, h);
  });
  make((ctx, w, h) => {
    const dx = w * 0.04, dy = h * 0.04;
    ctx.drawImage(canvas, dx, dy, w - 2 * dx, h - 2 * dy, 0, 0, w, h);
  });
  const vecs = [];
  for (const v of variants) vecs.push(await embedCanvas(v));
  const sum = new Float32Array(vecs[0]!.length);
  for (const v of vecs) for (let i = 0; i < sum.length; i++) sum[i]! += v[i]!;
  return normalise(sum);
}

/** Embedding of a canvas, L2-normalised. */
export async function embedCanvas(canvas: HTMLCanvasElement): Promise<Float32Array> {
  const { lib, run } = await loadVit();
  const out = await run(lib.RawImage.fromCanvas(canvas));
  const { dims, data } = out;
  if (dims.length === 3) {
    const tokens = dims[1]!;
    const dim = dims[2]!;
    const v = new Float32Array(dim * 2);
    for (let d = 0; d < dim; d++) v[d] = data[d]!; // CLS
    for (let t = 1; t < tokens; t++) for (let d = 0; d < dim; d++) v[dim + d]! += data[t * dim + d]! / (tokens - 1);
    return normalise(v);
  }
  return normalise(Float32Array.from(data));
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += a[i]! * b[i]!;
  return s;
}

/** Pairs of stills that look too alike to tell apart reliably. */
export function ambiguousPairs(vectors: ArrayLike<number>[], threshold = 0.9): { a: number; b: number; score: number }[] {
  const out: { a: number; b: number; score: number }[] = [];
  for (let i = 0; i < vectors.length; i++)
    for (let j = i + 1; j < vectors.length; j++) {
      const s = cosine(vectors[i]!, vectors[j]!);
      if (s >= threshold) out.push({ a: i, b: j, score: s });
    }
  return out.sort((x, y) => y.score - x.score);
}
