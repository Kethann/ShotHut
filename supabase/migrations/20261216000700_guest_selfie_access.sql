-- Preserve existing galleries; new galleries require a selfie match by default.
alter table public.live_events add column guest_selfie_only boolean not null default false;
alter table public.live_events alter column guest_selfie_only set default true;
alter table public.live_events add constraint selfie_access_needs_search check (not guest_selfie_only or face_search);

-- Event media is served through permission checks, including previously shared links.
update public.event_photos set thumb_url = '/api/event-media/' || thumb_r2_key,
  full_res_url = '/api/event-media/' || full_res_r2_key;
update public.person_clusters set avatar_url = '/api/event-media/' || avatar_r2_key where avatar_r2_key is not null;
