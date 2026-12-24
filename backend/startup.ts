import { indexerEnabled, kickIndexer } from "@/backend/photo-ai/indexer";

if (indexerEnabled()) {
  // Pick up anything queued while the server was down, then poll the shared Postgres queue.
  // Uploads on the same process wake it at once; dedicated indexer workers rely on this poll.
  const every = Math.max(1_000, Number(process.env.PHOTO_INDEXER_POLL_MS ?? 5_000));
  setTimeout(kickIndexer, 3_000);
  setInterval(kickIndexer, every).unref();
}
