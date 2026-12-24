import "server-only";
import { entitlements } from "@/shared/billing";
import { syncPlanCatalog } from "@/backend/billing/plans";
import { normaliseBranding } from "@/shared/branding";
import { one } from "@/backend/database/query";
import type { BrandingConfig } from "@/shared/types";

/**
 * Pre-login studio lookup (public-safe columns only, via tenant_public_branding).
 *   royal-frames.arliving.app → slug       albums.studioname.com → custom_domain
 *   royal-frames.localhost:3000 works locally (browsers resolve *.localhost)
 *   ?studio=<slug> works on any host
 */
export interface HostBrand {
  slug: string;
  name: string;
  branding: BrandingConfig;
}

const RESERVED = new Set(["www", "app", "api", "admin", "media", "cdn", "static"]);
const cache = new Map<string, { at: number; value: HostBrand | null }>();
const TTL_MS = 30_000;

export function rootDomain(): string {
  return (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost").toLowerCase();
}

interface Row {
  slug: string;
  name: string;
  logo_url: string | null;
  primary_color: string;
  whatsapp_number: string | null;
  branding_config: Partial<BrandingConfig> | null;
  plan_slab_id: string | null;
}

function toBrand(r: Row | null): HostBrand | null {
  if (!r) return null;
  const b = normaliseBranding(r.branding_config, r.name);
  return {
    slug: r.slug,
    name: r.name,
    branding: { ...b, logo_url: b.logo_url ?? r.logo_url, support_whatsapp: b.support_whatsapp ?? r.whatsapp_number },
  };
}

async function lookup(cacheKey: string, column: "slug" | "custom_domain", value: string): Promise<HostBrand | null> {
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const [row] = await Promise.all([
    one<Row>(
    `select b.slug, b.name, b.logo_url, b.primary_color, b.whatsapp_number, b.branding_config,
            (select t.plan_slab_id from public.tenants t where t.slug = b.slug) as plan_slab_id
       from public.tenant_public_branding b where b.${column} = $1`,
      [value],
    ),
    syncPlanCatalog(),
  ]);
  await syncPlanCatalog(row?.plan_slab_id);
  // A studio's own domain works only while its plan includes custom domains (its subdomain always works).
  const v = column === "custom_domain" && row && !entitlements(row.plan_slab_id).customDomain ? null : toBrand(row);
  cache.set(cacheKey, { at: Date.now(), value: v });
  return v;
}

export async function brandBySlug(slug: string | null | undefined): Promise<HostBrand | null> {
  if (!slug || !/^[a-z0-9-]{3,48}$/.test(slug)) return null;
  return lookup(`slug:${slug}`, "slug", slug);
}

export async function resolveHostBrand(host: string | null): Promise<HostBrand | null> {
  const h = (host ?? "").split(":")[0]!.toLowerCase();
  const root = rootDomain();
  // ShotHut's own addresses, hosting addresses included (same list as isPlatformHost in middleware.ts): no studio brand.
  if (!h || h === root || h === `www.${root}` || h === "localhost" || h === "127.0.0.1") return null;
  if (h.endsWith(".vercel.app") || h.endsWith(".pages.dev") || h.endsWith(".workers.dev")) return null;
  if (h.endsWith(`.${root}`)) {
    const sub = h.slice(0, -(root.length + 1));
    if (!sub || sub.includes(".") || RESERVED.has(sub)) return null;
    return brandBySlug(sub);
  }
  return lookup(`domain:${h}`, "custom_domain", h);
}

/** Drop cached lookups after a studio's branding changes. */
export function invalidateBrandCache(): void {
  cache.clear();
}
