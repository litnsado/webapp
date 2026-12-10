-- ROOTS · The Last Attendance: individual SMS-verified participants and shared team progress.
-- Additive migration. Apply only after reviewing on the project; do not run on production blindly.
begin;

create table if not exists public.game_settings (
  singleton boolean primary key default true check (singleton),
  max_team_size integer not null default 6 check (max_team_size between 2 and 12),
  updated_at timestamptz not null default now()
);
insert into public.game_settings(singleton,max_team_size) values(true,6)
on conflict(singleton) do nothing;
alter table public.game_settings enable row level security;
revoke all on public.game_settings from anon,authenticated;

create table if not exists public.game_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.game_teams(id) on delete cascade,
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  joined_at timestamptz not null default now()
);
create index if not exists game_members_team_joined_idx on public.game_members(team_id,joined_at);
alter table public.game_members enable row level security;
revoke all on public.game_members from anon;
grant select on public.game_members to authenticated;
drop policy if exists game_members_read_self on public.game_members;
create policy game_members_read_self on public.game_members for select to authenticated using (auth_user_id=(select auth.uid()));

-- Legacy teams retain their original creator ID for audit, but new teams use membership rows.
alter table public.game_teams alter column auth_user_id drop not null;
alter table public.game_teams drop constraint if exists game_teams_auth_user_id_key;

-- Backfill the original anonymous team owners as individual members.
insert into public.game_members(team_id,auth_user_id,display_name)
select t.id,t.auth_user_id,
       left(coalesce(nullif(btrim(t.members[1]),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),'Team member'),60)
from public.game_teams t
join auth.users u on u.id=t.auth_user_id
where t.auth_user_id is not null
on conflict(auth_user_id) do nothing;

-- Complete the opening-clue set so any of the seven stations can be a start.
update public.game_stages target
set opening_clue_ta=source.clue_ta
from public.game_stages source
where target.stage in (5,6) and source.stage=target.stage-1
  and target.opening_clue_ta is null and source.clue_ta is not null;

-- Disable the legacy anonymous one-user registration RPC. New registrations must pass
-- through game_join_team(), which requires a verified phone identity.
revoke all on function public.game_register(text,text[]) from public,anon,authenticated;

-- The team member list is maintained by RPCs, never trusted from browser input.
drop policy if exists game_teams_insert_own on public.game_teams;
drop policy if exists game_teams_read_own on public.game_teams;
create policy game_teams_read_member on public.game_teams
  for select to authenticated using (
    exists(select 1 from public.game_members m where m.team_id=game_teams.id and m.auth_user_id=(select auth.uid()))
  );
drop policy if exists game_progress_read_own on public.game_progress;
create policy game_progress_read_member on public.game_progress
  for select to authenticated using (
    exists(select 1 from public.game_members m where m.team_id=game_progress.team_id and m.auth_user_id=(select auth.uid()))
  );

create or replace function public.game_sync_team_members(p_team_id uuid)
returns void language sql security definer set search_path=pg_catalog,public
as $$
  update public.game_teams t
  set members=coalesce((select array_agg(m.display_name order by m.joined_at,m.display_name)
                        from public.game_members m where m.team_id=t.id),'{}'::text[])
  where t.id=p_team_id;
$$;
revoke all on function public.game_sync_team_members(uuid) from public,anon,authenticated;

create or replace function public.game_team_options()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $$
declare v_limit int;
begin
  if auth.uid() is null then raise exception 'Verify your mobile number first.'; end if;
  select max_team_size into v_limit from public.game_settings where singleton;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',t.id,'name',t.name,'member_count',x.member_count,'max_team_size',v_limit
  ) order by t.created_at,t.name)
  from public.game_teams t
  cross join lateral (select count(*)::int member_count from public.game_members m where m.team_id=t.id) x
  where x.member_count<v_limit
    and not exists(select 1 from public.game_progress p where p.team_id=t.id)
    and (t.start_at is null or t.start_at>now())), '[]'::jsonb);
end $$;
revoke all on function public.game_team_options() from public,anon;
grant execute on function public.game_team_options() to authenticated;

create or replace function public.game_join_team(p_display_name text,p_team_id uuid default null,p_new_team_name text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$
declare
  v_uid uuid:=auth.uid(); v_phone text; v_confirmed timestamptz;
  v_name text:=btrim(coalesce(p_display_name,'')); v_team uuid; v_old uuid;
  v_team_name text; v_status text; v_count int; v_limit int; v_members text[];
begin
  if v_uid is null then raise exception 'Verify your mobile number first.'; end if;
  select phone,phone_confirmed_at into v_phone,v_confirmed from auth.users where id=v_uid;
  if v_phone is null or v_confirmed is null then raise exception 'A verified mobile number is required.'; end if;
  if char_length(v_name) not between 1 and 60 then raise exception 'Enter a display name between 1 and 60 characters.'; end if;
  select max_team_size into v_limit from public.game_settings where singleton;
  select team_id into v_old from public.game_members where auth_user_id=v_uid;

  if v_old is not null then
    if exists(select 1 from public.game_progress where team_id=v_old)
       or exists(select 1 from public.game_teams where id=v_old and status='Approved' and start_at<=clock_timestamp()) then
      if p_team_id is distinct from v_old then
        raise exception 'Team changes are locked after your team starts the hunt.';
      end if;
    end if;
  end if;

  if p_team_id is null then
    if char_length(btrim(coalesce(p_new_team_name,''))) not between 2 and 48 then
      raise exception 'Enter a new team name between 2 and 48 characters.';
    end if;
    insert into public.game_teams(name,members,status,auth_user_id)
    values(btrim(p_new_team_name),'{}','Pending',null) returning id into v_team;
  else
    v_team:=p_team_id;
    select name,status into v_team_name,v_status from public.game_teams where id=v_team for update;
    if not found then raise exception 'That team is no longer available.'; end if;
    if v_old is distinct from v_team then
      if exists(select 1 from public.game_progress where team_id=v_team)
         or exists(select 1 from public.game_teams where id=v_team and start_at<=clock_timestamp() and start_at is not null) then
        raise exception 'That team has already started and cannot accept new members.';
      end if;
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_team::text || ':membership',0));
  select count(*) into v_count from public.game_members where team_id=v_team and auth_user_id<>v_uid;
  if v_count>=v_limit then raise exception 'This team is full. Choose another team.'; end if;

  if v_old is not null and v_old<>v_team then
    delete from public.game_members where auth_user_id=v_uid;
    perform public.game_sync_team_members(v_old);
  end if;
  insert into public.game_members(team_id,auth_user_id,display_name)
  values(v_team,v_uid,v_name)
  on conflict(auth_user_id) do update set team_id=excluded.team_id,display_name=excluded.display_name
  returning team_id into v_team;
  perform public.game_sync_team_members(v_team);
  select name,status into v_team_name,v_status from public.game_teams where id=v_team;
  select count(*) into v_count from public.game_members where team_id=v_team;
  return jsonb_build_object('team_id',v_team,'team_name',v_team_name,'status',v_status,
    'member_count',v_count,'max_team_size',v_limit,'message','Team membership saved.');
exception when unique_violation then
  raise exception 'That team name is already in use. Choose another name.';
end $$;
revoke all on function public.game_join_team(text,uuid,text) from public,anon;
grant execute on function public.game_join_team(text,uuid,text) to authenticated;

create or replace function public.game_status()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $$
declare v_team uuid; v_status text; v_finished timestamptz; v_start int; v_start_at timestamptz;
  v_count int; v_last_stage int; v_latest_clue text; v_letters jsonb; v_name text;
  v_member_count int; v_display text; v_can_switch boolean;
begin
  select m.team_id,m.display_name,t.status,t.finished_at,t.start_stage,t.start_at,t.name
  into v_team,v_display,v_status,v_finished,v_start,v_start_at,v_name
  from public.game_members m join public.game_teams t on t.id=m.team_id
  where m.auth_user_id=auth.uid();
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
  return jsonb_build_object('registered',true,'approved',true,'status',v_status,'team_name',v_name,
    'display_name',v_display,'member_count',v_member_count,'can_switch_team',v_can_switch,
    'start_at',v_start_at,'waiting_to_start',now()<v_start_at,'route_complete',v_count=7,
    'progress_count',v_count,'final_unlocked',v_count=7,
    'latest_clue',case when v_count<7 and now()>=v_start_at then v_latest_clue else null end,
    'letters',v_letters,'finished_at',v_finished);
end $$;
revoke all on function public.game_status() from public,anon;
grant execute on function public.game_status() to authenticated;

create or replace function public.game_try_stage(p_stage integer,p_token text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$
declare v_team uuid; v_status text; v_start int; v_start_at timestamptz;
  v_stage public.game_stages; v_recent int; v_count int; v_expected int;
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
  select * into v_stage from public.game_stages where stage=p_stage and qr_token=p_token;
  if not found then return jsonb_build_object('error','Station QR not accepted.'); end if;
  insert into public.game_progress(team_id,stage) values(v_team,p_stage);
  select count(*)::int into v_count from public.game_progress where team_id=v_team;
  if v_count=7 then return jsonb_build_object('route_complete',true,'letter',v_stage.letter,'stage',p_stage); end if;
  return jsonb_build_object('route_complete',false,'letter',v_stage.letter,'stage',p_stage,'clue_ta',v_stage.clue_ta);
end $$;
revoke all on function public.game_try_stage(integer,text) from public,anon;
grant execute on function public.game_try_stage(integer,text) to authenticated;

create or replace function public.game_finish(p_grid integer[],p_final_code text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$
declare v_team uuid; v_status text; v_i int; v_j int; v_seen int[]; v_recent int; v_diagonal_code text;
  v_solution int[]:=array[1,2,3,4,3,4,1,2,2,1,4,3,4,3,2,1];
begin
  select m.team_id,t.status into v_team,v_status from public.game_members m join public.game_teams t on t.id=m.team_id where m.auth_user_id=auth.uid();
  if v_team is null then raise exception 'Join a team first.'; end if;
  if v_status<>'Approved' then raise exception 'Your team is waiting for admin approval.'; end if;
  if (select count(*) from public.game_progress where team_id=v_team)<7 then raise exception 'Complete all seven stations first.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_team::text||':finish',0));
  delete from public.game_finish_attempts where team_id=v_team and attempted_at<now()-interval '10 minutes';
  select count(*) into v_recent from public.game_finish_attempts where team_id=v_team and attempted_at>=now()-interval '10 minutes';
  if v_recent>=5 then return jsonb_build_object('error','Too many attempts. Please wait 10 minutes.'); end if;
  insert into public.game_finish_attempts(team_id) values(v_team);
  if coalesce(cardinality(p_grid),0)<>16 then return jsonb_build_object('error','Answer not accepted.'); end if;
  for v_i in 0..15 loop
    if p_grid[v_i+1] not between 1 and 4 or p_grid[v_i+1]<>v_solution[v_i+1] then return jsonb_build_object('error','Answer not accepted.'); end if;
  end loop;
  if p_grid[1]<>1 or p_grid[4]<>4 or p_grid[6]<>4 or p_grid[7]<>1 or p_grid[10]<>1 or p_grid[11]<>4 or p_grid[13]<>4 or p_grid[16]<>1 then return jsonb_build_object('error','Answer not accepted.'); end if;
  for v_i in 0..3 loop
    v_seen:=array[]::int[];
    for v_j in 0..3 loop v_seen:=array_append(v_seen,p_grid[v_i*4+v_j+1]); end loop;
    if (select count(distinct x) from unnest(v_seen) x)<>4 then return jsonb_build_object('error','Answer not accepted.'); end if;
    v_seen:=array[]::int[];
    for v_j in 0..3 loop v_seen:=array_append(v_seen,p_grid[v_j*4+v_i+1]); end loop;
    if (select count(distinct x) from unnest(v_seen) x)<>4 then return jsonb_build_object('error','Answer not accepted.'); end if;
  end loop;
  for v_i in 0..1 loop for v_j in 0..1 loop
    v_seen:=array[p_grid[(v_i*2)*4+(v_j*2)+1],p_grid[(v_i*2)*4+(v_j*2)+2],p_grid[(v_i*2+1)*4+(v_j*2)+1],p_grid[(v_i*2+1)*4+(v_j*2)+2]];
    if (select count(distinct x) from unnest(v_seen) x)<>4 then return jsonb_build_object('error','Answer not accepted.'); end if;
  end loop; end loop;
  v_diagonal_code:=p_grid[1]::text||p_grid[6]::text||p_grid[11]::text||p_grid[16]::text;
  if coalesce(p_final_code,'')<>v_diagonal_code or v_diagonal_code<>'1441' then return jsonb_build_object('error','Answer not accepted.'); end if;
  update public.game_teams set finished_at=coalesce(finished_at,now()) where id=v_team;
  return jsonb_build_object('success',true,'finished_at',(select finished_at from public.game_teams where id=v_team));
end $$;
revoke all on function public.game_finish(integer[],text) from public,anon;
grant execute on function public.game_finish(integer[],text) to authenticated;

create or replace function public.admin_game_dashboard()
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  return coalesce((select jsonb_agg(row_to_json(q) order by (q.status='Pending') desc,q.stages_completed desc,q.finished_at asc nulls last,q.created_at asc)
    from (select t.id,t.name,
      coalesce((select array_agg(m.display_name order by m.joined_at,m.display_name) from public.game_members m where m.team_id=t.id),t.members) members,
      t.status,t.start_stage,t.start_at,t.final_released_at,t.created_at,t.finished_at,
      (select count(*)::int from public.game_members m where m.team_id=t.id) member_count,
      (select max_team_size from public.game_settings where singleton) max_team_size,
      count(p.stage)::int stages_completed,max(p.solved_at) last_activity
      from public.game_teams t left join public.game_progress p on p.team_id=t.id group by t.id) q),'[]'::jsonb);
end $$;
revoke all on function public.admin_game_dashboard() from public,anon;
grant execute on function public.admin_game_dashboard() to authenticated;

create or replace function public.admin_game_approve_team(p_team_id uuid,p_start_stage integer,p_start_delay_minutes integer,p_start_base timestamptz)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$
declare v_name text;v_location text;v_start_at timestamptz;
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  if p_start_stage not between 1 and 7 then raise exception 'Choose one of the seven starting stations.'; end if;
  if p_start_delay_minutes not in (0,2,4,6,8,10,12,14,16,18,20) then raise exception 'Choose a valid stagger delay.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('game-route-assignment',0));
  select location into v_location from public.game_stages where stage=p_start_stage and opening_clue_ta is not null;
  if v_location is null then raise exception 'The selected station is not configured.'; end if;
  if p_start_base is null or p_start_base<clock_timestamp()-interval '1 minute' or p_start_base>clock_timestamp()+interval '1 day' then raise exception 'Choose a shared start time within the next 24 hours.'; end if;
  if exists(select 1 from public.game_progress where team_id=p_team_id) then raise exception 'A team that has begun the hunt cannot be reassigned.'; end if;
  update public.game_teams set status='Approved',start_stage=p_start_stage,start_at=p_start_base+make_interval(mins=>p_start_delay_minutes) where id=p_team_id returning name into v_name;
  if not found then raise exception 'Team not found.'; end if;
  return jsonb_build_object('approved',true,'team_name',v_name,'start_location',v_location,'start_at',p_start_base+make_interval(mins=>p_start_delay_minutes));
end $$;
revoke all on function public.admin_game_approve_team(uuid,integer,integer,timestamptz) from public,anon;
grant execute on function public.admin_game_approve_team(uuid,integer,integer,timestamptz) to authenticated;

create or replace function public.game_admin_set_capacity(p_max_team_size integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $$
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  if p_max_team_size not between 2 and 12 then raise exception 'Team capacity must be between 2 and 12.'; end if;
  if exists(select 1 from public.game_teams t where (select count(*) from public.game_members m where m.team_id=t.id)>p_max_team_size) then
    raise exception 'Some existing teams already exceed that capacity. Increase capacity or review those teams first.';
  end if;
  update public.game_settings set max_team_size=p_max_team_size,updated_at=now() where singleton;
  return jsonb_build_object('max_team_size',p_max_team_size);
end $$;
revoke all on function public.game_admin_set_capacity(integer) from public,anon;
grant execute on function public.game_admin_set_capacity(integer) to authenticated;


-- Configurable backup stations (08–10), replacement notices, and optional bonus challenges.
create table if not exists public.game_aux_stations (
  slot integer primary key check(slot between 8 and 10),
  label text not null default 'Backup station',
  active boolean not null default false,
  mode text not null default 'replacement' check(mode in ('replacement','bonus')),
  replaces_stage integer references public.game_stages(stage),
  challenge_title text not null default '',
  challenge_prompt text not null default '',
  challenge_window text not null default 'both' check(challenge_window in ('during','after','both')),
  qr_token text not null unique default encode(extensions.gen_random_bytes(24),'hex'),
  updated_at timestamptz not null default now(),
  check(mode<>'replacement' or replaces_stage is not null)
);
insert into public.game_aux_stations(slot,label) values (8,'Backup 08'),(9,'Backup 09'),(10,'Backup 10')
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
as $
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(a) order by slot) from public.game_aux_stations a),'[]'::jsonb);
end $;
revoke all on function public.game_admin_aux_stations() from public,anon;
grant execute on function public.game_admin_aux_stations() to authenticated;

create or replace function public.game_admin_update_aux_station(
  p_slot integer,p_label text,p_active boolean,p_mode text,p_replaces_stage integer,
  p_challenge_title text,p_challenge_prompt text,p_challenge_window text
) returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $
declare v_label text;v_location text;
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
    insert into public.game_team_notices(team_id,message)
    select t.id, 'Route update: '||v_label||' is now the replacement for '||v_location||'. Please follow the Game Master instructions.'
    from public.game_teams t
    where t.status='Approved'
      and not exists(select 1 from public.game_progress p where p.team_id=t.id and p.stage=p_replaces_stage)
      and (select count(*) from public.game_progress p where p.team_id=t.id)<7;
  end if;
  return jsonb_build_object('saved',true,'slot',p_slot,'active',coalesce(p_active,false));
end $;
revoke all on function public.game_admin_update_aux_station(integer,text,boolean,text,integer,text,text,text) from public,anon;
grant execute on function public.game_admin_update_aux_station(integer,text,boolean,text,integer,text,text,text) to authenticated;

create or replace function public.game_submit_bonus(p_slot integer,p_response text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $
declare v_team uuid;v_progress int;v_window text;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select team_id into v_team from public.game_members where auth_user_id=auth.uid();
  if v_team is null then raise exception 'Join a team first.'; end if;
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
end $;
revoke all on function public.game_submit_bonus(integer,text) from public,anon;
grant execute on function public.game_submit_bonus(integer,text) to authenticated;

create or replace function public.game_admin_bonus_submissions()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('slot',b.slot,'station',a.label,'team',t.name,
    'response',b.response,'created_at',b.created_at) order by b.created_at desc)
    from public.game_bonus_submissions b join public.game_aux_stations a using(slot)
    join public.game_teams t on t.id=b.team_id),'[]'::jsonb);
end $;
revoke all on function public.game_admin_bonus_submissions() from public,anon;
grant execute on function public.game_admin_bonus_submissions() to authenticated;

create or replace function public.admin_game_qr_payloads()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $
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
end $;
revoke all on function public.admin_game_qr_payloads() from public,anon;
grant execute on function public.admin_game_qr_payloads() to authenticated;

create or replace function public.game_status()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $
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
end $;
revoke all on function public.game_status() from public,anon;
grant execute on function public.game_status() to authenticated;

create or replace function public.game_try_stage(p_stage integer,p_token text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public
as $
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
  where s.stage=p_stage and (s.qr_token=p_token or exists(
    select 1 from public.game_aux_stations a where a.qr_token=p_token and a.active and a.mode='replacement' and a.replaces_stage=p_stage
  ));
  if not found then return jsonb_build_object('error','Station QR not accepted.'); end if;
  insert into public.game_progress(team_id,stage) values(v_team,p_stage);
  select count(*)::int into v_count from public.game_progress where team_id=v_team;
  if v_count=7 then return jsonb_build_object('route_complete',true,'letter',v_stage.letter,'stage',p_stage); end if;
  return jsonb_build_object('route_complete',false,'letter',v_stage.letter,'stage',p_stage,'clue_ta',v_stage.clue_ta);
end $;
revoke all on function public.game_try_stage(integer,text) from public,anon;
grant execute on function public.game_try_stage(integer,text) to authenticated;

\ncommit;
