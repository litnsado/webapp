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

-- Preserve the original unverified roster while each person verifies their own phone.
alter table public.game_teams add column if not exists legacy_members text[] not null default '{}';
update public.game_teams set legacy_members=members where cardinality(legacy_members)=0 and cardinality(members)>0;

-- Legacy teams retain their original creator ID for audit, but new teams use membership rows.
alter table public.game_teams alter column auth_user_id drop not null;
alter table public.game_teams drop constraint if exists game_teams_auth_user_id_key;

-- Existing comma-separated rosters remain in legacy_members until participants
-- individually verify their phone and join through game_join_team().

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
  set members=coalesce((
    select array_agg(d.name order by d.first_ord)
    from (
      select min(u.ord) first_ord,min(btrim(u.name)) name
      from unnest(coalesce(t.legacy_members,'{}'::text[]) ||
        coalesce((select array_agg(m.display_name order by m.joined_at) from public.game_members m where m.team_id=t.id),'{}'::text[]))
        with ordinality as u(name,ord)
      where btrim(u.name)<>''
      group by lower(btrim(u.name))
    ) d
  ),'{}'::text[])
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
  cross join lateral (select greatest((select count(*)::int from public.game_members m where m.team_id=t.id),coalesce(cardinality(t.legacy_members),0))::int member_count) x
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
  v_team_name text; v_status text; v_count int; v_limit int; v_legacy_count int;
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
  select count(*)::int into v_count from public.game_members where team_id=v_team and auth_user_id<>v_uid;
  select coalesce(cardinality(legacy_members),0) into v_legacy_count from public.game_teams where id=v_team;
  if greatest(v_count + case when v_old is distinct from v_team then 1 else 0 end,v_legacy_count)>v_limit then
    raise exception 'This team is full. Choose another team.';
  end if;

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
  select greatest((select count(*)::int from public.game_members where team_id=v_team),coalesce((select cardinality(legacy_members) from public.game_teams where id=v_team),0)) into v_count;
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
  select greatest((select count(*)::int from public.game_members where team_id=v_team),coalesce((select cardinality(legacy_members) from public.game_teams where id=v_team),0)) into v_member_count;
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

-- Keep the legacy opening/final RPCs compatible with individual team membership.
create or replace function public.game_opening()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $$
declare v_team uuid;v_clue text;v_status text;v_start int;
begin
  select t.id,t.status,t.start_stage into v_team,v_status,v_start
  from public.game_members m join public.game_teams t on t.id=m.team_id
  where m.auth_user_id=auth.uid();
  if v_team is null then raise exception 'Join a team first.'; end if;
  if v_status<>'Approved' then raise exception 'Your team is waiting for admin approval.'; end if;
  select opening_clue_ta into v_clue from public.game_stages where stage=v_start;
  return jsonb_build_object('clue_ta',v_clue);
end $$;
revoke all on function public.game_opening() from public,anon;
grant execute on function public.game_opening() to authenticated;

create or replace function public.game_final_intro()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,auth,public
as $$
declare v_team uuid;v_intro text;v_status text;
begin
  select t.id,t.status into v_team,v_status
  from public.game_members m join public.game_teams t on t.id=m.team_id
  where m.auth_user_id=auth.uid();
  if v_team is null then raise exception 'Join a team first.'; end if;
  if v_status<>'Approved' then raise exception 'Your team is waiting for admin approval.'; end if;
  if (select count(*) from public.game_progress where team_id=v_team)<7 then
    raise exception 'Complete all seven stations first.';
  end if;
  select intro_ta into v_intro from public.game_final_settings where singleton=true;
  return jsonb_build_object('intro_ta',v_intro);
end $$;
revoke all on function public.game_final_intro() from public,anon;
grant execute on function public.game_final_intro() to authenticated;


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
      t.members members,
      t.status,t.start_stage,t.start_at,t.final_released_at,t.created_at,t.finished_at,
      greatest((select count(*)::int from public.game_members m where m.team_id=t.id),coalesce(cardinality(t.legacy_members),0)) member_count,
      (select max_team_size from public.game_settings where singleton) max_team_size,
      count(p.stage)::int stages_completed,max(p.solved_at) last_activity
      from public.game_teams t left join public.game_progress p on p.team_id=t.id group by t.id) q),'[]'::jsonb);
end $$;
revoke all on function public.admin_game_dashboard() from public,anon;
grant execute on function public.admin_game_dashboard() to authenticated;

create or replace function public.admin_game_team_members(p_team_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, auth, public
as $$
declare v_members jsonb;
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  if not exists (select 1 from public.game_teams where id = p_team_id) then
    raise exception 'Team not found.';
  end if;
  select coalesce(jsonb_agg(q.member order by q.kind_order, q.member_order), '[]'::jsonb)
    into v_members
    from (
      select jsonb_build_object('kind', 'linked', 'member_id', m.id,
        'display_name', m.display_name) as member,
        1 as kind_order, row_number() over (order by m.joined_at, m.id) as member_order
      from public.game_members m where m.team_id = p_team_id
      union all
      select jsonb_build_object('kind', 'legacy', 'member_index', l.member_index,
        'display_name', l.display_name) as member,
        2 as kind_order, l.member_index as member_order
      from public.game_teams t
      cross join lateral unnest(coalesce(t.legacy_members, '{}'::text[]))
        with ordinality as l(display_name, member_index)
      where t.id = p_team_id
    ) q;
  return v_members;
end $$;
revoke all on function public.admin_game_team_members(uuid) from public, anon;
grant execute on function public.admin_game_team_members(uuid) to authenticated;

create or replace function public.admin_game_remove_member(
  p_team_id uuid, p_member_id uuid default null, p_member_index int default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth, public
as $$
declare v_name text;
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  if (p_member_id is null) = (p_member_index is null) then
    raise exception 'Choose exactly one team member to remove.';
  end if;
  if p_member_id is not null then
    delete from public.game_members
      where id = p_member_id and team_id = p_team_id
      returning display_name into v_name;
  else
    if p_member_index < 1 then raise exception 'Invalid member selection.'; end if;
    update public.game_teams t
      set legacy_members = coalesce((
        select array_agg(l.display_name order by l.member_index)
        from unnest(t.legacy_members) with ordinality as l(display_name, member_index)
        where l.member_index <> p_member_index
      ), '{}'::text[])
      where t.id = p_team_id and p_member_index <= cardinality(t.legacy_members)
      returning 'legacy team member' into v_name;
  end if;
  if v_name is null then raise exception 'Team member not found.'; end if;
  perform public.game_sync_team_members(p_team_id);
  return jsonb_build_object('removed', true, 'display_name', v_name);
end $$;
revoke all on function public.admin_game_remove_member(uuid, uuid, int) from public, anon;
grant execute on function public.admin_game_remove_member(uuid, uuid, int) to authenticated;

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
  if p_start_base is null or p_start_base<clock_timestamp()-interval '1 minute' or p_start_base>clock_timestamp()+interval '30 days' then raise exception 'Choose a shared start time within the next 30 days.'; end if;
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
  if exists(select 1 from public.game_teams t where greatest((select count(*) from public.game_members m where m.team_id=t.id),coalesce(cardinality(t.legacy_members),0))>p_max_team_size) then
    raise exception 'Some existing teams already exceed that capacity. Increase capacity or review those teams first.';
  end if;
  update public.game_settings set max_team_size=p_max_team_size,updated_at=now() where singleton;
  return jsonb_build_object('max_team_size',p_max_team_size);
end $$;
revoke all on function public.game_admin_set_capacity(integer) from public,anon;
grant execute on function public.game_admin_set_capacity(integer) to authenticated;

commit;

