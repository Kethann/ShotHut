-- Launch pricing and event passes (22 Dec 2026): about half the market, on the thinnest safe margin, plus one-event passes.
--
--   Starter (new)  ₹5,999 · 200 GB · 1 camera · 10 AR · 2 logins
--   Essential      ₹19,999 → ₹12,999 · 500 GB
--   Professional   ₹36,999 → ₹24,999 · 1 TB
--   Signature      ₹69,999 → ₹49,990 · 2 TB
--   Event passes (one event each, no subscription): Event Lite ₹799 · 30 GB · 3 months, Event Standard ₹1,999 · 100 GB ·
--   3 months, Event Wedding ₹4,999 · 250 GB · 6 months · 1 AR album.
--   Custom-plan rates lower, with selfie search and AI Sort priced separately; multi-year discount 20% → 10%.
--
-- data-safety: adds a '3_months' billing cycle, a nullable max_events column (null = unlimited, so every existing plan keeps unlimited events) and the new plans; changes only the three current plans' prices and the custom-plan rates. Studios already on those plans are first moved to frozen copies of exactly what they paid for (as the last pricing revision did), so no subscriber's storage, price or features change until they renew. No photos, payments or ledger rows are touched.

alter type public.billing_cycle add value if not exists '3_months' before '6_months';

alter table public.plan_settings add column if not exists max_events integer check (max_events is null or max_events between 1 and 1000);
alter table public.plan_settings drop constraint if exists plan_settings_months_check;
alter table public.plan_settings add constraint plan_settings_months_check check (months in (3, 6, 12));

update public.billing_settings set
  multi_year_percent = 10,
  custom_base_inr = 1499,
  custom_per_100gb_inr = 2499,
  custom_per_100gb_bulk_inr = 2349,
  custom_per_camera_inr = 600,
  custom_per_10_ar_inr = 500,
  custom_unlimited_ar_inr = 7500,
  custom_per_login_inr = 150,
  updated_at = now()
where id;

-- Freeze what current subscribers paid for, then change the plans on sale.
do $$
declare
  p record;
  v text;
begin
  for p in
    select * from (values
      ('essential_12m',    12999),
      ('professional_12m', 24999),
      ('signature_12m',    49990)
    ) as t(slab_id, price_inr)
  loop
    if exists (select 1 from public.plan_settings s where s.slab_id = p.slab_id and not s.is_frozen and not s.is_deleted) then
      if exists (select 1 from public.tenants t where t.plan_slab_id = p.slab_id) then
        v := 'paid_' || replace(gen_random_uuid()::text, '-', '');
        insert into public.plan_settings (slab_id, label, price_inr, base_gb, cameras, ar_albums_per_year, custom_domain, white_label,
            team_logins, best_for, is_active, months, mode, is_frozen, source_slab_id)
          select v, label, price_inr, base_gb, cameras, ar_albums_per_year, custom_domain, white_label, team_logins, best_for,
            false, months, mode, true, coalesce(source_slab_id, slab_id)
          from public.plan_settings where slab_id = p.slab_id;
        update public.tenants set plan_slab_id = v where plan_slab_id = p.slab_id;
      end if;
      update public.plan_settings set price_inr = p.price_inr, updated_at = now() where slab_id = p.slab_id;
    end if;
  end loop;
end $$;

-- The new plans (checkout sells only plans with a row here).
insert into public.plan_settings (slab_id, label, price_inr, base_gb, cameras, ar_albums_per_year, custom_domain, white_label,
    team_logins, best_for, is_active, months, mode, max_events)
values
  ('starter_12m',       'Starter',        5999, 200, 1, 10, false, false, 2, 'New photographers trying live galleries and AR albums', true, 12, 'all_in_one', null),
  ('event_lite_3m',     'Event Lite',      799,  30, 1,  0, false, false, 1, 'One small event: birthday, party or corporate meet',    true,  3, 'live_only',  1),
  ('event_standard_3m', 'Event Standard', 1999, 100, 2,  0, false, false, 2, 'One full-day event with two cameras and selfie search', true,  3, 'live_only',  1),
  ('event_wedding_6m',  'Event Wedding',  4999, 250, 4,  1, false, false, 2, 'One multi-day wedding, with an AR album for the couple', true,  6, 'all_in_one', 1)
on conflict (slab_id) do nothing;

-- Plan length: event passes run 3 months.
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
  v_months := (case coalesce(p_billing_cycle, v_t.billing_cycle) when '3_months' then 3 when '6_months' then 6 else 12 end) * coalesce(p_years, 1);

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

-- Custom plans with features picked one by one: selfie search and AI Sort are separate choices, like AR albums and
-- camera sync. Every existing and ready plan keeps both (default true).
alter table public.plan_settings add column if not exists selfie_search boolean not null default true;
alter table public.plan_settings add column if not exists ai_sort boolean not null default true;
alter table public.billing_settings add column if not exists custom_selfie_inr integer not null default 999
  check (custom_selfie_inr between 0 and 10000000);
alter table public.billing_settings add column if not exists custom_ai_sort_inr integer not null default 799
  check (custom_ai_sort_inr between 0 and 10000000);

-- What a studio's plan allows for AI (plans without a settings row, older ones, keep both).
create or replace function public.tenant_ai_features(p_tenant_id uuid)
returns table (selfie_search boolean, ai_sort boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(ps.selfie_search, true), coalesce(ps.ai_sort, true)
    from public.tenants t left join public.plan_settings ps on ps.slab_id = t.plan_slab_id
   where t.id = p_tenant_id
$$;
revoke all on function public.tenant_ai_features(uuid) from public, anon, authenticated;
grant execute on function public.tenant_ai_features(uuid) to service_role;

-- The AI worker calls this before claiming photos: a plan with neither selfie search nor AI Sort gets no AI work, and
-- its photos are left "as they are" (as if the studio had chosen that on upload). Returns how many it skipped.
create or replace function public.skip_photos_without_ai()
returns integer
language sql volatile security definer set search_path = public as $$
  with s as (
    update public.event_photos p set index_status = 'skipped'
     where p.index_status = 'pending'
       and exists (select 1 from public.tenant_ai_features(p.tenant_id) f where not f.selfie_search and not f.ai_sort)
    returning 1)
  select count(*)::int from s
$$;
revoke all on function public.skip_photos_without_ai() from public, anon, authenticated;
grant execute on function public.skip_photos_without_ai() to service_role;
