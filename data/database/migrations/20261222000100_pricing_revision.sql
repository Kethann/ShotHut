-- Pricing revision (22 Dec 2026): storage costs less per GB, and custom plans are easier to build.
--
--   Essential     ₹24,999 · 300 GB   →  ₹19,999 · 500 GB
--   Professional  ₹44,999 · 750 GB   →  ₹36,999 · 1 TB
--   Signature     ₹89,999 · 2 TB     →  ₹69,999 · 2 TB
--   Custom plans: lower rates, a bulk storage rate above 500 GB, an AR-only option (handled in code), from 1 year.
--   The public pricing page shows the custom plan builder and the extra-storage prices.
--
-- data-safety: changes only the three current plans' price, storage and description, the custom-plan rates and two pricing-page switches. Studios already on those plans are first moved to frozen copies of exactly what they paid for (the same thing the super admin's plan editor does), so no subscriber's storage, price or features change until they renew. No photos, payments or ledger rows are touched.

-- Custom plans: storage above 500 GB at a bulk rate, and a 1-year minimum.
alter table public.billing_settings
  add column if not exists custom_per_100gb_bulk_inr integer not null default 3199
    check (custom_per_100gb_bulk_inr between 1 and 1000000);
alter table public.billing_settings drop constraint if exists billing_settings_custom_min_years_check;
alter table public.billing_settings add constraint billing_settings_custom_min_years_check check (custom_min_years between 1 and 10);

update public.billing_settings set
  custom_min_years = 1,
  custom_base_inr = 2999,
  custom_per_100gb_inr = 3499,
  custom_per_100gb_bulk_inr = 3199,
  custom_per_camera_inr = 1000,
  custom_per_10_ar_inr = 800,
  custom_unlimited_ar_inr = 12000,
  custom_per_login_inr = 250,
  public_custom_builder = true,
  public_storage_prices = true,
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
      ('essential_12m',    19999,  500, 'Solo photographers starting with live galleries and AR albums'),
      ('professional_12m', 36999, 1000, 'Busy wedding studios with a small team'),
      ('signature_12m',    69999, 2000, 'Album labs, agencies and multi-team studios')
    ) as t(slab_id, price_inr, base_gb, best_for)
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
      update public.plan_settings
        set price_inr = p.price_inr, base_gb = p.base_gb, best_for = p.best_for, updated_at = now()
        where slab_id = p.slab_id;
    end if;
  end loop;
end $$;
