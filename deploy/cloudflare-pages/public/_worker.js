// ShotHut at shothut.pages.dev.
//
// This Pages project only gives the app its pages.dev address; the app itself runs elsewhere:
//   ORIGIN_URL + PROXY_SECRET (variable + secret) → the VPS (deploy/vps), by host name over HTTPS, e.g.
//                https://srv123456.hstgr.cloud. It runs everything, including face search and watermarking.
//   APP          (service binding, set in wrangler.toml) → the "shothut" Worker in the same account. Used on its own
//                when ORIGIN_URL isn't set, and as the stand-in while the VPS can't be reached.

const FALLBACK_BODY_LIMIT = 8 * 1024 * 1024; // requests up to this size can be retried on the Worker

const worker = {
  async fetch(request, env) {
    const origin = (env.ORIGIN_URL || "").replace(/\/$/, "");
    if (!origin || !env.PROXY_SECRET) {
      if (env.APP) return env.APP.fetch(request);
      return new Response("ShotHut is being set up.", { status: 503 });
    }

    const incoming = new URL(request.url);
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
