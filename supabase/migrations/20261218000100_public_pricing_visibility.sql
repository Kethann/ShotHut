-- What the public pricing page shows.
--
-- The super admin decides which pricing details visitors see. The plans themselves are always shown. The custom plan
-- calculator (which reveals the per-unit rates custom plans are priced from) and the extra-storage price list stay
-- private until switched on; the plan comparison and the multi-year choice are shown unless switched off.

alter table public.billing_settings
  add column if not exists public_compare        boolean not null default true,
  add column if not exists public_multi_year     boolean not null default true,
  add column if not exists public_custom_builder boolean not null default false,
  add column if not exists public_storage_prices boolean not null default false;
