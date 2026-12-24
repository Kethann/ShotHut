-- Studio website, watermarked downloads and QR photo selections.

alter table public.tenants
  add column website_url text check (website_url is null or website_url ~ '^https?://[^\s]+$');

alter table public.live_events
  add column watermark_downloads boolean not null default true;

-- A guest's or studio's selection of event photos, opened by scanning a QR (/s/<code>).
create table public.photo_shares (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[a-z0-9]{8}$'),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  event_id    uuid not null references public.live_events (id) on delete cascade,
  photo_ids   uuid[] not null check (cardinality(photo_ids) between 1 and 200),
  by_studio   boolean not null default false,
  created_at  timestamptz not null default now()
);
create index photo_shares_event_idx on public.photo_shares (event_id);

-- Server-only table: no anon/authenticated access through PostgREST.
alter table public.photo_shares enable row level security;
create policy photo_shares_studio_read on public.photo_shares for select to authenticated
  using (public.is_super_admin() or tenant_id = public.auth_tenant_id());
revoke all on public.photo_shares from anon;

-- ---------- Download tracking ----------
alter table public.event_photos add column download_count int not null default 0;
alter table public.live_events  add column total_downloads int not null default 0;

create table public.photo_downloads (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  event_id     uuid not null references public.live_events (id) on delete cascade,
  photo_id     uuid references public.event_photos (id) on delete set null,  -- null for ZIPs
  share_code   text,
  kind         text not null check (kind in ('photo', 'zip')),
  photo_count  int not null default 1 check (photo_count > 0),
  created_at   timestamptz not null default now()
);
create index photo_downloads_event_idx on public.photo_downloads (event_id, created_at desc);
create index photo_downloads_tenant_idx on public.photo_downloads (tenant_id, created_at desc);
alter table public.photo_downloads enable row level security;
create policy photo_downloads_studio_read on public.photo_downloads for select to authenticated
  using (public.is_super_admin() or tenant_id = public.auth_tenant_id());
revoke all on public.photo_downloads from anon;

-- One history row per download action; per-photo and per-event counters updated atomically.
create function public.record_photo_download(p_event_id uuid, p_photo_ids uuid[], p_kind text, p_share_code text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid;
  v_n      int;
begin
  select tenant_id into v_tenant from live_events where id = p_event_id;
  if not found then return; end if;
  update event_photos set download_count = download_count + 1 where event_id = p_event_id and id = any(p_photo_ids);
  get diagnostics v_n = row_count;
  if v_n = 0 then return; end if;
  update live_events set total_downloads = total_downloads + v_n where id = p_event_id;
  insert into photo_downloads (tenant_id, event_id, photo_id, share_code, kind, photo_count)
  values (v_tenant, p_event_id, case when p_kind = 'photo' then p_photo_ids[1] end, p_share_code, p_kind, v_n);
end $$;
revoke all on function public.record_photo_download(uuid, uuid[], text, text) from public, anon, authenticated;
grant execute on function public.record_photo_download(uuid, uuid[], text, text) to service_role;
