// ShotHut at shothut.pages.dev.
//
// The website runs on Cloudflare: every request goes to the "shothut" Worker (APP service binding in wrangler.toml).
// The VPS (deploy/vps) does the work a Worker can't: camera sync, the AI filter (photo indexer) and the daily jobs.
// Only the few requests that need its face model or image processing are sent to it:
//   ORIGIN_URL + PROXY_SECRET (variable + secret) → the VPS, by host name over HTTPS, e.g. https://srv123456.hstgr.cloud.
// If the VPS can't be reached, those requests go to the Worker too, so the rest of the site never depends on it.

// Selfie search (face model), watermarked photo downloads, share ZIPs and event backups (sharp).
const VPS_ROUTES = [
  /^\/api\/events\/[^/]+\/selfie\/?$/,
  /^\/api\/events\/[^/]+\/photos\/[^/]+\/download\/?$/,
  /^\/api\/shares\/[^/]+\/zip\/?$/,
  /^\/api\/events\/[^/]+\/backup\/?$/,
];

const FALLBACK_BODY_LIMIT = 8 * 1024 * 1024; // requests up to this size can be retried on the Worker

const worker = {
  async fetch(request, env) {
    const origin = (env.ORIGIN_URL || "").replace(/\/$/, "");
    const incoming = new URL(request.url);
    const toVps = origin && env.PROXY_SECRET && VPS_ROUTES.some((route) => route.test(incoming.pathname));
    if (!toVps) {
      if (env.APP) return env.APP.fetch(request);
      return new Response("ShotHut is being set up.", { status: 503 });
    }

    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    const size = Number(request.headers.get("Content-Length") || NaN);
    // A copy for the Worker, in case the VPS is down. Large uploads aren't copied (they'd sit in memory).
    const spare = env.APP && (!hasBody || size <= FALLBACK_BODY_LIMIT) ? request.clone() : null;

    const headers = new Headers(request.headers);
    // The app builds its links from these, so they point at the pages.dev address, not at the server.
    headers.set("X-Forwarded-Host", incoming.host);
    headers.set("X-ShotHut-Client", request.headers.get("CF-Connecting-IP") || "");
    headers.set("X-ShotHut-Proxy", env.PROXY_SECRET);

    let response;
    try {
      response = await fetch(new URL(incoming.pathname + incoming.search, origin), {
        method: request.method,
        headers,
        body: hasBody ? request.body : undefined,
        redirect: "manual",
      });
    } catch {
      response = null;
    }

    const serverDown = !response || response.status === 502 || response.status === 503 || response.status === 504;
    // A page served by the Worker during an outage asks for the Worker's own script files.
    const missingAsset = response && response.status === 404 && incoming.pathname.startsWith("/_next/static/");
    if ((serverDown || missingAsset) && spare) return env.APP.fetch(spare);
    if (!response) {
      return new Response("ShotHut is starting up. Please try again in a minute.", { status: 502, headers: { "Retry-After": "30" } });
    }

    // Redirects that name the server are rewritten to the pages.dev address, so visitors never leave it.
    const out = new Response(response.body, response);
    const location = out.headers.get("Location");
    if (location && location.startsWith(origin)) out.headers.set("Location", incoming.origin + location.slice(origin.length));
    return out;
  },
};

export default worker;
