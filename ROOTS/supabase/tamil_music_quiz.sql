-- Tamil Music Quiz for the existing ROOTS Games Arena.
-- Answer keys and scoring remain server-side; participants receive only published audio metadata.

create table if not exists public.portal_music_rounds (
  id uuid primary key default gen_random_uuid(),
  sort_order integer not null default 1,
  audio_path text not null,
  song_answer text not null check (char_length(btrim(song_answer)) between 1 and 160),
  movie_answer text check (movie_answer is null or char_length(btrim(movie_answer)) between 1 and 160),
  clue_distractors text[] not null default '{}',
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint portal_music_clue_choices_valid check (
    ((movie_answer is null and cardinality(clue_distractors) = 0)
    or (movie_answer is not null and cardinality(clue_distractors) = 3
    and array_position(clue_distractors, null) is null
    and not (movie_answer = any(clue_distractors))))
  ),
  constraint portal_music_audio_path_valid check (audio_path like 'music/%')
);
create index if not exists portal_music_rounds_order_idx
  on public.portal_music_rounds(published, sort_order, created_at);

create table if not exists public.portal_music_answers (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.portal_music_rounds(id) on delete cascade,
  participant_id uuid not null references public.portal_participants(id) on delete cascade,
  answer text not null check (char_length(btrim(answer)) between 1 and 160),
  is_correct boolean not null,
  similarity numeric(5,4) not null check (similarity between 0 and 1),
  submitted_at timestamptz not null default now(),
  unique(round_id, participant_id)
);
create index if not exists portal_music_answers_participant_idx
  on public.portal_music_answers(participant_id, round_id);

-- Allow rounds imported from source material that has no verified movie clue.
alter table public.portal_music_rounds alter column movie_answer drop not null;
alter table public.portal_music_rounds drop constraint if exists portal_music_clue_choices_valid;
alter table public.portal_music_rounds add constraint portal_music_clue_choices_valid check (
  (movie_answer is null and cardinality(clue_distractors) = 0)
  or (movie_answer is not null and cardinality(clue_distractors) = 3
      and array_position(clue_distractors, null) is null
      and not (movie_answer = any(clue_distractors)))
);
alter table public.portal_music_rounds enable row level security;
alter table public.portal_music_answers enable row level security;
revoke all on public.portal_music_rounds, public.portal_music_answers from public, anon, authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('roots-music-quiz', 'roots-music-quiz', false, 52428800,
        array['audio/mpeg','audio/ogg','application/ogg','audio/wav','audio/x-wav','audio/mp4','audio/x-m4a','audio/aac','audio/webm'])
on conflict (id) do update set public=false, file_size_limit=52428800,
  allowed_mime_types=excluded.allowed_mime_types;

-- Storage policies cannot read the answer-key table directly because browser
-- roles intentionally have no table grants. This narrow helper exposes only a
-- yes/no check for published audio paths.
create or replace function public.portal_music_can_read_audio(p_name text)
returns boolean language sql stable security definer set search_path=pg_catalog,auth,public
as $$
  select auth.uid() is not null
    and exists(select 1 from public.portal_participants p where p.auth_user_id=auth.uid())
    and exists(select 1 from public.portal_music_rounds r where r.audio_path=p_name and r.published)
$$;
revoke all on function public.portal_music_can_read_audio(text) from public,anon;
grant execute on function public.portal_music_can_read_audio(text) to authenticated;

drop policy if exists roots_music_audio_read on storage.objects;
create policy roots_music_audio_read on storage.objects
  for select to authenticated using (
    bucket_id='roots-music-quiz'
    and (select public.portal_music_can_read_audio(name))
  );
drop policy if exists roots_music_audio_admin_insert on storage.objects;
create policy roots_music_audio_admin_insert on storage.objects
  for insert to authenticated with check (
    bucket_id='roots-music-quiz' and name like 'music/%' and (select public.portal_is_admin())
  );
drop policy if exists roots_music_audio_admin_update on storage.objects;
create policy roots_music_audio_admin_update on storage.objects
  for update to authenticated using (
    bucket_id='roots-music-quiz' and (select public.portal_is_admin())
  ) with check (bucket_id='roots-music-quiz' and name like 'music/%' and (select public.portal_is_admin()));
drop policy if exists roots_music_audio_admin_delete on storage.objects;
create policy roots_music_audio_admin_delete on storage.objects
  for delete to authenticated using (
    bucket_id='roots-music-quiz' and (select public.portal_is_admin())
  );

create or replace function public.portal_music_similarity(p_guess text, p_answer text)
returns numeric language plpgsql immutable strict set search_path=pg_catalog,public
as $$
declare
  a text := regexp_replace(lower(btrim(p_guess)), '[[:space:][:punct:]]', '', 'g');
  b text := regexp_replace(lower(btrim(p_answer)), '[[:space:][:punct:]]', '', 'g');
  aa text[]; bb text[]; previous_row integer[]; current_row integer[];
  n integer; m integer; i integer; j integer; cost integer; distance integer;
begin
  if a=b then return 1; end if;
  aa := string_to_array(a, null); bb := string_to_array(b, null);
  n := coalesce(array_length(aa,1),0); m := coalesce(array_length(bb,1),0);
  if greatest(n,m)=0 then return 1; end if;
  if least(n,m)=0 then return 0; end if;
  previous_row := array_fill(0, array[m+1]);
  for j in 0..m loop previous_row[j+1] := j; end loop;
  for i in 1..n loop
    current_row := array_fill(0, array[m+1]); current_row[1] := i;
    for j in 1..m loop
      cost := case when aa[i]=bb[j] then 0 else 1 end;
      current_row[j+1] := least(current_row[j]+1, previous_row[j+1]+1, previous_row[j]+cost);
    end loop;
    previous_row := current_row;
  end loop;
  distance := previous_row[m+1];
  return greatest(0, 1 - distance::numeric/greatest(n,m));
end $$;
revoke all on function public.portal_music_similarity(text,text) from public, anon, authenticated;

create or replace function public.portal_music_rounds()
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ declare v_participant uuid; begin
  select id into v_participant from public.portal_participants where auth_user_id=auth.uid();
  if v_participant is null then raise exception 'Join the Games Arena before playing.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',r.id,'sort_order',r.sort_order,'audio_path',r.audio_path,
    'answered',exists(select 1 from public.portal_music_answers a where a.round_id=r.id and a.participant_id=v_participant),
    'has_clue',r.movie_answer is not null
  ) order by r.sort_order,r.created_at) from public.portal_music_rounds r where r.published),'[]'::jsonb);
end $$;

create or replace function public.portal_music_clue(p_round_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ declare v_participant uuid; v_choices jsonb; begin
  select id into v_participant from public.portal_participants where auth_user_id=auth.uid();
  if v_participant is null then raise exception 'Join the Games Arena before requesting a clue.'; end if;
  select jsonb_agg(choice order by random()) into v_choices from (
    select r.movie_answer as choice from public.portal_music_rounds r where r.id=p_round_id and r.published
    union all
    select unnest(r.clue_distractors) from public.portal_music_rounds r where r.id=p_round_id and r.published
  ) options;
  if v_choices is null or jsonb_array_length(v_choices)<>4 then raise exception 'No verified movie clue is available for this round.'; end if;
  return v_choices;
end $$;

create or replace function public.portal_music_submit(p_round_id uuid, p_answer text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$
declare v_participant uuid; v_answer text:=left(btrim(coalesce(p_answer,'')),160); v_key text; v_similarity numeric; v_correct boolean;
begin
  select id into v_participant from public.portal_participants where auth_user_id=auth.uid();
  if v_participant is null then raise exception 'Join the Games Arena before submitting an answer.'; end if;
  if char_length(v_answer)<1 then raise exception 'Enter the song title first.'; end if;
  select song_answer into v_key from public.portal_music_rounds where id=p_round_id and published;
  if v_key is null then raise exception 'This round is unavailable.'; end if;
  if exists(select 1 from public.portal_music_answers where round_id=p_round_id and participant_id=v_participant) then
    raise exception 'You already submitted an answer for this round.';
  end if;
  v_similarity:=public.portal_music_similarity(v_answer,v_key);
  v_correct:=v_similarity>=0.60;
  insert into public.portal_music_answers(round_id,participant_id,answer,is_correct,similarity)
    values(p_round_id,v_participant,v_answer,v_correct,v_similarity);
  return jsonb_build_object('submitted',true);
end $$;

create or replace function public.portal_music_review()
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ declare v_participant uuid; v_total integer; v_answered integer; begin
  select id into v_participant from public.portal_participants where auth_user_id=auth.uid();
  if v_participant is null then raise exception 'Join the Games Arena before viewing results.'; end if;
  select count(*) into v_total from public.portal_music_rounds where published;
  select count(*) into v_answered from public.portal_music_answers a
    join public.portal_music_rounds r on r.id=a.round_id and r.published where a.participant_id=v_participant;
  if v_total=0 or v_answered<v_total then raise exception 'Complete every published round to review the answer key.'; end if;
  return jsonb_build_object(
    'score',(select count(*)*10 from public.portal_music_answers a join public.portal_music_rounds r on r.id=a.round_id and r.published where a.participant_id=v_participant and a.is_correct),
    'rounds',(select jsonb_agg(jsonb_build_object('round',r.sort_order,'answer',a.answer,'actual',r.song_answer,'correct',a.is_correct) order by r.sort_order,r.created_at)
      from public.portal_music_answers a join public.portal_music_rounds r on r.id=a.round_id and r.published where a.participant_id=v_participant)
  );
end $$;

create or replace function public.portal_music_admin_list()
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ begin
  if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'sort_order',r.sort_order,'audio_path',r.audio_path,
    'song_answer',r.song_answer,'movie_answer',r.movie_answer,'clue_distractors',r.clue_distractors,'published',r.published,
    'answer_count',(select count(*) from public.portal_music_answers a where a.round_id=r.id)) order by r.sort_order,r.created_at)
    from public.portal_music_rounds r),'[]'::jsonb);
end $$;

create or replace function public.portal_music_save(p_id uuid,p_sort_order integer,p_audio_path text,p_song_answer text,
  p_movie_answer text,p_distractors text[],p_published boolean)
returns uuid language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ declare v_id uuid; begin
  if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
  if p_sort_order not between 1 and 999 or p_audio_path not like 'music/%'
    or char_length(btrim(coalesce(p_song_answer,''))) not between 1 and 160
    or (p_movie_answer is not null and char_length(btrim(p_movie_answer)) not between 1 and 160)
    or (p_movie_answer is null and coalesce(cardinality(p_distractors),0)<>0)
    or (p_movie_answer is not null and coalesce(cardinality(p_distractors),0)<>3)
    or exists(select 1 from unnest(p_distractors) d where char_length(btrim(d)) not between 1 and 160)
    or array_position(p_distractors,null) is not null
    or exists(select d from unnest(p_distractors) d group by d having count(*)>1)
    or (p_movie_answer is not null and p_movie_answer=any(p_distractors)) then raise exception 'Enter a song answer and either no clue, or a movie answer with three different distractors.'; end if;
  if p_id is null then
    insert into public.portal_music_rounds(sort_order,audio_path,song_answer,movie_answer,clue_distractors,published)
      values(p_sort_order,p_audio_path,btrim(p_song_answer),btrim(p_movie_answer),p_distractors,p_published) returning id into v_id;
  else
    update public.portal_music_rounds set sort_order=p_sort_order,audio_path=p_audio_path,song_answer=btrim(p_song_answer),
      movie_answer=btrim(p_movie_answer),clue_distractors=p_distractors,published=p_published,updated_at=now()
      where id=p_id returning id into v_id;
    if v_id is null then raise exception 'Round not found.'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.portal_music_publish(p_id uuid,p_published boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ begin
  if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
  update public.portal_music_rounds set published=p_published,updated_at=now() where id=p_id;
  if not found then raise exception 'Round not found.'; end if;
  return true;
end $$;

create or replace function public.portal_music_delete(p_id uuid)
returns text language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ declare v_path text; begin
  if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
  delete from public.portal_music_rounds where id=p_id returning audio_path into v_path;
  if v_path is null then raise exception 'Round not found.'; end if;
  return v_path;
end $$;

revoke all on function public.portal_music_rounds() from public,anon;
revoke all on function public.portal_music_clue(uuid) from public,anon;
revoke all on function public.portal_music_submit(uuid,text) from public,anon;
revoke all on function public.portal_music_review() from public,anon;
revoke all on function public.portal_music_admin_list() from public,anon;
revoke all on function public.portal_music_save(uuid,integer,text,text,text,text[],boolean) from public,anon;
revoke all on function public.portal_music_publish(uuid,boolean) from public,anon;
revoke all on function public.portal_music_delete(uuid) from public,anon;
grant execute on function public.portal_music_rounds() to authenticated;
grant execute on function public.portal_music_clue(uuid) to authenticated;
grant execute on function public.portal_music_submit(uuid,text) to authenticated;
grant execute on function public.portal_music_review() to authenticated;
grant execute on function public.portal_music_admin_list() to authenticated;
grant execute on function public.portal_music_save(uuid,integer,text,text,text,text[],boolean) to authenticated;
grant execute on function public.portal_music_publish(uuid,boolean) to authenticated;
grant execute on function public.portal_music_delete(uuid) to authenticated;
