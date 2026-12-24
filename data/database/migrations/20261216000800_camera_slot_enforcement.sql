-- Each event has its own camera allowance, determined by the studio's plan.
-- Lock the studio before the event, matching the legacy pairing transaction.
create index paired_devices_event_slots_idx on public.paired_devices (event_id, sync_expires_at) where status = 'paired';
create index event_photos_device_count_idx on public.event_photos (device_id) where device_id is not null;
create index event_photos_thumb_key_idx on public.event_photos (event_id, thumb_r2_key);
create index event_photos_full_key_idx on public.event_photos (event_id, full_res_r2_key);
create index person_clusters_avatar_key_idx on public.person_clusters (event_id, avatar_r2_key) where avatar_r2_key is not null;
create or replace function public.create_camera_sync(
  p_tenant_id uuid, p_event_id uuid, p_max_cameras int,
  p_brand text, p_model text, p_connection text, p_label text,
  p_sync_code text, p_device_code text, p_ftp_username text, p_password_hash text, p_password_encrypted text
) returns public.paired_devices
language plpgsql volatile security definer set search_path = public as $$
declare
  v_live int;
  v_tenant tenants;
  v_row paired_devices;
begin
  select * into v_tenant from tenants where id = p_tenant_id for update;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  if not tenant_can_write(p_tenant_id) or v_tenant.uploads_locked then
    raise exception 'STUDIO_BLOCKED';
  end if;
  perform 1 from live_events where id = p_event_id and tenant_id = p_tenant_id for update;
  if not found then
    raise exception 'EVENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not live_event_is_public(p_event_id) then raise exception 'EVENT_CLOSED'; end if;
  update paired_devices set status = 'expired', access_token_hash = null
    where event_id = p_event_id and status = 'paired' and sync_expires_at <= now();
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

