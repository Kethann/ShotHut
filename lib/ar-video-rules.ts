/**
 * Limits for AR album videos, shared by the album builder (which compresses to fit) and the
 * upload check on the server (which refuses anything that doesn't).
 *
 * Why: an album holds many videos, and guests stream them over mobile data while pointing a phone
 * at a printed page. 1080p H.264 at a moderate bitrate looks sharp on a phone screen, starts fast,
 * plays on every phone browser, and keeps storage in check.
 */
export const AR_VIDEO = {
  /** Shorter side, in pixels: 1080 = Full HD (1920×1080 landscape, 1080×1920 portrait). */
  maxShortSide: 1080,
  /** Encoders pad to multiples of 16 (1088); accept that, nothing bigger. */
  shortSideTolerance: 8,
  /** Average bitrate above this gets compressed (bits per second). */
  targetBitrate: 6_000_000,
  /** Hard ceiling the server accepts (bits per second). */
  maxBitrate: 10_000_000,
  /** Frame-rate cap when compressing (60 fps doubles the size for no visible gain in AR). */
  maxFps: 30,
  /** Longest video (seconds). */
  maxSeconds: 10 * 60,
  /** H.264 only: HEVC / H.265 doesn't play in many Android browsers. */
  codecs: ["avc1", "avc3"] as readonly string[],
  /** Videos longer than this are prepared at 720p: half the data, so long clips still start fast. */
  longAfterSeconds: 3 * 60,
} as const;

export interface VideoTarget {
  /** shorter side in pixels */
  maxShortSide: 1080 | 720;
  /** average bitrate cap while compressing (bits per second) */
  bitrate: number;
  label: "Full HD 1080p" | "HD 720p";
}

/**
 * Quality for a video of this length. Up to 3 minutes: Full HD 1080p (~6 Mbit/s).
 * Longer: HD 720p (~3 Mbit/s), which still looks sharp on a phone held over a printed page
 * and keeps long clips quick to start and smooth on mobile data.
 */
export function videoTargetFor(durationSec: number): VideoTarget {
  return durationSec > AR_VIDEO.longAfterSeconds
    ? { maxShortSide: 720, bitrate: 3_000_000, label: "HD 720p" }
    : { maxShortSide: 1080, bitrate: AR_VIDEO.targetBitrate, label: "Full HD 1080p" };
}

