import "server-only";
import { one } from "@/backend/database/query";

/**
 * Fixed-window rate limiter shared by every app instance (counters live in Postgres:
 * public.hit_rate_limit). If the database can't be reached it falls back to this process's
 * memory, so a limiter outage never takes the feature down.
 */
const g = globalThis as { __rl?: Map<string, { n: number; reset: number }> };

function memoryLimit(key: string, max: number, windowMs: number): boolean {
  const m = (g.__rl ??= new Map());
  const now = Date.now();
  const cur = m.get(key);
  if (!cur || cur.reset <= now) {
    if (m.size > 50_000) for (const [k, v] of m) if (v.reset <= now) m.delete(k);
    m.set(key, { n: 1, reset: now + windowMs });
    return true;
  }
  cur.n++;
  return cur.n <= max;
}

/** true = allowed. `key` should name the action and the caller, e.g. `selfie:<ip>`. */
export async function rateLimit(key: string, max: number, windowMs: number): Promise<boolean> {
  try {
    const r = await one<{ ok: boolean }>("select public.hit_rate_limit($1, $2, $3) as ok", [key.slice(0, 200), max, windowMs]);
    return r?.ok ?? true;
  } catch (e) {
    console.error("[rate-limit] falling back to memory:", e instanceof Error ? e.message : e);
    return memoryLimit(key, max, windowMs);
  }
}

/**
 * Best-effort client IP behind a proxy / load balancer (first X-Forwarded-For hop).
 * Behind Cloudflare (TRUST_CLOUDFLARE=1, only when the app can't be reached except through Cloudflare) the
 * visitor address Cloudflare verified is used instead, since a visitor can write anything into X-Forwarded-For.
 */
export function clientIp(req: Request): string {
  if (process.env.TRUST_CLOUDFLARE === "1") {
    const cf = req.headers.get("cf-connecting-ip")?.trim();
    if (cf) return cf;
  }
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}
