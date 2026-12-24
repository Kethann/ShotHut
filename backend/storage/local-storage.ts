import "server-only";
import path from "node:path";
import { promises as fs } from "node:fs";
import { createHmac, timingSafeEqual } from "node:crypto";
import { dataPath } from "@/backend/storage/data-path";
import { localSecret } from "@/backend/auth/session-token";
import { safeFilename, type StorageDriver } from "@/backend/storage/storage";

/** Local-mode object store on disk (.local-data/media). Same contract as R2. */
export const MEDIA_ROOT = dataPath(".local-data", "media");

const KEY_RE =
  /^tenants\/[0-9a-f-]{36}\/(?:(?:projects|events)\/[0-9a-f-]{36}\/[a-z0-9_]+|branding)\/[0-9a-f-]{36}\.[a-z0-9]+$/;
const PREFIX_RE = /^tenants\/[0-9a-f-]{36}\/(?:projects|events)\/[0-9a-f-]{36}\/$/;

export function isValidKey(key: string): boolean {
  return KEY_RE.test(key);
}

export function keyToPath(key: string): string {
  if (!isValidKey(key)) throw new Error("Invalid key");
  return path.join(MEDIA_ROOT, ...key.split("/"));
}

function sign(parts: string[]): string {
  return createHmac("sha256", localSecret()).update(parts.join("|")).digest("hex");
}

export function verifyUploadSignature(key: string, type: string, size: string, exp: string, sig: string): boolean {
  if (!/^\d+$/.test(exp) || Number(exp) * 1000 < Date.now()) return false;
  const expected = Buffer.from(sign([key, type, size, exp]));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export const localDriver: StorageDriver = {
  async presignPut(key, contentType, size) {
    const exp = String(Math.floor(Date.now() / 1000) + 900);
    const qs = new URLSearchParams({ key, type: contentType, size: String(size), exp, sig: sign([key, contentType, String(size), exp]) });
    return `/api/local-media/upload?${qs.toString()}`;
  },
  async putObject(key, body) {
    const file = keyToPath(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, body);
  },
  async downloadUrl(key, filename) {
    return `/api/local-media/file/${key}?download=${encodeURIComponent(safeFilename(filename))}`;
  },
  async headSize(key) {
    try {
      return (await fs.stat(keyToPath(key))).size;
    } catch {
      return null;
    }
  },
  async getObject(key) {
    try {
      return await fs.readFile(keyToPath(key));
    } catch {
      return null;
    }
  },
  async getRange(key, start, end) {
    let fh: import("node:fs/promises").FileHandle | null = null;
    try {
      fh = await fs.open(keyToPath(key), "r");
      const buf = Buffer.alloc(Math.max(0, end - start + 1));
      const { bytesRead } = await fh.read(buf, 0, buf.length, start);
      return buf.subarray(0, bytesRead);
    } catch {
      return null;
    } finally {
      await fh?.close();
    }
  },
  async deleteObject(key) {
    await fs.rm(keyToPath(key), { force: true });
  },
  async deletePrefix(prefix) {
    if (!PREFIX_RE.test(prefix)) throw new Error("Invalid prefix");
    const dir = path.join(MEDIA_ROOT, ...prefix.split("/").filter(Boolean));
    await fs.rm(dir, { recursive: true, force: true });
    return 1;
  },
  publicUrl(key) {
    if (/^tenants\/[^/]+\/events\//.test(key)) return `/api/event-media/${key}`;
    return `/api/local-media/file/${key}`;
  },
};
