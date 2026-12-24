import "server-only";

/**
 * Cloudflare Images (the IMAGES binding in wrangler.jsonc), for when the app runs on Cloudflare Workers, where the
 * native image library (sharp) can't load. Returns null everywhere else, so callers keep using sharp there.
 */
interface ImageInfo {
  format: string;
  fileSize?: number;
  width?: number;
  height?: number;
}
interface ImageTransformer {
  transform(t: { width?: number; height?: number; fit?: "scale-down" | "contain" | "cover" | "crop" | "pad" }): ImageTransformer;
  draw(overlay: ReadableStream | ImageTransformer, o?: { opacity?: number; top?: number; left?: number; bottom?: number; right?: number }): ImageTransformer;
  output(o: { format: "image/webp" | "image/jpeg" | "image/png"; quality?: number }): Promise<{ response(): Response }>;
}
export interface ImagesBinding {
  info(stream: ReadableStream): Promise<ImageInfo>;
  input(stream: ReadableStream): ImageTransformer;
}

export function workerImages(): ImagesBinding | null {
  const ctx = (globalThis as Record<symbol, { env?: { IMAGES?: ImagesBinding } } | undefined>)[Symbol.for("__cloudflare-context__")];
  return ctx?.env?.IMAGES ?? null;
}

const streamOf = (bytes: Uint8Array) => new Blob([bytes as BlobPart]).stream();

/**
 * The camera-photo preview, made by Cloudflare Images: oriented by its EXIF data, at most 1080 px on the long side,
 * WebP, with an optional overlay (a PNG placed `right`/`bottom` px from those edges). Also returns the photo's
 * upright size.
 */
export async function cfPreview(
  images: ImagesBinding,
  photo: Uint8Array,
  overlay?: (width: number, height: number) => Promise<{ png: Uint8Array; right: number; bottom: number } | null>,
): Promise<{ format: string; width: number; height: number; thumb: Buffer }> {
  const info = await images.info(streamOf(photo));
  if (!info.width || !info.height) throw new Error("no size");
  const out = async (t: ImageTransformer) =>
    new Uint8Array(await (await t.output({ format: "image/webp", quality: 82 })).response().arrayBuffer());
  let thumb = await out(images.input(streamOf(photo)).transform({ width: 1080, height: 1080, fit: "scale-down" }));
  const t = await images.info(streamOf(thumb));
  const tw = t.width ?? 0;
  const th = t.height ?? 0;
  // The preview is upright; when its shape is the photo's turned sideways, the photo was stored rotated.
  const turned = tw && th && (tw > th) !== (info.width > info.height) && info.width !== info.height;
  const width = turned ? info.height : info.width;
  const height = turned ? info.width : info.height;
  const mark = overlay && tw && th ? await overlay(tw, th) : null;
  if (mark) {
    thumb = await out(images.input(streamOf(thumb)).draw(images.input(streamOf(mark.png)), { right: mark.right, bottom: mark.bottom }));
  }
  return { format: info.format, width, height, thumb: Buffer.from(thumb) };
}
