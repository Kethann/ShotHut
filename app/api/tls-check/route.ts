import { resolveHostBrand } from "@/backend/auth/tenant-host";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Caddy on-demand TLS "ask" endpoint: a certificate is issued only for the platform's own
 * domain and for studio subdomains / custom domains that really exist — never for random hosts.
 *   GET /api/tls-check?domain=albums.royalframes.in → 200 | 404
 */
export async function GET(req: Request) {
  const domain = (new URL(req.url).searchParams.get("domain") ?? "").trim().toLowerCase();
  if (!/^[a-z0-9.-]{1,253}$/.test(domain)) return new Response("bad domain", { status: 400 });
  const root = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "").toLowerCase();
  if (root && (domain === root || domain === `www.${root}`)) return new Response("ok");
  const brand = await resolveHostBrand(domain).catch(() => null);
  return brand ? new Response("ok") : new Response("unknown domain", { status: 404 });
}
