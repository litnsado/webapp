-- Follow-up hardening for Democracy Chess.
-- Restrict the trusted vote/commit RPCs to the Edge Function service role only.
revoke all on function public.democracy_record_vote(uuid,integer,uuid,text,text),
 public.democracy_commit_move(uuid,integer,text,text,text,text,integer,boolean,text) from public,anon,authenticated;
grant execute on function public.democracy_record_vote(uuid,integer,uuid,text,text),
 public.democracy_commit_move(uuid,integer,text,text,text,text,integer,boolean,text) to service_role;

-- A no-vote extension changes only this turn's deadline; future turns retain the configured 20-second duration.
create or replace function public.democracy_extend_turn(p_match_id uuid,p_seconds integer default 10) returns jsonb
language plpgsql security definer set search_path=pg_catalog,auth,public as $$
declare v_votes integer;
begin
 if not public.portal_is_admin() then raise exception 'Game Master access required.'; end if;
 if p_seconds not between 5 and 60 then raise exception 'Extension must be 5–60 seconds.'; end if;
 select count(*) into v_votes from public.democracy_votes v join public.democracy_matches m on m.id=v.match_id
 where v.match_id=p_match_id and v.turn_number=m.turn_number;
 update public.democracy_matches set turn_started_at=now(),turn_deadline_at=now()+make_interval(secs=>p_seconds),updated_at=now()
 where id=p_match_id and status='live' and turn_deadline_at<=now() and v_votes=0;
 if not found then raise exception 'வாக்குகள் ஏற்கெனவே வந்துள்ளன அல்லது நேரம் இன்னும் முடியவில்லை.'; end if;
 return jsonb_build_object('extended',true);
end $$;

-- Re-selecting the same move does not reset its original tie-break timestamp.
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
 on conflict(match_id,turn_number,user_id) do update
 set uci=excluded.uci,voted_at=case when democracy_votes.uci is distinct from excluded.uci then clock_timestamp() else democracy_votes.voted_at end;
 update public.democracy_matches set vote_revision=vote_revision+1,updated_at=now() where id=p_match_id;
 return jsonb_build_object('voted',true);
end $$;
revoke all on function public.democracy_record_vote(uuid,integer,uuid,text,text) from public,anon,authenticated;
grant execute on function public.democracy_record_vote(uuid,integer,uuid,text,text) to service_role;
