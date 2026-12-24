/**
 * "Save to phone": hands photos to the system share sheet, so guests can tap "Save Image" and
 * get them straight into Apple Photos / Google Photos — no ZIP, no file manager.
 * Photos come through the normal download endpoint, so watermarks, the "downloads off" switch
 * and download counts all still apply.
 */

import { shareFilesNative } from "@/frontend/browser/native/files";
import { isMobileApp } from "@/frontend/browser/native/platform";
import { throwIfAborted } from "@/frontend/browser/compat";

/** Share sheets reject large batches; 10 is a safe limit on iOS and Android. */
export const SHARE_MAX_FILES = 10;
const PARALLEL = 6;

/** Whether this browser can share image files (iOS Safari 15+, Android Chrome; not desktop Firefox). */
export function canShareImages(): boolean {
  // The iPhone and Android apps share through the native sheet (Android web views have no Web Share API).
  if (isMobileApp()) return true;
  try {
    if (typeof navigator === "undefined" || !navigator.canShare) return false;
    return navigator.canShare({ files: [new File([new Uint8Array(1)], "p.jpg", { type: "image/jpeg" })] });
  } catch {
    return false;
  }
}

function fileName(res: Response, fallback: string): string {
  const cd = res.headers.get("content-disposition") ?? "";
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1]);
    } catch {
      /* fall through */
    }
  }
  return /filename="([^"]+)"/i.exec(cd)?.[1] ?? fallback;
}

/**
 * Downloads the photos (six at a time) as Files, in the order given.
 * Throws with a guest-facing message if any photo can't be fetched.
 */
export async function fetchPhotoFiles(eventId: string, photoIds: string[], onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<File[]> {
  const out: File[] = new Array(photoIds.length);
  let done = 0;
  let next = 0;
  const batch = new AbortController();
  const abort = () => batch.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const worker = async () => {
    while (next < photoIds.length) {
      throwIfAborted(batch.signal);
      const i = next++;
      const id = photoIds[i]!;
      const res = await fetch(`/api/events/${eventId}/photos/${id}/download`, { signal: batch.signal });
      if (res.status === 403) throw new Error("Downloads are turned off for this gallery.");
      if (!res.ok) throw new Error("Couldn't get one of the photos. Try again.");
      const blob = await res.blob();
      throwIfAborted(batch.signal);
      out[i] = new File([blob], fileName(res, `photo-${i + 1}.jpg`), { type: blob.type || "image/jpeg" });
      onProgress(++done, photoIds.length);
    }
  };
  try {
    throwIfAborted(batch.signal);
    onProgress(0, photoIds.length);
    await Promise.all(Array.from({ length: Math.min(PARALLEL, photoIds.length) }, worker));
    return out;
  } catch (e) {
    batch.abort();
    throw e;
  } finally {
    signal?.removeEventListener("abort", abort);
  }
}

/** Opens the share sheet. Must run straight from a tap (browsers need a fresh user gesture). */
export async function shareFiles(files: File[], title: string): Promise<"shared" | "cancelled"> {
  if (isMobileApp()) return shareFilesNative(files, title);
  try {
    await navigator.share({ files, title });
    return "shared";
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    throw e;
  }
}

/**
 * Downloads each photo as its own image file (JPG / PNG / WebP): no ZIP, nothing to unpack.
 * Each file comes straight from the normal download endpoint, so watermark, the "downloads off"
 * switch and the download counts all apply. Files start one after another (a short gap keeps
 * browsers from dropping any); the browser may ask once to allow multiple downloads.
 */
export async function downloadPhotosDirect(eventId: string, photoIds: string[], gapMs = 350): Promise<void> {
  for (let i = 0; i < photoIds.length; i++) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, gapMs));
    const a = document.createElement("a");
    a.href = `/api/events/${eventId}/photos/${photoIds[i]}/download`;
    a.download = "";
    a.rel = "noopener";
    try {
      document.body.appendChild(a);
      a.click();
    } finally {
      a.remove();
    }
  }
}
