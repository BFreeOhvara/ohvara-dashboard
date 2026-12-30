-- 415 · P1288: the same switches for everybody.
-- A new team starts with what Saint Imperial has. What needs Eterna comes on the day the team connects it. An agent with no team has Athena
-- and Submit a deal too. Nobody loses anything, and a switch somebody turned off stays off.
-- Two stay off: the call sheet (health answers, waits for Brayden) and the forms robot (it needs a bot and a key of its own).
-- One setting turns the starting set off again: app_settings.same_for_all = false.
-- Undo: supabase/undo/415_undo.sql. Test: supabase/tests/p1288_same.sql

set local lock_timeout = '4s';

alter table public.app_settings add column if not exists same_for_all boolean not null default true;
alter table public.athena_people add column if not exists solo boolean not null default false;   -- has her as an agent with no team
comment on column public.app_settings.same_for_all is 'P1288: a new team, and an agent with no team, start with the same switches Saint Imperial has.';

-- 1. A new team ------------------------------------------------------------------------------------------------------------------------
create or replace function public.team_start_with(p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not coalesce((select same_for_all from app_settings where id = 1), true) then return; end if;
  select kind into k from agent_teams where id = p_team;
  if k is null then return; end if;
  insert into athena_teams (team_id, is_on) values (p_team, true) on conflict do nothing;
  insert into deal_teams (team_id, form_on, form_at) values (p_team, true, now()) on conflict do nothing;      -- posting to WhatsApp needs the team's own group
  insert into team_news_settings (team_id, is_on) values (p_team, true) on conflict do nothing;
  if k = 'house' then                                                                                       -- an agency has no Agents list with steps
    insert into team_ai (team_id, is_on, cfg) values (p_team, true, '{"tracker_notes": true}') on conflict do nothing;
    insert into idea_teams (team_id, is_on) values (p_team, true) on conflict do nothing;
    insert into team_tracker_settings (team_id, paths_on, own_updates) values (p_team, true, true) on conflict do nothing;
  end if;
end $$;

create or replace function public.team_started() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin perform team_start_with(new.id);
  exception when others then raise warning 'P1288 team_started: %', sqlerrm; end;   -- a switch never stops a team from starting
  return null;
end $$;
drop trigger if exists team_started on public.agent_teams;
create trigger team_started after insert on public.agent_teams for each row execute function public.team_started();

-- 2. The day a team connects Eterna ------------------------------------------------------------------------------------------------------
create or replace function public.eterna_start_with(p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce((select same_for_all from app_settings where id = 1), true) then return; end if;
  insert into handbook_teams (team_id, is_on, agency, ask_who) values (p_team, true, 'Eterna', (select h.ask_who from handbook_teams h where h.team_id = agent_team_ours())) on conflict do nothing;
  insert into retention_teams (team_id, is_on) values (p_team, true) on conflict do nothing;
  insert into save_teams (team_id, is_on) values (p_team, true) on conflict do nothing;
  -- Pay, with what Eterna says was paid. Nobody on the team sees a payment before the owner has looked at the first ones (pay_real_ok), as before.
  insert into pay_teams (team_id, is_on, real_on) values (p_team, true, true) on conflict do nothing;
  if found then
    insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values)
    values (auth.uid(), (select full_name from profiles where id = auth.uid()), 'eterna_start_with', 'pay_real_on', 'pay_teams', p_team::text, '{}'::jsonb);
  end if;
end $$;

create or replace function public.eterna_started() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_on and (tg_op = 'INSERT' or not old.is_on) then
    begin perform eterna_start_with(new.team_id);
    exception when others then raise warning 'P1288 eterna_started: %', sqlerrm; end;
  end if;
  return null;
end $$;
drop trigger if exists eterna_started on public.door_teams;
create trigger eterna_started after insert or update of is_on on public.door_teams for each row execute function public.eterna_started();

-- 3. An agent with no team ---------------------------------------------------------------------------------------------------------------
create or replace function public.agent_on_own(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select same_for_all from app_settings where id = 1), true)
     and exists (select 1 from profiles p where p.id = p_user and p.role::text = 'agent' and coalesce(p.is_active, true) and p.deleted_at is null and not coalesce(p.is_test, false))
     and not exists (select 1 from agent_team_members m where m.agent_id = p_user) and not exists (select 1 from agent_teams t where t.leader_id = p_user and t.active) $$;

-- Submit a deal: their team has the form, or they have no team and their portal is open
create or replace function public.deal_ok(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select deal_team(p_user) is not null
      or (agent_on_own(p_user) and not exists (select 1 from profiles p where p.id = p_user and p.signup_source = 'self' and not (billing_paid(p.id) or leads_active(p.id)))) $$;

-- Athena: on from their first day. She stays asleep while a portal somebody made themselves isn't paid for (athena_me, athena_home).
create or replace function public.agent_started() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if agent_on_own(new.id) then insert into athena_people (agent_id, is_on, solo) values (new.id, true, true) on conflict do nothing;
    elsif new.is_test then update athena_people set is_on = false, updated_at = now() where agent_id = new.id and solo and is_on; end if;   -- it turned out to be a test account
  exception when others then raise warning 'P1288 agent_started: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists agent_started on public.profiles;
create trigger agent_started after insert or update of role, is_active, is_test on public.profiles for each row when (new.role = 'agent') execute function public.agent_started();

-- Joining a team: its own switch decides. Leaving one: they keep her, as an agent with no team.
create or replace function public.athena_team_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare own_ boolean;
begin
  begin
    if tg_op <> 'INSERT' and (tg_op = 'DELETE' or old.team_id is distinct from new.team_id) then
      own_ := tg_op = 'DELETE' and agent_on_own(old.agent_id);
      update athena_people set is_on = own_, solo = own_, team_id = case when not own_ then team_id end, updated_at = now() where agent_id = old.agent_id and team_id = old.team_id and is_on;
    end if;
    if tg_op <> 'DELETE' and (tg_op = 'INSERT' or old.team_id is distinct from new.team_id) then
      if exists (select 1 from athena_teams where team_id = new.team_id and is_on) then
        insert into athena_people as a (agent_id, is_on, team_id) values (new.agent_id, true, new.team_id)
        on conflict (agent_id) do update set is_on = true, solo = false, team_id = excluded.team_id, updated_at = now() where (a.solo and a.is_on) or (not a.is_on and not a.solo and a.team_id is not null);
      else
        update athena_people set is_on = false, solo = false, team_id = new.team_id, updated_at = now() where agent_id = new.agent_id and solo and is_on;
      end if;
    end if;
  exception when others then raise warning 'P1280 athena_team_member: %', sqlerrm;
  end;
  return null;
end $$;

revoke all on function public.team_start_with(uuid), public.team_started(), public.eterna_start_with(uuid), public.eterna_started(), public.agent_on_own(uuid), public.deal_ok(uuid), public.agent_started() from public, anon, authenticated;
grant execute on function public.team_start_with(uuid), public.eterna_start_with(uuid), public.agent_on_own(uuid), public.deal_ok(uuid) to service_role;

-- 4. The functions that ask it ---------------------------------------------------------------------------------------------------------------
do $$
declare f record; r record; d text; n int;
begin
  create temp table p1288 on commit drop as select * from (values
    ('public.athena_me()', 'not coalesce(a.is_on, false) or not exists (', 'not coalesce(a.is_on, false) or (a.solo and is_locked_self_signup()) or not exists (', 1),
    ('public.athena_home()', 'if not coalesce(a.is_on, false) then return', 'if not coalesce(a.is_on, false) or (a.solo and is_locked_self_signup()) then return', 2),
    ('public.athena_team_set(uuid,boolean)', 'where id = p_team and kind = ''house'' and active)', 'where id = p_team and active)', 3),
    ('public.deal_me()', 'if deal_team(auth.uid()) is null then', 'if not deal_ok(auth.uid()) then', 4),
    ('public.my_deals()', 'if tid is null then return', 'if not deal_ok(me) then return', 5),
    ('public.my_deals()', 'jsonb_build_object(''on'', true, ''name'',', 'jsonb_build_object(''on'', true, ''team'', tid is not null, ''name'',', 6),
    ('public.deal_tick()', 'and deal_team(d.agent_id) is not null limit 200', 'and deal_ok(d.agent_id) limit 200', 7),
    ('public.deal_json(deals)', 'case when d.draft_date is not null then deal_wa_text(d) end', 'case when d.draft_date is not null and d.team_id is not null then deal_wa_text(d) end', 8),
    ('public.admin_whats_new(text)', '''charges'', coalesce(s.delete_stops_charges, false)));', '''charges'', coalesce(s.delete_stops_charges, false), ''same'', s.same_for_all, ''athena'', s.same_for_all and not exists (select 1 from agent_teams t where t.active and not exists (select 1 from athena_teams z where z.team_id = t.id and z.is_on)), ''deals'', s.same_for_all and not exists (select 1 from agent_teams t where t.active and not exists (select 1 from deal_teams z where z.team_id = t.id and z.form_on))));', 9),
    ('public.recompute_leaderboard_rank()', 'where agent_id <> ''3f2b2df7-40b1-4921-80e2-09981c819642''', 'where not exists (select 1 from profiles t where t.id = policies.agent_id and (t.is_test or t.is_demo))', 10)
  ) x(fn, was, now, k);
  for f in select fn from p1288 group by fn order by min(k) loop
    d := pg_get_functiondef(to_regprocedure(f.fn));
    if d is null then raise exception 'P1288: % is missing', f.fn; end if;
    for r in select * from p1288 where fn = f.fn order by k loop
      n := (length(d) - length(replace(d, r.was, ''))) / length(r.was);
      if position(r.now in d) > 0 and (n = 0 or position(r.was in r.now) > 0) then continue; end if;   -- run before
      if n <> 1 then raise exception 'P1288: % reads another way now: %', r.fn, left(r.was, 80); end if;
      d := replace(d, r.was, r.now);
    end loop;
    execute d;
  end loop;
  drop table p1288;
end $$;

-- 5. Everybody who is here already: only what's missing. This file only adds the way to do it; once it is in, run by hand, once:
--      select public.same_for_all_now();
-- It writes down what it turned on, so the undo can turn off exactly that.
create table if not exists public.same_added (tbl text not null, key uuid not null, at timestamptz not null default now(), primary key (tbl, key));
alter table public.same_added enable row level security;
revoke all on public.same_added from public, anon, authenticated;

create or replace function public.same_for_all_now() returns jsonb
language plpgsql security definer set search_path = public as $$
declare tabs text[] := array['athena_teams', 'deal_teams', 'team_news_settings', 'team_ai', 'idea_teams', 'team_tracker_settings', 'handbook_teams', 'retention_teams', 'save_teams', 'pay_teams'];
  t text; ids jsonb; had jsonb := '{}'; one uuid := '00000000-0000-4000-8000-000000000001';
begin
  foreach t in array tabs loop
    execute format('select coalesce(jsonb_agg(team_id), ''[]'') from %I', t) into ids; had := had || jsonb_build_object(t, ids);
  end loop;
  perform team_start_with(x.id) from agent_teams x where x.active;
  perform eterna_start_with(d.team_id) from door_teams d join agent_teams x on x.id = d.team_id and x.active where d.is_on;
  foreach t in array tabs loop
    execute format('insert into same_added (tbl, key) select %L, team_id from %I where not ($1 -> %L) ? team_id::text on conflict do nothing', t, t, t) using had;
  end loop;
  with a as (insert into athena_people (agent_id, is_on, solo) select p.id, true, true from profiles p where agent_on_own(p.id) on conflict do nothing returning agent_id)
  insert into same_added (tbl, key) select 'athena_people', agent_id from a on conflict do nothing;
  -- deleting an account stops every charge first, for everyone (P1272 had it on for the test team)
  update app_settings set delete_stops_charges = true where id = 1 and not delete_stops_charges;
  if found then insert into same_added (tbl, key) values ('app_settings', one) on conflict do nothing; end if;
  return (select coalesce(jsonb_object_agg(tbl, n), '{}') from (select tbl, count(*) n from same_added group by 1) q);
end $$;
revoke all on function public.same_for_all_now() from public, anon, authenticated, service_role;
