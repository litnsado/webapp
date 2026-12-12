-- Final word must be TEACHER before the final Sudoku can be unlocked.
-- Apply after the ROOTS Treasure Hunt schema. Replaces the legacy no-argument RPC.
create or replace function public.game_mark_word_solved(p_answer text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, public
as $$
declare
  v_team uuid;
  v_count integer;
  v_released timestamptz;
  v_status text;
  v_word_at timestamptz;
  v_answer text;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  perform public.game_require_verified_phone();
  select m.team_id,t.status,t.final_released_at,t.word_solved_at
    into v_team,v_status,v_released,v_word_at
  from public.game_members m
  join public.game_teams t on t.id=m.team_id
  where m.auth_user_id=auth.uid()
  limit 1;
  if v_team is null then raise exception 'Join a team first.'; end if;
  if v_status <> 'Approved' then raise exception 'Your team is waiting for admin approval.'; end if;
  if v_released is null then raise exception 'Complete the route and wait for the final challenge to unlock.'; end if;
  select count(*)::integer into v_count from public.game_progress where team_id=v_team;
  if v_count < 7 then raise exception 'Complete all seven stations first.'; end if;
  v_answer := upper(regexp_replace(coalesce(p_answer,''), '[^A-Za-z]', '', 'g'));
  if v_answer <> 'TEACHER' then
    return jsonb_build_object('success',false,'message','Not quite. Hint: think of the person who teaches a class.');
  end if;
  update public.game_teams set word_solved_at=coalesce(word_solved_at,now()) where id=v_team
    returning word_solved_at into v_word_at;
  return jsonb_build_object('success',true,'word_solved_at',v_word_at);
end;
$$;
revoke all on function public.game_mark_word_solved(text) from public, anon, authenticated;
grant execute on function public.game_mark_word_solved(text) to authenticated;
revoke all on function public.game_mark_word_solved() from public, anon, authenticated;
