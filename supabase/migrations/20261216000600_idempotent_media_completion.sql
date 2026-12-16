-- Retrying a completed upload must not duplicate quota usage or lose its stored file.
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
  -- The tenant lock serializes simultaneous completion requests for the same object.
  -- Return the original asset before quota/lock checks: a retry is not a new upload.
  select * into v_asset from media_assets where r2_key = p_r2_key;
  if found then
    if v_asset.tenant_id <> p_tenant_id or v_asset.project_id <> p_project_id or v_asset.asset_type <> p_asset_type then
      raise exception 'ASSET_MISMATCH' using errcode = '42501';
    end if;
    return v_asset;
  end if;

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
