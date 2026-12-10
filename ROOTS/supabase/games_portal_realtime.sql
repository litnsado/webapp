-- Follow-up for projects that already ran games_portal.sql before realtime access was added.
-- The new question identity table is private; portal_questions contains no submitter identifier.
alter table public.portal_questions drop column if exists auth_user_id;

create table if not exists public.portal_question_attempts (
  id bigint generated always as identity primary key,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index if not exists portal_question_attempts_recent_idx
  on public.portal_question_attempts(auth_user_id,attempted_at desc);
alter table public.portal_question_attempts enable row level security;
revoke all on public.portal_question_attempts from anon,authenticated;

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
revoke all on function public.portal_submit_question(text) from public,anon;
grant execute on function public.portal_submit_question(text) to authenticated;

drop policy if exists portal_sessions_live_read on public.portal_sessions;
create policy portal_sessions_live_read on public.portal_sessions
  for select to authenticated using (true);
drop policy if exists portal_scores_live_read on public.portal_scores;
create policy portal_scores_live_read on public.portal_scores
  for select to authenticated using (true);
drop policy if exists portal_display_live_read on public.portal_display;
create policy portal_display_live_read on public.portal_display
  for select to authenticated using (true);
drop policy if exists portal_participants_admin_read on public.portal_participants;
create policy portal_participants_admin_read on public.portal_participants
  for select to authenticated using ((select public.portal_is_admin()));
drop policy if exists portal_questions_admin_read on public.portal_questions;
create policy portal_questions_admin_read on public.portal_questions
  for select to authenticated using ((select public.portal_is_admin()));
drop policy if exists portal_drawings_admin_read on public.portal_drawings;
create policy portal_drawings_admin_read on public.portal_drawings
  for select to authenticated using ((select public.portal_is_admin()));
drop policy if exists portal_submissions_admin_read on public.portal_submissions;
create policy portal_submissions_admin_read on public.portal_submissions
  for select to authenticated using ((select public.portal_is_admin()));

grant select on public.portal_sessions,public.portal_scores,public.portal_display,
  public.portal_participants,public.portal_questions,public.portal_drawings,public.portal_submissions to authenticated;
revoke insert,update,delete on public.portal_sessions,public.portal_scores,public.portal_display,
  public.portal_participants,public.portal_questions,public.portal_drawings,public.portal_submissions from anon,authenticated;

do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    begin alter publication supabase_realtime add table public.portal_drawings; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.portal_submissions; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.portal_display; exception when duplicate_object then null; end;
  end if;
end $$;
