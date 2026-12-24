import { timingSafeEqual } from "node:crypto";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { one } from "@/backend/database/query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const started = Date.now();
// Not available on Cloudflare Workers: there the endpoint still answers (and refuses without a token) instead of failing to load.
const loop = (() => {
  try {
    const h = monitorEventLoopDelay({ resolution: 20 });
    h.enable();
    return h;
  } catch {
    return null;
  }
})();

/**
 * Metrics for monitoring (Prometheus text format), e.g. scraped by Grafana Cloud's free tier or Prometheus.
 *   GET /api/metrics   Authorization: Bearer $METRICS_TOKEN
 * Hidden (404) unless METRICS_TOKEN is set. Process figures are per instance; business figures are platform-wide.
 */
export async function GET(req: Request) {
  const token = process.env.METRICS_TOKEN;
  if (!token) return new Response("Not found", { status: 404 });
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${token}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return new Response("unauthorized", { status: 401 });

  const lines: string[] = [];
  const metric = (name: string, help: string, type: "gauge" | "counter", values: [Record<string, string> | null, number][]) => {
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
    for (const [labels, v] of values) {
      const l = labels ? `{${Object.entries(labels).map(([k, x]) => `${k}="${x.replace(/["\\n]/g, "_")}"`).join(",")}}` : "";
      lines.push(`${name}${l} ${Number.isFinite(v) ? v : 0}`);
    }
  };

  const mem = process.memoryUsage();
  metric("shothut_up", "1 when this instance is serving", "gauge", [[null, 1]]);
  metric("shothut_uptime_seconds", "Seconds since this instance started", "gauge", [[null, (Date.now() - started) / 1000]]);
  metric("shothut_memory_bytes", "Process memory", "gauge", [[{ kind: "rss" }, mem.rss], [{ kind: "heap_used" }, mem.heapUsed]]);
  metric("shothut_event_loop_delay_seconds", "Event loop delay (p99) since the last scrape; high values mean the instance is overloaded", "gauge", [[null, loop ? loop.percentile(99) / 1e9 : 0]]);
  loop?.reset();

  const t = Date.now();
  try {
    const r = await one<{
      by_status: Record<string, number> | null; stored: number; queue: number; failed: number; reserved: number; events_live: number;
    }>(
      `select (select jsonb_object_agg(status, n) from (select status::text, count(*)::int n from public.tenants group by status) s) as by_status,
              (select coalesce(sum(storage_used_bytes), 0)::float8 from public.tenants) as stored,
              (select count(*)::int from public.event_photos where index_status in ('pending', 'processing')) as queue,
              (select count(*)::int from public.event_photos where index_status = 'failed') as failed,
              (select count(*)::int from public.upload_reservations) as reserved,
              (select count(*)::int from public.live_events where status = 'active') as events_live`,
    );
    metric("shothut_db_up", "1 when the database answered", "gauge", [[null, 1]]);
    metric("shothut_db_latency_seconds", "Time for the metrics query", "gauge", [[null, (Date.now() - t) / 1000]]);
    metric("shothut_studios", "Studios by status", "gauge", Object.entries(r?.by_status ?? {}).map(([status, n]) => [{ status }, n]));
    metric("shothut_storage_used_bytes", "Bytes stored by all studios (what the storage bill is based on)", "gauge", [[null, r?.stored ?? 0]]);
    metric("shothut_index_queue", "Photos waiting for face/EXIF indexing", "gauge", [[null, r?.queue ?? 0]]);
    metric("shothut_index_failed", "Photos whose indexing failed", "gauge", [[null, r?.failed ?? 0]]);
    metric("shothut_uploads_in_progress", "Direct uploads started but not yet recorded", "gauge", [[null, r?.reserved ?? 0]]);
    metric("shothut_events_live", "Live events that are open now", "gauge", [[null, r?.events_live ?? 0]]);
  } catch {
    metric("shothut_db_up", "1 when the database answered", "gauge", [[null, 0]]);
  }
  return new Response(lines.join("\n") + "\n", { headers: { "Content-Type": "text/plain; version=0.0.4", "Cache-Control": "no-store" } });
}
