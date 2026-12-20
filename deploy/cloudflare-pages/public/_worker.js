// ShotHut at shothut.pages.dev.
//
// This Pages project only gives the app its pages.dev address; the app itself runs elsewhere:
//   APP          (service binding, set in wrangler.toml) → the "shothut" Worker in the same account. Requests go
//                to it directly inside Cloudflare, with the pages.dev address kept as the host.
//   ORIGIN_URL   (variable) → used when there is no binding: a server such as the VPS, by host name,
//                e.g. http://srv123456.hstgr.cloud (Cloudflare refuses bare IP addresses and port 3000).
export default {
  async fetch(request, env) {
    if (env.APP) return env.APP.fetch(request);

    const origin = (env.ORIGIN_URL || "").replace(/\/$/, "");
    if (!origin) return new Response("ShotHut is being set up.", { status: 503 });

    const incoming = new URL(request.url);
    const target = new URL(incoming.pathname + incoming.search, origin);
    const headers = new Headers(request.headers);
    // The app builds its links from these, so they point at the pages.dev address, not at the server.
    headers.set("X-Forwarded-Host", incoming.host);
    headers.set("X-Forwarded-Proto", "https");
    const ip = request.headers.get("CF-Connecting-IP");
    if (ip) headers.set("X-Forwarded-For", ip);

    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    let response;
    try {
      response = await fetch(target, { method: request.method, headers, body: hasBody ? request.body : undefined, redirect: "manual" });
    } catch {
      return new Response("ShotHut is starting up. Please try again in a minute.", { status: 502, headers: { "Retry-After": "30" } });
    }
    // Redirects that name the server are rewritten to the pages.dev address, so visitors never leave it.
    const out = new Response(response.body, response);
    const location = out.headers.get("Location");
    if (location && location.startsWith(origin)) out.headers.set("Location", incoming.origin + location.slice(origin.length));
    return out;
  },
};
