import "server-only";
import { one, q } from "@/backend/database/query";
import { storage } from "@/backend/storage/storage";

/**
 * Direct uploads (browser → storage) are noted when they start and cleared once the app records the file.
 * A file that was never recorded (tab closed, quota reached at the last moment) would otherwise stay in storage,
 * counted against no studio but still on the storage bill. The daily job removes those after a day.
 */
export async function reserveUpload(tenantId: string, key: string, bytes: number): Promise<void> {
  await one(
    "insert into public.upload_reservations (r2_key, tenant_id, bytes) values ($1, $2, $3) on conflict (r2_key) do update set created_at = now()",
    [key, tenantId, bytes],
  );
}

export async function clearUploadReservation(key: string): Promise<void> {
  await one("delete from public.upload_reservations where r2_key = $1", [key]);
}

/** Removes files from uploads started over a day ago that never became part of an album. Returns how many. */
export async function sweepAbandonedUploads(limit = 500): Promise<number> {
  const stale = await q<{ r2_key: string; recorded: boolean }>(
    `select r.r2_key, exists (select 1 from public.media_assets m where m.r2_key = r.r2_key) as recorded
       from public.upload_reservations r
      where r.created_at < now() - interval '1 day'
      order by r.created_at
      limit $1`,
    [limit],
  );
  if (!stale.length) return 0;
  const store = await storage();
  let removed = 0;
  const done: string[] = [];
  for (const r of stale) {
    if (!r.recorded) {
      // Storage first, then the note: if the delete fails, the note stays and tomorrow's run tries again.
      const ok = await store.deleteObject(r.r2_key).then(() => true, () => false);
      if (!ok) continue;
      removed++;
    }
    done.push(r.r2_key);
  }
  if (done.length) await one("delete from public.upload_reservations where r2_key = any($1::text[])", [done]);
  return removed;
}
