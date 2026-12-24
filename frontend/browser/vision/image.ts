/** Browser image helpers shared by the studio compiler and the viewer. */
import { applyH, homography4, type Pt } from "./homography";

export async function loadImage(src: string | Blob): Promise<HTMLImageElement> {
  const url = typeof src === "string" ? src : URL.createObjectURL(src);
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    if (typeof src !== "string") setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

/** Draws an image scaled so its longest side ≤ maxSide. */
export function imageToData(img: CanvasImageSource & { width: number; height: number }, maxSide: number): ImageData {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

export function dataToCanvas(d: ImageData): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = d.width;
  c.height = d.height;
  c.getContext("2d")!.putImageData(d, 0, 0);
  return c;
}

/**
 * Perspective-rectifies the quad `corners` (TL, TR, BR, BL in `frame` pixels) into an
 * outW x outH front-facing image, with bilinear sampling.
 */
export function rectify(frame: ImageData, corners: Pt[], outW: number, outH: number): ImageData | null {
  const H = homography4([[0, 0], [outW, 0], [outW, outH], [0, outH]], corners);
  if (!H) return null;
  const out = new ImageData(outW, outH);
  const { width: fw, height: fh, data: src } = frame;
  const dst = out.data;
  for (let y = 0; y < outH; y++)
    for (let x = 0; x < outW; x++) {
      const [sx, sy] = applyH(H, [x + 0.5, y + 0.5]);
      const o = (y * outW + x) * 4;
      if (sx < 0 || sy < 0 || sx >= fw - 1 || sy >= fh - 1) {
        dst[o + 3] = 255;
        continue;
      }
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      const ax = sx - x0, ay = sy - y0;
      const i00 = (y0 * fw + x0) * 4, i10 = i00 + 4, i01 = i00 + fw * 4, i11 = i01 + 4;
      for (let c = 0; c < 3; c++) {
        const top = src[i00 + c]! * (1 - ax) + src[i10 + c]! * ax;
        const bot = src[i01 + c]! * (1 - ax) + src[i11 + c]! * ax;
        dst[o + c] = top * (1 - ay) + bot * ay;
      }
      dst[o + 3] = 255;
    }
  return out;
}
