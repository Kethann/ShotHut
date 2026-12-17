-- Album uploads go straight from the browser to storage, then the app records them. If the browser closes in
-- between, the file would sit in storage uncounted and unbilled. Each upload is noted here when it starts and
-- cleared when it is recorded; the daily job removes files that were never recorded (lib/upload-reservations.ts).
create table if not exists public.upload_reservations (
  r2_key     text primary key,
  tenant_id  uuid not null references public.tenants (id) on delete cascade,
  bytes      bigint not null check (bytes > 0),
  created_at timestamptz not null default now()
);
create index if not exists upload_reservations_created_idx on public.upload_reservations (created_at);

alter table public.upload_reservations enable row level security;
revoke all on public.upload_reservations from anon, authenticated;
