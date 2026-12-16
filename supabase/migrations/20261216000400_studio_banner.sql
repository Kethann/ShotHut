-- The studio's own banner, shown across the top of its Live events page in the ShotHut workspace.
-- Kept out of branding_config (which the super admin rewrites as a whole) so the owner can change it on their own.
alter table public.tenants add column if not exists studio_banner_url text;
