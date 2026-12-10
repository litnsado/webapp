-- ROOTS: THE LAST ATTENDANCE - 2007 BATCH
-- Run in Supabase SQL editor before game_seed.sql.
-- Admins are users whose auth.users.raw_app_meta_data.role = 'admin'.

create extension if not exists pgcrypto;

create table if not exists public.game_teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 2 and 48),
  members text[] not null default '{}',
  status text not null default 'Pending' check (status in ('Pending', 'Approved')),
  start_stage int check (start_stage between 1 and 7),
  start_at timestamptz,
  final_released_at timestamptz,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  auth_user_id uuid not null unique references auth.users(id) on delete cascade
);
alter table public.game_teams add column if not exists status text not null default 'Pending'
  check (status in ('Pending', 'Approved'));
alter table public.game_teams add column if not exists start_stage int check (start_stage between 1 and 7);
alter table public.game_teams add column if not exists start_at timestamptz;
alter table public.game_teams add column if not exists final_released_at timestamptz;

create table if not exists public.game_stages (
  stage int primary key check (stage between 0 and 7),
  location text not null,
  letter text,
  code text,
  clue_ta text not null,
  opening_clue_ta text,
  qr_token text not null unique default encode(gen_random_bytes(24), 'hex'),
  check (code is null or code ~ '^[0-9]{4}$')
);
alter table public.game_stages add column if not exists opening_clue_ta text;

create table if not exists public.game_final_settings (
  singleton boolean primary key default true check (singleton),
  intro_ta text not null
);

create table if not exists public.game_progress (
  team_id uuid not null references public.game_teams(id) on delete cascade,
  stage int not null references public.game_stages(stage),
  solved_at timestamptz not null default now(),
  primary key (team_id, stage),
  check (stage between 1 and 7)
);

-- A rolling-window limit applies to station QR scan attempts.
create table if not exists public.game_scan_attempts (
  team_id uuid not null references public.game_teams(id) on delete cascade,
  stage int not null check (stage between 1 and 7),
  attempted_at timestamptz not null default now()
);
create index if not exists game_scan_attempts_recent_idx
  on public.game_scan_attempts (team_id, stage, attempted_at desc);
create table if not exists public.game_finish_attempts (
  team_id uuid not null references public.game_teams(id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index if not exists game_finish_attempts_recent_idx
  on public.game_finish_attempts (team_id, attempted_at desc);

alter table public.game_teams enable row level security;
alter table public.game_stages enable row level security;
alter table public.game_final_settings enable row level security;
alter table public.game_progress enable row level security;
alter table public.game_scan_attempts enable row level security;
alter table public.game_finish_attempts enable row level security;

create or replace function public.game_is_admin()
returns boolean
language sql stable security definer
set search_path = pg_catalog, auth
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
$$;
revoke all on function public.game_is_admin() from public, anon;
grant execute on function public.game_is_admin() to authenticated;

drop policy if exists game_teams_read_own on public.game_teams;
create policy game_teams_read_own on public.game_teams
  for select to authenticated using (auth_user_id = (select auth.uid()));
drop policy if exists game_teams_insert_own on public.game_teams;
create policy game_teams_insert_own on public.game_teams
  for insert to authenticated with check (auth_user_id = (select auth.uid()));
drop policy if exists game_teams_admin_read on public.game_teams;
create policy game_teams_admin_read on public.game_teams
  for select to authenticated using ((select public.game_is_admin()));
drop policy if exists game_progress_read_own on public.game_progress;
create policy game_progress_read_own on public.game_progress
  for select to authenticated using (team_id in
    (select id from public.game_teams where auth_user_id = (select auth.uid())));
drop policy if exists game_progress_admin_read on public.game_progress;
create policy game_progress_admin_read on public.game_progress
  for select to authenticated using ((select public.game_is_admin()));
-- There are deliberately no client-facing policies on stage or attempt data.

revoke all on public.game_teams, public.game_stages, public.game_progress,
  public.game_final_settings, public.game_scan_attempts,
  public.game_finish_attempts from anon, authenticated;
grant select on public.game_teams, public.game_progress to authenticated;
grant insert (name, members, auth_user_id) on public.game_teams to authenticated;

create or replace function public.game_register(p_name text, p_members text[] default '{}')
returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth
as $$
declare v_team public.game_teams;
begin
  if auth.uid() is null then raise exception 'Sign in is required.'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 48 then
    raise exception 'Enter a team name between 2 and 48 characters.';
  end if;
  if coalesce(cardinality(p_members), 0) < 1 then raise exception 'Add at least one teammate name.'; end if;
  if coalesce(cardinality(p_members), 0) > 12 then raise exception 'Too many members.'; end if;
  insert into public.game_teams(name, members, auth_user_id)
  values (btrim(p_name), coalesce(p_members, '{}'), auth.uid()) returning * into v_team;
  return jsonb_build_object('id', v_team.id, 'name', v_team.name, 'status', v_team.status);
exception when unique_violation then
  raise exception 'This account is already registered or that team name is taken.';
end $$;
revoke all on function public.game_register(text, text[]) from public, anon;
grant execute on function public.game_register(text, text[]) to authenticated;

-- Route indices follow the circular order: Library, Cycle Stand, Ball Badminton,
-- Computer Lab, Flag Post, Water Tank, Auditorium, then back to Library.
-- The station QR token is validated in Postgres and immediately unlocks its clue.
drop function if exists public.game_scan_qr(int, text, text);
drop function if exists public.game_try_stage(int, text, text);
create or replace function public.game_try_stage(p_stage int, p_token text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth
as $$
declare v_team uuid; v_status text; v_start int; v_start_at timestamptz;
  v_stage public.game_stages; v_recent int; v_count int; v_expected int;
begin
  if auth.uid() is null then raise exception 'Register a team first.'; end if;
  select id, status, start_stage, start_at into v_team, v_status, v_start, v_start_at
    from public.game_teams where auth_user_id = auth.uid() for update;
  if v_team is null then raise exception 'Register a team first.'; end if;
  if v_status <> 'Approved' or v_start is null or v_start_at is null then
    raise exception 'Your team is waiting for admin approval.';
  end if;
  if clock_timestamp() < v_start_at then raise exception 'Your team start time has not arrived yet.'; end if;
  if p_stage not between 1 and 7 then raise exception 'Invalid station.'; end if;
  select count(*)::int into v_count from public.game_progress where team_id = v_team;
  if v_count >= 7 then raise exception 'Your route is complete. The Sudoku challenge is open.'; end if;
  v_expected := ((v_start - 1 + v_count) % 7) + 1;
  if p_stage <> v_expected then raise exception 'That is not your next station.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_team::text || ':' || p_stage::text, 0));
  delete from public.game_scan_attempts where team_id = v_team and stage = p_stage
    and attempted_at < clock_timestamp() - interval '10 minutes';
  select count(*) into v_recent from public.game_scan_attempts
    where team_id = v_team and stage = p_stage
      and attempted_at >= clock_timestamp() - interval '10 minutes';
  if v_recent >= 5 then return jsonb_build_object('error', 'Too many attempts. Please wait 10 minutes.'); end if;
  insert into public.game_scan_attempts(team_id, stage) values (v_team, p_stage);
  select * into v_stage from public.game_stages
    where stage = p_stage and qr_token = p_token;
  if not found then return jsonb_build_object('error', 'Station QR not accepted.'); end if;
  insert into public.game_progress(team_id, stage) values (v_team, p_stage);
  select count(*)::int into v_count from public.game_progress where team_id = v_team;
  if v_count = 7 then
    return jsonb_build_object('route_complete', true, 'letter', v_stage.letter, 'stage', p_stage);
  end if;
  return jsonb_build_object('route_complete', false, 'letter', v_stage.letter,
    'stage', p_stage, 'clue_ta', v_stage.clue_ta);
end $$;
revoke all on function public.game_try_stage(int, text) from public, anon, authenticated;

-- Remove prior scan APIs that used obsolete signatures or skipped route assignment.
drop function if exists public.game_scan(int, text);
drop function if exists public.game_scan_qr(int, text);
drop function if exists public.game_try_stage(int, text, boolean);
create or replace function public.game_scan_qr(p_stage int, p_token text)
returns jsonb language sql security definer
set search_path = pg_catalog, auth
as $$ select public.game_try_stage(p_stage, p_token) $$;
revoke all on function public.game_scan_qr(int, text) from public, anon;
grant execute on function public.game_scan_qr(int, text) to authenticated;
create or replace function public.game_opening()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, auth
as $$
declare v_clue text; v_status text; v_start int;
begin
  select status, start_stage into v_status, v_start from public.game_teams where auth_user_id = auth.uid();
  if not found then raise exception 'Register a team first.'; end if;
  if v_status <> 'Approved' then raise exception 'Your team is waiting for admin approval.'; end if;
  select opening_clue_ta into v_clue from public.game_stages where stage = v_start;
  return jsonb_build_object('clue_ta', v_clue);
end $$;
revoke all on function public.game_opening() from public, anon;
grant execute on function public.game_opening() to authenticated;

create or replace function public.game_status()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, auth
as $$
declare v_team uuid; v_status text; v_finished timestamptz; v_start int; v_start_at timestamptz;
  v_count int; v_last_stage int; v_latest_clue text; v_letters jsonb;
begin
  select id, status, finished_at, start_stage, start_at
    into v_team, v_status, v_finished, v_start, v_start_at
    from public.game_teams where auth_user_id = auth.uid();
  if v_team is null then return jsonb_build_object('registered', false); end if;
  if v_status <> 'Approved' or v_start is null or v_start_at is null then
    return jsonb_build_object('registered', true, 'approved', false, 'status', v_status,
      'team_name', (select name from public.game_teams where id = v_team));
  end if;
  select count(*)::int into v_count from public.game_progress where team_id = v_team;
  select stage into v_last_stage from public.game_progress where team_id = v_team
    order by solved_at desc limit 1;
  if v_last_stage is null then v_last_stage := 0; end if;
  if v_count = 0 then
    select opening_clue_ta into v_latest_clue from public.game_stages where stage = v_start;
  else
    select clue_ta into v_latest_clue from public.game_stages where stage = v_last_stage;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('stage', p.stage, 'letter', s.letter)
      order by p.solved_at), '[]'::jsonb)
    into v_letters from public.game_progress p join public.game_stages s using (stage)
    where p.team_id = v_team;
  return jsonb_build_object('registered', true, 'approved', true, 'status', v_status,
    'team_name', (select name from public.game_teams where id = v_team),
    'start_at', v_start_at,
    'waiting_to_start', now() < v_start_at,
    'route_complete', v_count = 7, 'progress_count', v_count, 'final_unlocked', v_count = 7,
    'latest_clue', case when v_count < 7 and now() >= v_start_at then v_latest_clue else null end,
    'letters', v_letters, 'finished_at', v_finished);
end $$;
revoke all on function public.game_status() from public, anon;
grant execute on function public.game_status() to authenticated;
create or replace function public.game_final_intro()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, auth
as $$
declare v_team uuid; v_intro text; v_status text;
begin
  select id, status into v_team, v_status from public.game_teams where auth_user_id = auth.uid();
  if v_team is null then raise exception 'Register a team first.'; end if;
  if v_status <> 'Approved' then raise exception 'Your team is waiting for admin approval.'; end if;
  if (select count(*) from public.game_progress where team_id = v_team) < 7 then
    raise exception 'Complete all seven stations first.';
  end if;
  select intro_ta into v_intro from public.game_final_settings where singleton = true;
  return jsonb_build_object('intro_ta', v_intro);
end $$;
revoke all on function public.game_final_intro() from public, anon;
grant execute on function public.game_final_intro() to authenticated;

create or replace function public.admin_game_release_final(p_team_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth
as $$
declare v_name text;
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  if (select count(*) from public.game_progress where team_id = p_team_id) <> 7 then
    raise exception 'Team has not completed all seven stations.';
  end if;
  update public.game_teams set final_released_at = coalesce(final_released_at, clock_timestamp())
    where id = p_team_id and status = 'Approved' returning name into v_name;
  if not found then raise exception 'Approved team not found.'; end if;
  return jsonb_build_object('released', true, 'team_name', v_name);
end $$;
revoke all on function public.admin_game_release_final(uuid) from public, anon;
grant execute on function public.admin_game_release_final(uuid) to authenticated;
create or replace function public.game_finish(p_grid int[], p_final_code text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth
as $$
declare v_team uuid; v_status text; v_i int; v_j int; v_seen int[]; v_recent int;
  v_diagonal_code text;
  v_solution int[] := array[1,2,3,4,3,4,1,2,2,1,4,3,4,3,2,1];
begin
  select id, status into v_team, v_status from public.game_teams where auth_user_id = auth.uid();
  if v_team is null then raise exception 'Register a team first.'; end if;
  if v_status <> 'Approved' then raise exception 'Your team is waiting for admin approval.'; end if;
  if (select count(*) from public.game_progress where team_id = v_team) < 7 then
    raise exception 'Complete all seven stations first.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_team::text || ':finish', 0));
  delete from public.game_finish_attempts where team_id = v_team
    and attempted_at < now() - interval '10 minutes';
  select count(*) into v_recent from public.game_finish_attempts where team_id = v_team
    and attempted_at >= now() - interval '10 minutes';
  if v_recent >= 5 then return jsonb_build_object('error', 'Too many attempts. Please wait 10 minutes.'); end if;
  insert into public.game_finish_attempts(team_id) values (v_team);
  if coalesce(cardinality(p_grid), 0) <> 16 then
    return jsonb_build_object('error', 'Answer not accepted.');
  end if;
  for v_i in 0..15 loop
    if p_grid[v_i + 1] not between 1 and 4 then return jsonb_build_object('error', 'Answer not accepted.'); end if;
    if p_grid[v_i + 1] <> v_solution[v_i + 1] then return jsonb_build_object('error', 'Answer not accepted.'); end if;
  end loop;
  -- Independently enforce Sudoku constraints and the printed givens.
  if p_grid[1] <> 1 or p_grid[4] <> 4 or p_grid[6] <> 4 or p_grid[7] <> 1 or
     p_grid[10] <> 1 or p_grid[11] <> 4 or p_grid[13] <> 4 or p_grid[16] <> 1 then
    return jsonb_build_object('error', 'Answer not accepted.');
  end if;
  for v_i in 0..3 loop
    v_seen := array[]::int[];
    for v_j in 0..3 loop v_seen := array_append(v_seen, p_grid[v_i * 4 + v_j + 1]); end loop;
    if (select count(distinct x) from unnest(v_seen) x) <> 4 then return jsonb_build_object('error', 'Answer not accepted.'); end if;
    v_seen := array[]::int[];
    for v_j in 0..3 loop v_seen := array_append(v_seen, p_grid[v_j * 4 + v_i + 1]); end loop;
    if (select count(distinct x) from unnest(v_seen) x) <> 4 then return jsonb_build_object('error', 'Answer not accepted.'); end if;
  end loop;
  for v_i in 0..1 loop for v_j in 0..1 loop
    v_seen := array[
      p_grid[(v_i * 2) * 4 + (v_j * 2) + 1], p_grid[(v_i * 2) * 4 + (v_j * 2) + 2],
      p_grid[(v_i * 2 + 1) * 4 + (v_j * 2) + 1], p_grid[(v_i * 2 + 1) * 4 + (v_j * 2) + 2]
    ];
    if (select count(distinct x) from unnest(v_seen) x) <> 4 then return jsonb_build_object('error', 'Answer not accepted.'); end if;
  end loop; end loop;
  v_diagonal_code := p_grid[1]::text || p_grid[6]::text || p_grid[11]::text || p_grid[16]::text;
  if coalesce(p_final_code, '') <> v_diagonal_code or v_diagonal_code <> '1441' then
    return jsonb_build_object('error', 'Answer not accepted.');
  end if;
  update public.game_teams set finished_at = coalesce(finished_at, now()) where id = v_team;
  return jsonb_build_object('success', true, 'finished_at',
    (select finished_at from public.game_teams where id = v_team));
end $$;
revoke all on function public.game_finish(int[], text) from public, anon;
grant execute on function public.game_finish(int[], text) to authenticated;

create or replace function public.admin_game_dashboard()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth
as $$
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  return coalesce((select jsonb_agg(row_to_json(q) order by (q.status = 'Pending') desc,
    q.stages_completed desc, q.finished_at asc nulls last, q.created_at asc)
    from (select t.id, t.name, t.members, t.status, t.start_stage, t.start_at, t.final_released_at,
      t.created_at, t.finished_at, count(p.stage)::int as stages_completed,
      max(p.solved_at) as last_activity
      from public.game_teams t left join public.game_progress p on p.team_id = t.id
      group by t.id) q), '[]'::jsonb);
end $$;
revoke all on function public.admin_game_dashboard() from public, anon;
grant execute on function public.admin_game_dashboard() to authenticated;

drop function if exists public.admin_game_approve_team(uuid);
create or replace function public.admin_game_approve_team(
  p_team_id uuid, p_start_stage int, p_start_delay_minutes int, p_start_base timestamptz)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth
as $$
declare v_name text; v_location text; v_start_at timestamptz;
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  if p_start_stage not in (1, 2, 3, 4, 7) then raise exception 'Choose one of the five configured starting stations.'; end if;
  if p_start_delay_minutes not in (0, 2, 4, 6, 8) then raise exception 'Choose a valid stagger delay.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('game-route-assignment', 0));
  if exists (select 1 from public.game_teams t where t.status = 'Approved'
      and t.start_stage = p_start_stage and t.id <> p_team_id
      and (select count(*) from public.game_progress p where p.team_id = t.id) < 7) then
    raise exception 'That starting station is already assigned to an active team.';
  end if;
  select location into v_location from public.game_stages
    where stage = p_start_stage and opening_clue_ta is not null;
  if v_location is null then raise exception 'The selected station is not configured.'; end if;
  if p_start_base is null or p_start_base < clock_timestamp() - interval '1 minute' or
     p_start_base > clock_timestamp() + interval '1 day' then
    raise exception 'Choose a shared start time within the next 24 hours.';
  end if;
  v_start_at := p_start_base + make_interval(mins => p_start_delay_minutes);
  if exists (select 1 from public.game_progress where team_id = p_team_id) then
    raise exception 'A team that has begun the hunt cannot be reassigned.';
  end if;
  update public.game_teams set status = 'Approved', start_stage = p_start_stage,
      start_at = v_start_at where id = p_team_id returning name into v_name;
  if not found then raise exception 'Team not found.'; end if;
  return jsonb_build_object('approved', true, 'team_name', v_name,
    'start_location', v_location, 'start_at', v_start_at);
end $$;
revoke all on function public.admin_game_approve_team(uuid, int, int, timestamptz) from public, anon;
grant execute on function public.admin_game_approve_team(uuid, int, int, timestamptz) to authenticated;
-- Admin-only QR payloads contain public-use random tokens, never the four-digit codes.
create or replace function public.admin_game_qr_payloads()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, auth
as $$
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('stage', stage, 'location', location,
    'token', qr_token) order by stage) from public.game_stages where stage between 1 and 7), '[]'::jsonb);
end $$;
revoke all on function public.admin_game_qr_payloads() from public, anon;
grant execute on function public.admin_game_qr_payloads() to authenticated;

-- Deleting a team is available only to an authenticated ROOTS game admin.
-- Team-linked game data is removed by the existing ON DELETE CASCADE constraints.
create or replace function public.admin_game_delete_team(p_team_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth
as $$
declare v_name text;
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  delete from public.game_teams where id = p_team_id returning name into v_name;
  if not found then raise exception 'Team not found.'; end if;
  return jsonb_build_object('deleted', true, 'team_name', v_name);
end $$;
revoke all on function public.admin_game_delete_team(uuid) from public, anon;
grant execute on function public.admin_game_delete_team(uuid) to authenticated;

