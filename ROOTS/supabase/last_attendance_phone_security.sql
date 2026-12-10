-- ROOTS · Require a real, phone-verified participant identity for all hunt RPCs.
begin;

create or replace function public.game_require_verified_phone()
returns void
language plpgsql
stable
security definer
set search_path=pg_catalog,auth
as $$
declare v_confirmed timestamptz; v_uid uuid:=auth.uid(); v_anonymous boolean;
begin
  if v_uid is null then raise exception 'Verify your mobile number first.'; end if;
  v_anonymous:=coalesce((auth.jwt()->>'is_anonymous')::boolean,false);
  select phone_confirmed_at into v_confirmed from auth.users where id=v_uid;
  if v_anonymous or v_confirmed is null then
    raise exception 'A verified mobile number is required to access the treasure hunt.';
  end if;
end $$;
revoke all on function public.game_require_verified_phone() from public,anon,authenticated;

drop policy if exists game_members_read_self on public.game_members;
create policy game_members_read_self on public.game_members
for select to authenticated
using (
  auth_user_id=(select auth.uid())
  and coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)=false
);

-- Inject the same verified-phone guard into every participant-facing SECURITY DEFINER RPC.
do $migration$
declare v_signature text; v_definition text;
begin
  foreach v_signature in array array[
    'public.game_team_options()',
    'public.game_status()',
    'public.game_try_stage(integer,text)',
    'public.game_finish(integer[],text)',
    'public.game_opening()',
    'public.game_final_intro()',
    'public.game_submit_bonus(integer,text)'
  ]
  loop
    v_definition:=pg_get_functiondef(to_regprocedure(v_signature));
    if position(E'\nbegin\n' in v_definition)=0 then
      raise exception 'Could not safely add verified-phone guard to %',v_signature;
    end if;
    v_definition:=replace(v_definition,E'\nbegin\n',E'\nbegin\n  perform public.game_require_verified_phone();\n');
    execute v_definition;
  end loop;
end $migration$;

commit;