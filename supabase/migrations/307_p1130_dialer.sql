-- 307_p1130_dialer — P1130 Parts B + C: the Dialer (Texts / Dialer / Both) and its add-on.
--
-- Brayden (Dec 6): "an agent who just turns the leads on, and we call them... once we get a pickup, they just connect
-- through... they don't have to manually type any numbers in... if we could only do 1 at a time for now, that's fine."
--
-- How it runs (edge functions dialer-call + dialer-voice, shared logic in _shared/dialer.ts):
--   Start dialing → a session. Phone app: call-through (their phone dials their Kinward number within 60 s; help-voice
--   hands that call to dialer-voice). Desktop: we ring their verified cell once and they stay on. The agent sits in
--   conference 'dialer-<session>'. We dial ONE lead at a time (Lines at once = 1) with Twilio answering-machine
--   detection: machines and no-answers are skipped; a human joins the agent's conference at once with the lead's card
--   on the agent's screen. After each call the agent taps No answer / Follow up / Not interested / Sold, then the next
--   call starts. Pause and Stop always work.
-- Rules (dialer_claim_next): 8 AM–9 PM in the lead's own time zone (state_call_rules via call_window_ok, so stricter
-- state hours win); never anyone opted out, on our do-not-call list or marked Not interested; up to max_tries tries
-- (admin, default 3) on different days in the lead's time zone; once the agent has spoken with someone, texting stops
-- (Both mode) and the Dialer leaves them to the agent's Leads.
-- Caller ID: deedstone_assign (the team agent's own number first, else their Kinward number, KINWARD PROTECT). A
-- callback to that number is the existing Kinward inbound flow (look up the lead → the agent, else the VA desk / book).
-- Not charged: someone the agent connected with through the Dialer never costs the $15/$10 (any later delivery for
-- that person is free). Texts in Texts or Both mode keep the normal price.
-- Price (Raven on Brayden's go, Dec 6): $99/mo public, $79/mo team, 25 hours of open sessions a month included, extra
-- $5 an hour (per minute, billed at month end), no setup fee, cancel any time (Dialer mode turns off at period end).
-- Charged through the same engine as every other charge (lead_spend_charges → lead-spend), kinds 'dialer_month' and
-- 'dialer_overage'. Usage warnings at 80% and 100% by push, email and the in-portal banner (never a text).
-- Switch: recovery_config.dialer_live (off). Off = nobody can start a session.
--
-- NOT APPLIED until Brayden says yes.

begin;

-- ── Switch and settings ──────────────────────────────────────────────────────────────────────────────────────────
alter table public.recovery_config add column if not exists dialer_live boolean not null default false;

create table if not exists public.dialer_settings (
  id                      boolean primary key default true check (id),
  lines_at_once           int not null default 1 check (lines_at_once between 1 and 3),   -- 2 and 3: "Coming later"
  max_tries               int not null default 3 check (max_tries between 1 and 10),     -- per lead, on different days
  ring_secs               int not null default 25 check (ring_secs between 10 and 60),
  public_cents            int not null default 9900 check (public_cents between 0 and 100000),
  team_cents              int not null default 7900 check (team_cents between 0 and 100000),
  included_minutes        int not null default 1500 check (included_minutes between 0 and 100000),  -- 25 hours
  overage_cents_per_hour  int not null default 500 check (overage_cents_per_hour between 0 and 10000),
  cost_cents_per_hour     int not null default 180 check (cost_cents_per_hour between 0 and 10000), -- our Twilio cost, admin view
  updated_at              timestamptz not null default now()
);
insert into public.dialer_settings (id) values (true) on conflict do nothing;
alter table public.dialer_settings enable row level security;
revoke all on public.dialer_settings from public, anon, authenticated;
drop trigger if exists dialer_settings_audit on public.dialer_settings;
create trigger dialer_settings_audit after update on public.dialer_settings for each row execute function public.audit_row();

-- ── Campaign mode and per-person dialing state ──────────────────────────────────────────────────────────────────
alter table public.reactivation_lists
  add column if not exists mode text not null default 'texts' check (mode in ('texts', 'dialer', 'both'));
alter table public.reactivation_contacts
  add column if not exists dial_tries   int not null default 0 check (dial_tries between 0 and 10),
  add column if not exists dial_last_at timestamptz,
  add column if not exists spoken_at    timestamptz,      -- the agent talked with them through the Dialer
  add column if not exists dial_outcome text check (dial_outcome in ('no_answer', 'follow_up', 'not_interested', 'sold',
                                                                     'machine', 'busy', 'failed', 'no_pickup'));

-- ── The add-on ───────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.dialer_subscriptions (
  agent_id               uuid primary key references public.profiles(id) on delete cascade,
  status                 text not null default 'active' check (status in ('active', 'canceling', 'past_due', 'ended')),
  price_cents            int not null check (price_cents >= 0),
  included_minutes       int not null check (included_minutes >= 0),
  overage_cents_per_hour int not null check (overage_cents_per_hour >= 0),
  period_start           date not null,
  period_end             date not null,
  started_at             timestamptz not null default now(),
  cancel_at              date,
  ended_at               timestamptz,
  warned_80              date,       -- the period_start it was sent for
  warned_100             date,
  updated_at             timestamptz not null default now(),
  check (period_end > period_start)
);
alter table public.dialer_subscriptions enable row level security;
revoke all on public.dialer_subscriptions from public, anon, authenticated;
grant select on public.dialer_subscriptions to authenticated;
drop policy if exists dialer_subscriptions_read on public.dialer_subscriptions;
create policy dialer_subscriptions_read on public.dialer_subscriptions for select to authenticated using (agent_id = auth.uid() or public.is_admin());

create table if not exists public.dialer_sessions (
  id             uuid primary key default gen_random_uuid(),
  agent_id       uuid not null references public.profiles(id) on delete cascade,
  via            text not null check (via in ('app', 'desktop')),
  status         text not null check (status in ('dial_wait', 'ringing_agent', 'live', 'paused', 'ended')),
  from_number    text,
  agent_call_sid text,
  dial_by        timestamptz,       -- app: their phone must dial in by then
  live_at        timestamptz,       -- usage counts from here
  ended_at       timestamptz,
  end_reason     text check (char_length(end_reason) <= 60),
  created_at     timestamptz not null default now()
);
create unique index if not exists dialer_sessions_open_idx on public.dialer_sessions (agent_id) where status <> 'ended';
create index if not exists dialer_sessions_agent_idx on public.dialer_sessions (agent_id, created_at desc);
alter table public.dialer_sessions enable row level security;
revoke all on public.dialer_sessions from public, anon, authenticated;

create table if not exists public.dialer_calls (
  id           uuid primary key default gen_random_uuid(),
  session_id   uuid not null references public.dialer_sessions(id) on delete cascade,
  agent_id     uuid not null references public.profiles(id) on delete cascade,
  contact_id   uuid not null references public.reactivation_contacts(id) on delete cascade,
  list_id      uuid not null references public.reactivation_lists(id) on delete cascade,
  lead_id      uuid references public.leads(id) on delete set null,
  phone        text not null,
  from_number  text,
  call_sid     text unique,
  status       text not null default 'dialing' check (status in ('dialing', 'connected', 'completed', 'machine', 'no_answer', 'busy', 'failed', 'canceled')),
  answered_by  text check (char_length(answered_by) <= 40),
  connected_at timestamptz,
  ended_at     timestamptz,
  talk_secs    int check (talk_secs >= 0),
  outcome      text check (outcome in ('no_answer', 'follow_up', 'not_interested', 'sold')),
  outcome_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists dialer_calls_session_idx on public.dialer_calls (session_id, created_at desc);
create index if not exists dialer_calls_agent_idx on public.dialer_calls (agent_id, created_at desc);
create index if not exists dialer_calls_contact_idx on public.dialer_calls (contact_id) where status in ('dialing', 'connected');
alter table public.dialer_calls enable row level security;
revoke all on public.dialer_calls from public, anon, authenticated;

-- Charges ride the same engine (lead-spend charges whatever is due).
alter table public.lead_spend_charges drop constraint if exists lead_spend_charges_kind_check;
alter table public.lead_spend_charges add constraint lead_spend_charges_kind_check
  check (kind in ('weekly', 'change', 'va_cost', 'nightly', 'plan_upgrade', 'signup', 'plan_month', 'live_check', 'reactivation',
                  'product_add', 'reactivation_delivery', 'dialer_month', 'dialer_overage'));

-- Usage warnings: push + email + bell (the portal also shows a banner from my_dialer). Never a text.
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute) values
  ('dialer_usage', array['agent'], 'Dialer hours running low', true, 'notify', true, true, false, true, 17, false)
on conflict (type) do update set roles = excluded.roles, label = excluded.label, email_default = excluded.email_default,
  email_via = excluded.email_via, in_bell = excluded.in_bell, push = excluded.push, money = excluded.money,
  fires = excluded.fires, sort = excluded.sort, can_mute = excluded.can_mute;

-- ── Helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.dialer_price_for(p_agent uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('team', agent_team_of(p_agent) is not null,
           'cents', case when agent_team_of(p_agent) is not null then s.team_cents else s.public_cents end,
           'included_minutes', s.included_minutes, 'overage_cents_per_hour', s.overage_cents_per_hour)
    from dialer_settings s where s.id
$$;
revoke all on function public.dialer_price_for(uuid) from public, anon, authenticated;

-- Minutes of open (live or paused) sessions between two days (Central, the billing clock), rounded up per session.
create or replace function public.dialer_usage_minutes(p_agent uuid, p_from date, p_to date) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(ceil(greatest(0, extract(epoch from
           least(coalesce(s.ended_at, now()), (p_to::timestamp at time zone 'America/Chicago'))
           - greatest(s.live_at, (p_from::timestamp at time zone 'America/Chicago')))) / 60.0)), 0)::int
    from dialer_sessions s
   where s.agent_id = p_agent and s.live_at is not null
     and s.live_at < (p_to::timestamp at time zone 'America/Chicago')
     and coalesce(s.ended_at, now()) > (p_from::timestamp at time zone 'America/Chicago')
$$;
revoke all on function public.dialer_usage_minutes(uuid, date, date) from public, anon, authenticated;

-- A contact the Dialer may call right now (every rule in one place).
create or replace function public.dialer_can_call(rc public.reactivation_contacts, p_max_tries int) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r state_call_rules; tz text;
begin
  if rc.status not in ('queued', 'texting', 'link_sent', 'no_answer') or rc.spoken_at is not null then return false; end if;
  if rc.dial_tries >= p_max_tries then return false; end if;
  if sms_blocked(rc.phone) then return false; end if;
  if exists (select 1 from dnc_numbers d where d.phone = rc.phone and (d.internal or d.national)) then return false; end if;
  if rc.lead_id is not null and exists (select 1 from leads l where l.id = rc.lead_id and l.outcome in ('not_interested', 'sold')) then return false; end if;
  select * into r from state_call_rules where state = rc.state;
  if r.state is null or not call_window_ok(r, now()) then return false; end if;
  tz := r.tz[1];
  if rc.dial_last_at is not null and (rc.dial_last_at at time zone tz)::date >= (now() at time zone tz)::date then return false; end if;
  return true;
end;
$$;
revoke all on function public.dialer_can_call(public.reactivation_contacts, int) from public, anon, authenticated;

-- ── Campaign mode ────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.reactivation_set_mode(p_list uuid, p_mode text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); l reactivation_lists; sub dialer_subscriptions; n int := 0;
begin
  if p_mode not in ('texts', 'dialer', 'both') then raise exception 'Pick Texts, Dialer or Both' using errcode = '22023'; end if;
  select * into l from reactivation_lists where id = p_list for update;
  if l.id is null or l.agent_id is distinct from me then raise exception 'No such campaign' using errcode = '42501'; end if;
  if l.status in ('cancelled', 'merged', 'done') then raise exception 'This campaign has ended' using hint = 'ended'; end if;
  if p_mode <> 'texts' then
    select * into sub from dialer_subscriptions where agent_id = me;
    if sub.agent_id is null or sub.status not in ('active', 'canceling') then
      raise exception 'Add the Dialer first' using hint = 'no_dialer';
    end if;
  end if;
  if p_mode = 'dialer' then
    -- Texts already waiting to go for this campaign don't go.
    update sms_outbox o set status = 'cancelled', failure = 'campaign switched to Dialer'
      from reactivation_contacts c
     where o.contact_id = c.id and c.list_id = p_list and o.status = 'queued' and o.purpose like 'rx_d%';
    get diagnostics n = row_count;
  end if;
  update reactivation_lists set mode = p_mode, updated_at = now() where id = p_list;
  return jsonb_build_object('list_id', p_list, 'mode', p_mode, 'texts_cancelled', n);
end;
$$;
revoke all on function public.reactivation_set_mode(uuid, text) from public, anon;
grant execute on function public.reactivation_set_mode(uuid, text) to authenticated;

-- ── The add-on: subscribe / cancel / keep ────────────────────────────────────────────────────────────────────────
create or replace function public.dialer_subscribe() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); sub dialer_subscriptions; pr jsonb; d date := billing_today(); e date; ch uuid;
begin
  if me is null or (select role::text from profiles where id = me) is distinct from 'agent' then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  select * into sub from dialer_subscriptions where agent_id = me for update;
  if sub.agent_id is not null and sub.status in ('active', 'past_due') then return jsonb_build_object('status', sub.status, 'already', true); end if;
  if sub.agent_id is not null and sub.status = 'canceling' then
    update dialer_subscriptions set status = 'active', cancel_at = null, updated_at = now() where agent_id = me;
    return jsonb_build_object('status', 'active', 'kept', true);
  end if;
  if (select card_on_file_at from agent_billing_plans where agent_id = me) is null and not reactivation_card_ok(me) then
    raise exception 'Add a card in Billing first' using hint = 'no_card';
  end if;
  pr := dialer_price_for(me);
  e := (d + interval '1 month')::date;
  insert into dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at,
                                    cancel_at, ended_at, warned_80, warned_100)
  values (me, 'active', (pr->>'cents')::int, (pr->>'included_minutes')::int, (pr->>'overage_cents_per_hour')::int, d, e, now(), null, null, null, null)
  on conflict (agent_id) do update set status = 'active', price_cents = excluded.price_cents, included_minutes = excluded.included_minutes,
    overage_cents_per_hour = excluded.overage_cents_per_hour, period_start = d, period_end = e, started_at = now(), cancel_at = null,
    ended_at = null, warned_80 = null, warned_100 = null, updated_at = now();
  if (pr->>'cents')::int > 0 then
    insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note)
    values (me, billing_week_of(d), 'dialer_month', (pr->>'cents')::int, 'dialer_month:' || me || ':' || d,
            left('Dialer, ' || to_char(d, 'Mon FMDD') || ' to ' || to_char(e, 'Mon FMDD') || ' · '
                 || trim(to_char((pr->>'included_minutes')::int / 60.0, 'FM9990.9'), '.') || ' hours included', 300))
    on conflict (key) do nothing returning id into ch;
    begin
      perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', me));
    exception when others then null;   -- the 15-minute run picks it up
    end;
  end if;
  return jsonb_build_object('status', 'active', 'charge_id', ch, 'price_cents', (pr->>'cents')::int, 'period_end', e);
end;
$$;
revoke all on function public.dialer_subscribe() from public, anon;
grant execute on function public.dialer_subscribe() to authenticated;

create or replace function public.dialer_cancel() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); sub dialer_subscriptions;
begin
  select * into sub from dialer_subscriptions where agent_id = me for update;
  if sub.agent_id is null or sub.status = 'ended' then raise exception 'You don''t have the Dialer' using hint = 'no_dialer'; end if;
  update dialer_subscriptions set status = 'canceling', cancel_at = period_end, updated_at = now() where agent_id = me;
  return jsonb_build_object('status', 'canceling', 'ends', sub.period_end);
end;
$$;
revoke all on function public.dialer_cancel() from public, anon;
grant execute on function public.dialer_cancel() to authenticated;

-- ── Sessions (service role: dialer-call / dialer-voice) ──────────────────────────────────────────────────────────
create or replace function public.dialer_session_open(p_agent uuid, p_via text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare sub dialer_subscriptions; cell text; n deedstone_numbers; sid uuid; open_ dialer_sessions;
begin
  if p_via not in ('app', 'desktop') then raise exception 'bad via' using errcode = '22023'; end if;
  if not coalesce((select dialer_live from recovery_config limit 1), false) then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  select * into sub from dialer_subscriptions where agent_id = p_agent;
  if sub.agent_id is null or sub.status not in ('active', 'canceling') then
    return jsonb_build_object('ok', false, 'reason', case when sub.status = 'past_due' then 'past_due' else 'no_dialer' end);
  end if;
  select call_phone into cell from deedstone_agent_lines where agent_id = p_agent;
  if cell is null then return jsonb_build_object('ok', false, 'reason', 'no_cell'); end if;
  -- One open session per agent: a stale one (never connected, or its agent leg long gone) is closed first.
  select * into open_ from dialer_sessions where agent_id = p_agent and status <> 'ended' for update;
  if open_.id is not null then
    if open_.status in ('live', 'paused') and open_.created_at > now() - interval '8 hours' then
      return jsonb_build_object('ok', false, 'reason', 'already_on', 'session_id', open_.id);
    end if;
    update dialer_sessions set status = 'ended', ended_at = now(), end_reason = 'replaced' where id = open_.id;
  end if;
  n := deedstone_assign(p_agent);
  if n.id is null then return jsonb_build_object('ok', false, 'reason', 'no_number'); end if;
  insert into dialer_sessions (agent_id, via, status, from_number, dial_by)
  values (p_agent, p_via, case when p_via = 'app' then 'dial_wait' else 'ringing_agent' end, n.phone,
          case when p_via = 'app' then now() + interval '60 seconds' end)
  returning id into sid;
  return jsonb_build_object('ok', true, 'session_id', sid, 'conference', 'dialer-' || sid, 'cell', cell, 'from', n.phone,
                            'dial', case when p_via = 'app' then n.phone end, 'wait_secs', 60);
end;
$$;
revoke all on function public.dialer_session_open(uuid, text) from public, anon, authenticated;
grant execute on function public.dialer_session_open(uuid, text) to service_role;

-- help-voice: a call in to a Kinward number from an agent's verified cell while their Dialer waits for it.
create or replace function public.dialer_through_take(p_from text, p_to text, p_call_sid text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s dialer_sessions;
begin
  select ds.* into s from dialer_sessions ds join deedstone_agent_lines al on al.agent_id = ds.agent_id
   where ds.status = 'dial_wait' and ds.dial_by >= now() and sms_e164(al.call_phone) = sms_e164(p_from)
   order by ds.created_at desc limit 1 for update of ds;
  if s.id is null then return jsonb_build_object('ok', false); end if;
  update dialer_sessions set status = 'ringing_agent', agent_call_sid = p_call_sid where id = s.id;
  return jsonb_build_object('ok', true, 'session_id', s.id);
end;
$$;
revoke all on function public.dialer_through_take(text, text, text) from public, anon, authenticated;
grant execute on function public.dialer_through_take(text, text, text) to service_role;

create or replace function public.dialer_agent_on(p_session uuid, p_call_sid text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s dialer_sessions;
begin
  select * into s from dialer_sessions where id = p_session for update;
  if s.id is null or s.status not in ('ringing_agent', 'dial_wait') then return jsonb_build_object('ok', false); end if;
  update dialer_sessions set status = 'live', live_at = now(), agent_call_sid = coalesce(p_call_sid, agent_call_sid) where id = p_session;
  return jsonb_build_object('ok', true, 'conference', 'dialer-' || p_session);
end;
$$;
revoke all on function public.dialer_agent_on(uuid, text) from public, anon, authenticated;
grant execute on function public.dialer_agent_on(uuid, text) to service_role;

-- Pause / resume (the agent's own session only).
create or replace function public.dialer_session_set(p_agent uuid, p_session uuid, p_status text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s dialer_sessions;
begin
  if p_status not in ('live', 'paused') then raise exception 'bad status' using errcode = '22023'; end if;
  select * into s from dialer_sessions where id = p_session and agent_id = p_agent for update;
  if s.id is null or s.status not in ('live', 'paused') then return jsonb_build_object('ok', false, 'reason', 'not_on'); end if;
  update dialer_sessions set status = p_status where id = p_session;
  return jsonb_build_object('ok', true, 'status', p_status);
end;
$$;
revoke all on function public.dialer_session_set(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.dialer_session_set(uuid, uuid, text) to service_role;

-- Ends a session. p_agent null = the system (the agent's leg ended). Gives the legs to hang up.
create or replace function public.dialer_session_end(p_session uuid, p_reason text, p_agent uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s dialer_sessions; legs jsonb;
begin
  select * into s from dialer_sessions where id = p_session for update;
  if s.id is null or (p_agent is not null and s.agent_id is distinct from p_agent) then return jsonb_build_object('ok', false); end if;
  select coalesce(jsonb_agg(call_sid) filter (where call_sid is not null), '[]'::jsonb) into legs
    from dialer_calls where session_id = p_session and status in ('dialing', 'connected');
  if s.status <> 'ended' then
    update dialer_sessions set status = 'ended', ended_at = now(), end_reason = left(coalesce(p_reason, 'stopped'), 60) where id = p_session;
  end if;
  return jsonb_build_object('ok', true, 'agent_call_sid', s.agent_call_sid, 'lead_call_sids', legs, 'was', s.status);
end;
$$;
revoke all on function public.dialer_session_end(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.dialer_session_end(uuid, text, uuid) to service_role;

-- The next person to dial for this session (one line: nothing while a call is ringing or waiting for its outcome).
create or replace function public.dialer_claim_next(p_session uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s dialer_sessions; st dialer_settings; rc reactivation_contacts; cid uuid; waiting int;
begin
  select * into s from dialer_sessions where id = p_session for update;
  if s.id is null or s.status = 'ended' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
  if s.status <> 'live' then return jsonb_build_object('ok', false, 'reason', s.status); end if;
  if exists (select 1 from dialer_calls where session_id = p_session and (status = 'dialing' or (status in ('connected', 'completed') and outcome is null))) then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;
  if not exists (select 1 from dialer_subscriptions where agent_id = s.agent_id and status in ('active', 'canceling')) then
    return jsonb_build_object('ok', false, 'reason', 'no_dialer');
  end if;
  select * into st from dialer_settings where id;
  select c.* into rc from reactivation_contacts c join reactivation_lists l on l.id = c.list_id
   where l.agent_id = s.agent_id and l.status = 'working' and l.mode in ('dialer', 'both')
     and not exists (select 1 from dialer_calls x where x.contact_id = c.id and x.status in ('dialing', 'connected'))
     and dialer_can_call(c, st.max_tries)
   order by c.dial_tries, coalesce(c.dial_last_at, c.created_at), c.created_at
   limit 1 for update of c skip locked;
  if rc.id is null then
    select count(*) into waiting from reactivation_contacts c join reactivation_lists l on l.id = c.list_id
     where l.agent_id = s.agent_id and l.status = 'working' and l.mode in ('dialer', 'both')
       and c.status in ('queued', 'texting', 'link_sent', 'no_answer') and c.spoken_at is null and c.dial_tries < st.max_tries
       and not sms_blocked(c.phone);
    return jsonb_build_object('ok', false, 'reason', case when waiting > 0 then 'later' else 'none' end, 'waiting', waiting);
  end if;
  insert into dialer_calls (session_id, agent_id, contact_id, list_id, lead_id, phone, from_number)
  values (p_session, s.agent_id, rc.id, rc.list_id, rc.lead_id, rc.phone, s.from_number)
  returning id into cid;
  update reactivation_contacts set dial_tries = dial_tries + 1, dial_last_at = now(), last_called_at = now(), updated_at = now() where id = rc.id;
  insert into call_attempts (phone, lead_id) values (rc.phone, rc.lead_id);
  return jsonb_build_object('ok', true, 'call_id', cid, 'phone', rc.phone, 'from', s.from_number, 'ring_secs', st.ring_secs);
end;
$$;
revoke all on function public.dialer_claim_next(uuid) from public, anon, authenticated;
grant execute on function public.dialer_claim_next(uuid) to service_role;

create or replace function public.dialer_call_sid(p_call uuid, p_sid text) returns void
language sql volatile security definer set search_path = public as $$
  update dialer_calls set call_sid = p_sid where id = p_call and call_sid is null
$$;
revoke all on function public.dialer_call_sid(uuid, text) from public, anon, authenticated;
grant execute on function public.dialer_call_sid(uuid, text) to service_role;

-- A human answered: connect them to the agent. Texting stops for them, their lead row shows for the agent (no charge),
-- and a team agent's call plays the "may be monitored" line first (the leader can Listen / Whisper / Join).
create or replace function public.dialer_human(p_call uuid, p_answered_by text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare c dialer_calls; s dialer_sessions; lid uuid; notice text; agent_name text;
begin
  select * into c from dialer_calls where id = p_call for update;
  if c.id is null then return jsonb_build_object('ok', false); end if;
  select * into s from dialer_sessions where id = c.session_id;
  agent_name := coalesce(nullif(split_part(btrim((select full_name from profiles where id = c.agent_id)), ' ', 1), ''), 'your agent');
  if s.status not in ('live', 'paused') or c.status <> 'dialing' then
    update dialer_calls set status = 'canceled', answered_by = left(p_answered_by, 40), ended_at = now() where id = p_call and status = 'dialing';
    return jsonb_build_object('ok', false, 'agent', agent_name);
  end if;
  lid := reactivation_lead_for(c.contact_id);
  update leads set reactivated_at = coalesce(reactivated_at, now()), delivered_at = coalesce(delivered_at, now()),
         qualifier_answers = coalesce(qualifier_answers, '{}'::jsonb) || jsonb_build_object('reactivation_channel', 'dialer')
   where id = lid;
  update dialer_calls set status = 'connected', connected_at = now(), answered_by = left(p_answered_by, 40), lead_id = lid where id = p_call;
  update reactivation_contacts set spoken_at = now(), reached = true, last_outcome = 'connected',
         txt_state = case when txt_state = 'active' then 'done' else txt_state end, txt_next_at = null, updated_at = now()
   where id = c.contact_id;
  update sms_outbox set status = 'cancelled', failure = 'spoke with the agent (Dialer)' where contact_id = c.contact_id and status = 'queued';
  insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
  values (lid, c.agent_id, 'note', 'Picked up on the Dialer and talked with you.', jsonb_build_object('dialer', true, 'call_id', p_call), 'Dialer', 'team');
  if agent_team_of(c.agent_id) is not null then
    select monitor_notice into notice from agent_team_settings where id;
  end if;
  return jsonb_build_object('ok', true, 'conference', 'dialer-' || c.session_id, 'lead_id', lid, 'notice', notice, 'agent', agent_name);
end;
$$;
revoke all on function public.dialer_human(uuid, text) from public, anon, authenticated;
grant execute on function public.dialer_human(uuid, text) to service_role;

-- The lead's leg ended. A call that never connected is skipped automatically (the next one starts); a connected one
-- waits for the agent's tap.
create or replace function public.dialer_call_done(p_call uuid, p_twilio_status text, p_answered_by text default null, p_secs int default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare c dialer_calls; s dialer_sessions; st text; machine boolean := coalesce(p_answered_by, '') ~ '^(machine|fax)';
begin
  select * into c from dialer_calls where id = p_call for update;
  if c.id is null then return jsonb_build_object('ok', false); end if;
  select * into s from dialer_sessions where id = c.session_id;
  if c.status = 'connected' then
    update dialer_calls set status = 'completed', ended_at = now(), talk_secs = greatest(0, coalesce(p_secs, extract(epoch from now() - connected_at)::int))
     where id = p_call;
    return jsonb_build_object('ok', true, 'session_id', c.session_id, 'session_status', s.status, 'connected', true);
  end if;
  if c.status = 'dialing' then
    st := case when machine then 'machine' when p_twilio_status = 'busy' then 'busy' when p_twilio_status = 'failed' then 'failed'
               when p_twilio_status = 'canceled' then 'canceled' else 'no_answer' end;
    update dialer_calls set status = st, answered_by = coalesce(left(p_answered_by, 40), answered_by), ended_at = now() where id = p_call;
    update reactivation_contacts set dial_outcome = case st when 'machine' then 'machine' when 'busy' then 'busy' when 'failed' then 'failed' else 'no_pickup' end,
           last_outcome = st, voicemail_left = false, updated_at = now()
     where id = c.contact_id;
  end if;
  return jsonb_build_object('ok', true, 'session_id', c.session_id, 'session_status', s.status, 'connected', false);
end;
$$;
revoke all on function public.dialer_call_done(uuid, text, text, int) from public, anon, authenticated;
grant execute on function public.dialer_call_done(uuid, text, text, int) to service_role;

-- The agent's tap after a connected call. Follow up / Not interested / Sold are saved on the lead by the portal's
-- usual outcome form (set_inbound_outcome / the Sold flow); this records it on the Dialer side. No answer = they
-- weren't really there: the person can be tried again another day.
create or replace function public.dialer_call_outcome(p_agent uuid, p_call uuid, p_outcome text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare c dialer_calls;
begin
  if p_outcome not in ('no_answer', 'follow_up', 'not_interested', 'sold') then raise exception 'bad outcome' using errcode = '22023'; end if;
  select * into c from dialer_calls where id = p_call and agent_id = p_agent for update;
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'not_yours'); end if;
  update dialer_calls set outcome = p_outcome, outcome_at = now(),
         status = case when status = 'connected' then 'completed' else status end,
         ended_at = coalesce(ended_at, now())
   where id = p_call;
  update reactivation_contacts set dial_outcome = p_outcome,
         spoken_at = case when p_outcome = 'no_answer' then null else spoken_at end,
         status = case when p_outcome = 'not_interested' then 'not_interested' else status end,
         updated_at = now()
   where id = c.contact_id;
  -- Still on the line: dialer-call hangs that leg up before the next call.
  return jsonb_build_object('ok', true, 'session_id', c.session_id, 'call_sid', case when c.status = 'connected' then c.call_sid end);
end;
$$;
revoke all on function public.dialer_call_outcome(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.dialer_call_outcome(uuid, uuid, text) to service_role;

-- ── Someone the agent spoke with on the Dialer never costs the $15/$10 later ────────────────────────────────────────
create or replace function public.reactivation_deliveries_dialer_free() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Connected on the Dialer at any point (even if the agent later tapped No answer) = never charged.
  if new.status = 'pending' and (exists (select 1 from reactivation_contacts c where c.id = new.contact_id and c.spoken_at is not null)
      or exists (select 1 from dialer_calls x where x.contact_id = new.contact_id and x.connected_at is not null)) then
    new.status := 'free_rebook';
    new.amount_cents := 0;
  end if;
  return new;
end;
$$;
revoke execute on function public.reactivation_deliveries_dialer_free() from public, anon, authenticated;
drop trigger if exists reactivation_deliveries_dialer_free on public.reactivation_deliveries;
create trigger reactivation_deliveries_dialer_free before insert on public.reactivation_deliveries
  for each row execute function public.reactivation_deliveries_dialer_free();

-- ── The agent's Dialer screen ────────────────────────────────────────────────────────────────────────────────────
create or replace function public.dialer_stats_for(p_agent uuid, p_since timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('dials', count(*), 'connects', count(*) filter (where connected_at is not null),
           'talk_secs', coalesce(sum(talk_secs) filter (where connected_at is not null), 0),
           'sold', count(*) filter (where outcome = 'sold'))
    from dialer_calls where agent_id = p_agent and created_at >= p_since
$$;
revoke all on function public.dialer_stats_for(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.my_dialer() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); st dialer_settings; sub dialer_subscriptions; s dialer_sessions; c dialer_calls; rc reactivation_contacts;
        rl reactivation_lists; used int := 0; pr jsonb; card jsonb := null; ready int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into st from dialer_settings where id;
  select * into sub from dialer_subscriptions where agent_id = me;
  pr := dialer_price_for(me);
  if sub.agent_id is not null then used := dialer_usage_minutes(me, sub.period_start, sub.period_end); end if;
  select * into s from dialer_sessions where agent_id = me and status <> 'ended' order by created_at desc limit 1;
  if s.id is not null then
    select * into c from dialer_calls where session_id = s.id order by created_at desc limit 1;
    if c.id is not null and (c.status in ('dialing', 'connected') or (c.status = 'completed' and c.outcome is null)) then
      select * into rc from reactivation_contacts where id = c.contact_id;
      select * into rl from reactivation_lists where id = c.list_id;
      card := jsonb_build_object('call_id', c.id, 'status', c.status, 'connected_at', c.connected_at, 'lead_id', c.lead_id,
        'name', nullif(btrim(coalesce(rc.first_name, '') || ' ' || coalesce(rc.last_name, '')), ''),
        'phone', case when c.status <> 'dialing' then rc.phone end, 'state', rc.state, 'age', rc.age, 'mortgage_cents', rc.mortgage_cents,
        'lead_type', rl.lead_type, 'lead_date', rc.lead_date, 'source', rc.source, 'campaign', rl.name, 'tries', rc.dial_tries,
        'texts', coalesce((select jsonb_agg(t order by t->>'at') from (
            select jsonb_build_object('at', o.sent_at, 'from', 'us', 'body', o.body) t from sms_outbox o where o.contact_id = rc.id and o.status = 'sent'
            union all
            select jsonb_build_object('at', r.created_at, 'from', 'them', 'body', r.body) from reactivation_replies r where r.contact_id = rc.id) q), '[]'::jsonb));
    end if;
  end if;
  select count(*) into ready from reactivation_contacts x join reactivation_lists l on l.id = x.list_id
   where l.agent_id = me and l.status = 'working' and l.mode in ('dialer', 'both') and dialer_can_call(x, st.max_tries);
  return jsonb_build_object(
    'live', coalesce((select dialer_live from recovery_config limit 1), false),
    'settings', jsonb_build_object('lines_at_once', st.lines_at_once, 'max_tries', st.max_tries),
    'price', pr,
    'subscription', case when sub.agent_id is null then null else jsonb_build_object('status', sub.status, 'price_cents', sub.price_cents,
        'included_minutes', sub.included_minutes, 'overage_cents_per_hour', sub.overage_cents_per_hour, 'period_start', sub.period_start,
        'period_end', sub.period_end, 'cancel_at', sub.cancel_at) end,
    'usage', jsonb_build_object('minutes', used, 'included', coalesce(sub.included_minutes, st.included_minutes),
        'pct', case when coalesce(sub.included_minutes, 0) > 0 then round(used * 100.0 / sub.included_minutes) else 0 end),
    'cell', (select call_phone from deedstone_agent_lines where agent_id = me),
    'session', case when s.id is null then null else jsonb_build_object('id', s.id, 'status', s.status, 'via', s.via, 'live_at', s.live_at,
        'dial_by', s.dial_by, 'dial', case when s.status = 'dial_wait' then s.from_number end) end,
    'call', card,
    'ready', ready,
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'mode', l.mode, 'lead_type', l.lead_type) order by l.created_at desc)
                  from reactivation_lists l where l.agent_id = me and l.status in ('working', 'draft')), '[]'::jsonb),
    'today', dialer_stats_for(me, date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago'),
    'month', dialer_stats_for(me, now() - interval '30 days'));
end;
$$;
revoke all on function public.my_dialer() from public, anon;
grant execute on function public.my_dialer() to authenticated;

-- ── Admin: Settings › Dialer ─────────────────────────────────────────────────────────────────────────────────────
create or replace function public.admin_dialer() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare st dialer_settings;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into st from dialer_settings where id;
  return jsonb_build_object('settings', to_jsonb(st) - 'id',
    'live', coalesce((select dialer_live from recovery_config limit 1), false),
    'agents', coalesce((select jsonb_agg(jsonb_build_object('agent_id', d.agent_id, 'name', p.full_name, 'status', d.status,
        'price_cents', d.price_cents, 'period_end', d.period_end,
        'minutes', dialer_usage_minutes(d.agent_id, d.period_start, d.period_end), 'included', d.included_minutes) order by p.full_name)
       from dialer_subscriptions d join profiles p on p.id = d.agent_id where d.status <> 'ended'), '[]'::jsonb));
end;
$$;
revoke all on function public.admin_dialer() from public, anon;
grant execute on function public.admin_dialer() to authenticated;

create or replace function public.admin_dialer_save(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if coalesce((p->>'lines_at_once')::int, 1) <> 1 then raise exception '2 and 3 lines at once are coming later' using hint = 'coming_later'; end if;
  update dialer_settings set
    max_tries              = coalesce((p->>'max_tries')::int, max_tries),
    ring_secs              = coalesce((p->>'ring_secs')::int, ring_secs),
    public_cents           = coalesce((p->>'public_cents')::int, public_cents),
    team_cents             = coalesce((p->>'team_cents')::int, team_cents),
    included_minutes       = coalesce((p->>'included_minutes')::int, included_minutes),
    overage_cents_per_hour = coalesce((p->>'overage_cents_per_hour')::int, overage_cents_per_hour),
    updated_at = now()
   where id;
  return admin_dialer();
end;
$$;
revoke all on function public.admin_dialer_save(jsonb) from public, anon;
grant execute on function public.admin_dialer_save(jsonb) to authenticated;

-- ── Charges: results for the two Dialer kinds ────────────────────────────────────────────────────────────────────
create or replace function public.dialer_charge_result(p_id uuid, p_status text, p_pi text, p_failure text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare c lead_spend_charges;
begin
  if p_status not in ('paid', 'processing', 'failed') then raise exception 'bad status'; end if;
  select * into c from lead_spend_charges where id = p_id for update;
  if c.status in ('paid', 'cancelled') then return jsonb_build_object('status', c.status, 'duplicate', true); end if;
  update lead_spend_charges set status = p_status, stripe_pi = coalesce(p_pi, stripe_pi), failure = left(p_failure, 300),
         attempts = attempts + case when p_status = 'failed' then 1 else 0 end, updated_at = now()
   where id = p_id;
  if p_status = 'failed' then
    if c.kind = 'dialer_month' then
      update dialer_subscriptions set status = 'past_due', updated_at = now() where agent_id = c.agent_id and status in ('active', 'canceling');
    end if;
    perform notify(c.agent_id, 'billing_charge_failed', 'Your card didn''t go through',
      'Your Dialer charge of $' || to_char(c.amount_cents / 100.0, 'FM999,990.00') || ' was declined. Update your card in Billing to keep dialing.',
      '/billing', true, 'dialer_charge_failed:' || c.id || ':' || (c.attempts + 1));
  elsif p_status = 'paid' and c.kind = 'dialer_month' then
    update dialer_subscriptions set status = 'active', updated_at = now() where agent_id = c.agent_id and status = 'past_due';
  end if;
  return jsonb_build_object('status', p_status);
end;
$$;
revoke all on function public.dialer_charge_result(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.lead_spend_charge_result(p_id uuid, p_status text, p_pi text default null, p_failure text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c lead_spend_charges;
begin
  select * into c from lead_spend_charges where id = p_id;
  if not found then raise exception 'no such charge'; end if;
  if c.kind in ('dialer_month', 'dialer_overage') then return dialer_charge_result(p_id, p_status, p_pi, p_failure); end if;
  if c.kind <> 'reactivation_delivery' then return lead_spend_charge_result_p955(p_id, p_status, p_pi, p_failure); end if;
  if p_status not in ('paid', 'processing', 'failed') then raise exception 'bad status'; end if;
  select * into c from lead_spend_charges where id = p_id for update;
  if c.status in ('paid', 'cancelled') then return jsonb_build_object('status', c.status, 'duplicate', true); end if;
  return reactivation_delivery_result(c, p_status, p_pi, p_failure);
end; $$;

-- ── The tick (every 5 minutes): stale sessions, usage warnings, month end ─────────────────────────────────────────
create or replace function public.dialer_tick() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare d date := billing_today(); sub dialer_subscriptions; used int; pct numeric; over_min int; amt int; ended int := 0; warned int := 0;
        rolled int := 0; agents uuid[] := '{}'; a uuid; ne date; pr jsonb;
begin
  -- 1. Sessions that can't be open any more.
  update dialer_sessions set status = 'ended', ended_at = now(), end_reason = case when status = 'dial_wait' then 'dial_late' else 'no_answer_agent' end
   where (status = 'dial_wait' and dial_by < now() - interval '30 seconds')
      or (status = 'ringing_agent' and created_at < now() - interval '3 minutes');
  get diagnostics ended = row_count;
  update dialer_sessions set status = 'ended', ended_at = now(), end_reason = 'too_long'
   where status in ('live', 'paused') and live_at < now() - interval '8 hours';
  -- Lead legs left "dialing" with no callback for 5 minutes (a lost status callback) close as no answer.
  update dialer_calls set status = 'no_answer', ended_at = now() where status = 'dialing' and created_at < now() - interval '5 minutes';

  for sub in select * from dialer_subscriptions where status in ('active', 'canceling', 'past_due') for update loop
    -- 2. Warnings at 80% and 100% of the included hours (once each per period).
    used := dialer_usage_minutes(sub.agent_id, sub.period_start, sub.period_end);
    pct := case when sub.included_minutes > 0 then used * 100.0 / sub.included_minutes else 0 end;
    if pct >= 100 and sub.warned_100 is distinct from sub.period_start then
      perform notify(sub.agent_id, 'dialer_usage', 'You''ve used all ' || round(sub.included_minutes / 60.0) || ' Dialer hours',
        'Extra time is $' || to_char(sub.overage_cents_per_hour / 100.0, 'FM990.00') || ' an hour, billed at month end. Your hours reset on '
          || to_char(sub.period_end, 'Mon FMDD') || '.', '/dialer', false, 'dialer_100:' || sub.agent_id || ':' || sub.period_start);
      update dialer_subscriptions set warned_100 = sub.period_start, warned_80 = sub.period_start where agent_id = sub.agent_id;
      warned := warned + 1;
    elsif pct >= 80 and sub.warned_80 is distinct from sub.period_start then
      perform notify(sub.agent_id, 'dialer_usage', '80% of your Dialer hours used',
        round(used / 60.0, 1) || ' of ' || round(sub.included_minutes / 60.0) || ' hours used. Extra time is $'
          || to_char(sub.overage_cents_per_hour / 100.0, 'FM990.00') || ' an hour.', '/dialer', false, 'dialer_80:' || sub.agent_id || ':' || sub.period_start);
      update dialer_subscriptions set warned_80 = sub.period_start where agent_id = sub.agent_id;
      warned := warned + 1;
    end if;

    -- 3. Month end: bill the extra time, then renew (or end a cancelled one; its campaigns go back to texts).
    continue when sub.period_end > d;
    over_min := greatest(0, used - sub.included_minutes);
    if over_min > 0 and sub.overage_cents_per_hour > 0 then
      amt := ceil(over_min * sub.overage_cents_per_hour / 60.0)::int;
      insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note)
      values (sub.agent_id, billing_week_of(d), 'dialer_overage', amt, 'dialer_overage:' || sub.agent_id || ':' || sub.period_start,
              left('Dialer extra time, ' || to_char(sub.period_start, 'Mon FMDD') || ' to ' || to_char(sub.period_end, 'Mon FMDD') || ': '
                   || over_min || ' min at $' || to_char(sub.overage_cents_per_hour / 100.0, 'FM990.00') || '/hour', 300))
      on conflict (key) do nothing;
      agents := agents || sub.agent_id;
    end if;
    if sub.status = 'canceling' or sub.status = 'past_due' and sub.period_end < d - 7 then
      update dialer_subscriptions set status = 'ended', ended_at = now(), updated_at = now() where agent_id = sub.agent_id;
      update reactivation_lists set mode = 'texts', updated_at = now() where agent_id = sub.agent_id and mode <> 'texts';
      update dialer_sessions set status = 'ended', ended_at = now(), end_reason = 'dialer_ended' where agent_id = sub.agent_id and status <> 'ended';
    elsif sub.status = 'active' then
      ne := (sub.period_end + interval '1 month')::date;
      -- Admin price and hours changes take effect here, at each agent's next month.
      pr := dialer_price_for(sub.agent_id);
      update dialer_subscriptions set period_start = sub.period_end, period_end = ne, price_cents = (pr->>'cents')::int,
             included_minutes = (pr->>'included_minutes')::int, overage_cents_per_hour = (pr->>'overage_cents_per_hour')::int, updated_at = now()
       where agent_id = sub.agent_id;
      amt := (pr->>'cents')::int;
      if amt > 0 then
        insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note)
        values (sub.agent_id, billing_week_of(d), 'dialer_month', amt, 'dialer_month:' || sub.agent_id || ':' || sub.period_end,
                left('Dialer, ' || to_char(sub.period_end, 'Mon FMDD') || ' to ' || to_char(ne, 'Mon FMDD') || ' · '
                     || trim(to_char((pr->>'included_minutes')::int / 60.0, 'FM9990.9'), '.') || ' hours included', 300))
        on conflict (key) do nothing;
        agents := agents || sub.agent_id;
      end if;
      rolled := rolled + 1;
    end if;
  end loop;
  foreach a in array array(select distinct x from unnest(agents) x) loop
    begin
      perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', a));
    exception when others then null;
    end;
  end loop;
  return jsonb_build_object('sessions_ended', ended, 'warned', warned, 'renewed', rolled);
end;
$$;
revoke all on function public.dialer_tick() from public, anon, authenticated;
grant execute on function public.dialer_tick() to service_role;

do $$ begin
  perform cron.schedule('dialer-tick', '*/5 * * * *', 'select public.dialer_tick()');
exception when others then raise notice 'dialer-tick not scheduled: %', sqlerrm;
end $$;

-- ── Texting: Dialer-only campaigns send no texts; Both stops texting someone once the agent spoke with them ─────────
create or replace function public.reactivation_text_tick()
returns jsonb language plpgsql security definer set search_path = public as $$
declare s reactivation_settings; r record; k int; d int; st0 timestamptz; oid uuid; queued int := 0; ended int := 0; links int := 0; checkins int := 0;
        n int; lists uuid[] := '{}';
begin
  select * into s from reactivation_settings where id;
  if s.channel <> 'text' then return jsonb_build_object('channel', s.channel); end if;
  n := cardinality(s.text_days);
  for r in select rc.* from reactivation_contacts rc join reactivation_lists l on l.id = rc.list_id
            where rc.status in ('queued', 'texting') and coalesce(rc.txt_state, 'active') = 'active'
              and coalesce(rc.txt_next_at, rc.next_at, now()) <= now() and l.status = 'working'
              and l.mode <> 'dialer' and rc.spoken_at is null
              and exists (select 1 from upload_lead_types ut where ut.key = l.lead_type and ut.texts_live)
              and not public.profile_is_test(rc.agent_id)
              and not exists (select 1 from reactivation_deliveries x where x.agent_id = rc.agent_id and x.status = 'failed')
              and not exists (select 1 from sms_outbox o where o.contact_id = rc.id and o.status in ('queued', 'sending'))
            order by coalesce(rc.txt_next_at, rc.next_at) limit 500 for update of rc skip locked loop
    k := r.txt_step + 1;
    lists := lists || r.list_id;
    if k > n then
      update reactivation_contacts set status = 'no_answer', txt_state = 'done', txt_next_at = null, updated_at = now() where id = r.id;
      ended := ended + 1; continue;
    end if;
    d := s.text_days[k];
    oid := sms_enqueue(r.phone, r.state, r.agent_id, r.id, case when k = 1 then 4 else 3 end, 'rx_d' || d,
                       reactivation_text_body(r.id, 'd' || d), now(), 'rx:' || r.id || ':d' || d);
    if oid is null and sms_blocked(r.phone) then
      update reactivation_contacts set status = 'stop', txt_state = 'dnc', txt_next_at = null, updated_at = now() where id = r.id;
      continue;
    end if;
    st0 := coalesce(r.txt_started_at, now());
    update reactivation_contacts set status = 'texting', txt_state = 'active', txt_step = k, txt_started_at = st0, attempts = least(k, 10),
           next_at = null, txt_next_at = case when k < n then st0 + make_interval(days => s.text_days[k + 1])
                                              else st0 + make_interval(days => s.text_days[k] + 2) end,
           updated_at = now()
     where id = r.id;
    queued := queued + 1;
  end loop;
  for r in select rc.* from reactivation_contacts rc where rc.status = 'hot' and rc.hot_called_at is null and rc.link_sent_at is null
              and rc.link_due_at <= now() and coalesce(rc.txt_state, '') <> 'dnc' and rc.spoken_at is null limit 200 for update skip locked loop
    perform sms_enqueue(r.phone, r.state, r.agent_id, r.id, 1, 'rx_link', reactivation_text_body(r.id, 'link'), now(), 'rx:' || r.id || ':link');
    update reactivation_contacts set link_sent_at = now(), updated_at = now() where id = r.id;
    links := links + 1;
  end loop;
  for r in select rc.* from reactivation_contacts rc where rc.status = 'not_now' and rc.txt_state = 'paused' and rc.checkin_at <= now()
              and rc.spoken_at is null
              and exists (select 1 from reactivation_lists l join upload_lead_types ut on ut.key = l.lead_type
                           where l.id = rc.list_id and ut.texts_live and l.mode <> 'dialer')
            limit 200 for update skip locked loop
    perform sms_enqueue(r.phone, r.state, r.agent_id, r.id, 3, 'rx_checkin', reactivation_text_body(r.id, 'checkin'), now(), 'rx:' || r.id || ':checkin');
    update reactivation_contacts set txt_state = 'checked_in', checkin_at = null, updated_at = now() where id = r.id;
    checkins := checkins + 1;
  end loop;
  for r in select distinct x as id from unnest(lists) x loop perform reactivation_list_check(r.id); end loop;
  return jsonb_build_object('queued', queued, 'ended', ended, 'links', links, 'checkins', checkins);
end;
$$;
revoke all on function public.reactivation_text_tick() from public, anon, authenticated;
grant execute on function public.reactivation_text_tick() to service_role;

-- ── The agent's campaigns carry the mode and the Dialer's numbers ────────────────────────────────────────────────
create or replace function public.my_reactivation_lists()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status, 'created_at', l.created_at, 'model', l.model,
           'lead_type', l.lead_type, 'mode', l.mode, 'uploaded', l.uploaded, 'removed', l.removed, 'callable', l.callable, 'amount_cents', l.amount_cents,
           'price_cents_each', l.price_cents_each, 'refunded_cents', l.refunded_cents, 'paid_at', l.paid_at, 'started_at', l.started_at,
           'pause_kind', l.pause_kind, 'pause_reason', l.pause_reason, 'progress', reactivation_progress(l.id),
           'dialer', (select jsonb_build_object('dialed', count(*), 'connected', count(*) filter (where x.connected_at is not null)) from dialer_calls x where x.list_id = l.id),
           'merged_count', (select count(*) from reactivation_lists m where m.merged_into = l.id),
           'delivered', (select count(*) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status = 'paid'),
           'charged_cents', (select coalesce(sum(d.amount_cents - d.refunded_cents), 0) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status in ('paid', 'refunded')),
           'owed', (select count(*) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status in ('failed', 'charging', 'pending')))
           order by l.created_at desc), '[]'::jsonb)
    from reactivation_lists l where l.agent_id = auth.uid() and l.status not in ('cancelled', 'merged')
$$;
revoke execute on function public.my_reactivation_lists() from public, anon;
grant execute on function public.my_reactivation_lists() to authenticated;

-- ── Team Leader: dialer numbers in team stats; Listen / Whisper / Join on dialer calls ───────────────────────────────
create or replace function public.team_stats(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := agent_team_led_by(auth.uid()); since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x order by x->>'name') from (
      select jsonb_build_object(
        'agent_id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'), 'leader', p.id = auth.uid(),
        'joined_at', m.joined_at,
        'appointments', st.appts, 'transfers', st.transfers, 'showed', st.showed, 'resolved', st.resolved,
        'show_rate', case when st.resolved > 0 then round(st.showed::numeric / st.resolved, 3) end,
        'sales', st.sales,
        'dialer', dialer_stats_for(p.id, since),
        'spend_cents', coalesce((select sum(c.spend_cents) from lead_spend_charges c
                                   where c.agent_id = p.id and c.status = 'paid' and c.created_at >= since), 0)
                       + coalesce((select sum(d.amount_cents) from reactivation_deliveries d
                                   where d.agent_id = p.id and d.status = 'paid' and d.paid_at >= since), 0),
        'last_active', greatest((select max(last_seen_at) from push_devices where profile_id = p.id),
                                (select u.last_sign_in_at from auth.users u where u.id = p.id))) x
        from agent_team_members m join profiles p on p.id = m.agent_id
        cross join lateral (
          select count(*) filter (where l.inbound_product is distinct from 'live_call'
                                    and (l.booking_id is not null or l.va_outcome = 'booked' or l.outcome is not null)) appts,
                 count(*) filter (where l.inbound_product = 'live_call' and l.transfer_status = 'connected') transfers,
                 count(*) filter (where l.inbound_product is distinct from 'live_call'
                                    and l.outcome in ('showed', 'sold', 'follow_up', 'not_interested')) showed,
                 count(*) filter (where l.inbound_product is distinct from 'live_call'
                                    and l.outcome in ('showed', 'sold', 'follow_up', 'not_interested', 'no_show')) resolved,
                 count(*) filter (where l.outcome = 'sold') sales
            from leads l
           where l.assigned_rep_id = p.id and l.lead_type <> 'cancellation'
             and coalesce(l.delivered_at, l.created_at) >= since) st
       where m.team_id = tid) s), '[]'::jsonb);
end; $$;
revoke all on function public.team_stats(int) from public, anon;
grant execute on function public.team_stats(int) to authenticated;

create or replace function public.team_live_calls() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := agent_team_led_by(auth.uid());
begin
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x->>'since') from (
    select jsonb_build_object('id', c.id, 'agent_id', c.agent_id,
           'agent', coalesce(nullif(btrim(p.full_name), ''), 'Agent'), 'client', split_part(coalesce(nullif(c.client_name, ''), 'Client'), ' ', 1),
           'direction', c.direction, 'status', c.status, 'since', coalesce(c.connected_at, c.created_at),
           'coach_mode', case when c.coach_id = auth.uid() then c.coach_mode end) x
      from deedstone_calls c join profiles p on p.id = c.agent_id
     where c.team_id = tid and c.conference is not null and c.status in ('calling_client', 'ringing_agent', 'live')
       and c.created_at > now() - interval '3 hours'
    union all
    select jsonb_build_object('id', dc.id, 'agent_id', dc.agent_id,
           'agent', coalesce(nullif(btrim(p.full_name), ''), 'Agent'),
           'client', coalesce(nullif((select first_name from reactivation_contacts where id = dc.contact_id), ''), 'Lead'),
           'direction', 'dialer', 'status', 'live', 'since', dc.connected_at, 'coach_mode', null)
      from dialer_calls dc join profiles p on p.id = dc.agent_id join agent_team_members m on m.agent_id = dc.agent_id and m.team_id = tid
     where dc.status = 'connected' and dc.connected_at > now() - interval '3 hours') q), '[]'::jsonb);
end; $$;
revoke all on function public.team_live_calls() from public, anon;
grant execute on function public.team_live_calls() to authenticated;

create or replace function public.team_coach_check(p_user uuid, p_call uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c deedstone_calls; dc dialer_calls; tid uuid := agent_team_led_by(p_user); agent_sid text;
begin
  select * into c from deedstone_calls where id = p_call;
  if c.id is null then
    -- P1130: a Dialer call (conference dialer-<session>, the agent's leg is the session's).
    select * into dc from dialer_calls where id = p_call;
    if dc.id is null or tid is null or dc.agent_id = p_user
       or not exists (select 1 from agent_team_members m where m.agent_id = dc.agent_id and m.team_id = tid) then
      return jsonb_build_object('ok', false, 'reason', 'not_yours');
    end if;
    if dc.status <> 'connected' then return jsonb_build_object('ok', false, 'reason', 'ended'); end if;
    select agent_call_sid into agent_sid from dialer_sessions where id = dc.session_id;
    return jsonb_build_object('ok', true, 'conference', 'dialer-' || dc.session_id, 'agent_call_sid', agent_sid, 'status', 'live');
  end if;
  if tid is null or c.team_id is distinct from tid or c.agent_id = p_user then
    return jsonb_build_object('ok', false, 'reason', 'not_yours');
  end if;
  if c.status not in ('calling_client', 'ringing_agent', 'live') or c.conference is null then
    return jsonb_build_object('ok', false, 'reason', 'ended');
  end if;
  return jsonb_build_object('ok', true, 'conference', c.conference, 'agent_call_sid', c.agent_call_sid, 'status', c.status);
end; $$;
revoke all on function public.team_coach_check(uuid, uuid) from public, anon, authenticated;
grant execute on function public.team_coach_check(uuid, uuid) to service_role;

commit;
