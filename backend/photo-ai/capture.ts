import "server-only";

/**
 * Cameras write local wall-clock time without a zone. We read it as the event's local time
 * (OffsetTimeOriginal when the camera wrote one, else PHOTO_TZ_OFFSET, default India +05:30),
 * so photos from several photographers line up on one timeline.
 */
const DEFAULT_OFFSET = process.env.PHOTO_TZ_OFFSET ?? "+05:30";

export interface CaptureInfo {
  capturedAt: Date | null;
  camera: string | null;
}

function toDate(local: string, offset: string): Date | null {
  // "2026:12:05 18:04:31" or "2026-12-05T18:04:31"
  const m = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(local.trim());
  if (!m) return null;
  const off = /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : DEFAULT_OFFSET;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${off}`);
  const y = d.getUTCFullYear();
  return Number.isNaN(d.getTime()) || y < 1995 || d.getTime() > Date.now() + 86_400_000 ? null : d;
}

/** IMG_20261205_180431.jpg, PXL_20261205_180431123.jpg, 20261205-180431.jpg … */
export function dateFromFilename(name: string | null): Date | null {
  if (!name) return null;
  const m = /(20\d{2})(\d{2})(\d{2})[_-]?(\d{2})(\d{2})(\d{2})/.exec(name);
  if (!m) return null;
  return toDate(`${m[1]}:${m[2]}:${m[3]} ${m[4]}:${m[5]}:${m[6]}`, DEFAULT_OFFSET);
}

export async function readCaptureInfo(buffer: Buffer, filename: string | null): Promise<CaptureInfo> {
  let exif: Record<string, unknown> | undefined;
  try {
    const exifr = (await import("exifr")).default;
    exif = await exifr.parse(buffer, {
      pick: ["DateTimeOriginal", "CreateDate", "OffsetTimeOriginal", "Make", "Model"],
      reviveValues: false,
    });
  } catch {
    exif = undefined;
  }
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const offset = str(exif?.OffsetTimeOriginal) ?? DEFAULT_OFFSET;
  const raw = str(exif?.DateTimeOriginal) ?? str(exif?.CreateDate);
  const capturedAt = (raw ? toDate(raw, offset) : null) ?? dateFromFilename(filename);

  const make = str(exif?.Make);
  const model = str(exif?.Model);
  const camera = model ? (make && !model.toLowerCase().startsWith(make.toLowerCase().split(" ")[0]!) ? `${make} ${model}` : model) : make;
  return { capturedAt, camera: camera ? camera.slice(0, 80) : null };
}
