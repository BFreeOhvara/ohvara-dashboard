-- 391_p1250_old_policy.sql — P1250 (Nate, Dec 23): don't cancel the old policy too early. Add-only.
--   * A call sheet marked "replacing: cancel" and Sold puts one row here per old policy. "Don't cancel yet" until the new policy is
--     issued AND its first payment cleared: a carrier email, Eterna (P1240), our team, or the agent's tap with the date.
--   * Declined, withdrawn, lapsed or a missed payment: it stays "don't cancel", and the agent is told.
--   * OK to cancel, with Servicing: one carrier_call step for our VAs, the same one an agent asks for today, or the cancel call
--     already booked. Never both, never twice. Without Servicing: the old carrier's number and hours, and the agent calls.
--   * The client can change their mind until it's done. Nothing here talks to a carrier or a client.
--   * For these clients the replacement gate (246) also waits for the first payment. Every other policy: as it was.
--   * On where call sheets are on (call_sheet_is_on): the test team. Undo: supabase/undo/391_undo.sql.

do $$
begin
  if to_regprocedure('public.save_serves(uuid)') is null then raise exception 'P1250: needs 389 first'; end if;
  if position('call_for' in pg_get_functiondef('public.call_sheet_field(text,text)'::regprocedure)) = 0 then raise exception 'P1250: needs 383 first'; end if;
end $$;

-- 1. The table: no policies, no direct rights --------------------------------------------------------------------------------
create table if not exists public.old_policies (
  id         uuid primary key default gen_random_uuid(),
  agent_id   uuid not null references public.profiles(id) on delete cascade,
  sheet_id   uuid references public.call_sheets(id) on delete set null,
  policy_id  uuid references public.policies(id) on delete cascade,                -- the NEW policy, once it's a client
  main       boolean not null default true,                                       -- the one on the sheet; false = added on the card
  first      text check (length(first) <= 80), last text check (length(last) <= 80), phone text,
  car        text check (length(car) <= 60),                                      -- the new carrier
  old_car    text check (length(old_car) <= 200), old_num text check (length(old_num) <= 40),
  issued_on  date, paid_on date, said_by text check (said_by in ('agent', 'eterna', 'notice', 'team')),
  bad        text check (bad in ('declined', 'withdrawn', 'missed', 'lapsed')), bad_on date, bad_by text, bad_told text,
  ok_at      timestamptz, vas_at timestamptz, vas_off text, task_id uuid references public.servicing_tasks(id) on delete set null,
  ask_on     date, asked_at timestamptz, nudged_at timestamptz,
  kept_at    timestamptz, done_on date, done_by text check (done_by in ('agent', 'vas')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((done_on is null) = (done_by is null))
);
create unique index if not exists old_policies_sheet_idx on public.old_policies (sheet_id) where main and sheet_id is not null;
create index if not exists old_policies_agent_idx on public.old_policies (agent_id);
create index if not exists old_policies_policy_idx on public.old_policies (policy_id);
create index if not exists old_policies_task_idx on public.old_policies (task_id) where task_id is not null;
alter table public.old_policies enable row level security;
revoke all on public.old_policies from public, anon, authenticated;
comment on table public.old_policies is 'P1250: an old policy a client is replacing, and whether it is safe to cancel yet. Read only through my_old_policies, by its agent.';

insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select 'old_policy', array['agent'], 'Old policies to cancel', false, null, true, true, false, true, coalesce((select max(sort) from public.notification_types), 0) + 1, true
 where not exists (select 1 from public.notification_types where type = 'old_policy');

-- 2. Small answers --------------------------------------------------------------------------------------------------------------
create or replace function public.old_policy_day() returns date language sql stable set search_path = public as $$ select (now() at time zone 'America/Chicago')::date $$;
create or replace function public.old_policy_safe(r public.old_policies) returns boolean language sql immutable set search_path = public as $$
  select r.issued_on is not null and r.paid_on is not null and r.bad is null $$;
create or replace function public.old_policy_who(r public.old_policies) returns text language sql immutable set search_path = public as $$
  select coalesce(nullif(r.first, '') || coalesce(' ' || upper(left(nullif(r.last, ''), 1)) || '.', ''), 'Your client') $$;
create or replace function public.old_policy_tell(r public.old_policies, p_title text, p_detail text, p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform notify(r.agent_id, 'old_policy', p_title, p_detail, '/agent/clients?old=1', true, 'old_policy:' || r.id || ':' || p_key, jsonb_build_object('policy_id', r.policy_id));
end; $$;
-- Our team does the call: the agent has Servicing, it's paid, the client is in Ohvara, and we haven't handed it back.
create or replace function public.old_policy_ours(r public.old_policies) returns boolean language sql stable security definer set search_path = public as $$
  select r.vas_off is null and save_serves(r.agent_id) and exists (select 1 from policies p where p.id = r.policy_id and p.archived_at is null and p.closed_at is null) $$;
-- The cancel call Submit already booked for this client.
create or replace function public.old_policy_booked(r public.old_policies) returns timestamptz language sql stable security definer set search_path = public as $$
  select p.scheduled_call_at from policies p where r.main and p.id = r.policy_id and p.fulfillment_assigned and p.replaced_old_policy is true and p.archived_at is null
     and p.fulfillment_stage::text is distinct from 'Complete' and p.scheduled_call_at > now() $$;
-- May our team cancel for this policy yet? Used by the replacement gate, for everyone who can touch the policy.
create or replace function public.old_policy_waits(p_policy uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from old_policies r where r.policy_id = p_policy and r.main
                    and (r.done_by = 'agent' or (r.done_on is null and (r.kept_at is not null or not old_policy_safe(r))))) $$;

-- 3. With our VAs, once -----------------------------------------------------------------------------------------------------------
create or replace function public.old_policy_to_vas(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r old_policies; k uuid; v uuid;
begin
  select * into r from old_policies where id = p_id for update;
  if r.vas_at is not null or r.done_on is not null or r.kept_at is not null or not old_policy_safe(r) or not old_policy_ours(r) then return; end if;
  if old_policy_booked(r) is not null then
    for v in select * from notify_vas_for(r.policy_id) loop
      perform notify(v, 'task_due', 'Cancel ' || notify_policy_short(r.policy_id) || '''s old policy, due today', 'The new policy is issued and its first payment cleared.' || coalesce(' Old carrier: ' || r.old_car || '.', ''),
                     '/fulfillment/pipeline/' || r.policy_id, true, 'replacement_ready:' || r.policy_id, jsonb_build_object('policy_id', r.policy_id));
    end loop;
  else
    insert into servicing_tasks (agent_id, policy_id, kind, status, note, requested_by, requested_by_id)
    values (r.agent_id, r.policy_id, 'carrier_call', 'requested', 'Cancel the old policy' || coalesce(' with ' || r.old_car, '') || coalesce(', policy number ' || r.old_num, '')
            || '. The new one is issued and its first payment cleared.', 'system', auth.uid()) returning id into k;
    insert into policy_events (policy_id, agent_id, kind, actor_id, actor_name, actor_role, detail)
    values (r.policy_id, r.agent_id, 'service_request', null, 'Ohvara', 'system', jsonb_build_object('label', 'Service request', 'request_id', k, 'request_kind', 'carrier_call'));
  end if;
  update old_policies set vas_at = now(), task_id = k where id = r.id;
end; $$;
-- Take it back: a step nobody started is cancelled, a booked cancel call that can't happen is let go. False = they're on it now.
create or replace function public.old_policy_from_vas(p_id uuid, p_why text) returns boolean
language plpgsql security definer set search_path = public as $$
declare r old_policies; st text; who text := coalesce(current_setting('request.jwt.claims', true), '');
begin
  select * into r from old_policies where id = p_id for update;
  select status into st from servicing_tasks where id = r.task_id;
  if st = 'in_progress' or (r.main and exists (select 1 from policies p where p.id = r.policy_id and p.replaced_old_policy is true and p.call_live_since is not null and p.fulfillment_stage::text is distinct from 'Complete')) then return false; end if;
  update old_policies set vas_at = null, task_id = null where id = r.id;                    -- first, so the step's own trigger has nothing to say
  if st in ('requested', 'scheduled') then update servicing_tasks set status = 'cancelled', cancel_reason = p_why where id = r.task_id; end if;
  if old_policy_booked(r) is not null then
    -- Ohvara lets the call go, not the agent: an agent's own change always needs a new time (policies_booking_rules, 187)
    perform set_config('request.jwt.claims', '', true);
    update policies set scheduled_call_at = null where id = r.policy_id;
    perform set_config('request.jwt.claims', who, true);
  end if;
  return true;
end; $$;

-- 4. After anything changes ------------------------------------------------------------------------------------------------------
create or replace function public.old_policy_settle(p_id uuid, p_mine boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare r old_policies; w text;
begin
  select * into r from old_policies where id = p_id for update;
  if r.id is null or r.done_on is not null or r.kept_at is not null then return; end if;
  if old_policy_safe(r) then
    if r.ok_at is null then
      update old_policies set ok_at = now(), bad_told = null, nudged_at = null, updated_at = now() where id = r.id;
      perform old_policy_to_vas(r.id);
      if not p_mine then
        perform old_policy_tell(r, 'OK to cancel ' || old_policy_who(r) || '''s old policy', 'The new one is issued and paid. ' || case when old_policy_ours(r) then 'Our team makes the call.'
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
    if not p_mine then perform old_policy_tell(r, 'Don''t cancel ' || old_policy_who(r) || '''s old policy', w || '. They still need the old one.', 'bad:' || r.bad || ':' || coalesce(r.bad_on, old_policy_day())); end if;
  end if;
end; $$;
-- What we heard about the new policy, for every old one it replaces. p: issued, paid (dates), bad, good (a problem is over), off (a source took it back).
create or replace function public.old_policy_heard(p_policy uuid, p_by text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r old_policies; i date := (p ->> 'issued')::date; d date := (p ->> 'paid')::date; today date := old_policy_day();
begin
  for r in select * from old_policies where policy_id = p_policy and done_on is null order by created_at for update loop
    if p ->> 'off' = 'true' and r.said_by = p_by then r.issued_on := null; r.paid_on := null; r.said_by := null; end if;
    if i is not null then r.issued_on := least(i, today); r.said_by := p_by; end if;
    if d is not null then r.paid_on := least(greatest(d, r.issued_on), today); r.said_by := p_by; end if;
    if p ->> 'bad' is not null then r.bad := p ->> 'bad'; r.bad_on := coalesce((p ->> 'on')::date, today); r.bad_by := p_by;
    elsif r.bad is not null and (d is not null or p ->> 'good' = 'true') then r.bad := null; r.bad_on := null; r.bad_by := null; r.bad_told := null; end if;
    update old_policies set issued_on = r.issued_on, paid_on = r.paid_on, said_by = r.said_by, bad = r.bad, bad_on = r.bad_on, bad_by = r.bad_by, bad_told = r.bad_told, updated_at = now() where id = r.id;
    perform old_policy_settle(r.id, p_by = 'agent');
  end loop;
end; $$;

-- 5. From the call sheet -----------------------------------------------------------------------------------------------------------
create or replace function public.old_policy_find(p_agent uuid, p_phone text, p_first text, p_since timestamptz) returns uuid language sql stable security definer set search_path = public as $$
  select p.id from policies p where p_phone is not null and p.agent_id = p_agent and p.archived_at is null and p.closed_at is null and sms_e164(p.client_phone) = p_phone
     and lower(split_part(btrim(coalesce(p.client_first_name, '')), ' ', 1)) = lower(p_first) and p.created_at > p_since - interval '1 day' order by p.created_at desc limit 1 $$;
create or replace function public.old_policy_from_sheet() returns trigger
language plpgsql security definer set search_path = public as $$
declare s call_sheets := new; r old_policies; nm text := nullif(btrim(coalesce(new.info ->> 'name', '')), ''); f text; l text; oc text := nullif(btrim(coalesce(new.info ->> 'old_carrier', '')), '');
        want boolean; was boolean := false; dr date; pid uuid;
begin
  if s.status <> 'sold' or s.erased_at is not null then return null; end if;                    -- erasing the sheet leaves the card
  want := s.info ->> 'replacing' = 'yes' and s.info ->> 'old_plan' = 'cancel';
  if tg_op = 'UPDATE' then was := old.info ->> 'replacing' = 'yes' and old.info ->> 'old_plan' = 'cancel' and old.status = 'sold'; end if;
  select * into r from old_policies where sheet_id = s.id and main for update;
  if r.id is null and not coalesce(want, false) then return null; end if;
  f := left(split_part(coalesce(nm, ''), ' ', 1), 80); l := left(btrim(substr(coalesce(nm, ''), length(f) + 1)), 80);
  if s.sale ->> 'draft' ~ '^\d{4}-\d{2}-\d{2}$' then dr := (s.sale ->> 'draft')::date; end if;
  pid := coalesce(s.policy_id, r.policy_id, old_policy_find(s.agent_id, s.phone, f, s.created_at));
  if r.id is null then
    -- sold them again after the first one fell through: the same old policy, so the same card, starting over
    select * into r from old_policies x where x.agent_id = s.agent_id and x.main and x.phone = s.phone and lower(x.first) = lower(f) and x.done_on is null and x.kept_at is null and not old_policy_safe(x)
       and playbook_norm(x.old_car) = playbook_norm(oc) and x.sheet_id is distinct from s.id order by x.created_at desc limit 1 for update;
    if r.id is null then
      insert into old_policies (agent_id, sheet_id, policy_id, first, last, phone, car, old_car, old_num, ask_on)
      values (s.agent_id, s.id, pid, f, l, s.phone, left(s.sale ->> 'carrier', 60), oc, left(nullif(btrim(coalesce(s.info ->> 'old_number', '')), ''), 40), coalesce(dr + 3, old_policy_day() + 21)) returning * into r;
    else
      update old_policies set sheet_id = s.id, policy_id = case when pid is distinct from r.policy_id then pid else s.policy_id end, car = left(s.sale ->> 'carrier', 60), old_num = coalesce(left(nullif(btrim(coalesce(s.info ->> 'old_number', '')), ''), 40), old_num),
             issued_on = null, paid_on = null, said_by = null, bad = null, bad_on = null, bad_by = null, bad_told = null, ask_on = coalesce(dr + 3, old_policy_day() + 21), asked_at = null, updated_at = now() where id = r.id returning * into r;
      update old_policies set policy_id = r.policy_id, sheet_id = s.id, car = r.car, issued_on = null, paid_on = null, said_by = null, bad = null, bad_on = null, bad_by = null, bad_told = null where agent_id = r.agent_id and not main and done_on is null and kept_at is null
         and phone = r.phone and lower(first) = lower(r.first);
    end if;
  elsif r.done_on is not null then return null;
  elsif coalesce(want, false) then
    update old_policies set policy_id = pid, first = f, last = l, phone = coalesce(s.phone, phone), car = coalesce(left(s.sale ->> 'carrier', 60), car), old_car = oc, old_num = left(nullif(btrim(coalesce(s.info ->> 'old_number', '')), ''), 40),
           ask_on = case when dr is not null and asked_at is null then dr + 3 else ask_on end, kept_at = case when coalesce(was, false) then kept_at end, updated_at = now() where id = r.id;
  elsif coalesce(was, false) and r.kept_at is null and old_policy_from_vas(r.id, 'The client is keeping the old policy') then
    update old_policies set kept_at = now(), ok_at = null, updated_at = now() where id = r.id;
  end if;
  if pid is not null then
    perform old_policy_heard(pid, 'team', jsonb_strip_nulls(jsonb_build_object('issued', p.new_issued_on, 'paid', p.first_payment_cleared_on))) from policies p where p.id = pid and (p.new_issued_on is not null or p.first_payment_cleared_on is not null);
  end if;
  return null;
exception when others then raise warning 'old_policy_from_sheet: %', sqlerrm; return null;            -- never in the way of a sale
end; $$;
drop trigger if exists old_policy_from_sheet on public.call_sheets;
create trigger old_policy_from_sheet after insert or update of info, status, sale, policy_id on public.call_sheets for each row when (new.status = 'sold') execute function public.old_policy_from_sheet();

-- 6. Everywhere the new policy is heard about -----------------------------------------------------------------------------------------
create or replace function public.old_policy_from_client() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if tg_op = 'INSERT' then                                                                     -- Submit made the client after the sheet was sold
    update old_policies set policy_id = new.id, updated_at = now() where agent_id = new.agent_id and policy_id is null and done_on is null and phone = sms_e164(new.client_phone)
       and lower(first) = lower(split_part(btrim(coalesce(new.client_first_name, '')), ' ', 1)) and created_at > now() - interval '180 days';
    return null;
  end if;
  if not exists (select 1 from old_policies where policy_id = new.id) then return null; end if;
  if new.agent_id is distinct from old.agent_id and new.agent_id is not null then update old_policies set agent_id = new.agent_id where policy_id = new.id; end if;
  if coalesce(current_setting('ohvara.old_policy', true), '') <> 'on' and (new.new_issued_on is distinct from old.new_issued_on or new.first_payment_cleared_on is distinct from old.first_payment_cleared_on) then
    if new.new_issued_on is null or new.first_payment_cleared_on is null then
      update old_policies set issued_on = new.new_issued_on, paid_on = new.first_payment_cleared_on where policy_id = new.id and done_on is null;
    end if;
    perform old_policy_heard(new.id, case when auth.uid() = new.agent_id then 'agent' else 'team' end, jsonb_strip_nulls(jsonb_build_object('issued', new.new_issued_on, 'paid', new.first_payment_cleared_on)));
  end if;
  if new.fulfillment_stage::text = 'Complete' and old.fulfillment_stage::text is distinct from 'Complete' then
    update old_policies set done_on = old_policy_day(), done_by = 'vas', updated_at = now() where policy_id = new.id and main and done_on is null and kept_at is null;
  elsif old.fulfillment_stage::text = 'Complete' and new.fulfillment_stage::text is distinct from 'Complete' then
    update old_policies set done_on = null, done_by = null, updated_at = now() where policy_id = new.id and main and done_by = 'vas' and task_id is null;
  end if;
  return null;
exception when others then raise warning 'old_policy_from_client: %', sqlerrm; return null;
end; $$;
drop trigger if exists old_policy_new_client on public.policies;
create trigger old_policy_new_client after insert on public.policies for each row when (new.client_phone is not null) execute function public.old_policy_from_client();
drop trigger if exists old_policy_client on public.policies;
create trigger old_policy_client after update of new_issued_on, first_payment_cleared_on, fulfillment_stage, agent_id on public.policies for each row execute function public.old_policy_from_client();

-- Eterna. "Paid" counts as paid only when its own word says paid; "active" or "issued" is only issued.
create or replace function public.old_policy_from_eterna() returns trigger
language plpgsql security definer set search_path = public as $$
declare w text := lower(coalesce(new.word, '')); d date := least(coalesce(new.cls_on, old_policy_day()), old_policy_day());
begin
  if new.policy_id is null or not exists (select 1 from old_policies where policy_id = new.policy_id) then return null; end if;
  if tg_op = 'UPDATE' and new.cls is not distinct from old.cls and new.word is not distinct from old.word and new.policy_id is not distinct from old.policy_id then return null; end if;
  perform old_policy_heard(new.policy_id, 'eterna', case
    when new.cls = 'ok' then jsonb_strip_nulls(jsonb_build_object('good', true, 'issued', d, 'paid', case when w ~ '\mpaid\M' then d end))
    when new.cls = 'approved' then jsonb_strip_nulls(jsonb_build_object('good', true, 'off', tg_op = 'UPDATE' and old.cls = 'ok', 'issued', case when w ~ '\missued\M' then d end))
    when new.cls in ('underwriting', 'pending') then jsonb_build_object('good', true, 'off', tg_op = 'UPDATE' and old.cls = 'ok')
    when new.cls = 'declined' then jsonb_build_object('bad', 'declined', 'on', d)
    when new.cls = 'lapsed' then jsonb_build_object('bad', case when w ~ 'withdraw|not taken' then 'withdrawn' else 'lapsed' end, 'on', d)
    when new.cls = 'missed' then jsonb_build_object('bad', 'missed', 'on', d) else '{}'::jsonb end);
  return null;
exception when others then raise warning 'old_policy_from_eterna: %', sqlerrm; return null;
end; $$;
drop trigger if exists old_policy_from_eterna on public.save_policies;
create trigger old_policy_from_eterna after insert or update of cls, word, policy_id on public.save_policies for each row execute function public.old_policy_from_eterna();

-- A missed payment (a carrier email, a portal check, our team), and it being fixed. A carrier's "payment received" email.
create or replace function public.old_policy_from_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'payment_intake_emails' then
    if new.notice_kind = 'paid' and new.policy_id is not null and (tg_op = 'INSERT' or old.policy_id is distinct from new.policy_id) then
      perform old_policy_heard(new.policy_id, 'notice', jsonb_build_object('paid', (new.received_at at time zone 'America/Chicago')::date));
    end if;
  elsif new.resolved_at is null then
    if tg_op = 'INSERT' then perform old_policy_heard(new.policy_id, 'notice', jsonb_build_object('bad', 'missed', 'on', new.due_date)); end if;
  elsif tg_op = 'UPDATE' and old.resolved_at is null then
    perform old_policy_heard(new.policy_id, 'notice', case new.resolution when 'paid' then jsonb_build_object('good', true, 'paid', old_policy_day()) when 'lapsed' then jsonb_build_object('bad', 'lapsed') else jsonb_build_object('good', true) end);
  end if;
  return null;
exception when others then raise warning 'old_policy_from_notice: %', sqlerrm; return null;
end; $$;
drop trigger if exists old_policy_from_notice on public.payment_intake_emails;
create trigger old_policy_from_notice after insert or update of policy_id on public.payment_intake_emails for each row execute function public.old_policy_from_notice();
drop trigger if exists old_policy_from_notice on public.payment_missed_events;
create trigger old_policy_from_notice after insert or update of resolved_at on public.payment_missed_events for each row execute function public.old_policy_from_notice();

-- Our VAs finished the step, or couldn't: then it's the agent's again, and we don't open a second one.
create or replace function public.old_policy_from_task() returns trigger
language plpgsql security definer set search_path = public as $$
declare r old_policies;
begin
  if new.status is not distinct from old.status or new.status not in ('done', 'cancelled') then return null; end if;
  select * into r from old_policies where task_id = new.id and done_on is null for update;
  if r.id is null then return null; end if;
  if new.status = 'done' and coalesce(new.outcome, 'completed') = 'completed' then
    update old_policies set done_on = old_policy_day(), done_by = 'vas', updated_at = now() where id = r.id;
    perform old_policy_tell(r, old_policy_who(r) || '''s old policy is cancelled', 'Our team called ' || coalesce(r.old_car, 'the old carrier') || '. The new one stays on.', 'done');
  else
    update old_policies set task_id = null, vas_off = 'couldnt', updated_at = now() where id = r.id;
    perform old_policy_tell(r, 'Our team couldn''t cancel ' || old_policy_who(r) || '''s old policy', 'Call ' || coalesce(r.old_car, 'the old carrier') || ' with them on the line.', 'off');
  end if;
  return null;
exception when others then raise warning 'old_policy_from_task: %', sqlerrm; return null;
end; $$;
drop trigger if exists old_policy_from_task on public.servicing_tasks;
create trigger old_policy_from_task after update of status on public.servicing_tasks for each row execute function public.old_policy_from_task();

-- 7. The gate our VAs already have (246): for these clients it also waits for the first payment -------------------------------------
create or replace function public.replacement_gate_closed(p policies) returns boolean language sql stable
set search_path = public as $$
  select coalesce((select replacement_gate_on from doc_settings), true)
     and p.replaced_old_policy is true
     and p.replacement_override is null
     and (p.new_issued_on is null or old_policy_waits(p.id))
$$;
create or replace function public.replacement_gate_state(p_policy uuid) returns jsonb language plpgsql stable
security definer set search_path = public as $$
declare p policies%rowtype; v_on boolean; v_applies boolean; v_more boolean;
begin
  select * into p from policies where id = p_policy;
  if not found then return null; end if;
  if not (p.agent_id = auth.uid() or public.is_fulfillment() or public.is_admin() or auth.uid() is null) then
    raise exception 'Not your policy' using errcode = '42501';
  end if;
  v_on := coalesce((select replacement_gate_on from doc_settings), true);
  v_applies := v_on and p.replaced_old_policy is true;
  v_more := v_applies and old_policy_waits(p.id);
  return jsonb_build_object(
    'applies', v_applies,
    'open', not v_applies or (p.new_issued_on is not null and not v_more) or p.replacement_override is not null,
    'waiting_for', to_jsonb(case when v_applies and p.replacement_override is null and p.new_issued_on is null then array['issued'] when v_more and p.replacement_override is null then array['first_payment'] else '{}'::text[] end),
    'issued_on', p.new_issued_on, 'old_draft_day', p.old_draft_day, 'cancel_due_on', p.cancel_due_on,
    'override', p.replacement_override, 'override_at', p.replacement_override_at);
end;
$$;

-- 8. The agent's card ---------------------------------------------------------------------------------------------------------------
create or replace function public.old_policy_json(r public.old_policies) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', r.id, 'sheet', r.sheet_id, 'client', r.policy_id, 'main', r.main, 'first', r.first, 'last', r.last, 'car', r.car, 'old_car', r.old_car, 'old_num', r.old_num,
    'state', case when r.done_on is not null then 'done' when r.kept_at is not null then 'kept' when old_policy_safe(r) then 'ok' when r.bad is not null then 'bad' else 'wait' end,
    'issued', r.issued_on, 'paid', r.paid_on, 'said', r.said_by, 'bad', r.bad, 'bad_on', r.bad_on, 'done', r.done_on, 'done_by', r.done_by, 'ours', old_policy_ours(r), 'couldnt', r.vas_off is not null,
    'submit', r.policy_id is null and save_serves(r.agent_id), 'booked', old_policy_booked(r), 'on_it', coalesce((select t.status = 'in_progress' from servicing_tasks t where t.id = r.task_id), false), 'at', r.created_at,
    'line', case when r.done_on is null then (select jsonb_build_object('phone', coalesce(nullif(servicing_path(r.old_car, 'cancel') ->> 'phone', ''), c.service_phone), 'hours', case when c.hours_status in ('verified', 'ai') then c.hours end, 'tz', c.hours_tz)
        from (select 1) one left join lateral (select x.service_phone, x.hours, x.hours_tz, x.hours_status from carriers x where playbook_norm(r.old_car) <> '' and (playbook_norm(x.name) = playbook_norm(r.old_car)
             or exists (select 1 from unnest(x.aliases) a where playbook_norm(a) = playbook_norm(r.old_car))) order by (playbook_norm(x.name) = playbook_norm(r.old_car)) desc, x.sort_rank nulls last limit 1) c on true) end) $$;
create or replace function public.my_old_policies() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not call_sheet_is_on(auth.uid()) then return null; end if;
  return jsonb_build_object('today', old_policy_day(), 'items', coalesce((select jsonb_agg(old_policy_json(x) order by x.created_at desc, x.id) from (
     select * from old_policies where agent_id = auth.uid() order by (done_on is null and kept_at is null) desc, created_at desc limit 300) x), '[]'::jsonb));
end; $$;
create or replace function public.old_policy_act(p_id uuid, p_act text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := call_sheet_me(); r old_policies; today date := old_policy_day(); i date; d date; x record; oc text; num text; why text;
begin
  select * into r from old_policies where id = p_id and agent_id = me for update;
  if r.id is null then raise exception 'That client isn''t yours' using errcode = '42501'; end if;
  begin i := nullif(p ->> 'issued', '')::date; d := nullif(coalesce(p ->> 'paid', p ->> 'on'), '')::date;
  exception when others then raise exception 'Check the date' using errcode = '22023'; end;
  if i > today or d > today or i < today - 730 or d < today - 730 then raise exception 'Pick a date that has already happened' using errcode = '22023'; end if;
  if r.done_on is not null and p_act not in ('undone', 'add') then raise exception 'This one is already cancelled' using errcode = '55000'; end if;

  if p_act in ('dates', 'bad') then
    why := case when p_act = 'bad' then coalesce(p ->> 'why', '') end;
    if why not in ('declined', 'withdrawn', 'missed') then raise exception 'Say what happened' using errcode = '22023'; end if;
    if p_act = 'dates' and i is null and d is not null then raise exception 'Add the day it was issued' using errcode = '22023', hint = 'issued'; end if;
    if d < i then raise exception 'The first payment can''t clear before it''s issued' using errcode = '22023', hint = 'paid'; end if;
    if p_act = 'bad' then i := case when why = 'missed' then r.issued_on end; d := null; end if;
    if p_act = 'dates' and i is null and d is null and r.said_by is distinct from 'agent' and r.said_by is not null then raise exception 'That date came from the carrier' using errcode = '55000'; end if;
    -- the client's own record says the same, for our team. Said here once, not back again from the client's trigger.
    if r.policy_id is not null and exists (select 1 from policies where id = r.policy_id and agent_id = me and (new_issued_on is distinct from i or first_payment_cleared_on is distinct from d)) then
      perform set_config('ohvara.old_policy', 'on', true);
      if d is null then perform replacement_mark(r.policy_id, 'first_payment', null, 'agent'); end if;
      perform replacement_mark(r.policy_id, 'issued', i, 'agent');
      if d is not null then perform replacement_mark(r.policy_id, 'first_payment', d, 'agent'); end if;
      perform set_config('ohvara.old_policy', '', true);
    end if;
    for x in select id from old_policies o where o.agent_id = me and o.done_on is null and (o.id = r.id or o.policy_id = r.policy_id or o.sheet_id = r.sheet_id) order by o.created_at for update loop
      update old_policies set issued_on = i, paid_on = d, said_by = case when i is not null then 'agent' end, bad = why, bad_on = case when why is not null then today end, bad_by = case when why is not null then 'agent' end,
             bad_told = null, updated_at = now() where id = x.id;
      perform old_policy_settle(x.id, true);
    end loop;
  elsif p_act = 'done' then
    if d is null then raise exception 'Add the day it was cancelled' using errcode = '22023'; end if;
    if not old_policy_safe(r) and coalesce(p ->> 'early', '') <> 'true' then raise exception 'Not yet. The new policy isn''t paid' using errcode = '55000', hint = 'early'; end if;
    if not old_policy_from_vas(r.id, 'The agent says it''s already cancelled') then raise exception 'Our team is on that call right now' using errcode = '55000'; end if;
    update old_policies set done_on = d, done_by = 'agent', kept_at = null, updated_at = now() where id = r.id;
  elsif p_act = 'undone' then
    if r.done_by is distinct from 'agent' then raise exception 'Our team cancelled this one' using errcode = '55000'; end if;
    update old_policies set done_on = null, done_by = null, ok_at = null, updated_at = now() where id = r.id;
    perform old_policy_settle(r.id, true);
  elsif p_act = 'keep' then
    if not old_policy_from_vas(r.id, 'The client is keeping the old policy') then raise exception 'Our team is on that call right now. Message them' using errcode = '55000'; end if;
    update old_policies set kept_at = now(), ok_at = null, updated_at = now() where id = r.id;
  elsif p_act = 'cancel' then
    update old_policies set kept_at = null, ok_at = null, updated_at = now() where id = r.id;
    perform old_policy_settle(r.id, true);
  elsif p_act = 'add' then
    oc := left(nullif(btrim(coalesce(p ->> 'carrier', '')), ''), 60); num := nullif(btrim(coalesce(p ->> 'number', '')), '');
    if oc is null then raise exception 'Pick the old carrier' using errcode = '22023', hint = 'carrier'; end if;
    if num is not null then select f.why into why from call_sheet_field('old_number', num) f; if why is not null then raise exception '%', case when why = 'bad' then 'Check the policy number' else call_sheet_private_words(why) end using errcode = '22023', hint = 'number'; end if; end if;
    if (select count(*) from old_policies o where o.agent_id = me and (o.sheet_id = r.sheet_id or o.policy_id = r.policy_id or o.id = r.id)) >= 6 then raise exception 'That''s the most we can keep for one client' using errcode = '54000'; end if;
    if num is not null and exists (select 1 from old_policies o where o.agent_id = me and (o.sheet_id = r.sheet_id or o.policy_id = r.policy_id or o.id = r.id) and payment_norm_policy(o.old_num) = payment_norm_policy(num)) then raise exception 'That one is already here' using errcode = '23505'; end if;
    insert into old_policies (agent_id, sheet_id, policy_id, main, first, last, phone, car, old_car, old_num, issued_on, paid_on, said_by, bad, bad_on, bad_by, bad_told)
    values (me, r.sheet_id, r.policy_id, false, r.first, r.last, r.phone, r.car, oc, num, r.issued_on, r.paid_on, r.said_by, r.bad, r.bad_on, r.bad_by, r.bad) returning * into r;
    perform old_policy_settle(r.id, true);
  else raise exception 'Unknown' using errcode = '22023'; end if;
  return my_old_policies();
end; $$;

-- 9. Once a day --------------------------------------------------------------------------------------------------------------------
create or replace function public.old_policy_daily() returns int
language plpgsql volatile security definer set search_path = public as $$
declare r old_policies; n int := 0; today date := old_policy_day();
begin
  for r in select * from old_policies where done_on is null and kept_at is null order by created_at limit 5000 loop
    begin
      if old_policy_safe(r) then
        perform old_policy_to_vas(r.id);                                                                      -- Servicing started after it was OK
        if not old_policy_ours(r) and r.ok_at < now() - interval '3 days' and r.nudged_at is null then
          update old_policies set nudged_at = now() where id = r.id;
          perform old_policy_tell(r, old_policy_who(r) || ' may be paying for two policies', 'The new one is paid. The old ' || coalesce(r.old_car || ' one', 'one') || ' is still open.', 'two'); n := n + 1;
        end if;
      else
        -- a cancel call booked for the next day and a half can't happen yet: let it go, so nobody is marked as missing it
        if old_policy_booked(r) < now() + interval '36 hours' and old_policy_from_vas(r.id, 'The new policy isn''t paid yet') then
          perform old_policy_tell(r, old_policy_who(r) || '''s cancel call is off for now', 'The new policy isn''t paid yet. Our team calls once it is.', 'unbooked:' || today); n := n + 1;
        end if;
        if r.main and r.bad is null and r.asked_at is null and r.ask_on <= today then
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
create or replace function public.old_policies_account_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin delete from old_policies where agent_id = new.id; return null; end; $$;
drop trigger if exists old_policies_account_gone on public.profiles;
create trigger old_policies_account_gone after update of deleted_at on public.profiles for each row
  when (old.deleted_at is null and new.deleted_at is not null) execute function public.old_policies_account_gone();
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') or to_regnamespace('cron') is not null then perform cron.schedule('old-policies', '50 14 * * *', 'select public.old_policy_daily()'); end if;
end $$;

-- 10. Who may call what ----------------------------------------------------------------------------------------------------------------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'old\_polic%' or p.proname = 'my_old_policies') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
grant execute on function public.my_old_policies(), public.old_policy_act(uuid, text, jsonb), public.old_policy_waits(uuid) to authenticated;
