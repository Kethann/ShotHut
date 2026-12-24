-- Manual uploads ask the studio "Sort with AI?". "Upload as they are" marks photos 'skipped': the indexer
-- (which claims only 'pending') never scans them for faces or quality. "Sort with AI" later moves them
-- back to 'pending'.
alter table public.event_photos drop constraint if exists event_photos_index_status_check;
alter table public.event_photos
  add constraint event_photos_index_status_check
  check (index_status in ('pending', 'processing', 'done', 'failed', 'skipped'));
