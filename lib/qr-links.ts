/**
 * Every QR ShotHut prints or shows, whichever host made it (our domain, a studio's subdomain or the studio's
 * own domain). A scan always opens the page on the site or app doing the scanning, so one QR works in both.
 * Anything that isn't one of ours is refused, never followed.
 */
const OUR_QR: RegExp[] = [
  /^\/v\/[0-9a-f-]{36}$/i, // AR album
  /^\/gallery\/[a-z0-9-]{3,80}$/, // live event gallery
  /^\/e\/[a-z0-9-]{3,80}$/, // short event link
  /^\/s\/[a-z0-9]{8}$/, // photos picked for one guest
  /^\/s\/[a-z0-9-]{3,48}\/e\/[a-z0-9-]{3,80}$/, // studio-scoped event link
  /^\/d\/[0-9a-f-]{36}$/i, // one photo
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ourQrPath(raw: string): string | null {
  const text = raw.trim();
  if (UUID.test(text)) return `/v/${text}`; // bare album id, on early printed albums
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const path = u.pathname.replace(/\/+$/, "");
  if (!OUR_QR.some((re) => re.test(path))) return null;
  // A gallery link can point straight at one photo.
  const photo = u.searchParams.get("p");
  return path.startsWith("/gallery/") && photo && UUID.test(photo) ? `${path}?p=${photo}` : path;
}
