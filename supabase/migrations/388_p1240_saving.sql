-- P1240 (Quincy's idea, Brayden Dec 23) — Policies that need saving. Eterna's policies come in at the P1237 door; the agent hears
-- first, their leader after 3 days, and on day 6 the leader picks who works it. Add-only. OFF for every team but the test team.
--   * Its own list (save_policies), never the policies table: nothing here can start billing, a VA step or a text by itself.
--   * A client is a first name and one letter. No Social Security, bank, birth date or health: the door refuses those.
--   * Where our VAs already call a client (an open lapse_save step), this only says so. It never adds a second call.
--   * Another agent gets a client only by a leader's tap: licensed in that state, one at a time, never someone who opted out.

-- 1. Tables: no policies, no direct rights ----------------------------------------------------------------------------------
create table if not exists public.save_teams (
  team_id      uuid primary key references public.agent_teams(id) on delete cascade,
  is_on        boolean not null default false,
  pending_days int not null default 0 check (pending_days between 0 and 30),   -- a pending policy joins the list after this many days
  leader_days  int not null default 3 check (leader_days between 1 and 30),
  decide_days  int not null default 6 check (decide_days between 2 and 60),
  updated_at   timestamptz not null default now(), updated_by uuid references public.profiles(id) on delete set null,
  check (decide_days > leader_days)
);
create table if not exists public.save_policies (
  id        uuid primary key default gen_random_uuid(),
  team_id   uuid not null references public.agent_teams(id) on delete cascade,
  person_id uuid not null references public.team_people(id) on delete cascade,        -- who wrote it
  key       text not null check (char_length(key) <= 200), num text check (char_length(num) <= 30),
  first     text check (char_length(first) <= 30), last1 text check (char_length(last1) <= 2),
  carrier   text not null check (char_length(carrier) <= 60), st text check (st ~ '^[A-Z]{2}$'), ap numeric check (ap between 0 and 1000000),
  draft_on  date, sold_on date,
  word      text check (char_length(word) <= 40),                                     -- Eterna's own word
  cls       text not null check (cls in ('ok', 'pending', 'underwriting', 'approved', 'declined', 'missed', 'lapsed', 'unknown')),
  cls_on    date not null,                                                            -- since when
  gone_on   date,                                                                     -- Eterna stopped showing it
  also      uuid[] not null default '{}',                                             -- others Eterna shows on the same policy
  policy_id uuid references public.policies(id) on delete set null, link text check (link in ('auto', 'said', 'no')), maybe uuid references public.policies(id) on delete set null,
  -- the open case: from the day it needed saving to the day it didn't
  open_on   date, times int not null default 0, worst int not null default 0,
  moved_at  timestamptz not null default now(),                                       -- the last thing anyone did, or Eterna's word changed
  acted     boolean not null default false,
  fixed_at  timestamptz,                                                              -- they said it's fixed; Eterna hasn't shown it yet
  told_at   timestamptz, decide_at timestamptz,                                       -- a leader heard; a leader was asked to pick
  holder    uuid references public.profiles(id) on delete set null, held_at timestamptz,   -- a teammate who took it on
  offer_to  uuid references public.profiles(id) on delete set null, offer_at timestamptz, passed uuid[] not null default '{}',
  no_calls  boolean not null default false,                                           -- the client asked not to be called
  task_id   uuid references public.servicing_tasks(id) on delete set null,
  closed_on date, closed_how text check (closed_how in ('saved', 'through', 'itself', 'gone', 'stop')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (team_id, key)
);
create index if not exists save_policies_person on public.save_policies (person_id);
create index if not exists save_policies_holder on public.save_policies (holder) where holder is not null;
create index if not exists save_policies_offer on public.save_policies (offer_to) where offer_to is not null;
create index if not exists save_policies_policy on public.save_policies (policy_id) where policy_id is not null;
create table if not exists public.save_log (
  id bigserial primary key, item_id uuid not null references public.save_policies(id) on delete cascade, at timestamptz not null default now(), day date not null default ((now() at time zone 'America/Chicago')::date),
  by_id uuid references public.profiles(id) on delete set null, act text not null check (char_length(act) <= 20), note text check (char_length(note) <= 200),
  for_id uuid references public.profiles(id) on delete set null, ap numeric, run_id uuid references public.door_runs(id) on delete set null
);
create index if not exists save_log_item on public.save_log (item_id, at desc);
create index if not exists save_log_saved on public.save_log (day) where act = 'saved';
do $$
declare t text;
begin
  foreach t in array array['save_teams', 'save_policies', 'save_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.save_log_id_seq from public, anon, authenticated;
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select v.type, array['agent'], v.label, false, null, true, true, false, true, coalesce((select max(sort) from public.notification_types), 0) + v.n, true
  from (values ('save_mine', 'Your policies that need saving', 1), ('save_team', 'Your team’s policies that need saving', 2), ('save_offer', 'A leader offers you a client to save', 3)) as v(type, label, n)
 where not exists (select 1 from public.notification_types x where x.type = v.type);
alter table public.door_runs add column if not exists seen text[];
alter table public.door_runs drop constraint if exists door_runs_kind_check;
alter table public.door_runs add constraint door_runs_kind_check check (kind in ('contracting', 'onboarding', 'calls', 'policies'));

-- 2. Small helpers ----------------------------------------------------------------------------------------------------------
create or replace function public.save_rank(p text) returns int language sql immutable set search_path = public as $$
  select case p when 'lapsed' then 6 when 'missed' then 5 when 'declined' then 4 when 'approved' then 3 when 'underwriting' then 2 when 'pending' then 1 else 0 end $$;
create or replace function public.save_day(p timestamptz) returns date language sql stable set search_path = public as $$ select (p at time zone 'America/Chicago')::date $$;
-- An agent who can still open the portal.
create or replace function public.save_active(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p and role::text = 'agent' and coalesce(is_active, true) and deleted_at is null) $$;
-- Who has it now: the teammate who took it, else whoever wrote it, if they're still here and have a portal. Null = nobody can see it.
create or replace function public.save_owner(s save_policies) returns uuid language sql stable security definer set search_path = public as $$
  select case when s.holder is not null then case when save_active(s.holder) and exists (select 1 from agent_team_members m where m.team_id = s.team_id and m.agent_id = s.holder) then s.holder end
    else (select p.agent_id from team_people p join agent_team_members m on m.team_id = p.team_id and m.agent_id = p.agent_id where p.id = s.person_id and p.out is null and save_active(p.agent_id)) end $$;
create or replace function public.save_phone(s save_policies) returns text language sql stable security definer set search_path = public as $$
  select nullif(btrim(client_phone), '') from policies where id = s.policy_id $$;
-- Never called and never handed on: they told anyone here to stop.
create or replace function public.save_stopped(s save_policies) returns boolean language sql stable security definer set search_path = public as $$
  select s.no_calls or exists (select 1 from policies p where p.id = s.policy_id and (exists (select 1 from dnc_numbers d where d.phone = sms_e164(p.client_phone)) or exists (select 1 from sms_opt_outs o where o.phone = sms_e164(p.client_phone) and o.opted_out))) $$;
-- Our VAs are already on this client.
create or replace function public.save_vas(s save_policies) returns boolean language sql stable security definer set search_path = public as $$
  select s.policy_id is not null and exists (select 1 from servicing_tasks t where t.policy_id = s.policy_id and t.kind = 'lapse_save' and t.status in ('requested', 'scheduled', 'in_progress')) $$;
-- On the list today? A pending one waits pending_days first.
create or replace function public.save_open(s save_policies, t save_teams) returns boolean language sql stable set search_path = public as $$
  select s.open_on is not null and s.closed_on is null and (save_rank(s.cls) > 3 or s.holder is not null or door_today() - s.cls_on >= t.pending_days) $$;
-- 0 the agent's turn, 1 a leader should know, 2 a leader picks. Counted from the last thing anyone did, or the day it joined the list.
create or replace function public.save_level(s save_policies, t save_teams) returns int language sql stable security definer set search_path = public as $$
  select case when save_vas(s) or s.offer_to is not null and door_today() - save_day(s.offer_at) < t.leader_days then 0
    when save_owner(s) is null then 2
    else (select case when d >= t.decide_days then 2 when d >= t.leader_days then 1 else 0 end from (select door_today() - greatest(save_day(s.moved_at), case when save_rank(s.cls) <= 3 then s.cls_on + t.pending_days end) d) x) end $$;
create or replace function public.save_say(p_id uuid, p_act text, p_note text default null, p_by uuid default null) returns void language sql security definer set search_path = public as $$
  insert into save_log (item_id, act, note, by_id) values (p_id, p_act, left(p_note, 200), p_by) $$;
create or replace function public.save_who(s save_policies) returns text language sql immutable set search_path = public as $$ select coalesce(s.first || coalesce(' ' || s.last1 || '.', ''), 'A client') $$;

-- 3. One row in, from the door. Returns what it was, for Undo. ---------------------------------------------------------------
create or replace function public.save_apply(p_team uuid, p_day date, p_person uuid, p_row jsonb, p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s save_policies; o save_policies; ag uuid; c text := p_row ->> 'cls'; at_ date; hit uuid; n int; new_ boolean; r jsonb := p_row;
begin
  select agent_id into ag from team_people where id = p_person and team_id = p_team;
  if not found or c is null or coalesce(r ->> 'key', '') = '' or coalesce(r ->> 'car', '') = '' then return null; end if;
  select * into s from save_policies where team_id = p_team and (key = left(r ->> 'key', 200) or id = (r ->> 'id')::uuid) order by (key = left(r ->> 'key', 200)) desc limit 1 for update;
  o := s; new_ := s.id is null;
  if new_ then s.id := gen_random_uuid(); s.team_id := p_team; s.times := 0; s.worst := 0; s.moved_at := now(); s.acted := false; s.no_calls := false; s.passed := '{}'; s.created_at := now(); end if;
  s.key := left(r ->> 'key', 200); s.num := coalesce(left(r ->> 'num', 30), s.num);
  s.first := coalesce(left(r ->> 'first', 30), s.first); s.last1 := coalesce(left(r ->> 'last1', 2), s.last1);
  s.carrier := left(r ->> 'car', 60); s.st := coalesce(case when r ->> 'st' ~ '^[A-Z]{2}$' then r ->> 'st' end, s.st);
  s.ap := coalesce(door_num(r, 'ap', 0, 1000000), s.ap); s.word := left(r ->> 'word', 40);
  s.draft_on := coalesce(case when r ->> 'draft' ~ '^\d{4}-\d{2}-\d{2}$' then (r ->> 'draft')::date end, s.draft_on);
  s.sold_on := coalesce(case when r ->> 'rep' ~ '^\d{4}-\d{2}-\d{2}$' then (r ->> 'rep')::date end, s.sold_on);
  s.also := array(select x::uuid from jsonb_array_elements_text(case when jsonb_typeof(r -> 'also') = 'array' then r -> 'also' else '[]'::jsonb end) x where x::uuid <> p_person limit 5);
  if not new_ and s.person_id <> p_person then s.maybe := null; if s.link = 'auto' then s.policy_id := null; s.link := null; end if; end if;
  s.person_id := p_person; s.gone_on := null; s.updated_at := now();
  at_ := case when r ->> 'at' ~ '^\d{4}-\d{2}-\d{2}$' then (r ->> 'at')::date end;

  -- the same client in Ohvara? By policy number, then agent + carrier + AP + date. Unsure, or another name = the agent is asked.
  if s.policy_id is null and s.link is null and ag is not null then
    select count(*), min(id::text)::uuid into n, hit from policies where agent_id = ag and archived_at is null and s.num is not null and payment_norm_policy(policy_number) = payment_norm_policy(s.num);
    if n = 0 then
      select count(*), min(id::text)::uuid into n, hit from policies where agent_id = ag and archived_at is null and policy_number is null and lower(btrim(carrier_name)) = lower(s.carrier)
         and s.ap is not null and abs(coalesce(annual_premium, 0) - s.ap) < 1 and abs(coalesce(policy_sold_date, effective_date, created_at::date) - coalesce(s.sold_on, s.cls_on, p_day)) <= 45;
    end if;
    if n = 1 and exists (select 1 from policies where id = hit and lower(split_part(btrim(client_first_name), ' ', 1)) = lower(split_part(s.first, ' ', 1)) and (s.last1 is null or upper(left(btrim(client_last_name), 1)) = s.last1))
       and not exists (select 1 from save_policies z where z.policy_id = hit and z.id <> s.id) then
      s.policy_id := hit; s.link := 'auto'; s.maybe := null;
    elsif n = 1 then s.maybe := hit; end if;
  end if;

  if new_ or s.cls is distinct from c then
    s.cls_on := coalesce(at_, case when new_ and save_rank(c) between 1 and 3 then s.sold_on end, p_day);
    s.cls := c; s.moved_at := now(); s.fixed_at := null; s.told_at := null; s.decide_at := null;
    if save_rank(c) > 0 then
      if s.open_on is null or s.closed_on is not null then
        -- a lapse from long ago that Eterna still lists isn't news
        if not (new_ and save_rank(c) > 3 and s.cls_on < p_day - 60) then
          s.open_on := p_day; s.times := s.times + 1; s.worst := save_rank(c); s.acted := false; s.closed_on := null; s.closed_how := null; s.holder := null; s.held_at := null; s.offer_to := null; s.offer_at := null; s.passed := '{}'; s.task_id := null;
        end if;
      else s.worst := greatest(s.worst, save_rank(c)); end if;
    elsif c = 'ok' and s.open_on is not null and s.closed_on is null then
      s.closed_on := p_day; s.closed_how := case when not s.acted then 'itself' when s.worst > 3 then 'saved' else 'through' end;
    end if;
  end if;
  if new_ then insert into save_policies select s.*;
  else update save_policies t set (person_id, key, num, first, last1, carrier, st, ap, draft_on, sold_on, word, cls, cls_on, gone_on, also, policy_id, link, maybe, open_on, times, worst, moved_at, acted, fixed_at, told_at, decide_at, holder, held_at, offer_to, offer_at, passed, task_id, closed_on, closed_how, updated_at)
      = (s.person_id, s.key, s.num, s.first, s.last1, s.carrier, s.st, s.ap, s.draft_on, s.sold_on, s.word, s.cls, s.cls_on, s.gone_on, s.also, s.policy_id, s.link, s.maybe, s.open_on, s.times, s.worst, s.moved_at, s.acted, s.fixed_at, s.told_at, s.decide_at, s.holder, s.held_at, s.offer_to, s.offer_at, s.passed, s.task_id, s.closed_on, s.closed_how, s.updated_at) where t.id = s.id; end if;
  if o.cls is distinct from s.cls or o.word is distinct from s.word then insert into save_log (item_id, act, note, run_id) values (s.id, 'eterna', s.word, p_run); end if;
  if s.closed_how = 'saved' and o.closed_on is null then insert into save_log (item_id, act, for_id, ap, run_id, day) values (s.id, 'saved', save_owner(o), s.ap, p_run, p_day); end if;
  return jsonb_build_object('p', p_person, 's', s.id, 'was', case when not new_ then to_jsonb(o) end, 'now', (select jsonb_build_object('cls', cls, 'moved_at', moved_at) from save_policies where id = s.id));
end; $$;
-- A whole run. What Eterna stopped showing is marked, never closed: it may have lapsed off the page.
create or replace function public.save_run(p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r door_runs; i jsonb; one jsonb; bef jsonb := '[]'; g save_policies;
begin
  select * into r from door_runs where id = p_run;
  for i in select * from jsonb_array_elements(r.items) loop
    one := save_apply(r.team_id, r.day, (i ->> 'p')::uuid, i -> 'row', r.id);
    if one is not null then bef := bef || jsonb_build_array(one); end if;
  end loop;
  if cardinality(r.seen) > 0 then
    for g in select * from save_policies where team_id = r.team_id and gone_on is null and key <> all (r.seen) for update loop
      update save_policies set gone_on = r.day where id = g.id;
      bef := bef || jsonb_build_array(jsonb_build_object('p', g.person_id, 's', g.id, 'was', to_jsonb(g), 'now', jsonb_build_object('cls', g.cls, 'moved_at', g.moved_at)));
    end loop;
  end if;
  return bef;
end; $$;
-- Undo one: only while it's still as that run left it. True = it had moved since, so it stays.
create or replace function public.save_undo(x jsonb, p_run uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare s save_policies; w save_policies;
begin
  select * into s from save_policies where id = (x ->> 's')::uuid for update;
  if s.id is null then return false; end if;
  if s.cls is distinct from x -> 'now' ->> 'cls' or s.moved_at is distinct from (x -> 'now' ->> 'moved_at')::timestamptz then return true; end if;
  delete from save_log where item_id = s.id and run_id = p_run;
  if jsonb_typeof(x -> 'was') = 'object' then
    w := jsonb_populate_record(null::save_policies, x -> 'was');
    if not exists (select 1 from team_people where id = w.person_id) then return true; end if;
    update save_policies t set (person_id, key, num, first, last1, carrier, st, ap, draft_on, sold_on, word, cls, cls_on, gone_on, also, open_on, times, worst, moved_at, acted, fixed_at, told_at, decide_at, closed_on, closed_how, updated_at)
      = (w.person_id, w.key, w.num, w.first, w.last1, w.carrier, w.st, w.ap, w.draft_on, w.sold_on, w.word, w.cls, w.cls_on, w.gone_on, w.also, w.open_on, w.times, w.worst, w.moved_at, w.acted, w.fixed_at, w.told_at, w.decide_at, w.closed_on, w.closed_how, now()) where t.id = s.id;
    update save_policies t set holder = z.id, held_at = w.held_at from profiles z where t.id = s.id and z.id = w.holder;
    update save_policies t set offer_to = z.id, offer_at = w.offer_at from profiles z where t.id = s.id and z.id = w.offer_to;
  else delete from save_policies where id = s.id; end if;
  return false;
end; $$;
-- What the door needs to know before it plans a run. The service role only.
create or replace function public.save_ctx(p_team uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', coalesce((select is_on from save_teams where team_id = p_team), false), 'known', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'key', key, 'p', person_id, 'word', word, 'cls', cls, 'first', first, 'last1', last1, 'car', carrier, 'ap', ap, 'draft', draft_on, 'st', st, 'gone', gone_on is not null, 'also', to_jsonb(also))) from save_policies where team_id = p_team), '[]'::jsonb)) $$;

-- 4. The door saves, undoes and joins people as before; policies take their own road. -------------------------------------------
do $do$
declare d text; was text;
begin
  d := replace(pg_get_functiondef('public.door_save(uuid)'::regprocedure), E'\r', '');
  if position('save_run' in d) = 0 then
    was := E'  for i in select * from jsonb_array_elements(r.items) loop\n';
    if position(was in d) = 0 then raise exception 'P1240: door_save changed since this was written'; end if;
    execute replace(d, was, E'  if r.kind = ''policies'' then bef := save_run(r.id); r.items := ''[]''; end if;\n' || was);
  end if;
  d := replace(pg_get_functiondef('public.door_run_undo(uuid)'::regprocedure), E'\r', '');
  if position('save_undo' in d) = 0 then
    was := E'    select * into p from team_people where id = (x ->> ''p'')::uuid for update;\n';
    if position(was in d) = 0 then raise exception 'P1240: door_run_undo changed since this was written'; end if;
    execute replace(d, was, E'    if r.kind = ''policies'' then kept := kept + save_undo(x, r.id)::int; continue; end if;\n' || was);
  end if;
  d := replace(pg_get_functiondef('public.door_take(uuid, text, text, date, jsonb)'::regprocedure), E'\r', '');
  if position('policies' in d) = 0 then
    foreach was in array array['when ''onboarding'' then ''onboarding'' else ''calls'' end', 'got, odd, items, found, notes)', 'coalesce(p -> ''notes'', ''[]''::jsonb))' || E'\n  on conflict (team_id, kind, run)', 'case when n = 1 then '' person'' else '' people'' end'] loop
      if position(was in d) = 0 then raise exception 'P1240: door_take changed since this was written: %', was; end if;
    end loop;
    d := replace(d, 'when ''onboarding'' then ''onboarding'' else ''calls'' end', 'when ''onboarding'' then ''onboarding'' when ''policies'' then ''policy'' else ''calls'' end');
    d := replace(d, 'got, odd, items, found, notes)', 'got, odd, items, found, seen, notes)');
    d := replace(d, 'coalesce(p -> ''notes'', ''[]''::jsonb))' || E'\n  on conflict (team_id, kind, run)', 'case when jsonb_typeof(p -> ''seen'') = ''array'' then array(select jsonb_array_elements_text(p -> ''seen'')) end, coalesce(p -> ''notes'', ''[]''::jsonb))' || E'\n  on conflict (team_id, kind, run)');
    d := replace(d, 'case when n = 1 then '' person'' else '' people'' end', 'case when p_kind = ''policies'' then case when n = 1 then '' policy'' else '' policies'' end when n = 1 then '' person'' else '' people'' end');
    execute d;
  end if;
  d := replace(pg_get_functiondef('public.door_admin()'::regprocedure), E'\r', '');
  if position('save_teams' in d) = 0 then
    was := '''hook'', d.hook_url is not null';
    if position(was in d) = 0 then raise exception 'P1240: door_admin changed since this was written'; end if;
    execute replace(d, was, '''saving'', coalesce((select is_on from save_teams z where z.team_id = t.id), false), ' || was);
  end if;
  d := replace(pg_get_functiondef('public.team_people_merge(uuid, uuid)'::regprocedure), E'\r', '');
  if position('save_policies' in d) = 0 then
    was := '  delete from team_people where id = d.id;';
    if position(was in d) = 0 then raise exception 'P1240: team_people_merge changed since this was written'; end if;
    execute replace(d, was, '  update save_policies set person_id = k.id where person_id = d.id;
  update save_policies set also = array_replace(also, d.id, k.id) where d.id = any (also);
' || was);
  end if;
end $do$;

-- 5. What each person sees ----------------------------------------------------------------------------------------------------
create or replace function public.save_json(s save_policies, t save_teams, p_leader boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'first', s.first, 'last1', s.last1, 'carrier', s.carrier, 'st', s.st, 'ap', s.ap, 'cls', s.cls, 'word', s.word, 'since', s.cls_on, 'draft', s.draft_on, 'num', s.num, 'times', s.times, 'gone', s.gone_on,
    'level', save_level(s, t), 'days', door_today() - save_day(s.moved_at), 'fixed', case when s.fixed_at is not null then save_day(s.fixed_at) end, 'vas', save_vas(s), 'stopped', save_stopped(s),
    'last', (select case when s.acted then jsonb_build_object('act', l.act, 'day', l.day, 'by', (select split_part(btrim(full_name), ' ', 1) from profiles where id = l.by_id)) end from save_log l where l.item_id = s.id and l.act not in ('eterna', 'saved') order by l.id desc limit 1),
    'also', (select jsonb_agg(name order by name) from team_people where id = any (s.also)))
  || case when p_leader then jsonb_build_object('person', s.person_id, 'agent', (select name from team_people where id = s.person_id), 'holder', (select full_name from profiles where id = s.holder), 'seen', save_owner(s) is not null,
        'left', (select out is not null from team_people where id = s.person_id), 'offer', case when s.offer_to is not null then jsonb_build_object('to', (select full_name from profiles where id = s.offer_to), 'day', save_day(s.offer_at)) end,
        'can_vas', s.policy_id is not null and not save_stopped(s) and coalesce((select x.has_servicing from profiles x join policies q on q.agent_id = x.id where q.id = s.policy_id), false))
      else jsonb_build_object('client', case when s.holder is null then s.policy_id end, 'phone', case when not save_stopped(s) then save_phone(s) end, 'from', case when s.holder is not null then (select name from team_people where id = s.person_id) end,
        'maybe', case when s.link is null and s.policy_id is null then (select jsonb_build_object('name', btrim(client_first_name || ' ' || coalesce(client_last_name, '')), 'carrier', carrier_name) from policies where id = s.maybe) end) end
$$;
create or replace function public.save_team_of(p uuid) returns save_teams language sql stable security definer set search_path = public as $$
  select t.* from save_teams t join agent_team_members m on m.team_id = t.team_id join agent_teams a on a.id = t.team_id and coalesce(a.active, true) where m.agent_id = p and t.is_on limit 1 $$;
-- The agent's own list. Null = this team doesn't have it.
create or replace function public.save_mine() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); t save_teams;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  t := save_team_of(me);
  if t.team_id is null or not save_active(me) then return null; end if;
  return jsonb_build_object('on', true, 'leader_days', t.leader_days,
    'items', coalesce((select jsonb_agg(save_json(s, t, false) order by save_rank(s.cls) desc, s.ap desc nulls last, s.id) from save_policies s where s.team_id = t.team_id and save_open(s, t) and save_owner(s) = me), '[]'::jsonb),
    'offers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'first', s.first, 'last1', s.last1, 'carrier', s.carrier, 'st', s.st, 'ap', s.ap, 'cls', s.cls, 'since', s.cls_on, 'draft', s.draft_on, 'from', (select name from team_people where id = s.person_id)) order by s.offer_at) from save_policies s where s.team_id = t.team_id and s.offer_to = me and save_open(s, t)), '[]'::jsonb),
    -- theirs, but a teammate has it now, or Eterna shows them on someone else's
    'away', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'first', s.first, 'last1', s.last1, 'carrier', s.carrier, 'cls', s.cls, 'since', s.cls_on, 'with', case when s.holder is not null then (select full_name from profiles where id = s.holder) else p.name end, 'day', save_day(s.held_at)) order by s.held_at desc nulls last, s.id)
        from save_policies s join team_people p on p.id = s.person_id where s.team_id = t.team_id and save_open(s, t) and save_owner(s) is distinct from me and (p.agent_id = me and s.holder is not null or exists (select 1 from team_people z where z.id = any (s.also) and z.agent_id = me))), '[]'::jsonb),
    -- Ohvara's own missed payments and lapses: our team is already calling, so this only tells them
    'ours', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'first', q.client_first_name, 'last1', upper(left(btrim(q.client_last_name), 1)), 'carrier', q.carrier_name, 'ap', q.annual_premium, 'cls', case when q.fixing_reason is not null then 'lapsed' else 'missed' end, 'since', coalesce(e.due_date, q.fixing_since), 'by', v.due_at) order by v.due_at nulls last)
        from policies q left join lateral (select due_date from payment_missed_events x where x.policy_id = q.id and x.resolved_at is null order by due_date limit 1) e on true
        join lateral (select due_at from servicing_tasks y where y.policy_id = q.id and y.kind = 'lapse_save' and y.status in ('requested', 'scheduled', 'in_progress') order by due_at limit 1) v on true
        where q.agent_id = me and q.archived_at is null and q.closed_at is null and not coalesce(q.is_sample, false) and not exists (select 1 from save_policies s where s.policy_id = q.id and save_open(s, t))), '[]'::jsonb),
    'saved', (select jsonb_build_object('n', count(*), 'ap', coalesce(sum(l.ap), 0)) from save_log l where l.act = 'saved' and l.for_id = me and l.day >= date_trunc('month', door_today())::date));
end; $$;
-- The team's, for its leaders (and an admin looking at ours).
create or replace function public.save_team() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); t save_teams;
begin
  select * into t from save_teams where team_id = tid and is_on;
  if t.team_id is null then return null; end if;
  return (with o as (select s, save_level(s, t) lv from save_policies s where s.team_id = tid and save_open(s, t))
    select jsonb_build_object('on', true, 'days', jsonb_build_object('pending', t.pending_days, 'leader', t.leader_days, 'decide', t.decide_days), 'n', (select count(*) from o), 'ap', (select coalesce(sum((s).ap), 0) from o),
      'items', coalesce((select jsonb_agg(save_json(s, t, true) order by lv desc, save_rank((s).cls) desc, (s).ap desc nulls last, (s).id) from o), '[]'::jsonb),
      'saved', (select jsonb_build_object('n', count(*), 'ap', coalesce(sum(l.ap), 0)) from save_log l join save_policies s on s.id = l.item_id where s.team_id = tid and l.act = 'saved' and l.day >= date_trunc('month', door_today())::date)));
end; $$;

-- 6. What each person does -----------------------------------------------------------------------------------------------------
create or replace function public.save_act(p_id uuid, p_act text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); s save_policies; t save_teams;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into s from save_policies where id = p_id for update;
  select * into t from save_teams where team_id = s.team_id and is_on;
  if s.id is null or t.team_id is null or not save_active(me) or save_owner(s) is distinct from me then raise exception 'That one isn’t yours now' using errcode = 'P0001'; end if;
  if s.closed_on is not null or s.open_on is null then raise exception 'That one is already done' using errcode = 'P0001'; end if;
  if p_act in ('client_yes', 'client_no') then
    if s.maybe is null or s.holder is not null then raise exception 'That was already answered' using errcode = 'P0001'; end if;
    if p_act = 'client_yes' and exists (select 1 from save_policies z where z.policy_id = s.maybe and z.id <> s.id) then raise exception 'That client is already tied to another policy' using errcode = 'P0001'; end if;
    update save_policies set policy_id = case when p_act = 'client_yes' then (select id from policies where id = s.maybe and agent_id = me) end, link = case when p_act = 'client_yes' then 'said' else 'no' end, maybe = null where id = s.id;
    return save_mine();
  end if;
  if p_act = 'client_off' then
    if s.holder is not null then raise exception 'That one isn’t yours now' using errcode = 'P0001'; end if;
    update save_policies set policy_id = null, link = 'no', maybe = null where id = s.id; return save_mine();
  end if;
  if p_act not in ('called', 'fixed', 'working', 'no_reach', 'gone', 'stop') then raise exception 'Pick one of the buttons' using errcode = '22023'; end if;
  if save_vas(s) and p_act <> 'stop' then raise exception 'Our team is already calling them' using errcode = 'P0001'; end if;
  update save_policies set moved_at = clock_timestamp(), acted = true, told_at = null, decide_at = null, updated_at = now(),
         offer_to = case when p_act in ('fixed', 'gone', 'stop') then null else offer_to end, offer_at = case when p_act in ('fixed', 'gone', 'stop') then null else offer_at end,
         fixed_at = case when p_act = 'fixed' then now() end, no_calls = no_calls or p_act = 'stop',
         closed_on = case when p_act in ('gone', 'stop') then door_today() end, closed_how = case when p_act in ('gone', 'stop') then p_act end where id = s.id;
  perform save_say(s.id, p_act, null, me);
  return save_mine();
end; $$;
-- Who a leader could offer it to, and why not. A state is only asked for when Eterna didn't send one.
create or replace function public.save_takers(p_id uuid, p_state text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); s save_policies;
begin
  select * into s from save_policies where id = p_id and team_id = tid for update;
  if s.id is null then raise exception 'That one is gone' using errcode = 'P0001'; end if;
  if s.st is null and p_state ~ '^[A-Z]{2}$' then update save_policies set st = p_state where id = s.id returning * into s; end if;
  return jsonb_build_object('st', s.st, 'stopped', save_stopped(s), 'people', case when s.st is null or save_stopped(s) then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name)
      from agent_team_members m join profiles p on p.id = m.agent_id where m.team_id = tid and save_can_take(s, p.id)), '[]'::jsonb) end);
end; $$;
create or replace function public.save_can_take(s save_policies, p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select save_active(p) and p is distinct from save_owner(s) and p <> all (s.passed) and exists (select 1 from agent_team_members m where m.team_id = s.team_id and m.agent_id = p)
     and (exists (select 1 from agent_licenses l where l.profile_id = p and upper(btrim(l.state)) = s.st and l.lapsed_at is null and (l.expires_on is null or l.expires_on >= door_today()))
       or exists (select 1 from team_people q where q.team_id = s.team_id and q.agent_id = p and q.out is null and s.st = any (q.states))) $$;
create or replace function public.save_choose(p_id uuid, p_what text, p_to uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := team_tracker_scope(); s save_policies; t save_teams; q policies; own uuid; k uuid;
begin
  select * into s from save_policies where id = p_id and team_id = tid for update;
  select * into t from save_teams where team_id = tid and is_on;
  if s.id is null or t.team_id is null or s.closed_on is not null or s.open_on is null then raise exception 'That one is already done' using errcode = 'P0001'; end if;
  if save_vas(s) and p_what <> 'gone' then raise exception 'Our team is already calling them' using errcode = 'P0001'; end if;
  own := save_owner(s);
  if p_what = 'keep' then
    if own is null then raise exception 'They can’t see it, so pick someone else' using errcode = 'P0001'; end if;
    update save_policies set moved_at = clock_timestamp(), acted = true, fixed_at = null, told_at = null, decide_at = null, offer_to = null, offer_at = null where id = s.id;
    if own <> me then perform notify(own, 'save_mine', 'Keep going on ' || save_who(s), 'Your leader looked at it and wants you to keep trying.', '/agent/clients?saving=1', false, 'save_keep:' || s.id || ':' || door_today(), '{}'::jsonb); end if;
  elsif p_what = 'back' then
    if s.holder is null and s.offer_to is null then raise exception 'It’s already with them' using errcode = 'P0001'; end if;
    update save_policies set holder = null, held_at = null, offer_to = null, offer_at = null, moved_at = clock_timestamp(), fixed_at = null, told_at = null, decide_at = null where id = s.id;
  elsif p_what = 'vas' then
    if save_stopped(s) then raise exception 'This client asked not to be called' using errcode = 'P0001'; end if;
    select * into q from policies where id = s.policy_id for update;
    if q.id is null then raise exception 'Our team can only call clients who are in Ohvara' using errcode = 'P0001'; end if;
    if not coalesce((select has_servicing from profiles where id = q.agent_id), false) then raise exception 'Their plan doesn’t include our team calling clients' using errcode = 'P0001'; end if;
    insert into servicing_tasks (agent_id, policy_id, kind, status, due_at, requested_by, requested_by_id, note)
    values (q.agent_id, q.id, 'lapse_save', 'requested', payment_save_deadline(now()), 'agent', me, 'Eterna shows ' || coalesce(s.word, 'a problem') || ' since ' || to_char(s.cls_on, 'Mon FMDD') || '. Their Team Leader asked our team to call and save it.') returning id into k;
    update save_policies set task_id = k, moved_at = clock_timestamp(), acted = true, fixed_at = null, told_at = null, decide_at = null, offer_to = null, offer_at = null where id = s.id;
  elsif p_what = 'offer' then
    if save_stopped(s) then raise exception 'This client asked not to be called' using errcode = 'P0001'; end if;
    if s.offer_to is not null and door_today() - save_day(s.offer_at) < t.leader_days then raise exception 'It’s already offered to someone. Take it back first' using errcode = 'P0001'; end if;
    if s.st is null then raise exception 'Pick the client’s state first' using errcode = 'P0001'; end if;
    if p_to is null or not save_can_take(s, p_to) then raise exception 'They can’t take this one. They need a license in %', s.st using errcode = 'P0001'; end if;
    update save_policies set offer_to = p_to, offer_at = clock_timestamp(), moved_at = clock_timestamp(), acted = true, fixed_at = null, told_at = null, decide_at = null where id = s.id;
    perform notify(p_to, 'save_offer', 'A client in ' || s.st || ' needs someone', 'Your leader is offering you ' || save_who(s) || ', ' || s.carrier || '. Take it or pass.', '/agent/clients?saving=1', true, 'save_offer:' || s.id || ':' || extract(epoch from clock_timestamp())::bigint, '{}'::jsonb);
  elsif p_what = 'gone' then
    update save_policies set closed_on = door_today(), closed_how = 'gone', moved_at = clock_timestamp(), offer_to = null, offer_at = null where id = s.id;
  else raise exception 'Pick one of the buttons' using errcode = '22023'; end if;
  perform save_say(s.id, p_what, case when p_what = 'offer' then (select full_name from profiles where id = p_to) end, me);
  return save_team();
end; $$;
create or replace function public.save_offer_answer(p_id uuid, p_take boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); s save_policies; l uuid; nm text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into s from save_policies where id = p_id for update;
  if s.id is null or s.offer_to is distinct from me or s.closed_on is not null or not exists (select 1 from save_teams where team_id = s.team_id and is_on) then raise exception 'Your leader took that one back' using errcode = 'P0001'; end if;
  if p_take is true and (save_stopped(s) or not save_can_take(s, me)) then raise exception 'You can’t take this one: you need a license in %', s.st using errcode = 'P0001'; end if;
  select split_part(btrim(full_name), ' ', 1) into nm from profiles where id = me;
  update save_policies set holder = case when p_take is true then me else holder end, held_at = case when p_take is true then now() else held_at end, passed = case when p_take is true then passed else passed || me end,
         offer_to = null, offer_at = null, fixed_at = null, moved_at = clock_timestamp(), told_at = null, decide_at = null where id = s.id;
  perform save_say(s.id, case when p_take is true then 'took' else 'passed' end, null, me);
  if p_take is not true then
    -- nobody has it moving: the leaders pick again today, not in 6 days
    update save_policies x set moved_at = now() - make_interval(days => (select decide_days from save_teams where team_id = x.team_id)) where id = s.id;
    for l in select team_leaders(s.team_id) loop perform notify(l, 'save_team', nm || ' passed on ' || save_who(s), 'Pick who tries next.', '/agent/team?tab=agents&saving=1', true, 'save_pass:' || s.id || ':' || me || ':' || l, '{}'::jsonb); end loop;
    update save_policies set told_at = now(), decide_at = now() where id = s.id;
  end if;
  return save_mine();
end; $$;
create or replace function public.save_days_set(p_pending int, p_leader int, p_decide int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope();
begin
  if p_pending is null or p_leader is null or p_decide is null or p_pending not between 0 and 30 or p_leader not between 1 and 30 or p_decide not between 2 and 60 then raise exception 'Pick a number of days' using errcode = 'P0001'; end if;
  if p_decide <= p_leader then raise exception 'You pick after you hear, so that has to be more days' using errcode = 'P0001'; end if;
  update save_teams set pending_days = p_pending, leader_days = p_leader, decide_days = p_decide, updated_at = now(), updated_by = auth.uid() where team_id = tid and is_on;
  return save_team();
end; $$;
create or replace function public.save_set(p_team uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform door_row(p_team);   -- admins only, and only a team that has Eterna
  insert into save_teams (team_id, is_on, updated_by) values (p_team, p_on is true, auth.uid()) on conflict (team_id) do update set is_on = excluded.is_on, updated_by = excluded.updated_by, updated_at = now();
  return door_admin();
end; $$;

-- 7. Once a day: one alert each. The agent hears what's theirs, a leader what waited, and what they need to pick. ------------------
create or replace function public.save_daily() returns int
language plpgsql security definer set search_path = public as $$
declare t save_teams; r record; l uuid; n int := 0; d date := door_today(); w text;
begin
  for t in select x.* from save_teams x join agent_teams a on a.id = x.team_id and coalesce(a.active, true) where x.is_on loop
    -- our team finished calling: back to normal the day after
    update save_policies s set task_id = null, moved_at = now() from servicing_tasks k where s.team_id = t.team_id and k.id = s.task_id and k.status in ('done', 'cancelled') and s.closed_on is null;
    for r in select x.own, count(*) c, (array_agg(save_who(x.s) || case (x.s).cls when 'lapsed' then ' lapsed' when 'missed' then ' missed a payment' when 'declined' then ' was declined' when 'approved' then ' is approved but not in force' when 'underwriting' then ' is in underwriting' else ' is pending' end order by save_rank((x.s).cls) desc, (x.s).ap desc nulls last))[1] w
               from (select s, save_owner(s) own from save_policies s where s.team_id = t.team_id and save_open(s, t) and not save_vas(s)
                 and not (s.fixed_at is not null and d - save_day(s.fixed_at) < t.leader_days) and s.offer_to is null and not (s.acted and save_day(s.moved_at) = d)) x
              where x.own is not null group by x.own loop
      perform notify(r.own, 'save_mine', case when r.c = 1 then '1 policy needs saving' else r.c || ' policies need saving' end, r.w || case when r.c > 1 then ', and ' || (r.c - 1) || ' more.' else '.' end, '/agent/clients?saving=1', true, 'save_day:' || r.own || ':' || d, '{}'::jsonb);
      n := n + 1;
    end loop;
    select count(*) filter (where lv = 2 and s.decide_at is null) pick, count(*) filter (where lv = 1 and s.told_at is null) told, coalesce(sum(s.ap) filter (where lv = 2 and s.decide_at is null or lv = 1 and s.told_at is null), 0) ap into r
      from (select s.*, save_level(s, t) lv from save_policies s where s.team_id = t.team_id and save_open(s, t)) s;
    if r.pick + r.told > 0 then
      w := case when r.pick > 0 then r.pick || case when r.pick = 1 then ' policy needs' else ' policies need' end || ' you to pick who tries next' else r.told || case when r.told = 1 then ' policy has' else ' policies have' end || ' waited ' || t.leader_days || case when t.leader_days = 1 then ' day' else ' days' end end;
      for l in select team_leaders(t.team_id) loop
        perform notify(l, 'save_team', w, case when r.pick > 0 and r.told > 0 then r.told || ' more waited ' || t.leader_days || ' days. ' else '' end || '$' || to_char(round(r.ap), 'FM999,999,990') || ' AP at risk.', '/agent/team?tab=agents&saving=1', true, 'save_team:' || t.team_id || ':' || d || ':' || l, '{}'::jsonb);
        n := n + 1;
      end loop;
      update save_policies s set told_at = coalesce(told_at, now()), decide_at = case when save_level(s, t) = 2 then now() else decide_at end where s.team_id = t.team_id and save_open(s, t) and save_level(s, t) > 0;
    end if;
  end loop;
  return n;
end; $$;
do $$ begin
  -- 14:40 UTC: 8:40 AM Central in winter, after the bot's 8:00 run
  if exists (select 1 from pg_extension where extname = 'pg_cron') or to_regnamespace('cron') is not null then perform cron.schedule('policies-need-saving', '40 14 * * *', 'select public.save_daily()'); end if;
end $$;

-- 8. Who may call what ---------------------------------------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('save_rank', 'save_day', 'save_active', 'save_owner', 'save_phone', 'save_stopped', 'save_vas', 'save_open', 'save_level', 'save_say', 'save_who',
      'save_apply', 'save_run', 'save_undo', 'save_ctx', 'save_json', 'save_team_of', 'save_mine', 'save_team', 'save_act', 'save_takers', 'save_can_take', 'save_choose', 'save_offer_answer', 'save_days_set', 'save_set', 'save_daily') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to %s', f.sig, case when f.proname in ('save_mine', 'save_team', 'save_act', 'save_takers', 'save_choose', 'save_offer_answer', 'save_days_set', 'save_set') then 'authenticated, service_role' else 'service_role' end);
  end loop;
end $$;

-- 9. On for the test team only --------------------------------------------------------------------------------------------------
insert into public.save_teams (team_id, is_on) select id, true from public.agent_teams where is_test and kind = 'house' and active on conflict (team_id) do nothing;
