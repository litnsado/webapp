-- Games Arena round workflow v2. Additive migration; treasure-hunt tables are untouched.
alter table public.portal_sessions drop constraint if exists portal_sessions_status_check;
alter table public.portal_sessions add constraint portal_sessions_status_check check (status in ('idle','lobby','live','paused','ended'));
alter table public.portal_sessions add column if not exists participants_confirmed boolean not null default false;

create table if not exists public.portal_session_participants (
 game_key text not null references public.portal_sessions(game_key) on delete cascade,
 participant_id uuid not null references public.portal_participants(id) on delete cascade,
 selected boolean not null default true,
 confirmed_at timestamptz not null default now(),
 primary key(game_key,participant_id)
);
alter table public.portal_session_participants enable row level security;
revoke all on public.portal_session_participants from anon,authenticated;

create table if not exists public.portal_leaderboard (
 game_key text not null,
 participant_id uuid not null references public.portal_participants(id) on delete cascade,
 display_name text not null,
 points integer not null default 0,
 published_at timestamptz not null default now(),
 primary key(game_key,participant_id)
);
alter table public.portal_leaderboard enable row level security;
revoke all on public.portal_leaderboard from anon,authenticated;

create or replace function public.portal_initiate(p_game_key text,p_prompt text default '') returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 if p_game_key not in ('hot-seat','blind-artist','60-second') then raise exception 'Unknown game.'; end if;
 delete from public.portal_session_participants where game_key=p_game_key;
 update public.portal_sessions set status='lobby',prompt=left(btrim(coalesce(p_prompt,'')),180),started_at=null,ended_at=null,participants_confirmed=false,updated_at=now() where game_key=p_game_key;
 return jsonb_build_object('initiated',true);
end $$;

create or replace function public.portal_confirm_participants(p_game_key text,p_participant_ids uuid[]) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_count integer;
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 if not exists(select 1 from public.portal_sessions where game_key=p_game_key and status='lobby') then raise exception 'Open the lobby before confirming participants.'; end if;
 if coalesce(array_length(p_participant_ids,1),0)=0 then raise exception 'Select at least one participant.'; end if;
 delete from public.portal_session_participants where game_key=p_game_key;
 insert into public.portal_session_participants(game_key,participant_id) select p_game_key,p.id from public.portal_participants p where p.id=any(p_participant_ids);
 get diagnostics v_count=row_count;
 if v_count=0 then raise exception 'No valid participants were selected.'; end if;
 update public.portal_sessions set participants_confirmed=true,updated_at=now() where game_key=p_game_key;
 return jsonb_build_object('confirmed',true,'count',v_count);
end $$;

create or replace function public.portal_start(p_game_key text,p_prompt text default '') returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 if p_game_key not in ('hot-seat','blind-artist','60-second') then raise exception 'Unknown game.'; end if;
 if not exists(select 1 from public.portal_sessions where game_key=p_game_key and status='lobby' and participants_confirmed) then raise exception 'Initiate the lobby and confirm participants first.'; end if;
 update public.portal_sessions set status='live',prompt=coalesce(nullif(left(btrim(coalesce(p_prompt,'')),180),''),prompt),started_at=now(),ended_at=null,updated_at=now() where game_key=p_game_key;
 return jsonb_build_object('started',true);
end $$;

create or replace function public.portal_pause(p_game_key text,p_pause boolean) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 update public.portal_sessions set status=case when p_pause then 'paused' else 'live' end,updated_at=now()
 where game_key=p_game_key and status=case when p_pause then 'live' else 'paused' end;
 if not found then raise exception 'This round cannot be paused or resumed in its current state.'; end if;
 return jsonb_build_object('paused',p_pause);
end $$;

create or replace function public.portal_end(p_game_key text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 if p_game_key not in ('hot-seat','blind-artist','60-second') then raise exception 'Unknown game.'; end if;
 update public.portal_sessions set status='ended',ended_at=now(),updated_at=now() where game_key=p_game_key and status in ('lobby','live','paused');
 if not found then raise exception 'There is no open round to end.'; end if;
 if p_game_key='hot-seat' then update public.portal_display set question_id=null,updated_at=now() where singleton; end if;
 return jsonb_build_object('ended',true);
end $$;

create or replace function public.portal_publish_results(p_game_key text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_count integer;
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 if not exists(select 1 from public.portal_sessions where game_key=p_game_key and status='ended') then raise exception 'End the round before publishing results.'; end if;
 insert into public.portal_leaderboard(game_key,participant_id,display_name,points,published_at)
 select p_game_key,p.id,p.display_name,coalesce(s.points,0),now()
 from public.portal_session_participants sp join public.portal_participants p on p.id=sp.participant_id
 left join public.portal_scores s on s.participant_id=p.id where sp.game_key=p_game_key and sp.selected
 on conflict(game_key,participant_id) do update set display_name=excluded.display_name,points=excluded.points,published_at=now();
 get diagnostics v_count=row_count;
 return jsonb_build_object('published',true,'count',v_count);
end $$;

create or replace function public.portal_state() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,auth,public as $$
declare v_admin boolean:=public.portal_is_admin(); v_me jsonb; v_questions jsonb:='[]'; v_participants jsonb:='[]'; v_drawings jsonb:='[]'; v_submissions jsonb:='[]'; v_roster jsonb:='[]'; v_board jsonb:='[]';
begin
 select jsonb_build_object('id',id,'display_name',display_name,'is_guest',is_guest) into v_me from public.portal_participants where auth_user_id=auth.uid();
 if v_admin then
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'is_guest',is_guest) order by joined_at),'[]') into v_participants from public.portal_participants;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_text',question_text,'status',status,'created_at',created_at) order by created_at),'[]') into v_questions from public.portal_questions where status in ('pending','approved');
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'image_data',image_data,'participant_id',participant_id) order by created_at desc),'[]') into v_drawings from public.portal_drawings where created_at>now()-interval '8 hours';
  select coalesce(jsonb_agg(jsonb_build_object('game_key',game_key,'participant_id',participant_id,'answer',answer,'created_at',created_at) order by created_at desc),'[]') into v_submissions from public.portal_submissions where created_at>now()-interval '8 hours';
  select coalesce(jsonb_agg(jsonb_build_object('game_key',game_key,'participant_id',participant_id,'selected',selected)),'[]') into v_roster from public.portal_session_participants;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('game_key',game_key,'display_name',display_name,'points',points,'published_at',published_at) order by points desc,display_name),'[]') into v_board from public.portal_leaderboard;
 return jsonb_build_object('me',v_me,'is_admin',v_admin,'sessions',(select coalesce(jsonb_agg(to_jsonb(s)),'[]') from public.portal_sessions s),
 'participants',v_participants,'questions',v_questions,'drawings',v_drawings,'submissions',v_submissions,'session_roster',v_roster,'leaderboard',v_board,
 'scores',(select coalesce(jsonb_agg(jsonb_build_object('display_name',p.display_name,'points',s.points) order by s.points desc,p.display_name),'[]') from public.portal_scores s join public.portal_participants p on p.id=s.participant_id),
 'display_question',(select jsonb_build_object('text',q.question_text) from public.portal_display d join public.portal_questions q on q.id=d.question_id where d.singleton));
end $$;

create or replace function public.portal_submit_question(p_text text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_participant uuid;
begin
 select id into v_participant from public.portal_participants where auth_user_id=auth.uid();
 if v_participant is null then raise exception 'Join the arena before sending a question.'; end if;
 if not exists(select 1 from public.portal_sessions s join public.portal_session_participants sp on sp.game_key=s.game_key where s.game_key='hot-seat' and s.status='live' and sp.participant_id=v_participant and sp.selected) then raise exception 'You are not in the confirmed player list for this round.'; end if;
 if char_length(btrim(coalesce(p_text,''))) not between 3 and 500 then raise exception 'Write a question between 3 and 500 characters.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text || ':hot-seat',0));
 if (select count(*) from public.portal_question_attempts where auth_user_id=auth.uid() and attempted_at>now()-interval '10 minutes')>=5 then raise exception 'Please wait before sending another question.'; end if;
 insert into public.portal_question_attempts(auth_user_id) values(auth.uid());
 insert into public.portal_questions(question_text) values(btrim(p_text)); return jsonb_build_object('submitted',true);
end $$;

create or replace function public.portal_submit_drawing(p_strokes text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_participant uuid;
begin
 select id into v_participant from public.portal_participants where auth_user_id=auth.uid();
 if v_participant is null then raise exception 'Join the arena first.'; end if;
 if not exists(select 1 from public.portal_sessions s join public.portal_session_participants sp on sp.game_key=s.game_key where s.game_key='blind-artist' and s.status='live' and sp.participant_id=v_participant and sp.selected) then raise exception 'You are not in the confirmed player list for this round.'; end if;
 if coalesce(length(p_strokes),0)>500000 or p_strokes not like 'data:image/%;base64,%' then raise exception 'Drawing file is too large or invalid.'; end if;
 insert into public.portal_drawings(participant_id,image_data) values(v_participant,p_strokes); return jsonb_build_object('submitted',true);
end $$;

create or replace function public.portal_submit_challenge(p_answer text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_participant uuid; v_game text;
begin
 select id into v_participant from public.portal_participants where auth_user_id=auth.uid();
 select s.game_key into v_game from public.portal_sessions s join public.portal_session_participants sp on sp.game_key=s.game_key
 where s.game_key='60-second' and s.status='live' and sp.participant_id=v_participant and sp.selected limit 1;
 if v_participant is null then raise exception 'Join the arena first.'; end if;
 if v_game is null then raise exception 'You are not in the confirmed player list for this round.'; end if;
 if char_length(btrim(coalesce(p_answer,''))) not between 1 and 300 then raise exception 'Enter a result.'; end if;
 insert into public.portal_submissions(game_key,participant_id,answer) values(v_game,v_participant,btrim(p_answer)); return jsonb_build_object('submitted',true);
end $$;

revoke all on function public.portal_initiate(text,text),public.portal_confirm_participants(text,uuid[]),public.portal_pause(text,boolean),public.portal_publish_results(text) from public,anon;
grant execute on function public.portal_initiate(text,text),public.portal_confirm_participants(text,uuid[]),public.portal_pause(text,boolean),public.portal_publish_results(text) to authenticated;
