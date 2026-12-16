import "server-only";
import type { Sharp } from "sharp";

/**
 * Sharpness = variance of the Laplacian on a 640 px greyscale copy (higher = crisper).
 * The +128 offset keeps negative edge responses from being clipped to 0.
 */
export async function sharpnessScore(img: Sharp): Promise<number> {
  const stats = await img
    .clone()
    .resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true })
    .greyscale()
    .convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], offset: 128 })
    .stats();
  const sd = stats.channels[0]?.stdev ?? 0;
  return Math.round(sd * sd * 10) / 10;
}

/** 64-bit difference hash, returned as a signed bigint string for Postgres. Near-identical frames differ by few bits. */
export async function dHash(img: Sharp): Promise<string> {
  const px = await img.clone().resize(9, 8, { fit: "fill" }).greyscale().raw().toBuffer();
  let h = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      h = (h << 1n) | (px[y * 9 + x]! > px[y * 9 + x + 1]! ? 1n : 0n);
    }
  }
  return BigInt.asIntN(64, h).toString();
}

/** Mean luma 0–255 of the frame (for under / over-exposed shots). */
export async function brightnessScore(img: Sharp): Promise<number> {
  const stats = await img.clone().resize({ width: 256, height: 256, fit: "inside" }).greyscale().stats();
  return Math.round((stats.channels[0]?.mean ?? 0) * 10) / 10;
}
