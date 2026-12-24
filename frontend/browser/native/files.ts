"use client";
/**
 * Saving and sharing inside the iPhone / Android apps. App web views have no download bar and (on Android)
 * no Web Share API, so files are written to the app's cache and handed to the system share sheet, where
 * "Save Image", Photos, Drive, WhatsApp and the rest are offered.
 * Android downloads of plain links are handled natively too (MainActivity's DownloadListener → Downloads).
 */
import { appShell, isMobileApp } from "@/frontend/browser/native/platform";

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Safe file name for the cache folder; keeps the extension. */
function cacheName(name: string, i: number): string {
  const clean = name.replace(/[^\w.\- ]+/g, "_").slice(-80) || `photo-${i + 1}.jpg`;
  return `${Date.now().toString(36)}-${i}-${clean}`;
}

/** Opens the native share sheet with these files. Resolves "cancelled" when the person closes it. */
export async function shareFilesNative(files: File[], title: string): Promise<"shared" | "cancelled"> {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
  const uris: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i]!;
    const r = await Filesystem.writeFile({
      path: `share/${cacheName(f.name, i)}`,
      data: toBase64(await f.arrayBuffer()),
      directory: Directory.Cache,
      recursive: true,
    });
    uris.push(r.uri);
  }
  try {
    await Share.share({ title, files: uris, dialogTitle: title });
    return "shared";
  } catch (e) {
    // Both plugins report a closed sheet as an error whose message mentions cancel.
    if (/cancel/i.test(e instanceof Error ? e.message : String(e))) return "cancelled";
    throw e;
  } finally {
    // The share target has its own copy once the sheet closes; clear ours later so slow targets can still read.
    setTimeout(() => {
      for (const uri of uris) void Filesystem.deleteFile({ path: uri }).catch(() => undefined);
    }, 120_000);
  }
}

/** Saves one blob in the apps (share sheet); returns false outside the mobile apps so callers fall back. */
export async function saveBlobInApp(blob: Blob, filename: string): Promise<boolean> {
  if (!isMobileApp()) return false;
  await shareFilesNative([new File([blob], filename, { type: blob.type || "application/octet-stream" })], filename);
  return true;
}

/**
 * iPhone app: a tap on a download link (HD photo, etc.) would open the file inside the web view with no way
 * back. Fetch it with the session cookie and offer it in the share sheet instead.
 */
export async function saveUrlInApp(url: string, fallbackName: string): Promise<void> {
  const res = await fetch(url, { credentials: "include" });
  if (res.status === 403) throw new Error("Downloads are turned off for this gallery.");
  if (!res.ok) throw new Error("Couldn't get the photo. Try again.");
  const cd = res.headers.get("content-disposition") ?? "";
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1];
  let name = /filename="([^"]+)"/i.exec(cd)?.[1] ?? fallbackName;
  if (star) {
    try {
      name = decodeURIComponent(star);
    } catch {
      /* keep the plain name */
    }
  }
  const blob = await res.blob();
  await shareFilesNative([new File([blob], name, { type: blob.type || "image/jpeg" })], name);
}

/** Which links the iPhone app routes through saveUrlInApp: same-site photo downloads. */
export function isAppDownloadLink(a: HTMLAnchorElement): boolean {
  if (appShell() !== "ios") return false;
  try {
    const u = new URL(a.href, window.location.href);
    return u.origin === window.location.origin && /^\/api\/events\/[0-9a-f-]{36}\/photos\/[0-9a-f-]{36}\/download$/i.test(u.pathname);
  } catch {
    return false;
  }
}
