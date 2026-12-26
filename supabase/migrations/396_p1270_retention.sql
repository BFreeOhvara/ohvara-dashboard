-- P1270 — Retention: who keeps their policies and who doesn't. Add-only. OFF for every team but the test team.
--   * Reads what the P1240 list already has (save_policies, save_log) and Eterna's own percents. It adds no second list and no buttons.
--   * Two more numbers may come in at the P1237 door: 30-day persistency and rapid chargebacks. Never pay, comp or debt.
--   * A leader sees their own team. An agent sees only their own. A client stays a first name and one letter.

-- 1. The switch and the goals: no policies, no direct rights ------------------------------------------------------------------
create table if not exists public.retention_teams (
  team_id    uuid primary key references public.agent_teams(id) on delete cascade,
  is_on      boolean not null default false,
  goal_d30   int check (goal_d30 between 1 and 100),   -- at least this many still active after 30 days. Null = no goal
  goal_m3    int check (goal_m3 between 1 and 100),
  goal_rcb   int check (goal_rcb between 1 and 100),   -- under this many charged back
  updated_at timestamptz not null default now(), updated_by uuid references public.profiles(id) on delete set null
);
alter table public.retention_teams enable row level security;
revoke all on public.retention_teams from public, anon, authenticated;
-- Quincy's goals, for our own team (off until Brayden says so) and the test team that copies it. Other agencies start with none.
insert into public.retention_teams (team_id, is_on, goal_d30, goal_m3, goal_rcb)
select id, coalesce(is_test, false), 90, 80, 10 from public.agent_teams where kind = 'house' and active on conflict do nothing;

-- 2. The door keeps two more of Eterna's numbers -------------------------------------------------------------------------------
alter table public.team_call_days add column if not exists d30 numeric, add column if not exists rcb numeric;
do $do$
declare d text; was text;
begin
  d := replace(pg_get_functiondef('public.door_apply(uuid, text, date, uuid, jsonb, jsonb, uuid)'::regprocedure), E'\r', '');
  if position('x.d30' in d) = 0 then
    foreach was in array array['x.m3 := door_num(r, ''m3'', 0, 100);', 'm3 = excluded.m3, run_id', 'n.stats := coalesce(p.stats, ''{}''::jsonb) || jsonb_strip_nulls(jsonb_build_object(''close'', x.close, ''calls'', x.mtd_calls, ''m3'', x.m3));'] loop
      if position(was in d) = 0 then raise exception 'P1270: door_apply changed since this was written: %', was; end if;
    end loop;
    d := replace(d, 'x.m3 := door_num(r, ''m3'', 0, 100);', 'x.m3 := door_num(r, ''m3'', 0, 100); x.d30 := door_num(r, ''d30'', 0, 100); x.rcb := door_num(r, ''rcb'', 0, 100);');
    d := replace(d, 'm3 = excluded.m3, run_id', 'm3 = excluded.m3, d30 = excluded.d30, rcb = excluded.rcb, run_id');
    -- these three follow Eterna: a cell it left empty is empty here too, never last week's number
    d := replace(d, 'n.stats := coalesce(p.stats, ''{}''::jsonb) || jsonb_strip_nulls(jsonb_build_object(''close'', x.close, ''calls'', x.mtd_calls, ''m3'', x.m3));',
      'n.stats := (coalesce(p.stats, ''{}''::jsonb) - array[''m3'', ''d30'', ''rcb'']) || jsonb_strip_nulls(jsonb_build_object(''close'', x.close, ''calls'', x.mtd_calls, ''m3'', x.m3, ''d30'', x.d30, ''rcb'', x.rcb));');
    execute d;
  end if;
  -- an Agent 360 file: the two are read when the file has them, and kept when it doesn't
  d := replace(pg_get_functiondef('public.team_tracker_import(text, jsonb)'::regprocedure), E'\r', '');
  if position('''d30''' in d) = 0 then
    foreach was in array array['unnest(array[''close'', ''calls'', ''m3'']) k;', 'stats = coalesce(stat, p.stats)'] loop
      if position(was in d) = 0 then raise exception 'P1270: team_tracker_import changed since this was written: %', was; end if;
    end loop;
    d := replace(d, 'unnest(array[''close'', ''calls'', ''m3'']) k;', 'unnest(array[''close'', ''calls'', ''m3''] || case when t -> ''stats'' ? ''d30'' then array[''d30''] else ''{}''::text[] end || case when t -> ''stats'' ? ''rcb'' then array[''rcb''] else ''{}''::text[] end) k;');
    d := replace(d, 'stats = coalesce(stat, p.stats)', 'stats = case when stat is null then p.stats else (select coalesce(jsonb_object_agg(e.key, e.value), ''{}''::jsonb) from jsonb_each(coalesce(p.stats, ''{}''::jsonb)) e where e.key in (''d30'', ''rcb'')) || stat end');
    execute d;
  end if;
  d := replace(pg_get_functiondef('public.door_admin()'::regprocedure), E'\r', '');
  if position('retention_teams' in d) = 0 then
    was := '''hook'', d.hook_url is not null';
    if position(was in d) = 0 then raise exception 'P1270: door_admin changed since this was written'; end if;
    execute replace(d, was, '''retention'', coalesce((select is_on from retention_teams z where z.team_id = t.id), false), ' || was);
  end if;
end $do$;

-- 3. The numbers ---------------------------------------------------------------------------------------------------------------
-- Eterna's word without spaces, capitals or the small tags it puts in front ("Chargeback EFF PAID").
create or replace function public.retention_word(p text) returns text language sql immutable set search_path = public as $$
  select regexp_replace(lower(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '^(action|conservation|chargeback)+(?=uw|eff|pay)', '') $$;
-- One team (or one person of it), one month. The service role and the two functions below only.
--   risk  a missed payment, or Eterna says Action needed: about to fall off, right now
--   off   lapsed, cancelled, charged back, declined or said gone for good, and still so. off_on = when
--   old   it was already off the first time we read Eterna, which gives no date. Counted apart, never as this month's
--   paid  true = after the first payment, false = before it, null = we can't tell
create or replace function public.retention_json(p_team uuid, p_month date default null, p_person uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t retention_teams; sv save_teams; m date; now_ date := door_today(); d0 date; imp jsonb; res jsonb;
begin
  select * into t from retention_teams where team_id = p_team and is_on;
  if t.team_id is null then return null; end if;
  select * into sv from save_teams where team_id = p_team;
  select min(day) into d0 from door_runs where team_id = p_team and kind = 'policies' and status = 'saved';
  m := date_trunc('month', least(coalesce(p_month, now_), now_))::date;
  m := greatest(m, date_trunc('month', coalesce(d0, now_))::date);
  select imports into imp from team_tracker_settings where team_id = p_team;
  -- each policy's own log is looked up by its index: right after a big update the planner's counts are stale, and a join here took 9 seconds for 400 policies
  with a as (
    select s.*, retention_word(s.word) w, coalesce(lg.paid, false) or s.cls = 'ok' paid_, coalesce((select day from door_runs where id = lg.run), save_day(s.created_at)) seen, lg.first_w
      from save_policies s left join lateral (
        select bool_or(retention_word(l.note) ~ '^(eff|active|inforce|paid|issued?(and)?paid)') paid, (array_agg(l.run_id order by l.id))[1] run, (array_agg(retention_word(l.note) order by l.id))[1] first_w
          from save_log l where l.item_id = s.id and l.act = 'eterna') lg on true
     where s.team_id = p_team and (p_person is null or s.person_id = p_person)),
  b as (
    select a.*, case when cls in ('lapsed', 'declined') or closed_how = 'gone' and cls <> 'ok' then 'off' when cls = 'missed' or cls = 'underwriting' and w like 'uwactionneeded%' then 'risk' when cls = 'ok' then 'ok' when cls = 'unknown' then 'none' else 'wait' end state,
           case when cls in ('lapsed', 'declined') then cls_on else closed_on end off_on,
           case when paid_ or w like 'eff%' then true when cls in ('declined', 'pending', 'underwriting', 'approved') or w ~ '^(uw|nottaken|withdrawn)' then false end paid from a),
  c as (
    select b.*, state = 'off' and cls in ('lapsed', 'declined') and cls_on = seen
           -- it was already off the first time we saw it (one we saw good that same day fell off today)
           and (first_w is null or first_w = w or first_w ~ '(laps|declin|cancel|rcb|charge|terminat|withdr|nottaken|void)') and (sold_on is null or date_trunc('month', sold_on) <> date_trunc('month', cls_on)) and (seen = d0 or coalesce(sold_on, '2000-01-01') < seen - 45) old from b),
  sav as (
    select coalesce((select p.id from team_people p where p.team_id = p_team and p.agent_id = l.for_id limit 1), s.person_id) pid, l.ap
      from save_log l join save_policies s on s.id = l.item_id where s.team_id = p_team and l.act = 'saved' and l.day >= m and l.day < m + interval '1 month'),
  who as (
    select p.id, p.name, p.agent_id, p.out is not null gone, p.step, p.stats,
           (select jsonb_build_object('n', count(*) filter (where paid), 'n30', count(*) filter (where paid and coalesce(sold_on, '2000-01-01') <= now_ - 30), 'n3', count(*) filter (where paid and coalesce(sold_on, '2000-01-01') <= now_ - 90),
               'all', count(*), 'wait', count(*) filter (where state = 'wait'), 'wait_ap', coalesce(sum(ap) filter (where state = 'wait'), 0), 'old', count(*) filter (where old), 'old_ap', coalesce(sum(ap) filter (where old), 0)) from c where c.person_id = p.id) k,
           (select jsonb_build_object('n', count(*), 'ap', coalesce(sum(ap), 0)) from sav where sav.pid = p.id) saved,
           exists (select 1 from c where c.person_id = p.id and (state = 'risk' or state = 'off' and not old and off_on >= m and off_on < m + interval '1 month')) busy
      from team_people p where p.team_id = p_team and (p_person is null or p.id = p_person))
  select jsonb_build_object('on', true, 'month', to_char(m, 'YYYY-MM'), 'from', to_char(coalesce(d0, now_), 'YYYY-MM'), 'today', now_, 'one', p_person is not null,
    'goals', jsonb_build_object('d30', t.goal_d30, 'm3', t.goal_m3, 'rcb', t.goal_rcb),
    -- when Eterna was last read; policies is false where that list isn't on for the team
    'read', jsonb_build_object('policies', imp -> 'policies' ->> 'at', 'calls', imp -> 'agent360' ->> 'at', 'list', coalesce(sv.is_on, false)),
    'held', exists (select 1 from door_runs r where r.team_id = p_team and r.kind in ('policies', 'calls') and r.status in ('waiting', 'odd') and r.at > coalesce((select max(z.at) from door_runs z where z.team_id = p_team and z.kind = r.kind and z.status = 'saved'), '-infinity')),
    'left', case when p_person is null then coalesce((select x from door_runs r, jsonb_array_elements_text(r.notes) x where r.id = (select id from door_runs where team_id = p_team and kind = 'policies' and status = 'saved' order by at desc limit 1) and x like '%left out%Agents page%' limit 1), '') end,
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'agent', agent_id, 'gone', gone, 'd30', stats -> 'd30', 'm3', stats -> 'm3', 'rcb', stats -> 'rcb', 'k', k, 'saved', saved) order by name, id)
        from who where p_person is not null or busy or (saved ->> 'n')::int > 0 or not gone and (step = 'selling' or (k ->> 'all')::int > 0 or stats ?| array['d30', 'm3', 'rcb'])), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'person', person_id, 'first', first, 'last1', last1, 'carrier', carrier, 'st', st, 'ap', ap, 'cls', cls, 'word', word, 'since', case when old then null else cls_on end, 'draft', draft_on, 'times', times, 'gone', gone_on,
          'state', state, 'off_on', off_on, 'paid', paid, 'closed', closed_how) order by ap desc nulls last, id)
        from c where state = 'risk' or state = 'off' and not old and off_on >= m and off_on < m + interval '1 month'), '[]'::jsonb)) into res;
  return res;
end; $$;
-- The team's, for its leaders (and an admin looking at ours). Null = off for this team.
create or replace function public.retention_team(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := team_tracker_scope();
begin return retention_json(tid, p_month) || jsonb_build_object('me', auth.uid()); end; $$;
-- An agent's own and nobody else's. Null = off, or they aren't on the team's list.
create or replace function public.retention_mine(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); p team_people;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select x.* into p from team_people x join agent_team_members m on m.team_id = x.team_id and m.agent_id = x.agent_id join agent_teams a on a.id = x.team_id and coalesce(a.active, true)
   where x.agent_id = me and x.out is null and save_active(me) limit 1;
  if p.id is null then return null; end if;
  return retention_json(p.team_id, p_month, p.id) || jsonb_build_object('me', me);
end; $$;
-- Only which one they have: 'team', 'own' or null. Cheap, so the tab, search and Help can ask on every page.
create or replace function public.retention_on() returns text
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from retention_teams where team_id = team_recruit_team() and is_on) then 'team'
    when exists (select 1 from team_people x join agent_team_members m on m.team_id = x.team_id and m.agent_id = x.agent_id join retention_teams r on r.team_id = x.team_id and r.is_on where x.agent_id = auth.uid() and x.out is null and save_active(auth.uid())) then 'own' end $$;
-- What this person may ask Athena about: their team if they lead it, else their own.
create or replace function public.retention_for_me() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return case when team_recruit_team() is not null then retention_team() else retention_mine() end;
end; $$;

-- 4. Goals (a leader), and the switch (an admin) ---------------------------------------------------------------------------------
create or replace function public.retention_goals_set(p_d30 int, p_m3 int, p_rcb int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope();
begin
  if p_d30 not between 1 and 100 or p_m3 not between 1 and 100 or p_rcb not between 1 and 100 then raise exception 'A goal is a number from 1 to 100' using errcode = 'P0001'; end if;
  update retention_teams set goal_d30 = p_d30, goal_m3 = p_m3, goal_rcb = p_rcb, updated_at = now(), updated_by = auth.uid() where team_id = tid and is_on;
  if not found then raise exception 'Retention isn’t on for this team' using errcode = 'P0001'; end if;
  return retention_team();
end; $$;
create or replace function public.retention_set(p_team uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform door_row(p_team);   -- admins only, and only a team that has Eterna
  insert into retention_teams (team_id, is_on, updated_by) values (p_team, p_on is true, auth.uid()) on conflict (team_id) do update set is_on = excluded.is_on, updated_by = excluded.updated_by, updated_at = now();
  return door_admin();
end; $$;

revoke all on function public.retention_word(text), public.retention_json(uuid, date, uuid), public.retention_team(date), public.retention_mine(date), public.retention_for_me(), public.retention_on(), public.retention_goals_set(int, int, int), public.retention_set(uuid, boolean) from public, anon, authenticated;
grant execute on function public.retention_team(date), public.retention_mine(date), public.retention_for_me(), public.retention_on(), public.retention_goals_set(int, int, int), public.retention_set(uuid, boolean) to authenticated;
grant execute on function public.retention_json(uuid, date, uuid) to service_role;
