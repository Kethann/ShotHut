// Public files of the "shothut-media" R2 bucket (album videos and targets, studio logos and branding), served from
// https://shothut-media.<account>.workers.dev. Replaces the bucket's public r2.dev address so the bucket itself can
// stay private: live-event files (tenants/<id>/events/...) are never served here, only through the app, which checks
// who is asking (selfie-only galleries, paused events, download settings).
//
// Deploy: from a copy of this folder outside the repo (wrangler otherwise picks up the repo's wrangler.jsonc):
//   npx wrangler deploy

const EVENT_FILE = /^tenants\/[^/]+\/events\//;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, If-None-Match, If-Modified-Since",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, ETag",
  "Access-Control-Max-Age": "86400",
};

const worker = {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: CORS });

    let key;
    try {
      key = decodeURIComponent(new URL(request.url).pathname.slice(1));
    } catch {
      return notFound();
    }
    if (!key || key.includes("..") || key.endsWith("/") || EVENT_FILE.test(key)) return notFound();

    const object = await env.MEDIA.get(key, { range: request.headers, onlyIf: request.headers });
    if (object === null) return notFound();

    const headers = new Headers(CORS);
    object.writeHttpMetadata(headers);
    headers.set("ETag", object.httpEtag);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", "public, max-age=86400");
    headers.set("X-Content-Type-Options", "nosniff");

    // onlyIf failed (If-None-Match / If-Modified-Since matched): no body.
    if (!("body" in object)) return new Response(null, { status: 304, headers });

    const range = object.range;
    if (range && request.headers.has("Range")) {
      const suffix = typeof range.suffix === "number" ? range.suffix : null;
      const offset = suffix !== null ? object.size - suffix : (range.offset ?? 0);
      const length = suffix !== null ? suffix : (range.length ?? object.size - offset);
      headers.set("Content-Range", `bytes ${offset}-${offset + length - 1}/${object.size}`);
      headers.set("Content-Length", String(length));
      return new Response(request.method === "HEAD" ? null : object.body, { status: 206, headers });
    }
    headers.set("Content-Length", String(object.size));
    return new Response(request.method === "HEAD" ? null : object.body, { headers });
  },
};

function notFound() {
  return new Response("Not found", { status: 404, headers: CORS });
}

export default worker;
