-- P1228 (Brayden, Dec 22) — Athena on the phone. She calls a Team Leader for what's still open in the check-in, and they can call her.
-- OFF twice over: an admin switches calls on for the team (team_ai.calls_on), then each leader switches on their own.
--   * WHO: Team Leaders only, on the cell they verified (deedstone_agent_lines.call_phone). Nothing here takes a number from outside,
--     so an agent, a recruit or a lead can't be called.
--   * CONSENT: the words shown, the cell, the time and how it ended are kept (team_ai_call_consents). It belongs to that cell: a new cell
--     means turning calls on again. "Stop calling me" on a call turns it off.
--   * WHEN: after that day's written check-in, at the leader's own time, never 9 PM to 8 AM where they are, one call a day (plus one more
--     only when they said "call me later"), one leader of a team at a time. team_ai_call_block() decides it and the start checks it again.
--   * COST: its own monthly limit (team_ai.call_cap_cents). At the limit there are no calls; the written check-in is not touched.
--   * WHAT SHE CHANGES on a call runs as that leader through the same functions as the chat (team_ai_call_as), and only while the call is
--     live. Taking someone off, rules, Yes and Undo are not on that list: those stay taps in the app, because caller ID can be faked.

-- 1. Tables: no policies, no direct rights ----------------------------------------------------------------------------------
alter table public.team_ai add column if not exists calls_on boolean not null default false,
  add column if not exists call_cap_cents int not null default 2000 check (call_cap_cents between 0 and 100000);
-- her phone line: one row, written by the server's setup
create table if not exists public.team_ai_line (
  id boolean primary key default true check (id),
  number text check (number ~ '^\+1[2-9][0-9]{9}$'), agent_id text, llm_id text, voice_id text, updated_at timestamptz not null default now()
);
create table if not exists public.team_ai_call_prefs (
  team_id   uuid not null references public.agent_teams(id) on delete cascade,
  leader_id uuid not null references public.profiles(id) on delete cascade,
  is_on     boolean not null default false,
  days      int[] not null default '{1,2,3,4,5}',
  at_min    int not null default 1020 check (at_min between 480 and 1230 and at_min % 30 = 0),   -- minutes after midnight, their clock: 8 AM to 8:30 PM
  phone     text,                                      -- the cell they agreed on
  met_at    timestamptz,                               -- first real talk: after it she skips the introduction
  updated_at timestamptz not null default now(),
  primary key (team_id, leader_id)
);
-- Never changed, only added to.
create table if not exists public.team_ai_call_consents (
  id        bigserial primary key,
  team_id   uuid not null references public.agent_teams(id) on delete cascade,
  leader_id uuid not null references public.profiles(id) on delete cascade,
  at        timestamptz not null default now(),
  what      text not null check (what in ('on', 'off')),
  how       text not null check (how in ('settings', 'said_stop')),
  phone     text, words text not null
);
create index if not exists team_ai_call_consents_who on public.team_ai_call_consents (leader_id, at desc);
create table if not exists public.team_ai_calls (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid references public.agent_teams(id) on delete cascade,     -- null: a number we don't know called her
  leader_id   uuid references public.profiles(id) on delete cascade,
  direction   text not null check (direction in ('out', 'in')),
  kind        text not null default 'daily' check (kind in ('daily', 'callback', 'test', 'in')),
  day         date not null,                                                -- the leader's day
  status      text not null default 'live' check (status in ('live', 'done')),
  outcome     text check (outcome in ('answered', 'no_answer', 'voicemail', 'busy', 'failed', 'not_placed', 'refused')),
  provider_id text unique, from_phone text,
  asks        text[] not null default '{}',                                 -- the questions, in order
  opener      text, closer text,
  mem         jsonb not null default '{}'::jsonb,                           -- what this turn already did
  pending     jsonb,                                                        -- read back, waiting for their yes
  cards       jsonb not null default '[]'::jsonb,
  callback_at timestamptz,
  secs        int, micros bigint check (micros >= 0), transcript text,      -- the transcript only for the test team
  at          timestamptz not null default now(), ended_at timestamptz
);
create index if not exists team_ai_calls_team on public.team_ai_calls (team_id, at desc);
create index if not exists team_ai_calls_from on public.team_ai_calls (from_phone, at desc) where team_id is null;
create unique index if not exists team_ai_calls_daily on public.team_ai_calls (team_id, leader_id, day, kind) where kind in ('daily', 'callback') and outcome is distinct from 'not_placed';
create unique index if not exists team_ai_calls_one on public.team_ai_calls (team_id) where direction = 'out' and status = 'live';
alter table public.team_ai_actions add column if not exists call_id uuid default nullif(current_setting('athena.call', true), '')::uuid references public.team_ai_calls(id) on delete set null;
create index if not exists team_ai_actions_call on public.team_ai_actions (call_id) where call_id is not null;
do $$
declare t text;
begin
  foreach t in array array['team_ai_line', 'team_ai_call_prefs', 'team_ai_call_consents', 'team_ai_calls'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.team_ai_call_consents_id_seq from public, anon, authenticated;
insert into public.team_ai_line (id) values (true) on conflict do nothing;

-- 2. Helpers (nobody runs these directly) -----------------------------------------------------------------------------------
create or replace function public.team_ai_cell(p_leader uuid) returns text
language sql stable security definer set search_path = public as $$ select call_phone from deedstone_agent_lines where agent_id = p_leader and call_phone_at is not null $$;
-- This month's calls. One that isn't priced yet counts as a full five minutes, so the limit can't be passed by calls in progress.
create or replace function public.team_ai_call_spent(p_team uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(coalesce(micros, case when outcome in ('not_placed', 'no_answer', 'busy', 'failed') then 0 else 600000 end)), 0)::bigint from team_ai_calls
   where team_id = p_team and at >= (date_trunc('month', now() at time zone 'America/Chicago')) at time zone 'America/Chicago'
$$;
create or replace function public.team_ai_call_words(p_team uuid, p_phone text) returns text
language sql stable security definer set search_path = public as $$
  select format('I agree that %1$s, an AI, may call my cell ending %2$s about my team''s check-in, on the days and at the time I pick. I can stop it here or by telling %1$s to stop calling.', team_ai_name(p_team), right(p_phone, 4))
$$;
create or replace function public.team_ai_on_call(p_team uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_ai_calls where id = nullif(current_setting('athena.call', true), '')::uuid and team_id = p_team and leader_id = auth.uid() and status = 'live' and at > now() - interval '15 minutes')
$$;

-- Why she may not call this leader right now. null = she may. p_force: a test call, for the test team only.
create or replace function public.team_ai_call_block(p_team uuid, p_leader uuid, p_force boolean default false) returns text
language plpgsql stable security definer set search_path = public as $$
declare t team_ai; c team_ai_call_prefs; w team_ai_prefs; lt timestamp; m int; h int; qf int; qt int; test boolean;
begin
  select * into t from team_ai where team_id = p_team;
  select is_test into test from agent_teams where id = p_team and coalesce(active, true);
  if test is null or not coalesce(t.is_on and t.calls_on, false) then return 'off'; end if;
  if not exists (select 1 from team_leaders(p_team) l where l = p_leader) then return 'not_leader'; end if;
  select * into c from team_ai_call_prefs where team_id = p_team and leader_id = p_leader;
  if not coalesce(c.is_on, false) then return 'not_asked_for'; end if;
  if c.phone is null or c.phone is distinct from team_ai_cell(p_leader) then return 'new_cell'; end if;
  select * into w from team_ai_prefs where team_id = p_team and leader_id = p_leader;
  lt := now() at time zone coalesce(w.tz, 'America/Chicago'); h := extract(hour from lt); m := h * 60 + extract(minute from lt);
  if h >= 21 or h < 8 then return 'night'; end if;                                       -- nobody can change this one
  qf := coalesce((w.prefs ->> 'quiet_from')::int, 21); qt := coalesce((w.prefs ->> 'quiet_to')::int, 8);
  if (qf > qt and (h >= qf or h < qt)) or (qf <= qt and h >= qf and h < qt) then return 'quiet'; end if;
  if exists (select 1 from team_ai_calls where team_id = p_team and direction = 'out' and status = 'live') then return 'busy'; end if;
  if team_ai_call_spent(p_team) + 600000 > t.call_cap_cents::bigint * 10000 then return 'limit'; end if;
  if coalesce(p_force, false) then
    if not test then return 'test_team_only'; end if;
    return case when (select count(*) from team_ai_calls where team_id = p_team and kind = 'test' and at > now() - interval '1 day') >= 30 then 'enough_tests' end;
  end if;
  if (select count(*) from team_ai_calls where team_id = p_team and leader_id = p_leader and day = lt::date and outcome = 'not_placed') >= 3 then return 'line_down'; end if;
  -- "call me later" today, once
  if exists (select 1 from team_ai_calls where team_id = p_team and leader_id = p_leader and day = lt::date and callback_at between now() - interval '60 minutes' and now()) then
    return case when exists (select 1 from team_ai_calls where team_id = p_team and leader_id = p_leader and day = lt::date and kind = 'callback' and outcome is distinct from 'not_placed') then 'called' end;
  end if;
  if not extract(dow from lt)::int = any(c.days) or m < c.at_min or m >= c.at_min + 90 then return 'not_time'; end if;
  if exists (select 1 from team_ai_calls where team_id = p_team and leader_id = p_leader and day = lt::date and kind = 'daily' and outcome is distinct from 'not_placed') then return 'called'; end if;
  -- the written check-in goes first, on the days there is one
  if coalesce((w.prefs ->> 'on')::boolean, true) and coalesce(w.prefs -> 'days', '[1,2,3,4,5,6]'::jsonb) @> to_jsonb(extract(dow from lt)::int) and w.checked_on is distinct from lt::date then return 'check_in_first'; end if;
  return null;
end; $$;

-- 3. The same four functions as before, for a call too: no message of theirs to point at, a live call instead. -----------------------
create or replace function public.team_ai_mine(p_team uuid, p_msg uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_msg is null and team_ai_on_call(p_team) then return; end if;
  if not exists (select 1 from team_ai_messages where id = p_msg and team_id = p_team and leader_id = auth.uid() and role = 'you' and at > now() - interval '10 minutes') then
    raise exception 'Say that again' using errcode = 'P0001';
  end if;
end; $$;
create or replace function public.team_ai_tag(p_team uuid, p_person uuid) returns void
language plpgsql security definer set search_path = public as $$
declare who text; tag text;
begin
  select full_name into who from profiles where id = auth.uid();
  tag := who || ' (told ' || team_ai_name(p_team) || case when team_ai_on_call(p_team) then ' by phone)' else ')' end;
  update team_people_log set by_name = tag where person_id = p_person and at = now() and by_id = auth.uid() and by_name = who;
  update team_application_log l set by_name = tag from team_people p where p.id = p_person and l.application_id = p.application_id and l.at = now() and l.by_id = auth.uid() and l.by_name = who;
end; $$;
create or replace function public.team_ai_propose(p_msg uuid, p_ask text, p_kind text, p_person uuid, p_payload jsonb, p_title text) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); aid uuid;
begin
  if p_msg is not null then perform team_ai_mine(tid, p_msg);
  elsif not team_ai_on_call(tid) and not exists (select 1 from team_ai_asks where team_id = tid and ask_key = p_ask and person_id = p_person) then raise exception 'Say that again' using errcode = 'P0001'; end if;
  if p_kind = 'change' then
    if not exists (select 1 from team_people where id = p_person and team_id = tid) or jsonb_typeof(p_payload -> 'changes') is distinct from 'array' then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  elsif p_kind = 'rule' then
    if jsonb_typeof(p_payload -> 'rules') is distinct from 'object' or p_payload -> 'rules' ? 'discord_daily' then raise exception 'That isn''t a rule you can change here' using errcode = 'P0001'; end if;
  else raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  insert into team_ai_actions (team_id, leader_id, message_id, ask_key, person_id, kind, status, title, payload)
  values (tid, auth.uid(), p_msg, p_ask, p_person, p_kind, 'waiting', left(p_title, 200), p_payload) returning id into aid;
  return aid;
end; $$;

-- 4. The leader's own switch, and the admin's -------------------------------------------------------------------------------
create or replace function public.team_ai_calls_home() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := team_recruit_team(); t team_ai; c team_ai_call_prefs; cell text; lead boolean; res jsonb := '{}'::jsonb;
begin
  if me is null or (tid is null and not is_admin()) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  tid := coalesce(tid, agent_team_ours());
  select * into t from team_ai where team_id = tid;
  lead := exists (select 1 from team_leaders(tid) l where l = me);
  if not lead and not is_admin() then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if is_admin() then res := jsonb_build_object('admin', jsonb_build_object('on', coalesce(t.calls_on, false), 'cap', coalesce(t.call_cap_cents, 2000), 'spent', round(team_ai_call_spent(tid) / 10000.0, 1),
    'leaders', (select count(*) from team_ai_call_prefs p where p.team_id = tid and p.is_on and p.leader_id in (select team_leaders(tid))), 'number', (select number from team_ai_line))); end if;
  if not lead or not coalesce(t.is_on and t.calls_on, false) then return res || jsonb_build_object('ready', false); end if;
  select * into c from team_ai_call_prefs where team_id = tid and leader_id = me;
  cell := team_ai_cell(me);
  return res || jsonb_build_object('ready', true, 'on', coalesce(c.is_on, false) and c.phone = cell, 'new_cell', coalesce(c.is_on, false) and c.phone is distinct from cell, 'days', coalesce(c.days, '{1,2,3,4,5}'), 'at', coalesce(c.at_min, 1020),
    'cell', right(cell, 4), 'words', case when cell is not null then team_ai_call_words(tid, cell) end, 'number', (select number from team_ai_line), 'limit', team_ai_call_spent(tid) + 600000 > t.call_cap_cents::bigint * 10000,
    'last', (select jsonb_build_object('at', x.at, 'outcome', x.outcome, 'direction', x.direction) from team_ai_calls x where x.team_id = tid and x.leader_id = me and x.status = 'done' and x.outcome <> 'not_placed' order by x.at desc limit 1));
end; $$;

-- p: { on, words (exactly what they were shown), days, at }
create or replace function public.team_ai_calls_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); me uuid := auth.uid(); c team_ai_call_prefs; cell text := team_ai_cell(auth.uid()); hr int; dd int[]; m int;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Nothing to save' using errcode = 'P0001'; end if;
  insert into team_ai_call_prefs (team_id, leader_id) values (tid, me) on conflict do nothing;
  select * into c from team_ai_call_prefs where team_id = tid and leader_id = me for update;
  if p ? 'days' then
    if jsonb_typeof(p -> 'days') <> 'array' or jsonb_array_length(p -> 'days') not between 1 and 7 or exists (select 1 from jsonb_array_elements(p -> 'days') x where x #>> '{}' !~ '^[0-6]$') then raise exception 'Pick the days' using errcode = 'P0001'; end if;
    select array_agg(distinct (x #>> '{}')::int order by (x #>> '{}')::int) into dd from jsonb_array_elements(p -> 'days') x;
    update team_ai_call_prefs set days = dd, updated_at = now() where team_id = tid and leader_id = me;
  end if;
  if p ? 'at' then
    if jsonb_typeof(p -> 'at') <> 'number' or (p ->> 'at')::numeric not between 480 and 1230 or (p ->> 'at')::numeric % 30 <> 0 then raise exception 'Pick a time between 8 AM and 8:30 PM' using errcode = 'P0001'; end if;
    m := (p ->> 'at')::int;
    select case when coalesce((prefs ->> 'on')::boolean, true) then coalesce((prefs ->> 'hour')::int, 9) end into hr from team_ai_prefs where team_id = tid and leader_id = me;
    if m <= hr * 60 then raise exception 'Pick a time after your written check-in' using errcode = 'P0001'; end if;
    update team_ai_call_prefs set at_min = m, updated_at = now() where team_id = tid and leader_id = me;
  end if;
  if p ? 'on' then
    if jsonb_typeof(p -> 'on') <> 'boolean' then raise exception 'On or off' using errcode = 'P0001'; end if;
    if (p ->> 'on')::boolean then
      if not (select calls_on from team_ai where team_id = tid) then raise exception 'Calls aren''t on for your team yet' using errcode = 'P0001'; end if;
      if cell is null then raise exception 'Verify your cell first, on the Phone page' using errcode = 'P0001'; end if;
      -- what they agreed to is what was on their screen, for this cell
      if p ->> 'words' is distinct from team_ai_call_words(tid, cell) then raise exception 'That changed. Read it again and turn it on' using errcode = 'P0001'; end if;
      if not c.is_on or c.phone is distinct from cell then insert into team_ai_call_consents (team_id, leader_id, what, how, phone, words) values (tid, me, 'on', 'settings', cell, p ->> 'words'); end if;
      update team_ai_call_prefs set is_on = true, phone = cell, updated_at = now() where team_id = tid and leader_id = me;
    elsif c.is_on then
      insert into team_ai_call_consents (team_id, leader_id, what, how, phone, words) values (tid, me, 'off', 'settings', c.phone, 'Turned off in settings');
      update team_ai_call_prefs set is_on = false, updated_at = now() where team_id = tid and leader_id = me;
    end if;
  end if;
  return team_ai_calls_home();
end; $$;

-- Admins: calls on or off for the team, and the monthly limit in cents.
create or replace function public.team_ai_calls_admin(p jsonb, p_team uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := coalesce(p_team, agent_team_ours());
begin
  if auth.uid() is null or not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if not exists (select 1 from agent_teams where id = tid) or jsonb_typeof(p) is distinct from 'object' then raise exception 'No team yet' using errcode = 'P0001'; end if;
  if p ? 'cap' and (jsonb_typeof(p -> 'cap') <> 'number' or (p ->> 'cap')::numeric not between 0 and 100000 or (p ->> 'cap')::numeric % 1 <> 0) then raise exception 'A limit is $0 to $1,000' using errcode = 'P0001'; end if;
  if coalesce((p ->> 'on')::boolean, false) and not exists (select 1 from team_ai_line where number is not null and agent_id is not null) then raise exception '% has no phone number yet', team_ai_name(tid) using errcode = 'P0001'; end if;
  insert into team_ai (team_id) values (tid) on conflict do nothing;
  update team_ai set calls_on = coalesce((p ->> 'on')::boolean, calls_on), call_cap_cents = coalesce((p ->> 'cap')::int, call_cap_cents), updated_at = now(), updated_by = auth.uid() where team_id = tid;
  return jsonb_build_object('ok', true);
end; $$;

-- 5. Service role only: the calls themselves ----------------------------------------------------------------------------------
-- Who may be called this minute, and calls that never reported their end.
create or replace function public.team_ai_call_due() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  delete from team_ai_calls where team_id is null and at < now() - interval '30 days';
  return jsonb_build_object(
    'due', coalesce((select jsonb_agg(jsonb_build_object('team_id', c.team_id, 'leader_id', c.leader_id) order by c.at_min, c.leader_id) from team_ai_call_prefs c join team_ai t on t.team_id = c.team_id and t.is_on and t.calls_on
                      where c.is_on and team_ai_call_block(c.team_id, c.leader_id) is null), '[]'::jsonb),
    'stale', coalesce((select jsonb_agg(id) from team_ai_calls where status = 'live' and at < now() - interval '12 minutes'), '[]'::jsonb));
end; $$;

-- Everything she needs to know about the leader before or during a call. No phone, email, NPN or notes of anybody.
create or replace function public.team_ai_call_facts(p_team uuid, p_leader uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('team_id', p_team, 'team', g.name, 'owner', g.leader_id, 'is_test', g.is_test, 'cfg', t.cfg, 'leader_id', p_leader, 'name', (select full_name from profiles where id = p_leader),
    'tz', coalesce((select tz from team_ai_prefs where team_id = p_team and leader_id = p_leader), 'America/Chicago'),
    'back', exists (select 1 from team_ai_calls where team_id = p_team and leader_id = p_leader and callback_at between now() - interval '60 minutes' and now()),
    'met', exists (select 1 from team_ai_call_prefs where team_id = p_team and leader_id = p_leader and met_at is not null),
    'asks', coalesce((select jsonb_agg(k.ask || jsonb_build_object('id', k.ask_key, 'status', k.status) order by k.status, (k.ask ->> 'urgent')::int, k.asked_on desc, k.ask_key) from team_ai_asks k
                       where k.team_id = p_team and k.shown ? p_leader::text and not k.unsure ? p_leader::text and k.status in ('open', 'unconfirmed')), '[]'::jsonb),
    'said', coalesce((select jsonb_agg(jsonb_build_object('person_id', k.person_id, 'q', k.ask ->> 'text', 'a', k.said, 'at', k.said_at) order by k.said_at desc) from
                       (select * from team_ai_asks where team_id = p_team and said_by = p_leader and said_at > now() - interval '14 days' and person_id is not null order by said_at desc limit 20) k), '[]'::jsonb),
    'used', coalesce((select jsonb_agg(jsonb_build_object('opener', c.opener, 'closer', c.closer) order by c.at desc) from (select * from team_ai_calls where team_id = p_team and leader_id = p_leader and opener is not null order by at desc limit 3) c), '[]'::jsonb))
  from agent_teams g left join team_ai t on t.team_id = g.id where g.id = p_team
$$;

-- p: { team_id, leader_id, asks: [keys], opener, closer, force }
create or replace function public.team_ai_call_start(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := (p ->> 'team_id')::uuid; lid uuid := (p ->> 'leader_id')::uuid; why text; f boolean := coalesce((p ->> 'force')::boolean, false); c team_ai_calls; d date; line team_ai_line; keys text[];
begin
  perform pg_advisory_xact_lock(hashtext('team_ai_call:' || tid));
  why := team_ai_call_block(tid, lid, f);
  if why is not null then return jsonb_build_object('no', why); end if;
  select * into line from team_ai_line;
  if line.number is null or line.agent_id is null then return jsonb_build_object('no', 'no_line'); end if;
  -- only what is still open, in the order given
  select array_agg(k.ask_key order by x.n) into keys from jsonb_array_elements_text(coalesce(p -> 'asks', '[]'::jsonb)) with ordinality x(k, n) join team_ai_asks k on k.team_id = tid and k.ask_key = x.k and k.status = 'open' and not k.unsure ? lid::text;
  if keys is null then return jsonb_build_object('no', 'nothing_open'); end if;
  select (now() at time zone coalesce((select tz from team_ai_prefs where team_id = tid and leader_id = lid), 'America/Chicago'))::date into d;
  insert into team_ai_calls (team_id, leader_id, direction, kind, day, asks, opener, closer) values (tid, lid, 'out',
    case when f then 'test' when exists (select 1 from team_ai_calls x where x.team_id = tid and x.leader_id = lid and x.day = d and x.callback_at <= now()) then 'callback' else 'daily' end, d, keys[1:5], p ->> 'opener', p ->> 'closer') returning * into c;
  return jsonb_build_object('id', c.id, 'to', team_ai_cell(lid), 'from', line.number, 'agent_id', line.agent_id, 'asks', to_jsonb(c.asks), 'kind', c.kind);
end; $$;

-- Somebody calls her. Known = a leader's own verified cell, on a team she's on for. Everyone else gets one sentence, then nothing.
create or replace function public.team_ai_call_in(p_from text, p_provider text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ph text := sms_e164(p_from); lid uuid; tid uuid; t team_ai; c team_ai_calls; why text; dup team_ai_calls;
begin
  select * into dup from team_ai_calls where provider_id = p_provider;                       -- the same call, asked twice
  if dup.id is not null then return jsonb_build_object('id', dup.id, 'team_id', dup.team_id, 'leader_id', dup.leader_id, 'no', case when dup.outcome = 'refused' then 'unknown' end); end if;
  if ph is not null then
    select l.agent_id, a.team_id into lid, tid from deedstone_agent_lines l join team_ai a on a.is_on join agent_teams g on g.id = a.team_id and coalesce(g.active, true)
     where l.call_phone = ph and l.call_phone_at is not null and exists (select 1 from team_leaders(a.team_id) x where x = l.agent_id) limit 1;
  end if;
  if lid is null then
    if (select count(*) from team_ai_calls where team_id is null and at > now() - interval '1 day' and from_phone is not distinct from coalesce(ph, 'hidden')) >= 2
       or (select count(*) from team_ai_calls where team_id is null and at > now() - interval '1 day') >= 40 then return jsonb_build_object('no', 'reject'); end if;
    insert into team_ai_calls (direction, kind, day, status, outcome, provider_id, from_phone) values ('in', 'in', current_date, 'done', 'refused', p_provider, coalesce(ph, 'hidden')) returning * into c;
    return jsonb_build_object('id', c.id, 'no', 'unknown');
  end if;
  select * into t from team_ai where team_id = tid;
  why := case when not t.calls_on then 'off' when team_ai_call_spent(tid) + 600000 > t.call_cap_cents::bigint * 10000 then 'limit'
              when (select count(*) from team_ai_calls where leader_id = lid and direction = 'in' and at > now() - interval '1 day') >= 15 then 'limit' end;
  if why is not null then return jsonb_build_object('no', why, 'team_id', tid, 'leader_id', lid); end if;
  insert into team_ai_calls (team_id, leader_id, direction, kind, day, provider_id) values (tid, lid, 'in', 'in',
    (now() at time zone coalesce((select tz from team_ai_prefs where team_id = tid and leader_id = lid), 'America/Chicago'))::date, p_provider) returning * into c;
  return jsonb_build_object('id', c.id, 'team_id', tid, 'leader_id', lid);
end; $$;

create or replace function public.team_ai_call_get(p_call uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(c) - 'from_phone' - 'transcript' || jsonb_build_object('facts', case when c.team_id is not null then team_ai_call_facts(c.team_id, c.leader_id) end) from team_ai_calls c where c.id = p_call
$$;

-- What a call may do, as the leader it is with. Not on the list: Yes, Undo, rules, taking anyone off.
create or replace function public.team_ai_call_as(p_call uuid, p_fn text, p_args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c team_ai_calls; res jsonb; was text := current_setting('request.jwt.claims', true); was_sub text := current_setting('request.jwt.claim.sub', true); pid uuid := (p_args ->> 'p_person')::uuid;
begin
  select * into c from team_ai_calls where id = p_call for update;
  if c.id is null or c.team_id is null or c.status <> 'live' or c.at < now() - interval '15 minutes' then raise exception 'That call is over' using errcode = 'P0001'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', c.leader_id, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', c.leader_id::text, true), set_config('athena.call', c.id::text, true);
  if team_ai_scope() is distinct from c.team_id then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if p_fn in ('team_ai_do', 'team_ai_add') and (select count(distinct person_id) from team_ai_actions where call_id = c.id and status = 'done' and person_id is distinct from pid) >= 20 then
    raise exception 'That''s a lot of people for one call. Do the rest in the app' using errcode = 'P0001', hint = 'bulk';
  end if;
  res := case p_fn
    when 'team_tracker' then team_tracker()
    when 'team_ai_do' then team_ai_do(null, pid, p_args -> 'p_changes')
    when 'team_ai_add' then team_ai_add(null, p_args ->> 'p_name', p_args ->> 'p_phone', coalesce(p_args ->> 'p_step', 'studying'), p_args ->> 'p_start')
    when 'team_ai_propose' then to_jsonb(team_ai_propose(null, null, p_args ->> 'p_kind', pid, p_args -> 'p_payload', p_args ->> 'p_title'))
    when 'team_ai_todo_add' then team_ai_todo_add((p_args ->> 'p_who')::uuid, pid, p_args ->> 'p_text', p_args ->> 'p_due', (p_args ->> 'p_remind')::boolean)
    when 'team_ai_answer' then team_ai_answer(p_args ->> 'p_ask', p_args ->> 'p_said', p_args ->> 'p_next', p_args -> 'p_changes')
    when 'team_ai_unsure' then team_ai_unsure(p_args ->> 'p_ask', p_args ->> 'p_next')
  end;
  if p_fn not in ('team_tracker', 'team_ai_do', 'team_ai_add', 'team_ai_propose', 'team_ai_todo_add', 'team_ai_answer', 'team_ai_unsure') then raise exception 'Not on a call' using errcode = '42501'; end if;
  perform set_config('request.jwt.claims', coalesce(was, ''), true), set_config('request.jwt.claim.sub', coalesce(was_sub, ''), true), set_config('athena.call', '', true);
  return res;
end; $$;

-- p: { provider_id, mem, pending (null clears it), cards (added), asks (follow-up questions, added), later (minutes from now), stop (their words) }
create or replace function public.team_ai_call_set(p_call uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c team_ai_calls; z text; lt timestamp;
begin
  select * into c from team_ai_calls where id = p_call for update;
  if c.id is null then return jsonb_build_object('no', 'gone'); end if;
  update team_ai_calls set provider_id = coalesce(provider_id, p ->> 'provider_id'), mem = coalesce(p -> 'mem', mem), pending = case when p ? 'pending' then nullif(p -> 'pending', 'null'::jsonb) else pending end,
         cards = cards || coalesce(p -> 'cards', '[]'::jsonb), asks = asks || array(select jsonb_array_elements_text(coalesce(p -> 'asks', '[]'::jsonb))) where id = p_call;
  if p ? 'stop' and c.leader_id is not null then
    if exists (select 1 from team_ai_call_prefs where team_id = c.team_id and leader_id = c.leader_id and is_on) then
      insert into team_ai_call_consents (team_id, leader_id, what, how, phone, words) select c.team_id, c.leader_id, 'off', 'said_stop', phone, left(coalesce(nullif(btrim(p ->> 'stop'), ''), 'Stop calling me'), 500) from team_ai_call_prefs where team_id = c.team_id and leader_id = c.leader_id;
      update team_ai_call_prefs set is_on = false, updated_at = now() where team_id = c.team_id and leader_id = c.leader_id;
    end if;
    update team_ai_calls set callback_at = null where id = p_call;
  end if;
  if p ? 'later' then
    if c.direction <> 'out' or c.kind = 'callback' then return jsonb_build_object('no', 'once'); end if;
    select coalesce((select tz from team_ai_prefs where team_id = c.team_id and leader_id = c.leader_id), 'America/Chicago') into z;
    lt := (now() + make_interval(mins => greatest(10, least(720, (p ->> 'later')::int)))) at time zone z;
    if lt::date <> c.day or extract(hour from lt) >= 21 or lt::time > time '20:45' then return jsonb_build_object('no', 'too_late'); end if;
    update team_ai_calls set callback_at = lt at time zone z where id = p_call;
    return jsonb_build_object('ok', true, 'at', to_char(lt, 'YYYY-MM-DD"T"HH24:MI'));
  end if;
  return jsonb_build_object('ok', true);
end; $$;

-- The end, once: the summary goes into the leader's chat. The price may come a moment later; it is always kept.
-- p: { outcome, secs, micros, transcript, post: { text, cards } }
create or replace function public.team_ai_call_done(p_call uuid, p jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare c team_ai_calls; first_ boolean;
begin
  select * into c from team_ai_calls where id = p_call for update;
  if c.id is null then return false; end if;
  first_ := c.status = 'live';
  update team_ai_calls set status = 'done', outcome = coalesce(outcome, p ->> 'outcome', 'failed'), secs = coalesce((p ->> 'secs')::int, secs), micros = coalesce((p ->> 'micros')::bigint, micros), ended_at = coalesce(ended_at, now()), pending = null,
         transcript = case when (select is_test from agent_teams where id = c.team_id) then coalesce(left(p ->> 'transcript', 20000), transcript) end where id = p_call;
  if first_ and c.team_id is not null and p ->> 'outcome' = 'answered' then
    if c.direction = 'out' then update team_ai_call_prefs set met_at = coalesce(met_at, now()) where team_id = c.team_id and leader_id = c.leader_id; end if;
    if p ? 'post' then perform team_ai_post(jsonb_build_object('team_id', c.team_id, 'leader_id', c.leader_id, 'text', p -> 'post' ->> 'text', 'cards', coalesce(p -> 'post' -> 'cards', '[]'::jsonb))); end if;
  end if;
  return first_;
end; $$;
create or replace function public.team_ai_line_set(p jsonb) returns jsonb
language sql security definer set search_path = public as $$
  update team_ai_line set number = coalesce(p ->> 'number', number), agent_id = coalesce(p ->> 'agent_id', agent_id), llm_id = coalesce(p ->> 'llm_id', llm_id), voice_id = coalesce(p ->> 'voice_id', voice_id), updated_at = now()
  returning to_jsonb(team_ai_line)
$$;

-- 6. Rights ---------------------------------------------------------------------------------------------------------------------
do $$
declare f text; mine text[] := array['team_ai_calls_home()', 'team_ai_calls_set(jsonb)', 'team_ai_calls_admin(jsonb, uuid)'];
  bot text[] := array['team_ai_call_due()', 'team_ai_call_facts(uuid, uuid)', 'team_ai_call_start(jsonb)', 'team_ai_call_in(text, text)', 'team_ai_call_get(uuid)', 'team_ai_call_as(uuid, text, jsonb)', 'team_ai_call_set(uuid, jsonb)', 'team_ai_call_done(uuid, jsonb)', 'team_ai_line_set(jsonb)'];
  none text[] := array['team_ai_cell(uuid)', 'team_ai_call_spent(uuid)', 'team_ai_call_words(uuid, text)', 'team_ai_on_call(uuid)', 'team_ai_call_block(uuid, uuid, boolean)', 'team_ai_mine(uuid, uuid)', 'team_ai_tag(uuid, uuid)'];
begin
  foreach f in array mine || bot || none loop execute format('revoke all on function public.%s from public, anon, authenticated', f); end loop;
  foreach f in array none loop execute format('revoke all on function public.%s from service_role', f); end loop;
  foreach f in array mine loop execute format('grant execute on function public.%s to authenticated', f); end loop;
  foreach f in array bot loop execute format('grant execute on function public.%s to service_role', f); end loop;
end $$;
