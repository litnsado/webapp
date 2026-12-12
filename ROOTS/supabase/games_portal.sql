-- ROOTS Games Portal. Additive migration; does not alter The Last Attendance schema.
-- Apply after the existing ROOTS base schema. Admins use public.admins and public.is_admin().
create extension if not exists pgcrypto;

create table if not exists public.portal_participants (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  is_guest boolean not null default false,
  joined_at timestamptz not null default now()
);
create table if not exists public.portal_sessions (
  game_key text primary key check (game_key in ('hot-seat','blind-artist','60-second')),
  status text not null default 'idle' check (status in ('idle','live','ended')),
  prompt text not null default '',
  started_at timestamptz,
  ended_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.portal_sessions(game_key) values ('hot-seat'),('blind-artist'),('60-second') on conflict do nothing;
create table if not exists public.portal_questions (
  id uuid primary key default gen_random_uuid(),
  session_key text not null default 'hot-seat' references public.portal_sessions(game_key),
  question_text text not null check (char_length(btrim(question_text)) between 3 and 500),
  status text not null default 'pending' check (status in ('pending','approved','rejected','displayed')),
  created_at timestamptz not null default now()
);
-- Keep submitter identity separate so even Game Masters cannot discover it through the Data API.
create table if not exists public.portal_question_attempts (
  id bigint generated always as identity primary key,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index if not exists portal_question_attempts_recent_idx
  on public.portal_question_attempts(auth_user_id,attempted_at desc);
create table if not exists public.portal_display (
  singleton boolean primary key default true check(singleton),
  question_id uuid references public.portal_questions(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.portal_display(singleton) values(true) on conflict do nothing;
create table if not exists public.portal_scores (
  participant_id uuid primary key references public.portal_participants(id) on delete cascade,
  points integer not null default 0 check(points >= 0),
  updated_at timestamptz not null default now()
);
create table if not exists public.portal_drawings (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.portal_participants(id) on delete cascade,
  image_data text not null check (char_length(image_data) <= 500000),
  created_at timestamptz not null default now()
);
create table if not exists public.portal_submissions (
  id uuid primary key default gen_random_uuid(),
  game_key text not null check (game_key in ('blind-artist','60-second')),
  participant_id uuid not null references public.portal_participants(id) on delete cascade,
  answer text not null check (char_length(btrim(answer)) between 1 and 300),
  created_at timestamptz not null default now()
);

alter table public.portal_participants enable row level security;
alter table public.portal_sessions enable row level security;
alter table public.portal_questions enable row level security;
alter table public.portal_question_attempts enable row level security;
alter table public.portal_display enable row level security;
alter table public.portal_scores enable row level security;
alter table public.portal_drawings enable row level security;
alter table public.portal_submissions enable row level security;
revoke all on public.portal_participants,public.portal_sessions,public.portal_questions,public.portal_display,
  public.portal_scores,public.portal_drawings,public.portal_submissions,public.portal_question_attempts from anon,authenticated;

create or replace function public.portal_is_admin() returns boolean
language sql stable security definer set search_path=pg_catalog,auth,public
as $$ select auth.uid() is not null and public.is_admin() $$;
revoke all on function public.portal_is_admin() from public,anon;
grant execute on function public.portal_is_admin() to authenticated;

-- Realtime SELECT access is limited by these policies; no browser role receives write grants.
create policy portal_sessions_live_read on public.portal_sessions
  for select to authenticated using (true);
create policy portal_scores_live_read on public.portal_scores
  for select to authenticated using (true);
create policy portal_display_live_read on public.portal_display
  for select to authenticated using (true);
create policy portal_participants_admin_read on public.portal_participants
  for select to authenticated using ((select public.portal_is_admin()));
create policy portal_questions_admin_read on public.portal_questions
  for select to authenticated using ((select public.portal_is_admin()));
create policy portal_drawings_admin_read on public.portal_drawings
  for select to authenticated using ((select public.portal_is_admin()));
create policy portal_submissions_admin_read on public.portal_submissions
  for select to authenticated using ((select public.portal_is_admin()));
grant select on public.portal_sessions,public.portal_scores,public.portal_display,
  public.portal_participants,public.portal_questions,public.portal_drawings,public.portal_submissions to authenticated;

create or replace function public.portal_join(p_display_name text,p_guest boolean default false) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public
as $$
declare v_name text; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to join the arena.'; end if;
  v_name:=btrim(coalesce(p_display_name,''));
  if char_length(v_name) not between 1 and 60 then raise exception 'Enter a name between 1 and 60 characters.'; end if;
  if not coalesce(p_guest,false) then
    select btrim(concat_ws(' ',first_name,second_name)) into v_name from public.profiles
      where owner_id=auth.uid() and status='Approved' limit 1;
    if v_name is null or v_name='' then raise exception 'We could not find an approved ROOTS profile. Join as a reunion guest instead.'; end if;
  end if;
  insert into public.portal_participants(auth_user_id,display_name,is_guest) values(auth.uid(),v_name,coalesce(p_guest,false))
  on conflict(auth_user_id) do update set display_name=excluded.display_name,is_guest=excluded.is_guest
  returning id into v_id;
  return jsonb_build_object('id',v_id,'display_name',v_name,'is_guest',coalesce(p_guest,false));
end $$;
revoke all on function public.portal_join(text,boolean) from public,anon;
grant execute on function public.portal_join(text,boolean) to authenticated;

create or replace function public.portal_state() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $$
declare v_admin boolean:=public.portal_is_admin(); v_me jsonb; v_questions jsonb:='[]'; v_participants jsonb:='[]'; v_drawings jsonb:='[]'; v_submissions jsonb:='[]';
begin
  select jsonb_build_object('id',id,'display_name',display_name,'is_guest',is_guest) into v_me
    from public.portal_participants where auth_user_id=auth.uid();
  if v_admin then
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'is_guest',is_guest) order by joined_at),'[]') into v_participants from public.portal_participants;
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_text',question_text,'status',status,'created_at',created_at) order by created_at),'[]') into v_questions from public.portal_questions where status in ('pending','approved');
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'image_data',image_data,'participant_id',participant_id) order by created_at desc),'[]') into v_drawings from public.portal_drawings where created_at>now()-interval '8 hours';
    select coalesce(jsonb_agg(jsonb_build_object('game_key',game_key,'participant_id',participant_id,'answer',answer,'created_at',created_at) order by created_at desc),'[]') into v_submissions from public.portal_submissions where created_at>now()-interval '8 hours';
  end if;
  return jsonb_build_object('me',v_me,'is_admin',v_admin,'sessions',(select coalesce(jsonb_agg(to_jsonb(s)),'[]') from public.portal_sessions s),
    'participants',v_participants,'questions',v_questions,'drawings',v_drawings,'submissions',v_submissions,
    'scores',(select coalesce(jsonb_agg(jsonb_build_object('display_name',p.display_name,'points',s.points) order by s.points desc,p.display_name),'[]') from public.portal_scores s join public.portal_participants p on p.id=s.participant_id),
    'display_question',(select jsonb_build_object('text',q.question_text) from public.portal_display d join public.portal_questions q on q.id=d.question_id where d.singleton));
end $$;
revoke all on function public.portal_state() from public,anon;
grant execute on function public.portal_state() to authenticated;

create or replace function public.portal_start(p_game_key text,p_prompt text default '') returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public
as $
declare v_started text;
begin
  if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
  if p_game_key not in ('hot-seat','blind-artist','60-second') then raise exception 'Unknown game.'; end if;
  if p_game_key='hot-seat' then
    if char_length(btrim(coalesce(p_prompt,''))) not between 1 and 180 then
      raise exception 'Enter the participant name before starting.';
    end if;
    update public.portal_sessions set status='live',prompt=btrim(p_prompt),started_at=now(),ended_at=null,updated_at=now()
      where game_key='hot-seat' and status not in ('live','paused') returning game_key into v_started;
    if v_started is null then raise exception 'End the current Hot Seat round before starting another.'; end if;
    update public.portal_display set question_id=null,updated_at=now() where singleton;
    return jsonb_build_object('started',true);
  end if;
  if not exists(select 1 from public.portal_sessions where game_key=p_game_key and status='lobby' and participants_confirmed) then
    raise exception 'Initiate the lobby and confirm participants first.';
  end if;
  update public.portal_sessions set status='live',prompt=coalesce(nullif(left(btrim(coalesce(p_prompt,'')),180),''),prompt),started_at=now(),ended_at=null,updated_at=now()
    where game_key=p_game_key;
  return jsonb_build_object('started',true);
end $;
create or replace function public.portal_end(p_game_key text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ begin
  if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
  if p_game_key not in ('hot-seat','blind-artist','60-second') then raise exception 'Unknown game.'; end if;
  update public.portal_sessions set status='ended',ended_at=now(),updated_at=now() where game_key=p_game_key;
  if p_game_key='hot-seat' then update public.portal_display set question_id=null,updated_at=now() where singleton; end if;
  return jsonb_build_object('ended',true);
end $$;
revoke all on function public.portal_start(text,text),public.portal_end(text) from public,anon;
grant execute on function public.portal_start(text,text),public.portal_end(text) to authenticated;

create or replace function public.portal_submit_question(p_text text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ declare v_participant uuid; begin
  select id into v_participant from public.portal_participants where auth_user_id=auth.uid();
  if v_participant is null then raise exception 'Join the arena before sending a question.'; end if;
  if not exists(select 1 from public.portal_sessions where game_key='hot-seat' and status='live') then raise exception 'The Hot Seat is not open right now.'; end if;
  if char_length(btrim(coalesce(p_text,''))) not between 3 and 500 then raise exception 'Write a question between 3 and 500 characters.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text || ':hot-seat',0));
  if (select count(*) from public.portal_question_attempts where auth_user_id=auth.uid() and attempted_at>now()-interval '10 minutes')>=5 then raise exception 'Please wait before sending another question.'; end if;
  insert into public.portal_question_attempts(auth_user_id) values(auth.uid());
  insert into public.portal_questions(question_text) values(btrim(p_text)); return jsonb_build_object('submitted',true);
end $$;
create or replace function public.portal_moderate_question(p_question_id uuid,p_status text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ begin
  if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
  if p_status not in ('approved','rejected') then raise exception 'Invalid moderation status.'; end if;
  update public.portal_questions set status=p_status where id=p_question_id and status='pending';
  if not found then raise exception 'Question is no longer pending.'; end if; return jsonb_build_object('updated',true);
end $$;
create or replace function public.portal_show_question(p_question_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ begin
  if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
  if not exists(select 1 from public.portal_questions where id=p_question_id and status='approved') then raise exception 'Approve the question before displaying it.'; end if;
  update public.portal_questions set status='displayed' where id=p_question_id;
  update public.portal_display set question_id=p_question_id,updated_at=now() where singleton;
  return jsonb_build_object('displayed',true);
end $$;
revoke all on function public.portal_submit_question(text),public.portal_moderate_question(uuid,text),public.portal_show_question(uuid) from public,anon;
grant execute on function public.portal_submit_question(text),public.portal_moderate_question(uuid,text),public.portal_show_question(uuid) to authenticated;

create or replace function public.portal_submit_drawing(p_strokes text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ declare v_participant uuid; begin
  select id into v_participant from public.portal_participants where auth_user_id=auth.uid();
  if v_participant is null then raise exception 'Join the arena first.'; end if;
  if not exists(select 1 from public.portal_sessions where game_key='blind-artist' and status='live') then raise exception 'Blind Artist is not open right now.'; end if;
  if coalesce(length(p_strokes),0)>500000 or p_strokes not like 'data:image/%;base64,%' then raise exception 'Drawing file is too large or invalid.'; end if;
  insert into public.portal_drawings(participant_id,image_data) values(v_participant,p_strokes); return jsonb_build_object('submitted',true);
end $$;
create or replace function public.portal_submit_challenge(p_answer text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ declare v_participant uuid; v_game text; begin
  select id into v_participant from public.portal_participants where auth_user_id=auth.uid();
  select game_key into v_game from public.portal_sessions where game_key in ('blind-artist','60-second') and status='live' order by started_at desc limit 1;
  if v_participant is null then raise exception 'Join the arena first.'; end if;
  if v_game is null then raise exception 'There is no live challenge.'; end if;
  if char_length(btrim(coalesce(p_answer,''))) not between 1 and 300 then raise exception 'Enter a result.'; end if;
  insert into public.portal_submissions(game_key,participant_id,answer) values(v_game,v_participant,btrim(p_answer)); return jsonb_build_object('submitted',true);
end $$;
create or replace function public.portal_add_score(p_participant_id uuid,p_points integer) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public
as $$ begin
  if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
  if p_points not between 1 and 100 or not exists(select 1 from public.portal_participants where id=p_participant_id) then raise exception 'Choose a participant and 1–100 points.'; end if;
  insert into public.portal_scores(participant_id,points) values(p_participant_id,p_points)
  on conflict(participant_id) do update set points=portal_scores.points+excluded.points,updated_at=now();
  return jsonb_build_object('updated',true);
end $$;
revoke all on function public.portal_submit_drawing(text),public.portal_submit_challenge(text),public.portal_add_score(uuid,integer) from public,anon;
grant execute on function public.portal_submit_drawing(text),public.portal_submit_challenge(text),public.portal_add_score(uuid,integer) to authenticated;

-- Supabase Realtime fans out table changes; table reads remain RPC-only under RLS.
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    begin alter publication supabase_realtime add table public.portal_sessions; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.portal_questions; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.portal_participants; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.portal_scores; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.portal_drawings; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.portal_submissions; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.portal_display; exception when duplicate_object then null; end;
  end if;
end $$;
