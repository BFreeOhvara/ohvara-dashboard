-- 322_p1158_number_bank — P1158: local presence and our own bank of numbers.
--
-- Brayden + Nate (Dec 12): a cold lead picks up a local number, not a business name. Ohvara keeps its own bank of
-- Twilio numbers, bought and retired from Admin › Numbers, used by the Dialer, rotated so no number gets flagged,
-- and quietly handed to agents as their own line.
--
--   Bank numbers        deedstone_numbers pool 'bank' (bought by the number-bank edge function, KINWARD PROTECT,
--                       on the Trust Hub business profile + SHAKEN/STIR + CNAM). New columns: area_code, state,
--                       status (active / resting / retired), carrier registry checkbox.
--   Caller ID per call  dialer_claim_next asks bank_pick: the number this lead already answered (sticky) → the
--                       agent's home number if it has the lead's area code → a pool number with the same area code →
--                       same state → the agent's home number → any pool number → the session's old number. Each
--                       number takes at most daily_cap (75) outbound calls a day; matches rotate (fewest calls today
--                       first). A number whose answer rate falls sharply rests for rest_days (3).
--   Sticky per lead     lead_numbers: the first time a lead answers (Dialer, a portal Call, or a call back in), the
--                       number they saw is kept for that agent and that phone. Later Dialer and portal calls use it.
--                       A client with none gets the agent's home number on a portal Call.
--   Home numbers        deedstone_agent_lines.home_number_id: given silently when the agent's Dialer + Text plan
--                       starts (their cell's area code, else their state; no match → an admin "Suggested buy").
--                       A team agent's own team number is their home. Leaving the plan releases it after 30 days.
--   Callbacks           a call to a bank number (or to any of ours, when we can tell) rings the agent who last called
--                       that person from it in the last 30 days, else the agent the lead is stuck to on it, else the
--                       number's home agent, on their "Call my phone" number (help-voice team.ts flow). Nobody → a
--                       neutral greeting with no names; if exactly one agent owns that lead they get a missed-call
--                       alert and any message. Main/reactivation numbers with no match keep going to the VA desk.
--   Buying              only through Admin › Numbers with the cost on screen, and only while number_bank_settings
--                       .buy_live is on (off here; Brayden turns it on after topping up Twilio).
--   Phase 2 (off)       suggest_live: area codes with 50+ uploaded leads we don't cover go on "Suggested buys".
--
-- NOT APPLIED until Brayden says yes. Additive: new tables/columns/functions, two widened checks, and new versions of
-- dialer_claim_next (315), deedstone_call_begin (255), team_through_take and team_inbound_start (298). sms_live untouched.

begin;

-- ── 1. Columns ──────────────────────────────────────────────────────────────────────────────────────────────────
do $$ declare r record; begin
  for r in select conname from pg_constraint where conrelid = 'public.deedstone_numbers'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%pool = ANY%' loop
    execute format('alter table public.deedstone_numbers drop constraint %I', r.conname);
  end loop;
  for r in select conname from pg_constraint where conrelid = 'public.deedstone_number_use'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%kind = ANY%' loop
    execute format('alter table public.deedstone_number_use drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.deedstone_numbers add constraint deedstone_numbers_pool_check
  check (pool in ('main', 'reactivation', 'team', 'bank'));
alter table public.deedstone_number_use add constraint deedstone_number_use_kind_check
  check (kind in ('agent_call', 'ai_call', 'va_call', 'transfer', 'code', 'team_in', 'dialer', 'bank_in'));

alter table public.deedstone_numbers
  add column if not exists area_code text generated always as (substr(phone, 3, 3)) stored,
  add column if not exists state text check (state is null or state ~ '^[A-Z]{2}$'),
  add column if not exists status text not null default 'active' check (status in ('active', 'resting', 'retired')),
  add column if not exists rest_until timestamptz,
  add column if not exists rest_reason text check (rest_reason is null or char_length(rest_reason) <= 200),
  add column if not exists rest_checked_at timestamptz,
  add column if not exists retired_at timestamptz,
  add column if not exists monthly_cents int check (monthly_cents is null or monthly_cents between 0 and 100000),
  add column if not exists carrier_registered boolean not null default false,
  add column if not exists carrier_registered_at timestamptz;
create index if not exists deedstone_numbers_bank_idx on public.deedstone_numbers (pool, area_code, state);
-- The numbers we own today are Texas (469). Twilio gives the state for every number bought from here on.
update public.deedstone_numbers set state = 'TX'
 where state is null and substr(phone, 3, 3) in ('214', '254', '281', '325', '346', '361', '409', '430', '432', '469', '512',
   '682', '713', '726', '737', '806', '817', '830', '832', '903', '915', '936', '940', '945', '956', '972', '979');

alter table public.deedstone_agent_lines
  add column if not exists home_number_id uuid references public.deedstone_numbers(id) on delete set null,
  add column if not exists home_at timestamptz,
  add column if not exists home_released_at timestamptz;
create unique index if not exists deedstone_agent_lines_home_idx on public.deedstone_agent_lines (home_number_id)
  where home_number_id is not null;

create index if not exists dialer_calls_from_idx on public.dialer_calls (from_number, created_at desc);
create index if not exists dialer_calls_phone_idx on public.dialer_calls (phone, created_at desc);
create index if not exists deedstone_calls_client_idx on public.deedstone_calls (client_phone, created_at desc);

-- ── 2. Tables ───────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.number_bank_settings (
  id                 boolean primary key default true check (id),
  daily_cap          int not null default 75 check (daily_cap between 5 and 500),         -- outbound calls a day per number
  rest_days          int not null default 3 check (rest_days between 1 and 30),
  rest_drop_pct      int not null default 50 check (rest_drop_pct between 10 and 90),     -- "drops sharply" = below half its usual rate
  rest_min_calls     int not null default 30 check (rest_min_calls between 5 and 1000),   -- calls needed before judging a rate
  callback_days      int not null default 30 check (callback_days between 1 and 365),
  release_days       int not null default 30 check (release_days between 0 and 365),
  monthly_cents      int not null default 115 check (monthly_cents between 0 and 10000),  -- Twilio US local, updated on every search
  per_state          int not null default 2 check (per_state between 1 and 10),           -- the starter set
  buy_live           boolean not null default false,                                      -- off until Brayden tops up Twilio
  suggest_live       boolean not null default false,                                      -- phase 2
  suggest_min_leads  int not null default 50 check (suggest_min_leads between 5 and 10000),
  registry           jsonb not null default jsonb_build_object(
                       'business_name', 'Ohvara', 'display_name', 'Kinward Protection', 'website', 'https://kinwardprotection.com',
                       'contact_name', '', 'contact_email', 'support@ohvara.com', 'contact_phone', '', 'street', '', 'city', '',
                       'state', '', 'zip', '', 'ein', '', 'industry', 'Insurance', 'call_purpose',
                       'Calls to people who asked about mortgage protection and life insurance'),
  updated_at         timestamptz not null default now()
);
insert into public.number_bank_settings (id) values (true) on conflict do nothing;
alter table public.number_bank_settings enable row level security;
revoke all on public.number_bank_settings from public, anon, authenticated;

create table if not exists public.lead_numbers (
  agent_id     uuid not null references public.profiles(id) on delete cascade,
  phone        text not null check (phone ~ '^\+1[2-9][0-9]{9}$'),
  number_id    uuid not null references public.deedstone_numbers(id) on delete cascade,
  answered_at  timestamptz not null default now(),
  last_at      timestamptz not null default now(),
  primary key (agent_id, phone)
);
create index if not exists lead_numbers_number_idx on public.lead_numbers (number_id, phone);
alter table public.lead_numbers enable row level security;
revoke all on public.lead_numbers from public, anon, authenticated;

create table if not exists public.number_bank_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid references public.profiles(id) on delete set null,
  action      text not null check (action in ('buy', 'retire', 'rest', 'wake', 'home_assign', 'home_release', 'register',
                                              'carrier_registered', 'settings', 'state', 'suggest', 'suggest_dismissed')),
  number_id   uuid references public.deedstone_numbers(id) on delete set null,
  phone       text,
  agent_id    uuid references public.profiles(id) on delete set null,
  cost_cents  int,
  detail      jsonb not null default '{}'::jsonb
);
create index if not exists number_bank_log_at_idx on public.number_bank_log (at desc);
alter table public.number_bank_log enable row level security;
revoke all on public.number_bank_log from public, anon, authenticated;

create table if not exists public.number_suggestions (
  id             uuid primary key default gen_random_uuid(),
  area_code      text check (area_code is null or area_code ~ '^[2-9][0-9]{2}$'),
  state          text check (state is null or state ~ '^[A-Z]{2}$'),
  reason         text not null check (reason in ('home', 'leads')),
  agent_id       uuid references public.profiles(id) on delete cascade,
  leads          int,
  monthly_cents  int,
  status         text not null default 'open' check (status in ('open', 'dismissed', 'bought')),
  created_at     timestamptz not null default now(),
  decided_at     timestamptz,
  decided_by     uuid references public.profiles(id) on delete set null,
  check (area_code is not null or state is not null)
);
create unique index if not exists number_suggestions_open_idx on public.number_suggestions
  (coalesce(area_code, ''), coalesce(state, ''), reason, coalesce(agent_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'open';
alter table public.number_suggestions enable row level security;
revoke all on public.number_suggestions from public, anon, authenticated;

insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort)
select t.type, t.roles, t.label, false, null, true, true, false, true, coalesce((select max(sort) from public.notification_types), 0) + t.k
  from (values ('bank_missed_call', array['agent'], 'A missed call on your Kinward line', 1),
               ('bank_number_rested', array['admin'], 'A bank number was rested (answer rate fell)', 2),
               ('bank_suggested_buy', array['admin'], 'A number to buy was suggested', 3)) t(type, roles, label, k)
 where not exists (select 1 from public.notification_types n where n.type = t.type);

-- ── 3. Helpers ──────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.bank_settings() returns public.number_bank_settings
language sql stable security definer set search_path = public as $$ select * from number_bank_settings where id $$;

-- A number the Dialer may place a cold call from right now: on, not retired, not resting, under the day's cap.
create or replace function public.bank_dial_ok(n public.deedstone_numbers) returns boolean
language sql stable security definer set search_path = public as $$
  select n.id is not null and n.active and n.status <> 'retired'
     and (n.status = 'active' or n.rest_until is null or n.rest_until <= now())
     and deedstone_today(n.id) < (select daily_cap from number_bank_settings where id)
$$;

-- A bank number nobody holds as their home number (a released home is held for release_days, for callbacks).
create or replace function public.bank_home_free(p_number uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from deedstone_agent_lines l where l.home_number_id = p_number
                        and (l.home_released_at is null
                             or l.home_released_at > now() - make_interval(days => (select release_days from number_bank_settings where id))))
$$;

-- The agent's home number: their team number on a team, else the bank number they were given (while held).
create or replace function public.bank_home_of(p_agent uuid) returns public.deedstone_numbers
language plpgsql stable security definer set search_path = public as $$
declare n deedstone_numbers;
begin
  n := team_number_of(p_agent);
  if n.id is not null then return n; end if;
  select x.* into n from deedstone_agent_lines l join deedstone_numbers x on x.id = l.home_number_id
   where l.agent_id = p_agent and x.active and x.status <> 'retired'
     and (l.home_released_at is null
          or l.home_released_at > now() - make_interval(days => (select release_days from number_bank_settings where id)));
  return n;
end; $$;

-- The number a known client already sees for this agent (sticky), else null.
create or replace function public.bank_sticky_of(p_agent uuid, p_phone text) returns public.deedstone_numbers
language sql stable security definer set search_path = public as $$
  select x.* from lead_numbers ln join deedstone_numbers x on x.id = ln.number_id
   where ln.agent_id = p_agent and ln.phone = sms_e164(p_phone) and x.active and x.status <> 'retired'
$$;

-- Caller ID for one Dialer call (step 3 of the brief). Null = no bank number fits: the caller keeps its old number.
create or replace function public.bank_pick(p_agent uuid, p_phone text, p_state text) returns public.deedstone_numbers
language plpgsql volatile security definer set search_path = public as $$
declare n deedstone_numbers; home deedstone_numbers; e text := sms_e164(p_phone); ac text := substr(sms_e164(p_phone), 3, 3);
        st text := upper(nullif(btrim(p_state), ''));
begin
  if p_agent is null or e is null then return null; end if;
  -- The number this lead already answered stays theirs (no cap, no rest: they know it).
  n := bank_sticky_of(p_agent, e);
  if n.id is not null then return n; end if;
  home := bank_home_of(p_agent);
  if home.id is not null and home.area_code = ac and bank_dial_ok(home) then return home; end if;
  select x.* into n from deedstone_numbers x
   where x.pool = 'bank' and x.area_code = ac and bank_dial_ok(x) and bank_home_free(x.id)
   order by deedstone_today(x.id), random() limit 1;
  if n.id is not null then return n; end if;
  if st is not null then
    select x.* into n from deedstone_numbers x
     where x.pool = 'bank' and x.state = st and bank_dial_ok(x) and bank_home_free(x.id)
     order by deedstone_today(x.id), random() limit 1;
    if n.id is not null then return n; end if;
  end if;
  if home.id is not null and bank_dial_ok(home) then return home; end if;
  select x.* into n from deedstone_numbers x
   where x.pool = 'bank' and bank_dial_ok(x) and bank_home_free(x.id)
   order by deedstone_today(x.id), random() limit 1;
  return n;
end; $$;

-- A lead answered (or called back and talked): the number they saw is kept for this agent. The first number wins.
create or replace function public.bank_stick(p_agent uuid, p_phone text, p_from text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare e text := sms_e164(p_phone); nid uuid;
begin
  if p_agent is null or e is null then return; end if;
  select id into nid from deedstone_numbers where phone = sms_e164(p_from);
  if nid is null then return; end if;
  insert into lead_numbers (agent_id, phone, number_id) values (p_agent, e, nid)
  on conflict (agent_id, phone) do update set last_at = now();
end; $$;

create or replace function public.bank_dialer_call_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'connected' and old.status is distinct from 'connected' then
    perform bank_stick(new.agent_id, new.phone, new.from_number);
  end if;
  if old.status = 'dialing' and new.status <> 'dialing' and new.from_number is not null then
    perform bank_rest_check(n.id) from deedstone_numbers n where n.phone = new.from_number and n.pool = 'bank';
  end if;
  return new;
end; $$;

create or replace function public.bank_deedstone_call_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'live' and (tg_op = 'INSERT' or old.status is distinct from 'live') then
    perform bank_stick(new.agent_id, new.client_phone, new.from_number);
  end if;
  return new;
end; $$;

-- Rest a bank number whose answer rate fell sharply: the last 2 days against its own 14 days before (or the bank's
-- 14-day rate while it's new). Checked at most once an hour per number, as its calls finish.
create or replace function public.bank_rest_check(p_number uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare n deedstone_numbers; s number_bank_settings := bank_settings(); rc int; ra int; bc int; ba int; rr numeric; br numeric;
begin
  select * into n from deedstone_numbers where id = p_number for update;
  if n.id is null or n.pool <> 'bank' or n.status <> 'active' then return false; end if;
  if n.rest_checked_at > now() - interval '1 hour' then return false; end if;
  update deedstone_numbers set rest_checked_at = now() where id = p_number;
  select count(*), count(*) filter (where status in ('connected', 'completed', 'abandoned')) into rc, ra
    from dialer_calls where from_number = n.phone and created_at > now() - interval '2 days' and status not in ('dialing', 'canceled');
  if rc < s.rest_min_calls then return false; end if;
  select count(*), count(*) filter (where status in ('connected', 'completed', 'abandoned')) into bc, ba
    from dialer_calls where from_number = n.phone and created_at between now() - interval '16 days' and now() - interval '2 days'
     and status not in ('dialing', 'canceled');
  if bc < s.rest_min_calls then
    select count(*), count(*) filter (where d.status in ('connected', 'completed', 'abandoned')) into bc, ba
      from dialer_calls d join deedstone_numbers x on x.phone = d.from_number and x.pool = 'bank'
     where d.created_at > now() - interval '14 days' and d.status not in ('dialing', 'canceled');
    if bc < s.rest_min_calls then return false; end if;
  end if;
  rr := ra::numeric / rc; br := ba::numeric / bc;
  if br > 0 and rr < br * (1 - s.rest_drop_pct / 100.0) then
    update deedstone_numbers set status = 'resting', rest_until = now() + make_interval(days => s.rest_days),
           rest_reason = 'Answer rate ' || round(rr * 100) || '% (usually ' || round(br * 100) || '%)', updated_at = now()
     where id = p_number;
    insert into number_bank_log (action, number_id, phone, detail)
    values ('rest', n.id, n.phone, jsonb_build_object('rate', round(rr * 100), 'usual', round(br * 100), 'calls', rc, 'days', s.rest_days));
    perform route_notify_admins('bank_number_rested', 'A number is resting',
      n.phone || ' answered ' || round(rr * 100) || '% of its last ' || rc || ' calls (usually ' || round(br * 100) || '%). It rests for '
        || s.rest_days || ' days; it may be marked as spam.', '/admin/numbers', 'bank_rest:' || n.id::text || ':' || deedstone_day(now())::text);
    return true;
  end if;
  return false;
end; $$;

-- A resting number whose days are up is active again (lazily, from the admin list and the pick's filter).
create or replace function public.bank_wake() returns int
language plpgsql volatile security definer set search_path = public as $$
declare k int;
begin
  with w as (update deedstone_numbers set status = 'active', rest_until = null, rest_reason = null, updated_at = now()
              where status = 'resting' and rest_until <= now() returning id, phone)
  insert into number_bank_log (action, number_id, phone) select 'wake', id, phone from w;
  get diagnostics k = row_count;
  return k;
end; $$;

drop trigger if exists bank_dialer_call on public.dialer_calls;
create trigger bank_dialer_call after update of status on public.dialer_calls
  for each row execute function public.bank_dialer_call_trg();
drop trigger if exists bank_deedstone_call on public.deedstone_calls;
create trigger bank_deedstone_call after insert or update of status on public.deedstone_calls
  for each row execute function public.bank_deedstone_call_trg();

-- ── 4. Home numbers (silent) ────────────────────────────────────────────────────────────────────────────────────
create or replace function public.bank_suggest(p_area text, p_state text, p_reason text, p_agent uuid, p_leads int default null) returns void
language plpgsql volatile security definer set search_path = public as $$
declare id_ uuid;
begin
  if p_area is null and p_state is null then return; end if;
  insert into number_suggestions (area_code, state, reason, agent_id, leads, monthly_cents)
  values (p_area, p_state, p_reason, p_agent, p_leads, (select monthly_cents from number_bank_settings where id))
  on conflict do nothing returning id into id_;
  if id_ is not null then
    insert into number_bank_log (action, agent_id, detail)
    values ('suggest', p_agent, jsonb_build_object('area_code', p_area, 'state', p_state, 'reason', p_reason, 'leads', p_leads));
    perform route_notify_admins('bank_suggested_buy', 'A number to buy',
      case when p_reason = 'home' then 'An agent on the Dialer has no number in ' || coalesce('area code ' || p_area, p_state) || '.'
           else coalesce(p_leads, 0) || ' leads in area code ' || p_area || ' and no number there.' end
        || ' See Suggested buys.', '/admin/numbers', 'bank_suggest:' || id_::text);
  end if;
end; $$;

create or replace function public.bank_home_assign(p_agent uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare l deedstone_agent_lines; n deedstone_numbers; cell text; ac text; st text;
begin
  if p_agent is null then return jsonb_build_object('ok', false); end if;
  n := team_number_of(p_agent);
  if n.id is not null then return jsonb_build_object('ok', true, 'number_id', n.id, 'team', true); end if;
  perform pg_advisory_xact_lock(hashtext('bank_home_assign'));
  select * into l from deedstone_agent_lines where agent_id = p_agent;
  -- Back on the plan within the hold: keep the same number.
  if l.home_number_id is not null then
    select * into n from deedstone_numbers where id = l.home_number_id and active and status <> 'retired';
    if n.id is not null and (l.home_released_at is null
        or l.home_released_at > now() - make_interval(days => (select release_days from number_bank_settings where id))) then
      update deedstone_agent_lines set home_released_at = null, updated_at = now() where agent_id = p_agent;
      return jsonb_build_object('ok', true, 'number_id', n.id, 'kept', true);
    end if;
  end if;
  cell := l.call_phone; ac := substr(cell, 3, 3);
  st := upper((select states[1] from agent_lead_settings where agent_id = p_agent));
  select x.* into n from deedstone_numbers x
   where x.pool = 'bank' and x.active and x.status <> 'retired' and x.area_code = ac and bank_home_free(x.id)
   order by deedstone_today(x.id), x.created_at limit 1;
  if n.id is null and st is not null then
    select x.* into n from deedstone_numbers x
     where x.pool = 'bank' and x.active and x.status <> 'retired' and x.state = st and bank_home_free(x.id)
     order by deedstone_today(x.id), x.created_at limit 1;
  end if;
  if n.id is null then
    perform bank_suggest(ac, case when ac is null then st end, 'home', p_agent);
    return jsonb_build_object('ok', false, 'reason', 'none', 'area_code', ac, 'state', st);
  end if;
  -- A home released long ago that still points here is cleared first (the unique index allows one holder).
  update deedstone_agent_lines set home_number_id = null, updated_at = now() where home_number_id = n.id and agent_id <> p_agent;
  insert into deedstone_agent_lines (agent_id, home_number_id, home_at) values (p_agent, n.id, now())
  on conflict (agent_id) do update set home_number_id = excluded.home_number_id, home_at = now(), home_released_at = null, updated_at = now();
  insert into number_bank_log (action, number_id, phone, agent_id) values ('home_assign', n.id, n.phone, p_agent);
  return jsonb_build_object('ok', true, 'number_id', n.id);
end; $$;

create or replace function public.bank_home_release(p_agent uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare l deedstone_agent_lines;
begin
  update deedstone_agent_lines set home_released_at = now(), updated_at = now()
   where agent_id = p_agent and home_number_id is not null and home_released_at is null returning * into l;
  if l.agent_id is not null then
    insert into number_bank_log (action, number_id, agent_id) values ('home_release', l.home_number_id, p_agent);
  end if;
end; $$;

-- The Dialer + Text plan starting (or coming back) gives a home number; ending releases it. Never blocks billing.
create or replace function public.bank_dialer_sub_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.status in ('active', 'canceling', 'past_due') and (tg_op = 'INSERT' or old.status = 'ended') then
      perform bank_home_assign(new.agent_id);
    elsif new.status = 'ended' and tg_op = 'UPDATE' and old.status <> 'ended' then
      perform bank_home_release(new.agent_id);
    end if;
  exception when others then
    raise warning 'bank home number for %: %', new.agent_id, sqlerrm;
  end;
  return new;
end; $$;
drop trigger if exists bank_dialer_sub on public.dialer_subscriptions;
create trigger bank_dialer_sub after insert or update of status on public.dialer_subscriptions
  for each row execute function public.bank_dialer_sub_trg();

-- ── 5. Caller ID on Dialer calls (dialer_claim_next, latest 315) ────────────────────────────────────────────────
create or replace function public.dialer_claim_next(p_session uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s dialer_sessions; st dialer_settings; rc reactivation_contacts; cid uuid; waiting int; ringing int;
        pk deedstone_numbers; from_ text;
begin
  select * into s from dialer_sessions where id = p_session for update;
  if s.id is null or s.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  if s.status <> 'live' then return jsonb_build_object('ok', false, 'reason', s.status); end if;
  if exists (select 1 from dialer_calls where session_id = p_session and (status = 'connected' or (status = 'completed' and outcome is null))) then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;
  select count(*) into ringing from dialer_calls where session_id = p_session and status = 'dialing';
  if ringing >= dialer_lines_for(s.agent_id) then return jsonb_build_object('ok', false, 'reason', 'busy', 'ringing', ringing); end if;
  if not exists (select 1 from dialer_subscriptions where agent_id = s.agent_id and status in ('active', 'canceling')) then
    return jsonb_build_object('ok', false, 'reason', 'no_dialer');
  end if;
  select * into st from dialer_settings where id;
  select c.* into rc from reactivation_contacts c join reactivation_lists l on l.id = c.list_id
   where l.agent_id = s.agent_id and l.status = 'working' and l.mode in ('dialer', 'both')
     and not exists (select 1 from dialer_calls x where x.contact_id = c.id and x.status in ('dialing', 'connected'))
     and dialer_can_call(c, st.max_tries)
   order by (select call_window_close(r, now()) from state_call_rules r where r.state = c.state),
            c.dial_tries, coalesce(c.dial_last_at, c.created_at), c.created_at
   limit 1 for update of c skip locked;
  if rc.id is null then
    select count(*) into waiting from reactivation_contacts c join reactivation_lists l on l.id = c.list_id
     where l.agent_id = s.agent_id and l.status = 'working' and l.mode in ('dialer', 'both')
       and c.status in ('queued', 'texting', 'link_sent', 'no_answer') and c.spoken_at is null and c.dial_tries < st.max_tries
       and not sms_blocked(c.phone);
    return jsonb_build_object('ok', false, 'reason', case when ringing > 0 then 'busy' when waiting > 0 then 'later' else 'none' end,
                              'waiting', waiting, 'ringing', ringing);
  end if;
  -- P1158: local presence. The bank picks the caller ID for this lead; nothing in the bank fits → the old number.
  pk := bank_pick(s.agent_id, rc.phone, rc.state);
  from_ := coalesce(pk.phone, s.from_number);
  insert into dialer_calls (session_id, agent_id, contact_id, list_id, lead_id, phone, from_number, prev_dial_last_at)
  values (p_session, s.agent_id, rc.id, rc.list_id, rc.lead_id, rc.phone, from_, rc.dial_last_at)
  returning id into cid;
  if pk.id is not null then
    insert into deedstone_number_use (number_id, kind, agent_id, ref) values (pk.id, 'dialer', s.agent_id, cid::text);
  end if;
  update reactivation_contacts set dial_tries = dial_tries + 1, dial_last_at = now(), last_called_at = now(), updated_at = now() where id = rc.id;
  insert into call_attempts (phone, lead_id) values (rc.phone, rc.lead_id);
  return jsonb_build_object('ok', true, 'call_id', cid, 'phone', rc.phone, 'from', from_, 'ring_secs', st.ring_secs);
end;
$$;
revoke all on function public.dialer_claim_next(uuid) from public, anon, authenticated;
grant execute on function public.dialer_claim_next(uuid) to service_role;

-- ── 6. A portal Call (deedstone_call_begin, latest 255): the number the client already knows ───────────────────
create or replace function public.deedstone_call_begin(p_agent uuid, p_lead uuid, p_policy uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me   profiles;
  l    leads;
  p    policies;
  dl   deedstone_agent_lines;
  phone text;
  st   text;
  nm   text;
  chk  record;
  num  jsonb;
  id_  uuid;
  pk   deedstone_numbers;
begin
  select * into me from profiles where id = p_agent;
  if me.id is null or me.role::text <> 'agent' or not coalesce(me.is_active, true) then
    return jsonb_build_object('ok', false, 'reason', 'not_agent');
  end if;
  if coalesce(me.is_demo, false) then return jsonb_build_object('ok', false, 'reason', 'demo'); end if;
  if p_policy is not null then
    select * into p from policies where id = p_policy;
    if p.id is null or p.agent_id <> p_agent then return jsonb_build_object('ok', false, 'reason', 'not_yours'); end if;
    if coalesce(p.is_demo, false) then return jsonb_build_object('ok', false, 'reason', 'demo'); end if;
    phone := sms_e164(p.client_phone); st := p.state; nm := trim(p.client_first_name || ' ' || p.client_last_name);
  elsif p_lead is not null then
    select * into l from leads where id = p_lead;
    if l.id is null or l.assigned_rep_id is distinct from p_agent then return jsonb_build_object('ok', false, 'reason', 'not_yours'); end if;
    phone := sms_e164(l.phone); st := l.state; nm := coalesce(l.contact_name, l.business_name);
  else
    return jsonb_build_object('ok', false, 'reason', 'no_task');
  end if;
  if phone is null then return jsonb_build_object('ok', false, 'reason', 'no_phone'); end if;

  select * into dl from deedstone_agent_lines where agent_id = p_agent;
  if dl.call_phone is null then return jsonb_build_object('ok', false, 'reason', 'no_agent_phone'); end if;

  select * into chk from predial_eval(phone, st, p_lead, 'call', now(), p_policy, false);
  if not chk.ok then return jsonb_build_object('ok', false, 'reason', chk.reason, 'next_at', chk.next_at); end if;

  -- One call at a time per agent: an open one older than 10 minutes is stale and closed here.
  update deedstone_calls set status = 'ended', end_reason = 'stale', ended_at = now()
   where agent_id = p_agent and status <> 'ended' and created_at < now() - interval '10 minutes';
  if exists (select 1 from deedstone_calls where agent_id = p_agent and status <> 'ended') then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;

  -- P1158: the number this client already saw from this agent, else the agent's home number, else as before.
  pk := bank_sticky_of(p_agent, phone);
  if pk.id is null then pk := bank_home_of(p_agent); end if;
  if pk.id is not null then
    insert into deedstone_number_use (number_id, kind, agent_id, ref) values (pk.id, 'agent_call', p_agent, coalesce(p_policy, p_lead)::text);
    num := jsonb_build_object('phone', pk.phone, 'number_id', pk.id, 'pool', pk.pool);
  else
    num := deedstone_from(p_agent, 'agent_call', coalesce(p_policy, p_lead)::text);
  end if;
  if num is null or num ->> 'phone' is null then return jsonb_build_object('ok', false, 'reason', 'no_number'); end if;
  insert into deedstone_calls (agent_id, lead_id, policy_id, number_id, from_number, agent_phone, client_phone, client_name, state)
  values (p_agent, p_lead, p_policy, (num ->> 'number_id')::uuid, num ->> 'phone', dl.call_phone, phone, nm, upper(nullif(trim(st), '')))
  returning id into id_;
  return jsonb_build_object('ok', true, 'call_id', id_, 'from', num ->> 'phone', 'agent_phone', dl.call_phone,
                            'client_phone', phone, 'name', nm);
end;
$$;
revoke all on function public.deedstone_call_begin(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.deedstone_call_begin(uuid, uuid, uuid) to service_role;

-- ── 7. Calls in ─────────────────────────────────────────────────────────────────────────────────────────────────
-- Who a call to one of our numbers is for. Only ever one agent, and only one we can prove: the agent who last called
-- this person from this number (callback_days), else the agent this person is stuck to on it, else (bank numbers)
-- the number's home agent. Inactive agents never match.
create or replace function public.bank_callback_agent(p_number uuid, p_caller text)
returns table (agent_id uuid, how text) language plpgsql stable security definer set search_path = public as $$
declare n deedstone_numbers; e text := sms_e164(p_caller); cb_days int := (select callback_days from number_bank_settings where id); a uuid;
begin
  select * into n from deedstone_numbers where id = p_number;
  if n.id is null then return; end if;
  if e is not null then
    select x.agent_id into a from (
      select d.agent_id, d.created_at from dialer_calls d
       where d.from_number = n.phone and d.phone = e and d.created_at > now() - make_interval(days => cb_days)
      union all
      select c.agent_id, c.created_at from deedstone_calls c
       where c.direction = 'out' and c.from_number = n.phone and c.client_phone = e and c.created_at > now() - make_interval(days => cb_days)
    ) x join profiles pr on pr.id = x.agent_id and coalesce(pr.is_active, true)
    order by x.created_at desc limit 1;
    if a is not null then agent_id := a; how := 'last_call'; return next; return; end if;
    select ln.agent_id into a from lead_numbers ln join profiles pr on pr.id = ln.agent_id and coalesce(pr.is_active, true)
     where ln.number_id = n.id and ln.phone = e order by ln.last_at desc limit 1;
    if a is not null then agent_id := a; how := 'sticky'; return next; return; end if;
  end if;
  if n.pool = 'bank' then
    select l.agent_id into a from deedstone_agent_lines l join profiles pr on pr.id = l.agent_id and coalesce(pr.is_active, true)
     where l.home_number_id = n.id
       and (l.home_released_at is null or l.home_released_at > now() - make_interval(days => (select release_days from number_bank_settings where id)));
    if a is not null then agent_id := a; how := 'home'; return next; end if;
  end if;
end; $$;

-- The one agent whose lead or client this phone is (for the missed-call alert). Two or more → nobody.
create or replace function public.bank_lead_owner(p_caller text) returns uuid
language sql stable security definer set search_path = public as $$
  select case when count(distinct a) = 1 then min(a::text)::uuid end from (
    select assigned_rep_id a from leads where assigned_rep_id is not null and sms_e164(phone) = sms_e164(p_caller)
    union all select agent_id from reactivation_contacts where agent_id is not null and phone = sms_e164(p_caller)
    union all select agent_id from policies where agent_id is not null and sms_e164(client_phone) = sms_e164(p_caller)
  ) o where sms_e164(p_caller) is not null
$$;

create or replace function public.bank_caller_name(p_agent uuid, p_caller text, out lead_id uuid, out policy_id uuid, out name text)
language plpgsql stable security definer set search_path = public as $$
declare e text := sms_e164(p_caller);
begin
  if e is null or p_agent is null then return; end if;
  select p.id, trim(p.client_first_name || ' ' || p.client_last_name) into policy_id, name
    from policies p where p.agent_id = p_agent and sms_e164(p.client_phone) = e order by p.created_at desc limit 1;
  if policy_id is not null then return; end if;
  select l.id, coalesce(l.contact_name, l.business_name) into lead_id, name
    from leads l where l.assigned_rep_id = p_agent and sms_e164(l.phone) = e order by l.created_at desc limit 1;
  if name is not null then return; end if;
  select c.lead_id, nullif(trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')), '') into lead_id, name
    from reactivation_contacts c where c.agent_id = p_agent and c.phone = e order by c.created_at desc limit 1;
end; $$;

-- A call in to a bank number (or to a main number we can match): the same shape as team_inbound_start, so help-voice's
-- team flow rings the agent's cell, or plays voicemail. neutral = nobody matched: a greeting with no names.
create or replace function public.bank_inbound_start(p_call_sid text, p_caller text, n public.deedstone_numbers) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare e text := sms_e164(p_caller); m_agent uuid; m_how text; who uuid; dl deedstone_agent_lines; cn record; c deedstone_calls; id_ uuid; go boolean;
begin
  select * into c from deedstone_calls where inbound_sid = p_call_sid;
  if c.id is not null then
    return jsonb_build_object('team_number', true, 'call_id', c.id, 'conference', c.conference, 'again', true,
                              'neutral', c.end_reason = 'no_match');
  end if;
  select x.agent_id, x.how into m_agent, m_how from bank_callback_agent(n.id, e) x limit 1;
  if m_agent is null and n.pool <> 'bank' then return jsonb_build_object('team_number', false); end if;
  insert into deedstone_number_use (number_id, kind, agent_id, ref) values (n.id, 'bank_in', m_agent, p_call_sid);
  if m_agent is null then
    who := bank_lead_owner(e);
    if who is null then return jsonb_build_object('team_number', true, 'neutral', true, 'call_id', null); end if;
    select * into cn from bank_caller_name(who, e);
    insert into deedstone_calls (agent_id, lead_id, policy_id, number_id, from_number, client_phone, client_name, status, direction,
                                 inbound_sid, end_reason, ended_at)
    values (who, cn.lead_id, cn.policy_id, n.id, n.phone, coalesce(e, 'unknown'), cn.name, 'ended', 'in', p_call_sid, 'no_match', now())
    returning id into id_;
    perform notify(who, 'bank_missed_call', 'Missed call from ' || coalesce(nullif(cn.name, ''), e),
      'They called a Kinward number back. Call them from their card.',
      case when cn.policy_id is not null then '/clients' when cn.lead_id is not null then '/leads?lead=' || cn.lead_id else '/leads' end,
      true, 'bank_missed:' || p_call_sid, jsonb_build_object('call_id', id_, 'phone', e));
    return jsonb_build_object('team_number', true, 'neutral', true, 'call_id', id_);
  end if;
  select * into dl from deedstone_agent_lines where agent_id = m_agent;
  select * into cn from bank_caller_name(m_agent, e);
  go := dl.call_phone is not null and agent_in_working_hours(m_agent, now());
  insert into deedstone_calls (agent_id, lead_id, policy_id, number_id, from_number, agent_phone, client_phone, client_name,
                               status, direction, team_id, inbound_sid)
  values (m_agent, cn.lead_id, cn.policy_id, n.id, n.phone, dl.call_phone, coalesce(e, 'unknown'), cn.name,
          case when go then 'ringing_agent' else 'ended' end, 'in', agent_team_of(m_agent), p_call_sid)
  returning id into id_;
  update deedstone_calls set conference = 'team-' || id_, end_reason = case when go then null else 'after_hours' end,
         ended_at = case when go then null else now() end where id = id_;
  return jsonb_build_object('team_number', true, 'call_id', id_, 'conference', 'team-' || id_, 'ring', go,
    'agent_phone', dl.call_phone, 'name', cn.name, 'number', n.phone, 'missed_to', 'voicemail', 'how', m_how,
    'notice', agent_team_of(m_agent) is not null,
    'agent_name', (select split_part(coalesce(nullif(btrim(full_name), ''), 'Your agent'), ' ', 1) from profiles where id = m_agent));
end; $$;

-- team_through_take (latest 298) + P1158: a bank number (or a main number with a match) goes on to team_inbound_start.
create or replace function public.team_through_take(p_from text, p_to text, p_call_sid text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n deedstone_numbers; ph text; c deedstone_calls; r jsonb;
begin
  select * into n from deedstone_numbers where phone = sms_e164(p_to) and active;
  if n.id is null then return jsonb_build_object('team_number', false); end if;
  if n.pool <> 'team' then
    if n.pool = 'bank' or exists (select 1 from bank_callback_agent(n.id, p_from)) then
      return jsonb_build_object('team_number', true, 'agent', false, 'bank', true);
    end if;
    return jsonb_build_object('team_number', false);
  end if;
  select call_phone into ph from deedstone_agent_lines where agent_id = n.agent_id;
  if ph is null or ph <> sms_e164(p_from) then return jsonb_build_object('team_number', true, 'agent', false, 'agent_id', n.agent_id); end if;
  select * into c from deedstone_calls where agent_id = n.agent_id and status = 'dial_wait' and dial_by >= now()
   order by created_at desc limit 1 for update;
  if c.id is null then return jsonb_build_object('team_number', true, 'agent', true, 'pending', false); end if;
  update deedstone_calls set agent_call_sid = p_call_sid where id = c.id;
  r := deedstone_call_connect(c.id);
  return jsonb_build_object('team_number', true, 'agent', true, 'pending', true, 'call_id', c.id) || r;
end; $$;

-- team_inbound_start (latest 298) + P1158: numbers outside the team pool go to bank_inbound_start.
create or replace function public.team_inbound_start(p_call_sid text, p_caller text, p_to text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n deedstone_numbers; e text := sms_e164(p_caller); dl deedstone_agent_lines; pol policies; lead uuid; nm text;
        c deedstone_calls; id_ uuid; go boolean;
begin
  select * into n from deedstone_numbers where phone = sms_e164(p_to) and active;
  if n.id is null then return jsonb_build_object('team_number', false); end if;
  if n.pool <> 'team' then return bank_inbound_start(p_call_sid, p_caller, n); end if;
  select * into c from deedstone_calls where inbound_sid = p_call_sid;
  if c.id is not null then
    return jsonb_build_object('team_number', true, 'call_id', c.id, 'conference', c.conference, 'again', true);
  end if;
  select * into dl from deedstone_agent_lines where agent_id = n.agent_id;
  if e is not null then
    select * into pol from policies where agent_id = n.agent_id and sms_e164(client_phone) = e order by created_at desc limit 1;
    if pol.id is not null then nm := trim(pol.client_first_name || ' ' || pol.client_last_name);
    else
      select id, coalesce(contact_name, business_name) into lead, nm from leads
       where assigned_rep_id = n.agent_id and sms_e164(phone) = e order by created_at desc limit 1;
    end if;
  end if;
  go := dl.call_phone is not null and agent_in_working_hours(n.agent_id, now());
  insert into deedstone_calls (agent_id, lead_id, policy_id, number_id, from_number, agent_phone, client_phone, client_name, state,
                               status, direction, team_id, inbound_sid)
  values (n.agent_id, lead, pol.id, n.id, n.phone, dl.call_phone, coalesce(e, 'unknown'), nm, pol.state,
          case when go then 'ringing_agent' else 'ended' end, 'in', agent_team_of(n.agent_id), p_call_sid)
  returning id into id_;
  update deedstone_calls set conference = 'team-' || id_, end_reason = case when go then null else 'after_hours' end,
         ended_at = case when go then null else now() end where id = id_;
  insert into deedstone_number_use (number_id, kind, agent_id, ref) values (n.id, 'team_in', n.agent_id, p_call_sid);
  return jsonb_build_object('team_number', true, 'call_id', id_, 'conference', 'team-' || id_, 'ring', go,
    'agent_phone', dl.call_phone, 'name', nm, 'number', n.phone,
    'missed_to', case when dl.missed_to = 'servicing' and servicing_active(n.agent_id) then 'servicing' else 'voicemail' end,
    'agent_name', (select split_part(coalesce(nullif(btrim(full_name), ''), 'Your agent'), ' ', 1) from profiles where id = n.agent_id));
end; $$;

-- ── 8. Phase 2 (off): suggested buys from uploaded leads ────────────────────────────────────────────────────────
create or replace function public.bank_suggest_scan() returns int
language plpgsql volatile security definer set search_path = public as $$
declare s number_bank_settings := bank_settings(); r record; k int := 0;
begin
  if not s.suggest_live then return 0; end if;
  for r in
    select c.agent_id, substr(c.phone, 3, 3) ac, max(upper(c.state)) st, count(*)::int k
      from reactivation_contacts c
     where c.agent_id is not null and c.phone ~ '^\+1[2-9][0-9]{9}$' and c.created_at > now() - interval '90 days'
     group by c.agent_id, substr(c.phone, 3, 3)
    having count(*) >= s.suggest_min_leads
  loop
    if not exists (select 1 from deedstone_numbers x where x.area_code = r.ac and x.status <> 'retired' and x.active and x.pool in ('bank', 'team'))
       and not exists (select 1 from number_suggestions g where g.area_code = r.ac and g.reason = 'leads' and g.status = 'dismissed'
                         and g.decided_at > now() - interval '30 days') then
      perform bank_suggest(r.ac, case when r.st ~ '^[A-Z]{2}$' then r.st end, 'leads', r.agent_id, r.k);
      k := k + 1;
    end if;
  end loop;
  return k;
end; $$;

-- ── 9. Admin › Numbers ──────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.admin_number_bank() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s number_bank_settings;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  perform bank_wake();
  perform bank_suggest_scan();
  s := bank_settings();
  return jsonb_build_object(
    'settings', to_jsonb(s) - 'id',
    'numbers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', n.id, 'phone', n.phone, 'area_code', n.area_code, 'state', n.state, 'pool', n.pool, 'label', n.label, 'status', n.status,
        'active', n.active, 'rest_until', n.rest_until, 'rest_reason', n.rest_reason, 'caller_name', n.caller_name,
        'registration', n.registration, 'carrier_registered', n.carrier_registered, 'twilio', n.twilio_sid is not null,
        'monthly_cents', n.monthly_cents, 'created_at', n.created_at, 'retired_at', n.retired_at,
        'assigned', case
          when n.pool = 'team' then jsonb_build_object('kind', 'agent', 'agent_id', n.agent_id, 'name', (select full_name from profiles where id = n.agent_id), 'team', true)
          when h.agent_id is not null then jsonb_build_object('kind', 'agent', 'agent_id', h.agent_id, 'name', h.full_name,
                                                              'released_at', h.home_released_at)
          when n.pool = 'bank' then jsonb_build_object('kind', 'pool')
          else jsonb_build_object('kind', n.pool) end,
        'today', deedstone_today(n.id),
        'week', (select count(*) from deedstone_number_use u where u.number_id = n.id and u.at > now() - interval '7 days'
                   and u.kind not in ('team_in', 'bank_in')),
        'answered7', (select count(*) filter (where d.status in ('connected', 'completed', 'abandoned')) from dialer_calls d
                        where d.from_number = n.phone and d.created_at > now() - interval '7 days'),
        'finished7', (select count(*) filter (where d.status not in ('dialing', 'canceled')) from dialer_calls d
                        where d.from_number = n.phone and d.created_at > now() - interval '7 days'),
        'sticky', (select count(*) from lead_numbers ln where ln.number_id = n.id))
      order by (n.status = 'retired'), n.pool <> 'bank', n.state nulls last, n.phone)
      from deedstone_numbers n
      left join lateral (select l.agent_id, l.home_released_at, p.full_name from deedstone_agent_lines l join profiles p on p.id = l.agent_id
                          where l.home_number_id = n.id
                            and (l.home_released_at is null or l.home_released_at > now() - make_interval(days => s.release_days)) limit 1) h on true
      where n.pool in ('bank', 'main', 'team', 'reactivation')), '[]'::jsonb),
    'suggestions', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'area_code', g.area_code, 'state', g.state, 'reason', g.reason,
        'agent_id', g.agent_id, 'agent', (select full_name from profiles where id = g.agent_id), 'leads', g.leads,
        'monthly_cents', coalesce(g.monthly_cents, s.monthly_cents), 'created_at', g.created_at) order by g.created_at desc)
      from number_suggestions g where g.status = 'open'), '[]'::jsonb),
    'waiting_agents', (select count(*) from dialer_subscriptions ds where ds.status in ('active', 'canceling', 'past_due')
                         and (bank_home_of(ds.agent_id)).id is null),
    'log', coalesce((select jsonb_agg(jsonb_build_object('at', g.at, 'action', g.action, 'phone', g.phone, 'cost_cents', g.cost_cents,
        'by', (select full_name from profiles where id = g.actor), 'agent', (select full_name from profiles where id = g.agent_id),
        'detail', g.detail) order by g.at desc)
      from (select * from number_bank_log order by at desc limit 60) g), '[]'::jsonb));
end; $$;

create or replace function public.admin_bank_settings_save(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s number_bank_settings;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  update number_bank_settings set
    daily_cap = coalesce((p ->> 'daily_cap')::int, daily_cap),
    rest_days = coalesce((p ->> 'rest_days')::int, rest_days),
    rest_drop_pct = coalesce((p ->> 'rest_drop_pct')::int, rest_drop_pct),
    per_state = coalesce((p ->> 'per_state')::int, per_state),
    buy_live = coalesce((p ->> 'buy_live')::boolean, buy_live),
    suggest_live = coalesce((p ->> 'suggest_live')::boolean, suggest_live),
    suggest_min_leads = coalesce((p ->> 'suggest_min_leads')::int, suggest_min_leads),
    registry = case when jsonb_typeof(p -> 'registry') = 'object' then registry || (p -> 'registry') else registry end,
    updated_at = now()
  where id returning * into s;
  insert into number_bank_log (action, actor, detail) values ('settings', auth.uid(), p - 'registry'
    || case when p ? 'registry' then jsonb_build_object('registry', 'changed') else '{}'::jsonb end);
  return to_jsonb(s) - 'id';
end; $$;

-- State, the carrier-registry checkbox, and a manual rest / wake.
create or replace function public.admin_bank_number_set(p_id uuid, p_state text default null, p_carrier_registered boolean default null,
  p_status text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare n deedstone_numbers; s number_bank_settings := bank_settings();
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into n from deedstone_numbers where id = p_id for update;
  if n.id is null then raise exception 'Number not found' using errcode = 'P0002'; end if;
  if p_state is not null then
    if upper(btrim(p_state)) !~ '^[A-Z]{2}$' then raise exception 'Use a 2-letter state' using errcode = '22023'; end if;
    update deedstone_numbers set state = upper(btrim(p_state)), updated_at = now() where id = p_id;
    insert into number_bank_log (action, actor, number_id, phone, detail) values ('state', auth.uid(), n.id, n.phone, jsonb_build_object('state', upper(btrim(p_state))));
  end if;
  if p_carrier_registered is not null and p_carrier_registered is distinct from n.carrier_registered then
    update deedstone_numbers set carrier_registered = p_carrier_registered,
           carrier_registered_at = case when p_carrier_registered then now() end, updated_at = now() where id = p_id;
    insert into number_bank_log (action, actor, number_id, phone, detail)
    values ('carrier_registered', auth.uid(), n.id, n.phone, jsonb_build_object('on', p_carrier_registered));
  end if;
  if p_status is not null then
    if n.status = 'retired' then raise exception 'That number is retired' using errcode = '22023'; end if;
    if p_status = 'resting' then
      update deedstone_numbers set status = 'resting', rest_until = now() + make_interval(days => s.rest_days),
             rest_reason = 'Rested by an admin', updated_at = now() where id = p_id;
      insert into number_bank_log (action, actor, number_id, phone, detail) values ('rest', auth.uid(), n.id, n.phone, jsonb_build_object('manual', true));
    elsif p_status = 'active' then
      update deedstone_numbers set status = 'active', rest_until = null, rest_reason = null, updated_at = now() where id = p_id;
      insert into number_bank_log (action, actor, number_id, phone, detail) values ('wake', auth.uid(), n.id, n.phone, jsonb_build_object('manual', true));
    else
      raise exception 'Pick active or resting' using errcode = '22023';
    end if;
  end if;
  return jsonb_build_object('ok', true);
end; $$;

create or replace function public.admin_bank_suggestion_dismiss(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare g number_suggestions;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  update number_suggestions set status = 'dismissed', decided_at = now(), decided_by = auth.uid() where id = p_id and status = 'open' returning * into g;
  if g.id is null then raise exception 'Not found' using errcode = 'P0002'; end if;
  insert into number_bank_log (action, actor, agent_id, detail) values ('suggest_dismissed', auth.uid(), g.agent_id,
    jsonb_build_object('area_code', g.area_code, 'state', g.state, 'reason', g.reason));
  return jsonb_build_object('ok', true);
end; $$;

-- ── 10. Service (number-bank edge function) ─────────────────────────────────────────────────────────────────────
create or replace function public.bank_price_seen(p_cents int) returns void
language sql volatile security definer set search_path = public as $$
  update number_bank_settings set monthly_cents = p_cents, updated_at = now() where id and p_cents between 1 and 10000 and monthly_cents <> p_cents
$$;

-- A number Twilio just sold us. Agents waiting for a home number in its area code (or state) get it first.
create or replace function public.bank_number_saved(p_phone text, p_twilio_sid text, p_state text, p_cents int, p_actor uuid,
  p_suggestion uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare n deedstone_numbers; e text := sms_e164(p_phone); g record; r jsonb;
begin
  if e is null then raise exception 'Bad number' using errcode = '22023'; end if;
  insert into deedstone_numbers (phone, label, caller_name, active, sort, created_by, pool, twilio_sid, state, monthly_cents)
  values (e, 'Bank ' || substr(e, 3, 3), 'KINWARD PROTECT', true, coalesce((select max(sort) + 1 from deedstone_numbers), 0), p_actor, 'bank',
          p_twilio_sid, case when upper(p_state) ~ '^[A-Z]{2}$' then upper(p_state) end, p_cents)
  on conflict (phone) do update set pool = 'bank', twilio_sid = excluded.twilio_sid, active = true, status = 'active', retired_at = null,
         state = coalesce(excluded.state, deedstone_numbers.state), monthly_cents = excluded.monthly_cents, updated_at = now()
  returning * into n;
  insert into number_bank_log (action, actor, number_id, phone, cost_cents, detail)
  values ('buy', p_actor, n.id, n.phone, p_cents, jsonb_build_object('state', n.state, 'suggestion', p_suggestion));
  update number_suggestions set status = 'bought', decided_at = now(), decided_by = p_actor where id = p_suggestion and status = 'open';
  for g in select * from number_suggestions where status = 'open' and reason = 'home' and agent_id is not null
             and (area_code = n.area_code or (area_code is null and state = n.state)) order by created_at loop
    r := bank_home_assign(g.agent_id);
    if coalesce((r ->> 'ok')::boolean, false) then
      update number_suggestions set status = 'bought', decided_at = now(), decided_by = p_actor where id = g.id;
      exit;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'number_id', n.id, 'phone', n.phone, 'state', n.state);
end; $$;

create or replace function public.bank_number_retired(p_id uuid, p_actor uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare n deedstone_numbers; who uuid;
begin
  update deedstone_numbers set status = 'retired', active = false, retired_at = now(), updated_at = now()
   where id = p_id and pool = 'bank' and status <> 'retired' returning * into n;
  if n.id is null then raise exception 'Only bank numbers that are still on can be retired' using errcode = '22023'; end if;
  update deedstone_agent_lines set home_number_id = null, updated_at = now() where home_number_id = p_id returning agent_id into who;
  insert into number_bank_log (action, actor, number_id, phone, agent_id) values ('retire', p_actor, n.id, n.phone, who);
  -- The agent who held it gets another (silently) if their plan is on.
  if who is not null and exists (select 1 from dialer_subscriptions where agent_id = who and status in ('active', 'canceling', 'past_due')) then
    perform bank_home_assign(who);
  end if;
  return jsonb_build_object('ok', true, 'agent_id', who);
end; $$;

create or replace function public.bank_registration_saved(p_id uuid, p_reg jsonb, p_actor uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  update deedstone_numbers set registration = coalesce(p_reg, '{}'::jsonb), registration_at = now(), updated_at = now() where id = p_id;
  insert into number_bank_log (action, actor, number_id, phone, detail)
  select 'register', p_actor, id, phone, coalesce(p_reg, '{}'::jsonb) from deedstone_numbers where id = p_id;
end; $$;

-- Existing Dialer plans get their home number now (none today; harmless when the bank is empty).
do $$ declare a uuid; begin
  for a in select agent_id from dialer_subscriptions where status in ('active', 'canceling', 'past_due') loop
    perform public.bank_home_assign(a);
  end loop;
end $$;

-- ── 11. Grants ──────────────────────────────────────────────────────────────────────────────────────────────────
do $$ declare f text; begin
  foreach f in array array[
    'bank_settings()', 'bank_dial_ok(public.deedstone_numbers)', 'bank_home_free(uuid)', 'bank_home_of(uuid)', 'bank_sticky_of(uuid, text)',
    'bank_pick(uuid, text, text)', 'bank_stick(uuid, text, text)', 'bank_dialer_call_trg()', 'bank_deedstone_call_trg()',
    'bank_rest_check(uuid)', 'bank_wake()', 'bank_suggest(text, text, text, uuid, int)', 'bank_home_assign(uuid)', 'bank_home_release(uuid)',
    'bank_dialer_sub_trg()', 'bank_callback_agent(uuid, text)', 'bank_lead_owner(text)', 'bank_caller_name(uuid, text)',
    'bank_inbound_start(text, text, public.deedstone_numbers)', 'team_through_take(text, text, text)', 'team_inbound_start(text, text, text)',
    'bank_suggest_scan()', 'bank_price_seen(int)', 'bank_number_saved(text, text, text, int, uuid, uuid)', 'bank_number_retired(uuid, uuid)',
    'bank_registration_saved(uuid, jsonb, uuid)',
    'admin_number_bank()', 'admin_bank_settings_save(jsonb)', 'admin_bank_number_set(uuid, text, boolean, text)', 'admin_bank_suggestion_dismiss(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['admin_number_bank()', 'admin_bank_settings_save(jsonb)', 'admin_bank_number_set(uuid, text, boolean, text)',
                           'admin_bank_suggestion_dismiss(uuid)'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
