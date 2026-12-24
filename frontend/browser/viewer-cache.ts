"use client";
import { createStore, get, set, del, keys } from "idb-keyval";

/**
 * Offline cache for the small, immutable album files (.mind bundle, ViT index, manifest).
 * URLs are content-unique (new upload → new key), so a cached copy is always correct.
 * Videos are streamed with byte ranges and are not stored here.
 */
const store = typeof indexedDB !== "undefined" ? createStore("arl-viewer", "files") : null;

export async function cachedArrayBuffer(url: string, onProgress?: (loaded: number, total: number) => void): Promise<ArrayBuffer> {
  if (store) {
    const hit = await get<ArrayBuffer>(url, store).catch(() => undefined);
    if (hit) return hit;
  }
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const total = Number(res.headers.get("content-length") ?? 0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress?.(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  if (store) await set(url, out.buffer, store).catch(() => undefined);
  return out.buffer;
}

export async function cachedJson<T>(url: string): Promise<T> {
  const buf = await cachedArrayBuffer(url);
  return JSON.parse(new TextDecoder().decode(buf)) as T;
}

/** Keeps the cache bounded: drops entries not in `keep` once it grows past `max`. */
export async function pruneCache(keep: string[], max = 40): Promise<void> {
  if (!store) return;
  const all = (await keys(store).catch(() => [])) as string[];
  if (all.length <= max) return;
  const k = new Set(keep);
  await Promise.all(all.filter((x) => !k.has(x)).slice(0, all.length - max).map((x) => del(x, store)));
}
