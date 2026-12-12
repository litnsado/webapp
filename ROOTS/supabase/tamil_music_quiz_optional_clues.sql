-- Permit source rounds without a verified film title and expose only clue availability.
alter table public.portal_music_rounds alter column movie_answer drop not null;
alter table public.portal_music_rounds drop constraint if exists portal_music_clue_choices_valid;
alter table public.portal_music_rounds add constraint portal_music_clue_choices_valid check (
  (movie_answer is null and cardinality(clue_distractors) = 0)
  or (movie_answer is not null and cardinality(clue_distractors) = 3
      and array_position(clue_distractors, null) is null
      and not (movie_answer = any(clue_distractors)))
);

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

create or replace function public.portal_music_save(p_id uuid,p_sort_order integer,p_audio_path text,p_song_answer text,
  p_movie_answer text,p_distractors text[],p_published boolean)
returns uuid language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ declare v_id uuid; v_distractors text[]:=coalesce(p_distractors,'{}'::text[]); begin
  if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
  if p_sort_order not between 1 and 999 or p_audio_path not like 'music/%'
    or char_length(btrim(coalesce(p_song_answer,''))) not between 1 and 160
    or (p_movie_answer is not null and char_length(btrim(p_movie_answer)) not between 1 and 160)
    or (p_movie_answer is null and cardinality(v_distractors)<>0)
    or (p_movie_answer is not null and cardinality(v_distractors)<>3)
    or exists(select 1 from unnest(v_distractors) d where char_length(btrim(d)) not between 1 and 160)
    or array_position(v_distractors,null) is not null
    or exists(select d from unnest(v_distractors) d group by d having count(*)>1)
    or (p_movie_answer is not null and p_movie_answer=any(v_distractors)) then
    raise exception 'Enter a song answer and either no clue, or a movie answer with three different distractors.';
  end if;
  if p_id is null then
    insert into public.portal_music_rounds(sort_order,audio_path,song_answer,movie_answer,clue_distractors,published)
      values(p_sort_order,p_audio_path,btrim(p_song_answer),nullif(btrim(p_movie_answer),''),v_distractors,p_published) returning id into v_id;
  else
    update public.portal_music_rounds set sort_order=p_sort_order,audio_path=p_audio_path,song_answer=btrim(p_song_answer),
      movie_answer=nullif(btrim(p_movie_answer),''),clue_distractors=v_distractors,published=p_published,updated_at=now()
      where id=p_id returning id into v_id;
    if v_id is null then raise exception 'Round not found.'; end if;
  end if;
  return v_id;
end $$;
