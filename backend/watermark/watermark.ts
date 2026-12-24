import "server-only";
import { storage } from "@/backend/storage/storage";

export interface StudioMark {
  name: string;
  website: string | null;
  logoUrl: string | null;
}

const logoCache = new Map<string, Promise<Buffer | null>>();

async function loadLogo(url: string): Promise<Buffer | null> {
  const local = /^\/api\/local-media\/file\/(.+)$/.exec(url);
  if (local) return (await storage()).getObject(decodeURIComponent(local[1]!));
  if (!/^https:\/\//.test(url)) return null;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

function cachedLogo(url: string | null): Promise<Buffer | null> {
  if (!url) return Promise.resolve(null);
  let p = logoCache.get(url);
  if (!p) {
    p = loadLogo(url).catch(() => null);
    logoCache.set(url, p);
    if (logoCache.size > 200) logoCache.delete(logoCache.keys().next().value!);
  }
  return p;
}

function displayHost(url: string): string {
  try {
    const u = new URL(url);
    return (u.host + (u.pathname === "/" ? "" : u.pathname)).replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * Stamps a "Photographs by <studio>" credit (with the website when set, and the studio's logo beside it) in the
 * bottom-right corner of a full-resolution photo, in the site's type. The lettering is white with a soft shadow, or
 * charcoal with a light halo when that corner is bright. EXIF orientation is applied and metadata (incl. GPS) is
 * stripped. Returns a high-quality JPEG.
 */
export async function watermarkPhoto(input: Buffer, mark: StudioMark): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const { creditMark, cornerInk } = await import("@/backend/watermark/watermark-png");
  const { data: oriented, info } = await sharp(input, { failOn: "error" }).rotate().jpeg({ quality: 100 }).toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const short = Math.min(W, H);
  const size = Math.max(18, Math.round(short * 0.03));
  const margin = Math.round(short * 0.04);
  const website = mark.website ? displayHost(mark.website) : null;

  // Pick the ink from a small copy of the photo (same proportions, so the same corner).
  const probe = await sharp(oriented).resize(480, 480, { fit: "inside" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const k = probe.info.width / W;
  const ink = cornerInk(probe.data, probe.info.width, probe.info.height, probe.info.channels, size * k, margin * k);

  const credit =
    (await creditMark({ name: mark.name, website, size, maxWidth: W * 0.45, ink })) ??
    (website ? await creditMark({ name: website, size, maxWidth: W * 0.45, ink }) : null); // name outside the font
  if (!credit) return sharp(oriented).jpeg({ quality: 92, mozjpeg: true, chromaSubsampling: "4:4:4" }).toBuffer();

  const left = Math.max(0, W - margin - (credit.width - credit.inkRight));
  const top = Math.max(0, H - margin - credit.baseline);
  const layers: { input: Buffer; left: number; top: number }[] = [{ input: Buffer.from(credit.png), left, top }];

  // The logo stands beside the credit, as tall as the block from the label to the name's baseline.
  const logoRaw = await cachedLogo(mark.logoUrl);
  const logoSize = Math.round(credit.baseline - credit.inkTop);
  if (logoRaw && logoSize >= 12) {
    const r = Math.round(logoSize * 0.18);
    const mask = Buffer.from(`<svg width="${logoSize}" height="${logoSize}"><rect width="${logoSize}" height="${logoSize}" rx="${r}" ry="${r}"/></svg>`);
    const logo = await sharp(logoRaw)
      .resize(logoSize, logoSize, { fit: "cover" })
      .composite([{ input: mask, blend: "dest-in" }])
      .png()
      .toBuffer()
      .catch(() => null);
    const logoLeft = left + credit.inkLeft - Math.round(size * 0.6) - logoSize;
    if (logo && logoLeft >= 0) layers.push({ input: logo, left: logoLeft, top: top + credit.inkTop });
  }

  return sharp(oriented).composite(layers).jpeg({ quality: 92, mozjpeg: true, chromaSubsampling: "4:4:4" }).toBuffer();
}
