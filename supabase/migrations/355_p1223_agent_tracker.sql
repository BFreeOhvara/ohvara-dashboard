-- P1223 (Nate's idea; Brayden, Dec 21) — the Agent Tracker: every agent on one page, On Track / Watch / Off Track.
--   * One path for everybody: the Recruiting stages grow (Studying, Exam booked, Passed, NPN + fingerprints, Academy,
--     Orientation + sign-off, Selling). An applicant's stage IS their step: there is no second list to keep up.
--   * team_people: one record per person, joining their application, their portal account and their WhatsApp number
--     (sure matches only: email, phone, or the exact full name when only one person has it). It holds what no other table
--     does: dates, done items, carriers, states, close rate, next check, who last confirmed. Filled by team_people_sync().
--   * Sales come from team_sales_all / team_sender_deals (approved deals, the leaderboard's own math). Nothing is copied.
--   * WHO SEES IT: admins (everyone) and Team Leaders of our house team (that team). Nobody else, not even their own row:
--     RLS on with no policies, table rights revoked, and every function checks team_tracker_scope().
--   * Imports (admins only) keep names, NPN, program, carriers, states, close rate, calls, 3-month. The server drops
--     every other key, so commissions, balances, debt, reserves, clients and writing numbers can't be stored.
--   * The daily Discord line is off; only an admin can turn it on.

-- 1. The path ------------------------------------------------------------------------------------------------------------
alter table public.team_applications drop constraint if exists team_applications_stage_check;
alter table public.team_applications add constraint team_applications_stage_check
  check (stage in ('new', 'booked', 'contacted', 'interview', 'studying', 'exam', 'passed', 'npn', 'contracting', 'joined',
                   'academy', 'signoff', 'selling', 'not_fit'));

create or replace function public.team_step_no(p_step text) returns int
language sql immutable set search_path = public as $$
  select array_position(array['applied', 'call', 'studying', 'exam', 'passed', 'npn', 'contracting', 'academy', 'signoff', 'selling'], p_step)
$$;
-- A Recruiting stage → the step on the path. "Joined" is not a step: it's the course, or contracting if licensed.
create or replace function public.team_step_of(p_stage text, p_path text) returns text
language sql immutable set search_path = public as $$
  select case when p_stage in ('new', 'contacted') then 'applied' when p_stage in ('booked', 'interview') then 'call'
              when p_stage = 'joined' then case when p_path = 'getting_licensed' then 'studying' else 'contracting' end
              when team_step_no(p_stage) is not null then p_stage else 'applied' end
$$;
create or replace function public.team_name_key(p text) returns text
language sql immutable set search_path = public as $$
  select btrim(regexp_replace(regexp_replace(lower(regexp_replace(coalesce(p, ''), '\(.*?\)', ' ', 'g')), '[^a-zà-ÿ ]', '', 'g'), '\s+', ' ', 'g'))
$$;

-- 2. Tables ----------------------------------------------------------------------------------------------------------------
create table if not exists public.team_people (
  id             uuid primary key default gen_random_uuid(),
  team_id        uuid not null references public.agent_teams(id) on delete cascade,
  application_id uuid unique references public.team_applications(id) on delete set null,
  agent_id       uuid references public.profiles(id) on delete set null,
  sender_keys    text[] not null default '{}',
  name           text not null check (char_length(name) between 1 and 120),
  aliases        text[] not null default '{}',
  phone          text, email text, npn text, program text,
  step           text not null default 'applied' check (team_step_no(step) is not null),
  step_at        timestamptz not null default now(),
  step_dates     jsonb not null default '{}'::jsonb,   -- { step: when they reached it }
  dates          jsonb not null default '{}'::jsonb,   -- course_start, exam_at, exam_result, retake_at, npn_at, live_at, ...
  done           jsonb not null default '{}'::jsonb,   -- { item: { at, by } }
  carriers       jsonb not null default '[]'::jsonb,   -- [{ name, status, at }]
  states         text[],
  stats          jsonb,                                 -- { close, calls, m3 } from Agent 360
  training       text[] not null default '{}',          -- days they came to live training
  course_pct     int check (course_pct between 0 and 100),
  blocker        jsonb,
  handler        uuid references public.profiles(id) on delete set null,
  check_at       date,
  confirmed_at   timestamptz, confirmed_by text,
  imported_at    timestamptz,
  out            text check (out in ('left')), out_at timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists team_people_agent on public.team_people (team_id, agent_id) where agent_id is not null;
create index if not exists team_people_team on public.team_people (team_id);
create table if not exists public.team_people_log (
  id        bigserial primary key,
  person_id uuid not null references public.team_people(id) on delete cascade,
  at        timestamptz not null default now(),
  by_id     uuid references public.profiles(id) on delete set null,
  by_name   text,
  kind      text not null check (kind in ('step', 'done', 'note', 'assign', 'confirm', 'import')),
  text      text not null check (char_length(text) <= 1100)
);
create index if not exists team_people_log_person on public.team_people_log (person_id, at desc);
create table if not exists public.team_tracker_settings (
  team_id    uuid primary key references public.agent_teams(id) on delete cascade,
  rules      jsonb not null default '{}'::jsonb,      -- only what differs from the defaults in lib/tracker1223.js
  imports    jsonb not null default '{}'::jsonb,      -- { contracting: { at, by }, agent360: { at, by } }
  updated_at timestamptz not null default now(), updated_by uuid references public.profiles(id) on delete set null
);
alter table public.team_people           enable row level security;
alter table public.team_people_log       enable row level security;
alter table public.team_tracker_settings enable row level security;
revoke all on public.team_people, public.team_people_log, public.team_tracker_settings from public, anon, authenticated;
revoke all on sequence public.team_people_log_id_seq from public, anon, authenticated;

-- 3. Who may use it: an admin, or a Team Leader of a house team (his team). Anyone else is refused. ----------------------------
create or replace function public.team_tracker_scope() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := team_recruit_team();
begin
  if auth.uid() is null or (tid is null and not is_admin()) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  tid := coalesce(tid, agent_team_ours());
  if tid is null then raise exception 'No team yet' using errcode = 'P0001'; end if;
  return tid;
end; $$;

create or replace function public.team_people_say(p_id uuid, p_by uuid, p_who text, p_kind text, p_text text) returns void
language sql security definer set search_path = public as $$
  insert into team_people_log (person_id, by_id, by_name, kind, text) values (p_id, p_by, p_who, p_kind, left(p_text, 1100))
$$;

-- 4. Two records turn out to be one person: keep p_keep, fill its blanks from p_drop, move the history over. ------------------
create or replace function public.team_people_merge(p_keep uuid, p_drop uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k team_people; d team_people; ahead boolean;
begin
  if p_keep = p_drop then return; end if;
  select * into k from team_people where id = p_keep for update;
  select * into d from team_people where id = p_drop for update;
  if k.id is null or d.id is null or k.team_id <> d.team_id then return; end if;
  if k.application_id is not null and d.application_id is not null then return; end if;   -- two applications: a leader sorts it out
  if k.agent_id is not null and d.agent_id is not null then return; end if;
  ahead := team_step_no(d.step) > team_step_no(k.step);
  update team_people_log set person_id = k.id where person_id = d.id;
  delete from team_people where id = d.id;
  update team_people set
    application_id = coalesce(k.application_id, d.application_id), agent_id = coalesce(k.agent_id, d.agent_id),
    sender_keys = (select coalesce(array_agg(distinct x), '{}') from unnest(k.sender_keys || d.sender_keys) x),
    aliases = (select coalesce(array_agg(distinct x), '{}') from unnest(k.aliases || d.aliases || d.name) x where team_name_key(x) <> team_name_key(k.name)),
    phone = coalesce(k.phone, d.phone), email = coalesce(k.email, d.email), npn = coalesce(k.npn, d.npn), program = coalesce(k.program, d.program),
    step = case when ahead then d.step else k.step end, step_at = case when ahead then d.step_at else k.step_at end,
    step_dates = d.step_dates || k.step_dates, dates = d.dates || k.dates, done = d.done || k.done,
    carriers = case when k.carriers = '[]'::jsonb then d.carriers else k.carriers end, states = coalesce(k.states, d.states), stats = coalesce(k.stats, d.stats),
    training = (select coalesce(array_agg(distinct x order by x), '{}') from unnest(k.training || d.training) x),
    course_pct = coalesce(k.course_pct, d.course_pct), blocker = coalesce(k.blocker, d.blocker), handler = coalesce(k.handler, d.handler),
    check_at = coalesce(k.check_at, d.check_at), imported_at = greatest(k.imported_at, d.imported_at),
    confirmed_at = greatest(k.confirmed_at, d.confirmed_at), confirmed_by = case when d.confirmed_at > coalesce(k.confirmed_at, '-infinity') then d.confirmed_by else k.confirmed_by end,
    out = case when k.out is not null and d.out is not null then k.out end, updated_at = now()
   where id = k.id;
  -- the application's stage is the step: bring it along
  if ahead and coalesce(k.application_id, d.application_id) is not null then
    perform team_people_app_stage(coalesce(k.application_id, d.application_id), d.step, 'Same person, already further on');
  end if;
end; $$;

-- An applicant's stage, moved by the Tracker itself (a deal came in, or two records joined). Closed ones are left alone.
create or replace function public.team_people_app_stage(p_app uuid, p_step text, p_who text) returns void
language plpgsql security definer set search_path = public as $$
declare a team_applications;
begin
  select * into a from team_applications where id = p_app for update;
  if a.id is null or a.stage = 'not_fit' or a.stage = p_step or p_step in ('applied', 'call') then return; end if;
  update team_applications set stage = p_step, stage_at = now() where id = a.id;
  insert into team_application_log (application_id, by_name, kind, from_stage, to_stage) values (a.id, p_who, 'stage', a.stage, p_step);
end; $$;

-- 5. Every sale of one team, by person (the same two sources and the same Central-time windows as the leaderboard) ------------
create or replace function public.team_people_sales(p_team uuid)
returns table (person uuid, wk_ap numeric, wk_n bigint, mo_ap numeric, mo_n bigint, first_at timestamptz, last_at timestamptz)
language sql stable security definer set search_path = public as $$
  with w as (select (date_trunc('week', now() at time zone 'America/Chicago')) at time zone 'America/Chicago' wk,
                    (date_trunc('month', now() at time zone 'America/Chicago')) at time zone 'America/Chicago' mo),
  s as (select p.id, x.at, x.ap from team_sales_all(p_team) x join team_people p on p.team_id = p_team and p.agent_id = x.agent
        union all
        select p.id, x.at, x.ap from team_sender_deals(p_team) x join team_people p on p.team_id = p_team and x.sender_key = any(p.sender_keys))
  select s.id, coalesce(sum(s.ap) filter (where s.at >= w.wk), 0), count(*) filter (where s.at >= w.wk),
         coalesce(sum(s.ap) filter (where s.at >= w.mo), 0), count(*) filter (where s.at >= w.mo), min(s.at), max(s.at)
    from s cross join w group by s.id
$$;

-- 6. Keep the list in step with Recruiting, the team and WhatsApp. Runs when the page (or the bot) reads it; one at a time.
--    Leaders aren't added by themselves: the Tracker is about the people they look after.
create or replace function public.team_people_sync(p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record; pid uuid; n int; tz text := 'America/Chicago';
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || p_team));
  -- a. applicants (not the closed ones)
  for r in select a.*, btrim(a.first_name || ' ' || a.last_name) nm, team_step_of(a.stage, a.path) st from team_applications a
            where a.team_id = p_team and a.stage <> 'not_fit' and not exists (select 1 from team_people p where p.application_id = a.id)
            order by a.created_at loop
    pid := null;
    -- applied again: the same record follows the newer application
    select p.id into pid from team_people p left join team_applications o on o.id = p.application_id
     where p.team_id = p_team and (o.id is null or o.stage = 'not_fit')
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone)) order by p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.application_id is null and team_name_key(p.name) = team_name_key(r.nm);
      if n <> 1 then pid := null; end if;
    end if;
    if pid is not null then
      update team_people set application_id = r.id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email), updated_at = now() where id = pid;
      select p.step into r.st from team_people p where p.id = pid and team_step_no(p.step) > team_step_no(r.st);
      if r.st is not null and r.st is distinct from team_step_of(r.stage, r.path) then perform team_people_app_stage(r.id, r.st, 'Same person, already further on'); end if;
    else
      insert into team_people (team_id, application_id, name, phone, email, step, step_at, step_dates, handler)
      values (p_team, r.id, r.nm, r.phone, r.email, r.st, coalesce(r.stage_at, r.created_at), jsonb_build_object(r.st, coalesce(r.stage_at, r.created_at)), r.assigned_to);
    end if;
  end loop;
  -- b. people on the team in Ohvara (members)
  for r in select m.agent_id, m.joined_at, m.role, p.full_name nm, p.phone, p.email from agent_team_members m join profiles p on p.id = m.agent_id
            where m.team_id = p_team and coalesce(btrim(p.full_name), '') <> ''
              and not exists (select 1 from team_people x where x.team_id = p_team and x.agent_id = m.agent_id) order by m.joined_at loop
    pid := null;
    select p.id into pid from team_people p where p.team_id = p_team and p.agent_id is null
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone) or sms_e164(r.phone) = any(p.sender_keys)) order by p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_key(p.name) = team_name_key(r.nm);
      if n <> 1 then pid := null; end if;
    end if;
    if pid is not null then
      update team_people set agent_id = r.agent_id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email), updated_at = now() where id = pid;
    elsif r.role <> 'leader' then
      insert into team_people (team_id, agent_id, name, phone, email, step, step_at, step_dates)
      values (p_team, r.agent_id, btrim(r.nm), r.phone, r.email, 'contracting', r.joined_at, jsonb_build_object('contracting', r.joined_at));
    end if;
  end loop;
  -- c. WhatsApp numbers with a name or a deal
  for r in select s.sender_key, s.first_at, nullif(btrim(s.real_name), '') real_name, coalesce(nullif(btrim(s.real_name), ''), nullif(btrim(s.wa_name), '')) nm,
                  team_sender_agent(p_team, s.sender_key) agent
             from team_wa_senders s where s.team_id = p_team
              and (nullif(btrim(s.real_name), '') is not null or exists (select 1 from team_wins w where w.team_id = p_team and w.sender_key = s.sender_key and w.deleted_at is null))
            order by s.first_at loop
    select p.id into pid from team_people p where p.team_id = p_team and r.sender_key = any(p.sender_keys) limit 1;
    if r.agent is not null then
      -- it's someone with an account: their sales already count under it
      if pid is not null and exists (select 1 from team_people x where x.team_id = p_team and x.agent_id = r.agent and x.id <> pid) then
        perform team_people_merge((select x.id from team_people x where x.team_id = p_team and x.agent_id = r.agent), pid);
      elsif pid is not null then update team_people set agent_id = r.agent where id = pid and agent_id is null;
      end if;
      continue;
    end if;
    if pid is null and r.sender_key like '+%' then
      select p.id into pid from team_people p where p.team_id = p_team and sms_e164(p.phone) = r.sender_key order by p.created_at limit 1;
    end if;
    if pid is null and r.real_name is not null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_key(p.name) = team_name_key(r.real_name);
      if n <> 1 then pid := null; end if;
      -- a leader's own second number isn't a new person
      if pid is null and exists (select 1 from profiles f where f.id in (select team_leaders(p_team)) and team_name_key(f.full_name) = team_name_key(r.real_name)) then continue; end if;
    end if;
    if pid is not null then
      update team_people set sender_keys = array_append(sender_keys, r.sender_key), updated_at = now() where id = pid and not r.sender_key = any(sender_keys);
      -- named since: only for someone we know from WhatsApp alone
      update team_people set name = r.real_name, updated_at = now() where id = pid and application_id is null and agent_id is null and npn is null
         and sender_keys = array[r.sender_key] and r.real_name is not null and confirmed_at is null and name <> r.real_name;
    else
      insert into team_people (team_id, sender_keys, name, phone, step, step_at, step_dates)
      values (p_team, array[r.sender_key], left(coalesce(r.nm, 'WhatsApp number'), 120), case when r.sender_key like '+%' then r.sender_key end,
              'contracting', r.first_at, jsonb_build_object('contracting', r.first_at));
    end if;
  end loop;
  -- d. Recruiting is the truth for an applicant's step and who has them. "Joined" never moves anyone back.
  update team_people p set step = x.st, step_at = x.at, step_dates = p.step_dates || jsonb_build_object(x.st, x.at), updated_at = now()
    from (select a.id, team_step_of(a.stage, a.path) st, coalesce(a.stage_at, a.created_at) at, a.stage from team_applications a where a.team_id = p_team and a.stage <> 'not_fit') x
   where p.application_id = x.id and p.step <> x.st and not (x.stage = 'joined' and team_step_no(p.step) >= team_step_no('studying'));
  update team_people p set handler = a.assigned_to, updated_at = now() from team_applications a
   where a.id = p.application_id and a.stage <> 'not_fit' and p.team_id = p_team and p.handler is distinct from a.assigned_to;
  -- e. An approved deal since they reached this step (or on someone nobody has touched yet): they're selling.
  for r in select p.id, p.application_id, p.step, s.first_at, s.last_at from team_people p join team_people_sales(p_team) s on s.person = p.id
            where p.team_id = p_team and p.step <> 'selling' and (s.last_at > p.step_at or p.confirmed_at is null) loop
    update team_people set step = 'selling', step_at = case when application_id is null and confirmed_at is null then r.first_at else r.last_at end,
           step_dates = step_dates || jsonb_build_object('selling', r.first_at),
           dates = jsonb_build_object('live_at', (r.first_at at time zone tz)::date) || dates, updated_at = now() where id = r.id;
    if r.application_id is not null then perform team_people_app_stage(r.application_id, 'selling', 'Deal posted');
    else perform team_people_say(r.id, null, 'Deal posted', 'step', 'Moved to Selling'); end if;
  end loop;
end; $$;

-- 7. What the page reads ------------------------------------------------------------------------------------------------------
create or replace function public.team_people_json(p_team uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name, 'aliases', to_jsonb(p.aliases), 'agent_id', p.agent_id, 'phone', p.phone, 'email', p.email, 'npn', p.npn, 'program', p.program,
    'step', p.step, 'step_at', p.step_at, 'step_dates', p.step_dates, 'dates', p.dates, 'done', p.done,
    'carriers', p.carriers, 'states', to_jsonb(p.states), 'stats', p.stats, 'training', to_jsonb(p.training),
    'course_pct', p.course_pct, 'blocker', p.blocker, 'handler', p.handler, 'handler_name', h.full_name, 'check_at', p.check_at,
    'confirmed_at', p.confirmed_at, 'confirmed_by', p.confirmed_by, 'imported_at', p.imported_at,
    'out', coalesce(p.out, case when p.agent_id is not null and not exists (select 1 from agent_team_members m where m.agent_id = p.agent_id and m.team_id = p_team) then 'left'
                                when a.stage = 'not_fit' and p.agent_id is null and p.sender_keys = '{}' then 'not_fit' end),
    'sales', case when s.person is not null then jsonb_build_object('week', jsonb_build_object('ap', s.wk_ap, 'deals', s.wk_n),
                                                                    'month', jsonb_build_object('ap', s.mo_ap, 'deals', s.mo_n), 'last', s.last_at) end,
    'log', coalesce((select jsonb_agg(jsonb_build_object('at', g.at, 'by', g.by_name, 'kind', g.kind, 'text', g.txt, 'from', g.f, 'to', g.t) order by g.at desc, g.id desc)
                       from (select l.at, l.id, l.by_name, l.kind, l.text txt, null::text f, null::text t from team_people_log l where l.person_id = p.id
                             union all
                             select l.at, l.id, l.by_name, l.kind, l.note, l.from_stage, l.to_stage from team_application_log l where l.application_id = p.application_id
                             order by 1 desc, 2 desc limit 60) g), '[]'::jsonb)) order by p.name), '[]'::jsonb)
    from team_people p left join team_people_sales(p_team) s on s.person = p.id left join profiles h on h.id = p.handler left join team_applications a on a.id = p.application_id
   where p.team_id = p_team
$$;
create or replace function public.team_tracker() returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); s team_tracker_settings;
begin
  perform team_people_sync(tid);
  select * into s from team_tracker_settings where team_id = tid;
  return jsonb_build_object('me', auth.uid(), 'admin', is_admin(), 'rules', coalesce(s.rules, '{}'::jsonb), 'imports', coalesce(s.imports, '{}'::jsonb),
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name) from profiles p where p.id in (select team_leaders(tid))), '[]'::jsonb),
    'people', team_people_json(tid));
end; $$;

-- 8. One change to one person. Same rules as applyChange() in lib/tracker1223.js; the server stamps who and when. -------------
create or replace function public.team_tracker_day(p text, p_time boolean default false) returns text
language plpgsql immutable set search_path = public as $$
begin
  if p is null or p !~ (case when p_time then '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$' else '^\d{4}-\d{2}-\d{2}$' end) then raise exception 'Pick a day' using errcode = 'P0001'; end if;
  perform left(p, 10)::date;
  if p like '%T%' then perform substr(p, 12)::time; end if;
  return p;
exception when datetime_field_overflow or invalid_datetime_format then raise exception 'Pick a day' using errcode = 'P0001';
end; $$;

create or replace function public.team_tracker_change(p_id uuid, p_change jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); me uuid := auth.uid(); who text; p team_people; c jsonb := p_change; k text; v text; dk text; lbl text;
        stamp jsonb; today text := to_char(now() at time zone 'America/Chicago', 'YYYY-MM-DD'); go text; was text; retake boolean; aname text; failed boolean; app uuid;
        item jsonb := '{"course_start":["Start the course","course_start"],"exam_booked":["Book the exam","exam_at"],"exam_passed":["Pass the exam"],
          "fingerprints_booked":["Book fingerprints","fingerprints_at"],"license":["Buy the state license","license_at"],"npn_applied":["Apply for the NPN","npn_applied_at"],
          "fingerprints_done":["Get fingerprints done"],"npn_issued":["NPN issued","npn_at"],"eterna":["Onboard in Eterna","eterna_at"],"program":["Program confirmed"],
          "state_proof":["Upload state proof"],"prework":["Finish Academy pre-work"],"expectations":["Sign Expectations"],"carrier_proof":["Upload carrier proof"],
          "academy_exam":["Pass the Academy exam, 80%+"],"roleplay":["Roleplay done"],"upline":["Upline submission"],"crm":["Set up CRM + Dialpad"],
          "orientation":["Register for orientation","orientation_at"],"mocks":["Pass 8 mock calls"],"signoff":["Final sign-off","signoff_at"]}';
begin
  if jsonb_typeof(c) is distinct from 'object' then raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  select * into p from team_people where id = p_id and team_id = tid for update;
  if p.id is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = me;
  stamp := jsonb_build_object('at', now(), 'by', who);
  failed := p.step = 'studying' and coalesce(p.dates ->> 'exam_result', '') in ('failed', 'no_show');
  was := p.step;
  select a.id into app from team_applications a where a.id = p.application_id and a.stage <> 'not_fit';   -- a closed card stays closed

  if c ? 'done' then
    k := c ->> 'done';
    if k is null or not item ? k then raise exception 'That isn''t on the list' using errcode = 'P0001'; end if;
    retake := k = 'exam_booked' and failed;
    dk := case when retake then 'retake_at' else item -> k ->> 1 end;
    if not retake then p.done := p.done || jsonb_build_object(k, stamp); end if;
    if dk is not null then p.dates := p.dates || jsonb_build_object(dk, team_tracker_day(coalesce(c ->> 'date', today), dk in ('exam_at', 'retake_at'))); end if;
    lbl := case when retake then 'Retake booked' else item -> k ->> 0 end;
    perform team_people_say(p.id, me, who, 'done', lbl || case when dk is not null and c ->> 'date' is not null then ': ' || to_char(left(c ->> 'date', 10)::date, 'Dy Mon FMDD') else '' end);
    if k = 'exam_booked' and not retake and p.step = 'studying' then go := 'exam'; end if;
    if k = 'exam_passed' then p.dates := p.dates || '{"exam_result":"passed"}'; go := 'passed'; end if;
    if k = 'fingerprints_done' then p.dates := p.dates || jsonb_build_object('fingerprints_done', today); end if;
  end if;
  if c ? 'undo' then
    k := c ->> 'undo';
    if k is null or not item ? k then raise exception 'That isn''t on the list' using errcode = 'P0001'; end if;
    p.done := p.done - k;
    if item -> k ->> 1 is not null then p.dates := p.dates - (item -> k ->> 1); end if;
    if k = 'fingerprints_done' then p.dates := p.dates - 'fingerprints_done'; end if;
    perform team_people_say(p.id, me, who, 'done', 'Not done: ' || (item -> k ->> 0));
  end if;
  if c ? 'result' then
    v := c ->> 'result';
    if v is null or v not in ('passed', 'failed', 'no_show') then raise exception 'Pick how the exam went' using errcode = 'P0001'; end if;
    p.dates := p.dates || jsonb_build_object('exam_result', v, 'exam_result_at', today);
    if v = 'passed' then p.done := p.done || jsonb_build_object('exam_passed', stamp); go := 'passed';
    else
      p.done := p.done - 'exam_booked'; p.dates := p.dates - 'retake_at'; go := 'studying';
      perform team_people_say(p.id, me, who, 'step', case v when 'failed' then 'Failed the exam' else 'Missed the exam' end);
    end if;
  end if;
  if c ? 'step' then
    go := c ->> 'step';
    if go is null or team_step_no(go) is null then raise exception 'Pick a step' using errcode = 'P0001'; end if;
  end if;
  if go is not null and go <> p.step then
    p.step := go; p.step_at := now(); p.step_dates := p.step_dates || jsonb_build_object(go, now());
    if go = 'selling' and not p.dates ? 'live_at' then p.dates := p.dates || jsonb_build_object('live_at', today); end if;
    if app is not null then
      -- the Recruiting card moves with them (and keeps its own history)
      perform team_recruit_update(app, case go when 'applied' then 'contacted' when 'call' then 'booked' else go end);
    else
      perform team_people_say(p.id, me, who, 'step', team_step_word(was) || ' → ' || team_step_word(go));
    end if;
  end if;
  if c ? 'course_pct' then
    if jsonb_typeof(c -> 'course_pct') <> 'number' or (c ->> 'course_pct')::numeric not between 0 and 100 then raise exception 'Course is 0 to 100%%' using errcode = 'P0001'; end if;
    p.course_pct := round((c ->> 'course_pct')::numeric);
    perform team_people_say(p.id, me, who, 'note', 'Course ' || p.course_pct || '%');
  end if;
  if c ? 'blocker' then
    v := nullif(btrim(left(c ->> 'blocker', 120)), '');
    p.blocker := case when v is not null then stamp || jsonb_build_object('note', v) end;
    perform team_people_say(p.id, me, who, 'note', coalesce('Blocker: ' || v, 'Blocker cleared'));
  end if;
  if c ? 'handler' then
    if app is not null then
      perform team_recruit_update(app, p_assign => (c ->> 'handler')::uuid, p_unassign => c ->> 'handler' is null);
    else
      if c ->> 'handler' is not null and (c ->> 'handler')::uuid not in (select team_leaders(tid)) then raise exception 'Only a Team Leader can handle them' using errcode = 'P0001'; end if;
      select full_name into aname from profiles where id = (c ->> 'handler')::uuid;
      perform team_people_say(p.id, me, who, 'assign', coalesce(aname || ' is handling them', 'Nobody handling them'));
      if (c ->> 'handler')::uuid is distinct from me and (c ->> 'handler')::uuid is distinct from p.handler and c ->> 'handler' is not null then
        perform notify((c ->> 'handler')::uuid, 'team_application', who || ' gave you ' || p.name, 'You''re handling ' || p.name || ' on the Tracker.', '/agent/team?tab=tracker', true,
                       'team_person_assign:' || p.id || ':' || (c ->> 'handler') || ':' || today, jsonb_build_object('person_id', p.id));
      end if;
    end if;
    p.handler := (c ->> 'handler')::uuid;
  end if;
  if c ? 'check_at' then
    p.check_at := case when c ->> 'check_at' is not null then team_tracker_day(c ->> 'check_at')::date end;
    perform team_people_say(p.id, me, who, 'note', coalesce('Check on them ' || to_char(p.check_at, 'Dy Mon FMDD'), 'No check date'));
  end if;
  if c ? 'out' then
    if c ->> 'out' is not null and c ->> 'out' <> 'left' then raise exception 'Nothing to change' using errcode = 'P0001'; end if;
    p.out := c ->> 'out'; p.out_at := case when p.out is not null then now() end;
    perform team_people_say(p.id, me, who, 'step', case when p.out is not null then 'Left the team' else 'Back on the team' end);
  end if;
  if c ? 'train' then
    v := team_tracker_day(c ->> 'train');
    p.training := array_remove(p.training, v);
    if c ->> 'came' is distinct from 'false' then p.training := p.training || v; end if;
    p.training := (select coalesce(array_agg(x order by x), '{}') from (select x from unnest(p.training) x order by x desc limit 40) t);
  end if;
  if c ? 'note' then
    v := nullif(btrim(coalesce(c ->> 'note', '')), '');
    if v is null or char_length(v) > 1000 then raise exception 'Keep the note under 1,000 characters' using errcode = 'P0001'; end if;
    if app is not null then perform team_recruit_update(app, p_note => v); else perform team_people_say(p.id, me, who, 'note', v); end if;
  end if;
  if c ? 'confirm' then perform team_people_say(p.id, me, who, 'confirm', 'Still true'); end if;

  update team_people set step = p.step, step_at = p.step_at, step_dates = p.step_dates, dates = p.dates, done = p.done, course_pct = p.course_pct, blocker = p.blocker,
         handler = p.handler, check_at = p.check_at, out = p.out, out_at = p.out_at, training = p.training, confirmed_at = now(), confirmed_by = who, updated_at = now()
   where id = p.id;
  return jsonb_build_object('ok', true);
end; $$;
create or replace function public.team_step_word(p text) returns text
language sql immutable set search_path = public as $$
  select case p when 'applied' then 'Applied' when 'call' then 'Call booked' when 'studying' then 'Studying' when 'exam' then 'Exam booked' when 'passed' then 'Passed'
    when 'npn' then 'NPN + fingerprints' when 'contracting' then 'Contracting' when 'academy' then 'Academy' when 'signoff' then 'Orientation + sign-off' else 'Selling' end
$$;

-- 9. Someone who never applied on the site. A name that already left comes back; a name already here is refused. --------------
create or replace function public.team_tracker_add(p_name text, p_phone text default null, p_step text default 'studying') returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); me uuid := auth.uid(); who text; nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); p team_people; pid uuid; lead uuid;
begin
  if char_length(nm) not between 2 and 80 then raise exception 'Type their name' using errcode = 'P0001'; end if;
  if team_step_no(p_step) is null then raise exception 'Pick a step' using errcode = 'P0001'; end if;
  if nullif(btrim(coalesce(p_phone, '')), '') is not null and sms_e164(p_phone) is null then raise exception 'That phone number needs 10 digits' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  select full_name into who from profiles where id = me;
  select * into p from team_people x where x.team_id = tid and (team_name_key(x.name) = team_name_key(nm) or sms_e164(x.phone) = sms_e164(p_phone)) order by (x.out is null) desc limit 1;
  if p.id is not null and p.out is null then raise exception '% is already on the Tracker', p.name using errcode = 'P0001'; end if;
  if p.id is not null then
    perform team_tracker_change(p.id, jsonb_build_object('out', null, 'step', p_step));
    return jsonb_build_object('ok', true, 'id', p.id, 'back', true);
  end if;
  select x into lead from team_leaders(tid) x where x = me;
  insert into team_people (team_id, name, phone, step, step_dates, dates, handler, confirmed_at, confirmed_by)
  values (tid, nm, sms_e164(p_phone), p_step, jsonb_build_object(p_step, now()),
          case p_step when 'studying' then jsonb_build_object('course_start', (now() at time zone 'America/Chicago')::date)
                      when 'selling' then jsonb_build_object('live_at', (now() at time zone 'America/Chicago')::date) else '{}'::jsonb end, lead, now(), who) returning id into pid;
  perform team_people_say(pid, me, who, 'step', 'Added at ' || team_step_word(p_step));
  return jsonb_build_object('ok', true, 'id', pid);
end; $$;

-- 10. The rules. Only known keys, only sane values; the Discord line is an admin's switch. -------------------------------------
create or replace function public.team_tracker_rules(p_rules jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); k text; v jsonb; r jsonb; pair text[];
begin
  if jsonb_typeof(p_rules) is distinct from 'object' then raise exception 'Nothing to save' using errcode = 'P0001'; end if;
  insert into team_tracker_settings (team_id) values (tid) on conflict do nothing;
  select rules into r from team_tracker_settings where team_id = tid for update;
  for k, v in select * from jsonb_each(p_rules) loop
    if k in ('exam_watch', 'exam_off', 'carrier_watch', 'carrier_off', 'deal_watch', 'deal_off', 'same_step', 'close_goal', 'close_min_calls', 'stale_import', 'carriers_total', 'states_now', 'states_later') then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0 and 999 or (v #>> '{}')::numeric % 1 <> 0 then raise exception 'Use whole numbers' using errcode = 'P0001'; end if;
    elsif k in ('tier1', 'tier2', 'partial_counts', 'states') then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 60
         or exists (select 1 from jsonb_array_elements(v) x where jsonb_typeof(x) <> 'string' or char_length(x #>> '{}') not between 1 and 40) then raise exception 'That list isn''t right' using errcode = 'P0001'; end if;
    elsif k = 'carriers_needed_only' then
      if jsonb_typeof(v) <> 'boolean' then raise exception 'On or off' using errcode = 'P0001'; end if;
    elsif k = 'program' then
      if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') not between 1 and 40 then raise exception 'Type the program' using errcode = 'P0001'; end if;
    elsif k = 'discord_daily' then
      if jsonb_typeof(v) <> 'boolean' then raise exception 'On or off' using errcode = 'P0001'; end if;
      if v is distinct from coalesce(r -> 'discord_daily', 'false'::jsonb) and not is_admin() then raise exception 'Only an admin can turn the Discord line on or off' using errcode = '42501'; end if;
    else continue; end if;
    r := r || jsonb_build_object(k, v);
  end loop;
  foreach pair slice 1 in array array[['exam_watch', 'exam_off', '10', '14'], ['carrier_watch', 'carrier_off', '5', '14'], ['deal_watch', 'deal_off', '7', '14']] loop
    if coalesce((r ->> pair[2])::int, pair[4]::int) <= coalesce((r ->> pair[1])::int, pair[3]::int) then raise exception 'Off Track has to be more days than Watch' using errcode = 'P0001'; end if;
  end loop;
  update team_tracker_settings set rules = r, updated_at = now(), updated_by = auth.uid() where team_id = tid;
  return jsonb_build_object('ok', true);
end; $$;

-- 11. Save a checked import (admins only). items: [{ id | null, name, patch }]. Only the keys below are ever kept. The same
--     file twice changes nothing: a "new" row whose NPN or exact name is already here updates that person. ----------------------
create or replace function public.team_tracker_import(p_kind text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid; me uuid := auth.uid(); who text; x jsonb; t jsonb; pid uuid; n int; nm text; st text; n_new int := 0; n_old int := 0;
        cars jsonb; sts text[]; stat jsonb; dts jsonb; al text[]; npn_ text; word text;
begin
  if not is_admin() then raise exception 'Only an admin can bring in a file' using errcode = '42501'; end if;
  tid := team_tracker_scope();
  if p_kind is null or p_kind not in ('contracting', 'agent360', 'sheet') then raise exception 'That file isn''t one we know' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 1000 then raise exception 'That file is too big' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  select full_name into who from profiles where id = me;
  word := case p_kind when 'contracting' then 'Eterna contracting' when 'agent360' then 'Eterna Agent 360' else 'Onboarding sheet' end;
  for x in select * from jsonb_array_elements(p_items) loop
    t := case when jsonb_typeof(x -> 'patch') = 'object' then x -> 'patch' else '{}'::jsonb end;
    nm := left(btrim(regexp_replace(coalesce(x ->> 'name', ''), '\s+', ' ', 'g')), 120);
    npn_ := nullif(left(regexp_replace(coalesce(t ->> 'npn', ''), '\D', '', 'g'), 12), '');
    cars := null; sts := null; stat := null; dts := '{}'::jsonb; st := null;
    if p_kind = 'contracting' then
      if jsonb_typeof(t -> 'carriers') = 'array' then
        select coalesce(jsonb_agg(jsonb_build_object('name', left(c ->> 'name', 40), 'status', left(c ->> 'status', 40), 'at', case when c ->> 'at' ~ '^\d{4}-\d{2}-\d{2}$' then c ->> 'at' end)), '[]'::jsonb)
          into cars from jsonb_array_elements(t -> 'carriers') c where coalesce(c ->> 'name', '') <> '' and coalesce(c ->> 'status', '') <> '';
      end if;
      if jsonb_typeof(t -> 'states') = 'array' then select coalesce(array_agg(distinct s order by s), '{}') into sts from jsonb_array_elements_text(t -> 'states') s where s ~ '^[A-Z]{2}$'; end if;
    elsif p_kind = 'agent360' then
      if jsonb_typeof(t -> 'stats') = 'object' then
        select jsonb_object_agg(k, case when jsonb_typeof(t -> 'stats' -> k) = 'number' then t -> 'stats' -> k else 'null'::jsonb end) into stat from unnest(array['close', 'calls', 'm3']) k;
      end if;
    else
      st := case when team_step_no(t ->> 'step') is not null then t ->> 'step' end;
      if t -> 'dates' ->> 'course_start' ~ '^\d{4}-\d{2}-\d{2}$' then dts := dts || jsonb_build_object('course_start', t -> 'dates' ->> 'course_start'); end if;
      if t -> 'dates' ->> 'exam_at' ~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$' then dts := dts || jsonb_build_object('exam_at', t -> 'dates' ->> 'exam_at'); end if;
    end if;
    pid := null;
    if x ->> 'id' is not null then
      select id into pid from team_people where id = (x ->> 'id')::uuid and team_id = tid;
      if pid is null then raise exception 'The list changed. Pick the file again.' using errcode = 'P0001'; end if;
    else
      if nm = '' then continue; end if;
      if npn_ is not null then select id into pid from team_people where team_id = tid and npn = npn_ order by created_at limit 1; end if;
      if pid is null then
        select count(*), min(id::text)::uuid into n, pid from team_people where team_id = tid and team_name_key(name) = team_name_key(nm) and (npn is null or npn_ is null or npn = npn_);
        if n <> 1 then pid := null; end if;
      end if;
    end if;
    if pid is null then
      st := coalesce(st, case p_kind when 'contracting' then 'contracting' when 'agent360' then 'selling' else 'studying' end);
      insert into team_people (team_id, name, step, step_dates) values (tid, nm, st, jsonb_build_object(st, now())) returning id into pid;
      n_new := n_new + 1;
      perform team_people_say(pid, me, who, 'import', 'Added from ' || word);
    else
      n_old := n_old + 1;
      perform team_people_say(pid, me, who, 'import', 'Updated from ' || word);
    end if;
    al := case when jsonb_typeof(t -> 'aliases') = 'array' then (select array_agg(left(a, 120)) from (select jsonb_array_elements_text(t -> 'aliases') a limit 10) q) end;
    update team_people p set
      npn = coalesce(npn_, p.npn), program = case when p_kind = 'contracting' then coalesce(left(nullif(btrim(t ->> 'program'), ''), 40), p.program) else p.program end,
      carriers = coalesce(cars, p.carriers), states = coalesce(sts, p.states), stats = coalesce(stat, p.stats), aliases = coalesce(al, p.aliases),
      -- the sheet only fills blanks: what a leader set here wins
      phone = case when p_kind = 'sheet' then coalesce(p.phone, sms_e164(t ->> 'phone')) else p.phone end,
      email = case when p_kind = 'sheet' then coalesce(p.email, left(nullif(btrim(t ->> 'email'), ''), 200)) else p.email end,
      course_pct = case when p_kind = 'sheet' and jsonb_typeof(t -> 'course_pct') = 'number' and (t ->> 'course_pct')::numeric between 0 and 100
                        then coalesce(p.course_pct, round((t ->> 'course_pct')::numeric)::int) else p.course_pct end,
      dates = dts || p.dates, imported_at = case when p_kind = 'sheet' then p.imported_at else now() end, updated_at = now()
     where p.id = pid;
  end loop;
  if p_kind <> 'sheet' then
    insert into team_tracker_settings (team_id, imports) values (tid, jsonb_build_object(p_kind, jsonb_build_object('at', now(), 'by', who)))
    on conflict (team_id) do update set imports = team_tracker_settings.imports || excluded.imports, updated_at = now();
  end if;
  return jsonb_build_object('ok', true, 'added', n_new, 'changed', n_old);
end; $$;

-- 12. The bot's daily line: nothing at all unless the switch is on. The rules run in the bot (the same file as the page). -----
create or replace function public.team_bot_tracker(p_team uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_bot_team(p_team); s team_tracker_settings;
begin
  select * into s from team_tracker_settings where team_id = tid;
  if tid is null or s.rules -> 'discord_daily' is distinct from 'true'::jsonb then return null; end if;
  perform team_people_sync(tid);
  return jsonb_build_object('rules', s.rules, 'people', (select coalesce(jsonb_agg(x - 'log' - 'phone' - 'email' - 'npn' - 'aliases'), '[]'::jsonb) from jsonb_array_elements(team_people_json(tid)) x));
end; $$;

-- 13. An invite sent to someone already past joining keeps their step (was: always Joined). ------------------------------------
create or replace function public.team_applications_stage_sync() returns trigger
language plpgsql set search_path = public as $$
declare who text; keep boolean := new.stage in ('studying', 'exam', 'passed', 'npn', 'academy', 'signoff', 'selling');
begin
  if new.status = 'declined' and old.status is distinct from 'declined' and new.stage <> 'not_fit' then
    select full_name into who from profiles where id = new.decided_by;
    insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage)
    values (new.id, new.decided_by, who, 'stage', old.stage, 'not_fit');
    new.stage := 'not_fit'; new.stage_at := now();
  end if;
  if new.invite_id is not null and old.invite_id is null then
    select full_name into who from profiles where id = new.decided_by;
    insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage, note)
    values (new.id, new.decided_by, who, 'invite', old.stage, case when keep then new.stage else 'joined' end, 'Invite emailed to ' || new.email);
    if not keep then new.stage := 'joined'; new.stage_at := now(); end if;
  end if;
  return new;
end; $$;

-- 14. team_recruit_update (P1211) knows the new stages. Same function, longer list. --------------------------------------------
create or replace function public.team_recruit_update(p_id uuid, p_stage text default null, p_note text default null,
  p_assign uuid default null, p_unassign boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); adm boolean := is_admin(); tid uuid := team_recruit_team(); a team_applications; who text;
        nt text := nullif(btrim(coalesce(p_note, '')), ''); aname text;
begin
  if me is null or (not adm and tid is null) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  select * into a from team_applications where id = p_id for update;
  if a.id is null or (not adm and a.team_id <> tid) then raise exception 'That application is gone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = me;
  if p_stage is not null and p_stage <> a.stage then
    if p_stage not in ('new', 'booked', 'contacted', 'interview', 'studying', 'exam', 'passed', 'npn', 'contracting', 'joined',
                       'academy', 'signoff', 'selling', 'not_fit') then
      raise exception 'Pick a stage' using errcode = 'P0001';
    end if;
    -- Back from Not a fit: open again, unless they've applied again since (that newer card is the open one).
    if a.stage = 'not_fit' and a.status = 'declined' then
      if exists (select 1 from team_applications x where lower(x.email) = lower(a.email) and x.status = 'pending' and x.id <> a.id) then
        raise exception 'They applied again. Use the newer card' using errcode = 'P0001';
      end if;
      update team_applications set status = 'pending', decided_by = null, decided_at = null where id = a.id;
    end if;
    if p_stage = 'not_fit' and a.status = 'pending' then
      -- the trigger logs the stage move; set the stage first so it doesn't log twice
      update team_applications set stage = 'not_fit', stage_at = now() where id = a.id;
      update team_applications set status = 'declined', decided_by = me, decided_at = now() where id = a.id;
      insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage) values (a.id, me, who, 'stage', a.stage, 'not_fit');
    else
      update team_applications set stage = p_stage, stage_at = now() where id = a.id;
      insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage) values (a.id, me, who, 'stage', a.stage, p_stage);
    end if;
  end if;
  if p_unassign and a.assigned_to is not null then
    update team_applications set assigned_to = null where id = a.id;
    insert into team_application_log (application_id, by_id, by_name, kind, note) values (a.id, me, who, 'assign', 'Nobody handling it');
  elsif p_assign is not null and p_assign is distinct from a.assigned_to then
    if p_assign not in (select team_leaders(a.team_id)) then raise exception 'Only a Team Leader can handle it' using errcode = 'P0001'; end if;
    update team_applications set assigned_to = p_assign where id = a.id;
    select full_name into aname from profiles where id = p_assign;
    insert into team_application_log (application_id, by_id, by_name, kind, note) values (a.id, me, who, 'assign', aname || ' is handling it');
    if p_assign <> me then
      perform notify(p_assign, 'team_application', who || ' gave you an applicant: ' || a.first_name || ' ' || a.last_name,
                     'You''re handling ' || a.first_name || ' ' || a.last_name || ' on Recruiting.', '/agent/team?tab=recruiting', true,
                     'team_app_assign:' || a.id || ':' || p_assign, jsonb_build_object('application_id', a.id));
    end if;
  end if;
  if nt is not null then
    if char_length(nt) > 1000 then raise exception 'Keep the note under 1,000 characters' using errcode = 'P0001'; end if;
    insert into team_application_log (application_id, by_id, by_name, kind, note) values (a.id, me, who, 'note', nt);
  end if;
  return jsonb_build_object('ok', true);
end; $$;

-- 15. Rights: the five page calls for signed-in users (each checks who), the bot's one for the service role, the rest for nobody.
do $$
declare f text;
begin
  foreach f in array array['team_step_no(text)', 'team_step_of(text, text)', 'team_step_word(text)', 'team_name_key(text)', 'team_tracker_scope()', 'team_tracker_day(text, boolean)',
      'team_people_say(uuid, uuid, text, text, text)', 'team_people_merge(uuid, uuid)', 'team_people_app_stage(uuid, text, text)', 'team_people_sales(uuid)',
      'team_people_sync(uuid)', 'team_people_json(uuid)', 'team_applications_stage_sync()', 'team_bot_tracker(uuid)', 'team_tracker()', 'team_tracker_change(uuid, jsonb)',
      'team_tracker_add(text, text, text)', 'team_tracker_rules(jsonb)', 'team_tracker_import(text, jsonb)', 'team_recruit_update(uuid, text, text, uuid, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['team_tracker()', 'team_tracker_change(uuid, jsonb)', 'team_tracker_add(text, text, text)', 'team_tracker_rules(jsonb)', 'team_tracker_import(text, jsonb)',
      'team_recruit_update(uuid, text, text, uuid, boolean)'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  grant execute on function public.team_bot_tracker(uuid) to service_role;
end $$;
