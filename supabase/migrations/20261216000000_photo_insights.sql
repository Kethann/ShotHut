-- AI sort for the studio home: per-photo signals the indexer fills in, so the studio can see
-- blurry frames, duplicates, closed eyes, couple / group / portrait shots at a glance.
-- Studio only: guests never get these columns (the public feed selects named columns).
--
--   brightness          mean luma 0–255 of the whole frame (under / over-exposed)
--   eyes_closed_count   faces whose eyes look shut (heuristic on the aligned face crop)
--   insights_version    analysis version that filled these; older photos can be re-queued

alter table public.event_photos
  add column brightness        real,
  add column eyes_closed_count int  not null default 0,
  add column insights_version  int  not null default 0;

create index event_photos_tenant_insights_idx on public.event_photos (tenant_id, captured_at desc) where index_status = 'done';

-- New studios start on the Ruby & Soft Gold look. Existing studios keep the branding they have.
alter table public.tenants alter column branding_config set default jsonb_build_object(
  'portal_title',     'ShotHut Studio',
  'login_heading',    'Welcome Back',
  'login_subtext',    'Manage your interactive AR albums.',
  'login_banner_url', null,
  'logo_url',         null,
  'primary_color',    '#E0112B',
  'accent_color',     '#F2D89B',
  'theme_preset',     'ruby_gold',
  'support_whatsapp', null);

-- New studios: WhatsApp reminder text without the old product name.
alter table public.tenants alter column whatsapp_reminder_template set default
  'Hi {{client_name}}, your AR album ''{{album_title}}'' from {{studio_name}} expires on {{expiry_date}}. Reply here to renew and keep your memories live!';
