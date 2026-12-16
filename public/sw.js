/*
 * Service worker: makes repeat launches fast by keeping files that never change.
 *   cache-first  /_next/static/* (content-hashed), versioned CDN libraries (MindAR, transformers.js,
 *                onnxruntime wasm) and model files (.onnx / .tflite)
 *   untouched    pages, APIs, uploads, photos and everything signed in: always from the network
 * Hugging Face model files are left alone: transformers.js already keeps them in its own cache.
 */
const CACHE = "arl-static-v1";
const MAX_ENTRIES = 300;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("arl-") && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

function cacheable(url) {
  if (url.origin === self.location.origin) return url.pathname.startsWith("/_next/static/");
  if (url.hostname === "cdn.jsdelivr.net") return /@\d[^/]*\//.test(url.pathname); // pinned versions only
  if (url.hostname.endsWith("huggingface.co") || url.hostname.endsWith("hf.co")) return false;
  return /\.(onnx|tflite)$/i.test(url.pathname);
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (!cacheable(url)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      // Only complete, readable responses: never an opaque or partial one.
      if (res.ok && res.status === 200 && res.type !== "opaque") {
        event.waitUntil(cache.put(req, res.clone()).then(() => trim(cache)).catch(() => undefined));
      }
      return res;
    })(),
  );
});
