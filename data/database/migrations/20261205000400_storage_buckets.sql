-- Storage is now three buckets, so renewals and upgrades are predictable:
--   plan   = what the plan includes (replaced, not stacked, on renewal / upgrade)
--   addon  = extra storage the studio paid for; valid until the plan end, renews with the plan
--   bonus  = free storage the super admin gave (or took away: may be negative)
-- storage_limit_bytes = greatest(plan + addon + bonus, 0) at all times — every upload is capped at it.

alter type public.ledger_event add value if not exists 'plan_upgrade';

alter table public.tenants
  add column plan_slab_id         text,
  add column plan_storage_bytes   bigint not null default 0 check (plan_storage_bytes >= 0),
  add column addon_storage_bytes  bigint not null default 0 check (addon_storage_bytes >= 0),
  add column bonus_storage_bytes  bigint not null default 0;

-- Backfill from the ledger: the latest activation/renewal is the plan, recharges are add-ons, the rest is bonus.
update public.tenants t set
  plan_storage_bytes = coalesce((
    select l.storage_bytes_added from public.storage_and_billing_ledger l
     where l.tenant_id = t.id and l.event_type in ('initial_plan_activation', 'plan_renewal') and l.storage_bytes_added > 0
     order by l.created_at desc limit 1), 0),
  addon_storage_bytes = greatest(coalesce((
    select sum(l.storage_bytes_added) from public.storage_and_billing_ledger l
     where l.tenant_id = t.id and l.event_type = 'storage_credit_recharge'), 0), 0);
update public.tenants set
  plan_storage_bytes = least(plan_storage_bytes, storage_limit_bytes),
  addon_storage_bytes = least(addon_storage_bytes, greatest(storage_limit_bytes - least(plan_storage_bytes, storage_limit_bytes), 0));
update public.tenants set
  bonus_storage_bytes = storage_limit_bytes - plan_storage_bytes - addon_storage_bytes,
  plan_slab_id = case
    when billing_cycle = '6_months' and plan_storage_bytes = 50::bigint * 1024 * 1024 * 1024 then 'starter_6m'
    when billing_cycle = '12_months' and plan_storage_bytes = 100::bigint * 1024 * 1024 * 1024 then 'studio_12m'
    when billing_cycle = '12_months' and plan_storage_bytes = 500::bigint * 1024 * 1024 * 1024 then 'lab_12m'
  end;

-- Creators can't touch the new billing columns either.
create or replace function public.guard_tenant_billing_columns() returns trigger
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
     or new.plan_slab_id is distinct from old.plan_slab_id
     or new.plan_storage_bytes is distinct from old.plan_storage_bytes
     or new.addon_storage_bytes is distinct from old.addon_storage_bytes
     or new.bonus_storage_bytes is distinct from old.bonus_storage_bytes
     or new.feature_flags is distinct from old.feature_flags then
    raise exception 'BILLING_FIELDS_READ_ONLY' using errcode = '42501';
  end if;
  return new;
end $$;

/*
  One atomic, idempotent entry point for every billing change.
    initial_plan_activation  plan := p_bytes, addon := 0, period restarts today
    plan_renewal             plan := p_bytes, addon := least(addon, p_keep_addon_bytes), period + cycle
    plan_upgrade             plan := p_bytes, period unchanged
    storage_credit_recharge  addon += p_bytes            (paid extra, until plan end)
    admin_storage_adjustment bonus += p_bytes; a negative amount comes out of bonus first, then extra storage
*/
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
    values (p_tenant_id, p_event_type, round((v_limit - v_t.storage_limit_bytes) / (10 * 1024::numeric * 1024 * 1024), 2),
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
      + case when v_kind = 'storage_credit_recharge' then round(coalesce(p_bytes, 0) / (10 * 1024::numeric * 1024 * 1024), 2) else 0 end,
    subscription_start  = v_start,
    subscription_end    = v_end,
    billing_cycle       = coalesce(p_billing_cycle, billing_cycle),
    status              = public.derive_tenant_status(status, storage_used_bytes, v_limit, v_end)
  where id = p_tenant_id
  returning * into v_t;

  return jsonb_build_object('ledger_id', v_ledger_id, 'duplicate', false, 'status', v_t.status,
    'storage_limit_bytes', v_t.storage_limit_bytes, 'subscription_end', v_t.subscription_end);
end $$;

-- The old entry point keeps working (credits → bytes) on top of the bucket model.
create or replace function public.activate_or_recharge_tenant_storage(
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
language sql security definer set search_path = public as $$
  select public.apply_billing_change(p_tenant_id, p_event_type,
    round(coalesce(p_credits, 0) * 10 * 1024::numeric * 1024 * 1024)::bigint,
    p_amount_inr, p_gateway, p_external_payment_id, p_notes, p_created_by, p_billing_cycle, null, null)
$$;

revoke all on function public.apply_billing_change(uuid, public.ledger_event, bigint, numeric, public.payment_gateway, text, text, uuid, public.billing_cycle, text, bigint) from public, anon, authenticated;
grant execute on function public.apply_billing_change(uuid, public.ledger_event, bigint, numeric, public.payment_gateway, text, text, uuid, public.billing_cycle, text, bigint) to service_role;
