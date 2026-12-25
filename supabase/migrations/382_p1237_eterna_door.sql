-- P1237 (Brayden, Dec 23) — Eterna updates itself. A Grok Bot reads the Eterna portal and drops rows at one door (the
-- eterna-door function). OFF for every team until an admin turns it on (door_set), and nothing gets in before an admin makes a key.
--   * The key only drops off: it can't read, delete or touch anything else. Only its hash is kept; it is shown once.
--   * What may come in is decided twice: src/lib/door1237.js reads and refuses, and door_apply below keeps only these fields.
--   * People already on the Tracker only. Anyone else goes on an admin-only list (door_others), never shown to a leader.
--   * The first 3 runs of each kind wait for an admin's OK. An odd run always waits. After an Undo, the next 3 wait again.
--   * Eterna wins on carrier status. A leader's newer word stays, with Eterna's beside it, and Athena asks (as in 360).
--   * Calls: one row per person per day. Eterna's page is month to date, so a day is the change since the day before.

-- 1. Tables: no policies, no direct rights ----------------------------------------------------------------------------------
create table if not exists public.door_teams (
  team_id  uuid primary key references public.agent_teams(id) on delete cascade,
  is_on    boolean not null default false,
  key_hash text unique, key_ends text, key_at timestamptz, key_by uuid references public.profiles(id) on delete set null,
  hook_url text, hook_key text,                       -- wakes the bot for "Refresh from Eterna"; never sent to a browser
  oks      jsonb not null default '{}'::jsonb,        -- { kind: runs an admin OK'd }
  last     jsonb not null default '{}'::jsonb,        -- { kind: when a good drop last came }
  stopped  text, alerted_at timestamptz,              -- why the bot stopped; the one alert went out
  refreshed timestamptz[] not null default '{}',
  updated_at timestamptz not null default now(), updated_by uuid references public.profiles(id) on delete set null
);
create table if not exists public.door_runs (
  id       uuid primary key default gen_random_uuid(),
  team_id  uuid not null references public.agent_teams(id) on delete cascade,
  kind     text not null check (kind in ('contracting', 'onboarding', 'calls')),
  run      text not null check (char_length(run) between 4 and 60),
  day      date not null,
  at       timestamptz not null default now(),
  status   text not null check (status in ('waiting', 'odd', 'saved', 'undone', 'skipped', 'replaced')),
  got      int not null default 0,
  odd      text check (char_length(odd) <= 300),
  items    jsonb not null default '[]'::jsonb,        -- [{ p, name, words, row }]
  found    uuid[] not null default '{}',              -- everyone on the Tracker it was about
  notes    jsonb not null default '[]'::jsonb,
  before   jsonb, prev_import jsonb,                  -- what Undo puts back
  settled_at timestamptz, settled_by uuid references public.profiles(id) on delete set null,
  unique (team_id, kind, run)
);
create index if not exists door_runs_team on public.door_runs (team_id, at desc);
create table if not exists public.door_asks (         -- "Is this one of yours?" one per name
  id       uuid primary key default gen_random_uuid(),
  team_id  uuid not null references public.agent_teams(id) on delete cascade,
  key      text not null, name text not null check (char_length(name) <= 120), npn text,
  options  uuid[] not null default '{}',
  rows     jsonb not null default '{}'::jsonb,        -- { kind: { day, row } }, saved the moment it's answered
  status   text not null default 'open' check (status in ('open', 'answered')),
  person_id uuid references public.team_people(id) on delete cascade,   -- null once answered = nobody of ours
  at       timestamptz not null default now(), by_id uuid references public.profiles(id) on delete set null, answered_at timestamptz
);
create unique index if not exists door_asks_name on public.door_asks (team_id, key, coalesce(npn, ''));
create table if not exists public.door_others (       -- Not on the Tracker. Admins only.
  team_id uuid not null references public.agent_teams(id) on delete cascade,
  key text not null, npn text not null default '', name text not null check (char_length(name) <= 120), status text, seen_at timestamptz not null default now(),
  primary key (team_id, key, npn)
);
create table if not exists public.team_call_days (
  person_id uuid not null references public.team_people(id) on delete cascade,
  day       date not null,
  mtd_calls int, mtd_subs int,                        -- as Eterna showed it: this month so far
  calls int, subs int, span int, reset boolean not null default false,   -- the change since the last row, and how many days that covers
  close numeric, ap_call numeric, hours numeric, m3 numeric,
  run_id uuid references public.door_runs(id) on delete set null,
  primary key (person_id, day)
);
alter table public.team_people add column if not exists eterna jsonb;   -- { status, at, on }: where Eterna's own onboarding is
alter table public.ideas add column if not exists source text check (source in ('grok')), add column if not exists extra jsonb;
do $$
declare t text;
begin
  foreach t in array array['door_teams', 'door_runs', 'door_asks', 'door_others', 'team_call_days'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select v.type, v.roles, v.label, false, null, true, v.push, false, true, coalesce((select max(sort) from public.notification_types), 0) + v.n, v.mute
  from (values ('eterna_door', array['admin'], 'Eterna updates need a look', true, false, 1), ('eterna_calls', array['agent'], 'Your team’s calls this week', false, true, 2)) as v(type, roles, label, push, mute, n)
 where not exists (select 1 from public.notification_types x where x.type = v.type);

-- 2. Small helpers ----------------------------------------------------------------------------------------------------------
create or replace function public.door_hash(p text) returns text language sql immutable set search_path = public as $$ select encode(extensions.digest(convert_to(coalesce(p, ''), 'UTF8'), 'sha256'), 'hex') $$;
create or replace function public.door_today() returns date language sql stable set search_path = public as $$ select (now() at time zone 'America/Chicago')::date $$;
create or replace function public.door_num(j jsonb, k text, lo numeric, hi numeric) returns numeric language sql immutable set search_path = public as $$
  select case when jsonb_typeof(j -> k) = 'number' and (j ->> k)::numeric between lo and hi then (j ->> k)::numeric end $$;
create or replace function public.door_tell(p_team uuid, p_title text, p_detail text, p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  -- a pretend run on the test team never rings an admin
  if exists (select 1 from agent_teams where id = p_team and is_test) then return; end if;
  perform route_notify_admins('eterna_door', p_title, p_detail, '/admin/agents?tab=tracker&eterna=1', p_key);
end; $$;

-- 3. Save one row onto one person. Only the fields named here are ever kept. Returns what it changed: { p, b, a, day? } or null.
create or replace function public.door_apply(p_team uuid, p_kind text, p_day date, p_person uuid, p_row jsonb, p_words jsonb, p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p team_people; n team_people; c jsonb; o jsonb; cars jsonb; d text := to_char(p_day, 'YYYY-MM-DD'); st text; cat text; b jsonb := '{}'; a jsonb := '{}'; k text;
        x team_call_days; y team_call_days; q team_call_days; r jsonb := p_row -> 'calls'; res jsonb;
begin
  select * into p from team_people where id = p_person and team_id = p_team and out is null for update;
  if p.id is null then return null; end if;
  n := p;
  n.npn := coalesce(p.npn, case when p_row ->> 'npn' ~ '^\d{4,8}$|^\d{10}$' then p_row ->> 'npn' end);
  n.email := coalesce(p.email, case when p_row ->> 'email' ~ '^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,20}$' then left(p_row ->> 'email', 200) end);
  if p_kind = 'contracting' then
    n.program := coalesce(left(nullif(btrim(p_row ->> 'program'), ''), 40), p.program);
    if jsonb_typeof(p_row -> 'states') = 'array' then select coalesce(array_agg(distinct s order by s), p.states) into n.states from jsonb_array_elements_text(p_row -> 'states') s where s ~ '^[A-Z]{2}$'; end if;
    cars := p.carriers;
    for c in select * from jsonb_array_elements(case when jsonb_typeof(p_row -> 'cars') = 'array' then p_row -> 'cars' else '[]'::jsonb end) limit 40 loop
      st := c ->> 'status'; cat := case when c ->> 'at' ~ '^\d{4}-\d{2}-\d{2}$' then c ->> 'at' end;
      if coalesce(c ->> 'name', '') = '' or char_length(c ->> 'name') > 40 or st is null or st not in ('Not Started', 'Sent to Producer', 'Sent to Carrier', 'Partial', 'Completed', 'Rejected', 'Discarded', 'N/A') then continue; end if;
      select v into o from jsonb_array_elements(cars) v where v ->> 'name' = c ->> 'name' limit 1;
      if o is null then
        if st <> 'N/A' then cars := cars || jsonb_build_object('name', c ->> 'name', 'status', st, 'at', cat, 'src', 'eterna', 'on', d); end if;
        continue;
      end if;
      if o ->> 'src' is distinct from 'leader' then
        if st = 'N/A' then cars := (select coalesce(jsonb_agg(v order by i), '[]'::jsonb) from jsonb_array_elements(cars) with ordinality z(v, i) where v ->> 'name' <> c ->> 'name'); continue; end if;
        if o ->> 'status' = st and (cat is null or cat = o ->> 'at') then continue; end if;
        -- a new status without a date began today, as far as we know
        o := jsonb_build_object('name', c ->> 'name', 'status', st, 'at', coalesce(cat, d), 'src', 'eterna', 'on', d);
      elsif st = 'N/A' then continue;
      elsif o ->> 'status' = st then
        if o ? 'file' then o := o - 'file'; elsif cat is null or cat = o ->> 'at' then continue; else o := o || jsonb_build_object('at', cat); end if;
      elsif cat > o ->> 'on' then o := jsonb_build_object('name', c ->> 'name', 'status', st, 'at', cat, 'src', 'eterna', 'on', d);   -- Eterna moved after they said it
      elsif d < o ->> 'on' or o ->> 'file_no' = st or o -> 'file' ->> 'status' = st then continue;
      else o := o || jsonb_build_object('file', jsonb_build_object('status', st, 'at', cat, 'on', d)); end if;
      cars := (select jsonb_agg(case when v ->> 'name' = c ->> 'name' then o else v end order by i) from jsonb_array_elements(cars) with ordinality z(v, i));
    end loop;
    n.carriers := cars;
  elsif p_kind = 'onboarding' and p_row -> 'onb' ->> 'status' ~ '^[A-Za-z ]{4,40}$' then
    if p.eterna ->> 'status' is distinct from p_row -> 'onb' ->> 'status' then
      n.eterna := jsonb_build_object('status', p_row -> 'onb' ->> 'status', 'at', coalesce(case when p_row -> 'onb' ->> 'at' ~ '^\d{4}-\d{2}-\d{2}$' then p_row -> 'onb' ->> 'at' end, d), 'on', d);
    end if;
  elsif p_kind = 'calls' and jsonb_typeof(r) = 'object' then
    select * into q from team_call_days where person_id = p.id and day = p_day;
    select * into y from team_call_days where person_id = p.id and day < p_day order by day desc limit 1;
    x.person_id := p.id; x.day := p_day; x.run_id := p_run;
    x.mtd_calls := door_num(r, 'calls', 0, 20000); x.mtd_subs := door_num(r, 'subs', 0, 5000);
    x.close := door_num(r, 'close', 0, 100); x.ap_call := door_num(r, 'ap_call', 0, 100000); x.hours := door_num(r, 'hours', 0, 168); x.m3 := door_num(r, 'm3', 0, 100);
    x.span := p_day - y.day; x.reset := false;
    if y.day is not null then
      -- a new month: Eterna starts again at 0 (on the 1st it may still show last month: then it's the plain change)
      x.reset := date_trunc('month', y.day) <> date_trunc('month', p_day) and not (extract(day from p_day) <= 2 and x.mtd_calls >= y.mtd_calls)
                 or (extract(day from p_day) <= 3 and x.mtd_calls < y.mtd_calls);
      x.reset := coalesce(x.reset, date_trunc('month', y.day) <> date_trunc('month', p_day));
      x.calls := case when x.reset then x.mtd_calls else greatest(x.mtd_calls - y.mtd_calls, 0) end;
      x.subs := case when x.reset then x.mtd_subs else greatest(x.mtd_subs - y.mtd_subs, 0) end;
    end if;
    insert into team_call_days select x.* on conflict (person_id, day) do update set mtd_calls = excluded.mtd_calls, mtd_subs = excluded.mtd_subs, calls = excluded.calls, subs = excluded.subs, span = excluded.span,
      reset = excluded.reset, close = excluded.close, ap_call = excluded.ap_call, hours = excluded.hours, m3 = excluded.m3, run_id = excluded.run_id;
    n.stats := coalesce(p.stats, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('close', x.close, 'calls', x.mtd_calls, 'm3', x.m3));
  end if;
  for k in select unnest(array['npn', 'email', 'program', 'states', 'carriers', 'eterna', 'stats']) loop
    if to_jsonb(p) -> k is distinct from to_jsonb(n) -> k then b := b || jsonb_build_object(k, to_jsonb(p) -> k); a := a || jsonb_build_object(k, to_jsonb(n) -> k); end if;
  end loop;
  update team_people set npn = n.npn, email = n.email, program = n.program, states = n.states, carriers = n.carriers, eterna = n.eterna, stats = n.stats,
         imported_at = case when p_kind = 'onboarding' then imported_at else now() end, updated_at = now() where id = p.id;
  if p_kind <> 'calls' and b <> '{}'::jsonb and jsonb_typeof(p_words) = 'array' and jsonb_array_length(p_words) > 0 then
    perform team_people_say(p.id, null, 'Eterna', 'import', (select string_agg(w, ' · ') from jsonb_array_elements_text(p_words) w));
  end if;
  res := jsonb_build_object('p', p.id, 'b', b, 'a', a);
  if p_kind = 'calls' and x.day is not null then res := res || jsonb_build_object('day', p_day, 'was', case when q.day is not null then to_jsonb(q) end); end if;
  return res;
end; $$;

-- The Tracker says when Eterna last updated it. Keeps the line it replaced, for Undo.
create or replace function public.door_stamp(p_team uuid, p_kind text, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text := case p_kind when 'calls' then 'agent360' else p_kind end; was jsonb;
begin
  insert into team_tracker_settings (team_id) values (p_team) on conflict do nothing;
  select imports -> k into was from team_tracker_settings where team_id = p_team for update;
  update team_tracker_settings set imports = imports || jsonb_build_object(k, jsonb_build_object('at', p_at, 'by', 'Eterna', 'door', true)), updated_at = now() where team_id = p_team;
  return was;
end; $$;
create or replace function public.door_save(p_run uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r door_runs; i jsonb; one jsonb; bef jsonb := '[]';
begin
  select * into r from door_runs where id = p_run for update;
  perform pg_advisory_xact_lock(hashtext('team_people:' || r.team_id));
  for i in select * from jsonb_array_elements(r.items) loop
    one := door_apply(r.team_id, r.kind, r.day, (i ->> 'p')::uuid, i -> 'row', i -> 'words', r.id);
    if one is not null then bef := bef || jsonb_build_array(one); end if;
  end loop;
  update door_runs set status = 'saved', before = bef, prev_import = door_stamp(r.team_id, r.kind, r.at), settled_at = now(), settled_by = auth.uid() where id = r.id;
  if r.kind = 'calls' then perform door_week_news(r.team_id, r.day); end if;
end; $$;

-- 4. Calls, as the Tracker and the agent's own page read them ---------------------------------------------------------------
create or replace function public.door_calls_json(p_person uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with d as (select * from team_call_days where person_id = p_person and day > door_today() - 35), l as (select * from d order by day desc limit 1)
  select case when l.day is not null then jsonb_build_object('day', l.day, 'month', jsonb_build_object('calls', l.mtd_calls, 'subs', l.mtd_subs), 'close', l.close, 'ap_call', l.ap_call, 'hours', l.hours, 'm3', l.m3,
      'now', jsonb_build_object('calls', l.calls, 'subs', l.subs, 'span', l.span, 'reset', l.reset),
      'week', (select jsonb_build_object('calls', sum(calls), 'subs', sum(subs), 'days', coalesce(sum(span), 0)) from d where day > l.day - 7),
      'before', (select jsonb_build_object('calls', sum(calls), 'subs', sum(subs), 'days', coalesce(sum(span), 0)) from d where day > l.day - 14 and day <= l.day - 7),
      'days', (select jsonb_agg(jsonb_build_object('day', day, 'calls', calls, 'subs', subs, 'reset', reset) order by day) from d where day > l.day - 14)) end from l
$$;
-- An agent sees their own numbers and nobody else's. Null = nothing to show.
create or replace function public.my_eterna_calls() returns jsonb
language sql stable security definer set search_path = public as $$
  select door_calls_json(p.id) || jsonb_build_object('goal', coalesce((s.rules ->> 'close_goal')::int, 15), 'at', s.imports -> 'agent360' ->> 'at')
    from team_people p join door_teams t on t.team_id = p.team_id and t.is_on join agent_team_members m on m.team_id = p.team_id and m.agent_id = p.agent_id
    left join team_tracker_settings s on s.team_id = p.team_id where p.agent_id = auth.uid() and p.out is null limit 1
$$;
-- News for leaders, once a week, one bell for the whole team: who took calls and closed. Numbers only.
create or replace function public.door_week_news(p_team uuid, p_day date) returns void
language plpgsql security definer set search_path = public as $$
declare l uuid; n int; ttl text; dtl text; wk text := to_char(p_day, 'IYYY-IW');
begin
  with x as (select split_part(p.name, ' ', 1) || ' took ' || sum(d.calls) || ' calls this week' || coalesce(' and closed ' || sum(d.subs), '') w, split_part(p.name, ' ', 1) || ' ' || sum(d.calls) || coalesce(', closed ' || sum(d.subs), '') s, sum(d.calls) c
               from team_people p join team_call_days d on d.person_id = p.id and d.day > p_day - 7 and d.day <= p_day where p.team_id = p_team and p.out is null group by p.id, p.name having sum(d.calls) >= 10 and sum(d.span) >= 6)
  select count(*), min(w), string_agg(s, '. ' order by c desc) into n, ttl, dtl from (select *, row_number() over (order by c desc) k from x) x where k <= 8;
  if coalesce(n, 0) = 0 then return; end if;
  for l in select team_leaders(p_team) loop
    perform notify(l, 'eterna_calls', case when n = 1 then ttl else 'Calls your team took this week' end, case when n = 1 then 'From Eterna. Open the Licensed list for everyone.' else dtl || '.' end, '/agent/team?tab=agents', false, 'eterna_calls:' || p_team || ':' || wk || ':' || l, '{}'::jsonb);
  end loop;
end; $$;

-- 5. The door itself: the service role only (the eterna-door function, after it checked the key) -------------------------------
create or replace function public.door_open(p_hash text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('team', d.team_id, 'on', d.is_on and coalesce(t.active, true), 'day', door_today()) from door_teams d join agent_teams t on t.id = d.team_id where d.key_hash = p_hash and p_hash ~ '^[0-9a-f]{64}$'
$$;
create or replace function public.door_ctx(p_team uuid, p_kind text, p_run text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('again', exists (select 1 from door_runs where team_id = p_team and kind = p_kind and run = p_run),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'aliases', to_jsonb(aliases), 'npn', npn, 'phone', phone, 'email', email, 'program', program, 'states', to_jsonb(states), 'carriers', carriers, 'eterna', eterna, 'out', out)) from team_people where team_id = p_team), '[]'::jsonb),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'npn', npn, 'person_id', person_id)) from door_asks where team_id = p_team and status = 'answered'), '[]'::jsonb),
    'leaders', coalesce((select jsonb_agg(full_name) from profiles where id in (select team_leaders(p_team))), '[]'::jsonb),
    'last', coalesce((select to_jsonb(found) from door_runs where team_id = p_team and kind = p_kind and status = 'saved' order by at desc limit 1), '[]'::jsonb))
$$;
-- p = planDrop's answer plus { got, notes }. The same run twice changes nothing.
create or replace function public.door_take(p_team uuid, p_kind text, p_run text, p_day date, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t door_teams; rid uuid; n int := jsonb_array_length(p -> 'items'); st text; x jsonb; word text := case p_kind when 'contracting' then 'contracting' when 'onboarding' then 'onboarding' else 'calls' end;
begin
  select * into t from door_teams where team_id = p_team for update;
  if t.team_id is null or not t.is_on then raise exception 'off' using errcode = 'P0001'; end if;
  st := case when nullif(p ->> 'odd', '') is not null then 'odd' when n > 0 and coalesce((t.oks ->> p_kind)::int, 0) < 3 then 'waiting' else 'saved' end;
  insert into door_runs (team_id, kind, run, day, status, got, odd, items, found, notes)
  values (p_team, p_kind, p_run, p_day, st, coalesce((p ->> 'got')::int, 0), left(nullif(p ->> 'odd', ''), 300), p -> 'items', array(select jsonb_array_elements_text(p -> 'found')::uuid), coalesce(p -> 'notes', '[]'::jsonb))
  on conflict (team_id, kind, run) do nothing returning id into rid;
  if rid is null then return jsonb_build_object('ok', true, 'result', 'already had this run, nothing changed'); end if;
  -- a newer one of the same kind takes the place of one still waiting
  update door_runs set status = 'replaced', settled_at = now(), items = '[]' where team_id = p_team and kind = p_kind and id <> rid and (status = 'odd' or (status = 'waiting' and st <> 'odd'));
  if st <> 'odd' then
    for x in select * from jsonb_array_elements(coalesce(p -> 'asks', '[]'::jsonb)) limit 60 loop
      insert into door_asks as a (team_id, key, name, npn, options, rows) values (p_team, x ->> 'key', left(x ->> 'name', 120), x ->> 'npn', array(select jsonb_array_elements_text(x -> 'options')::uuid), jsonb_build_object(p_kind, jsonb_build_object('day', p_day, 'row', x -> 'row')))
      on conflict (team_id, key, coalesce(npn, '')) do update set options = excluded.options, rows = a.rows || excluded.rows, at = now() where a.status = 'open';
    end loop;
    for x in select * from jsonb_array_elements(coalesce(p -> 'others', '[]'::jsonb)) limit 500 loop
      insert into door_others as o (team_id, key, npn, name, status) values (p_team, x ->> 'key', coalesce(x ->> 'npn', ''), left(x ->> 'name', 120), left(x ->> 'status', 40))
      on conflict (team_id, key, npn) do update set name = excluded.name, status = coalesce(excluded.status, o.status), seen_at = now();
    end loop;
    -- known by name alone, and by name and license number: one line
    delete from door_others o where o.team_id = p_team and (o.seen_at < now() - interval '30 days' or (o.npn = '' and exists (select 1 from door_others z where z.team_id = p_team and z.key = o.key and z.npn <> '')));
    update door_teams set last = last || jsonb_build_object(p_kind, now()), stopped = null where team_id = p_team;
    update door_teams set alerted_at = null where team_id = p_team and not exists (select 1 from jsonb_each_text(last) e where e.value::timestamptz between now() - interval '7 days' and now() - interval '26 hours');
  end if;
  if st = 'saved' then perform door_save(rid);
  elsif st = 'waiting' then perform door_tell(p_team, 'Eterna is ready to update ' || n || case when n = 1 then ' person' else ' people' end, 'Look at the ' || word || ' changes and tap Save. After 3 it saves by itself.', 'eterna_ok:' || rid);
  else perform door_tell(p_team, 'An Eterna update looks wrong, so it’s waiting', p ->> 'odd', 'eterna_odd:' || rid); end if;
  return jsonb_build_object('ok', true, 'result', case st when 'saved' then 'saved' when 'waiting' then 'waiting for an OK in Ohvara' else 'held for a look in Ohvara: ' || (p ->> 'odd') end,
    'rows', (p ->> 'got')::int, 'changes', n, 'notes', coalesce(p -> 'notes', '[]'::jsonb));
end; $$;
create or replace function public.door_stop(p_team uuid, p_why text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w text := case p_why when 'signed_out' then 'Eterna signed the bot out. Open Grok and sign it in again.' when 'page_changed' then 'An Eterna page looks different, so the bot stopped.' else 'The Eterna bot stopped and couldn’t finish.' end; t door_teams;
begin
  select * into t from door_teams where team_id = p_team for update;
  update door_teams set stopped = w, alerted_at = coalesce(alerted_at, now()) where team_id = p_team;
  if t.alerted_at is null then perform door_tell(p_team, 'Eterna updates stopped', w, 'eterna_stop:' || p_team || ':' || extract(epoch from now())::bigint); end if;
  return jsonb_build_object('ok', true, 'result', 'told an admin. Stop here and don’t try to sign in again');
end; $$;
-- Hourly: quiet for 26 hours = one alert, until it works again.
create or replace function public.door_watch() returns int
language plpgsql security definer set search_path = public as $$
declare t record; n int := 0;
begin
  for t in select d.team_id, min(e.value::timestamptz) at from door_teams d cross join jsonb_each_text(d.last) e where d.is_on and d.alerted_at is null and e.value::timestamptz > now() - interval '7 days' group by d.team_id having min(e.value::timestamptz) < now() - interval '26 hours' loop
    update door_teams set alerted_at = now() where team_id = t.team_id;
    perform door_tell(t.team_id, 'Eterna hasn’t updated in over a day', 'The last one came ' || to_char(t.at at time zone 'America/Chicago', 'Dy Mon FMDD, FMHH12:MI AM') || ' Central. Check the bot in Grok.', 'eterna_quiet:' || t.team_id || ':' || extract(epoch from t.at)::bigint);
    n := n + 1;
  end loop;
  return n;
end; $$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') or to_regnamespace('cron') is not null then perform cron.schedule('eterna-door-watch', '25 * * * *', 'select public.door_watch()'); end if;
end $$;
-- Ideas and problems Grok noticed: Raven's list, no team, so no leader ever sees them. 20 a day; the same title once.
create or replace function public.door_ideas(p_team uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('door_ideas'));
  if (select count(*) from ideas where source = 'grok' and created_at > now() - interval '1 day') + jsonb_array_length(p) > 20 then raise exception '20 ideas a day at most' using errcode = 'P0001'; end if;
  for x in select * from jsonb_array_elements(p) loop
    if exists (select 1 from ideas where source = 'grok' and status not in ('live', 'not_now') and lower(title) = lower(x ->> 'title')) then continue; end if;
    insert into ideas (title, short, source, extra) values (left(x ->> 'title', 120), left(x ->> 'saw', 600), 'grok', jsonb_build_object('where', left(x ->> 'where', 200), 'why', left(x ->> 'why', 300), 'fix', left(x ->> 'fix', 600))); n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'result', n || ' added to the list', 'rows', jsonb_array_length(p));
end; $$;
-- Raven reads where an idea came from. The rest of raven_ideas is as it was.
do $do$
declare d text := pg_get_functiondef('public.raven_ideas(boolean)'::regprocedure); was text := '''team'', t.name, ''first_time''';
begin
  if position('i.source' in d) > 0 then return; end if;
  if position(was in d) = 0 then raise exception 'P1237: raven_ideas changed since this was written'; end if;
  execute replace(d, was, '''from'', case when i.source = ''grok'' then ''from Grok'' end, ''seen'', i.extra, ' || was);
end $do$;

-- 6. Admins --------------------------------------------------------------------------------------------------------------------
create or replace function public.door_admin_only() returns void language plpgsql stable security definer set search_path = public as $$
begin if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if; end; $$;
create or replace function public.door_admin() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform door_admin_only();
  return coalesce((select jsonb_agg(jsonb_build_object('team', t.id, 'name', t.name, 'test', coalesce(t.is_test, false), 'on', coalesce(d.is_on, false), 'key', case when d.key_hash is not null then jsonb_build_object('ends', d.key_ends, 'at', d.key_at) end,
      'hook', d.hook_url is not null and d.hook_key is not null, 'oks', coalesce(d.oks, '{}'::jsonb), 'last', coalesce(d.last, '{}'::jsonb), 'stopped', d.stopped, 'left', 3 - (select count(*) from unnest(d.refreshed) r where r > now() - interval '1 day'),
      'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'at', r.at, 'status', r.status, 'got', r.got, 'odd', r.odd, 'notes', r.notes, 'n', jsonb_array_length(r.items),
          'items', case when r.status in ('waiting', 'odd', 'saved') then (select jsonb_agg(jsonb_build_object('name', i ->> 'name', 'words', i -> 'words')) from jsonb_array_elements(r.items) i) end,
          'undo', r.status = 'saved' and r.before is not null and jsonb_array_length(r.before) > 0 and not exists (select 1 from door_runs z where z.team_id = r.team_id and z.kind = r.kind and z.status = 'saved' and z.at > r.at)) order by r.at desc)
        from (select * from door_runs where team_id = t.id and status <> 'replaced' order by at desc limit 12) r), '[]'::jsonb),
      'others', coalesce((select jsonb_agg(jsonb_build_object('name', o.name, 'npn', nullif(o.npn, ''), 'status', o.status, 'at', o.seen_at) order by o.name) from door_others o where o.team_id = t.id), '[]'::jsonb)) order by coalesce(t.is_test, false), t.created_at)
    from agent_teams t left join door_teams d on d.team_id = t.id where t.kind = 'house' and t.active), '[]'::jsonb);
end; $$;
create or replace function public.door_row(p_team uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform door_admin_only();
  if not exists (select 1 from agent_teams where id = p_team and kind = 'house') then raise exception 'Not a team that has Eterna' using errcode = 'P0001'; end if;
  insert into door_teams (team_id, updated_by) values (p_team, auth.uid()) on conflict (team_id) do update set updated_by = auth.uid(), updated_at = now();
end; $$;
create or replace function public.door_set(p_team uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = public as $$
begin perform door_row(p_team); update door_teams set last = case when p_on is true and not is_on then '{}'::jsonb else last end, is_on = p_on is true, alerted_at = null, stopped = null where team_id = p_team; return door_admin(); end; $$;
-- A new key, shown this once. The old one stops working right away.
create or replace function public.door_key_new(p_team uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare raw text := 'edoor_' || encode(extensions.gen_random_bytes(32), 'hex');
begin perform door_row(p_team); update door_teams set key_hash = door_hash(raw), key_ends = right(raw, 4), key_at = now(), key_by = auth.uid() where team_id = p_team; return jsonb_build_object('key', raw); end; $$;
create or replace function public.door_key_off(p_team uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin perform door_row(p_team); update door_teams set key_hash = null, key_ends = null, key_at = null where team_id = p_team; return door_admin(); end; $$;
create or replace function public.door_hook_set(p_team uuid, p_url text, p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare u text := nullif(btrim(coalesce(p_url, '')), ''); k text := nullif(regexp_replace(btrim(coalesce(p_key, '')), '^(authorization:\s*)?bearer\s+', '', 'i'), '');
begin
  perform door_row(p_team);
  if u is not null and u !~ '^https://([a-z0-9-]+\.)*(grok\.com|x\.ai|cursor\.sh|cursor\.com)/[^\s"<>]+$' or char_length(u) > 500 then raise exception 'That isn’t a Grok webhook address. Copy “POST to” from the routine' using errcode = 'P0001'; end if;
  if (u is null) <> (k is null) or k !~ '^[!-~]+$' or char_length(k) not between 8 and 512 then raise exception 'Paste both the address and the key' using errcode = 'P0001'; end if;
  update door_teams set hook_url = u, hook_key = k where team_id = p_team; return door_admin();
end; $$;
create or replace function public.door_run_answer(p_run uuid, p_save boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r door_runs;
begin
  perform door_admin_only();
  perform 1 from door_teams where team_id = (select team_id from door_runs where id = p_run) for update;
  select * into r from door_runs where id = p_run for update;
  if r.id is null or r.status not in ('waiting', 'odd') then raise exception 'A newer update took its place' using errcode = 'P0001'; end if;
  if p_save is true then
    perform door_save(r.id);
    update door_teams set oks = oks || jsonb_build_object(r.kind, coalesce((oks ->> r.kind)::int, 0) + 1), last = last || jsonb_build_object(r.kind, greatest(r.at, (last ->> r.kind)::timestamptz)) where team_id = r.team_id;
  else update door_runs set status = 'skipped', settled_at = now(), settled_by = auth.uid(), items = '[]' where id = r.id; end if;
  return door_admin();
end; $$;
-- Undo a whole run: only what is still as the run left it. Anything changed since stays.
create or replace function public.door_run_undo(p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r door_runs; x jsonb; p team_people; b jsonb; k text; kept int := 0; ik text; hit boolean;
begin
  perform door_admin_only();
  select * into r from door_runs where id = p_run for update;
  if r.id is null or r.status <> 'saved' then raise exception 'That one is already undone' using errcode = 'P0001'; end if;
  if exists (select 1 from door_runs z where z.team_id = r.team_id and z.kind = r.kind and z.status = 'saved' and z.at > r.at) then raise exception 'A newer update was saved after it. Undo that one first' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || r.team_id));
  for x in select * from jsonb_array_elements(coalesce(r.before, '[]'::jsonb)) loop
    select * into p from team_people where id = (x ->> 'p')::uuid for update;
    if p.id is null then continue; end if;
    b := '{}'; hit := false;
    for k in select jsonb_object_keys(x -> 'a') loop
      if to_jsonb(p) -> k is not distinct from x -> 'a' -> k then b := b || jsonb_build_object(k, x -> 'b' -> k); else hit := true; end if;
    end loop;
    if hit then kept := kept + 1; end if;
    if b <> '{}'::jsonb then
      update team_people t set npn = q.npn, email = q.email, program = q.program, states = q.states, carriers = q.carriers, eterna = nullif(q.eterna, 'null'::jsonb), stats = nullif(q.stats, 'null'::jsonb), updated_at = now()
        from jsonb_populate_record(p, b) q where t.id = p.id;
      if r.kind <> 'calls' then perform team_people_say(p.id, auth.uid(), (select full_name from profiles where id = auth.uid()), 'import', 'Eterna’s update was undone'); end if;
    end if;
    if x ? 'day' then
      delete from team_call_days where person_id = p.id and day = (x ->> 'day')::date and run_id = r.id;
      if found and jsonb_typeof(x -> 'was') = 'object' then insert into team_call_days select * from jsonb_populate_record(null::team_call_days, x -> 'was') on conflict do nothing; end if;
    end if;
  end loop;
  ik := case r.kind when 'calls' then 'agent360' else r.kind end;
  update team_tracker_settings set imports = case when r.prev_import is null or jsonb_typeof(r.prev_import) <> 'object' then imports - ik else imports || jsonb_build_object(ik, r.prev_import) end where team_id = r.team_id;
  update door_runs set status = 'undone', settled_at = now(), settled_by = auth.uid(), before = null, items = '[]' where id = r.id;
  update door_teams set oks = oks - r.kind where team_id = r.team_id;   -- something was wrong: the next 3 wait again
  return jsonb_build_object('kept', kept, 'teams', door_admin());
end; $$;
-- "Refresh from Eterna": the function asks for the address here, 3 a day.
create or replace function public.door_refresh(p_team uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t door_teams;
begin
  select * into t from door_teams where team_id = p_team for update;
  if t.team_id is null or not t.is_on or t.hook_url is null or t.hook_key is null then return jsonb_build_object('error', 'Add the bot’s webhook first'); end if;
  if (select count(*) from unnest(t.refreshed) r where r > now() - interval '1 day') >= 3 then return jsonb_build_object('error', 'That’s 3 refreshes in a day. The bot comes by itself each morning'); end if;
  update door_teams set refreshed = array(select r from unnest(t.refreshed) r where r > now() - interval '1 day') || now() where team_id = p_team;
  return jsonb_build_object('url', t.hook_url, 'key', t.hook_key);
end; $$;

-- 7. Leaders: "Is this one of yours?" -----------------------------------------------------------------------------------------
create or replace function public.door_for(p_team uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when d.is_on then jsonb_build_object('stopped', d.stopped is not null, 'asks', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
      'options', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name) from team_people p where p.id = any (a.options) and p.out is null)) order by a.name) from door_asks a
      where a.team_id = p_team and a.status = 'open' and exists (select 1 from team_people p where p.id = any (a.options) and p.out is null)), '[]'::jsonb)) end from door_teams d where d.team_id = p_team
$$;
create or replace function public.door_ask_answer(p_ask uuid, p_person uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); a door_asks; k text; v jsonb; who text;
begin
  select * into a from door_asks where id = p_ask and team_id = tid for update;
  if a.id is null or a.status <> 'open' then raise exception 'Someone already answered that' using errcode = 'P0001'; end if;
  if p_person is not null and not (p_person = any (a.options) and exists (select 1 from team_people where id = p_person and team_id = tid and out is null)) then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = auth.uid();
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  update door_asks set status = 'answered', person_id = p_person, by_id = auth.uid(), answered_at = now(), rows = '{}' where id = a.id;
  if p_person is null then
    insert into door_others (team_id, key, npn, name) values (tid, a.key, coalesce(a.npn, ''), a.name) on conflict do nothing;
  else
    perform team_people_say(p_person, auth.uid(), who, 'note', 'Is ' || a.name || ' in Eterna');
    -- what Eterna said about that name, saved now (only a kind that already saves by itself; the rest comes with the next OK)
    for k, v in select * from jsonb_each(a.rows) loop
      if k in ('contracting', 'onboarding', 'calls') and coalesce((select (oks ->> k)::int from door_teams where team_id = tid), 0) >= 3 then perform door_apply(tid, k, (v ->> 'day')::date, p_person, v -> 'row', jsonb_build_array('From Eterna'), null); end if;
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end; $$;
-- The Tracker reads: the questions, each person's calls and Eterna status. The rest of these three is as it was.
do $do$
declare d text; was text;
begin
  d := pg_get_functiondef('public.team_tracker()'::regprocedure); was := '''people'', team_people_json(tid))';
  if position('door_for' in d) = 0 then
    if position(was in d) = 0 then raise exception 'P1237: team_tracker changed since this was written'; end if;
    execute replace(d, was, '''people'', team_people_json(tid), ''door'', door_for(tid))');
  end if;
  d := pg_get_functiondef('public.team_people_json(uuid)'::regprocedure); was := '''imported_at'', p.imported_at,';
  if position('door_calls_json' in d) = 0 then
    if position(was in d) = 0 then raise exception 'P1237: team_people_json changed since this was written'; end if;
    execute replace(d, was, was || ' ''eterna'', p.eterna, ''calls'', door_calls_json(p.id),');
  end if;
  d := pg_get_functiondef('public.team_people_merge(uuid, uuid)'::regprocedure); was := '  delete from team_people where id = d.id;';
  if position('team_call_days' in d) = 0 then
    if position(was in d) = 0 then raise exception 'P1237: team_people_merge changed since this was written'; end if;
    execute replace(d, was, '  update team_call_days c set person_id = k.id where c.person_id = d.id and not exists (select 1 from team_call_days z where z.person_id = k.id and z.day = c.day);
  update door_asks set person_id = k.id where person_id = d.id;
  update door_asks set options = array_replace(options, d.id, k.id) where d.id = any (options);
' || was || '
  update team_people set eterna = coalesce(eterna, d.eterna) where id = k.id;');
  end if;
end $do$;

-- 8. Who may call what ---------------------------------------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
            and (p.proname like 'door\_%' or p.proname = 'my_eterna_calls') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to %s', f.sig, case when f.proname in ('door_admin', 'door_set', 'door_key_new', 'door_key_off', 'door_hook_set', 'door_run_answer', 'door_run_undo', 'door_ask_answer', 'my_eterna_calls') then 'authenticated, service_role' else 'service_role' end);
  end loop;
end $$;
