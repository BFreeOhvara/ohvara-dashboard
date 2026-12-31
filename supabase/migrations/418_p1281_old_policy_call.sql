-- 418_p1281_old_policy_call.sql — P1281 (Nate, Dec 27): "Do they have an old policy to cancel?" at the sale, and the call books itself. Add-only.
--   * The answer comes with the deal (deal_submit's p.old), with a call sheet's sale (p_sale.old), or on its own (old_call_answer).
--     Yes is saved as P1250's old policy row, linked to the lead and the deal.
--   * The call goes on the agent's own calendar, 3 working days after the new policy's first payment, by Book a call's rules
--     (agent_open_for, the 30-minute gap), on the client's clock, inside the old carrier's hours when those are verified.
--   * One live call per person, whatever they do: old_call_fit books it, moves it and takes it off, and runs whenever the row changes.
--   * P1250's rule is untouched: OK to cancel = issued and first payment cleared. Nothing here talks to a client or a carrier.
--   * With Servicing (save_serves) our VAs make the call, so none is booked for the agent.
--   * Off until a team is in old_call_teams. New teams start with it. An agent with no team has it like their other things (agent_on_own).
-- Undo: supabase/undo/418_undo.sql.

do $$
begin
  if to_regprocedure('public.deal_submit(uuid,jsonb)') is null or to_regprocedure('public.old_policy_settle(uuid,boolean)') is null then raise exception 'P1281: needs 391 and 408 first'; end if;
  if to_regprocedure('public.agent_open_for(uuid,timestamptz,text)') is null then raise exception 'P1281: needs 402 first'; end if;
  if to_regprocedure('public.team_start_with(uuid)') is null then raise exception 'P1281: needs 415 first'; end if;
end $$;

-- 1. Tables ---------------------------------------------------------------------------------------------------------------------
create table if not exists public.old_call_teams (team_id uuid primary key references public.agent_teams(id) on delete cascade, is_on boolean not null default false, updated_at timestamptz not null default now());
alter table public.old_call_teams enable row level security;
revoke all on public.old_call_teams from public, anon, authenticated;

alter table public.old_policies
  add column if not exists lead_id   uuid references public.leads(id) on delete set null,
  add column if not exists deal_id   uuid references public.deals(id) on delete set null,
  add column if not exists want_call boolean not null default false,              -- they said Yes at the sale: the call books itself
  add column if not exists pay_on    date,                                        -- the new policy's first draft, once it's approved
  add column if not exists best      text check (best in ('morning', 'afternoon', 'evening')),
  add column if not exists tz        text check (length(tz) <= 60),               -- the client's clock, null = we don't know
  add column if not exists st        text check (length(st) <= 2),
  add column if not exists moves     int not null default 0,                      -- "Not yet", 3 at most by itself
  add column if not exists misses    int not null default 0,                      -- "Didn't answer", 3 at most by itself
  add column if not exists pick_why  text check (pick_why in ('full', 'unpaid', 'noanswer')),   -- the agent picks the day
  add column if not exists asked_for timestamptz,                                 -- the booked time we asked about the first payment for
  add column if not exists told_at   timestamptz,                                 -- the booked time they opened a text about
  add column if not exists told_day  timestamptz;                                 -- the same, for the text the day before
create index if not exists old_policies_lead_idx on public.old_policies (lead_id) where lead_id is not null;
create index if not exists old_policies_deal_idx on public.old_policies (deal_id) where deal_id is not null;
alter table public.deals add column if not exists old text check (old in ('yes', 'no'));

-- A calendar call had to belong to a client. This one belongs to the old policy, whose person may only be a lead.
alter table public.agent_calendar_calls alter column policy_id drop not null;
alter table public.agent_calendar_calls
  add column if not exists old_id   uuid references public.old_policies(id) on delete cascade,
  add column if not exists who      text check (length(who) <= 170),
  add column if not exists tz       text,
  add column if not exists moved_at timestamptz,
  add column if not exists done_at  timestamptz,
  add column if not exists off_why  text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'agent_calendar_calls_whose') then
    alter table public.agent_calendar_calls add constraint agent_calendar_calls_whose check (policy_id is not null or old_id is not null);
  end if;
end $$;
create unique index if not exists agent_calendar_calls_old_idx on public.agent_calendar_calls (old_id) where old_id is not null and cancelled_at is null and done_at is null;

-- 2. Who has it ------------------------------------------------------------------------------------------------------------------
create or replace function public.old_call_on(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = p_user and p.role::text = 'agent' and coalesce(p.is_active, true) and p.deleted_at is null
                    and not (p.signup_source = 'self' and not (billing_paid(p.id) or leads_active(p.id))))
     and (agent_on_own(p_user) or exists (select 1 from agent_teams t join old_call_teams o on o.team_id = t.id and o.is_on where t.active
            and (t.leader_id = p_user or exists (select 1 from agent_team_members m where m.team_id = t.id and m.agent_id = p_user) or ghost_on(p_user, t.id)))) $$;
-- P1250's card: where call sheets are on, as before, and where this is.
create or replace function public.old_policy_on(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select call_sheet_is_on(p_user) or old_call_on(p_user) $$;
create or replace function public.old_policy_me() returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not old_policy_on(auth.uid()) then raise exception 'That isn''t on for you yet' using errcode = '42501', hint = 'off'; end if;
  return auth.uid();
end; $$;

-- 3. Small answers ---------------------------------------------------------------------------------------------------------------
create or replace function public.old_call_zone(p_tz text) returns text language plpgsql stable set search_path = public as $$
begin
  if p_tz !~ '^[A-Za-z_]+/[A-Za-z_/+-]+$' then return null; end if;
  perform now() at time zone p_tz; return p_tz;
exception when others then return null;
end; $$;
create or replace function public.old_call_agent_tz(p_agent uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce(old_call_zone((select timezone from profiles where id = p_agent)), 'America/Chicago') $$;
-- n working days (Monday to Friday) after a day, or before it when n is negative.
create or replace function public.old_call_days(p_day date, p_n int) returns date language plpgsql immutable set search_path = public as $$
declare d date := p_day; n int := abs(p_n);
begin
  if p_day is null or n is null then return null; end if;                                              -- no day: never a loop that can't end
  while n > 0 loop d := d + sign(p_n)::int; if extract(isodow from d) < 6 then n := n - 1; end if; end loop;
  return d;
end; $$;
create or replace function public.old_call_carrier(p_car text) returns public.carriers language sql stable security definer set search_path = public as $$
  select x.* from carriers x where playbook_norm(p_car) <> '' and (playbook_norm(x.name) = playbook_norm(p_car) or exists (select 1 from unnest(x.aliases) a where playbook_norm(a) = playbook_norm(p_car)))
   order by (playbook_norm(x.name) = playbook_norm(p_car)) desc, x.sort_rank nulls last limit 1 $$;
create or replace function public.old_call_window(p text) returns text language sql immutable set search_path = public as $$
  select case when p ~* 'morning' then 'morning' when p ~* 'afternoon' then 'afternoon' when p ~* 'evening' then 'evening' end $$;
-- Everybody's old policies of one person are one call: the same client, sheet, deal or lead.
create or replace function public.old_call_kin(r public.old_policies) returns setof public.old_policies language sql stable security definer set search_path = public as $$
  select o.* from old_policies o where o.agent_id = r.agent_id and (o.id = r.id or o.policy_id = r.policy_id or o.sheet_id = r.sheet_id or o.deal_id = r.deal_id or o.lead_id = r.lead_id) $$;
create or replace function public.old_call_of(r public.old_policies) returns public.agent_calendar_calls language sql stable security definer set search_path = public as $$
  select c.* from agent_calendar_calls c where c.old_id in (select k.id from old_call_kin(r) k) and c.cancelled_at is null and c.done_at is null order by (c.old_id = r.id) desc, c.at limit 1 $$;
-- Should this one have a call at all? P1250's own words decide the rest.
create or replace function public.old_call_wanted(r public.old_policies) returns boolean language sql stable security definer set search_path = public as $$
  select r.want_call and coalesce(r.pay_on, r.paid_on) is not null and r.done_on is null and r.kept_at is null and r.bad is null
     and not save_serves(r.agent_id) and not old_policy_ours(r) and old_call_on(r.agent_id) $$;
create or replace function public.old_call_when(p_at timestamptz, p_tz text) returns text language sql stable set search_path = public as $$
  select to_char(p_at at time zone p_tz, 'Dy, Mon FMDD') || ' at ' || to_char(p_at at time zone p_tz, 'FMHH12:MI AM') $$;

-- 4. The time --------------------------------------------------------------------------------------------------------------------
-- The first open time from a day on, 7 days at most, Monday to Friday: the client's time of day first, then any time from 8 AM to
-- 8 PM on their clock. The page's followUpSlot keeps the same rule (src/lib/oldCall1281.js, p1281.test.js holds them together).
create or replace function public.old_call_slot(p_agent uuid, p_from date, p_best text, p_tz text, p_st text, p_car text, p_except timestamptz default null)
returns timestamptz language plpgsql stable security definer set search_path = public as $$
declare z text := coalesce(old_call_zone(p_tz), old_call_agent_tz(p_agent)); hrs boolean := exists (select 1 from agent_working_hours where agent_id = p_agent);
        k carriers := old_call_carrier(p_car); busy timestamptz[]; lo int; hi int; pass int; i int; m int; d date; f date; t timestamptz; l timestamp; h jsonb;
begin
  select coalesce(array_agg(b.at), '{}') into busy from agent_booked_times(p_agent, null) b where b.at is distinct from p_except;
  f := greatest(p_from, (now() at time zone z)::date);
  for pass in 1 .. 2 loop
    lo := case when pass = 2 then 480 when p_best = 'morning' then 480 when p_best = 'evening' then 1020 else 720 end;
    hi := case when pass = 2 then 1200 when p_best = 'morning' then 720 when p_best = 'evening' then 1200 else 1020 end;
    for i in 0 .. 6 loop
      d := f + i;
      continue when extract(isodow from d) > 5;
      for m in select generate_series(lo, hi - 30, 30) loop
        t := (d + make_interval(mins => m)) at time zone z;
        continue when t < now() + interval '20 minutes';
        if k.hours_status = 'verified' and k.hours is not null and k.hours_tz is not null then
          l := t at time zone k.hours_tz; h := k.hours -> lower(to_char(l, 'Dy'));
          continue when h is null or h ->> 'open' is null or h ->> 'close' is null or l::time < (h ->> 'open')::time or l::time > (h ->> 'close')::time - interval '30 minutes';
        end if;
        continue when exists (select 1 from unnest(busy) b where abs(extract(epoch from (b - t))) < 3600);
        continue when not agent_open_for(p_agent, t, p_st) or not agent_open_for(p_agent, t + interval '29 minutes', p_st);
        return t;
      end loop;
    end loop;
  end loop;
  return null;
end; $$;

-- Puts the call on the calendar, or moves the one that's there. p_at = a time they picked; one that isn't open any more is
-- picked again by itself here (the card's own Change says no instead, old_call_act). Null back = nothing open, so they pick.
create or replace function public.old_call_put(p_id uuid, p_from date, p_at timestamptz default null) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare r old_policies; c agent_calendar_calls; t timestamptz := p_at; z text; nm text; mine boolean;
begin
  select * into r from old_policies where id = p_id for update;
  perform pg_advisory_xact_lock(hashtextextended('booking_slot:' || r.agent_id::text, 0));
  c := old_call_of(r); mine := auth.uid() is not distinct from r.agent_id; z := old_call_agent_tz(r.agent_id);
  if t is not null and (t < now() + interval '15 minutes' or not agent_open_for(r.agent_id, t, r.st)
       or exists (select 1 from agent_booked_times(r.agent_id, null) b where b.at is distinct from c.at and abs(extract(epoch from (b.at - t))) < 1800)) then t := null; end if;
  t := coalesce(t, old_call_slot(r.agent_id, p_from, r.best, r.tz, r.st, r.old_car, c.at));
  if t is null then
    if c.id is not null then update agent_calendar_calls set cancelled_at = now(), off_why = 'full' where id = c.id; end if;
    update old_policies set pick_why = 'full', updated_at = now() where id = r.id;
    if not mine then perform old_policy_tell(r, 'Pick a time to cancel ' || old_policy_who(r) || '''s old policy', 'Your calendar has nothing open that week, so nothing is booked yet.', 'pick:' || current_date); end if;
    return null;
  end if;
  nm := left(btrim(coalesce(r.first, '') || ' ' || coalesce(r.last, '')), 170);
  if c.id is not null then update agent_calendar_calls set at = t, moved_at = case when at <> t then now() else moved_at end, who = nm, tz = r.tz where id = c.id;
  else insert into agent_calendar_calls (agent_id, old_id, at, label, who, tz) values (r.agent_id, r.id, t, left('Cancel ' || coalesce(nullif(r.first, '') || '''s', 'their') || ' old policy', 60), nm, r.tz); end if;
  update old_policies set pick_why = null, updated_at = now() where id = r.id;
  if not mine and t is distinct from c.at then
    perform old_policy_tell(r, 'Your call to cancel ' || old_policy_who(r) || '''s old policy is ' || case when c.id is null then 'booked' else 'moved' end, old_call_when(t, z) || '. Let them know from their card.', 'booked:' || extract(epoch from t)::bigint);
  end if;
  return t;
end; $$;

-- What the calendar should say about this old policy, now. Safe to run any number of times.
create or replace function public.old_call_fit(p_id uuid, p_at timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare r old_policies; k old_policies; c agent_calendar_calls; base date; nm text;
begin
  select * into r from old_policies where id = p_id for update;
  if r.id is null then return; end if;
  -- the client went to another agent: the old agent's calendar lets go of it
  update agent_calendar_calls set cancelled_at = now(), off_why = 'moved_agent' where old_id = r.id and agent_id <> r.agent_id and cancelled_at is null and done_at is null;
  c := old_call_of(r);
  if old_call_wanted(r) then
    base := coalesce(r.pay_on, r.paid_on);
    if c.id is not null and p_at is null then
      -- the first payment moved back past the call, and it isn't paid: the call follows. Paid early: the booked time stays.
      if not old_policy_safe(r) and c.old_id = r.id and c.at > now() and (c.at at time zone coalesce(r.tz, old_call_agent_tz(r.agent_id)))::date < old_call_days(base, 3) and r.moves = 0 and r.misses = 0 and c.moved_at is null then
        perform old_call_put(r.id, old_call_days(base, 3));
      end if;
      nm := left(btrim(coalesce(r.first, '') || ' ' || coalesce(r.last, '')), 170);
      update agent_calendar_calls set who = nm, tz = r.tz, label = left('Cancel ' || coalesce(nullif(r.first, '') || '''s', 'their') || ' old policy', 60) where id = c.id and (who, coalesce(tz, '')) is distinct from (nm, coalesce(r.tz, ''));
      return;
    end if;
    if r.pick_why is not null and p_at is null then return; end if;
    perform old_call_put(r.id, old_call_days(base, 3), p_at);
  elsif c.id is not null then
    select o.* into k from old_call_kin(r) o where old_call_wanted(o) order by o.main desc, o.created_at limit 1;
    if k.id is not null then
      if c.old_id is distinct from k.id then update agent_calendar_calls set old_id = k.id where id = c.id; end if;      -- they still have another one to cancel
    elsif r.done_on is not null and c.at <= now() then update agent_calendar_calls set done_at = now() where id = c.id;   -- the call they just made stays on the day it happened
    else update agent_calendar_calls set cancelled_at = now(), off_why = case when r.done_on is not null then 'done' when r.kept_at is not null then 'kept' when r.bad is not null then r.bad else 'ours' end where id = c.id; end if;
  end if;
end; $$;
create or replace function public.old_call_follow() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('ohvara.old_call', true), '') = 'wait' then return null; end if;     -- whoever is saving runs it themselves, with the time that was picked
  if new.want_call or old.want_call then perform old_call_fit(new.id); end if;
  return null;
exception when others then raise warning 'old_call_follow: %', sqlerrm; return null;                -- never in the way of what they were saving
end; $$;
drop trigger if exists old_call_follow on public.old_policies;
create trigger old_call_follow after update of done_on, kept_at, bad, agent_id, want_call, pay_on, paid_on, policy_id, first, last, tz on public.old_policies
  for each row when ((new.done_on, new.kept_at, new.bad, new.agent_id, new.want_call, new.pay_on, new.paid_on, new.policy_id, new.first, new.last, new.tz)
    is distinct from (old.done_on, old.kept_at, old.bad, old.agent_id, old.want_call, old.pay_on, old.paid_on, old.policy_id, old.first, old.last, old.tz)) execute function public.old_call_follow();

-- 5. The answer ------------------------------------------------------------------------------------------------------------------
-- Yes: one row for this old policy, whatever it came from. w = { deal, lead, policy, sheet, first, last, phone, car, pay_on }, a = the answer.
create or replace function public.old_call_save(p_agent uuid, w jsonb, a jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare r old_policies; lid uuid := (w ->> 'lead')::uuid; pid uuid := (w ->> 'policy')::uuid; sid uuid := (w ->> 'sheet')::uuid; did uuid := (w ->> 'deal')::uuid; l record; c record;
        oc text := left(nullif(btrim(coalesce(a ->> 'carrier', '')), ''), 60); ph text := coalesce(sms_e164(w ->> 'phone'), sms_e164(a ->> 'phone')); b text; z text; s text; pay date := (w ->> 'pay_on')::date; want boolean := old_call_on(p_agent); t timestamptz; zs text[];
begin
  begin t := nullif(a ->> 'at', '')::timestamptz; exception when others then t := null; end;
  select state, qualifier_answers ->> 'best_time' as best, phone into l from leads where id = lid;
  select state, client_timezone, best_time, client_phone into c from policies where id = pid;
  s := upper(left(nullif(btrim(coalesce(c.state, l.state, a ->> 'state', '')), ''), 2)); ph := coalesce(ph, sms_e164(c.client_phone), sms_e164(l.phone));
  z := coalesce(old_call_zone(a ->> 'tz'), old_call_zone(c.client_timezone));
  if z is null and s is not null then select x.tz into zs from state_call_rules x where x.state = s; if array_length(zs, 1) = 1 then z := old_call_zone(zs[1]); end if; end if;
  b := coalesce(old_call_window(a ->> 'best'), old_call_window(c.best_time), old_call_window(l.best));
  perform set_config('ohvara.old_call', 'wait', true);
  select * into r from old_policies x where x.agent_id = p_agent and x.main and ((sid is not null and x.sheet_id = sid) or (did is not null and x.deal_id = did)) order by x.created_at limit 1 for update;
  if r.id is null then   -- the same old policy from before (the first new one fell through, or it was sold on a sheet): the same card
    select * into r from old_policies x where x.agent_id = p_agent and x.done_on is null and playbook_norm(x.old_car) is not distinct from playbook_norm(oc)
       and (x.policy_id = pid or x.lead_id = lid or (x.phone = ph and lower(x.first) = lower(w ->> 'first'))) order by x.main desc, x.created_at desc limit 1 for update;
    if r.id is not null and did is not null and r.deal_id is distinct from did and not (r.policy_id is not distinct from pid and old_policy_safe(r)) then
      update old_policies set issued_on = null, paid_on = null, said_by = null, bad = null, bad_on = null, bad_by = null, bad_told = null, ok_at = null, asked_at = null, nudged_at = null, moves = 0, misses = 0, pick_why = null where id = r.id;
    end if;
  end if;
  if r.id is null then
    insert into old_policies (agent_id, sheet_id, policy_id, lead_id, deal_id, first, last, phone, car, old_car, ask_on, want_call, pay_on, best, tz, st)
    values (p_agent, sid, pid, lid, did, left(w ->> 'first', 80), left(w ->> 'last', 80), ph, left(w ->> 'car', 60), oc, coalesce(pay + 3, old_policy_day() + 21), want, pay, b, z, s) returning * into r;
  else
    update old_policies set policy_id = coalesce(pid, policy_id), lead_id = coalesce(lid, lead_id), deal_id = coalesce(did, deal_id), first = coalesce(left(w ->> 'first', 80), first), last = coalesce(left(w ->> 'last', 80), last), phone = coalesce(ph, phone),
           car = coalesce(left(w ->> 'car', 60), car), old_car = coalesce(oc, old_car), want_call = want, pay_on = coalesce(pay, pay_on), best = coalesce(b, best), tz = coalesce(z, tz), st = coalesce(s, st), kept_at = case when sid is null then null else kept_at end,
           ask_on = case when asked_at is null then coalesce(pay + 3, ask_on) else ask_on end, updated_at = now() where id = r.id returning * into r;
  end if;
  -- what the carrier or Eterna already said about the new one
  if r.policy_id is not null and r.issued_on is null then
    perform old_policy_heard(p.id, 'team', jsonb_strip_nulls(jsonb_build_object('issued', p.new_issued_on, 'paid', p.first_payment_cleared_on))) from policies p where p.id = r.policy_id and (p.new_issued_on is not null or p.first_payment_cleared_on is not null);
  end if;
  perform set_config('ohvara.old_call', '', true);
  begin perform old_call_fit(r.id, t);
  exception when others then raise warning 'old_call_save: %', sqlerrm; update old_policies set pick_why = 'full' where id = r.id; end;      -- the sale and the answer are saved either way; they pick the time
  return r.id;
end; $$;

-- With a deal. old = { yes, carrier, phone, best, tz, at }.
create or replace function public.old_call_deal(d public.deals, a jsonb) returns public.deals
language plpgsql security definer set search_path = public as $$
begin
  if a is null or jsonb_typeof(a) <> 'object' or a ->> 'yes' is null or not old_call_on(d.agent_id) then return d; end if;
  if a ->> 'yes' = 'true' then
    if nullif(btrim(coalesce(a ->> 'carrier', '')), '') is null then raise exception 'Pick the old carrier' using errcode = '22023', hint = 'old_carrier'; end if;
    if deal_ssn(a ->> 'carrier') then raise exception 'That looks like a Social Security number. It never goes in Ohvara' using errcode = '22023', hint = 'old_carrier'; end if;
    perform old_call_save(d.agent_id, jsonb_build_object('deal', d.id, 'lead', d.lead_id, 'policy', d.policy_id, 'first', d.first, 'last', d.last, 'phone', d.phone, 'car', d.carrier, 'pay_on', case when d.status = 'approved' then d.draft_date end), a);
  end if;
  update deals set old = case when a ->> 'yes' = 'true' then 'yes' else 'no' end where id = d.id returning * into d;
  return d;
end; $$;
-- The deal changes later: approved with its date (their tap, or typed in WhatsApp), a new first draft, a fixed name, or taken back.
create or replace function public.old_call_deal_follow() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'taken_back' then
    delete from old_policies where deal_id = new.id and sheet_id is null and done_on is null;       -- the call goes with it
    update old_policies set want_call = false, pay_on = null, deal_id = null, updated_at = now() where deal_id = new.id and done_on is null;      -- one a call sheet made stays, without a call
  else
    update old_policies set first = coalesce(new.first, first), last = coalesce(new.last, last), phone = coalesce(new.phone, phone), car = new.carrier, policy_id = coalesce(policy_id, new.policy_id), lead_id = coalesce(lead_id, new.lead_id),
           pay_on = case when new.status = 'approved' then new.draft_date end, ask_on = case when asked_at is null and new.draft_date is not null then new.draft_date + 3 else ask_on end, updated_at = now()
     where deal_id = new.id and done_on is null;
  end if;
  return null;
exception when others then raise warning 'old_call_deal_follow: %', sqlerrm; return null;
end; $$;
drop trigger if exists old_call_deal_follow on public.deals;
create trigger old_call_deal_follow after update of status, draft_date, first, last, phone, carrier, policy_id, lead_id on public.deals
  for each row when ((new.status, new.draft_date, new.first, new.last, new.phone, new.carrier, new.policy_id, new.lead_id) is distinct from (old.status, old.draft_date, old.first, old.last, old.phone, old.carrier, old.policy_id, old.lead_id))
  execute function public.old_call_deal_follow();

-- With a call sheet: P1250's own trigger has made the row by now. The sheet has the old carrier; only the time of day is new.
create or replace function public.old_call_sheet(p_sheet uuid, a jsonb) returns void language plpgsql security definer set search_path = public as $$
declare s call_sheets; nm text; f text;
begin
  select * into s from call_sheets where id = p_sheet;
  if s.id is null or not old_call_on(s.agent_id) or not exists (select 1 from old_policies where sheet_id = s.id and main) then return; end if;
  nm := btrim(coalesce(s.info ->> 'name', '')); f := split_part(nm, ' ', 1);
  perform old_call_save(s.agent_id, jsonb_build_object('sheet', s.id, 'lead', s.lead_id, 'policy', s.policy_id, 'first', f, 'last', btrim(substr(nm, length(f) + 1)), 'phone', s.phone, 'car', s.sale ->> 'carrier',
    'pay_on', case when s.sale ->> 'approved' = 'true' then s.sale ->> 'draft' end), coalesce(case when jsonb_typeof(a) = 'object' then a end, '{}'::jsonb) || jsonb_build_object('carrier', s.info ->> 'old_carrier', 'state', s.info ->> 'state'));
exception when others then raise warning 'old_call_sheet: %', sqlerrm;                                  -- never in the way of a sale
end; $$;
create or replace function public.old_call_sheet_follow() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.sale ->> 'approved' = 'true' and new.sale ->> 'draft' ~ '^\d{4}-\d{2}-\d{2}$' then
    update old_policies set pay_on = (new.sale ->> 'draft')::date, updated_at = now() where sheet_id = new.id and want_call and done_on is null and pay_on is distinct from (new.sale ->> 'draft')::date;
  end if;
  return null;
exception when others then raise warning 'old_call_sheet_follow: %', sqlerrm; return null;
end; $$;
drop trigger if exists old_policy_from_sheet_call on public.call_sheets;
create trigger old_policy_from_sheet_call after update of sale on public.call_sheets for each row when (new.status = 'sold' and new.sale is distinct from old.sale) execute function public.old_call_sheet_follow();

-- On its own: Athena marked it Sold, or they said No and it was Yes. p = { lead_id | policy_id, draft, old }.
create or replace function public.old_call_answer(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare ghost_ boolean := public.ghost_guard(); me uuid := old_policy_me(); l leads; c policies; d date; id_ uuid; a jsonb := p -> 'old'; f text; nm text;
begin
  if not old_call_on(me) then raise exception 'That isn''t on for you yet' using errcode = '42501', hint = 'off'; end if;
  if (p ->> 'lead_id') ~ '^[0-9a-f-]{36}$' then select * into l from leads where id = (p ->> 'lead_id')::uuid and assigned_rep_id = me and outcome = 'sold'; end if;
  if (p ->> 'policy_id') ~ '^[0-9a-f-]{36}$' then select * into c from policies where id = (p ->> 'policy_id')::uuid and agent_id = me and archived_at is null; end if;
  if l.id is null and c.id is null then raise exception 'That person isn''t sold, or isn''t yours' using errcode = '42501'; end if;
  if a ->> 'yes' is distinct from 'true' then return coalesce(my_old_policies(), '{}'::jsonb); end if;
  if nullif(btrim(coalesce(a ->> 'carrier', '')), '') is null then raise exception 'Pick the old carrier' using errcode = '22023', hint = 'old_carrier'; end if;
  begin d := nullif(p ->> 'draft', '')::date; exception when others then d := null; end;
  if d < current_date - 60 or d > current_date + 400 then raise exception 'Check the first draft date' using errcode = '22023', hint = 'draft'; end if;
  perform pg_advisory_xact_lock(hashtextextended('deal:' || me::text, 0));
  nm := btrim(coalesce(l.contact_name, btrim(coalesce(c.client_first_name, '') || ' ' || coalesce(c.client_last_name, '')))); f := split_part(nm, ' ', 1);
  id_ := old_call_save(me, jsonb_build_object('lead', l.id, 'policy', coalesce(c.id, l.client_policy_id), 'first', f, 'last', btrim(substr(nm, length(f) + 1)), 'phone', coalesce(l.phone, c.client_phone), 'car', coalesce(l.sale_carrier, c.carrier_name), 'pay_on', d), a);
  return my_old_policies() || jsonb_build_object('id', id_);
end; $$;

-- The time, before anything is saved. p = { lead_id, policy_id, carrier, best, tz, state, draft }.
create or replace function public.old_call_preview(p jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := old_policy_me(); r old_policies; c agent_calendar_calls; d date; t timestamptz; z text; st text; best_ text; zs text[]; k carriers;
begin
  if not old_call_on(me) then return jsonb_build_object('on', false); end if;
  if save_serves(me) then return jsonb_build_object('on', true, 'ours', true); end if;
  begin d := nullif(p ->> 'draft', '')::date; exception when others then d := null; end;
  if (p ->> 'policy_id') ~ '^[0-9a-f-]{36}$' then select x.state, x.client_timezone, x.best_time into st, z, best_ from policies x where x.id = (p ->> 'policy_id')::uuid and x.agent_id = me; end if;
  if st is null and (p ->> 'lead_id') ~ '^[0-9a-f-]{36}$' then select x.state, x.qualifier_answers ->> 'best_time' into st, best_ from leads x where x.id = (p ->> 'lead_id')::uuid and x.assigned_rep_id = me; end if;
  st := upper(left(coalesce(st, p ->> 'state'), 2)); z := coalesce(old_call_zone(p ->> 'tz'), old_call_zone(z));
  if z is null then select x.tz into zs from state_call_rules x where x.state = st; if array_length(zs, 1) = 1 then z := old_call_zone(zs[1]); end if; end if;
  k := old_call_carrier(p ->> 'carrier');
  -- somebody with a cancel call already: the second old policy goes on the same call
  select o.* into r from old_policies o where o.agent_id = me and o.done_on is null and o.kept_at is null and (o.lead_id::text = p ->> 'lead_id' or o.policy_id::text = p ->> 'policy_id') order by o.main desc limit 1;
  if r.id is not null then c := old_call_of(r); end if;
  if d is not null then t := coalesce(c.at, old_call_slot(me, old_call_days(d, 3), coalesce(old_call_window(p ->> 'best'), old_call_window(best_)), z, st, p ->> 'carrier')); end if;
  return jsonb_build_object('on', true, 'at', t, 'tz', z, 'mine', old_call_agent_tz(me), 'best', old_call_window(best_), 'from', old_call_days(d, 3), 'full', d is not null and t is null, 'already', c.id is not null, 'hours', k.hours_status = 'verified');
end; $$;

-- 6. What they tap on the card ---------------------------------------------------------------------------------------------------
create or replace function public.old_call_act(r public.old_policies, p_act text, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare c agent_calendar_calls := old_call_of(r); z text := coalesce(old_call_zone(r.tz), old_call_agent_tz(r.agent_id)); t timestamptz; k old_policies; day date;
begin
  if not old_call_on(r.agent_id) then raise exception 'That isn''t on for you yet' using errcode = '42501', hint = 'off'; end if;
  if c.old_id is not null and c.old_id <> r.id then select * into r from old_policies where id = c.old_id for update; end if;      -- two old policies, one call: it's counted in one place
  if p_act in ('not_yet', 'no_answer') then
    if c.id is null then raise exception 'There''s no call booked' using errcode = '55000'; end if;
    if (p ->> 'at') is not null and (p ->> 'at')::timestamptz is distinct from c.at then return; end if;                          -- a double tap: it moved already
    day := greatest((c.at at time zone z)::date, (now() at time zone z)::date);
    if (case p_act when 'not_yet' then r.moves else r.misses end) >= 3 then
      update agent_calendar_calls set cancelled_at = now(), off_why = p_act where id = c.id;
      update old_policies set pick_why = case p_act when 'not_yet' then 'unpaid' else 'noanswer' end, updated_at = now() where id = r.id;
    else
      update old_policies set moves = moves + (p_act = 'not_yet')::int, misses = misses + (p_act = 'no_answer')::int, updated_at = now() where id = r.id;
      perform old_call_put(r.id, old_call_days(day, case p_act when 'not_yet' then 3 else 1 end));
    end if;
  elsif p_act = 'pick' then
    begin t := (p ->> 'at')::timestamptz; exception when others then t := null; end;
    if r.bad is not null or r.kept_at is not null or save_serves(r.agent_id) or old_policy_ours(r) then raise exception 'There''s no call to book for this one' using errcode = '55000'; end if;
    if coalesce(r.pay_on, r.paid_on) is null then raise exception 'It isn''t approved yet. The call books itself once it is' using errcode = '55000'; end if;
    if t is null or t < now() + interval '15 minutes' then raise exception 'Pick a time at least 15 minutes ahead' using errcode = '22023', hint = 'at'; end if;
    if t > now() + interval '120 days' then raise exception 'Pick a day in the next few months' using errcode = '22023', hint = 'at'; end if;
    perform pg_advisory_xact_lock(hashtextextended('booking_slot:' || r.agent_id::text, 0));
    if not agent_open_for(r.agent_id, t, r.st) then raise exception 'That time is outside your hours or on a blocked day' using errcode = '22023', hint = 'outside_hours'; end if;
    if exists (select 1 from agent_booked_times(r.agent_id, null) b where b.at is distinct from c.at and abs(extract(epoch from (b.at - t))) < 1800) then
      raise exception 'That time is within 30 minutes of another call. Pick another time.' using errcode = '22023', hint = 'booking_gap'; end if;
    perform set_config('ohvara.old_call', 'wait', true); update old_policies set want_call = true where id = r.id and not want_call; perform set_config('ohvara.old_call', '', true);
    perform old_call_put(r.id, t::date, t);
    c := old_call_of(r); update agent_calendar_calls set moved_at = coalesce(moved_at, now()) where id = c.id;                       -- their own pick stays where they put it
  elsif p_act = 'off' then                                                                                                       -- off their calendar; the card stays, and they can book it again
    if c.id is not null then update agent_calendar_calls set cancelled_at = now(), off_why = 'agent' where id = c.id; end if;
    perform set_config('ohvara.old_call', 'wait', true); update old_policies set want_call = false, pick_why = null, updated_at = now() where id in (select o.id from old_call_kin(r) o) and want_call; perform set_config('ohvara.old_call', '', true);
  elsif p_act = 'told' then
    update old_policies set told_at = c.at, told_day = case when p ->> 'kind' = 'day' then c.at else told_day end where id = r.id and c.id is not null;
  end if;
end; $$;

-- 7. P1250's functions, with the call in them --------------------------------------------------------------------------------------
create or replace function public.old_policy_settle(p_id uuid, p_mine boolean default false) returns void language plpgsql security definer set search_path to 'public' as $$
declare r old_policies; w text; c agent_calendar_calls; off_ boolean;
begin
  select * into r from old_policies where id = p_id for update;
  if r.id is null or r.done_on is not null or r.kept_at is not null then return; end if;
  if old_policy_safe(r) then
    if r.ok_at is null then
      update old_policies set ok_at = now(), bad_told = null, nudged_at = null, updated_at = now() where id = r.id;
      perform old_policy_to_vas(r.id);
      if not p_mine then
        c := old_call_of(r);
        perform old_policy_tell(r, 'OK to cancel ' || old_policy_who(r) || '''s old policy', 'The new one is issued and paid. ' || case when old_policy_ours(r) then 'Our team makes the call.'
          when c.at > now() then 'Your call with them is ' || old_call_when(c.at, old_call_agent_tz(r.agent_id)) || '.'                       -- P1281
          else 'Call ' || coalesce(r.old_car, 'the old carrier') || ' with them on the line.' end, 'ok:' || r.issued_on || ':' || r.paid_on);
      end if;
    end if;
    return;
  end if;
  if r.ok_at is not null then
    update old_policies set ok_at = null, updated_at = now() where id = r.id;
    perform old_policy_from_vas(r.id, 'The new policy isn''t paid');
  end if;
  if r.bad is not null and r.bad is distinct from r.bad_told then
    update old_policies set bad_told = r.bad, updated_at = now() where id = r.id;
    w := case r.bad when 'declined' then 'The new one was declined' when 'withdrawn' then 'The new one was withdrawn' when 'lapsed' then 'The new one lapsed' else 'The new one missed a payment' end;
    off_ := exists (select 1 from agent_calendar_calls x where x.old_id in (select o.id from old_call_kin(r) o) and x.off_why = r.bad and x.cancelled_at > now() - interval '1 minute');          -- P1281
    if not p_mine then perform old_policy_tell(r, 'Don''t cancel ' || old_policy_who(r) || '''s old policy', w || '. They still need the old one.' || case when off_ then ' Your call to cancel it is off your calendar.' else '' end, 'bad:' || r.bad || ':' || coalesce(r.bad_on, old_policy_day())); end if;
  end if;
end; $$;

create or replace function public.old_policy_daily() returns integer language plpgsql security definer set search_path to 'public' as $$
declare r old_policies; c agent_calendar_calls; n int := 0; today date := old_policy_day();
begin
  for r in select * from old_policies where done_on is null and kept_at is null order by created_at limit 5000 loop
    begin
      if r.want_call then perform old_call_fit(r.id); select * into r from old_policies where id = r.id; end if;       -- P1281: Servicing started, or something changed out of sight
      c := old_call_of(r);
      if old_policy_safe(r) then
        perform old_policy_to_vas(r.id);                                                                      -- Servicing started after it was OK
        if not old_policy_ours(r) and r.ok_at < now() - interval '3 days' and r.nudged_at is null and not coalesce(c.at > now() - interval '12 hours', false) then
          update old_policies set nudged_at = now() where id = r.id;
          perform old_policy_tell(r, old_policy_who(r) || ' may be paying for two policies', 'The new one is paid. The old ' || coalesce(r.old_car || ' one', 'one') || ' is still open.', 'two'); n := n + 1;
        end if;
      else
        -- a cancel call booked for the next day and a half can't happen yet: let it go, so nobody is marked as missing it
        if old_policy_booked(r) < now() + interval '36 hours' and old_policy_from_vas(r.id, 'The new policy isn''t paid yet') then
          perform old_policy_tell(r, old_policy_who(r) || '''s cancel call is off for now', 'The new policy isn''t paid yet. Our team calls once it is.', 'unbooked:' || today); n := n + 1;
        end if;
        if c.at > now() - interval '2 days' then
          -- P1281: the working day before the call, once for each booked time. In place of "is it paid yet?" below.
          if c.old_id = r.id and r.bad is null and r.asked_for is distinct from c.at and today >= old_call_days((c.at at time zone 'America/Chicago')::date, -1) then
            update old_policies set asked_for = c.at where id = r.id;
            perform old_policy_tell(r, 'Did ' || old_policy_who(r) || '''s first payment go through?', 'Your call to cancel the old policy is ' || old_call_when(c.at, old_call_agent_tz(r.agent_id)) || '. Tap Yes or Not yet.', 'paid:' || extract(epoch from c.at)::bigint); n := n + 1;
          end if;
        elsif r.main and r.bad is null and r.asked_at is null and r.ask_on <= today then
          update old_policies set asked_at = now() where id = r.id;
          perform old_policy_tell(r, 'Is ' || old_policy_who(r) || '''s new policy paid yet?', 'Tell us when the first payment clears, so you know when the old one is safe to cancel.', 'ask'); n := n + 1;
        end if;
      end if;
    exception when others then raise warning 'old_policy_daily %: %', r.id, sqlerrm; end;
  end loop;
  -- how long it's kept: the old policy's number and the phone go 90 days after it's settled, everything after 400 days
  update servicing_tasks t set note = replace(t.note, o.old_num, '(removed)') from old_policies o where t.id = o.task_id and o.old_num is not null and o.done_on < today - 90;
  update old_policies set old_num = null, phone = null where (old_num is not null or phone is not null) and (done_on < today - 90 or kept_at < now() - interval '90 days');
  delete from old_policies where created_at < now() - interval '400 days';
  return n;
end; $$;

-- The call, as the card shows it. day = it's the working day before, or later: time to check the payment, or to remind them.
create or replace function public.old_call_json(r public.old_policies) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c agent_calendar_calls; m old_policies := r; mine text := old_call_agent_tz(r.agent_id); near_ boolean;
begin
  if r.done_on is not null or r.kept_at is not null or not old_call_on(r.agent_id) then return '{}'::jsonb; end if;
  if not r.want_call then return jsonb_build_object('can', coalesce(r.pay_on, r.paid_on) is not null and r.bad is null, 'tz', r.tz, 'state', r.st, 'mine', mine, 'pay_on', r.pay_on); end if;
  c := old_call_of(r);
  if c.old_id is not null and c.old_id <> r.id then select * into m from old_policies where id = c.old_id; end if;
  near_ := coalesce((now() at time zone mine)::date >= old_call_days((c.at at time zone mine)::date, -1), false);
  return jsonb_build_object('want', r.want_call, 'best', r.best, 'tz', r.tz, 'state', r.st, 'mine', mine, 'pay_on', r.pay_on, 'pick', case when c.id is null then m.pick_why end, 'moves', m.moves, 'misses', m.misses,
    'tel', coalesce((select p.client_phone from policies p where p.id = r.policy_id), r.phone),
    'call', case when c.id is not null then jsonb_build_object('id', c.id, 'at', c.at, 'moved', c.moved_at is not null, 'near', near_, 'today', c.at < now() + interval '15 minutes' or (c.at at time zone mine)::date <= (now() at time zone mine)::date) end,
    'ask', c.id is not null and near_ and not old_policy_safe(r) and r.bad is null, 'told', c.at is not null and m.told_at is not distinct from c.at, 'told_other', m.told_at is not null and m.told_at is distinct from c.at, 'told_day', c.at is not null and m.told_day is not distinct from c.at,
    'with_', c.old_id is not null and c.old_id <> r.id);
end; $$;

-- 8. The functions that were there already ----------------------------------------------------------------------------------------
do $$
declare f record; r record; d text; n int; cr boolean;
begin
  create temp table p1281 on commit drop as select * from (values
    ('public.my_old_policies()', 'if not call_sheet_is_on(auth.uid()) then return null', 'if not old_policy_on(auth.uid()) then return null', 1, 1),
    ('public.old_policy_json(old_policies)', '''given'', exists (select 1 from policies p where p.id = r.policy_id and p.agent_id <> r.agent_id),', '''lead'', r.lead_id, ''given'', exists (select 1 from policies p where p.id = r.policy_id and p.agent_id <> r.agent_id),', 1, 2),
    ('public.old_policy_json(old_policies)', 'select jsonb_build_object(''id'', r.id,', 'select old_call_json(r) || jsonb_build_object(''id'', r.id,', 1, 3),
    ('public.old_policy_act(uuid,text,jsonb)', 'me uuid := call_sheet_me();', 'me uuid := old_policy_me();', 1, 4),
    ('public.old_policy_act(uuid,text,jsonb)', 'or o.policy_id = r.policy_id or o.sheet_id = r.sheet_id)', 'or o.policy_id = r.policy_id or o.sheet_id = r.sheet_id or o.deal_id = r.deal_id)', 1, 5),
    ('public.old_policy_act(uuid,text,jsonb)', '(o.sheet_id = r.sheet_id or o.policy_id = r.policy_id or o.id = r.id)', '(o.sheet_id = r.sheet_id or o.policy_id = r.policy_id or o.deal_id = r.deal_id or o.id = r.id)', 2, 6),
    ('public.old_policy_act(uuid,text,jsonb)', 'insert into old_policies (agent_id, sheet_id, policy_id, main,', 'insert into old_policies (lead_id, deal_id, want_call, pay_on, best, tz, st, agent_id, sheet_id, policy_id, main,', 1, 7),
    ('public.old_policy_act(uuid,text,jsonb)', 'values (me, r.sheet_id, r.policy_id, false,', 'values (r.lead_id, r.deal_id, r.want_call, r.pay_on, r.best, r.tz, r.st, me, r.sheet_id, r.policy_id, false,', 1, 8),
    ('public.old_policy_act(uuid,text,jsonb)', 'else raise exception ''Unknown'' using errcode = ''22023''; end if;', 'elsif p_act in (''not_yet'', ''no_answer'', ''pick'', ''told'', ''off'') then perform old_call_act(r, p_act, p);
  else raise exception ''Unknown'' using errcode = ''22023''; end if;', 1, 9),
    ('public.deal_submit(uuid,jsonb)', 'perform deal_wa_put(d);', 'perform deal_wa_put(d);
  d := old_call_deal(d, p -> ''old'');', 1, 10),
    ('public.deal_change(uuid,jsonb)', 'return deal_json(d);', 'd := old_call_deal(d, p -> ''old'');
  return deal_json(d);', 1, 11),
    ('public.deal_json(deals)', '''to_service'', d.policy_id is null', '''old'', d.old, ''old_card'', (select old_policy_json(o) from old_policies o where o.deal_id = d.id and o.main order by o.created_at limit 1), ''to_service'', d.policy_id is null', 1, 12),
    ('public.my_deals()', '''servicing'', deal_serves(me),', '''servicing'', deal_serves(me), ''old_on'', old_call_on(me),', 1, 13),
    ('public.call_sheet_sold(uuid,jsonb)', 'return call_sheet_json(s) || jsonb_build_object(''submit'', serv and pid is null);', 'perform old_call_sheet(s.id, p_sale -> ''old'');
  return call_sheet_json(s) || jsonb_build_object(''submit'', serv and pid is null);', 1, 14),
    ('public.athena_facts()', '''policy_id'', c.policy_id, ''at'', c.at, ''label'', c.label)', '''policy_id'', coalesce(c.policy_id, (select o.policy_id from old_policies o where o.id = c.old_id)), ''who'', c.who, ''old'', c.old_id is not null, ''at'', c.at, ''label'', c.label)', 1, 15),
    ('public.admin_clients_alone()', 'and call_sheet_is_on(p.id))', 'and old_policy_on(p.id))', 1, 16),
    ('public.admin_give_old_policy(uuid,uuid)', 'if not call_sheet_is_on(p_agent) or', 'if not old_policy_on(p_agent) or', 1, 17),
    ('public.team_start_with(uuid)', 'if k = ''house'' then', 'insert into old_call_teams (team_id, is_on) values (p_team, true) on conflict do nothing;                       -- P1281
  if k = ''house'' then', 1, 18),
    ('public.admin_whats_new(text)', '(''sheet'', t.call_sheets_on),', '(''sheet'', t.call_sheets_on),
          (''oldcall'', exists (select 1 from old_call_teams z where z.team_id = t.id and z.is_on)),       -- P1281', 1, 19),
    ('public.admin_whats_new(text)', '''same'', s.same_for_all, ''athena'',', '''same'', s.same_for_all, ''oldcall'', s.same_for_all and not exists (select 1 from agent_teams t where t.active and not exists (select 1 from old_call_teams z where z.team_id = t.id and z.is_on)), ''athena'',', 1, 20)
  ) x(fn, was, now, times, k);
  for f in select fn from p1281 group by fn order by min(k) loop
    d := pg_get_functiondef(to_regprocedure(f.fn));
    if d is null then raise exception 'P1281: % is missing', f.fn; end if;
    cr := position(E'\r' in d) > 0; if cr then d := replace(d, E'\r', ''); end if;
    for r in select * from p1281 where fn = f.fn order by k loop
      if position(r.now in d) > 0 then continue; end if;                                                        -- run before
      n := (length(d) - length(replace(d, r.was, ''))) / length(r.was);
      if n <> r.times then raise exception 'P1281: % reads another way now (% times): %', r.fn, n, left(r.was, 80); end if;
      d := replace(d, r.was, r.now);
    end loop;
    execute d;
  end loop;
  drop table p1281;
end $$;

-- 9. Rights: the page asks two questions of its own. The rest is only for the functions above ------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['old_call_on(uuid)', 'old_policy_on(uuid)', 'old_policy_me()', 'old_call_zone(text)', 'old_call_agent_tz(uuid)', 'old_call_days(date,int)', 'old_call_carrier(text)', 'old_call_window(text)', 'old_call_kin(old_policies)', 'old_call_of(old_policies)',
    'old_call_wanted(old_policies)', 'old_call_when(timestamptz,text)', 'old_call_slot(uuid,date,text,text,text,text,timestamptz)', 'old_call_put(uuid,date,timestamptz)', 'old_call_fit(uuid,timestamptz)', 'old_call_follow()', 'old_call_save(uuid,jsonb,jsonb)', 'old_call_deal(deals,jsonb)',
    'old_call_deal_follow()', 'old_call_sheet(uuid,jsonb)', 'old_call_sheet_follow()', 'old_call_act(old_policies,text,jsonb)', 'old_call_json(old_policies)', 'old_policy_settle(uuid,boolean)', 'old_policy_daily()', 'old_call_answer(jsonb)', 'old_call_preview(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  grant execute on function public.old_call_answer(jsonb), public.old_call_preview(jsonb) to authenticated;
end $$;
