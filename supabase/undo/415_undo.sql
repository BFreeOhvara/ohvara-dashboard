-- Undo for 415 (P1288): new teams and agents with no team start with nothing on again, as before. What same_for_all_now() turned on is off again;
-- a team that started since keeps the switches it has now.
begin;
set local lock_timeout = '4s';

update public.app_settings set delete_stops_charges = false where id = 1 and exists (select 1 from public.same_added where tbl = 'app_settings');
drop trigger if exists team_started on public.agent_teams;
drop trigger if exists eterna_started on public.door_teams;
drop trigger if exists agent_started on public.profiles;

do $$
declare f record; r record; d text; n int;
begin
  create temp table p1288 on commit drop as select * from (values
    ('public.recompute_leaderboard_rank()', 'where agent_id <> ''3f2b2df7-40b1-4921-80e2-09981c819642''', 'where not exists (select 1 from profiles t where t.id = policies.agent_id and (t.is_test or t.is_demo))', 1),
    ('public.admin_whats_new(text)', '''charges'', coalesce(s.delete_stops_charges, false)));', '''charges'', coalesce(s.delete_stops_charges, false), ''same'', s.same_for_all, ''athena'', s.same_for_all and not exists (select 1 from agent_teams t where t.active and not exists (select 1 from athena_teams z where z.team_id = t.id and z.is_on)), ''deals'', s.same_for_all and not exists (select 1 from agent_teams t where t.active and not exists (select 1 from deal_teams z where z.team_id = t.id and z.form_on))));', 2),
    ('public.deal_json(deals)', 'case when d.draft_date is not null then deal_wa_text(d) end', 'case when d.draft_date is not null and d.team_id is not null then deal_wa_text(d) end', 3),
    ('public.deal_tick()', 'and deal_team(d.agent_id) is not null limit 200', 'and deal_ok(d.agent_id) limit 200', 4),
    ('public.my_deals()', 'jsonb_build_object(''on'', true, ''name'',', 'jsonb_build_object(''on'', true, ''team'', tid is not null, ''name'',', 5),
    ('public.my_deals()', 'if tid is null then return', 'if not deal_ok(me) then return', 6),
    ('public.deal_me()', 'if deal_team(auth.uid()) is null then', 'if not deal_ok(auth.uid()) then', 7),
    ('public.athena_team_set(uuid,boolean)', 'where id = p_team and kind = ''house'' and active)', 'where id = p_team and active)', 8),
    ('public.athena_home()', 'if not coalesce(a.is_on, false) then return', 'if not coalesce(a.is_on, false) or (a.solo and is_locked_self_signup()) then return', 9),
    ('public.athena_me()', 'not coalesce(a.is_on, false) or not exists (', 'not coalesce(a.is_on, false) or (a.solo and is_locked_self_signup()) or not exists (', 10)
  ) x(fn, was, now, k);
  for f in select fn from p1288 group by fn order by min(k) loop
    d := pg_get_functiondef(to_regprocedure(f.fn));
    if d is null then raise exception 'P1288 undo: % is missing', f.fn; end if;
    for r in select * from p1288 where fn = f.fn order by k loop
      n := (length(d) - length(replace(d, r.now, ''))) / length(r.now);
      if n <> 1 then raise exception 'P1288 undo: % changed since, put it back by hand: %', r.fn, left(r.now, 80); end if;
      d := replace(d, r.now, r.was);
    end loop;
    execute d;
  end loop;
  drop table p1288;
end $$;

create or replace function public.athena_team_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op <> 'INSERT' and (tg_op = 'DELETE' or old.team_id is distinct from new.team_id) then
      update athena_people set is_on = false, updated_at = now() where agent_id = old.agent_id and team_id = old.team_id and is_on;
    end if;
    if tg_op <> 'DELETE' and (tg_op = 'INSERT' or old.team_id is distinct from new.team_id) and exists (select 1 from athena_teams where team_id = new.team_id and is_on) then
      insert into athena_people as a (agent_id, is_on, team_id) values (new.agent_id, true, new.team_id)
      on conflict (agent_id) do update set is_on = true, team_id = excluded.team_id, updated_at = now() where not a.is_on and a.team_id is not null;
    end if;
  exception when others then raise warning 'P1280 athena_team_member: %', sqlerrm;
  end;
  return null;
end; $$;

-- an agent with no team: her chats stay, she is off
update public.athena_people set is_on = false, updated_at = now() where solo and is_on;
delete from public.athena_people where agent_id in (select key from public.same_added where tbl = 'athena_people') and solo;
do $$ declare r record; begin
  for r in select distinct tbl from public.same_added where tbl not in ('athena_people', 'app_settings') loop
    execute format('delete from public.%I where team_id in (select key from public.same_added where tbl = %L)', r.tbl, r.tbl);
  end loop;
end $$;
drop function if exists public.same_for_all_now();
drop table if exists public.same_added;
drop function if exists public.team_started();
drop function if exists public.team_start_with(uuid);
drop function if exists public.eterna_started();
drop function if exists public.eterna_start_with(uuid);
drop function if exists public.agent_started();
drop function if exists public.deal_ok(uuid);
drop function if exists public.agent_on_own(uuid);
alter table public.athena_people drop column if exists solo;
alter table public.app_settings drop column if exists same_for_all;
commit;
