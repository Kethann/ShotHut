-- Plans v2: decimal gigabytes and plan extensions.
--
-- 1) Storage is counted in decimal GB (1 GB = 1,000,000,000 bytes), the unit Cloudflare R2 bills in,
--    so a studio's "500 GB" and the storage bill mean the same thing. Byte limits always came from the
--    app; only the ledger's "credits" figure (1 credit = 10 GB) was worked out here in binary GiB.
-- 2) admin_extend_plan: the super admin extends a studio's plan by some days (e.g. +30 while a
--    payment clears), recorded in the ledger like every other billing change.
-- Plans and what they unlock (live / AR / all-in-one, cameras, AR albums, custom domain) live in
-- lib/billing.ts (PLAN_SLABS) and are keyed by tenants.plan_slab_id.

create or replace function public.apply_billing_change(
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
  p_keep_addon_bytes     bigint default null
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
  v_months := case coalesce(p_billing_cycle, v_t.billing_cycle) when '6_months' then 6 else 12 end;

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

create function public.admin_extend_plan(p_tenant_id uuid, p_days int, p_admin uuid, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_t tenants%rowtype;
  v_end timestamptz;
begin
  if p_days is null or p_days < 1 or p_days > 366 then
    raise exception 'INVALID_DAYS' using errcode = '22023';
  end if;
  perform set_config('app.billing_bypass', 'on', true);
  select * into v_t from tenants where id = p_tenant_id for update;
  if not found then raise exception 'TENANT_NOT_FOUND' using errcode = 'P0002'; end if;
  v_end := greatest(v_t.subscription_end, now()) + make_interval(days => p_days);
  insert into storage_and_billing_ledger (tenant_id, event_type, credits_added, storage_bytes_added, amount_inr, notes, created_by)
  values (p_tenant_id, 'admin_storage_adjustment', 0, 0, 0, coalesce(p_notes, format('Plan extended by %s days', p_days)), p_admin);
  update tenants set
    subscription_end = v_end,
    status = public.derive_tenant_status(status, storage_used_bytes, storage_limit_bytes, v_end)
  where id = p_tenant_id
  returning * into v_t;
  return jsonb_build_object('subscription_end', v_t.subscription_end, 'status', v_t.status);
end $$;

revoke all on function public.admin_extend_plan(uuid, int, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_extend_plan(uuid, int, uuid, text) to service_role;
