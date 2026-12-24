-- Sentence case for the default login heading ("Welcome back"). Studios that wrote their own heading keep it.
alter table public.tenants
  alter column branding_config set default jsonb_build_object(
    'portal_title',     'ShotHut',
    'login_heading',    'Welcome back',
    'login_subtext',    'Manage your live galleries and AR albums.',
    'login_banner_url', null,
    'logo_url',         null,
    'primary_color',    '#E0112B',
    'accent_color',     '#F2D89B',
    'theme_preset',     'ruby_gold',
    'support_whatsapp', null);

update public.tenants
   set branding_config = jsonb_set(branding_config, '{login_heading}', '"Welcome back"')
 where branding_config->>'login_heading' = 'Welcome Back';
