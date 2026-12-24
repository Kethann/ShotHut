import { one } from "@/backend/database/query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const started = Date.now();

/**
 * Health check for load balancers, Docker and uptime monitors.
 *   GET /api/health?live=1 → process is up (no dependencies; for liveness probes)
 *   GET /api/health        → database reachable (readiness); 503 when it isn't
 */
export async function GET(req: Request) {
  const base = { version: process.env.APP_VERSION ?? "dev", uptime_s: Math.round((Date.now() - started) / 1000) };
  if (new URL(req.url).searchParams.has("live")) return Response.json({ ok: true, ...base }, { headers: { "Cache-Control": "no-store" } });
  const t = Date.now();
  try {
    const r = await one<{ pending: number }>("select count(*)::int as pending from public.event_photos where index_status = 'pending'");
    return Response.json({ ok: true, ...base, db_ms: Date.now() - t, index_queue: r?.pending ?? 0 }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, ...base, db: "unreachable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
