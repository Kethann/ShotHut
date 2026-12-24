-- Camera Sync: connect a camera to a live event in one step.
--
-- Each connected camera is a paired device with its own 6-digit sync code and, for cameras with
-- built-in FTP, its own FTP login. Photos are credited to the camera that sent them (event_photos.device_id),
-- so the studio sees per-camera status and counts, and the plan's camera limit can be enforced.
--   direct_ftp    the camera uploads over Wi-Fi FTP to the bridge (workers/ftp-bridge.ts)
--   phone_bridge  a phone or laptop sends photos (from a card reader, the camera's own app, or a USB import)
-- A sync stays active for 48 hours after it was made or after its last photo, whichever is later,
-- so it never stops in the middle of a shoot, and forgotten ones free their slot on their own.

alter table public.paired_devices
  add column camera_brand           text check (camera_brand in ('Sony', 'Canon', 'Nikon', 'Fujifilm', 'Panasonic', 'Other')),
  add column camera_model           text check (char_length(camera_model) between 1 and 80),
  add column connection_type        text check (connection_type in ('direct_ftp', 'phone_bridge')),
  add column sync_code              text check (sync_code ~ '^[0-9]{6}$'),
  add column ftp_username           text unique check (ftp_username ~ '^[a-z0-9_]{6,40}$'),
  add column ftp_password_hash      text,
  add column ftp_password_encrypted text,           -- AES-256-GCM, shown to the studio only
  add column sync_expires_at        timestamptz,
  add constraint paired_devices_sync_complete check (
    connection_type is null
    or (sync_code is not null and sync_expires_at is not null and ftp_password_hash is not null and ftp_password_encrypted is not null
        and (connection_type <> 'direct_ftp' or ftp_username is not null))
  );

-- A sync code points to exactly one live camera.
create unique index paired_devices_live_sync_code_idx on public.paired_devices (sync_code)
  where status = 'paired' and sync_code is not null;

-- A studio's own camera bodies, saved ahead of the wedding day for one-tap connecting.
create table public.studio_cameras (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  model_id    text not null check (model_id ~ '^[a-z0-9-]{2,60}$'),
  label       text not null check (char_length(label) between 1 and 60),
  created_at  timestamptz not null default now()
);
create index studio_cameras_tenant_idx on public.studio_cameras (tenant_id, created_at);
alter table public.studio_cameras enable row level security;
create policy studio_cameras_tenant_all on public.studio_cameras for all to authenticated
  using (public.is_super_admin() or tenant_id = public.auth_tenant_id())
  with check (public.is_super_admin() or tenant_id = public.auth_tenant_id());
revoke all on public.studio_cameras from anon;

-- Ends syncs whose 48 hours have run out (their codes and slots become free again).
create function public.expire_camera_syncs(p_event_id uuid) returns void
language sql volatile security definer set search_path = public as $$
  update paired_devices set status = 'expired', access_token_hash = null
   where event_id = p_event_id and status = 'paired' and sync_expires_at is not null and sync_expires_at <= now();
$$;

-- Connects one camera, within the plan's limit of cameras live at once on one event.
-- The event row is locked, so two people connecting at the same moment can't both slip past the limit.
-- Raises CAMERA_LIMIT (P0001) when full. A duplicate sync code or FTP username raises unique_violation: retry with new ones.
create function public.create_camera_sync(
  p_tenant_id uuid, p_event_id uuid, p_max_cameras int,
  p_brand text, p_model text, p_connection text, p_label text,
  p_sync_code text, p_device_code text, p_ftp_username text, p_password_hash text, p_password_encrypted text
) returns public.paired_devices
language plpgsql volatile security definer set search_path = public as $$
declare
  v_live int;
  v_row paired_devices;
begin
  perform 1 from live_events where id = p_event_id and tenant_id = p_tenant_id for update;
  if not found then
    raise exception 'EVENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform expire_camera_syncs(p_event_id);
  select count(*) into v_live from paired_devices where event_id = p_event_id and status = 'paired';
  if v_live >= p_max_cameras then
    raise exception 'CAMERA_LIMIT' using errcode = 'P0001', detail = v_live::text;
  end if;
  insert into paired_devices (device_code, user_code, tenant_id, event_id, camera_label, status, code_expires_at,
                              camera_brand, camera_model, connection_type, sync_code, ftp_username,
                              ftp_password_hash, ftp_password_encrypted, sync_expires_at)
  values (p_device_code, p_sync_code, p_tenant_id, p_event_id, p_label, 'paired', now(),
          p_brand, p_model, p_connection, p_sync_code, case when p_connection = 'direct_ftp' then p_ftp_username end,
          p_password_hash, p_password_encrypted, now() + interval '48 hours')
  returning * into v_row;
  return v_row;
end $$;

revoke all on function public.expire_camera_syncs(uuid) from public, anon, authenticated;
revoke all on function public.create_camera_sync(uuid, uuid, int, text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.expire_camera_syncs(uuid) to service_role;
grant execute on function public.create_camera_sync(uuid, uuid, int, text, text, text, text, text, text, text, text, text) to service_role;
