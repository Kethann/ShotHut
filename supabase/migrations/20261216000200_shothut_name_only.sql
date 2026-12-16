-- The app is called "ShotHut", without "Studio" (a studio's own name is shown separately, next to it).
-- In its own migration so it also reaches databases that already ran 20261216000100 with "ShotHut Studio".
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
    'support_whatsapp', null);

update public.tenants
   set branding_config = jsonb_set(branding_config, '{portal_title}', '"ShotHut"')
 where branding_config->>'portal_title' in ('Living Album Studio', 'ShotHut Studio');
