-- ROOTS · Dynamic reunion access-code login (replaces fixed phone requirement for event participants).
-- Default event code: ROOTS2007. Change it before sharing if desired.
begin;

create table if not exists public.game_access_grants (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.game_access_grants enable row level security;
revoke all on public.game_access_grants from public, anon, authenticated;

create table if not exists public.game_access_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index if not exists game_access_attempts_user_time_idx
  on public.game_access_attempts(user_id, attempted_at desc);
alter table public.game_access_attempts enable row level security;
revoke all on public.game_access_attempts from public, anon, authenticated;

create table if not exists public.game_access_config (
  singleton boolean primary key default true check(singleton),
  code_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.game_access_config enable row level security;
revoke all on public.game_access_config from public, anon, authenticated;

insert into public.game_access_config(singleton, code_hash)
values(true, crypt('ROOTS2007', gen_salt('bf')))
on conflict(singleton) do nothing;

create or replace function public.game_has_event_access()
returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth
as $$
  select exists(
    select 1 from public.game_access_grants
    where user_id=auth.uid() and expires_at>now()
  )
$$;
revoke all on function public.game_has_event_access() from public, anon;
grant execute on function public.game_has_event_access() to authenticated;

create or replace function public.game_verify_event_code(p_code text)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,auth,extensions
as $
declare v_uid uuid:=auth.uid(); v_hash text; v_count integer;
begin
  if v_uid is null then raise exception 'Start a participant session first.'; end if;
  if not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
    -- A previously phone-verified participant may continue without re-entering the event code.
    if exists(select 1 from auth.users where id=v_uid and phone_confirmed_at is not null) then
      return jsonb_build_object('ok',true,'expires_in_hours',18);
    end if;
  end if;
  delete from public.game_access_attempts where attempted_at<now()-interval '1 hour';
  select count(*) into v_count from public.game_access_attempts
    where user_id=v_uid and attempted_at>now()-interval '15 minutes';
  if v_count>=8 then raise exception 'Too many attempts. Please wait 15 minutes.'; end if;
  insert into public.game_access_attempts(user_id) values(v_uid);
  select code_hash into v_hash from public.game_access_config where singleton=true;
  if v_hash is null or p_code is null or length(p_code)>80
     or crypt(upper(btrim(p_code)),v_hash)<>v_hash then
    raise exception 'That reunion access code is not correct.';
  end if;
  insert into public.game_access_grants(user_id,expires_at)
  values(v_uid,now()+interval '18 hours')
  on conflict(user_id) do update set granted_at=now(),expires_at=excluded.expires_at;
  return jsonb_build_object('ok',true,'expires_in_hours',18);
end $$;
revoke all on function public.game_verify_event_code(text) from public, anon;
grant execute on function public.game_verify_event_code(text) to authenticated;

create or replace function public.game_require_verified_phone()
returns void language plpgsql stable security definer
set search_path=pg_catalog,auth,public
as $$
declare v_uid uuid:=auth.uid(); v_confirmed timestamptz; v_anonymous boolean;
begin
  if v_uid is null then raise exception 'Enter the reunion access code first.'; end if;
  v_anonymous:=coalesce((auth.jwt()->>'is_anonymous')::boolean,false);
  select phone_confirmed_at into v_confirmed from auth.users where id=v_uid;
  if (v_anonymous or v_confirmed is null)
     and not exists(select 1 from public.game_access_grants where user_id=v_uid and expires_at>now()) then
    raise exception 'Enter the reunion access code to continue.';
  end if;
end $$;
revoke all on function public.game_require_verified_phone() from public,anon,authenticated;

drop policy if exists game_members_read_self on public.game_members;
create policy game_members_read_self on public.game_members
for select to authenticated
using (
  auth_user_id=(select auth.uid())
  and (
    coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false)=false
    or exists(select 1 from public.game_access_grants g where g.user_id=(select auth.uid()) and g.expires_at>now())
  )
);

-- Permit event-code-authorized anonymous identities to join teams as well as phone-verified identities.
do $patch$
declare v_def text; v_old text; v_new text;
begin
  v_def:=pg_get_functiondef('public.game_join_team(text,uuid,text)'::regprocedure);
  v_old:='if v_phone is null or v_confirmed is null then raise exception ''A verified mobile number is required.''; end if;';
  v_new:='if (v_phone is null or v_confirmed is null) and not exists(select 1 from public.game_access_grants where user_id=v_uid and expires_at>now()) then raise exception ''Enter the reunion access code first.''; end if;';
  if position(v_old in v_def)=0 then
    if position(v_new in v_def)=0 then raise exception 'Could not safely patch game_join_team phone check.'; end if;
  else
    v_def:=replace(v_def,v_old,v_new);
    execute v_def;
  end if;
end $patch$;

commit;
