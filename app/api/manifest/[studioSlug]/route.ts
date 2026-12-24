import { brandBySlug } from "@/backend/auth/tenant-host";

export const runtime = "nodejs";

const PLATFORM = { name: "ShotHut", color: "#9A48C8", logo: null as string | null };
const BACKGROUND = "#0e0c0a";

/** Only the guest pages a studio app may open on launch (never studio or admin pages). */
function safeStart(raw: string | null): string {
  if (!raw) return "/";
  return /^\/(gallery\/[a-z0-9-]{3,80}|v\/[0-9a-f-]{36}|scan)$/.test(raw) ? raw : "/";
}

/**
 * Per-studio web app manifest: the studio's name, colour and icon, so "Add to Home Screen"
 * installs the studio's own app. `/api/manifest/app` is the platform's own manifest.
 *   ?start=/gallery/<slug>  opens that event's gallery on launch (one install per event).
 */
export async function GET(req: Request, ctx: { params: Promise<{ studioSlug: string }> }) {
  const { studioSlug } = await ctx.params;
  const brand = studioSlug === "app" ? null : await brandBySlug(studioSlug).catch(() => null);
  if (studioSlug !== "app" && !brand) return new Response("Not found", { status: 404 });

  const name = brand?.branding.portal_title || brand?.name || PLATFORM.name;
  const color = brand?.branding.primary_color || PLATFORM.color;
  const start = safeStart(new URL(req.url).searchParams.get("start"));
  const icon = (size: number) => `/api/manifest/${studioSlug}/icon?size=${size}`;
  const logo = brand?.branding.logo_url ?? PLATFORM.logo;

  const manifest = {
    id: start,
    name,
    short_name: name.length > 12 ? (brand?.name ?? name).slice(0, 12) : name,
    description: brand ? `Photos and AR albums by ${brand.name}` : "Scan a printed photo and watch it come alive.",
    start_url: start,
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: BACKGROUND,
    theme_color: color,
    icons: [
      { src: icon(192), sizes: "192x192", type: "image/png", purpose: "any" },
      { src: icon(512), sizes: "512x512", type: "image/png", purpose: "any" },
      { src: icon(512), sizes: "512x512", type: "image/png", purpose: "maskable" },
      ...(logo ? [{ src: logo, sizes: "any", purpose: "any" }] : []),
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=300, stale-while-revalidate=3600" },
  });
}
