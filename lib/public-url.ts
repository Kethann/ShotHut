import "server-only";
import { headers } from "next/headers";

/**
 * The base URL guests should land on for a studio: its own custom domain when set,
 * otherwise the platform URL (or the current request's origin in local mode).
 */
export async function studioPublicBase(customDomain: string | null): Promise<string> {
  if (customDomain) return `https://${customDomain}`;
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || /^\d+\.\d+\.\d+\.\d+/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * ShotHut's own home page, for the small "made with" link on studio pages. Absolute in production,
 * because "/" on a studio's own domain is that studio's login, not our site.
 */
export function platformHome(): string {
  return process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || "/";
}
