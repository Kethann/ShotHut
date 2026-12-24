import "server-only";
import { IS_LOCAL } from "@/shared/config";
import type { AssetType } from "@/shared/types";

/** Every upload gets a fresh unique key, so a URL's content never changes → cache forever. */
export const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

export const ASSET_RULES: Record<AssetType, { maxBytes: number; types: string[]; ext: Record<string, string> }> = {
  target_crop: { maxBytes: 15 * 1024 ** 2, types: ["image/jpeg", "image/png", "image/webp"], ext: { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } },
  video_mp4: { maxBytes: 600 * 1024 ** 2, types: ["video/mp4"], ext: { "video/mp4": "mp4" } },
  vr_360_panorama: { maxBytes: 80 * 1024 ** 2, types: ["image/jpeg", "image/webp"], ext: { "image/jpeg": "jpg", "image/webp": "webp" } },
  mind_bundle: { maxBytes: 60 * 1024 ** 2, types: ["application/octet-stream"], ext: { "application/octet-stream": "mind" } },
  vit_index: { maxBytes: 20 * 1024 ** 2, types: ["application/json"], ext: { "application/json": "json" } },
};

export const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg", png: "image/png", webp: "image/webp", mp4: "video/mp4",
  mind: "application/octet-stream", json: "application/json",
};

export function safeFilename(name: string): string {
  return name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "photo.jpg";
}

export function tenantProjectPrefix(tenantId: string, projectId: string): string {
  return `tenants/${tenantId}/projects/${projectId}/`;
}

export function buildKey(tenantId: string, projectId: string, type: AssetType, contentType: string): string {
  const ext = ASSET_RULES[type].ext[contentType] ?? "bin";
  return `${tenantProjectPrefix(tenantId, projectId)}${type}/${crypto.randomUUID()}.${ext}`;
}

export function eventPrefix(tenantId: string, eventId: string): string {
  return `tenants/${tenantId}/events/${eventId}/`;
}

export interface StorageDriver {
  presignPut(key: string, contentType: string, size: number): Promise<string>;
  /** Server-side upload (live photo ingestion, branding images). */
  putObject(key: string, body: Buffer, contentType: string): Promise<void>;
  /** A link that downloads with a friendly filename (Content-Disposition: attachment). */
  downloadUrl(key: string, filename: string): Promise<string>;
  headSize(key: string): Promise<number | null>;
  /** Reads a whole object (server-side processing such as watermarking). Null when missing. */
  getObject(key: string): Promise<Buffer | null>;
  /** Reads bytes start..end (inclusive) of an object, e.g. a video's header. Null when missing. */
  getRange(key: string, start: number, end: number): Promise<Buffer | null>;
  deleteObject(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<number>;
  publicUrl(key: string): string;
}

let cached: StorageDriver | undefined;
export async function storage(): Promise<StorageDriver> {
  if (!cached) cached = IS_LOCAL ? (await import("@/backend/storage/local-storage")).localDriver : (await import("@/backend/storage/r2")).r2Driver;
  return cached;
}
