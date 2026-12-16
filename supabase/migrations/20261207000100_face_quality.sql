-- Face matching accuracy: per-face quality, quality-aware grouping, and automatic merging of a
-- person who was split into two groups.
--
-- Each detected face gets a quality score (0–1: size, head turn, blur, light; see lib/photo-index/faces.ts).
--   good faces (quality >= p_min_quality)  group as before, and are the only ones that move a person's
--                                           centre or become their avatar / saved looks;
--   poor faces (tiny, side-on, blurred)    join a person only on a clearly stronger match and never start
--                                           a new person, so the People list doesn't fill with junk and
--                                           bad faces can't drag one person's group onto another.
-- consolidate_person_clusters merges groups that are the same person (average similarity across their
-- best faces), so a guest's selfie finds all their photos, not just one group's. Groups the studio named
-- differently or hid are never merged.

alter table public.detected_faces add column quality real not null default 1 check (quality between 0 and 1);
create index detected_faces_event_cluster_idx on public.detected_faces (event_id, person_cluster_id);

create function public.index_detected_face(
  p_tenant_id   uuid,
  p_event_id    uuid,
  p_photo_id    uuid,
  p_embedding   vector(512),
  p_bbox        jsonb,
  p_confidence  real,
  p_quality     real,
  p_threshold   real default 0.52,
  p_min_quality real default 0.35
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_emb      vector(512) := l2_normalize(p_embedding);
  v_r        jsonb;
  v_best_id  uuid;
  v_best_sim real := -1;
  v_sim      real;
  v_c        record;
  v_face_id  uuid;
  v_dupe     boolean;
begin
  if p_quality >= p_min_quality then
    -- Avatar choice follows face quality, so each person shows their clearest face.
    v_r := match_or_create_person_cluster(p_tenant_id, p_event_id, p_photo_id, v_emb, p_bbox, null, null, p_threshold, p_quality);
    update detected_faces set quality = p_quality, confidence = p_confidence where id = (v_r ->> 'face_id')::uuid;
    return v_r;
  end if;

  perform pg_advisory_xact_lock(hashtext('faces:' || p_event_id::text));
  if not exists (select 1 from event_photos where id = p_photo_id and event_id = p_event_id and tenant_id = p_tenant_id) then
    raise exception 'PHOTO_NOT_FOUND' using errcode = 'P0002';
  end if;
  for v_c in
    select c.id, c.exemplar_embeddings, (1 - (c.centroid_embedding <=> v_emb))::real as sim
      from person_clusters c where c.event_id = p_event_id
     order by c.centroid_embedding <=> v_emb limit 8
  loop
    select greatest(v_c.sim, coalesce(max((1 - ((e.value)::text::vector(512) <=> v_emb))::real), -1))
      into v_sim from jsonb_array_elements(v_c.exemplar_embeddings) e;
    if v_sim > v_best_sim then v_best_sim := v_sim; v_best_id := v_c.id; end if;
  end loop;

  -- A poor face needs a clearly stronger match, and never changes the person's centre, looks or avatar.
  if v_best_id is not null and v_best_sim >= p_threshold + 0.06 then
    select exists (select 1 from detected_faces where person_cluster_id = v_best_id and photo_id = p_photo_id) into v_dupe;
    if not v_dupe then
      update person_clusters set photo_count = photo_count + 1 where id = v_best_id;
    end if;
  else
    v_best_id := null;
  end if;

  insert into detected_faces (tenant_id, event_id, photo_id, person_cluster_id, bbox, embedding, confidence, quality)
  values (p_tenant_id, p_event_id, p_photo_id, v_best_id, p_bbox, v_emb, p_confidence, p_quality)
  returning id into v_face_id;
  return jsonb_build_object('face_id', v_face_id, 'cluster_id', v_best_id, 'created', false, 'needs_avatar', false, 'similarity', v_best_sim);
end $$;

-- Merges groups that are the same person. Two groups merge when the average similarity between their
-- (up to 8) best faces reaches p_threshold: average linkage, so one look-alike face can't chain two
-- different people together. Returns {merges, orphan_avatar_keys} (at most p_max_merges per call);
-- the caller deletes the orphaned avatar files from storage.
create function public.consolidate_person_clusters(p_event_id uuid, p_threshold real default 0.5, p_max_merges int default 20)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_pair   record;
  v_merges int := 0;
  v_tenant uuid;
  v_r      jsonb;
  v_keys   jsonb := '[]'::jsonb;
begin
  select tenant_id into v_tenant from live_events where id = p_event_id;
  if v_tenant is null then return jsonb_build_object('merges', 0, 'orphan_avatar_keys', v_keys); end if;
  perform pg_advisory_xact_lock(hashtext('faces:' || p_event_id::text));

  loop
    exit when v_merges >= p_max_merges;
    with cand as (
      -- cheap prefilter on the groups' centres, then the exact average linkage on their best faces
      select a.id as a_id, b.id as b_id, a.photo_count as a_n, b.photo_count as b_n
        from person_clusters a
        join person_clusters b on b.event_id = a.event_id and a.id < b.id
       where a.event_id = p_event_id
         and not a.is_hidden and not b.is_hidden
         and (a.label is null or b.label is null or a.label = b.label)
         and (a.role_tag is null or b.role_tag is null or a.role_tag = b.role_tag)
         and 1 - (a.centroid_embedding <=> b.centroid_embedding) >= p_threshold - 0.12
    ),
    scored as (
      select c.*,
             (select avg(1 - (fa.embedding <=> fb.embedding))
                from (select embedding from detected_faces where person_cluster_id = c.a_id order by quality desc limit 8) fa
               cross join (select embedding from detected_faces where person_cluster_id = c.b_id order by quality desc limit 8) fb) as link
        from cand c
    )
    select * into v_pair from scored where link >= p_threshold order by link desc limit 1;
    exit when not found;
    -- keep the bigger group (its id, name and avatar URL stay stable for guests already viewing it)
    if v_pair.a_n >= v_pair.b_n then
      v_r := merge_person_clusters(v_pair.b_id, v_pair.a_id, v_tenant);
    else
      v_r := merge_person_clusters(v_pair.a_id, v_pair.b_id, v_tenant);
    end if;
    if v_r ->> 'orphan_avatar_key' is not null then v_keys := v_keys || jsonb_build_array(v_r ->> 'orphan_avatar_key'); end if;
    v_merges := v_merges + 1;
  end loop;
  return jsonb_build_object('merges', v_merges, 'orphan_avatar_keys', v_keys);
end $$;

revoke all on function public.index_detected_face(uuid, uuid, uuid, vector, jsonb, real, real, real, real) from public, anon, authenticated;
revoke all on function public.consolidate_person_clusters(uuid, real, int) from public, anon, authenticated;
grant execute on function public.index_detected_face(uuid, uuid, uuid, vector, jsonb, real, real, real, real) to service_role;
grant execute on function public.consolidate_person_clusters(uuid, real, int) to service_role;

-- ---------- Privacy controls for face data (India DPDP Act 2023: purpose limitation, erasure, retention) ----------

-- Studio switch per event: off = no face grouping or selfie search, and the event's face data is erased.
alter table public.live_events add column face_search boolean not null default true;

-- Erases all face data of one event (templates, people, avatars) and returns the avatar files to delete.
-- p_reindex: queue the photos again so faces are re-found (used when face search is switched back on).
create function public.forget_event_faces(p_event_id uuid, p_reindex boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_keys jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('faces:' || p_event_id::text));
  select coalesce(jsonb_agg(avatar_r2_key) filter (where avatar_r2_key is not null), '[]'::jsonb) into v_keys
    from person_clusters where event_id = p_event_id;
  delete from detected_faces where event_id = p_event_id;
  delete from person_clusters where event_id = p_event_id;
  update event_photos set face_count = 0,
         index_status = case when p_reindex then 'pending' else index_status end,
         index_attempts = case when p_reindex then 0 else index_attempts end
   where event_id = p_event_id;
  return jsonb_build_object('avatar_keys', v_keys);
end $$;

-- Erases one person (a guest's erasure request): their face templates in every photo, their group and avatar.
-- Their photos stay in the gallery; only the face data goes.
create function public.erase_person(p_cluster_id uuid, p_tenant_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_c person_clusters%rowtype;
begin
  select * into v_c from person_clusters where id = p_cluster_id and tenant_id = p_tenant_id;
  if v_c.id is null then raise exception 'PERSON_NOT_FOUND' using errcode = 'P0002'; end if;
  perform pg_advisory_xact_lock(hashtext('faces:' || v_c.event_id::text));
  update event_photos p set face_count = greatest(0, face_count - (select count(*) from detected_faces f where f.photo_id = p.id and f.person_cluster_id = v_c.id))
   where p.id in (select photo_id from detected_faces where person_cluster_id = v_c.id);
  delete from detected_faces where person_cluster_id = v_c.id;
  delete from person_clusters where id = v_c.id;
  return jsonb_build_object('avatar_key', v_c.avatar_r2_key);
end $$;

-- Retention: face data is kept only while it serves the event. It is erased once the gallery has expired,
-- or p_days after the event (event date, else when it was created). Photos are untouched.
create function public.purge_expired_face_data(p_days int default 365) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ev   record;
  v_keys jsonb := '[]'::jsonb;
  v_n    int := 0;
begin
  for v_ev in
    select e.id from live_events e
     where exists (select 1 from detected_faces f where f.event_id = e.id)
       and ((e.expires_at is not null and e.expires_at < now())
            or coalesce(e.event_date::timestamptz, e.created_at) < now() - make_interval(days => p_days))
  loop
    v_keys := v_keys || (forget_event_faces(v_ev.id) -> 'avatar_keys');
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('events', v_n, 'avatar_keys', v_keys);
end $$;

revoke all on function public.forget_event_faces(uuid, boolean) from public, anon, authenticated;
revoke all on function public.erase_person(uuid, uuid) from public, anon, authenticated;
revoke all on function public.purge_expired_face_data(int) from public, anon, authenticated;
grant execute on function public.forget_event_faces(uuid, boolean) to service_role;
grant execute on function public.erase_person(uuid, uuid) to service_role;
grant execute on function public.purge_expired_face_data(int) to service_role;
