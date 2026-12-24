"use client";
/**
 * In-browser video preparation with FFmpeg.wasm (single-thread core: no special headers needed).
 * Every AR video ends up within shared/ar-video-rules.ts (the upload check refuses anything else):
 * The uploader picks the quality: HD 720p (default, best for phones) or Full HD 1080p.
 *  - Already H.264 MP4 within that size, moderate bitrate → fast remux with `-movflags +faststart` (seconds).
 *  - Otherwise (HEVC / MOV, 4K, 60 fps heavy files…) → H.264 at that size, ≤30 fps, capped bitrate, AAC,
 *    `+faststart` so playback starts before the file has finished downloading.
 */
import type { FFmpeg } from "@ffmpeg/ffmpeg";
import { AR_VIDEO, videoTargetFor, type ArVideoQuality, type VideoTarget } from "@/shared/ar-video-rules";
import { mp4InfoFromFile } from "@/shared/mp4-info";

const CORE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm";
let ffmpegPromise: Promise<FFmpeg> | null = null;

async function getFFmpeg(): Promise<FFmpeg> {
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      const [{ FFmpeg }, { toBlobURL }] = await Promise.all([import("@ffmpeg/ffmpeg"), import("@ffmpeg/util")]);
      const ff = new FFmpeg();
      await ff.load({
        coreURL: await toBlobURL(`${CORE}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${CORE}/ffmpeg-core.wasm`, "application/wasm"),
      });
      return ff;
    })().catch((e: unknown) => {
      ffmpegPromise = null;
      throw e;
    });
  }
  return ffmpegPromise;
}

export interface VideoInfo {
  width: number;
  height: number;
  duration: number;
}

export function probeVideo(file: Blob): Promise<VideoInfo> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => {
      resolve({ width: v.videoWidth, height: v.videoHeight, duration: v.duration });
      URL.revokeObjectURL(url);
    };
    v.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This video can't be read. Please export it as MP4 (H.264)."));
    };
    v.src = url;
  });
}

export interface PreparedVideo {
  blob: Blob;
  mode: "remux" | "transcode" | "original";
  /** the quality it was prepared for (by length) */
  target: VideoTarget;
}

const MAX_INPUT_BYTES = 1.5 * 1024 ** 3;

export async function prepareVideo(
  file: File,
  opts: { quality?: ArVideoQuality; onProgress?: (f: number, label: string) => void } = {},
): Promise<PreparedVideo> {
  if (file.size > MAX_INPUT_BYTES) throw new Error("Video is larger than 1.5 GB. Please export a shorter or smaller version first.");
  const info = await probeVideo(file);
  if (info.duration > AR_VIDEO.maxSeconds) throw new Error(`Videos can be up to ${AR_VIDEO.maxSeconds / 60} minutes long. Please trim it first.`);
  const target = videoTargetFor(info.duration, opts.quality);
  const maxH = target.maxShortSide;
  const shortSide = Math.min(info.width, info.height);
  const isMp4 = file.type === "video/mp4" || /\.mp4$/i.test(file.name);
  const header = isMp4 ? await mp4InfoFromFile(file).catch(() => null) : null;
  const isH264 = !!header?.codec && AR_VIDEO.codecs.includes(header.codec);
  const bitrate = info.duration > 0 ? (file.size * 8) / info.duration : Infinity;
  // 10 % headroom so a file already at the target isn't re-encoded for nothing
  const needsTranscode = !isMp4 || !isH264 || shortSide > maxH || bitrate > target.bitrate * 1.1;

  let ff: FFmpeg;
  try {
    opts.onProgress?.(0, "Loading video tools…");
    ff = await getFFmpeg();
  } catch {
    // Offline / blocked CDN: still allow a reasonable MP4 straight through.
    if (isMp4 && !needsTranscode) return { blob: file, mode: "original", target };
    throw new Error("Couldn't load the video compressor. Check your connection and try again.");
  }

  const inName = `in_${Date.now()}.${isMp4 ? "mp4" : "mov"}`;
  const outName = `out_${Date.now()}.mp4`;
  const onProg = ({ progress }: { progress: number }) =>
    opts.onProgress?.(Math.max(0, Math.min(1, progress)), needsTranscode ? `Preparing ${target.label}…` : "Optimising for streaming…");
  ff.on("progress", onProg);
  try {
    await ff.writeFile(inName, new Uint8Array(await file.arrayBuffer()));
    const args = needsTranscode
      ? [
          "-i", inName,
          "-vf", `scale='if(gt(iw,ih),-2,min(${maxH},iw))':'if(gt(iw,ih),min(${maxH},ih),-2)'`,
          "-fpsmax", String(AR_VIDEO.maxFps),
          // A keyframe every 2 s: playback starts and loops instantly when a page is found, with no stall.
          "-g", "60", "-keyint_min", "30",
          "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
          "-maxrate", String(target.bitrate), "-bufsize", String(target.bitrate * 2),
          // High profile, level 4.0, 4:2:0: plays in hardware on practically every phone made since 2013
          "-profile:v", "high", "-level:v", "4.0", "-pix_fmt", "yuv420p",
          "-c:a", "aac", "-b:a", "128k",
          "-movflags", "+faststart",
          outName,
        ]
      : ["-i", inName, "-c", "copy", "-movflags", "+faststart", outName];
    const code = await ff.exec(args);
    if (code !== 0) throw new Error("Video processing failed. Try exporting the video as MP4 (H.264) first.");
    const data = await ff.readFile(outName);
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    return { blob: new Blob([bytes.slice().buffer], { type: "video/mp4" }), mode: needsTranscode ? "transcode" : "remux", target };
  } finally {
    ff.off("progress", onProg);
    await ff.deleteFile(inName).catch(() => undefined);
    await ff.deleteFile(outName).catch(() => undefined);
  }
}
