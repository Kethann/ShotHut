-- People (face clusters), capture timeline, quality & burst stacks for live-event photos.
-- Everything runs on our own servers (open-licence ONNX models) — no per-photo AI API cost.

create extension if not exists vector;

-- ---------------------------------------------------------------- photos
alter table public.event_photos
  add column captured_at_original timestamptz,
  add column camera_make_model    text,
  add column sharpness_score      real not null default 0,
  add column eyes_open_score      real not null default 1,
  add column burst_group_id       uuid,
  add column is_burst_cover       boolean not null default true,
  add column vit_scene_embedding  vector(384),
  add column phash                bigint,
  add column face_count           int not null default 0,
  -- pending → done | failed. Workers claim rows with FOR UPDATE SKIP LOCKED, so any number can run.
  add column index_status         text not null default 'pending' check (index_status in ('pending', 'processing', 'done', 'failed')),
  add column index_claimed_at     timestamptz,
  add column index_attempts       int not null default 0,
  add column indexed_at           timestamptz;

update public.event_photos set captured_at_original = captured_at where captured_at_original is null;

create index event_photos_timeline_idx on public.event_photos (event_id, captured_at_original, id);
create index event_photos_index_queue_idx on public.event_photos (captured_at) where index_status in ('pending', 'processing');
create index event_photos_burst_idx on public.event_photos (burst_group_id) where burst_group_id is not null;

-- ---------------------------------------------------------------- people
create table public.person_clusters (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants (id) on delete cascade,
  event_id            uuid not null references public.live_events (id) on delete cascade,
  label               text check (label is null or length(label) <= 80),
  role_tag            text check (role_tag is null or role_tag in ('bride', 'groom', 'family', 'guest')),
  avatar_r2_key       text,
  avatar_url          text,
  avatar_confidence   real not null default 0,
  centroid_embedding  vector(512) not null,
  -- un-normalised sum of member embeddings; centroid = l2_normalize(sum) is the running mean direction
  embedding_sum       vector(512) not null,
  exemplar_embeddings jsonb not null default '[]'::jsonb,
  photo_count         int not null default 1,
  is_hidden           boolean not null default false,
  created_at          timestamptz not null default now()
);
create index person_clusters_event_idx on public.person_clusters (event_id, photo_count desc);

create table public.detected_faces (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  event_id           uuid not null references public.live_events (id) on delete cascade,
  photo_id           uuid not null references public.event_photos (id) on delete cascade,
  person_cluster_id  uuid references public.person_clusters (id) on delete set null,
  bbox               jsonb not null,
  embedding          vector(512) not null,
  confidence         real not null,
  created_at         timestamptz not null default now()
);
create index detected_faces_photo_idx on public.detected_faces (photo_id);
create index detected_faces_cluster_idx on public.detected_faces (person_cluster_id, photo_id);
create index detected_faces_embedding_idx on public.detected_faces using hnsw (embedding vector_cosine_ops);

-- Editable chapter titles. A chapter is keyed by the capture time of its first photo.
create table public.event_chapters (
  event_id   uuid not null references public.live_events (id) on delete cascade,
  starts_at  timestamptz not null,
  title      text not null check (length(title) between 1 and 80),
  primary key (event_id, starts_at)
);

alter table public.person_clusters enable row level security;
alter table public.detected_faces  enable row level security;
alter table public.event_chapters  enable row level security;
create policy person_clusters_tenant on public.person_clusters for all to authenticated
  using (tenant_id = public.auth_tenant_id() or public.is_super_admin())
  with check (tenant_id = public.auth_tenant_id() or public.is_super_admin());
create policy detected_faces_tenant on public.detected_faces for select to authenticated
  using (tenant_id = public.auth_tenant_id() or public.is_super_admin());
create policy event_chapters_tenant on public.event_chapters for all to authenticated
  using (exists (select 1 from public.live_events e where e.id = event_id and (e.tenant_id = public.auth_tenant_id() or public.is_super_admin())))
  with check (exists (select 1 from public.live_events e where e.id = event_id and (e.tenant_id = public.auth_tenant_id() or public.is_super_admin())));

-- ---------------------------------------------------------------- RPCs

/*
  Adds one detected face to the closest person in the same event, or starts a new person.
  Similarity is the best of the centroid and up to 5 "exemplar" looks (outfit / lighting changes).
  Serialised per event with an advisory lock so two parallel uploads can't both create the same person.
*/
create function public.match_or_create_person_cluster(
  p_tenant_id     uuid,
  p_event_id      uuid,
  p_photo_id      uuid,
  p_embedding     vector(512),
  p_bbox          jsonb,
  p_avatar_url    text,
  p_avatar_r2_key text,
  p_threshold     real default 0.58,
  p_confidence    real default 1
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_emb        vector(512) := l2_normalize(p_embedding);
  v_best_id    uuid;
  v_best_sim   real := -1;
  v_sim        real;
  v_c          record;
  v_new        boolean := false;
  v_face_id    uuid;
  v_dupe_photo boolean;
  v_needs      boolean := false;
begin
  perform pg_advisory_xact_lock(hashtext('faces:' || p_event_id::text));
  if not exists (select 1 from event_photos where id = p_photo_id and event_id = p_event_id and tenant_id = p_tenant_id) then
    raise exception 'PHOTO_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- 8 nearest centroids, then check their exemplars too.
  for v_c in
    select c.id, c.exemplar_embeddings, (1 - (c.centroid_embedding <=> v_emb))::real as sim
      from person_clusters c where c.event_id = p_event_id
     order by c.centroid_embedding <=> v_emb limit 8
  loop
    v_sim := v_c.sim;
    select greatest(v_sim, coalesce(max((1 - ((e.value)::text::vector(512) <=> v_emb))::real), -1))
      into v_sim from jsonb_array_elements(v_c.exemplar_embeddings) e;
    if v_sim > v_best_sim then v_best_sim := v_sim; v_best_id := v_c.id; end if;
  end loop;

  if v_best_id is null or v_best_sim < p_threshold then
    insert into person_clusters (tenant_id, event_id, avatar_r2_key, avatar_url, avatar_confidence, centroid_embedding, embedding_sum, exemplar_embeddings, photo_count)
    values (p_tenant_id, p_event_id, p_avatar_r2_key, p_avatar_url, p_confidence, v_emb, v_emb, jsonb_build_array(v_emb::text::jsonb), 1)
    returning id into v_best_id;
    v_new := true;
    v_needs := true;
  else
    select (p_confidence > c.avatar_confidence + 0.02) or c.avatar_url is null into v_needs from person_clusters c where c.id = v_best_id;
    select exists (select 1 from detected_faces where person_cluster_id = v_best_id and photo_id = p_photo_id) into v_dupe_photo;
    update person_clusters c set
      embedding_sum = c.embedding_sum + v_emb,
      centroid_embedding = l2_normalize(c.embedding_sum + v_emb),
      photo_count = c.photo_count + case when v_dupe_photo then 0 else 1 end,
      -- keep a few looks that differ from the centroid (e.g. haldi vs reception)
      exemplar_embeddings = case
        when jsonb_array_length(c.exemplar_embeddings) < 5 and (1 - (c.centroid_embedding <=> v_emb)) < 0.75
          then c.exemplar_embeddings || jsonb_build_array(v_emb::text::jsonb)
        else c.exemplar_embeddings end,
      avatar_url = case when p_confidence > c.avatar_confidence and p_avatar_url is not null then p_avatar_url else c.avatar_url end,
      avatar_r2_key = case when p_confidence > c.avatar_confidence and p_avatar_r2_key is not null then p_avatar_r2_key else c.avatar_r2_key end,
      avatar_confidence = greatest(c.avatar_confidence, p_confidence)
    where c.id = v_best_id;
  end if;

  insert into detected_faces (tenant_id, event_id, photo_id, person_cluster_id, bbox, embedding, confidence)
  values (p_tenant_id, p_event_id, p_photo_id, v_best_id, p_bbox, v_emb, p_confidence)
  returning id into v_face_id;

  return jsonb_build_object('face_id', v_face_id, 'cluster_id', v_best_id, 'created', v_new, 'needs_avatar', v_needs, 'similarity', v_best_sim);
end $$;

/* Merges two people of the same event (e.g. one person split by heavy makeup). Returns old avatar key to delete. */
create function public.merge_person_clusters(p_source_cluster_id uuid, p_target_cluster_id uuid, p_tenant_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_s person_clusters%rowtype;
  v_t person_clusters%rowtype;
begin
  if p_source_cluster_id = p_target_cluster_id then raise exception 'SAME_PERSON' using errcode = '22023'; end if;
  select * into v_s from person_clusters where id = p_source_cluster_id and tenant_id = p_tenant_id for update;
  select * into v_t from person_clusters where id = p_target_cluster_id and tenant_id = p_tenant_id for update;
  if v_s.id is null or v_t.id is null or v_s.event_id <> v_t.event_id then
    raise exception 'PERSON_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtext('faces:' || v_t.event_id::text));

  update detected_faces set person_cluster_id = v_t.id where person_cluster_id = v_s.id;
  update person_clusters set
    embedding_sum = v_t.embedding_sum + v_s.embedding_sum,
    centroid_embedding = l2_normalize(v_t.embedding_sum + v_s.embedding_sum),
    photo_count = (select count(distinct photo_id) from detected_faces where person_cluster_id = v_t.id),
    exemplar_embeddings = (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select x from jsonb_array_elements(v_t.exemplar_embeddings || v_s.exemplar_embeddings) x limit 5) q),
    label = coalesce(v_t.label, v_s.label),
    role_tag = coalesce(v_t.role_tag, v_s.role_tag),
    avatar_url = case when v_s.avatar_confidence > v_t.avatar_confidence then v_s.avatar_url else v_t.avatar_url end,
    avatar_r2_key = case when v_s.avatar_confidence > v_t.avatar_confidence then v_s.avatar_r2_key else v_t.avatar_r2_key end,
    avatar_confidence = greatest(v_s.avatar_confidence, v_t.avatar_confidence),
    is_hidden = v_t.is_hidden and v_s.is_hidden
  where id = v_t.id;
  delete from person_clusters where id = v_s.id;

  return jsonb_build_object('target_id', v_t.id,
    'orphan_avatar_key', case when v_s.avatar_confidence > v_t.avatar_confidence then v_t.avatar_r2_key else v_s.avatar_r2_key end);
end $$;

/*
  Burst stacks: photos from the same camera within 3 s that look alike (64-bit dHash, ≤ 10 bits apart)
  share a burst_group_id; only the sharpest one is the cover.
*/
create function public.assign_burst_group(p_photo_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_p     event_photos%rowtype;
  v_group uuid;
begin
  select * into v_p from event_photos where id = p_photo_id;
  if v_p.id is null or v_p.phash is null or v_p.captured_at_original is null then return null; end if;
  perform pg_advisory_xact_lock(hashtext('burst:' || v_p.event_id::text));

  select o.burst_group_id into v_group from event_photos o
   where o.event_id = v_p.event_id and o.id <> v_p.id and o.phash is not null
     and o.camera_make_model is not distinct from v_p.camera_make_model
     and o.captured_at_original between v_p.captured_at_original - interval '3 seconds' and v_p.captured_at_original + interval '3 seconds'
     and bit_count((o.phash # v_p.phash)::bit(64)) <= 10
   order by o.burst_group_id nulls last, abs(extract(epoch from o.captured_at_original - v_p.captured_at_original))
   limit 1;
  if not found then return null; end if;

  if v_group is null then
    v_group := gen_random_uuid();
    -- the neighbour had no group yet: pull in every look-alike neighbour within the window
    update event_photos o set burst_group_id = v_group
     where o.event_id = v_p.event_id and o.phash is not null and o.burst_group_id is null
       and o.camera_make_model is not distinct from v_p.camera_make_model
       and o.captured_at_original between v_p.captured_at_original - interval '3 seconds' and v_p.captured_at_original + interval '3 seconds'
       and bit_count((o.phash # v_p.phash)::bit(64)) <= 10;
  end if;
  update event_photos set burst_group_id = v_group where id = v_p.id;
  update event_photos o set is_burst_cover = (o.id = (
      select id from event_photos where burst_group_id = v_group order by sharpness_score desc, captured_at_original, id limit 1))
   where o.burst_group_id = v_group;
  return v_group;
end $$;

-- Deleting a photo: only the people in that photo lose a count (O(faces in photo), safe for huge events).
create function public.before_event_photo_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  with hit as (select distinct person_cluster_id id from detected_faces where photo_id = old.id and person_cluster_id is not null)
  update person_clusters c set photo_count = c.photo_count - 1 from hit where c.id = hit.id;
  delete from person_clusters c
   where c.photo_count <= 0 and c.id in (select person_cluster_id from detected_faces where photo_id = old.id);
  return old;
end $$;
create trigger event_photos_before_delete before delete on public.event_photos
  for each row execute function public.before_event_photo_delete();

-- A deleted burst cover hands the cover to the next-sharpest frame.
create function public.after_event_photo_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.burst_group_id is not null and old.is_burst_cover then
    update event_photos o set is_burst_cover = (o.id = (
        select id from event_photos where burst_group_id = old.burst_group_id order by sharpness_score desc, id limit 1))
     where o.burst_group_id = old.burst_group_id;
  end if;
  return null;
end $$;
create trigger event_photos_after_delete after delete on public.event_photos
  for each row execute function public.after_event_photo_delete();

revoke all on function public.match_or_create_person_cluster(uuid, uuid, uuid, vector, jsonb, text, text, real, real) from public, anon, authenticated;
revoke all on function public.merge_person_clusters(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.assign_burst_group(uuid) from public, anon, authenticated;
grant execute on function public.match_or_create_person_cluster(uuid, uuid, uuid, vector, jsonb, text, text, real, real) to service_role;
grant execute on function public.merge_person_clusters(uuid, uuid, uuid) to service_role;
grant execute on function public.assign_burst_group(uuid) to service_role;
