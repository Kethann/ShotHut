-- Guests see exactly one thing: the gallery page they were sent to.
--
-- Until now the public (anon) database role could read every public event and every photo link
-- through Supabase's own API, using the public key that ships in the website's code. That would let
-- anyone list other weddings' galleries. The app never needs it: guest pages are served by the
-- app's server, one event at a time, by the link the guest was given. So the anon role loses all
-- access to events and photos. (Studios still see their own through their login.)

drop policy if exists live_events_public_read on public.live_events;
drop policy if exists photos_public_read on public.event_photos;
revoke all on public.live_events from anon;
revoke all on public.event_photos from anon;
