"use client";
import type { AssetType, MediaAsset } from "@/shared/types";

export class UploadError extends Error {}

async function api<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (signal?.aborted) throw new UploadError("Upload cancelled.");
  if (!res.ok) throw new UploadError(data.error ?? "Upload failed. Please try again.");
  return data;
}

/**
 * Quota-checked direct upload: presign (server checks free storage) → PUT straight to
 * storage with progress → complete (server reads the exact size and commits atomically).
 */
export async function uploadAsset(args: {
  projectId: string;
  assetType: AssetType;
  blob: Blob;
  contentType: string;
  targetIndex?: number | null;
  vitEmbedding?: number[] | null;
  trackability?: number | null;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}): Promise<MediaAsset> {
  const { url, key, headers } = await api<{ url: string; key: string; headers: Record<string, string> }>("/api/upload/presign", {
    projectId: args.projectId,
    assetType: args.assetType,
    contentType: args.contentType,
    size: args.blob.size,
  }, args.signal);

  await new Promise<void>((resolve, reject) => {
    if (args.signal?.aborted) return reject(new UploadError("Upload cancelled."));
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const finish = (error?: UploadError) => {
      args.signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve();
    };
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && args.onProgress?.(e.loaded / e.total);
    xhr.onload = () => finish(xhr.status >= 200 && xhr.status < 300 ? undefined : new UploadError(`Upload failed (${xhr.status}).`));
    xhr.onerror = () => finish(new UploadError("Network error during upload. Check your connection and retry."));
    xhr.onabort = () => finish(new UploadError("Upload cancelled."));
    args.signal?.addEventListener("abort", abort, { once: true });
    try {
      xhr.send(args.blob);
    } catch {
      finish(new UploadError("Could not start the upload. Please try again."));
    }
  });

  const { asset } = await api<{ asset: MediaAsset }>("/api/upload/complete", {
    projectId: args.projectId,
    key,
    assetType: args.assetType,
    targetIndex: args.targetIndex ?? null,
    vitEmbedding: args.vitEmbedding ?? null,
    trackability: args.trackability ?? null,
  }, args.signal);
  return asset;
}

export async function deleteAsset(id: string): Promise<void> {
  const res = await fetch(`/api/assets/${id}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new UploadError(data.error ?? "Could not remove the file.");
  }
}
