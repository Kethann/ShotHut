-- =====================================================================
-- Real-time camera-to-cloud live photo sharing + manual upload lock
-- Shares the tenant's storage quota with AR albums.
-- =====================================================================

-- ---------- Manual "lock new uploads" (published albums stay live) ----------
alter table public.tenants add column uploads_locked boolean not null default false;

create or replace function public.tenant_can_write(p_tenant_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tenants t
    where t.id = p_tenant_id
      and t.status = 'active'
      and not t.uploads_locked
      and t.subscription_end > now()
      and t.storage_used_bytes < t.storage_limit_bytes)
$$;

-- Re-declare the album commit RPC with the manual lock check.
create or replace function public.commit_uploaded_media_asset(
  p_tenant_id          uuid,
  p_project_id         uuid,
  p_asset_type         public.asset_type,
  p_r2_key             text,
  p_public_url         text,
  p_file_size_bytes    bigint,
  p_target_index       int default null,
  p_vit_embedding      float4[] default null,
  p_trackability_score int default null
) returns public.media_assets
language plpgsql security definer set search_path = public as $$
declare
  v_tenant public.tenants%rowtype;
  v_asset  public.media_assets%rowtype;
  v_used   bigint;
begin
  if p_file_size_bytes is null or p_file_size_bytes <= 0 then
    raise exception 'INVALID_SIZE' using errcode = '22023';
  end if;
  if p_r2_key not like 'tenants/' || p_tenant_id::text || '/projects/' || p_project_id::text || '/%' then
    raise exception 'KEY_OUTSIDE_TENANT_FOLDER' using errcode = '42501';
  end if;

  select * into v_tenant from tenants where id = p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_tenant.status = 'suspended' or v_tenant.uploads_locked or v_tenant.subscription_end <= now() then
    raise exception 'TENANT_LOCKED' using errcode = '42501';
  end if;

  perform 1 from projects where id = p_project_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND' using errcode = 'P0002'; end if;

  v_used := v_tenant.storage_used_bytes + p_file_size_bytes;
  if v_used > v_tenant.storage_limit_bytes then
    raise exception 'QUOTA_EXCEEDED' using errcode = '53400';
  end if;

  insert into media_assets (tenant_id, project_id, target_index, asset_type, r2_key, public_url,
    file_size_bytes, vit_embedding, trackability_score)
  values (p_tenant_id, p_project_id, p_target_index, p_asset_type, p_r2_key, p_public_url,
    p_file_size_bytes, p_vit_embedding, p_trackability_score)
  returning * into v_asset;

  update tenants set
    storage_used_bytes = v_used,
    status = public.derive_tenant_status(status, v_used, storage_limit_bytes, subscription_end)
  where id = p_tenant_id;

  update projects set total_size_bytes = total_size_bytes + p_file_size_bytes where id = p_project_id;
  return v_asset;
end $$;
revoke all on function public.commit_uploaded_media_asset(uuid, uuid, public.asset_type, text, text, bigint, int, float4[], int) from public, anon, authenticated;
grant execute on function public.commit_uploaded_media_asset(uuid, uuid, public.asset_type, text, text, bigint, int, float4[], int) to service_role;

-- ---------- Enums ----------
create type public.live_event_status as enum ('active', 'paused', 'expired');
create type public.device_status as enum ('pending', 'paired', 'revoked', 'expired');

-- ---------- live_events ----------
create table public.live_events (
  id                       uuid primary key default gen_random_uuid(),
  tenant_id                uuid not null references public.tenants (id) on delete cascade,
  title                    text not null check (length(title) between 1 and 160),
  event_slug               text not null unique check (event_slug ~ '^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])$'),
  couple_names             text,
  event_date               date,
  venue_name               text,
  status                   public.live_event_status not null default 'active',
  expires_at               timestamptz,                 -- NULL = Lifetime
  ftp_username             text not null unique,
  ftp_password_hash        text not null,
  ftp_password_encrypted   text not null,               -- AES-256-GCM, shown to the studio only
  allow_full_res_download  boolean not null default true,
  watermark_enabled        boolean not null default false,
  total_photos             int not null default 0,
  total_size_bytes         bigint not null default 0 check (total_size_bytes >= 0),
  total_guest_views        bigint not null default 0,
  created_at               timestamptz not null default now()
);
create index live_events_tenant_idx on public.live_events (tenant_id, created_at desc);

-- ---------- paired_devices (OAuth 2.0 Device Authorization Grant, RFC 8628) ----------
create table public.paired_devices (
  id                 uuid primary key default gen_random_uuid(),
  device_code        text not null unique,
  user_code          text not null check (user_code ~ '^[0-9]{6}$'),
  tenant_id          uuid references public.tenants (id) on delete cascade,
  event_id           uuid references public.live_events (id) on delete cascade,
  camera_label       text,
  status             public.device_status not null default 'pending',
  access_token_hash  text unique,
  code_expires_at    timestamptz not null default now() + interval '15 minutes',
  last_upload_at     timestamptz,
  last_seen_at       timestamptz,
  created_at         timestamptz not null default now()
);
-- A 6-digit code is unique among codes still waiting to be paired.
create unique index paired_devices_pending_code_idx on public.paired_devices (user_code) where status = 'pending';
create index paired_devices_event_idx on public.paired_devices (event_id);

-- ---------- event_photos ----------
create table public.event_photos (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  event_id           uuid not null references public.live_events (id) on delete cascade,
  device_id          uuid references public.paired_devices (id) on delete set null,
  file_hash          text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  original_filename  text,
  full_res_r2_key    text not null,
  full_res_url       text not null,
  full_res_bytes     bigint not null check (full_res_bytes > 0),
  thumb_r2_key       text not null,
  thumb_url          text not null,
  thumb_bytes        bigint not null check (thumb_bytes > 0),
  width              int not null,
  height             int not null,
  captured_at        timestamptz not null default now(),
  unique (event_id, file_hash)
);
create index event_photos_feed_idx on public.event_photos (event_id, captured_at desc, id desc);

-- ---------- Guest-visible check ----------
create function public.live_event_is_public(p_event_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.live_events e join public.tenants t on t.id = e.tenant_id
    where e.id = p_event_id and e.status = 'active' and t.status <> 'suspended'
      and (e.expires_at is null or e.expires_at > now()))
$$;

-- ---------- RLS ----------
alter table public.live_events    enable row level security;
alter table public.paired_devices enable row level security;
alter table public.event_photos   enable row level security;

create policy live_events_tenant_all on public.live_events for all to authenticated
  using (public.is_super_admin() or tenant_id = public.auth_tenant_id())
  with check (public.is_super_admin() or (tenant_id = public.auth_tenant_id() and public.tenant_can_write(tenant_id)));
create policy live_events_public_read on public.live_events for select to anon
  using (public.live_event_is_public(id));

create policy devices_tenant_all on public.paired_devices for all to authenticated
  using (public.is_super_admin() or tenant_id = public.auth_tenant_id())
  with check (public.is_super_admin() or tenant_id = public.auth_tenant_id());

create policy photos_tenant_read on public.event_photos for select to authenticated
  using (public.is_super_admin() or tenant_id = public.auth_tenant_id());
create policy photos_public_read on public.event_photos for select to anon
  using (public.live_event_is_public(event_id));

-- Guests may never see FTP credentials, even through the public API.
revoke all on public.live_events from anon;
grant select (id, tenant_id, title, event_slug, couple_names, event_date, venue_name, status, expires_at,
              allow_full_res_download, total_photos, created_at) on public.live_events to anon;
revoke all on public.paired_devices from anon;
revoke all on public.event_photos from anon;
grant select (id, event_id, thumb_url, full_res_url, width, height, captured_at) on public.event_photos to anon;

-- ---------- Realtime (Supabase only; skipped where the publication doesn't exist) ----------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.event_photos;
  end if;
end $$;

-- ---------- Atomic commit of an ingested photo (dedup + quota) ----------
create function public.commit_live_event_photo(
  p_tenant_id         uuid,
  p_event_id          uuid,
  p_device_id         uuid,
  p_photo_id          uuid,
  p_file_hash         text,
  p_original_filename text,
  p_full_res_r2_key   text,
  p_full_res_url      text,
  p_full_res_bytes    bigint,
  p_thumb_r2_key      text,
  p_thumb_url         text,
  p_thumb_bytes       bigint,
  p_width             int,
  p_height            int
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant public.tenants%rowtype;
  v_event  public.live_events%rowtype;
  v_photo  public.event_photos%rowtype;
  v_bytes  bigint := coalesce(p_full_res_bytes, 0) + coalesce(p_thumb_bytes, 0);
  v_used   bigint;
begin
  if p_full_res_r2_key not like 'tenants/' || p_tenant_id::text || '/events/' || p_event_id::text || '/%'
     or p_thumb_r2_key not like 'tenants/' || p_tenant_id::text || '/events/' || p_event_id::text || '/%' then
    raise exception 'KEY_OUTSIDE_TENANT_FOLDER' using errcode = '42501';
  end if;

  select * into v_tenant from tenants where id = p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode = 'P0002'; end if;

  select * into v_event from live_events where id = p_event_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'EVENT_NOT_FOUND' using errcode = 'P0002'; end if;

  -- Duplicate (camera retry after a Wi-Fi blip): return the existing photo, charge nothing.
  select * into v_photo from event_photos where event_id = p_event_id and file_hash = p_file_hash;
  if found then return jsonb_build_object('duplicate', true, 'photo', to_jsonb(v_photo)); end if;

  if v_tenant.status = 'suspended' or v_tenant.uploads_locked or v_tenant.subscription_end <= now() then
    raise exception 'TENANT_LOCKED' using errcode = '42501';
  end if;
  if v_event.status <> 'active' or (v_event.expires_at is not null and v_event.expires_at <= now()) then
    raise exception 'EVENT_NOT_ACTIVE' using errcode = '42501';
  end if;

  v_used := v_tenant.storage_used_bytes + v_bytes;
  if v_used > v_tenant.storage_limit_bytes then
    raise exception 'QUOTA_EXCEEDED' using errcode = '53400';
  end if;

  insert into event_photos (id, tenant_id, event_id, device_id, file_hash, original_filename,
    full_res_r2_key, full_res_url, full_res_bytes, thumb_r2_key, thumb_url, thumb_bytes, width, height)
  values (p_photo_id, p_tenant_id, p_event_id, p_device_id, p_file_hash, p_original_filename,
    p_full_res_r2_key, p_full_res_url, p_full_res_bytes, p_thumb_r2_key, p_thumb_url, p_thumb_bytes, p_width, p_height)
  returning * into v_photo;

  update live_events set total_photos = total_photos + 1, total_size_bytes = total_size_bytes + v_bytes where id = p_event_id;
  update tenants set
    storage_used_bytes = v_used,
    status = public.derive_tenant_status(status, v_used, storage_limit_bytes, subscription_end)
  where id = p_tenant_id;
  if p_device_id is not null then
    update paired_devices set last_upload_at = now(), last_seen_at = now() where id = p_device_id;
  end if;

  return jsonb_build_object('duplicate', false, 'photo', to_jsonb(v_photo));
end $$;

-- Remove one photo and give its bytes back (returns both object keys).
create function public.delete_event_photo_and_reclaim(p_photo_id uuid, p_tenant_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_photo public.event_photos%rowtype;
  v_bytes bigint;
begin
  perform 1 from tenants where id = p_tenant_id for update;
  delete from event_photos where id = p_photo_id and tenant_id = p_tenant_id returning * into v_photo;
  if not found then raise exception 'PHOTO_NOT_FOUND' using errcode = 'P0002'; end if;
  v_bytes := v_photo.full_res_bytes + v_photo.thumb_bytes;
  update live_events set total_photos = greatest(total_photos - 1, 0), total_size_bytes = greatest(total_size_bytes - v_bytes, 0)
   where id = v_photo.event_id;
  update tenants set
    storage_used_bytes = greatest(storage_used_bytes - v_bytes, 0),
    status = public.derive_tenant_status(status, greatest(storage_used_bytes - v_bytes, 0), storage_limit_bytes, subscription_end)
  where id = p_tenant_id;
  return jsonb_build_object('full', v_photo.full_res_r2_key, 'thumb', v_photo.thumb_r2_key);
end $$;

-- Deleting a whole event gives all of its bytes back.
create function public.reclaim_live_event_storage() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update tenants set
    storage_used_bytes = greatest(storage_used_bytes - old.total_size_bytes, 0),
    status = public.derive_tenant_status(status, greatest(storage_used_bytes - old.total_size_bytes, 0),
                                         storage_limit_bytes, subscription_end)
  where id = old.tenant_id;
  return old;
end $$;
create trigger live_events_reclaim_storage after delete on public.live_events
  for each row execute function public.reclaim_live_event_storage();

create function public.increment_event_views(p_event_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.live_events set total_guest_views = total_guest_views + 1 where id = p_event_id;
$$;

revoke all on function public.commit_live_event_photo(uuid, uuid, uuid, uuid, text, text, text, text, bigint, text, text, bigint, int, int) from public, anon, authenticated;
revoke all on function public.delete_event_photo_and_reclaim(uuid, uuid) from public, anon, authenticated;
revoke all on function public.increment_event_views(uuid) from public, anon, authenticated;
grant execute on function public.commit_live_event_photo(uuid, uuid, uuid, uuid, text, text, text, text, bigint, text, text, bigint, int, int) to service_role;
grant execute on function public.delete_event_photo_and_reclaim(uuid, uuid) to service_role;
grant execute on function public.increment_event_views(uuid) to service_role;
