-- ROOTS Democracy Chess: additive schema. Existing Games Arena and treasure-hunt tables are untouched.
create extension if not exists pgcrypto;
create table if not exists public.democracy_matches (
 id uuid primary key default gen_random_uuid(), event_key text not null default 'roots-2007-12-13',
 status text not null default 'waiting' check(status in ('waiting','live','paused','completed')),
 fen text not null default 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
 current_color text not null default 'w' check(current_color in ('w','b')), turn_number integer not null default 1 check(turn_number>0),
 turn_seconds integer not null default 20 check(turn_seconds between 5 and 120), turn_started_at timestamptz, turn_deadline_at timestamptz,
 remaining_seconds integer, vote_revision bigint not null default 0, result text, created_by uuid references auth.users(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists democracy_one_open_match_per_event on public.democracy_matches(event_key) where status in ('waiting','live','paused');
create table if not exists public.democracy_team_members (
 match_id uuid not null references public.democracy_matches(id) on delete cascade,
 participant_id uuid not null references public.portal_participants(id) on delete cascade,
 color text not null check(color in ('w','b')), joined_at timestamptz not null default now(), primary key(match_id,participant_id)
);
create index if not exists democracy_team_members_color_idx on public.democracy_team_members(match_id,color,joined_at);
create table if not exists public.democracy_votes (
 match_id uuid not null references public.democracy_matches(id) on delete cascade, turn_number integer not null,
 user_id uuid not null references auth.users(id) on delete cascade, uci text not null check(uci ~ '^[a-h][1-8][a-h][1-8][qrbn]?$'),
 voted_at timestamptz not null default now(), primary key(match_id,turn_number,user_id)
);
create index if not exists democracy_votes_tally_idx on public.democracy_votes(match_id,turn_number,uci,voted_at);
create table if not exists public.democracy_moves (
 match_id uuid not null references public.democracy_matches(id) on delete cascade, turn_number integer not null,
 color text not null check(color in ('w','b')), uci text not null, san text not null, fen_before text not null, fen_after text not null,
 vote_count integer not null default 0, tie_break boolean not null default false, played_at timestamptz not null default now(),
 primary key(match_id,turn_number)
);
alter table public.democracy_matches enable row level security; alter table public.democracy_team_members enable row level security;
alter table public.democracy_votes enable row level security; alter table public.democracy_moves enable row level security;
revoke all on public.democracy_matches,public.democracy_team_members,public.democracy_votes,public.democracy_moves from anon,authenticated;
grant select on public.democracy_matches,public.democracy_team_members,public.democracy_moves to authenticated;
create policy democracy_match_read on public.democracy_matches for select to authenticated using(true);
create policy democracy_members_read on public.democracy_team_members for select to authenticated using(true);
create policy democracy_moves_read on public.democracy_moves for select to authenticated using(true);

create or replace function public.democracy_create_match(p_turn_seconds integer default 20) returns uuid
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_id uuid;
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 if p_turn_seconds not between 5 and 120 then raise exception 'Turn duration must be between 5 and 120 seconds.'; end if;
 if exists(select 1 from public.democracy_matches where event_key='roots-2007-12-13' and status in ('waiting','live','paused')) then raise exception 'An open Democracy Chess match already exists.'; end if;
 insert into public.democracy_matches(event_key,turn_seconds,created_by) values('roots-2007-12-13',p_turn_seconds,auth.uid()) returning id into v_id; return v_id;
end $$;

create or replace function public.democracy_join_team(p_match_id uuid,p_color text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_participant uuid; v_status text;
begin
 if auth.uid() is null then raise exception 'ROOTS-ல் உள்நுழையுங்கள்.'; end if;
 if p_color not in ('w','b') then raise exception 'Invalid team.'; end if;
 select id into v_participant from public.portal_participants where auth_user_id=auth.uid();
 if v_participant is null then raise exception 'முதலில் ROOTS Games Arena-வில் இணையுங்கள்.'; end if;
 select status into v_status from public.democracy_matches where id=p_match_id for update;
 if v_status is distinct from 'waiting' then raise exception 'அணி தேர்வு முடிந்துவிட்டது.'; end if;
 insert into public.democracy_team_members(match_id,participant_id,color) values(p_match_id,v_participant,p_color)
 on conflict(match_id,participant_id) do update set color=excluded.color,joined_at=now();
 return jsonb_build_object('joined',true,'color',p_color);
end $$;

create or replace function public.democracy_auto_balance(p_match_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_status text; v_count integer;
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 select status into v_status from public.democracy_matches where id=p_match_id for update;
 if v_status is distinct from 'waiting' then raise exception 'Teams can only be balanced before the match starts.'; end if;
 with ranked as(select participant_id,row_number() over(order by joined_at,participant_id) rn from public.democracy_team_members where match_id=p_match_id)
 update public.democracy_team_members m set color=case when r.rn%2=1 then 'w' else 'b' end from ranked r where m.match_id=p_match_id and m.participant_id=r.participant_id;
 select count(*) into v_count from public.democracy_team_members where match_id=p_match_id;
 return jsonb_build_object('balanced',true,'members',v_count);
end $$;

create or replace function public.democracy_start_match(p_match_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_status text; v_white integer; v_black integer;
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 select status into v_status from public.democracy_matches where id=p_match_id for update;
 if v_status is distinct from 'waiting' then raise exception 'Match is not waiting.'; end if;
 select count(*) filter(where color='w'),count(*) filter(where color='b') into v_white,v_black from public.democracy_team_members where match_id=p_match_id;
 if v_white=0 or v_black=0 then raise exception 'Both teams need at least one participant.'; end if;
 update public.democracy_matches set status='live',fen='rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
 current_color='w',turn_number=1,turn_started_at=now(),turn_deadline_at=now()+make_interval(secs=>turn_seconds),remaining_seconds=null,result=null,updated_at=now() where id=p_match_id;
 return jsonb_build_object('started',true);
end $$;

create or replace function public.democracy_pause_match(p_match_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 update public.democracy_matches set status='paused',remaining_seconds=greatest(0,ceil(extract(epoch from(turn_deadline_at-now())))::integer),turn_deadline_at=null,updated_at=now()
 where id=p_match_id and status='live';
 if not found then raise exception 'No live match to pause.'; end if; return jsonb_build_object('paused',true);
end $$;
create or replace function public.democracy_resume_match(p_match_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 update public.democracy_matches set status='live',turn_started_at=now(),turn_deadline_at=now()+make_interval(secs=>coalesce(remaining_seconds,turn_seconds)),remaining_seconds=null,updated_at=now()
 where id=p_match_id and status='paused';
 if not found then raise exception 'No paused match to resume.'; end if; return jsonb_build_object('resumed',true);
end $$;
create or replace function public.democracy_end_match(p_match_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 update public.democracy_matches set status='completed',result=coalesce(result,'ஆட்டம் நிர்வாகியால் முடிக்கப்பட்டது'),turn_deadline_at=null,updated_at=now()
 where id=p_match_id and status in ('waiting','live','paused');
 if not found then raise exception 'No open match.'; end if; return jsonb_build_object('ended',true);
end $$;
create or replace function public.democracy_extend_turn(p_match_id uuid,p_seconds integer default 10) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_votes integer;
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 if p_seconds not between 5 and 60 then raise exception 'Extension must be 5–60 seconds.'; end if;
 select count(*) into v_votes from public.democracy_votes v join public.democracy_matches m on m.id=v.match_id where v.match_id=p_match_id and v.turn_number=m.turn_number;
 update public.democracy_matches set turn_started_at=now(),turn_deadline_at=now()+make_interval(secs=>p_seconds),updated_at=now()
 where id=p_match_id and status='live' and turn_deadline_at<=now() and v_votes=0;
 if not found then raise exception 'வாக்குகள் ஏற்கெனவே வந்துள்ளன அல்லது நேரம் இன்னும் முடியவில்லை.'; end if; return jsonb_build_object('extended',true);
end $$;

create or replace function public.democracy_record_vote(p_match_id uuid,p_turn_number integer,p_user_id uuid,p_uci text,p_expected_fen text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_match public.democracy_matches%rowtype; v_color text; v_participant uuid;
begin
 if current_setting('request.jwt.claim.role',true)<>'service_role' then raise exception 'Trusted vote service required.'; end if;
 select * into v_match from public.democracy_matches where id=p_match_id for update;
 if v_match.status<>'live' or v_match.turn_number<>p_turn_number or v_match.fen<>p_expected_fen then raise exception 'Board changed. Refresh and vote again.'; end if;
 if v_match.turn_deadline_at<=now() then raise exception 'வாக்குப்பதிவு நேரம் முடிந்துவிட்டது.'; end if;
 select id into v_participant from public.portal_participants where auth_user_id=p_user_id;
 select color into v_color from public.democracy_team_members where match_id=p_match_id and participant_id=v_participant;
 if v_color is distinct from v_match.current_color then raise exception 'இப்போது உங்கள் அணியின் முறை இல்லை.'; end if;
 if p_uci !~ '^[a-h][1-8][a-h][1-8][qrbn]?$' then raise exception 'Invalid move.'; end if;
 insert into public.democracy_votes(match_id,turn_number,user_id,uci,voted_at) values(p_match_id,p_turn_number,p_user_id,p_uci,clock_timestamp())
 on conflict(match_id,turn_number,user_id) do update set uci=excluded.uci,voted_at=case when democracy_votes.uci is distinct from excluded.uci then clock_timestamp() else democracy_votes.voted_at end;
 update public.democracy_matches set vote_revision=vote_revision+1,updated_at=now() where id=p_match_id;
 return jsonb_build_object('voted',true);
end $$;

create or replace function public.democracy_commit_move(p_match_id uuid,p_turn_number integer,p_expected_fen text,p_uci text,p_san text,p_fen_after text,p_vote_count integer,p_tie_break boolean,p_result text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_match public.democracy_matches%rowtype; v_top integer; v_earliest timestamptz; v_winner text; v_total integer;
begin
 if auth.role()<>'service_role' then raise exception 'Trusted vote service required.'; end if;
 select * into v_match from public.democracy_matches where id=p_match_id for update;
 if v_match.status<>'live' or v_match.turn_number<>p_turn_number or v_match.fen<>p_expected_fen then raise exception 'Turn already resolved or board changed.'; end if;
 if v_match.turn_deadline_at>now() then raise exception 'வாக்குப்பதிவு இன்னும் முடியவில்லை.'; end if;
 select count(*) into v_total from public.democracy_votes where match_id=p_match_id and turn_number=p_turn_number;
 if v_total=0 then raise exception 'NO_VOTES'; end if;
 with tally as(select uci,count(*) votes,min(voted_at) first_vote from public.democracy_votes where match_id=p_match_id and turn_number=p_turn_number group by uci),
 top_moves as(select * from tally where votes=(select max(votes) from tally))
 select votes,first_vote,uci into v_top,v_earliest,v_winner from top_moves order by first_vote asc,uci asc limit 1;
 if v_winner<>p_uci or v_top<>p_vote_count then raise exception 'Vote result changed. Refresh the board.'; end if;
 insert into public.democracy_moves(match_id,turn_number,color,uci,san,fen_before,fen_after,vote_count,tie_break)
 values(p_match_id,p_turn_number,v_match.current_color,p_uci,p_san,p_expected_fen,p_fen_after,v_top,
 (select count(*)>1 from(select count(*) n from public.democracy_votes where match_id=p_match_id and turn_number=p_turn_number group by uci)x where n=v_top));
 update public.democracy_matches set fen=p_fen_after,current_color=case when current_color='w' then 'b' else 'w' end,turn_number=turn_number+1,
 turn_started_at=case when p_result is null then now() else null end,turn_deadline_at=case when p_result is null then now()+make_interval(secs=>turn_seconds) else null end,
 status=case when p_result is null then 'live' else 'completed' end,result=p_result,updated_at=now() where id=p_match_id;
 return jsonb_build_object('committed',true,'uci',p_uci,'vote_count',v_top);
end $$;

create or replace function public.democracy_state(p_match_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,auth,public as $$
declare v_match public.democracy_matches%rowtype; v_participant uuid; v_team text; v_vote text; v_admin boolean;
begin
 if auth.uid() is null then raise exception 'ROOTS sign-in required.'; end if;
 select id into v_participant from public.portal_participants where auth_user_id=auth.uid(); v_admin:=public.portal_is_admin();
 if p_match_id is null then select * into v_match from public.democracy_matches where event_key='roots-2007-12-13' order by created_at desc limit 1;
 else select * into v_match from public.democracy_matches where id=p_match_id; end if;
 if v_match.id is null then return jsonb_build_object('match',null,'me',null,'members','[]'::jsonb,'moves','[]'::jsonb); end if;
 select color into v_team from public.democracy_team_members where match_id=v_match.id and participant_id=v_participant;
 select uci into v_vote from public.democracy_votes where match_id=v_match.id and turn_number=v_match.turn_number and user_id=auth.uid();
 return jsonb_build_object('match',to_jsonb(v_match),'me',case when v_participant is null then null else jsonb_build_object('participant_id',v_participant,'team',v_team) end,
 'is_admin',v_admin,'members',(select coalesce(jsonb_agg(jsonb_build_object('display_name',p.display_name,'color',tm.color) order by tm.joined_at),'[]') from public.democracy_team_members tm join public.portal_participants p on p.id=tm.participant_id where tm.match_id=v_match.id),
 'team_counts',(select jsonb_build_object('w',count(*) filter(where color='w'),'b',count(*) filter(where color='b')) from public.democracy_team_members where match_id=v_match.id),
 'my_vote',v_vote,'moves',(select coalesce(jsonb_agg(jsonb_build_object('turn_number',turn_number,'color',color,'san',san,'fen_before',fen_before,'fen_after',fen_after,'vote_count',vote_count,'tie_break',tie_break,'played_at',played_at) order by turn_number),'[]') from public.democracy_moves where match_id=v_match.id));
end $$;

revoke all on function public.democracy_create_match(integer),public.democracy_join_team(uuid,text),public.democracy_auto_balance(uuid),public.democracy_start_match(uuid),public.democracy_pause_match(uuid),public.democracy_resume_match(uuid),public.democracy_end_match(uuid),public.democracy_extend_turn(uuid,integer),public.democracy_record_vote(uuid,integer,uuid,text,text),public.democracy_commit_move(uuid,integer,text,text,text,text,integer,boolean,text),public.democracy_state(uuid) from public,anon;
grant execute on function public.democracy_create_match(integer),public.democracy_join_team(uuid,text),public.democracy_auto_balance(uuid),public.democracy_start_match(uuid),public.democracy_pause_match(uuid),public.democracy_resume_match(uuid),public.democracy_end_match(uuid),public.democracy_extend_turn(uuid,integer),public.democracy_state(uuid) to authenticated;
revoke all on function public.democracy_record_vote(uuid,integer,uuid,text,text),public.democracy_commit_move(uuid,integer,text,text,text,text,integer,boolean,text) from public,anon,authenticated;
grant execute on function public.democracy_record_vote(uuid,integer,uuid,text,text),public.democracy_commit_move(uuid,integer,text,text,text,text,integer,boolean,text) to service_role;
do $$ begin if exists(select 1 from pg_publication where pubname='supabase_realtime') then
 begin alter publication supabase_realtime add table public.democracy_matches; exception when duplicate_object then null; end;
 begin alter publication supabase_realtime add table public.democracy_team_members; exception when duplicate_object then null; end;
 begin alter publication supabase_realtime add table public.democracy_moves; exception when duplicate_object then null; end;
end if; end $$;