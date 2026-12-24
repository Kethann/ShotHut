-- =====================================================================
-- Per-account branding, album expiry, renewal alerts & WhatsApp reminders
-- =====================================================================

-- ---------- tenants ----------
alter table public.tenants
  add column branding_config jsonb not null default jsonb_build_object(
    'portal_title',     'Living Album Studio',
    'login_heading',    'Welcome Back',
    'login_subtext',    'Manage your interactive AR albums.',
    'login_banner_url', null,
    'logo_url',         null,
    'primary_color',    '#D97706',
    'accent_color',     '#1E293B',
    'theme_preset',     'luxury_dark',
    'support_whatsapp', null),
  add column whatsapp_reminder_template text not null default
    'Hi {{client_name}}, your AR Living Album ''{{album_title}}'' from {{studio_name}} expires on {{expiry_date}}. Reply here to renew and keep your memories live!',
  add column whatsapp_webhook_url text check (whatsapp_webhook_url is null or whatsapp_webhook_url ~ '^https://'),
  add column whatsapp_api_token text;

-- Existing studios keep their current look: seed branding_config from their columns.
update public.tenants set branding_config = branding_config || jsonb_build_object(
  'portal_title', name,
  'logo_url', logo_url,
  'primary_color', primary_color,
  'support_whatsapp', whatsapp_number);

-- ---------- projects ----------
alter table public.projects
  add column client_name          text,
  add column client_whatsapp      text,
  add column event_date           date,
  add column expires_at           timestamptz,          -- NULL = Lifetime
  add column auto_whatsapp_remind boolean not null default true,
  add column last_reminded_at     timestamptz,
  add column renewal_count        int not null default 0;
create index projects_expires_idx on public.projects (expires_at) where expires_at is not null;

-- ---------- creator_notifications ----------
create type public.notification_type as enum ('expiring_15d', 'expiring_3d', 'expired_today');

create table public.creator_notifications (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants (id) on delete cascade,
  project_id        uuid not null references public.projects (id) on delete cascade,
  notification_type public.notification_type not null,
  message           text not null,
  is_read           boolean not null default false,
  -- the expiry this alert was raised for: one alert per type per expiry cycle
  cycle_expires_at  timestamptz not null,
  created_at        timestamptz not null default now(),
  unique (project_id, notification_type, cycle_expires_at)
);
create index creator_notifications_tenant_idx on public.creator_notifications (tenant_id, is_read, created_at desc);

alter table public.creator_notifications enable row level security;
create policy notifications_select on public.creator_notifications for select to authenticated
  using (public.is_super_admin() or tenant_id = public.auth_tenant_id());
create policy notifications_mark_read on public.creator_notifications for update to authenticated
  using (tenant_id = public.auth_tenant_id()) with check (tenant_id = public.auth_tenant_id());

-- ---------- extend_project_expiry ----------
-- Caller identity comes from auth.uid() (PostgREST JWT, or request.jwt.claim.sub set by the server).
create function public.extend_project_expiry(p_project_id uuid, p_new_expires_at timestamptz)
returns public.projects
language plpgsql security definer set search_path = public as $$
declare
  v_uid     uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_project public.projects%rowtype;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  select * into v_profile from profiles where id = v_uid;
  if not found then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;

  select * into v_project from projects where id = p_project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_profile.role <> 'super_admin' and v_profile.tenant_id is distinct from v_project.tenant_id then
    raise exception 'NOT_YOUR_PROJECT' using errcode = '42501';
  end if;
  if p_new_expires_at is not null and p_new_expires_at <= now() then
    raise exception 'EXPIRY_IN_PAST' using errcode = '22023';
  end if;

  update projects set
    expires_at    = p_new_expires_at,
    -- only compiled albums can go live; drafts stay drafts
    status        = case when mind_file_url is not null then 'published'::public.project_status else status end,
    renewal_count = renewal_count + 1
  where id = p_project_id
  returning * into v_project;

  update creator_notifications set is_read = true where project_id = p_project_id and not is_read;
  return v_project;
end $$;
revoke all on function public.extend_project_expiry(uuid, timestamptz) from public, anon;
grant execute on function public.extend_project_expiry(uuid, timestamptz) to authenticated, service_role;

-- ---------- public branding lookup (pre-login) ----------
-- Never exposes WhatsApp API tokens, webhook URLs or billing data.
drop view public.tenant_public_branding;
create view public.tenant_public_branding with (security_barrier = true) as
  select slug, custom_domain, name, logo_url, primary_color, whatsapp_number, instagram_handle, branding_config
  from public.tenants where status <> 'suspended';
grant select on public.tenant_public_branding to anon, authenticated;
