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