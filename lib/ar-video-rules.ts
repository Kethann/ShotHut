/**
 * Limits for AR album videos, shared by the album builder (which compresses to fit) and the
 * upload check on the server (which refuses anything that doesn't).
 *
 * Why: an album holds many videos, and guests stream them over mobile data while pointing a phone
 * at a printed page. The video only fills the photo on the page, a small part of the phone screen,
 * so HD 720p H.264 looks just as sharp there as Full HD while being about half the data: it starts
 * fast, plays smoothly on every phone browser, and leaves the phone's processor free for tracking.
 * HD is the default; the uploader can choose Full HD 1080p for an album that will be viewed on
 * large prints or good connections.
 */
export const AR_VIDEO = {
  /** Largest shorter side the server accepts, in pixels: 1080 = Full HD (the uploader's choice). */
  maxShortSide: 1080,
  /** Encoders pad to multiples of 16 (1088); accept that, nothing bigger. */
  shortSideTolerance: 8,
  /** Hard ceiling the server accepts (bits per second). */
  maxBitrate: 10_000_000,
  /** Frame-rate cap when compressing (60 fps doubles the size for no visible gain in AR). */
  maxFps: 30,
  /** Longest video (seconds). */
  maxSeconds: 10 * 60,
  /** H.264 only: HEVC / H.265 doesn't play in many Android browsers. */
  codecs: ["avc1", "avc3"] as readonly string[],
  /** Videos longer than this get a lower bitrate, so long clips still start fast. */
  longAfterSeconds: 3 * 60,
} as const;

/** The quality the uploader picks: HD 720p (default, best for phones) or Full HD 1080p. */
export type ArVideoQuality = "hd" | "full_hd";
export const DEFAULT_AR_VIDEO_QUALITY: ArVideoQuality = "hd";

export interface VideoTarget {
  /** shorter side in pixels */
  maxShortSide: 720 | 1080;
  /** average bitrate cap while compressing (bits per second) */
  bitrate: number;
  label: "HD 720p" | "Full HD 1080p";
}

/**
 * Quality for a video of this length at the chosen quality.
 *  - HD 720p: ~3 Mbit/s up to 3 minutes, ~2.2 Mbit/s longer.
 *  - Full HD 1080p: ~6 Mbit/s up to 3 minutes, ~4.5 Mbit/s longer.
 */
export function videoTargetFor(durationSec: number, quality: ArVideoQuality = DEFAULT_AR_VIDEO_QUALITY): VideoTarget {
  const long = durationSec > AR_VIDEO.longAfterSeconds;
  return quality === "full_hd"
    ? { maxShortSide: 1080, bitrate: long ? 4_500_000 : 6_000_000, label: "Full HD 1080p" }
    : { maxShortSide: 720, bitrate: long ? 2_200_000 : 3_000_000, label: "HD 720p" };
}
