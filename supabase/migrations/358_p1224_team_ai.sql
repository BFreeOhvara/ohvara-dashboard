-- P1224 (Brayden, Dec 21) — Athena, the Team AI for Team Leaders. OFF for every team until an admin switches it on.
--   * WHO: Team Leaders of a house team, for that team only (team_ai_scope = team_tracker_scope + "is a leader of it").
--   * She has no rights of her own. A change runs as the leader who said it, through the Tracker's own functions
--     (team_tracker_change / _add / _rules), so nothing is possible here that the leader couldn't do by hand.
--   * Small changes save at once and can be undone (before/after kept in team_ai_actions). Taking someone off, a rule, or
--     more people than cfg.bulk_over in one message only ever makes a row that WAITS for the leader's tap. The database
--     refuses the rest, whatever the AI writes.
--   * The AI's own words, its cost and the check-ins are written by the service role only (supabase/functions/team-ai).
--   * A monthly cap per team (team_ai.cap_cents). Taps, Undo and check-ins cost nothing and work past the cap.

-- 1. Tables: no policies, no direct rights ----------------------------------------------------------------------------------
create table if not exists public.team_ai (
  team_id    uuid primary key references public.agent_teams(id) on delete cascade,
  is_on      boolean not null default false,
  cfg        jsonb not null default '{}'::jsonb,       -- only what differs from DEFAULT_CFG in lib/athena1224.js (her name too)
  cap_cents  int not null default 1000 check (cap_cents between 0 and 100000),
  updated_at timestamptz not null default now(), updated_by uuid references public.profiles(id) on delete set null
);
create table if not exists public.team_ai_prefs (
  team_id    uuid not null references public.agent_teams(id) on delete cascade,
  leader_id  uuid not null references public.profiles(id) on delete cascade,
  prefs      jsonb not null default '{}'::jsonb,       -- hour, quiet_from, quiet_to, days, on
  tz         text not null default 'America/Chicago',
  checked_on date, wrapped_on date,
  primary key (team_id, leader_id)
);
create table if not exists public.team_ai_messages (
  id        uuid primary key default gen_random_uuid(),
  team_id   uuid not null references public.agent_teams(id) on delete cascade,
  leader_id uuid not null references public.profiles(id) on delete cascade,
  role      text not null check (role in ('you', 'athena')),
  text      text not null default '' check (char_length(text) <= 4000),
  cards     jsonb not null default '[]'::jsonb,
  at        timestamptz not null default clock_timestamp()
);
create index if not exists team_ai_messages_mine on public.team_ai_messages (team_id, leader_id, at desc);
create table if not exists public.team_ai_asks (
  team_id   uuid not null references public.agent_teams(id) on delete cascade,
  ask_key   text not null check (char_length(ask_key) <= 200),
  for_id    uuid references public.profiles(id) on delete set null,
  person_id uuid references public.team_people(id) on delete cascade,
  ask       jsonb not null,
  status    text not null default 'open' check (status in ('open', 'answered', 'snoozed', 'unconfirmed', 'closed')),
  times     int not null default 1, asked_on date not null, next_on date,
  said      text, said_by uuid references public.profiles(id) on delete set null, said_at timestamptz,
  primary key (team_id, ask_key)
);
create index if not exists team_ai_asks_person on public.team_ai_asks (person_id);
create table if not exists public.team_ai_actions (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.agent_teams(id) on delete cascade,
  leader_id  uuid references public.profiles(id) on delete set null,
  message_id uuid references public.team_ai_messages(id) on delete set null,
  ask_key    text,
  person_id  uuid references public.team_people(id) on delete set null,
  kind       text not null check (kind in ('change', 'add', 'rule')),
  status     text not null default 'done' check (status in ('waiting', 'done', 'undone', 'no')),
  title      text, payload jsonb not null default '{}'::jsonb,
  before     jsonb, after jsonb,
  at         timestamptz not null default now(), settled_at timestamptz
);
create index if not exists team_ai_actions_message on public.team_ai_actions (message_id);
create table if not exists public.team_ai_todos (
  id        uuid primary key default gen_random_uuid(),
  team_id   uuid not null references public.agent_teams(id) on delete cascade,
  who       uuid not null references public.profiles(id) on delete cascade,
  by_id     uuid references public.profiles(id) on delete set null,
  person_id uuid references public.team_people(id) on delete set null,
  text      text not null check (char_length(text) between 1 and 300),
  due       text check (due ~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$'),   -- on that leader's own clock
  remind    boolean not null default false, pinged_at timestamptz,
  done_at   timestamptz, created_at timestamptz not null default now()
);
create index if not exists team_ai_todos_who on public.team_ai_todos (team_id, who) where done_at is null;
create table if not exists public.team_ai_usage (
  id        bigserial primary key,
  team_id   uuid not null references public.agent_teams(id) on delete cascade,
  leader_id uuid references public.profiles(id) on delete set null,
  at        timestamptz not null default now(),
  model     text not null, tokens jsonb not null default '{}'::jsonb,
  micros    bigint not null check (micros >= 0)          -- millionths of a dollar
);
create index if not exists team_ai_usage_team on public.team_ai_usage (team_id, at);
do $$
declare t text;
begin
  foreach t in array array['team_ai', 'team_ai_prefs', 'team_ai_messages', 'team_ai_asks', 'team_ai_actions', 'team_ai_todos', 'team_ai_usage'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.team_ai_usage_id_seq from public, anon, authenticated;

insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select v.type, array['agent'], v.label, false, null, true, true, false, true, coalesce((select max(sort) from public.notification_types), 0) + v.n, true
  from (values ('team_ai', 'Athena’s check-ins', 1), ('team_ai_todo', 'Reminders you asked Athena for', 2)) v(type, label, n)
 where not exists (select 1 from public.notification_types t where t.type = v.type);

-- 2. Helpers (nobody runs these directly) -----------------------------------------------------------------------------------
create or replace function public.team_ai_scope(p_on boolean default true) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := team_recruit_team();
begin
  if auth.uid() is null or tid is null or not exists (select 1 from team_leaders(tid) l where l = auth.uid()) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if p_on and not coalesce((select is_on from team_ai where team_id = tid), false) then raise exception 'This isn''t on for your team yet' using errcode = 'P0001'; end if;
  return tid;
end; $$;
create or replace function public.team_ai_name(p_team uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(btrim(cfg ->> 'name'), '') from team_ai where team_id = p_team), 'Athena')
$$;
create or replace function public.team_ai_spent(p_team uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(micros), 0)::bigint from team_ai_usage
   where team_id = p_team and at >= (date_trunc('month', now() at time zone 'America/Chicago')) at time zone 'America/Chicago'
$$;
create or replace function public.team_ai_person(p_team uuid, p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select x from jsonb_array_elements(team_people_json(p_team)) x where x ->> 'id' = p_id::text
$$;
-- What Undo puts back, and what it checks first.
create or replace function public.team_ai_snap(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'p', jsonb_build_object('step', p.step, 'step_at', p.step_at, 'step_dates', p.step_dates, 'dates', p.dates, 'done', p.done, 'carriers', p.carriers,
           'training', to_jsonb(p.training), 'course_pct', p.course_pct, 'blocker', p.blocker, 'handler', p.handler, 'check_at', p.check_at, 'out', p.out, 'out_at', p.out_at),
    'c', jsonb_build_object('confirmed_at', p.confirmed_at, 'confirmed_by', p.confirmed_by),
    'a', case when a.id is not null then jsonb_build_object('id', a.id, 'stage', a.stage, 'stage_at', a.stage_at, 'assigned_to', a.assigned_to) end)
    from team_people p left join team_applications a on a.id = p.application_id and a.stage <> 'not_fit' where p.id = p_id
$$;
-- Lines this leader just wrote in the person's history say it came through her.
create or replace function public.team_ai_tag(p_team uuid, p_person uuid) returns void
language plpgsql security definer set search_path = public as $$
declare who text; tag text;
begin
  select full_name into who from profiles where id = auth.uid();
  tag := who || ' (told ' || team_ai_name(p_team) || ')';
  update team_people_log set by_name = tag where person_id = p_person and at = now() and by_id = auth.uid() and by_name = who;
  update team_application_log l set by_name = tag from team_people p where p.id = p_person and l.application_id = p.application_id and l.at = now() and l.by_id = auth.uid() and l.by_name = who;
end; $$;

-- Several changes to one person, as this leader. → the action's id. p_out: only a confirm tap may take someone off.
create or replace function public.team_ai_apply(p_team uuid, p_person uuid, p_changes jsonb, p_msg uuid, p_ask text, p_out boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare c jsonb; b jsonb; aid uuid; nm text; st text; p team_people;
begin
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 12 then raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  select * into p from team_people where id = p_person and team_id = p_team for update;
  if p.id is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  b := team_ai_snap(p_person);
  for c in select * from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(c) <> 'object' or exists (select 1 from jsonb_object_keys(c) k where k not in
         ('done', 'date', 'undo', 'result', 'step', 'course_pct', 'blocker', 'handler', 'handler_name', 'check_at', 'out', 'train', 'came', 'note', 'confirm', 'carrier')) then
      raise exception 'Nothing to change' using errcode = 'P0001';
    end if;
    if c ? 'out' and not coalesce(p_out, false) then raise exception 'Taking someone off needs your tap' using errcode = 'P0001'; end if;
    if c ? 'carrier' then
      nm := btrim(coalesce(c -> 'carrier' ->> 'name', '')); st := coalesce(c -> 'carrier' ->> 'status', '');
      if char_length(nm) not between 2 and 40 or st not in ('Completed', 'Partial', 'Sent to Carrier', 'Sent to Producer', 'Rejected', 'Not Started') then raise exception 'Which carrier, and is it Completed, Partial, Sent or Rejected?' using errcode = 'P0001'; end if;
      perform team_tracker_change(p_person, jsonb_build_object('note', nm || ': ' || st));
      update team_people set carriers = coalesce((select jsonb_agg(x) from jsonb_array_elements(carriers) x where x ->> 'name' <> nm), '[]'::jsonb)
                                        || jsonb_build_object('name', nm, 'status', st, 'at', to_char(now() at time zone 'America/Chicago', 'YYYY-MM-DD')) where id = p_person;
    else perform team_tracker_change(p_person, c - 'handler_name'); end if;
  end loop;
  perform team_ai_tag(p_team, p_person);
  insert into team_ai_actions (team_id, leader_id, message_id, ask_key, person_id, kind, payload, before, after)
  values (p_team, auth.uid(), p_msg, p_ask, p_person, 'change', jsonb_build_object('changes', p_changes), b, team_ai_snap(p_person)) returning id into aid;
  return aid;
end; $$;
-- The message a change belongs to: this leader's own, just now.
create or replace function public.team_ai_mine(p_team uuid, p_msg uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from team_ai_messages where id = p_msg and team_id = p_team and leader_id = auth.uid() and role = 'you' and at > now() - interval '10 minutes') then
    raise exception 'Say that again' using errcode = 'P0001';
  end if;
end; $$;

-- 3. What her sheet shows this leader. Light on purpose: every page a leader opens reads it. ----------------------------------
create or replace function public.team_ai_home(p_tz text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := team_recruit_team(); t team_ai; pr team_ai_prefs; msgs jsonb; lead boolean;
begin
  if me is null or (tid is null and not is_admin()) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  tid := coalesce(tid, agent_team_ours());
  select * into t from team_ai where team_id = tid;
  lead := exists (select 1 from team_leaders(tid) l where l = me);
  if not coalesce(t.is_on, false) or not lead then
    return jsonb_build_object('on', false, 'is_on', coalesce(t.is_on, false), 'admin', is_admin(), 'name', team_ai_name(tid), 'cap', coalesce(t.cap_cents, 1000), 'spent', round(team_ai_spent(tid) / 10000.0, 1));
  end if;
  if p_tz is not null then
    begin perform now() at time zone p_tz; exception when others then p_tz := null; end;
  end if;
  insert into team_ai_prefs (team_id, leader_id, tz) values (tid, me, coalesce(p_tz, 'America/Chicago'))
  on conflict (team_id, leader_id) do update set tz = coalesce(p_tz, team_ai_prefs.tz) returning * into pr;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'text', m.text, 'cards', m.cards, 'at', m.at) order by m.at), '[]'::jsonb) into msgs
    from (select * from team_ai_messages where team_id = tid and leader_id = me and at > now() - interval '30 days' order by at desc limit 40) m;
  return jsonb_build_object('on', true, 'is_on', true, 'admin', is_admin(), 'cfg', t.cfg, 'prefs', pr.prefs, 'tz', pr.tz, 'day', to_char(now() at time zone pr.tz, 'YYYY-MM-DD'), 'me', me, 'team_id', tid,
    'team', (select name from agent_teams where id = tid),
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name) from profiles p where p.id in (select team_leaders(tid))), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'phone', p.phone) order by p.name) from team_people p where p.team_id = tid and p.out is null), '[]'::jsonb),
    'messages', msgs,
    'asks', coalesce((select jsonb_object_agg(k.ask_key, k.ask || jsonb_build_object('id', k.ask_key, 'status', k.status, 'said', k.said, 'next', k.next_on)) from team_ai_asks k
                       where k.team_id = tid and k.ask_key in (select c ->> 'ask_id' from jsonb_array_elements(msgs) m, jsonb_array_elements(m -> 'cards') c where c ->> 'type' = 'ask')), '{}'::jsonb),
    'actions', coalesce((select jsonb_object_agg(a.id, a.status) from team_ai_actions a
                       where a.team_id = tid and a.id::text in (select c ->> 'action_id' from jsonb_array_elements(msgs) m, jsonb_array_elements(m -> 'cards') c where c ? 'action_id')), '{}'::jsonb),
    'todos', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'who', d.who, 'by', d.by_id, 'person_id', d.person_id, 'text', d.text, 'due', d.due, 'remind', d.remind, 'done', d.done_at is not null) order by d.done_at nulls first, d.due nulls last, d.created_at)
                         from team_ai_todos d where d.team_id = tid and (d.who = me or d.by_id = me) and (d.done_at is null or d.done_at > now() - interval '2 days')), '[]'::jsonb),
    'unconfirmed', coalesce((select jsonb_object_agg(x.person_id, true) from (select distinct person_id from team_ai_asks where team_id = tid and status = 'unconfirmed' and person_id is not null) x), '{}'::jsonb),
    'cap', t.cap_cents, 'spent', round(team_ai_spent(tid) / 10000.0, 1));
end; $$;

-- 4. The leader says something. Refused past the month's cap (or a runaway day), before any money is spent. --------------------
create or replace function public.team_ai_say(p_text text, p_tz text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); me uuid := auth.uid(); t text := btrim(coalesce(p_text, '')); mid uuid; hist jsonb; cap int;
begin
  if char_length(t) not between 1 and 2000 then raise exception 'Keep it under 2,000 characters' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_ai:' || me));
  select cap_cents into cap from team_ai where team_id = tid;
  if team_ai_spent(tid) >= cap::bigint * 10000 then raise exception '% has hit your team''s limit for this month. The Tracker and the check-in buttons still work.', team_ai_name(tid) using errcode = 'P0001', hint = 'cap'; end if;
  if (select count(*) from team_ai_messages where leader_id = me and role = 'you' and at > now() - interval '1 day') >= 200 then raise exception 'That''s 200 messages in a day. Try again tomorrow' using errcode = 'P0001'; end if;
  if p_tz is not null then
    begin perform now() at time zone p_tz; update team_ai_prefs set tz = p_tz where team_id = tid and leader_id = me; exception when others then null; end;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('role', m.role, 'text', m.text, 'cards', m.cards) order by m.at), '[]'::jsonb) into hist
    from (select * from team_ai_messages where team_id = tid and leader_id = me and at > now() - interval '12 hours' order by at desc limit 10) m;
  insert into team_ai_messages (team_id, leader_id, role, text) values (tid, me, 'you', t) returning id into mid;
  return jsonb_build_object('id', mid, 'history', hist, 'team_id', tid, 'team', (select name from agent_teams where id = tid),
    'owner', (select leader_id from agent_teams where id = tid), 'cfg', (select cfg from team_ai where team_id = tid),
    'tz', coalesce((select tz from team_ai_prefs where team_id = tid and leader_id = me), 'America/Chicago'),
    'asks', coalesce((select jsonb_agg(k.ask || jsonb_build_object('id', k.ask_key, 'status', k.status) order by k.asked_on desc, (k.ask ->> 'urgent')::int) from team_ai_asks k
                       where k.team_id = tid and k.for_id = me and k.status in ('open', 'unconfirmed')), '[]'::jsonb));
end; $$;

-- 5. What her tools do ------------------------------------------------------------------------------------------------------
create or replace function public.team_ai_do(p_msg uuid, p_person uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); aid uuid; lim int;
begin
  perform team_ai_mine(tid, p_msg);
  perform pg_advisory_xact_lock(hashtext('team_ai_do:' || p_msg));
  select coalesce((cfg ->> 'bulk_over')::int, 5) into lim from team_ai where team_id = tid;
  if (select count(distinct person_id) from team_ai_actions where message_id = p_msg and status = 'done' and person_id <> p_person) >= lim then
    raise exception 'That many people at once needs your tap' using errcode = 'P0001', hint = 'bulk';
  end if;
  aid := team_ai_apply(tid, p_person, p_changes, p_msg, null, false);
  return jsonb_build_object('id', aid, 'after', team_ai_person(tid, p_person));
end; $$;

create or replace function public.team_ai_add(p_msg uuid, p_name text, p_phone text default null, p_step text default 'studying', p_start text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); r jsonb; pid uuid; aid uuid; was jsonb; lim int;
begin
  perform team_ai_mine(tid, p_msg);
  perform pg_advisory_xact_lock(hashtext('team_ai_do:' || p_msg));
  select coalesce((cfg ->> 'bulk_over')::int, 5) into lim from team_ai where team_id = tid;
  if (select count(distinct person_id) from team_ai_actions where message_id = p_msg and status = 'done') >= lim then
    raise exception 'Add them a few at a time: % in one message', lim using errcode = 'P0001', hint = 'bulk';
  end if;
  -- someone who left and comes back: Undo puts them back to "left"
  select team_ai_snap(x.id) into was from team_people x where x.team_id = tid and x.out is not null and (team_name_key(x.name) = team_name_key(p_name) or sms_e164(x.phone) = sms_e164(p_phone)) limit 1;
  r := team_tracker_add(p_name, p_phone, p_step);
  pid := (r ->> 'id')::uuid;
  if p_start is not null then update team_people set dates = dates || jsonb_build_object('course_start', team_tracker_day(p_start)) where id = pid; end if;
  perform team_ai_tag(tid, pid);
  insert into team_ai_actions (team_id, leader_id, message_id, person_id, kind, payload, before, after)
  values (tid, auth.uid(), p_msg, pid, 'add', jsonb_build_object('name', left(p_name, 120)), case when (r ->> 'back')::boolean then was end, team_ai_snap(pid)) returning id into aid;
  return jsonb_build_object('id', aid, 'person', team_ai_person(tid, pid));
end; $$;

-- Waits for a tap. Nothing changes here.
create or replace function public.team_ai_propose(p_msg uuid, p_ask text, p_kind text, p_person uuid, p_payload jsonb, p_title text) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); aid uuid;
begin
  if p_msg is not null then perform team_ai_mine(tid, p_msg);
  elsif not exists (select 1 from team_ai_asks where team_id = tid and ask_key = p_ask and person_id = p_person) then raise exception 'Say that again' using errcode = 'P0001'; end if;
  if p_kind = 'change' then
    if not exists (select 1 from team_people where id = p_person and team_id = tid) or jsonb_typeof(p_payload -> 'changes') is distinct from 'array' then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  elsif p_kind = 'rule' then
    if jsonb_typeof(p_payload -> 'rules') is distinct from 'object' or p_payload -> 'rules' ? 'discord_daily' then raise exception 'That isn''t a rule you can change here' using errcode = 'P0001'; end if;
  else raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  insert into team_ai_actions (team_id, leader_id, message_id, ask_key, person_id, kind, status, title, payload)
  values (tid, auth.uid(), p_msg, p_ask, p_person, p_kind, 'waiting', left(p_title, 200), p_payload) returning id into aid;
  return aid;
end; $$;

create or replace function public.team_ai_confirm(p_action uuid, p_yes boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); a team_ai_actions; b jsonb; x uuid;
begin
  select * into a from team_ai_actions where id = p_action and team_id = tid and leader_id = auth.uid() for update;
  if a.id is null or a.status <> 'waiting' then raise exception 'That one is already settled' using errcode = 'P0001'; end if;
  if p_yes is not true then update team_ai_actions set status = 'no', settled_at = now() where id = a.id; return jsonb_build_object('ok', true); end if;
  if a.kind = 'rule' then
    perform team_tracker_rules(a.payload -> 'rules');
    update team_ai_actions set status = 'done', settled_at = now() where id = a.id;
  else
    if exists (select 1 from team_people where id = a.person_id and out is not null) then raise exception 'They''re already off the Tracker' using errcode = 'P0001'; end if;
    b := team_ai_snap(a.person_id);
    x := team_ai_apply(tid, a.person_id, a.payload -> 'changes', a.message_id, a.ask_key, true);
    delete from team_ai_actions where id = x;                       -- one record: the one that was waiting
    update team_ai_actions set status = 'done', settled_at = now(), before = b, after = team_ai_snap(a.person_id) where id = a.id;
  end if;
  return jsonb_build_object('ok', true);
end; $$;

-- Puts back exactly what was there. Refused when someone has changed the same thing since (nobody's work is overwritten).
create or replace function public.team_ai_undo(p_action uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); a team_ai_actions; cur jsonb; p team_people; who text; tag text; k text; v jsonb; r jsonb;
begin
  select * into a from team_ai_actions where id = p_action and team_id = tid and leader_id = auth.uid() for update;
  if a.id is null or a.status <> 'done' then raise exception 'That can''t be undone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = auth.uid();
  tag := who || ' (told ' || team_ai_name(tid) || ')';
  if a.kind = 'rule' then
    select rules into r from team_tracker_settings where team_id = tid for update;
    for k, v in select * from jsonb_each(a.payload -> 'rules') loop
      if r -> k is distinct from v then raise exception 'That rule was changed again since. Set it in the Tracker''s settings' using errcode = 'P0001'; end if;
    end loop;
    perform team_tracker_rules(a.payload -> 'before');
  else
    select * into p from team_people where id = a.person_id and team_id = tid for update;
    if p.id is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
    cur := team_ai_snap(p.id);
    if cur -> 'p' is distinct from a.after -> 'p' or cur -> 'a' is distinct from a.after -> 'a' then
      raise exception '% has changed since. Fix it on the Tracker', p.name using errcode = 'P0001', hint = 'changed';
    end if;
    if a.before is null then
      update team_people set out = 'left', out_at = now(), updated_at = now() where id = p.id;
      perform team_people_say(p.id, auth.uid(), tag, 'step', 'Added by mistake, taken back off');
    else
      update team_people t set step = b.step, step_at = b.step_at, step_dates = b.step_dates, dates = b.dates, done = b.done, carriers = b.carriers, training = b.training, course_pct = b.course_pct,
             blocker = b.blocker, handler = b.handler, check_at = b.check_at, out = b.out, out_at = b.out_at,
             confirmed_at = (a.before -> 'c' ->> 'confirmed_at')::timestamptz, confirmed_by = a.before -> 'c' ->> 'confirmed_by', updated_at = now()
        from jsonb_populate_record(null::team_people, a.before -> 'p') b where t.id = p.id;
      -- their Recruiting card goes back with them
      if a.before -> 'a' is not null and jsonb_typeof(a.before -> 'a') = 'object' and a.before -> 'a' is distinct from a.after -> 'a' then
        update team_applications set stage = a.before -> 'a' ->> 'stage', stage_at = (a.before -> 'a' ->> 'stage_at')::timestamptz, assigned_to = (a.before -> 'a' ->> 'assigned_to')::uuid
         where id = (a.before -> 'a' ->> 'id')::uuid;
        if a.before -> 'a' ->> 'stage' is distinct from a.after -> 'a' ->> 'stage' then
          insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage) values ((a.before -> 'a' ->> 'id')::uuid, auth.uid(), tag, 'stage', a.after -> 'a' ->> 'stage', a.before -> 'a' ->> 'stage');
        end if;
      end if;
      perform team_people_say(p.id, auth.uid(), tag, 'note', 'Undone: put back how it was');
    end if;
  end if;
  update team_ai_actions set status = 'undone', settled_at = now() where id = a.id;
  -- the question that led to it can be asked again
  if a.ask_key is not null then update team_ai_asks set status = 'open', said = null, said_by = null, said_at = null, next_on = null where team_id = tid and ask_key = a.ask_key and status = 'answered'; end if;
  return jsonb_build_object('ok', true);
end; $$;

-- A check-in question answered with a tap (or in words). p_changes: [{ person_id, changes }].
create or replace function public.team_ai_answer(p_ask text, p_said text, p_next text, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); q team_ai_asks; x jsonb; aid uuid; res jsonb := '[]'::jsonb; pid uuid;
begin
  select * into q from team_ai_asks where team_id = tid and ask_key = p_ask for update;
  if q.ask_key is null or q.status not in ('open', 'unconfirmed') then raise exception 'That one is already answered' using errcode = 'P0001'; end if;
  if jsonb_typeof(coalesce(p_changes, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_changes, '[]'::jsonb)) > 80 then raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) loop
    pid := (x ->> 'person_id')::uuid;
    if q.person_id is not null and pid <> q.person_id then raise exception 'That person is gone' using errcode = 'P0001'; end if;
    aid := team_ai_apply(tid, pid, x -> 'changes', null, p_ask, false);
    res := res || jsonb_build_object('id', aid, 'person_id', pid);
  end loop;
  update team_ai_asks set status = case when p_next is not null then 'snoozed' else 'answered' end, next_on = team_tracker_day(coalesce(p_next, '2000-01-01'))::date,
         said = left(p_said, 300), said_by = auth.uid(), said_at = now(), times = 0 where team_id = tid and ask_key = p_ask;
  update team_ai_asks set next_on = null where team_id = tid and ask_key = p_ask and p_next is null;
  return res;
end; $$;

create or replace function public.team_ai_todo_add(p_who uuid, p_person uuid, p_text text, p_due text, p_remind boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); d team_ai_todos;
begin
  if p_who is null or not exists (select 1 from team_leaders(tid) l where l = p_who) then raise exception 'To-dos are for Team Leaders' using errcode = 'P0001'; end if;
  if p_person is not null and not exists (select 1 from team_people where id = p_person and team_id = tid) then p_person := null; end if;
  if (select count(*) from team_ai_todos where team_id = tid and by_id = auth.uid() and done_at is null) >= 200 then raise exception 'Finish a few to-dos first' using errcode = 'P0001'; end if;
  insert into team_ai_todos (team_id, who, by_id, person_id, text, due, remind)
  values (tid, p_who, auth.uid(), p_person, left(btrim(p_text), 300), case when p_due is not null then team_tracker_day(p_due, true) end, coalesce(p_remind, false) and p_due is not null) returning * into d;
  return jsonb_build_object('id', d.id, 'text', d.text, 'due', d.due);
end; $$;
create or replace function public.team_ai_todo_done(p_id uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope();
begin
  update team_ai_todos set done_at = case when p_on is true then now() end where id = p_id and team_id = tid and (who = auth.uid() or by_id = auth.uid());
  if not found then raise exception 'That to-do is gone' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end; $$;

create or replace function public.team_ai_prefs_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); k text; v jsonb; r jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Nothing to save' using errcode = 'P0001'; end if;
  insert into team_ai_prefs (team_id, leader_id) values (tid, auth.uid()) on conflict do nothing;
  select prefs into r from team_ai_prefs where team_id = tid and leader_id = auth.uid() for update;
  for k, v in select * from jsonb_each(p) loop
    if k in ('hour', 'quiet_from', 'quiet_to') then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 23 or (v #>> '{}')::numeric % 1 <> 0 then raise exception 'Pick a time' using errcode = 'P0001'; end if;
    elsif k = 'days' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 7 or exists (select 1 from jsonb_array_elements(v) x where x #>> '{}' !~ '^[0-6]$') then raise exception 'Pick the days' using errcode = 'P0001'; end if;
    elsif k = 'on' then if jsonb_typeof(v) <> 'boolean' then raise exception 'On or off' using errcode = 'P0001'; end if;
    else continue; end if;
    r := r || jsonb_build_object(k, v);
  end loop;
  update team_ai_prefs set prefs = r where team_id = tid and leader_id = auth.uid();
  return jsonb_build_object('ok', true);
end; $$;

-- 6. Admins: on or off, the monthly cap, her name and the check-in timings -----------------------------------------------------
create or replace function public.team_ai_settings(p jsonb, p_team uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := coalesce(p_team, agent_team_ours()); k text; v jsonb; r jsonb;
begin
  if auth.uid() is null or not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if not exists (select 1 from agent_teams where id = tid) or jsonb_typeof(p) is distinct from 'object' then raise exception 'No team yet' using errcode = 'P0001'; end if;
  insert into team_ai (team_id) values (tid) on conflict do nothing;
  select cfg into r from team_ai where team_id = tid for update;
  for k, v in select * from jsonb_each(coalesce(p -> 'cfg', '{}'::jsonb)) loop
    if k = 'name' then
      if jsonb_typeof(v) <> 'string' or char_length(btrim(v #>> '{}')) not between 2 and 20 then raise exception 'A name is 2 to 20 letters' using errcode = 'P0001'; end if;
    elsif k = 'training_days' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 7 or exists (select 1 from jsonb_array_elements(v) x where x #>> '{}' !~ '^[0-6]$') then raise exception 'Pick the days' using errcode = 'P0001'; end if;
    elsif k in ('max', 'bulk_over', 'start_day', 'week_day', 'warn_day', 'exam_after_hours', 'exam_no_time_hour', 'npn_every', 'blocker_every', 'carrier_every', 'stale', 'again', 'training_hour', 'orientation_from', 'wrap_day', 'wrap_hour') then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 60 or (v #>> '{}')::numeric % 1 <> 0 then raise exception 'Use whole numbers' using errcode = 'P0001'; end if;
    else continue; end if;
    r := r || jsonb_build_object(k, v);
  end loop;
  update team_ai set cfg = r, is_on = coalesce((p ->> 'on')::boolean, is_on), cap_cents = coalesce((p ->> 'cap')::int, cap_cents), updated_at = now(), updated_by = auth.uid() where team_id = tid;
  return jsonb_build_object('ok', true);
end; $$;

-- 7. Service role only: her words, the cost, and the check-ins ------------------------------------------------------------------
-- p: { team_id, leader_id, text, cards, asks: [{ key, ask }], usage: { model, tokens, micros }, checked, wrapped (days), notify: { type, title, detail, key } }
create or replace function public.team_ai_post(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid := (p ->> 'team_id')::uuid; lid uuid := (p ->> 'leader_id')::uuid; mid uuid; x jsonb; d date;
begin
  if not exists (select 1 from team_leaders(tid) l where l = lid) then return null; end if;
  if p ? 'usage' then
    insert into team_ai_usage (team_id, leader_id, model, tokens, micros) values (tid, lid, p -> 'usage' ->> 'model', coalesce(p -> 'usage' -> 'tokens', '{}'::jsonb), (p -> 'usage' ->> 'micros')::bigint);
  end if;
  insert into team_ai_prefs (team_id, leader_id) values (tid, lid) on conflict do nothing;
  -- one check-in and one wrap-up a day, even if two runs overlap
  if p ? 'checked' then update team_ai_prefs set checked_on = (p ->> 'checked')::date where team_id = tid and leader_id = lid and checked_on is distinct from (p ->> 'checked')::date; if not found then return null; end if; end if;
  if p ? 'wrapped' then update team_ai_prefs set wrapped_on = (p ->> 'wrapped')::date where team_id = tid and leader_id = lid and wrapped_on is distinct from (p ->> 'wrapped')::date; if not found then return null; end if; end if;
  select (now() at time zone tz)::date into d from team_ai_prefs where team_id = tid and leader_id = lid;
  for x in select * from jsonb_array_elements(coalesce(p -> 'asks', '[]'::jsonb)) loop
    insert into team_ai_asks (team_id, ask_key, for_id, person_id, ask, asked_on) values (tid, x ->> 'key', lid, (x -> 'ask' ->> 'person_id')::uuid, x -> 'ask', d)
    on conflict (team_id, ask_key) do update set status = 'open', times = case when team_ai_asks.status = 'open' then team_ai_asks.times + 1 else 1 end, ask = excluded.ask, for_id = excluded.for_id,
      asked_on = excluded.asked_on, next_on = null, said = null, said_by = null, said_at = null;
  end loop;
  if coalesce(p ->> 'text', '') = '' and jsonb_array_length(coalesce(p -> 'cards', '[]'::jsonb)) = 0 then return null; end if;
  insert into team_ai_messages (team_id, leader_id, role, text, cards) values (tid, lid, 'athena', left(coalesce(p ->> 'text', ''), 4000), coalesce(p -> 'cards', '[]'::jsonb)) returning id into mid;
  if p ? 'notify' then
    perform notify(lid, coalesce(p -> 'notify' ->> 'type', 'team_ai'), left(p -> 'notify' ->> 'title', 120), left(p -> 'notify' ->> 'detail', 300), '/agent/team?tab=tracker&athena=1', true,
                   'team_ai:' || (p -> 'notify' ->> 'key'), '{}'::jsonb);
  end if;
  return mid;
end; $$;

create or replace function public.team_ai_ask_set(p_team uuid, p_keys text[], p_status text) returns void
language sql security definer set search_path = public as $$
  update team_ai_asks set status = p_status where team_id = p_team and ask_key = any(p_keys) and status in ('open', 'unconfirmed', 'snoozed') and p_status in ('closed', 'unconfirmed')
$$;
create or replace function public.team_ai_todo_pinged(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update team_ai_todos set pinged_at = now() where id = p_id and pinged_at is null and done_at is null;
  return found;
end; $$;

-- Everything the ten-minute run needs, for the teams she's on for. No phone, email, NPN or notes.
create or replace function public.team_ai_tick_data() returns jsonb
language plpgsql security definer set search_path = public as $$
declare t record; res jsonb := '[]'::jsonb; wk timestamptz := (date_trunc('week', now() at time zone 'America/Chicago')) at time zone 'America/Chicago';
begin
  for t in select a.*, g.name team, g.leader_id owner from team_ai a join agent_teams g on g.id = a.team_id where a.is_on and coalesce(g.active, true) loop
    perform team_people_sync(t.team_id);
    res := res || jsonb_build_object('team_id', t.team_id, 'team', t.team, 'owner', t.owner, 'cfg', t.cfg,
      'rules', coalesce((select rules from team_tracker_settings where team_id = t.team_id), '{}'::jsonb),
      'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'prefs', coalesce(f.prefs, '{}'::jsonb), 'tz', coalesce(f.tz, 'America/Chicago'), 'checked_on', f.checked_on, 'wrapped_on', f.wrapped_on))
                             from profiles p left join team_ai_prefs f on f.leader_id = p.id and f.team_id = t.team_id where p.id in (select team_leaders(t.team_id))), '[]'::jsonb),
      'people', (select coalesce(jsonb_agg(x - 'phone' - 'email' - 'npn' - 'log' || jsonb_build_object('npn', case when x ->> 'npn' is not null then 'yes' end)), '[]'::jsonb) from jsonb_array_elements(team_people_json(t.team_id)) x),
      'asks', coalesce((select jsonb_agg(jsonb_build_object('key', k.ask_key, 'for_id', k.for_id, 'person_id', k.person_id, 'ask', k.ask, 'status', k.status, 'times', k.times, 'asked_on', k.asked_on, 'next', k.next_on))
                          from team_ai_asks k where k.team_id = t.team_id and (k.status <> 'closed' or k.asked_on > current_date - 60)), '[]'::jsonb),
      'todos', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'who', d.who, 'text', d.text, 'due', d.due)) from team_ai_todos d
                          where d.team_id = t.team_id and d.remind and d.due is not null and d.pinged_at is null and d.done_at is null), '[]'::jsonb),
      'weeks', (select jsonb_build_object('this', coalesce(sum(s.ap) filter (where s.at >= wk), 0), 'last', coalesce(sum(s.ap) filter (where s.at < wk and s.at >= wk - interval '7 days'), 0))
                  from (select at, ap from team_sales_all(t.team_id) union all select at, ap from team_sender_deals(t.team_id)) s));
  end loop;
  return res;
end; $$;

-- Every ten minutes, and only when she's on for some team.
create or replace function public.team_ai_kick() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from team_ai where is_on) then return false; end if;
  perform public.fulfillment_cron_post('team-ai', jsonb_build_object('action', 'tick'));
  return true;
exception when others then raise warning 'team_ai_kick: %', sqlerrm; return false;
end; $$;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'team-ai-tick';
    perform cron.schedule('team-ai-tick', '*/10 * * * *', 'select public.team_ai_kick()');
  end if;
exception when others then raise warning 'team-ai schedule: %', sqlerrm;
end $$;

-- 8. Rights ---------------------------------------------------------------------------------------------------------------------
do $$
declare f text; mine text[] := array['team_ai_home(text)', 'team_ai_say(text, text)', 'team_ai_do(uuid, uuid, jsonb)', 'team_ai_add(uuid, text, text, text, text)', 'team_ai_propose(uuid, text, text, uuid, jsonb, text)',
  'team_ai_confirm(uuid, boolean)', 'team_ai_undo(uuid)', 'team_ai_answer(text, text, text, jsonb)', 'team_ai_todo_add(uuid, uuid, text, text, boolean)', 'team_ai_todo_done(uuid, boolean)',
  'team_ai_prefs_set(jsonb)', 'team_ai_settings(jsonb, uuid)'];
  bot text[] := array['team_ai_post(jsonb)', 'team_ai_ask_set(uuid, text[], text)', 'team_ai_todo_pinged(uuid)', 'team_ai_tick_data()'];
  none text[] := array['team_ai_scope(boolean)', 'team_ai_name(uuid)', 'team_ai_spent(uuid)', 'team_ai_person(uuid, uuid)', 'team_ai_snap(uuid)', 'team_ai_tag(uuid, uuid)',
  'team_ai_apply(uuid, uuid, jsonb, uuid, text, boolean)', 'team_ai_mine(uuid, uuid)', 'team_ai_kick()'];
begin
  foreach f in array mine || bot || none loop execute format('revoke all on function public.%s from public, anon, authenticated', f); end loop;
  foreach f in array mine loop execute format('grant execute on function public.%s to authenticated', f); end loop;
  foreach f in array bot loop execute format('grant execute on function public.%s to service_role', f); end loop;
end $$;
