-- =====================================================================
-- AR Living Albums & Smart Print — core schema
-- Storage-quota + prepaid recharge model (zero per-album fees)
-- 1 Storage Credit = 10 GiB = 10 * 1024^3 bytes
-- =====================================================================


-- ---------- Enums ----------
create type public.user_role        as enum ('super_admin', 'creator_admin', 'creator_editor');
create type public.tenant_category  as enum ('wedding_studio', 'album_lab', 'commercial_printer');
create type public.plan_tier        as enum ('founding_common', 'core_ar', 'cinema_3d_commercial', 'spatial_360_lab');
create type public.billing_cycle    as enum ('6_months', '12_months');
create type public.tenant_status    as enum ('active', 'quota_locked', 'expired', 'suspended');
create type public.ledger_event     as enum ('initial_plan_activation', 'plan_renewal', 'storage_credit_recharge', 'admin_storage_adjustment');
create type public.payment_gateway  as enum ('razorpay', 'upi_manual', 'bank_transfer');
create type public.project_type     as enum ('wedding_album', 'commercial_print', 'vr_360_tour');
create type public.project_status   as enum ('draft', 'published', 'archived');
create type public.asset_type       as enum ('target_crop', 'video_mp4', 'vr_360_panorama', 'mind_bundle', 'vit_index');

-- ---------- Tables ----------
create table public.tenants (
  id                         uuid primary key default gen_random_uuid(),
  name                       text not null check (length(name) between 2 and 120),
  slug                       text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$'),
  custom_domain              text unique check (custom_domain is null or custom_domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  logo_url                   text,
  primary_color              text not null default '#ff4f8b' check (primary_color ~ '^#[0-9a-fA-F]{6}$'),
  whatsapp_number            text,
  instagram_handle           text,
  category                   public.tenant_category not null,
  plan_tier                  public.plan_tier not null default 'founding_common',
  billing_cycle              public.billing_cycle not null default '12_months',
  status                     public.tenant_status not null default 'active',
  subscription_start         timestamptz not null default now(),
  subscription_end           timestamptz not null,
  storage_credits_purchased  numeric(12,2) not null default 0,
  storage_limit_bytes        bigint not null default 0 check (storage_limit_bytes >= 0),
  storage_used_bytes         bigint not null default 0 check (storage_used_bytes >= 0),
  feature_flags              jsonb not null default jsonb_build_object(
                               'enable_3d_shaders', true,
                               'enable_360_webxr', true,
                               'enable_cta_analytics', true,
                               'enable_sub_clients', true),
  created_at                 timestamptz not null default now()
);
create index tenants_category_idx on public.tenants (category);
create index tenants_status_idx on public.tenants (status);

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  role        public.user_role not null default 'creator_editor',
  tenant_id   uuid references public.tenants (id) on delete set null,
  full_name   text,
  email       text,
  phone       text,
  created_at  timestamptz not null default now(),
  constraint profiles_tenant_required check (role = 'super_admin' or tenant_id is not null)
);
create index profiles_tenant_idx on public.profiles (tenant_id);

create table public.storage_and_billing_ledger (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants (id) on delete cascade,
  event_type           public.ledger_event not null,
  credits_added        numeric(12,2) not null default 0,
  storage_bytes_added  bigint not null default 0,
  amount_inr           numeric(12,2) not null default 0 check (amount_inr >= 0),
  payment_gateway      public.payment_gateway,
  external_payment_id  text unique,          -- webhook idempotency key
  notes                text,
  created_by           uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now()
);
create index ledger_tenant_idx on public.storage_and_billing_ledger (tenant_id, created_at desc);

create table public.projects (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  title              text not null check (length(title) between 1 and 160),
  sub_client_name    text,
  project_type       public.project_type not null default 'wedding_album',
  status             public.project_status not null default 'draft',
  mind_file_url      text,
  vit_embeddings_url text,
  scene_config       jsonb not null default '{"version":1,"targets":[],"ctas":[]}'::jsonb,
  total_size_bytes   bigint not null default 0 check (total_size_bytes >= 0),
  total_scans        bigint not null default 0,
  total_cta_clicks   bigint not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index projects_tenant_idx on public.projects (tenant_id, updated_at desc);

create table public.media_assets (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants (id) on delete cascade,
  project_id          uuid not null references public.projects (id) on delete cascade,
  target_index        int,
  asset_type          public.asset_type not null,
  r2_key              text not null unique,
  public_url          text not null,
  file_size_bytes     bigint not null check (file_size_bytes > 0),
  vit_embedding       float4[],
  trackability_score  int check (trackability_score between 1 and 5),
  created_at          timestamptz not null default now()
);
create index media_assets_project_idx on public.media_assets (project_id);
create index media_assets_tenant_idx on public.media_assets (tenant_id);

-- Lightweight client telemetry (WebGL / camera errors by device model)
create table public.client_telemetry (
  id          bigint generated always as identity primary key,
  project_id  uuid references public.projects (id) on delete set null,
  kind        text not null check (length(kind) <= 64),
  message     text check (length(message) <= 2000),
  device      text check (length(device) <= 300),
  meta        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index client_telemetry_created_idx on public.client_telemetry (created_at desc);

-- ---------- updated_at trigger ----------
create function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger projects_touch before update on public.projects
  for each row execute function public.touch_updated_at();

-- ---------- Auth helpers (security definer, stable) ----------
create function public.auth_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create function public.auth_tenant_id() returns uuid
language sql stable security definer set search_path = public as $$
  select tenant_id from public.profiles where id = auth.uid()
$$;

create function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'super_admin' from public.profiles where id = auth.uid()), false)
$$;

-- Tenant may create new projects/uploads only while active and in-date.
create function public.tenant_can_write(p_tenant_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tenants t
    where t.id = p_tenant_id
      and t.status = 'active'
      and t.subscription_end > now()
      and t.storage_used_bytes < t.storage_limit_bytes)
$$;

-- Status derivation shared by every RPC (never un-suspends).
create function public.derive_tenant_status(
  p_current public.tenant_status, p_used bigint, p_limit bigint, p_end timestamptz
) returns public.tenant_status language sql stable as $$
  select case
    when p_current = 'suspended' then 'suspended'::public.tenant_status
    when p_end <= now()          then 'expired'::public.tenant_status
    when p_used >= p_limit       then 'quota_locked'::public.tenant_status
    else 'active'::public.tenant_status
  end
$$;

-- Block creators from editing billing/quota columns directly (branding only).
-- SECURITY INVOKER on purpose: current_user is the calling role. Only the public API
-- roles are restricted; the server (postgres / service_role) and trusted RPCs pass.
create function public.guard_tenant_billing_columns() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon')
     or coalesce(current_setting('app.billing_bypass', true), '') = 'on'
     or public.is_super_admin() then
    return new;
  end if;
  if new.slug is distinct from old.slug
     or new.custom_domain is distinct from old.custom_domain
     or new.category is distinct from old.category
     or new.plan_tier is distinct from old.plan_tier
     or new.billing_cycle is distinct from old.billing_cycle
     or new.status is distinct from old.status
     or new.subscription_start is distinct from old.subscription_start
     or new.subscription_end is distinct from old.subscription_end
     or new.storage_credits_purchased is distinct from old.storage_credits_purchased
     or new.storage_limit_bytes is distinct from old.storage_limit_bytes
     or new.storage_used_bytes is distinct from old.storage_used_bytes
     or new.feature_flags is distinct from old.feature_flags then
    raise exception 'BILLING_FIELDS_READ_ONLY' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger tenants_guard_billing before update on public.tenants
  for each row execute function public.guard_tenant_billing_columns();

-- =====================================================================
-- ATOMIC RPCs
-- =====================================================================

-- 1) Activation / renewal / recharge / admin adjustment (idempotent on external_payment_id)
create function public.activate_or_recharge_tenant_storage(
  p_tenant_id            uuid,
  p_event_type           public.ledger_event,
  p_credits              numeric,
  p_amount_inr           numeric default 0,
  p_gateway              public.payment_gateway default null,
  p_external_payment_id  text default null,
  p_notes                text default null,
  p_created_by           uuid default null,
  p_billing_cycle        public.billing_cycle default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_bytes        bigint := round(coalesce(p_credits, 0) * 10 * 1024::numeric * 1024 * 1024);
  v_ledger_id    uuid;
  v_tenant       public.tenants%rowtype;
  v_months       int;
  v_new_end      timestamptz;
  v_new_limit    bigint;
begin
  perform set_config('app.billing_bypass', 'on', true);
  if p_event_type <> 'admin_storage_adjustment' and coalesce(p_credits, 0) < 0 then
    raise exception 'NEGATIVE_CREDITS' using errcode = '22023';
  end if;

  -- Idempotency fast-path
  if p_external_payment_id is not null then
    select id into v_ledger_id from storage_and_billing_ledger where external_payment_id = p_external_payment_id;
    if found then
      return jsonb_build_object('ledger_id', v_ledger_id, 'duplicate', true);
    end if;
  end if;

  select * into v_tenant from tenants where id = p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode = 'P0002'; end if;

  v_new_end := v_tenant.subscription_end;
  if p_event_type in ('initial_plan_activation', 'plan_renewal') then
    v_months := case coalesce(p_billing_cycle, v_tenant.billing_cycle) when '6_months' then 6 else 12 end;
    -- Renewals stack on top of remaining time; expired plans restart from today.
    v_new_end := greatest(v_tenant.subscription_end, now()) + make_interval(months => v_months);
  end if;

  v_new_limit := greatest(v_tenant.storage_limit_bytes + v_bytes, 0);

  begin
    insert into storage_and_billing_ledger (tenant_id, event_type, credits_added, storage_bytes_added,
      amount_inr, payment_gateway, external_payment_id, notes, created_by)
    values (p_tenant_id, p_event_type, coalesce(p_credits, 0), v_bytes,
      coalesce(p_amount_inr, 0), p_gateway, p_external_payment_id, p_notes, p_created_by)
    returning id into v_ledger_id;
  exception when unique_violation then
    -- Concurrent duplicate webhook: the other transaction won.
    select id into v_ledger_id from storage_and_billing_ledger where external_payment_id = p_external_payment_id;
    return jsonb_build_object('ledger_id', v_ledger_id, 'duplicate', true);
  end;

  update tenants set
    storage_limit_bytes       = v_new_limit,
    storage_credits_purchased = storage_credits_purchased
                                + case when p_event_type = 'storage_credit_recharge' then coalesce(p_credits, 0) else 0 end,
    subscription_end          = v_new_end,
    subscription_start        = case when p_event_type = 'initial_plan_activation' then now() else subscription_start end,
    billing_cycle             = coalesce(p_billing_cycle, billing_cycle),
    status                    = public.derive_tenant_status(status, storage_used_bytes, v_new_limit, v_new_end)
  where id = p_tenant_id
  returning * into v_tenant;

  return jsonb_build_object(
    'ledger_id', v_ledger_id, 'duplicate', false,
    'status', v_tenant.status,
    'storage_limit_bytes', v_tenant.storage_limit_bytes,
    'subscription_end', v_tenant.subscription_end);
end $$;

-- 2) Commit an uploaded object after the bytes are in R2 (quota enforced under row lock)
create function public.commit_uploaded_media_asset(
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
  perform set_config('app.billing_bypass', 'on', true);
  if p_file_size_bytes is null or p_file_size_bytes <= 0 then
    raise exception 'INVALID_SIZE' using errcode = '22023';
  end if;
  if p_r2_key not like 'tenants/' || p_tenant_id::text || '/projects/' || p_project_id::text || '/%' then
    raise exception 'KEY_OUTSIDE_TENANT_FOLDER' using errcode = '42501';
  end if;

  select * into v_tenant from tenants where id = p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_tenant.status = 'suspended' or v_tenant.subscription_end <= now() then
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

-- 3) Delete an asset record and give the bytes back (returns r2_key for object deletion)
create function public.delete_media_asset_and_reclaim_storage(
  p_asset_id  uuid,
  p_tenant_id uuid
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_asset public.media_assets%rowtype;
  v_used  bigint;
begin
  perform set_config('app.billing_bypass', 'on', true);
  perform 1 from tenants where id = p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode = 'P0002'; end if;

  delete from media_assets where id = p_asset_id and tenant_id = p_tenant_id returning * into v_asset;
  if not found then raise exception 'ASSET_NOT_FOUND' using errcode = 'P0002'; end if;

  update tenants set
    storage_used_bytes = greatest(storage_used_bytes - v_asset.file_size_bytes, 0),
    status = public.derive_tenant_status(status, greatest(storage_used_bytes - v_asset.file_size_bytes, 0),
                                         storage_limit_bytes, subscription_end)
  where id = p_tenant_id
  returning storage_used_bytes into v_used;

  update projects set total_size_bytes = greatest(total_size_bytes - v_asset.file_size_bytes, 0)
  where id = v_asset.project_id;

  return v_asset.r2_key;
end $$;

-- Reclaim the whole project when a project row is deleted (cascade removes assets).
create function public.reclaim_project_storage() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.billing_bypass', 'on', true);
  update tenants set
    storage_used_bytes = greatest(storage_used_bytes - old.total_size_bytes, 0),
    status = public.derive_tenant_status(status, greatest(storage_used_bytes - old.total_size_bytes, 0),
                                         storage_limit_bytes, subscription_end)
  where id = old.tenant_id;
  perform set_config('app.billing_bypass', 'off', true);
  return old;
end $$;
create trigger projects_reclaim_storage after delete on public.projects
  for each row execute function public.reclaim_project_storage();

-- Public scan / CTA counters (called by server with service role)
create function public.increment_project_counter(p_project_id uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_kind = 'scan' then
    update projects set total_scans = total_scans + 1 where id = p_project_id and status = 'published';
  elsif p_kind = 'cta' then
    update projects set total_cta_clicks = total_cta_clicks + 1 where id = p_project_id and status = 'published';
  else
    raise exception 'INVALID_COUNTER' using errcode = '22023';
  end if;
end $$;

-- Nightly: expire lapsed plans (published albums stay live; only writes lock)
create function public.refresh_tenant_statuses() returns int
language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  perform set_config('app.billing_bypass', 'on', true);
  update tenants set status = public.derive_tenant_status(status, storage_used_bytes, storage_limit_bytes, subscription_end)
  where status is distinct from public.derive_tenant_status(status, storage_used_bytes, storage_limit_bytes, subscription_end);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Billing RPCs are server-only.
revoke all on function public.activate_or_recharge_tenant_storage(uuid, public.ledger_event, numeric, numeric, public.payment_gateway, text, text, uuid, public.billing_cycle) from public, anon, authenticated;
revoke all on function public.commit_uploaded_media_asset(uuid, uuid, public.asset_type, text, text, bigint, int, float4[], int) from public, anon, authenticated;
revoke all on function public.delete_media_asset_and_reclaim_storage(uuid, uuid) from public, anon, authenticated;
revoke all on function public.increment_project_counter(uuid, text) from public, anon, authenticated;
revoke all on function public.refresh_tenant_statuses() from public, anon, authenticated;
grant execute on function public.activate_or_recharge_tenant_storage(uuid, public.ledger_event, numeric, numeric, public.payment_gateway, text, text, uuid, public.billing_cycle) to service_role;
grant execute on function public.commit_uploaded_media_asset(uuid, uuid, public.asset_type, text, text, bigint, int, float4[], int) to service_role;
grant execute on function public.delete_media_asset_and_reclaim_storage(uuid, uuid) to service_role;
grant execute on function public.increment_project_counter(uuid, text) to service_role;
grant execute on function public.refresh_tenant_statuses() to service_role;

-- =====================================================================
-- ROW-LEVEL SECURITY
-- =====================================================================
alter table public.tenants                    enable row level security;
alter table public.profiles                   enable row level security;
alter table public.storage_and_billing_ledger enable row level security;
alter table public.projects                   enable row level security;
alter table public.media_assets               enable row level security;
alter table public.client_telemetry           enable row level security;

-- tenants
create policy tenants_select on public.tenants for select to authenticated
  using (public.is_super_admin() or id = public.auth_tenant_id());
create policy tenants_update_branding on public.tenants for update to authenticated
  using (public.is_super_admin() or (id = public.auth_tenant_id() and public.auth_role() = 'creator_admin'))
  with check (public.is_super_admin() or (id = public.auth_tenant_id() and public.auth_role() = 'creator_admin'));
create policy tenants_admin_insert on public.tenants for insert to authenticated
  with check (public.is_super_admin());
create policy tenants_admin_delete on public.tenants for delete to authenticated
  using (public.is_super_admin());

-- profiles (writes happen server-side with service role)
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_super_admin()
         or (tenant_id = public.auth_tenant_id() and public.auth_role() = 'creator_admin'));

-- ledger (read-only to clients; inserts only via RPC)
create policy ledger_select on public.storage_and_billing_ledger for select to authenticated
  using (public.is_super_admin() or tenant_id = public.auth_tenant_id());

-- projects
create policy projects_select on public.projects for select to authenticated
  using (public.is_super_admin() or tenant_id = public.auth_tenant_id());
create policy projects_insert on public.projects for insert to authenticated
  with check (tenant_id = public.auth_tenant_id() and public.tenant_can_write(tenant_id));
create policy projects_update on public.projects for update to authenticated
  using (public.is_super_admin() or tenant_id = public.auth_tenant_id())
  with check (public.is_super_admin() or tenant_id = public.auth_tenant_id());
create policy projects_delete on public.projects for delete to authenticated
  using (public.is_super_admin() or (tenant_id = public.auth_tenant_id() and public.auth_role() = 'creator_admin'));

-- media_assets (read-only to clients; writes via RPC)
create policy media_select on public.media_assets for select to authenticated
  using (public.is_super_admin() or tenant_id = public.auth_tenant_id());

-- telemetry: super admin reads; inserts via server
create policy telemetry_select on public.client_telemetry for select to authenticated
  using (public.is_super_admin());

-- Public branding view for host resolution (safe columns only)
create view public.tenant_public_branding with (security_barrier = true) as
  select slug, custom_domain, name, logo_url, primary_color, whatsapp_number, instagram_handle
  from public.tenants where status <> 'suspended';
grant select on public.tenant_public_branding to anon, authenticated;
