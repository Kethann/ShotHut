-- Versioned plan catalog: edits never rewrite a studio's paid terms.
alter table public.plan_settings
 add column months int not null default 12 check (months in (6,12)),
 add column mode text not null default 'all_in_one' check (mode in ('live_only','ar_only','all_in_one')),
 add column is_frozen boolean not null default false,
 add column is_deleted boolean not null default false,
 add column source_slab_id text;
insert into public.plan_settings (slab_id,label,price_inr,base_gb,cameras,ar_albums_per_year,custom_domain,white_label,best_for,is_active,months,mode)
values
('essential_12m', 'Essential', 24999, 300, 2, 30, false, false, 'Solo photographers starting with live galleries and AR albums', true, 12, 'all_in_one'),
('professional_12m', 'Professional', 44999, 750, 4, 100, true, false, 'Busy wedding studios on their own domain', true, 12, 'all_in_one'),
('signature_12m', 'Signature', 89999, 2000, 10, null, true, true, 'Labs, agencies and multi-team studios, fully white-label', true, 12, 'all_in_one'),
('basic_live_12m', 'Basic · Live (old plan)', 16990, 200, 1, 0, false, false, '', false, 12, 'live_only'),
('basic_ar_12m', 'Basic · AR (old plan)', 16990, 100, 0, 15, false, false, '', false, 12, 'ar_only'),
('studio_pro_12m', 'Studio Pro (old plan)', 29990, 500, 3, null, true, false, '', false, 12, 'all_in_one'),
('luxury_12m', 'Luxury Agency (old plan)', 49990, 1000, 6, null, true, true, '', false, 12, 'all_in_one'),
('starter_6m', 'Studio · 6 months (old plan)', 12000, 50, 2, null, true, false, '', false, 6, 'all_in_one'),
('studio_12m', 'Studio · 1 year (old plan)', 20000, 100, 2, null, true, false, '', false, 12, 'all_in_one'),
('lab_12m', 'Lab / Press · 1 year (old plan)', 45000, 500, 6, null, true, false, '', false, 12, 'all_in_one')
on conflict (slab_id) do update set months = excluded.months, mode = excluded.mode;
alter table public.tenants add column renewal_plan_id text, add column scheduled_plan_id text;
update public.tenants set renewal_plan_id = plan_slab_id;

-- New billing fields are server-only, like the existing billing columns.
create function public.guard_renewal_plan_fields() returns trigger language plpgsql set search_path = public as $$
begin
 if current_user in ('postgres', 'service_role', 'supabase_admin') or public.is_super_admin() then return new; end if;
 if new.renewal_plan_id is distinct from old.renewal_plan_id or new.scheduled_plan_id is distinct from old.scheduled_plan_id then
  raise exception 'BILLING_FIELDS_READ_ONLY' using errcode = '42501';
 end if;
 return new;
end $$;
create trigger guard_renewal_plan_fields before update on public.tenants for each row execute function public.guard_renewal_plan_fields();

-- Frozen paid plan versions retain their source for the next renewal.
create function public.track_renewal_plan() returns trigger language plpgsql set search_path = public as $$
begin
 if new.plan_slab_id is distinct from old.plan_slab_id then
  select coalesce(source_slab_id, slab_id) into new.renewal_plan_id from public.plan_settings where slab_id = new.plan_slab_id;
  if new.subscription_end is distinct from old.subscription_end then new.scheduled_plan_id := null; end if;
 end if;
 return new;
end $$;
create trigger track_renewal_plan before update on public.tenants for each row execute function public.track_renewal_plan();

create function public.guard_paid_plan_version() returns trigger language plpgsql set search_path = public as $$
begin
 if old.is_frozen then raise exception 'PAID_PLAN_IMMUTABLE' using errcode = '42501'; end if;
 if tg_op = 'DELETE' then return old; end if;
 return new;
end $$;
create trigger guard_paid_plan_version before update or delete on public.plan_settings
 for each row execute function public.guard_paid_plan_version();
