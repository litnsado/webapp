-- Allow Game Masters to assign the December 13 reunion schedule from earlier in the week.
begin;
do $migration$
declare v_definition text;
begin
  v_definition:=pg_get_functiondef('public.admin_game_approve_team(uuid,integer,integer,timestamp with time zone)'::regprocedure);
  if position('interval ''1 day''' in v_definition)=0 then
    raise exception 'Expected one-day schedule limit was not found; inspect function before retrying.';
  end if;
  v_definition:=replace(v_definition,'interval ''1 day''','interval ''30 days''');
  v_definition:=replace(v_definition,'within the next 24 hours','within the next 30 days');
  execute v_definition;
end $migration$;
commit;