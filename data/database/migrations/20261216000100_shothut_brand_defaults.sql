-- The product name is ShotHut (no "Studio"). New studios: ShotHut title and the Ruby & Soft Gold look (as set in
-- 20261216000000). Existing studios: only values still holding the untouched old defaults change.

alter table public.tenants
  alter column branding_config set default jsonb_build_object(
    'portal_title',     'ShotHut',
    'login_heading',    'Welcome Back',
    'login_subtext',    'Manage your live galleries and AR albums.',
    'login_banner_url', null,
    'logo_url',         null,
    'primary_color',    '#E0112B',
    'accent_color',     '#F2D89B',
    'theme_preset',     'ruby_gold',
    'support_whatsapp', null),
  alter column whatsapp_reminder_template set default
    'Hi {{client_name}}, your AR album ''{{album_title}}'' from {{studio_name}} expires on {{expiry_date}}. Reply here to renew and keep your memories live!';

update public.tenants
   set branding_config = jsonb_set(branding_config, '{portal_title}', '"ShotHut"')
 where branding_config->>'portal_title' in ('Living Album Studio', 'ShotHut Studio');

update public.tenants
   set branding_config = jsonb_set(branding_config, '{login_subtext}', '"Manage your live galleries and AR albums."')
 where branding_config->>'login_subtext' = 'Manage your interactive AR albums.';

update public.tenants
   set whatsapp_reminder_template =
       'Hi {{client_name}}, your AR album ''{{album_title}}'' from {{studio_name}} expires on {{expiry_date}}. Reply here to renew and keep your memories live!'
 where whatsapp_reminder_template =
       'Hi {{client_name}}, your AR Living Album ''{{album_title}}'' from {{studio_name}} expires on {{expiry_date}}. Reply here to renew and keep your memories live!';

-- Studios still on the old untouched default look (amber #D97706 + slate accent + luxury_dark, never chosen by
-- the studio: it isn't even the Luxury Dark preset's own colour) move to the Ruby & Soft Gold platform look.
-- Any studio that picked its own colours or theme keeps them.
update public.tenants
   set branding_config = branding_config || jsonb_build_object('primary_color', '#E0112B', 'accent_color', '#F2D89B', 'theme_preset', 'ruby_gold')
 where upper(branding_config->>'primary_color') = '#D97706'
   and upper(coalesce(branding_config->>'accent_color', '#1E293B')) = '#1E293B'
   and coalesce(branding_config->>'theme_preset', 'luxury_dark') = 'luxury_dark';
