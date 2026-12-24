// Smoke test: opens every page and main API as a guest, each studio role and the super admin,
// and fails on any server error, crash page, broken redirect or wrong access.
//   npm run build && npm start        (local mode, seeded accounts)
//   npm run smoke                     (SMOKE_URL=http://localhost:3000 by default)
const BASE = (process.env.SMOKE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const fetch = (url, options = {}) => globalThis.fetch(url, {
  ...options,
  signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
});
const CRASH = /Application error|Internal Server Error|Unhandled Runtime Error|digest:|NEXT_NOT_FOUND|This page could not be found/;

let failures = 0;
let checks = 0;
const ok = (cond, msg, extra = "") => {
  checks++;
  if (!cond) failures++;
  console.log(`${cond ? "✓" : "✗"} ${msg}${extra ? `  (${extra})` : ""}`);
};

async function login(email, password) {
  const r = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
  ok(r.ok && cookie.includes("="), `${email} signs in`, r.ok ? "" : `HTTP ${r.status}`);
  return cookie;
}

/** GET a page; expect 200 with no crash markers (or a redirect to `redirectTo`). Returns the HTML. */
async function page(path, cookie, { redirectTo, status = 200, label } = {}) {
  const t = Date.now();
  let r;
  try {
    r = await fetch(`${BASE}${path}`, { headers: cookie ? { cookie } : {}, redirect: "manual" });
  } catch (e) {
    ok(false, label ?? path, String(e));
    return "";
  }
  const ms = Date.now() - t;
  if (redirectTo) {
    const loc = r.headers.get("location") ?? "";
    ok(r.status >= 300 && r.status < 400 && loc.includes(redirectTo), label ?? `${path} → ${redirectTo}`, `HTTP ${r.status} ${loc}`);
    return "";
  }
  const body = await r.text();
  // App Router pages with a loading boundary can send headers before notFound().
  // Require Next's explicit 404 marker when the transport status is already 200.
  const streamedNotFound = status === 404 && r.status === 200 && body.includes("NEXT_HTTP_ERROR_FALLBACK;404");
  const crash = r.status === 200 ? CRASH.exec(body)?.[0] : null;
  ok(streamedNotFound || (r.status === status && !crash), label ?? path, `HTTP ${r.status}, ${ms} ms${streamedNotFound ? ", streamed not-found" : crash ? `, "${crash}"` : ""}`);
  return body;
}

async function api(path, cookie, { status = 200, method = "GET", body } = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: r.status, json, text, ok: r.status === status, headers: r.headers };
}

const ids = (html, re) => [...new Set([...html.matchAll(re)].map((m) => m[1]))];
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

// ---------- server up ----------
let ready = false;
for (let i = 0; i < 20; i++) {
  try {
    if ((await fetch(`${BASE}/api/health?live=1`, { signal: AbortSignal.timeout(2000) })).ok) {
      ready = true;
      break;
    }
  } catch {
    /* starting */
  }
  await new Promise((r) => setTimeout(r, 1000));
}
if (!ready) throw new Error(`Smoke server did not become ready at ${BASE}. Start the isolated runtime before running this check.`);
console.log(`\nSmoke test against ${BASE}\n\n— Public —`);
const health = await api("/api/health");
ok(health.ok && health.json?.ok, "health: database reachable", health.json ? `db ${health.json.db_ms} ms, index queue ${health.json.index_queue}` : `HTTP ${health.status}`);
for (const p of ["/", "/login", "/pricing", "/privacy", "/terms", "/refunds", "/contact", "/licenses", "/scan", "/camera"]) await page(p);
const lic = await api("/third-party-licenses.txt");
ok(lic.ok && lic.text.length > 1000, "third-party licence file served");
ok((await api("/.well-known/assetlinks.json")).ok, "Android app links file");
ok((await api("/.well-known/apple-app-site-association")).ok, "iOS app links file");

// ---------- guests can't get in ----------
console.log("\n— Access control (signed out) —");
await page("/studio", null, { redirectTo: "/login", label: "studio needs sign-in" });
await page("/super-admin", null, { redirectTo: "/login", label: "super admin needs sign-in" });
ok((await api("/api/upload/presign", null, { method: "POST", body: {} })).status === 401, "uploads need sign-in");
ok((await api("/api/payments/razorpay/order", null, { method: "POST", body: { kind: "addon", gb: 100 } })).status === 401, "payments need sign-in");
const badLogin = await api("/api/auth/login", null, { method: "POST", body: { email: "studio@local.test", password: "wrong-password" } });
ok(badLogin.status === 401 || badLogin.status === 400, "wrong password refused", `HTTP ${badLogin.status}`);
ok((await api("/api/cron/expire")).status >= 401, "cron jobs need the cron secret");

// ---------- studio owner ----------
console.log("\n— Studio owner (Studio Pro) —");
const studio = await login("studio@local.test", "Studio@123");
const dash = await page("/studio", studio, { label: "dashboard" });
const evList = await page("/studio/events", studio, { label: "events list" });
await page("/studio/wallet", studio, { label: "wallet" });
await page("/studio/settings", studio, { label: "settings" });
await page("/studio/projects/new", studio, { label: "new AR album" });
const eventIds = ids(evList, new RegExp(`/studio/events/(${UUID})`, "g"));
const projectIds = ids(dash, new RegExp(`/studio/projects/(${UUID})`, "g"));
ok(eventIds.length > 0, "studio has events", `${eventIds.length}`);
ok(projectIds.length > 0, "studio has AR albums", `${projectIds.length}`);
const insights = await api("/api/studio/insights", studio);
ok(insights.ok && typeof insights.json?.analysed === "number", "photo review summary loads");
for (const query of ["c=scenery&offset=1.5", "c=scenery&offset=-1", "c=scenery&offset=Infinity", "c=scenery&offset=oops", "event=invalid", "c=invalid"]) {
  const result = await api(`/api/studio/insights?${query}`, studio);
  ok(result.status === 400, `photo review rejects ${query}`, `HTTP ${result.status}`);
}
ok((await api("/api/studio/insights")).status === 401, "photo review requires sign-in");

let gallerySlug = null;
let firstEvent = null;
for (const id of eventIds.slice(0, 5)) {
  const html = await page(`/studio/events/${id}`, studio, { label: `event console ${id.slice(0, 8)}` });
  gallerySlug ??= /event_slug\\?":\\?"([a-z0-9-]+)/.exec(html)?.[1] ?? null;
  firstEvent ??= id;
  const invalidFilename = await fetch(`${BASE}/api/events/${id}/photos`, {
    method: "POST", headers: { cookie: studio, "x-filename": "%", "content-type": "image/jpeg" }, body: "invalid",
  });
  ok(invalidFilename.status === 400, "  malformed filename is rejected without a crash");
  await page(`/studio/events/${id}?show=120.5`, studio, { label: "  fractional page size doesn't crash" });
  const review = await api(`/api/studio/insights?c=scenery&event=${id}&offset=0`, studio);
  ok(review.ok && Array.isArray(review.json?.photos) && review.json.photos.every((p) => p.event_id === id), "  photo review stays within the chosen event");
  const cams = await api(`/api/events/${id}/camera-sync`, studio);
  ok(cams.ok && Array.isArray(cams.json?.cameras), `  camera sync list`, `${cams.json?.cameras?.length ?? "?"} camera(s)`);
  const ppl = await api(`/api/events/${id}/people`, studio);
  ok(ppl.ok && Array.isArray(ppl.json?.people), `  people`, `${ppl.json?.people?.length ?? "?"} people, sorted ${ppl.json?.progress?.done ?? 0}/${ppl.json?.progress?.total ?? 0}`);
  const tl = await api(`/api/events/${id}/timeline`, studio);
  ok(tl.ok, `  timeline`, `HTTP ${tl.status}`);
}
const publicProjects = [];
for (const id of projectIds.slice(0, 5)) {
  const html = await page(`/studio/projects/${id}`, studio, { label: `album builder ${id.slice(0, 8)}` });
  if (html.includes(`/v/${id}`)) publicProjects.push(id);
}
const quote = await api("/api/payments/razorpay/order", studio, { method: "POST", body: { kind: "addon", gb: 100 } });
ok(quote.ok && quote.json?.amount > 0, "storage top-up can be ordered", quote.json ? `₹${quote.json.amount / 100}` : `HTTP ${quote.status}`);
await page("/super-admin", studio, { redirectTo: "/", label: "studio can't open super admin" });

// ---------- guest gallery ----------
console.log("\n— Guest gallery —");
if (gallerySlug) {
  const g = await page(`/gallery/${gallerySlug}`, null, { label: `gallery /gallery/${gallerySlug}` });
  ok(g.includes(gallerySlug) || g.length > 5000, "  gallery renders photos page");
  await page(`/gallery/${gallerySlug}?find=me`, null, { label: "  QR link (?find=me)" });
  await page(`/e/${gallerySlug}`, null, { redirectTo: `/gallery/${gallerySlug}`, label: "  short QR link /e/… opens the gallery" });
  const evId = /"id":"([0-9a-f-]{36})"/.exec(g)?.[1] ?? firstEvent;
  const photos = await api(`/api/events/${evId}/photos`);
  ok(photos.ok && Array.isArray(photos.json?.photos), "  photo list", `${photos.json?.photos?.length ?? 0} on first page`);
  const ppl = await api(`/api/events/${evId}/people`);
  ok(ppl.ok, "  people (guest view)", `${ppl.json?.people?.length ?? "?"} people`);
  const first = photos.json?.photos?.[0];
  if (first) {
    await page(`/d/${first.id}`, null, { label: "  single-photo link" });
    const img = await fetch(first.thumb_url.startsWith("http") ? first.thumb_url : `${BASE}${first.thumb_url}`);
    ok(img.ok && (img.headers.get("content-type") ?? "").startsWith("image/"), "  thumbnail loads", img.headers.get("content-type") ?? `HTTP ${img.status}`);
    const dl = await fetch(`${BASE}/api/events/${evId}/photos/${first.id}/download`, { redirect: "manual" });
    ok([200, 302, 403].includes(dl.status), "  download link answers", `HTTP ${dl.status}`);
    const sh = await api(`/api/events/${evId}/shares`, null, { method: "POST", body: { photo_ids: [first.id] } });
    ok(sh.status === 200 || sh.status === 201, "  guest makes a share QR", sh.json?.code ?? `HTTP ${sh.status}`);
    if (sh.json?.code) await page(`/s/${sh.json.code}`, null, { label: "  share link opens" });
  }
  // live feed answers and sends a ping
  const ac = new AbortController();
  const live = await fetch(`${BASE}/api/events/${evId}/stream`, { signal: ac.signal });
  ok(live.ok && (live.headers.get("content-type") ?? "").includes("text/event-stream"), "  live feed connects");
  ac.abort();
  const self = await api(`/api/events/${evId}/selfie`, null, { method: "POST", body: {} });
  ok(self.status >= 400 && self.status < 500, "  empty selfie gets a clear error, not a crash", `HTTP ${self.status}`);
} else ok(false, "found a public gallery link on an event page");
await page("/gallery/no-such-event-xyz", null, { status: 404, label: "unknown gallery is a 404" });

// ---------- AR albums ----------
console.log("\n— AR viewer —");
for (const id of publicProjects.slice(0, 3)) {
  await page(`/v/${id}`, null, { label: `viewer /v/${id.slice(0, 8)}` });
  const m = await api(`/api/v/${id}/manifest`);
  ok(m.ok && m.json, "  album manifest", m.ok ? `${m.json.project?.scene?.targets?.length ?? 0} page(s), studio "${m.json.brand?.name ?? "?"}"` : `HTTP ${m.status}`);
}
if (!publicProjects.length) console.log("  (no published album to open)");
await page(`/v/00000000-0000-0000-0000-000000000000`, null, { status: 404, label: "unknown album is a 404" });
const malformedId = "-".repeat(36);
await page(`/v/${malformedId}`, null, { status: 404, label: "malformed album ID is a 404" });
ok((await api(`/api/v/${malformedId}/manifest`)).status === 404, "malformed manifest ID is a 404");
ok((await api(`/api/assets/${malformedId}`, studio, { method: "DELETE" })).status === 400, "malformed asset ID is rejected before deletion");
await page(`/studio/projects/${malformedId}`, studio, { status: 404, label: "malformed studio album ID is a 404" });

// ---------- other roles ----------
console.log("\n— Studio editor —");
const editor = await login("editor@local.test", "Editor@123");
await page("/studio", editor, { label: "editor dashboard" });
const eQuote = await api("/api/payments/razorpay/order", editor, { method: "POST", body: { kind: "addon", gb: 100 } });
ok(eQuote.status === 403, "editor can't make payments", `HTTP ${eQuote.status}`);

console.log("\n— Album lab (Luxury) and printer (Basic Live) —");
for (const [email, pw] of [["lab@local.test", "Lab@123"], ["print@local.test", "Print@123"]]) {
  const c = await login(email, pw);
  await page("/studio", c, { label: `  ${email} dashboard` });
  await page("/studio/events", c, { label: `  ${email} events` });
  await page("/studio/wallet", c, { label: `  ${email} wallet` });
  // other studio's event must not be visible
  if (firstEvent) {
    const r = await fetch(`${BASE}/studio/events/${firstEvent}`, { headers: { cookie: c }, redirect: "manual" });
    const html = await r.text();
    // With a loading screen the page streams, so "not found" arrives as a 200 carrying the 404 marker.
    const denied = r.status === 404 || (r.status >= 300 && r.status < 400) || (html.includes("NEXT_HTTP_ERROR_FALLBACK;404") && !html.includes(firstEvent + '","event_slug'));
    ok(denied && !/event_slug/.test(html), `  can't open another studio's event`, `HTTP ${r.status}${html.includes("NEXT_HTTP_ERROR_FALLBACK;404") ? ", not-found page" : ""}`);
  }
}

// ---------- super admin ----------
console.log("\n— Super admin —");
const admin = await login("superadmin@local.test", "Admin@123");
const adm = await page("/super-admin", admin, { label: "tenants" });
await page("/super-admin/ledger", admin, { label: "ledger" });
await page("/super-admin/tenants/new", admin, { label: "provision studio" });
for (const id of ids(adm, new RegExp(`/super-admin/tenants/(${UUID})`, "g")).slice(0, 4)) {
  await page(`/super-admin/tenants/${id}`, admin, { label: `tenant ${id.slice(0, 8)}` });
  await page(`/super-admin/tenants/${id}/customize`, admin, { label: `  branding` });
}
const slug = /\/api\/manifest\/([a-z0-9-]+)/.exec(adm)?.[1] ?? "royal-frames";
const man = await api(`/api/manifest/${slug}`);
ok(man.ok || man.status === 404, "studio app manifest answers", `HTTP ${man.status}`);

console.log(`\n${failures ? `✗ ${failures} of ${checks} checks FAILED` : `✓ All ${checks} smoke checks passed`}`);
process.exit(failures ? 1 : 0);
