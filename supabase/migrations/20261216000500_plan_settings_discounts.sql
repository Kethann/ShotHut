-- Super-admin control over plans and discounts.
--
-- plan_settings: edits to the built-in plans (lib/billing.ts PLAN_SLABS). A plan with no row keeps its built-in
-- values, so a fresh install needs no data. Prices here are what checkout charges: the server prices every order.
--
-- discounts: applied automatically at checkout, the best one for the purchase. Everyone, or one studio;
-- plans (renewals and upgrades), extra storage, or both; a percentage or a fixed amount; optional end date.

create table if not exists public.plan_settings (
  slab_id            text primary key,
  label              text        not null check (length(label) between 1 and 60),
  price_inr          integer     not null check (price_inr between 1 and 10000000),
  base_gb            integer     not null check (base_gb between 1 and 1000000),
  cameras            integer     not null check (cameras between 0 and 100),
  ar_albums_per_year integer              check (ar_albums_per_year is null or ar_albums_per_year between 0 and 100000),
  custom_domain      boolean     not null default false,
  white_label        boolean     not null default false,
  best_for           text        not null default '' check (length(best_for) <= 160),
  is_active          boolean     not null default true,
  updated_at         timestamptz not null default now(),
  updated_by         uuid
);

create table if not exists public.discounts (
  id             uuid        primary key default gen_random_uuid(),
  label          text        not null check (length(label) between 1 and 60),
  percent_off    numeric(5,2)         check (percent_off is null or (percent_off > 0 and percent_off <= 90)),
  amount_off_inr integer              check (amount_off_inr is null or amount_off_inr > 0),
  applies_to     text        not null default 'all' check (applies_to in ('plans', 'storage', 'all')),
  tenant_id      uuid                 references public.tenants(id) on delete cascade,
  starts_at      timestamptz not null default now(),
  ends_at        timestamptz,
  is_active      boolean     not null default true,
  created_at     timestamptz not null default now(),
  created_by     uuid,
  constraint discounts_one_kind check ((percent_off is null) <> (amount_off_inr is null)),
  constraint discounts_window check (ends_at is null or ends_at > starts_at)
);
create index if not exists discounts_live_idx on public.discounts (tenant_id) where is_active;

-- Server-only: read and written through the app's privileged connection, never by browsers.
alter table public.plan_settings enable row level security;
alter table public.discounts enable row level security;
revoke all on public.plan_settings from anon, authenticated;
revoke all on public.discounts from anon, authenticated;
