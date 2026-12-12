create table if not exists public.game_backup_qr_uses (
  team_id uuid primary key references public.game_teams(id) on delete cascade,
  stage integer not null check (stage between 1 and 7),
  used_at timestamptz not null default now()
);
alter table public.game_backup_qr_uses enable row level security;
revoke all on table public.game_backup_qr_uses from public, anon, authenticated;

create or replace function public.admin_game_qr_payloads()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, auth, public
as $$
begin
  if not public.game_is_admin() then raise exception 'Admin access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('stage',q.stage,'location',q.location,'token',q.token) order by q.stage,q.sort_order)
  from (
    select stage,location,qr_token token,1 sort_order from public.game_stages where stage between 1 and 7
    union all
    select replaces_stage,label||' (replacement)',qr_token,2 from public.game_aux_stations
      where active and mode='replacement' and replaces_stage is not null
    union all
    select 8,'Emergency backup QR — use once when a station QR cannot be scanned',qr_token,3
      from public.game_aux_stations where slot=8 and active
  ) q),'[]'::jsonb);
end;
$$;
revoke all on function public.admin_game_qr_payloads() from public, anon;
grant execute on function public.admin_game_qr_payloads() to authenticated;

create or replace function public.game_try_stage(p_stage integer,p_token text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog,auth,public
as $$
declare
 v_team uuid;v_status text;v_start integer;v_start_at timestamptz;v_stage public.game_stages;
 v_recent integer;v_count integer;v_expected integer;
begin
 perform public.game_require_verified_phone();
 select m.team_id,t.status,t.start_stage,t.start_at into v_team,v_status,v_start,v_start_at
 from public.game_members m join public.game_teams t on t.id=m.team_id
 where m.auth_user_id=auth.uid() for update of t;
 if v_team is null then raise exception 'Join a team first.';end if;
 if v_status<>'Approved' or v_start is null or v_start_at is null then
   raise exception 'Your team is waiting for admin approval.';
 end if;
 if clock_timestamp()<v_start_at then raise exception 'Your team start time has not arrived yet.';end if;
 if p_stage is null or p_stage not between 1 and 8 then raise exception 'Invalid station QR.';end if;
 select count(*)::integer into v_count from public.game_progress where team_id=v_team;
 if v_count>=7 then raise exception 'Your route is complete. Contact the Game Master.';end if;
 v_expected:=((v_start-1-v_count+7)%7)+1;
 if p_stage=8 then
   if not exists(select 1 from public.game_aux_stations a where a.slot=8 and a.active and a.qr_token=p_token) then
     return jsonb_build_object('error','Backup QR not accepted.');
   end if;
   if exists(select 1 from public.game_backup_qr_uses where team_id=v_team) then
     return jsonb_build_object('error','Your team has already used the backup QR.');
   end if;
 elsif p_stage<>v_expected then
   raise exception 'That is not your next station.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(v_team::text||':'||v_expected::text,0));
 delete from public.game_scan_attempts where team_id=v_team and stage=v_expected
   and attempted_at<clock_timestamp()-interval '10 minutes';
 select count(*) into v_recent from public.game_scan_attempts where team_id=v_team and stage=v_expected
   and attempted_at>=clock_timestamp()-interval '10 minutes';
 if v_recent>=5 then return jsonb_build_object('error','Too many attempts. Please wait 10 minutes.');end if;
 insert into public.game_scan_attempts(team_id,stage) values(v_team,v_expected);
 if p_stage=8 then
   select * into v_stage from public.game_stages where stage=v_expected;
 else
   select * into v_stage from public.game_stages s where s.stage=v_expected and (
     (exists(select 1 from public.game_aux_stations a where a.active and a.mode='replacement' and a.replaces_stage=v_expected)
      and exists(select 1 from public.game_aux_stations a where a.qr_token=p_token and a.active and a.mode='replacement' and a.replaces_stage=v_expected))
     or
     (not exists(select 1 from public.game_aux_stations a where a.active and a.mode='replacement' and a.replaces_stage=v_expected)
      and s.qr_token=p_token)
   );
 end if;
 if not found then return jsonb_build_object('error','Station QR not accepted.');end if;
 if p_stage=8 then insert into public.game_backup_qr_uses(team_id,stage) values(v_team,v_expected);end if;
 insert into public.game_progress(team_id,stage) values(v_team,v_expected);
 select count(*)::integer into v_count from public.game_progress where team_id=v_team;
 if v_count=7 then return jsonb_build_object('route_complete',true,'letter',v_stage.letter,'stage',v_expected);end if;
 return jsonb_build_object('route_complete',false,'letter',v_stage.letter,'stage',v_expected,
   'clue_ta',(select opening_clue_ta from public.game_stages where stage=((v_start-1-v_count+7)%7)+1));
end;
$$;
revoke all on function public.game_try_stage(integer,text) from public,anon,authenticated;

create or replace function public.game_scan_qr(p_stage integer,p_token text)
returns jsonb language sql security definer
set search_path = pg_catalog,auth,public
as $$ select public.game_try_stage(p_stage,p_token) $$;
revoke all on function public.game_scan_qr(integer,text) from public,anon;
grant execute on function public.game_scan_qr(integer,text) to authenticated;
