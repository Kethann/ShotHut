"use client";
import { imageToData } from "@/frontend/browser/vision/image";
import { trackabilityScore } from "@/frontend/browser/vision/trackability";
import { embedReference } from "@/frontend/browser/vision/vit";

export interface ProcessedPhoto {
  blob: Blob;
  width: number;
  height: number;
  stars: number;
  embedding: number[] | null;
}

const MAX_SIDE = 1024;

/** Any decoded image (full file or a spread crop) → upload-ready JPEG + trackability + ViT embedding. */
export async function processPhoto(source: ImageBitmap | HTMLImageElement | HTMLCanvasElement, opts: { withEmbedding: boolean }): Promise<ProcessedPhoto> {
  const sw = "naturalWidth" in source ? source.naturalWidth : source.width;
  const sh = "naturalHeight" in source ? source.naturalHeight : source.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, w, h);

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the photo."))), "image/jpeg", 0.9),
  );
  const { stars } = trackabilityScore(imageToData(canvas, 320));

  let embedding: number[] | null = null;
  if (opts.withEmbedding) {
    try {
      const small = document.createElement("canvas");
      const s = Math.min(1, 256 / Math.max(w, h));
      small.width = Math.round(w * s);
      small.height = Math.round(h * s);
      small.getContext("2d")!.drawImage(canvas, 0, 0, small.width, small.height);
      embedding = Array.from(await embedReference(small));
    } catch {
      embedding = null; // the album still works; the viewer uses geometry-only matching
    }
  }
  return { blob, width: w, height: h, stars, embedding };
}

/** Decodes a file (HEIC excluded) into an ImageBitmap, respecting EXIF orientation. */
export async function decodeFile(file: File): Promise<ImageBitmap> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(`${file.name}: please use JPG, PNG or WebP.`);
  // Older Safari rejects the options object; current browsers apply EXIF orientation by default anyway.
  return createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => createImageBitmap(file));
}

/** Crops a region of a (possibly huge) image file without drawing the whole spread to a canvas. */
export async function cropFile(file: File, box: { x: number; y: number; w: number; h: number }): Promise<ImageBitmap> {
  const scale = Math.min(1, MAX_SIDE / Math.max(box.w, box.h));
  const x = Math.round(box.x), y = Math.round(box.y), w = Math.round(box.w), h = Math.round(box.h);
  const width = Math.max(1, Math.round(box.w * scale)), height = Math.max(1, Math.round(box.h * scale));
  const bitmap = await createImageBitmap(file, x, y, w, h, {
    imageOrientation: "from-image", resizeWidth: width, resizeHeight: height, resizeQuality: "high",
  }).catch(() => createImageBitmap(file, x, y, w, h)); // browsers without decode-time resizing
  // Some browsers accept the options but skip the resize: scale it here so a huge spread never stays full size.
  if (bitmap.width <= width + 1 && bitmap.height <= height + 1) return bitmap;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return createImageBitmap(canvas);
}

export function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, "").trim();
}

/** "IMG_0012.jpg" ↔ "12.mp4", "01" ↔ "1", exact names first. */
export function matchKey(name: string): { exact: string; num: number | null } {
  const b = baseName(name).toLowerCase();
  const m = /(\d+)(?!.*\d)/.exec(b);
  return { exact: b, num: m ? Number(m[1]) : null };
}
