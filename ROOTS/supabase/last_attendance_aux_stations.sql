-- ROOTS · Backup station controls and bonus challenges.
-- Apply after last_attendance_participants.sql.
begin;

create table if not exists public.game_aux_stations (
  slot integer primary key check(slot between 8 and 10),
  label text not null default 'Backup station',
  active boolean not null default false,
  mode text not null default 'bonus' check(mode in ('replacement','bonus')),
  replaces_stage integer references public.game_stages(stage),
  challenge_title text not null default '',
  challenge_prompt text not null default '',
  challenge_window text not null default 'both' check(challenge_window in ('during','after','both')),
  qr_token text not null unique default encode(extensions.gen_random_bytes(24),'hex'),
  updated_at timestamptz not null default now(),
  check(mode<>'replacement' or replaces_stage is not null)
);
insert into public.game_aux_stations(slot,label) values(8,'Backup 08'),(9,'Backup 09'),(10,'Backup 10')
on conflict(slot) do nothing;
alter table public.game_aux_stations enable row level security;
revoke all on public.game_aux_stations from anon,authenticated;

create table if not exists public.game_team_notices (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.game_teams(id) on delete cascade,
  message text not null,
  created_at timestamptz not null default now()
);
create index if not exists game_team_notices_recent_idx on public.game_team_notices(team_id,created_at desc);
alter table public.game_team_notices enable row level security;
revoke all on public.game_team_notices from anon,authenticated;

create table if not exists public.game_bonus_submissions (
  id uuid primary key default gen_random_uuid(),
  slot integer not null references public.game_aux_stations(slot) on delete cascade,
  team_id uuid not null references public.game_teams(id) on delete cascade,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  response text not null check(char_length(btrim(response)) between 1 and 500),
  created_at timestamptz not null default now(),
  unique(slot,team_id)
);
alter table public.game_bonus_submissions enable row level security;
revoke all on public.game_bonus_submissions from anon,authenticated;

create or replace function public.game_admin_aux_stations()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $$
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(a) order by slot) from public.game_aux_stations a),'[]'::jsonb);
end $$;
revoke all on function public.game_admin_aux_stations() from public,anon;
grant execute on function public.game_admin_aux_stations() to authenticated;

create or replace function public.game_admin_update_aux_station(
  p_slot integer,p_label text,p_active boolean,p_mode text,p_replaces_stage integer,
  p_challenge_title text,p_challenge_prompt text,p_challenge_window text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$
declare v_label text;v_location text;v_message text;
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  if p_slot not between 8 and 10 then raise exception 'Choose backup slot 08, 09 or 10.'; end if;
  v_label:=btrim(coalesce(p_label,''));
  if char_length(v_label) not between 2 and 60 then raise exception 'Enter a backup station name.'; end if;
  if p_mode not in ('replacement','bonus') then raise exception 'Choose replacement or bonus mode.'; end if;
  if p_challenge_window not in ('during','after','both') then raise exception 'Choose when the bonus is available.'; end if;
  if p_mode='replacement' then
    if p_replaces_stage is null or p_replaces_stage not between 1 and 7 then raise exception 'Choose the primary station this backup replaces.'; end if;
    select location into v_location from public.game_stages where stage=p_replaces_stage;
    if v_location is null then raise exception 'Primary station not found.'; end if;
  else
    if char_length(btrim(coalesce(p_challenge_title,''))) not between 2 and 80
       or char_length(btrim(coalesce(p_challenge_prompt,''))) not between 3 and 500 then
      raise exception 'Add a bonus challenge title and instructions.';
    end if;
  end if;
  update public.game_aux_stations set label=v_label,active=coalesce(p_active,false),mode=p_mode,
    replaces_stage=case when p_mode='replacement' then p_replaces_stage else null end,
    challenge_title=left(btrim(coalesce(p_challenge_title,'')),80),
    challenge_prompt=left(btrim(coalesce(p_challenge_prompt,'')),500),
    challenge_window=p_challenge_window,updated_at=now()
  where slot=p_slot;
  if p_mode='replacement' and coalesce(p_active,false) then
    v_message:='Route update: '||v_label||' is now the replacement for '||v_location||'. Please follow the Game Master instructions.';
    insert into public.game_team_notices(team_id,message)
    select t.id,v_message from public.game_teams t
    where t.status='Approved'
      and not exists(select 1 from public.game_progress p where p.team_id=t.id and p.stage=p_replaces_stage)
      and (select count(*) from public.game_progress p where p.team_id=t.id)<7
      and not exists(select 1 from public.game_team_notices n where n.team_id=t.id and n.message=v_message and n.created_at>now()-interval '1 day');
  end if;
  return jsonb_build_object('saved',true,'slot',p_slot,'active',coalesce(p_active,false));
end $$;
revoke all on function public.game_admin_update_aux_station(integer,text,boolean,text,integer,text,text,text) from public,anon;
grant execute on function public.game_admin_update_aux_station(integer,text,boolean,text,integer,text,text,text) to authenticated;

create or replace function public.game_submit_bonus(p_slot integer,p_response text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$
declare v_team uuid;v_progress int;v_window text;v_status text;v_start_at timestamptz;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select m.team_id,t.status,t.start_at into v_team,v_status,v_start_at
  from public.game_members m join public.game_teams t on t.id=m.team_id where m.auth_user_id=auth.uid();
  if v_team is null then raise exception 'Join a team first.'; end if;
  if v_status<>'Approved' or v_start_at is null or v_start_at>now() then raise exception 'Your team has not started yet.'; end if;
  if char_length(btrim(coalesce(p_response,''))) not between 1 and 500 then raise exception 'Enter a response (up to 500 characters).'; end if;
  select count(*) into v_progress from public.game_progress where team_id=v_team;
  select challenge_window into v_window from public.game_aux_stations where slot=p_slot and active and mode='bonus';
  if not found then raise exception 'This bonus challenge is not active.'; end if;
  if v_window='during' and v_progress>=7 then raise exception 'This challenge is available during the hunt only.'; end if;
  if v_window='after' and v_progress<7 then raise exception 'Complete the seven primary stations first.'; end if;
  insert into public.game_bonus_submissions(slot,team_id,auth_user_id,response)
  values(p_slot,v_team,auth.uid(),btrim(p_response))
  on conflict(slot,team_id) do nothing;
  if not found then raise exception 'Your team has already submitted this bonus challenge.'; end if;
  return jsonb_build_object('submitted',true);
end $$;
revoke all on function public.game_submit_bonus(integer,text) from public,anon;
grant execute on function public.game_submit_bonus(integer,text) to authenticated;

create or replace function public.game_admin_bonus_submissions()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $$
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('slot',b.slot,'station',a.label,'team',t.name,
    'response',b.response,'created_at',b.created_at) order by b.created_at desc)
    from public.game_bonus_submissions b join public.game_aux_stations a using(slot)
    join public.game_teams t on t.id=b.team_id),'[]'::jsonb);
end $$;
revoke all on function public.game_admin_bonus_submissions() from public,anon;
grant execute on function public.game_admin_bonus_submissions() to authenticated;

create or replace function public.admin_game_qr_payloads()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $$
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('stage',q.stage,'location',q.location,'token',q.token) order by q.stage,q.location)
    from (
      select stage,location,qr_token token from public.game_stages where stage between 1 and 7
      union all
      select replaces_stage, label||' (replacement)', qr_token
      from public.game_aux_stations where active and mode='replacement' and replaces_stage is not null
    ) q
  ),'[]'::jsonb);
end $$;
revoke all on function public.admin_game_qr_payloads() from public,anon;
grant execute on function public.admin_game_qr_payloads() to authenticated;

create or replace function public.game_status()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $$
declare v_team uuid;v_status text;v_finished timestamptz;v_start int;v_start_at timestamptz;
  v_count int;v_last_stage int;v_latest_clue text;v_letters jsonb;v_name text;
  v_member_count int;v_display text;v_can_switch boolean;v_notices jsonb;v_bonuses jsonb;
begin
  select m.team_id,m.display_name,t.status,t.finished_at,t.start_stage,t.start_at,t.name
  into v_team,v_display,v_status,v_finished,v_start,v_start_at,v_name
  from public.game_members m join public.game_teams t on t.id=m.team_id where m.auth_user_id=auth.uid();
  if v_team is null then return jsonb_build_object('registered',false); end if;
  select count(*)::int into v_member_count from public.game_members where team_id=v_team;
  select count(*)::int into v_count from public.game_progress where team_id=v_team;
  v_can_switch:=v_count=0 and (v_start_at is null or v_start_at>now());
  if v_status<>'Approved' or v_start is null or v_start_at is null then
    return jsonb_build_object('registered',true,'approved',false,'status',v_status,
      'team_name',v_name,'display_name',v_display,'member_count',v_member_count,'can_switch_team',v_can_switch);
  end if;
  select stage into v_last_stage from public.game_progress where team_id=v_team order by solved_at desc limit 1;
  if v_last_stage is null then v_last_stage:=0; end if;
  if v_count=0 then select opening_clue_ta into v_latest_clue from public.game_stages where stage=v_start;
  else select clue_ta into v_latest_clue from public.game_stages where stage=v_last_stage; end if;
  select coalesce(jsonb_agg(jsonb_build_object('stage',p.stage,'letter',s.letter) order by p.solved_at),'[]'::jsonb)
  into v_letters from public.game_progress p join public.game_stages s using(stage) where p.team_id=v_team;
  select coalesce(jsonb_agg(jsonb_build_object('message',n.message,'created_at',n.created_at) order by n.created_at desc),'[]'::jsonb)
  into v_notices from (select message,created_at from public.game_team_notices where team_id=v_team order by created_at desc limit 3) n;
  select coalesce(jsonb_agg(jsonb_build_object('slot',a.slot,'label',a.label,'title',a.challenge_title,
    'prompt',a.challenge_prompt,'submitted',exists(select 1 from public.game_bonus_submissions b where b.slot=a.slot and b.team_id=v_team))
    order by a.slot),'[]'::jsonb)
  into v_bonuses from public.game_aux_stations a
  where a.active and a.mode='bonus'
    and (a.challenge_window='both' or (a.challenge_window='during' and v_count<7) or (a.challenge_window='after' and v_count=7));
  return jsonb_build_object('registered',true,'approved',true,'status',v_status,'team_name',v_name,
    'display_name',v_display,'member_count',v_member_count,'can_switch_team',v_can_switch,
    'start_at',v_start_at,'waiting_to_start',now()<v_start_at,'route_complete',v_count=7,
    'progress_count',v_count,'final_unlocked',v_count=7,
    'latest_clue',case when v_count<7 and now()>=v_start_at then v_latest_clue else null end,
    'letters',v_letters,'finished_at',v_finished,'notices',coalesce(v_notices,'[]'::jsonb),
    'bonus_challenges',coalesce(v_bonuses,'[]'::jsonb));
end $$;
revoke all on function public.game_status() from public,anon;
grant execute on function public.game_status() to authenticated;

create or replace function public.game_try_stage(p_stage integer,p_token text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$
declare v_team uuid;v_status text;v_start int;v_start_at timestamptz;
  v_stage public.game_stages;v_recent int;v_count int;v_expected int;
begin
  if auth.uid() is null then raise exception 'Verify and join a team first.'; end if;
  select m.team_id,t.status,t.start_stage,t.start_at into v_team,v_status,v_start,v_start_at
  from public.game_members m join public.game_teams t on t.id=m.team_id
  where m.auth_user_id=auth.uid() for update of t;
  if v_team is null then raise exception 'Join a team first.'; end if;
  if v_status<>'Approved' or v_start is null or v_start_at is null then raise exception 'Your team is waiting for admin approval.'; end if;
  if clock_timestamp()<v_start_at then raise exception 'Your team start time has not arrived yet.'; end if;
  if p_stage not between 1 and 7 then raise exception 'Invalid station.'; end if;
  select count(*)::int into v_count from public.game_progress where team_id=v_team;
  if v_count>=7 then raise exception 'Your route is complete. The Sudoku challenge is open.'; end if;
  v_expected:=((v_start-1+v_count)%7)+1;
  if p_stage<>v_expected then raise exception 'That is not your next station.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_team::text||':'||p_stage::text,0));
  delete from public.game_scan_attempts where team_id=v_team and stage=p_stage and attempted_at<clock_timestamp()-interval '10 minutes';
  select count(*) into v_recent from public.game_scan_attempts where team_id=v_team and stage=p_stage and attempted_at>=clock_timestamp()-interval '10 minutes';
  if v_recent>=5 then return jsonb_build_object('error','Too many attempts. Please wait 10 minutes.'); end if;
  insert into public.game_scan_attempts(team_id,stage) values(v_team,p_stage);
  select * into v_stage from public.game_stages s
  where s.stage=p_stage and (
    (exists(select 1 from public.game_aux_stations a where a.active and a.mode='replacement' and a.replaces_stage=p_stage)
      and exists(select 1 from public.game_aux_stations a where a.qr_token=p_token and a.active and a.mode='replacement' and a.replaces_stage=p_stage))
    or
    (not exists(select 1 from public.game_aux_stations a where a.active and a.mode='replacement' and a.replaces_stage=p_stage)
      and s.qr_token=p_token)
  );
  if not found then return jsonb_build_object('error','Station QR not accepted.'); end if;
  insert into public.game_progress(team_id,stage) values(v_team,p_stage);
  select count(*)::int into v_count from public.game_progress where team_id=v_team;
  if v_count=7 then return jsonb_build_object('route_complete',true,'letter',v_stage.letter,'stage',p_stage); end if;
  return jsonb_build_object('route_complete',false,'letter',v_stage.letter,'stage',p_stage,'clue_ta',v_stage.clue_ta);
end $$;
revoke all on function public.game_try_stage(integer,text) from public,anon;
grant execute on function public.game_try_stage(integer,text) to authenticated;

commit;
