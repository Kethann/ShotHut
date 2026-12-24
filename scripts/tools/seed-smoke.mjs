// Only populates the isolated review runtime, never the normal local database.
// Start that runtime once to create test accounts, then stop it before running this.
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import sharp from "sharp";

const root = path.resolve(".local-data/review-runtime/.local-data");
const database = path.join(root, "pglite");
if (!existsSync(database)) throw new Error("Start the isolated review runtime once to seed its accounts first.");
const lock = path.join(root, "pglite.lock");
if (existsSync(lock)) {
  const pid = Number(readFileSync(lock, "utf8").trim());
  if (pid) {
    let alive = true;
    try { process.kill(pid, 0); } catch (e) { if (e.code === "ESRCH") alive = false; }
    if (alive) throw new Error("Stop the isolated review server before seeding its database.");
  }
}
const pg = await PGlite.create({ dataDir: database, extensions: { vector } });
try {
  const { rows: [tenant] } = await pg.query("select id from tenants where slug = 'royal-frames'");
  if (!tenant) throw new Error("The isolated runtime has not seeded its test accounts.");
  const eventId = "11111111-2222-4333-8444-555555555555";
  await pg.query(`insert into live_events
    (id, tenant_id, title, event_slug, ftp_username, ftp_password_hash, ftp_password_encrypted, expires_at, guest_selfie_only)
    values ($1, $2, 'Review test gallery', 'review-test-gallery', 'review_fixture', 'disabled', 'disabled', now() + interval '1 year', false)
    on conflict (id) do nothing`, [eventId, tenant.id]);
  await pg.query(`insert into projects (id, tenant_id, title, expires_at)
    values ('22222222-2222-4333-8444-555555555555', $1, 'Review draft album', now() + interval '1 year')
    on conflict (id) do nothing`, [tenant.id]);
  for (let i = 1; i <= 3; i++) {
    const photoId = `33333333-2222-4333-8444-${String(i).padStart(12, "0")}`;
    const key = `tenants/${tenant.id}/events/${eventId}/originals/${photoId}.jpg`;
    const file = path.join(root, "media", key);
    const bytes = await sharp({ create: { width: 320, height: 240, channels: 3, background: { r: i * 60, g: 120, b: 180 } } }).jpeg().toBuffer();
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
    await pg.query(`insert into event_photos
      (id, tenant_id, event_id, file_hash, original_filename, full_res_r2_key, full_res_url,
       full_res_bytes, thumb_r2_key, thumb_url, thumb_bytes, width, height, index_status)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$6,$7,$8,320,240,'done') on conflict (id) do nothing`,
      [photoId, tenant.id, eventId, createHash("sha256").update(bytes).digest("hex"), `review-${i}.jpg`, key, `/api/local-media/file/${key}`, bytes.length]);
  }
  console.log("Isolated smoke fixtures ready: event, three JPEG photos and a draft album.");
} finally {
  await pg.close();
}
