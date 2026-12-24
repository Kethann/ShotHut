-- New studios start on the Plum & Soft Gold look (ShotHut's own colours). Existing studios keep the look they have.
alter table public.tenants
  alter column branding_config set default jsonb_build_object(
    'portal_title',     'ShotHut',
    'login_heading',    'Welcome back',
    'login_subtext',    'Manage your live galleries and AR albums.',
    'login_banner_url', null,
    'logo_url',         null,
    'primary_color',    '#9A48C8',
    'accent_color',     '#F2D89B',
    'theme_preset',     'plum_gold',
    'support_whatsapp', null);
