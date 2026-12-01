-- P1107 — Lead results are locked until they make sense (server side of the agent portal's locks).
-- Brayden, Nov 29: "an agent should never be able to do something that doesn't make sense yet." The portal hides the
-- buttons (template/agentView.js resultsFor); this makes the database refuse the same moves for an agent caller.
--
-- Rules for an agent (admins, Fulfillment and the service role are not limited by this migration):
--   * Booked, appointment time not reached yet: no result at all (no Sold / No show / Follow up / Not interested).
--     Results unlock at the appointment start time.
--   * Sold and Not interested are final (so is a lead our team closed: inbound_stage 'lost').
--   * A no-show is Ohvara's to rebook: the agent can't give it another result.
--   * Follow up is the only result that can change, and only to Sold or Not interested.
--   * A lead our team is still calling (new / contacting with no appointment and no live transfer) has no result yet.
--   * A live transfer (ringing or connected) or a taken call (inbound_stage 'met') is open.
-- Direct UPDATEs of leads by agents were already refused by trigger leads_agent_status_only (only agent_status may change).
--
-- Changes:
--   1. lead_appt_at(lead): the appointment start (latest booked row's detail.appointment_at / detail.at, else a scheduled
--      booked row's at, else leads.appointment_at). Same order as the portal's lib/agentReal.js apptInstant. Internal.
--   2. lead_result_block(lead): null when a result can be marked now, else 'final' | 'no_show' | 'too_early' |
--      'no_time' | 'team'. Internal.
--   3. set_inbound_outcome: agent callers refused (55000) unless lead_result_block is null; Follow up -> Follow up refused.
--   4. lead_mark_no_show: agent callers refused (55000) unless it is a booked appointment whose start time has come.
-- Same signatures, same bodies otherwise (copied from live on 2026-11-30). RUN TESTS: supabase/tests/p1107_result_locks.sql.

create or replace function public.lead_appt_at(p_lead uuid)
returns timestamptz
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    (select coalesce(case when e.detail ? 'appointment_at' then (e.detail ->> 'appointment_at')::timestamptz end,
                     case when e.detail ? 'at' then (e.detail ->> 'at')::timestamptz end,
                     case when e.state = 'scheduled' then e.at end)
       from inbound_events e
      where e.lead_id = p_lead and e.kind = 'booked' and e.state <> 'skipped'
        and coalesce(case when e.detail ? 'appointment_at' then (e.detail ->> 'appointment_at')::timestamptz end,
                     case when e.detail ? 'at' then (e.detail ->> 'at')::timestamptz end,
                     case when e.state = 'scheduled' then e.at end) is not null
      order by e.at desc
      limit 1),
    (select appointment_at from leads where id = p_lead));
$$;

create or replace function public.lead_result_block(p_lead uuid)
returns text
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_lead record;
  v_ns   timestamptz;
  v_bk   timestamptz;
  v_appt timestamptz;
begin
  select inbound_stage, outcome, inbound_product, transfer_status into v_lead from leads where id = p_lead;
  if not found then return 'team'; end if;
  if v_lead.outcome in ('sold', 'not_interested') or v_lead.inbound_stage in ('sold', 'lost') then return 'final'; end if;
  if v_lead.outcome = 'follow_up' or v_lead.inbound_stage = 'follow_up' then return null; end if;
  -- A no-show still open: a no-show row newer than the last booking (lib/agentReal.js noShowOpen).
  select max(coalesce(e.created_at, e.at)) into v_ns from inbound_events e
   where e.lead_id = p_lead and e.kind = 'no_show' and e.state <> 'skipped';
  select max(coalesce(e.created_at, e.at)) into v_bk from inbound_events e
   where e.lead_id = p_lead and e.kind = 'booked' and e.state <> 'skipped';
  if v_ns is not null and (v_bk is null or v_ns > v_bk) then return 'no_show'; end if;
  if v_lead.inbound_stage = 'met' then return null; end if;
  if v_lead.inbound_product = 'live_call' and v_lead.transfer_status in ('requested', 'connected') then return null; end if;
  v_appt := public.lead_appt_at(p_lead);
  if v_appt is not null then return case when v_appt <= now() then null else 'too_early' end; end if;
  if v_lead.inbound_stage = 'booked' then return 'no_time'; end if;
  return 'team';
end;
$$;

revoke all on function public.lead_appt_at(uuid) from public, anon, authenticated;
revoke all on function public.lead_result_block(uuid) from public, anon, authenticated;

create or replace function public.lead_result_refusal(p_block text)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select case p_block
    when 'final' then 'This lead''s result is final. Sold and Not interested can''t be changed'
    when 'no_show' then 'Ohvara is rebooking this no-show. It goes back to Booked when they pick a new time'
    when 'too_early' then 'Results open at the appointment time'
    when 'no_time' then 'This appointment has no time yet'
    else 'Our team is still working this lead'
  end;
$$;
revoke all on function public.lead_result_refusal(text) from public, anon, authenticated;

create or replace function public.set_inbound_outcome(p_lead uuid, p_outcome text, p_note text default null::text, p_follow_up_at timestamp with time zone default null::timestamp with time zone, p_reason text default null::text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid    uuid := auth.uid();
  v_note   text := nullif(btrim(coalesce(p_note, '')), '');
  v_reason text := nullif(btrim(coalesce(p_reason, ''), E' \t\n\r\f\v'), '');
  v_lead   record;
  v_stage  text;
  v_name   text;
  v_role   text;
  v_block  text;
begin
  if p_lead is null then
    raise exception 'lead is required' using errcode = '22004';
  end if;
  if p_outcome is null or p_outcome not in ('sold', 'follow_up', 'not_interested') then
    raise exception 'Unknown outcome %', p_outcome using errcode = '22023';
  end if;
  if length(v_note) > 2000 then
    raise exception 'Keep the note under 2000 characters' using errcode = '22023';
  end if;

  select id, lead_type, assigned_rep_id, inbound_stage, outcome into v_lead
    from leads where id = p_lead
    for update;
  if not found or not coalesce((
    public.is_admin()
    or (v_lead.assigned_rep_id = v_uid
        and exists (select 1 from profiles where id = v_uid and is_active))
  ), false) then
    if not found and public.is_admin() then
      raise exception 'Lead not found' using errcode = 'P0002';
    end if;
    raise exception 'Only the lead''s agent can do this' using errcode = '42501';
  end if;
  if v_lead.lead_type = 'cancellation' then
    raise exception 'This is not an inbound lead' using errcode = '22023';
  end if;
  -- P1107: the agent's locks (admins correct results through their own screens).
  if not public.is_admin() then
    v_block := public.lead_result_block(p_lead);
    if v_block is not null then
      raise exception '%', public.lead_result_refusal(v_block) using errcode = '55000';
    end if;
    if p_outcome = 'follow_up' and (v_lead.outcome = 'follow_up' or v_lead.inbound_stage = 'follow_up') then
      raise exception 'It''s already a follow up. Mark it Sold or Not interested' using errcode = '55000';
    end if;
  end if;
  if p_outcome = 'sold' and v_lead.assigned_rep_id is null then
    raise exception 'Give the lead to an agent before marking it sold' using errcode = '22023';
  end if;
  if p_outcome = 'follow_up' then
    if p_follow_up_at is null then
      raise exception 'Pick a follow up date' using errcode = '22023';
    end if;
    if p_follow_up_at <= now() then
      raise exception 'Pick a follow up date in the future' using errcode = '22023';
    end if;
  end if;
  if p_outcome = 'not_interested' then
    if v_reason is null then
      raise exception 'Say why they are not interested' using errcode = '22023';
    end if;
    if length(v_reason) > 500 then
      raise exception 'Keep the reason to 500 characters' using errcode = '22023';
    end if;
  end if;

  v_stage := case p_outcome when 'sold' then 'sold' when 'follow_up' then 'follow_up' else 'lost' end;

  update leads
     set outcome = p_outcome, outcome_at = now(), outcome_by = v_uid, inbound_stage = v_stage,
         follow_up_at = case when p_outcome = 'follow_up' then p_follow_up_at end,
         outcome_reason = case when p_outcome = 'not_interested' then v_reason end
   where id = p_lead;

  select coalesce(nullif(btrim(full_name), ''), 'Unknown'), role::text
    into v_name, v_role
    from profiles where id = v_uid;

  insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_id, actor_name, actor_role)
  values (p_lead, v_lead.assigned_rep_id, 'outcome',
          case p_outcome when 'sold' then 'Sold' when 'follow_up' then 'Follow up' else 'Not interested' end,
          jsonb_build_object('outcome', p_outcome, 'from_stage', v_lead.inbound_stage)
            || case when v_note is not null then jsonb_build_object('note', v_note) else '{}'::jsonb end
            || case p_outcome
                 when 'follow_up' then jsonb_build_object('follow_up_at', p_follow_up_at)
                 when 'not_interested' then jsonb_build_object('reason', v_reason)
                 else '{}'::jsonb
               end,
          v_uid, v_name, v_role);

  return v_stage;
end;
$function$;

create or replace function public.lead_mark_no_show(p_lead uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid        uuid := auth.uid();
  v_lead       record;
  v_found      boolean;
  v_last       timestamptz;
  v_event_at   timestamptz;
  v_booked_at  timestamptz;
  v_cfg        jsonb;
  v_count      int;
  v_slot       timestamptz;
  v_at         timestamptz;
  v_detail     jsonb;
  v_staff      boolean;
  v_appt       timestamptz;
begin
  if p_lead is null then
    raise exception 'lead is required' using errcode = '22004';
  end if;

  select lead_type, va_outcome, inbound_stage, outcome, va_last_worked_at, is_sample,
         coalesce(transfer_agent_id, assigned_rep_id) as agent_id
    into v_lead
    from leads where id = p_lead
    for update;
  v_found := found;

  v_staff := coalesce(public.is_fulfillment() or public.is_admin()
                      or current_setting('role', true) = 'service_role'
                      or coalesce(auth.role(), '') = 'service_role', false);
  if not coalesce(v_staff
                  or (v_lead.agent_id = v_uid
                      and exists (select 1 from profiles where id = v_uid and role = 'agent' and is_active)),
                  false) then
    raise exception 'Only the lead''s agent or Fulfillment can do this' using errcode = '42501';
  end if;
  if not v_found then
    raise exception 'Lead not found' using errcode = 'P0002';
  end if;

  -- P1107: an agent marks a no-show only on a booked appointment whose start time has come.
  if not v_staff then
    if v_lead.outcome in ('sold', 'not_interested') or v_lead.inbound_stage in ('sold', 'lost') then
      raise exception '%', public.lead_result_refusal('final') using errcode = '55000';
    end if;
    if v_lead.outcome = 'follow_up' or v_lead.inbound_stage in ('follow_up', 'met') then
      raise exception 'No show is only for a booked appointment' using errcode = '55000';
    end if;
    v_appt := public.lead_appt_at(p_lead);
    if v_appt is null then
      raise exception '%', public.lead_result_refusal(case when v_lead.inbound_stage = 'booked' then 'no_time' else 'team' end) using errcode = '55000';
    end if;
    if v_appt > now() then
      raise exception '%', public.lead_result_refusal('too_early') using errcode = '55000';
    end if;
  end if;

  if v_lead.lead_type is distinct from 'mortgage_protection'
     or v_lead.va_outcome = 'not_interested'
     or v_lead.inbound_stage in ('sold', 'lost')
     or v_lead.outcome in ('sold', 'not_interested') then
    return jsonb_build_object('recorded', false);
  end if;

  -- Booked since the last no-show? core.ts:333 reads the same two times.
  select max(e.at) into v_last
    from inbound_events e
   where e.lead_id = p_lead and e.kind = 'no_show' and e.state = 'done';
  select max(e.created_at) into v_event_at
    from inbound_events e
   where e.lead_id = p_lead and e.kind in ('booked', 'rebooked') and e.state <> 'skipped';

  if not coalesce(v_lead.va_outcome = 'booked', false)
     and not coalesce(v_lead.inbound_stage = 'booked', false)
     and not (v_event_at is not null and (v_last is null or v_event_at > v_last)) then
    return jsonb_build_object('recorded', false);
  end if;

  v_booked_at := greatest(case when v_lead.va_outcome = 'booked' then v_lead.va_last_worked_at end, v_event_at);
  if v_last > v_booked_at then
    return jsonb_build_object('recorded', false);
  end if;

  -- Off booked first: the queue never shows a lead that stays on it.
  update leads
     set va_outcome = 'not_reached', inbound_stage = 'contacting'
   where id = p_lead;

  insert into inbound_events (lead_id, agent_id, kind, state, at, label, detail, actor_id, actor_name, actor_role, is_sample)
  values (p_lead, v_lead.agent_id, 'no_show', 'done', now(), 'No-show',
          jsonb_build_object('summary', 'They missed the appointment. Our VA will follow up.'),
          v_uid, 'Ohvara', 'system', v_lead.is_sample);

  select appt_followup_settings into v_cfg from app_settings where id = 1;
  select count(*) into v_count
    from inbound_events e
   where e.lead_id = p_lead and e.detail ->> 'va_step' = 'rebook';

  if v_count >= (v_cfg ->> 'rebook_max')::int then
    perform public.lead_plan_retry_steps(p_lead);
    return jsonb_build_object('recorded', true, 'rebook_seq', null, 'retry_planned', true);
  end if;

  v_slot := public.lead_next_rebook_slot(v_lead.agent_id, now());
  v_at := coalesce(v_slot, now());
  v_detail := jsonb_build_object('va_step', 'rebook', 'va_seq', v_count + 1,
                                 'summary', 'Our VA will call them to set a new time.');
  if v_slot is null then
    v_detail := v_detail || jsonb_build_object('no_auto_time', true);
  else
    v_detail := v_detail || jsonb_build_object(
      'rebook_at', v_slot,
      'moved', v_slot > now() + make_interval(mins => (v_cfg ->> 'rebook_within_minutes')::int));
  end if;

  insert into inbound_events (lead_id, agent_id, kind, state, at, label, detail, actor_name, actor_role, is_sample)
  values (p_lead, v_lead.agent_id, 'follow_up', 'scheduled', v_at, 'VA calls to rebook', v_detail,
          'Ohvara', 'system', v_lead.is_sample);

  return jsonb_build_object('recorded', true, 'rebook_seq', v_count + 1, 'rebook_at', v_at,
                            'moved', coalesce((v_detail ->> 'moved')::boolean, false),
                            'no_auto_time', v_slot is null);
end;
$function$;
