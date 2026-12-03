-- 297_p1118_agent_actions (Prompt 1118): the agent buttons that said "starts soon" on real data now work.
--   Calendar: block a day (and unblock), can't make it / move booked appointments (an apology text with a rebook
--             link is planned, the VA calls if they don't rebook), book a Follow-up lead or a client check-in call.
--   Leads:    undo a no-show (only while no text has gone out), close a call task (called them back).
--   Clients:  a note on the client.  Settings: name, phone, carriers.  Billing: cancel and keep the plan.
-- Every slot finder skips a blocked day (agent_in_working_hours, agents_slots_in_hours, lead_next_rebook_slot).
-- An appointment the agent frees stops counting as busy, even one the AI caller booked (agent_booked_times).

-- ── Blocked days ──────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.agent_blocked_days (
  agent_id   uuid not null references public.profiles(id) on delete cascade,
  day        date not null,
  created_at timestamptz not null default now(),
  primary key (agent_id, day)
);
alter table public.agent_blocked_days enable row level security;
drop policy if exists agent_blocked_days_read on public.agent_blocked_days;
create policy agent_blocked_days_read on public.agent_blocked_days for select to authenticated
  using (agent_id = auth.uid() or public.is_admin() or public.is_fulfillment());
revoke all on public.agent_blocked_days from anon, authenticated;
grant select on public.agent_blocked_days to authenticated;

create or replace function public.agent_day_blocked(p_agent uuid, p_local date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from agent_blocked_days b where b.agent_id = p_agent and b.day = p_local);
$$;

create or replace function public.agent_in_working_hours(p_agent uuid, p_at timestamptz)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_tz    text;
  v_local timestamp;
begin
  if p_agent is null or p_at is null then return false; end if;
  select timezone into v_tz from profiles where id = p_agent;
  if not exists (select 1 from pg_timezone_names where name = v_tz) then return false; end if;
  v_local := p_at at time zone v_tz;
  if agent_day_blocked(p_agent, v_local::date) then return false; end if; -- P1118
  return exists (
    select 1 from agent_working_hours h
     where h.agent_id = p_agent
       and h.weekday = extract(isodow from v_local)
       and h.start_time <= v_local::time
       and v_local::time < h.end_time);
end;
$$;

create or replace function public.agents_slots_in_hours(p_agent uuid, p_slots timestamptz[])
returns setof timestamptz language sql stable security definer set search_path = public as $$
  with zone as materialized (
    select p.timezone as tz
      from profiles p
     where p.id = p_agent
       and exists (select 1 from pg_timezone_names z where z.name = p.timezone)
  )
  select s.slot
    from zone
   cross join lateral unnest(p_slots) as s(slot)
    join agent_working_hours h
      on h.agent_id = p_agent
     and h.weekday = extract(isodow from s.slot at time zone zone.tz)
     and h.start_time <= (s.slot at time zone zone.tz)::time
     and (s.slot at time zone zone.tz)::time < h.end_time
   where not exists (select 1 from agent_blocked_days b  -- P1118
                      where b.agent_id = p_agent and b.day = (s.slot at time zone zone.tz)::date);
$$;

-- Same as before, plus: a blocked day has no slots, and an agent's own calendar call counts as busy.
create or replace function public.lead_next_rebook_slot(p_agent uuid, p_from timestamptz)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  v_cfg   jsonb;
  v_tz    text;
  v_gap   interval;
  v_win   interval;
  v_start timestamptz;
  v_end   timestamptz;
  v_slot  timestamptz;
begin
  if p_agent is null or p_from is null then return null; end if;

  perform pg_advisory_xact_lock(hashtextextended('booking_slot:' || p_agent::text, 0));

  -- profiles.timezone can be changed directly, so it is never trusted (197).
  select timezone into v_tz from profiles where id = p_agent;
  if not exists (select 1 from pg_timezone_names where name = v_tz) then return null; end if;

  select appt_followup_settings into v_cfg from app_settings where id = 1;
  v_gap   := make_interval(mins => (v_cfg ->> 'slot_minutes')::int);
  v_win   := greatest(v_gap, interval '30 minutes'); -- P894: never under 30 minutes from another booked call
  v_start := p_from + make_interval(mins => (v_cfg ->> 'rebook_notice_minutes')::int);
  v_end   := p_from + make_interval(days => (v_cfg ->> 'slot_search_days')::int);

  with busy as materialized (
    select p.scheduled_call_at as at
      from policies p
     where p.agent_id = p_agent
       and p.fulfillment_assigned
       and p.fulfillment_stage is distinct from 'Complete'
       and p.scheduled_call_at is not null
    union all
    select e.at
      from inbound_events e
     where e.agent_id = p_agent
       and e.state = 'scheduled'
       and e.detail ? 'va_step'
       and e.detail ->> 'va_step' = 'rebook'
    union all
    select t.at from public.agent_booked_times(p_agent, null) t -- P894
  ),
  minutes as (
    select g as at, g at time zone v_tz as local
      from generate_series(date_trunc('minute', v_start), v_end, make_interval(mins => 1)) g
     where g >= v_start
  )
  select m.at into v_slot
    from minutes m
    join agent_working_hours h
      on h.agent_id = p_agent
     and h.weekday = extract(isodow from m.local)
     and h.start_time <= m.local::time
     and m.local::time < h.end_time
   where mod(extract(epoch from m.local::time), extract(epoch from v_gap)) = 0
     and not exists (select 1 from busy b where b.at > m.at - v_win and b.at < m.at + v_win)
     and not exists (select 1 from agent_blocked_days bd where bd.agent_id = p_agent and bd.day = m.local::date) -- P1118
   order by m.at
   limit 1;

  return v_slot;
end;
$$;

-- ── The agent's own calendar calls (a check-in call with a client, booked from the agent's Calendar) ─────────
create table if not exists public.agent_calendar_calls (
  id         uuid primary key default gen_random_uuid(),
  agent_id   uuid not null references public.profiles(id) on delete cascade,
  policy_id  uuid not null references public.policies(id) on delete cascade,
  at         timestamptz not null,
  label      text not null default 'Check-in call',
  created_at timestamptz not null default now(),
  cancelled_at timestamptz
);
create index if not exists agent_calendar_calls_agent_at on public.agent_calendar_calls (agent_id, at);
alter table public.agent_calendar_calls enable row level security;
drop policy if exists agent_calendar_calls_read on public.agent_calendar_calls;
create policy agent_calendar_calls_read on public.agent_calendar_calls for select to authenticated
  using (agent_id = auth.uid() or public.is_admin());
revoke all on public.agent_calendar_calls from anon, authenticated;
grant select on public.agent_calendar_calls to authenticated;

-- Busy times for the agent: as before (P894), minus an appointment the agent freed (its booked row skipped, also
-- when the AI caller made it), plus the agent's own calendar calls.
create or replace function public.agent_booked_times(p_agent uuid, p_except_lead uuid default null)
returns table(lead_id uuid, at timestamptz) language sql stable security definer set search_path = public as $$
  with newest as (
    select distinct on (e.lead_id) e.lead_id, e.created_at,
           coalesce((e.detail ->> 'appointment_at')::timestamptz, (e.detail ->> 'at')::timestamptz,
                    case when e.state = 'scheduled' then e.at end) as at
      from inbound_events e
     where e.kind = 'booked'
       and e.state is distinct from 'skipped'
       and e.agent_id = p_agent
       and (p_except_lead is null or e.lead_id <> p_except_lead)
     order by e.lead_id, e.created_at desc
  )
  select n.lead_id, n.at
    from newest n
    join leads l on l.id = n.lead_id
   where n.at is not null
     and n.at > now() - interval '30 minutes'
     and coalesce(l.inbound_stage, '') not in ('sold', 'lost', 'follow_up')
     and not exists (select 1 from inbound_events x
                      where x.lead_id = n.lead_id and x.kind = 'no_show'
                        and x.state is distinct from 'skipped' and x.created_at > n.created_at)
  union all
  select a.lead_id, a.booked_for
    from ai_calls a
   where a.agent_id = p_agent
     and a.booked_for is not null
     and a.booked_for > now() - interval '30 minutes'
     and (p_except_lead is null or a.lead_id <> p_except_lead)
     and not exists (select 1 from inbound_events x  -- P1118: freed by the agent
                      where x.lead_id = a.lead_id and x.kind = 'booked' and x.state = 'skipped'
                        and x.detail ->> 'reason' = 'agent_freed'
                        and coalesce((x.detail ->> 'appointment_at')::timestamptz, (x.detail ->> 'at')::timestamptz) = a.booked_for)
  union all
  select null::uuid, c.at
    from agent_calendar_calls c
   where c.agent_id = p_agent and c.cancelled_at is null and c.at > now() - interval '30 minutes';
$$;

-- ── Helpers ───────────────────────────────────────────────────────────────────────────────────────────────────
-- The caller is this lead's agent (active), else 42501. Returns the lead row's agent id.
create or replace function public.p1118_my_lead(p_lead uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_agent uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select coalesce(transfer_agent_id, assigned_rep_id) into v_agent from leads where id = p_lead;
  if v_agent is null or v_agent <> auth.uid()
     or not exists (select 1 from profiles where id = auth.uid() and role = 'agent' and is_active and deleted_at is null) then
    raise exception 'Only the lead''s agent can do this' using errcode = '42501';
  end if;
  return v_agent;
end;
$$;

-- Frees a lead's booked appointment: the booking stops counting, the reminders for it stop, the lead goes back to
-- our team (stage contacting), an apology text with a rebook link is planned (step cant_make_it, sent by
-- lead-workflow-sms once texting is live) and a VA rebook call two hours later in case they don't pick a time.
-- p_why: 'cant_make_it' (the agent can't make it), 'blocked' (the agent blocked the day), 'hours' (new hours).
create or replace function public.p1118_free_appointment(p_lead uuid, p_why text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_agent uuid := public.p1118_my_lead(p_lead);
  v_lead  record;
  v_appt  timestamptz;
  v_tz    text;
  v_words text;
  v_seq   int;
  v_cyc   int;
begin
  select inbound_stage, outcome, is_sample, lead_type into v_lead from leads where id = p_lead for update;
  if v_lead.outcome in ('sold', 'not_interested') or v_lead.inbound_stage in ('sold', 'lost', 'follow_up', 'met') then
    raise exception 'That lead has no booked appointment to move' using errcode = '55000';
  end if;
  v_appt := public.lead_appt_at(p_lead);
  if v_appt is null or exists (select 1 from inbound_events x where x.lead_id = p_lead and x.kind = 'no_show'
                                  and x.state = 'done' and x.at >= v_appt - interval '1 minute') then
    raise exception 'That lead has no booked appointment to move' using errcode = '55000';
  end if;
  if v_appt < now() - interval '30 minutes' then
    raise exception 'That appointment has passed. Mark its result instead' using errcode = '55000';
  end if;

  select coalesce(nullif(timezone, ''), 'America/Chicago') into v_tz from profiles where id = v_agent;
  v_words := to_char(v_appt at time zone v_tz, 'Dy, Mon FMDD at FMHH12:MI AM');

  update inbound_events
     set state = 'skipped',
         detail = detail || jsonb_build_object('reason', 'agent_freed', 'why', p_why, 'appointment_at', v_appt,
                                               'summary', 'Your agent freed this time')
   where lead_id = p_lead and kind = 'booked' and state <> 'skipped';
  -- Reminders for that time stop (lead-workflow-sms would skip them as rescheduled anyway).
  update inbound_events
     set state = 'skipped', detail = detail || jsonb_build_object('reason', 'rescheduled', 'summary', 'The appointment moved')
   where lead_id = p_lead and state = 'scheduled' and detail ->> 'step' in ('confirm', 'reminder_day_before', 'reminder_morning', 'reminder_1h');
  update leads set inbound_stage = 'contacting', va_outcome = 'not_reached', appointment_at = null where id = p_lead;

  insert into inbound_events (lead_id, agent_id, kind, state, at, label, detail, actor_id, actor_name, actor_role, is_sample)
  values (p_lead, v_agent, 'outcome', 'done', now(),
          case p_why when 'blocked' then 'You blocked ' || to_char(v_appt at time zone v_tz, 'Dy, Mon FMDD') || '. Moved ' || v_words
                     when 'hours' then 'Moved ' || v_words || ' (outside your new hours)'
                     else 'You can''t make ' || v_words end,
          jsonb_build_object('freed', true, 'why', p_why, 'appointment_at', v_appt,
                             'summary', 'They get an apology and a link to pick a new time'),
          auth.uid(), (select full_name from profiles where id = v_agent), 'agent', v_lead.is_sample);

  select count(*) + 1 into v_seq from inbound_events where lead_id = p_lead and detail ->> 'step' = 'cant_make_it';
  insert into inbound_events (lead_id, agent_id, kind, state, at, label, detail, actor_name, actor_role, is_sample)
  values (p_lead, v_agent, 'text_sent', 'scheduled', now(), 'Text',
          jsonb_build_object('step', 'cant_make_it', 'seq', v_seq, 'appointment_at', v_appt,
                             'summary', 'An apology and a link to pick a new time'),
          'Ohvara', 'system', v_lead.is_sample);

  select count(*) + 1 into v_cyc from inbound_events where lead_id = p_lead and detail ->> 'va_step' = 'rebook_freed';
  insert into inbound_events (lead_id, agent_id, kind, state, at, label, detail, actor_name, actor_role, is_sample)
  values (p_lead, v_agent, 'follow_up', 'scheduled', now() + interval '2 hours', 'VA calls to rebook if they haven''t picked a time',
          jsonb_build_object('va_step', 'rebook_freed', 'va_seq', v_cyc, 'summary', 'Our VA calls to set a new time if they haven''t picked one'),
          'Ohvara', 'system', v_lead.is_sample);

  return jsonb_build_object('lead', p_lead, 'freed', v_appt);
end;
$$;

-- ── Calendar actions ──────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.agent_cant_make_it(p_lead uuid)
returns jsonb language sql security definer set search_path = public as $$
  select public.p1118_free_appointment(p_lead, 'cant_make_it');
$$;

-- Hours changed (or any list of clashes): each lead moved as above.
create or replace function public.agent_move_appointments(p_leads uuid[], p_why text default 'hours')
returns jsonb language plpgsql security definer set search_path = public as $$
declare l uuid; n int := 0;
begin
  if p_why not in ('hours', 'blocked', 'cant_make_it') then raise exception 'Unknown reason' using errcode = '22023'; end if;
  foreach l in array coalesce(p_leads, '{}') loop
    perform public.p1118_free_appointment(l, p_why);
    n := n + 1;
  end loop;
  return jsonb_build_object('moved', n);
end;
$$;

create or replace function public.agent_block_day(p_day date, p_move uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_tz text; v_today date; l uuid; n int := 0;
begin
  if me is null or not exists (select 1 from profiles where id = me and role = 'agent' and is_active and deleted_at is null) then
    raise exception 'Only an active agent can block a day' using errcode = '42501';
  end if;
  select coalesce(nullif(timezone, ''), 'America/Chicago') into v_tz from profiles where id = me;
  v_today := (now() at time zone v_tz)::date;
  if p_day is null or p_day < v_today then raise exception 'Pick a day that is still ahead' using errcode = '22023'; end if;
  if p_day > v_today + 180 then raise exception 'Block no more than six months ahead' using errcode = '22023'; end if;
  insert into agent_blocked_days (agent_id, day) values (me, p_day) on conflict do nothing;
  foreach l in array coalesce(p_move, '{}') loop
    if (public.lead_appt_at(l) at time zone v_tz)::date <> p_day then
      raise exception 'That appointment isn''t on %', to_char(p_day, 'Dy, Mon FMDD') using errcode = '22023';
    end if;
    perform public.p1118_free_appointment(l, 'blocked');
    n := n + 1;
  end loop;
  return jsonb_build_object('day', p_day, 'moved', n);
end;
$$;

create or replace function public.agent_unblock_day(p_day date)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  delete from agent_blocked_days where agent_id = auth.uid() and day = p_day;
  return jsonb_build_object('day', p_day, 'open', true);
end;
$$;

-- A Follow-up lead booked by the agent: a booked row (the gap trigger and lead_flow_on_event do the rest).
create or replace function public.agent_book_lead(p_lead uuid, p_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_agent uuid := public.p1118_my_lead(p_lead); v_lead record; v_tz text;
begin
  select inbound_stage, outcome, is_sample into v_lead from leads where id = p_lead for update;
  if not (v_lead.outcome = 'follow_up' or v_lead.inbound_stage = 'follow_up') then
    raise exception 'Only a Follow up lead is booked from here. Our team books the rest' using errcode = '55000';
  end if;
  if p_at is null or p_at < now() + interval '15 minutes' then raise exception 'Pick a time at least 15 minutes ahead' using errcode = '22023'; end if;
  if not public.agent_in_working_hours(v_agent, p_at) then
    raise exception 'That time is outside your hours or on a blocked day' using errcode = '22023', hint = 'outside_hours';
  end if;
  select coalesce(nullif(timezone, ''), 'America/Chicago') into v_tz from profiles where id = v_agent;
  update leads set inbound_stage = 'booked', va_outcome = 'booked', outcome = null, follow_up_at = null where id = p_lead;
  insert into inbound_events (lead_id, agent_id, kind, state, at, label, detail, actor_id, actor_name, actor_role, is_sample)
  values (p_lead, v_agent, 'booked', 'done', now(), 'Booked for ' || to_char(p_at at time zone v_tz, 'Dy, Mon FMDD at FMHH12:MI AM'),
          jsonb_build_object('at', p_at, 'booked_by', 'agent'), auth.uid(), (select full_name from profiles where id = v_agent), 'agent', v_lead.is_sample);
  return jsonb_build_object('lead', p_lead, 'at', p_at);
end;
$$;

create or replace function public.agent_book_client_call(p_policy uuid, p_at timestamptz, p_label text default 'Check-in call')
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_id uuid;
begin
  if me is null or not exists (select 1 from profiles where id = me and role = 'agent' and is_active and deleted_at is null) then
    raise exception 'Only an active agent can book a call' using errcode = '42501';
  end if;
  if not exists (select 1 from policies where id = p_policy and agent_id = me) then
    raise exception 'That isn''t your client' using errcode = '42501';
  end if;
  if p_at is null or p_at < now() + interval '15 minutes' then raise exception 'Pick a time at least 15 minutes ahead' using errcode = '22023'; end if;
  if not public.agent_in_working_hours(me, p_at) then
    raise exception 'That time is outside your hours or on a blocked day' using errcode = '22023', hint = 'outside_hours';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('booking_slot:' || me::text, 0));
  if not public.agent_gap_ok(me, p_at, null) then
    raise exception 'That time is within 30 minutes of another call. Pick another time.' using errcode = '22023', hint = 'booking_gap';
  end if;
  insert into agent_calendar_calls (agent_id, policy_id, at, label)
  values (me, p_policy, p_at, left(coalesce(nullif(btrim(p_label), ''), 'Check-in call'), 60)) returning id into v_id;
  return jsonb_build_object('id', v_id, 'at', p_at);
end;
$$;

-- ── Lead actions ──────────────────────────────────────────────────────────────────────────────────────────────
-- Undo a no-show the agent just marked: only within 15 minutes and only while no text about it has gone out.
create or replace function public.lead_undo_no_show(p_lead uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_agent uuid := public.p1118_my_lead(p_lead); ns inbound_events;
begin
  perform 1 from leads where id = p_lead for update;
  select * into ns from inbound_events where lead_id = p_lead and kind = 'no_show' and state = 'done' order by created_at desc limit 1;
  if ns.id is null then raise exception 'There''s no no-show to undo' using errcode = '55000'; end if;
  if ns.created_at < now() - interval '15 minutes' then
    raise exception 'It''s too late to undo. Our team is already on it' using errcode = '55000';
  end if;
  if exists (select 1 from inbound_events where lead_id = p_lead and detail ->> 'step' = 'no_show_rebook' and state = 'done'
                and created_at >= ns.created_at) then
    raise exception 'The rebook text already went out, so it can''t be undone' using errcode = '55000';
  end if;
  update inbound_events set state = 'skipped', detail = detail || jsonb_build_object('reason', 'undone', 'summary', 'Undone by the agent')
   where id = ns.id;
  update inbound_events set state = 'skipped', detail = detail || jsonb_build_object('reason', 'undone', 'summary', 'No-show undone')
   where lead_id = p_lead and state = 'scheduled' and created_at >= ns.created_at
     and (detail ->> 'va_step' = 'rebook' or detail ->> 'step' = 'no_show_rebook');
  update leads set inbound_stage = 'booked', va_outcome = 'booked' where id = p_lead;
  return jsonb_build_object('lead', p_lead, 'undone', true);
end;
$$;

-- The agent called a lead back about a call task (a text asking for a call): the task closes.
create or replace function public.lead_call_back(p_lead uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_agent uuid := public.p1118_my_lead(p_lead);
begin
  insert into inbound_events (lead_id, agent_id, kind, state, at, label, detail, actor_id, actor_name, actor_role, is_sample)
  values (p_lead, v_agent, 'outcome', 'done', now(), 'You called them back', jsonb_build_object('call_back', true),
          auth.uid(), (select full_name from profiles where id = v_agent), 'agent', (select is_sample from leads where id = p_lead));
  return jsonb_build_object('lead', p_lead, 'called', true);
end;
$$;

-- ── Client note ───────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.agent_add_client_note(p_policy uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if me is null or not exists (select 1 from policies where id = p_policy and agent_id = me) then
    raise exception 'That isn''t your client' using errcode = '42501';
  end if;
  if v is null then raise exception 'Write the note first' using errcode = '22023'; end if;
  if char_length(v) > 1000 then raise exception 'Keep the note under 1,000 characters' using errcode = '22023'; end if;
  update policies set notes = concat_ws(E'\n', nullif(notes, ''), to_char(now() at time zone 'America/Chicago', 'Mon FMDD') || ' · ' || v)
   where id = p_policy;
  return jsonb_build_object('policy', p_policy, 'saved', true);
end;
$$;

-- ── Profile: name, phone, the carriers the agent writes with ─────────────────────────────────────────────────
alter table public.profiles add column if not exists carriers text[];

create or replace function public.save_my_profile(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me profiles; k text; v_phone text; v_name text;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into me from profiles where id = auth.uid() for update;
  if not found or me.deleted_at is not null or not coalesce(me.is_active, false) then
    raise exception 'Only an active account can change its profile' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Profile must be a JSON object' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('full_name', 'phone', 'carriers') then raise exception 'Unknown field: %', k using errcode = '22023'; end if;
  end loop;
  if p ? 'full_name' then
    v_name := btrim(coalesce(p ->> 'full_name', ''));
    if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'Write your full name' using errcode = '22023'; end if;
  end if;
  if p ? 'phone' and jsonb_typeof(p -> 'phone') <> 'null' then
    v_phone := regexp_replace(p ->> 'phone', '\D', '', 'g');
    if char_length(v_phone) = 10 then v_phone := '1' || v_phone; end if;
    if v_phone !~ '^1[2-9][0-9]{9}$' then raise exception 'Phone must be a US number' using errcode = '22023'; end if;
    v_phone := '+' || v_phone;
  end if;
  if p ? 'carriers' and (jsonb_typeof(p -> 'carriers') <> 'array' or jsonb_array_length(p -> 'carriers') > 60) then
    raise exception 'Carriers must be a short list' using errcode = '22023';
  end if;
  update profiles set
    full_name = case when p ? 'full_name' then v_name else full_name end,
    phone = case when p ? 'phone' then v_phone else phone end,
    carriers = case when p ? 'carriers' then (select coalesce(array_agg(distinct left(btrim(x), 80) order by left(btrim(x), 80)), '{}')
                                                from jsonb_array_elements_text(p -> 'carriers') x where btrim(x) <> '') else carriers end
   where id = me.id;
  return (select jsonb_build_object('full_name', full_name, 'phone', phone, 'carriers', to_jsonb(coalesce(carriers, '{}'))) from profiles where id = me.id);
end;
$$;

-- ── Billing: cancel and keep ──────────────────────────────────────────────────────────────────────────────────
insert into public.notification_types (type, label, roles, in_bell, can_mute, push, fires, money, email_default, email_via, sort)
values ('agent_cancelled', 'An agent cancelled their plan', array['admin'], true, true, false, false, true, true, null, 131)
on conflict (type) do nothing;

-- Cancel = every monthly product (Leads, Servicing) ends on the next bill date (billing_product_remove); the
-- portal stays with Reactivation, pay per list. Nothing is refunded or charged here. Admins are told, with why.
create or replace function public.billing_cancel_plan(p_why text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pl agent_billing_plans; pr text; r jsonb; v_why text := left(nullif(btrim(coalesce(p_why, '')), ''), 300);
begin
  if me is null or not exists (select 1 from profiles where id = me and role = 'agent' and deleted_at is null) then
    raise exception 'Only an agent can cancel a plan' using errcode = '42501';
  end if;
  select * into pl from agent_billing_plans where agent_id = me;
  if pl.agent_id is null or not ('leads' = any(pl.picked) or 'servicing' = any(pl.picked)) then
    raise exception 'There''s no monthly plan to cancel' using errcode = 'P0001', hint = 'not_have';
  end if;
  foreach pr in array array['leads', 'servicing'] loop
    if pr = any(pl.picked) then r := public.billing_product_remove(pr, me); end if;
  end loop;
  perform billing_log(me, 'plan_cancel', jsonb_build_object('products', pl.picked), jsonb_build_object('why', v_why, 'ends', r -> 'ends'),
                      'Cancelled' || coalesce(': ' || v_why, ''));
  perform public.notify(a.id, 'agent_cancelled', coalesce((select nullif(btrim(full_name), '') from profiles where id = me), 'An agent') || ' cancelled',
                        'Ends ' || coalesce(r ->> 'ends', 'on the next bill date') || coalesce(' · ' || v_why, ''), '/admin/agents', false,
                        'cancel:' || me || ':' || coalesce(r ->> 'ends', ''), jsonb_build_object('agent_id', me, 'why', v_why))
    from profiles a where a.role = 'admin' and a.is_active and a.is_demo = public.my_is_demo();
  return jsonb_build_object('ends', r -> 'ends', 'keeps', r -> 'keeps');
end;
$$;

create or replace function public.billing_keep_plan()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pl agent_billing_plans; pr text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into pl from agent_billing_plans where agent_id = me;
  if pl.picked_next is null then return jsonb_build_object('kept', true, 'unchanged', true); end if;
  foreach pr in array array['leads', 'servicing'] loop
    if pr = any(pl.picked) and not (pr = any(pl.picked_next)) then perform public.billing_product_keep(pr, me); end if;
  end loop;
  perform billing_log(me, 'plan_keep', null, null, 'Kept the plan');
  return jsonb_build_object('kept', true);
end;
$$;

-- ── Grants: signed-in callers only ────────────────────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'agent_cant_make_it(uuid)', 'agent_move_appointments(uuid[], text)', 'agent_block_day(date, uuid[])', 'agent_unblock_day(date)',
    'agent_book_lead(uuid, timestamptz)', 'agent_book_client_call(uuid, timestamptz, text)', 'lead_undo_no_show(uuid)',
    'lead_call_back(uuid)', 'agent_add_client_note(uuid, text)', 'save_my_profile(jsonb)', 'billing_cancel_plan(text)', 'billing_keep_plan()']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['p1118_my_lead(uuid)', 'p1118_free_appointment(uuid, text)', 'agent_day_blocked(uuid, date)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- my_agent_settings: + the profile fields Settings shows (name, phone, carriers), read back after a save.
create or replace function public.my_agent_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me profiles;
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into me from profiles where id = auth.uid() and role = 'agent' and is_active and deleted_at is null;
  if not found then raise exception 'Only an active agent has these settings' using errcode = '42501'; end if;

  return jsonb_build_object(
    'timezone', me.timezone,
    'working_hours', coalesce((
      select jsonb_agg(jsonb_build_object('weekday', h.weekday,
                                          'start', to_char(h.start_time, 'HH24:MI'),
                                          'end', to_char(h.end_time, 'HH24:MI')) order by h.weekday)
        from agent_working_hours h where h.agent_id = me.id), '[]'::jsonb),
    'live_transfer_phone', me.live_transfer_phone,
    'on_duty_default', me.on_duty_default,
    'full_name', me.full_name, 'phone', me.phone, 'carriers', to_jsonb(me.carriers), -- P1118
    'notifications', (
      select jsonb_agg(jsonb_build_object(
               'type', t.type,
               'label', t.label,
               'fires', t.fires,
               'email_on', case when me.notification_prefs -> 'email' -> t.type is null
                                  or jsonb_typeof(me.notification_prefs -> 'email' -> t.type) = 'boolean'
                                then coalesce(public.notify_email_on(me.id, t.type), false)
                                else t.email_default end,
               'push_on', case when jsonb_typeof(me.notification_prefs -> 'push_types' -> t.type) = 'boolean'
                               then (me.notification_prefs -> 'push_types' -> t.type)::boolean
                               else t.push end) order by l.ord)
        from unnest(public.agent_settings_types()) with ordinality as l(type, ord)
        join notification_types t on t.type = l.type));
end;
$$;
