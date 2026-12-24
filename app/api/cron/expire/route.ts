import { cronGuard } from "@/backend/auth/cron-auth";
import { one } from "@/backend/database/query";
import { sweepAbandonedUploads } from "@/backend/storage/upload-reservations";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Daily: mark lapsed plans expired (published albums stay live) and delete error reports
 * older than 90 days (privacy policy) and finished rate-limit windows, and remove files from album uploads that
 * were never completed (they would otherwise stay on the storage bill). Authorization: Bearer $CRON_SECRET
 */
export async function GET(req: Request) {
  const denied = cronGuard(req);
  if (denied) return denied;
  const row = await one<{ n: number }>("select public.refresh_tenant_statuses() as n");
  const purged = await one<{ n: number }>(
    "with d as (delete from public.client_telemetry where created_at < now() - interval '90 days' returning 1) select count(*)::int as n from d",
  );
  await one("with d as (delete from public.rate_limits where window_start < now() - interval '1 day' returning 1) select count(*) from d");
  const abandoned = await sweepAbandonedUploads();
  return Response.json({ updated: row?.n ?? 0, telemetry_purged: purged?.n ?? 0, abandoned_uploads_removed: abandoned });
}
