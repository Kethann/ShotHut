-- Multi-year terms and custom plans.
--
-- billing_settings: one row the super admin edits. The multi-year discount for plans bought for 2 years or more, the
-- longest term on offer, and the yearly rates a custom plan is priced from (custom plans start at 2 years).
-- apply_billing_change gains p_years, so a plan bought for several years runs for all of them.

create table if not exists public.billing_settings (
  id                    boolean primary key default true check (id),
  max_years             integer not null default 5 check (max_years between 2 and 10),
  multi_year_percent    numeric(5,2) not null default 20 check (multi_year_percent between 0 and 50),
  custom_min_years      integer not null default 2 check (custom_min_years between 2 and 10),
  custom_base_inr       integer not null default 5999 check (custom_base_inr between 0 and 1000000),
  custom_per_100gb_inr  integer not null default 4499 check (custom_per_100gb_inr between 1 and 1000000),
  custom_per_camera_inr integer not null default 1500 check (custom_per_camera_inr between 0 and 1000000),
  custom_per_10_ar_inr  integer not null default 1000 check (custom_per_10_ar_inr between 0 and 1000000),
  custom_unlimited_ar_inr integer not null default 15000 check (custom_unlimited_ar_inr between 0 and 10000000),
  custom_per_login_inr  integer not null default 300 check (custom_per_login_inr between 0 and 1000000),
  updated_at            timestamptz not null default now(),
  updated_by            uuid
);
insert into public.billing_settings (id) values (true) on conflict (id) do nothing;
alter table public.billing_settings enable row level security;
revoke all on public.billing_settings from anon, authenticated;

drop function if exists public.apply_billing_change(uuid, public.ledger_event, bigint, numeric, public.payment_gateway, text, text, uuid, public.billing_cycle, text, bigint);

create function public.apply_billing_change(
  p_tenant_id            uuid,
  p_event_type           public.ledger_event,
  p_bytes                bigint,
  p_amount_inr           numeric default 0,
  p_gateway              public.payment_gateway default null,
  p_external_payment_id  text default null,
  p_notes                text default null,
  p_created_by           uuid default null,
  p_billing_cycle        public.billing_cycle default null,
  p_slab_id              text default null,
  p_keep_addon_bytes     bigint default null,
  p_years                int default 1
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_t          public.tenants%rowtype;
  v_ledger_id  uuid;
  v_months     int;
  v_plan       bigint;
  v_addon      bigint;
  v_bonus      bigint;
  v_end        timestamptz;
  v_start      timestamptz;
  v_limit      bigint;
  v_kind       text := p_event_type::text;
  v_take       bigint;
  v_from_bonus bigint;
begin
  perform set_config('app.billing_bypass', 'on', true);
  if v_kind <> 'admin_storage_adjustment' and coalesce(p_bytes, 0) < 0 then
    raise exception 'NEGATIVE_STORAGE' using errcode = '22023';
  end if;

  if p_external_payment_id is not null then
    select id into v_ledger_id from storage_and_billing_ledger where external_payment_id = p_external_payment_id;
    if found then return jsonb_build_object('ledger_id', v_ledger_id, 'duplicate', true); end if;
  end if;

  select * into v_t from tenants where id = p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode = 'P0002'; end if;

  v_plan := v_t.plan_storage_bytes;
  v_addon := v_t.addon_storage_bytes;
  v_bonus := v_t.bonus_storage_bytes;
  v_end := v_t.subscription_end;
  v_start := v_t.subscription_start;
  if coalesce(p_years, 1) not between 1 and 10 then raise exception 'BAD_TERM' using errcode = '22023'; end if;
  -- A plan bought for several years at once runs for all of them.
  v_months := (case coalesce(p_billing_cycle, v_t.billing_cycle) when '6_months' then 6 else 12 end) * coalesce(p_years, 1);

  if v_kind = 'initial_plan_activation' then
    v_plan := coalesce(p_bytes, 0); v_addon := 0;
    v_start := now(); v_end := now() + make_interval(months => v_months);
  elsif v_kind = 'plan_renewal' then
    v_plan := coalesce(p_bytes, 0);
    v_addon := least(v_addon, greatest(coalesce(p_keep_addon_bytes, v_addon), 0));
    if v_end <= now() then v_start := now(); end if;
    v_end := greatest(v_end, now()) + make_interval(months => v_months);
  elsif v_kind = 'plan_upgrade' then
    v_plan := coalesce(p_bytes, 0);
  elsif v_kind = 'storage_credit_recharge' then
    v_addon := v_addon + coalesce(p_bytes, 0);
  elsif coalesce(p_bytes, 0) >= 0 then
    v_bonus := v_bonus + coalesce(p_bytes, 0);
  else
    -- Taking storage back: free bonus first, then paid extra storage, never the plan.
    v_take := -p_bytes;
    v_from_bonus := least(greatest(v_bonus, 0), v_take);
    v_bonus := v_bonus - v_from_bonus;
    v_take := v_take - v_from_bonus;
    v_addon := v_addon - least(v_addon, v_take);
    v_take := v_take - least(v_t.addon_storage_bytes, v_take);
    v_bonus := v_bonus - v_take;
  end if;
  v_limit := greatest(v_plan + v_addon + v_bonus, 0);

  begin
    insert into storage_and_billing_ledger (tenant_id, event_type, credits_added, storage_bytes_added,
      amount_inr, payment_gateway, external_payment_id, notes, created_by)
    values (p_tenant_id, p_event_type, round((v_limit - v_t.storage_limit_bytes) / 10000000000::numeric, 2),
      v_limit - v_t.storage_limit_bytes, coalesce(p_amount_inr, 0), p_gateway, p_external_payment_id, p_notes, p_created_by)
    returning id into v_ledger_id;
  exception when unique_violation then
    select id into v_ledger_id from storage_and_billing_ledger where external_payment_id = p_external_payment_id;
    return jsonb_build_object('ledger_id', v_ledger_id, 'duplicate', true);
  end;

  update tenants set
    plan_storage_bytes  = v_plan,
    addon_storage_bytes = v_addon,
    bonus_storage_bytes = v_bonus,
    storage_limit_bytes = v_limit,
    plan_slab_id        = case when v_kind in ('initial_plan_activation', 'plan_renewal', 'plan_upgrade') then coalesce(p_slab_id, plan_slab_id) else plan_slab_id end,
    storage_credits_purchased = storage_credits_purchased
      + case when v_kind = 'storage_credit_recharge' then round(coalesce(p_bytes, 0) / 10000000000::numeric, 2) else 0 end,
    subscription_start  = v_start,
    subscription_end    = v_end,
    billing_cycle       = coalesce(p_billing_cycle, billing_cycle),
    status              = public.derive_tenant_status(status, storage_used_bytes, v_limit, v_end)
  where id = p_tenant_id
  returning * into v_t;

  return jsonb_build_object('ledger_id', v_ledger_id, 'duplicate', false, 'status', v_t.status,
    'storage_limit_bytes', v_t.storage_limit_bytes, 'subscription_end', v_t.subscription_end);
end $$;

revoke all on function public.apply_billing_change(uuid, public.ledger_event, bigint, numeric, public.payment_gateway, text, text, uuid, public.billing_cycle, text, bigint, int) from public, anon, authenticated;
grant execute on function public.apply_billing_change(uuid, public.ledger_event, bigint, numeric, public.payment_gateway, text, text, uuid, public.billing_cycle, text, bigint, int) to service_role;
