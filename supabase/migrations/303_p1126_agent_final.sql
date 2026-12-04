-- 303 — P1126: Brayden's agent-side run-through (Dec 3).
--
-- 1. Live transfers = an on/off switch (agent_duty, 174). Routing reads the switch, not working hours:
--    agent_live_now (AI live transfers, the VA's Check agent, my_incoming_transfer, on_duty_agents) and
--    reactivation_can_call_now (the hot-lead "agent can call now" check). Working hours stay only for booking.
--    No row = on (an agent who takes live transfers is on until they switch off). off_until = "off for a while".
-- 2. Hot leads get outcomes: No answer (back to the texts; a reply wanting to talk makes them Hot again), Follow up,
--    Not interested, Sold (set_inbound_outcome, now allowed on a hot lead). my_hot_leads lists only open hot leads.
-- 3. Sold with Servicing saves what the servicing team needs (draft day, premium, policy number, email, notes, the
--    old policy's draft day): agent_submit_deal never stored them. agent_policy_details does, right after it.
--
-- Bodies of agent_live_now, lead_result_block and my_hot_leads were copied from live (Dec 3) before changing.
-- NOT APPLIED until Brayden says yes.

-- ── 1. the switch ───────────────────────────────────────────────────────────────────────────────────────────────
alter table public.agent_duty add column if not exists off_until timestamptz;
-- The old duty switch was retired in 242; any row left from it means nothing now. Everyone starts On.
update public.agent_duty set on_duty = true, off_until = null where not on_duty or off_until is not null;

-- Is the agent taking live calls at p_at? On, and not inside an "off for 30 min / 1 hour" window.
create or replace function public.agent_taking_live(p_agent uuid, p_at timestamptz default now())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select d.on_duty and (d.off_until is null or d.off_until <= p_at) from agent_duty d where d.agent_id = p_agent), true)
$$;
revoke execute on function public.agent_taking_live(uuid, timestamptz) from public, anon;
grant execute on function public.agent_taking_live(uuid, timestamptz) to authenticated, service_role;

-- AI live transfers and the VA's Check agent: the agent takes live transfers (mode 'both'), the switch is on, and
-- their leads aren't paused. Live-call hours no longer matter.
create or replace function public.agent_live_now(p_agent uuid, p_at timestamptz default now()) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.mode = 'both' and public.agent_taking_live(p_agent, p_at)
      from agent_lead_product p
     where p.agent_id = p_agent
       and not exists (select 1 from agent_lead_pause z where z.agent_id = p_agent and z.active)
  ), false)
$$;

-- A hot lead (someone from the agent's own list who wants to talk) rings the agent only while the switch is on.
create or replace function public.reactivation_can_call_now(p_agent uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.agent_taking_live(p_agent, now())
     and not exists (select 1 from agent_lead_pause z where z.agent_id = p_agent and z.active)
$$;

-- The agent flips their own switch. p_on true = On. p_on false with p_minutes = off for that long (back on by
-- itself); with no p_minutes = off until they turn it back on.
create or replace function public.set_live_transfers(p_on boolean, p_minutes int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); until_ timestamptz;
begin
  if me is null or not exists (select 1 from profiles where id = me and role = 'agent' and is_active) then
    raise exception 'Only an active agent can change this' using errcode = '42501';
  end if;
  if p_on is null then raise exception 'Say on or off' using errcode = '22023'; end if;
  if not p_on and p_minutes is not null and (p_minutes < 5 or p_minutes > 24 * 60) then
    raise exception 'Pick between 5 minutes and a day' using errcode = '22023';
  end if;
  until_ := case when not p_on and p_minutes is not null then now() + make_interval(mins => p_minutes) end;
  insert into agent_duty (agent_id, on_duty) values (me, p_on or until_ is not null)
  on conflict (agent_id) do update set on_duty = excluded.on_duty;
  update agent_duty set off_until = until_ where agent_id = me;
  return public.my_live_transfers();
end;
$$;
revoke execute on function public.set_live_transfers(boolean, int) from public, anon;
grant execute on function public.set_live_transfers(boolean, int) to authenticated;

-- The switch as the agent's screens show it: on now, and when an "off for a while" ends.
create or replace function public.my_live_transfers()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', public.agent_taking_live(auth.uid(), now()),
           'off_until', (select case when d.on_duty and d.off_until > now() then d.off_until end from agent_duty d where d.agent_id = auth.uid()),
           'mode', (select mode from agent_lead_product where agent_id = auth.uid()),
           'paused', exists (select 1 from agent_lead_pause z where z.agent_id = auth.uid() and z.active))
$$;
revoke execute on function public.my_live_transfers() from public, anon;
grant execute on function public.my_live_transfers() to authenticated;

-- ── 2. hot-lead outcomes ────────────────────────────────────────────────────────────────────────────────────────
-- Only hot leads still waiting on the agent (no result yet). Booked ones are on the board as Booked.
create or replace function public.my_hot_leads()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('lead_id', l.id, 'name', l.contact_name, 'phone', l.phone, 'state', l.state,
           'lead_type', l.lead_type, 'hot_at', rc.hot_at, 'called_at', rc.hot_called_at, 'link_sent_at', rc.link_sent_at,
           'retext_at', rc.retext_at, 'status', rc.status, 'appt_at', l.appointment_at,
           'reply', (select r.body from reactivation_replies r where r.contact_id = rc.id order by r.created_at desc limit 1))
           order by rc.hot_at desc), '[]'::jsonb)
    from reactivation_contacts rc join leads l on l.id = rc.lead_id
   where rc.agent_id = auth.uid() and l.reactivated_at is not null and rc.hot_at > now() - interval '14 days'
     and rc.status = 'hot' and l.outcome is null and coalesce(l.inbound_stage, '') not in ('sold', 'lost', 'follow_up', 'booked')
$$;

-- "No answer": the agent called and didn't reach them. They leave Hot leads and go back to the texts from tomorrow
-- (the reply had paused them). If every text has gone out, they get the one booking-link text instead (once). A
-- reply wanting to talk makes them Hot again (reactivation_text_reply), free, because they were already delivered.
create or replace function public.reactivation_hot_no_answer(p_lead uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rc reactivation_contacts; s reactivation_settings; n int; next_ text;
begin
  select c.* into rc from reactivation_contacts c join leads l on l.reactivation_id = c.id
   where l.id = p_lead and l.assigned_rep_id = me and l.reactivated_at is not null for update of c;
  if rc.id is null then raise exception 'Not your lead' using errcode = '42501'; end if;
  if rc.status <> 'hot' then raise exception 'This lead isn''t a hot lead any more' using errcode = '55000'; end if;
  select * into s from reactivation_settings where id;
  n := coalesce(cardinality(s.text_days), 0);
  if rc.txt_state = 'dnc' then
    update reactivation_contacts set status = 'stop', hot_called_at = null, updated_at = now() where id = rc.id;
    next_ := 'stopped';
  elsif rc.txt_step < n then
    update reactivation_contacts set status = 'texting', txt_state = 'active', txt_next_at = now() + interval '1 day',
           hot_called_at = null, link_due_at = null, updated_at = now()
     where id = rc.id;
    next_ := 'texts';
  elsif rc.link_sent_at is null then
    perform sms_enqueue(rc.phone, rc.state, rc.agent_id, rc.id, 1, 'rx_link', reactivation_text_body(rc.id, 'link'), now(), 'rx:' || rc.id || ':link');
    update reactivation_contacts set status = 'link_sent', link_sent_at = now(), hot_called_at = null, txt_state = 'done', updated_at = now() where id = rc.id;
    next_ := 'link';
  else
    update reactivation_contacts set status = 'no_answer', txt_state = 'done', hot_called_at = null, updated_at = now() where id = rc.id;
    next_ := 'done';
  end if;
  insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
  values (p_lead, me, 'note', case next_ when 'texts' then 'No answer. Back to the follow-up texts.' when 'link' then 'No answer. We texted their booking link.'
                                         else 'No answer.' end,
          jsonb_build_object('reactivation', true, 'hot_no_answer', true, 'next', next_), 'You', 'agent');
  perform reactivation_list_check(rc.list_id);
  return jsonb_build_object('ok', true, 'next', next_);
end;
$$;
revoke execute on function public.reactivation_hot_no_answer(uuid) from public, anon;
grant execute on function public.reactivation_hot_no_answer(uuid) to authenticated;

-- set_inbound_outcome's agent lock: a hot lead (they replied wanting to talk) can be marked Sold, Follow up or Not
-- interested at any time, like a live call. Everything else is as 290 left it.
create or replace function public.lead_result_block(p_lead uuid)
 returns text language plpgsql stable security definer set search_path to 'public' as $function$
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
  -- P1126: a hot lead from the agent's own list.
  if exists (select 1 from reactivation_contacts rc where rc.lead_id = p_lead and rc.status = 'hot') then return null; end if;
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
$function$;

-- A result on a hot lead also counts as called: their one booking-link text (reactivation_text_tick) never goes out
-- after the agent has marked how it went.
create or replace function public.leads_hot_result()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.reactivation_id is not null and new.outcome is not null and new.outcome is distinct from old.outcome then
    update reactivation_contacts set hot_called_at = coalesce(hot_called_at, now()), updated_at = now()
     where id = new.reactivation_id and status = 'hot';
  end if;
  return new;
end;
$$;
revoke execute on function public.leads_hot_result() from public, anon, authenticated;
drop trigger if exists leads_hot_result on public.leads;
create trigger leads_hot_result after update of outcome on public.leads
  for each row execute function public.leads_hot_result();

-- ── 3. Sold with Servicing: the details servicing needs ─────────────────────────────────────────────────────────
-- Called by the portal right after agent_submit_deal (same agent, a policy they just submitted). Draft day and
-- premium let the team check each payment; the policy number when it's issued; email and notes for the first call;
-- the old policy's draft day times the cancellation of the old policy (p899_cancel_due).
create or replace function public.agent_policy_details(p_policy uuid, p_draft_day int default null, p_premium numeric default null,
  p_policy_number text default null, p_email text default null, p_notes text default null, p_old_draft_day int default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_email text := nullif(lower(btrim(coalesce(p_email, ''))), ''); v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  if not exists (select 1 from policies where id = p_policy and agent_id = me and archived_at is null) then
    raise exception 'Not your policy' using errcode = '42501';
  end if;
  if p_draft_day is not null and (p_draft_day < 1 or p_draft_day > 31) then raise exception 'Pick a draft day from 1 to 31' using errcode = '22023'; end if;
  if p_old_draft_day is not null and (p_old_draft_day < 1 or p_old_draft_day > 31) then raise exception 'Pick the old draft day from 1 to 31' using errcode = '22023'; end if;
  if p_premium is not null and (p_premium <= 0 or p_premium > 100000) then raise exception 'Check the monthly premium' using errcode = '22023'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Check the email' using errcode = '22023'; end if;
  if length(v_notes) > 2000 then raise exception 'Keep the notes under 2000 characters' using errcode = '22023'; end if;
  update policies set
    draft_day = coalesce(p_draft_day::smallint, draft_day),
    monthly_premium = coalesce(p_premium, monthly_premium),
    policy_number = coalesce(nullif(btrim(coalesce(p_policy_number, '')), ''), policy_number),
    client_email = coalesce(v_email, client_email),
    notes = coalesce(v_notes, notes),
    old_draft_day = coalesce(p_old_draft_day::smallint, old_draft_day)
  where id = p_policy;
  return p_policy;
end;
$$;
revoke execute on function public.agent_policy_details(uuid, int, numeric, text, text, text, int) from public, anon;
grant execute on function public.agent_policy_details(uuid, int, numeric, text, text, text, int) to authenticated;

-- ── 4. One cell, verified once ──────────────────────────────────────────────────────────────────────────────────
-- Brayden (Dec 3): agents no longer connect a calling number. They add and verify their own cell once in Settings:
-- it's the phone live transfers ring (profiles.phone, read by transfer-voice and the AI caller) and, for a team
-- agent, how the call-through to their Kinward number knows it's them (deedstone_agent_lines.call_phone). A
-- confirmed code now sets both, so there is one number. Body copied from live (Dec 3) plus the profiles line.
create or replace function public.deedstone_code_confirm(p_code text)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare me uuid := auth.uid(); l deedstone_agent_lines;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into l from deedstone_agent_lines where agent_id = me for update;
  if l.code_hash is null or l.pending_phone is null then return jsonb_build_object('ok', false, 'reason', 'no_code'); end if;
  if l.code_expires_at < now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  if l.code_tries >= 5 then return jsonb_build_object('ok', false, 'reason', 'too_many_tries'); end if;
  if encode(sha256(convert_to(me::text || ':' || regexp_replace(coalesce(p_code, ''), '\D', '', 'g'), 'UTF8')), 'hex') <> l.code_hash then
    update deedstone_agent_lines set code_tries = code_tries + 1, updated_at = now() where agent_id = me;
    return jsonb_build_object('ok', false, 'reason', 'wrong_code', 'tries_left', 4 - l.code_tries);
  end if;
  update deedstone_agent_lines
     set call_phone = l.pending_phone, call_phone_at = now(), pending_phone = null, code_hash = null,
         code_expires_at = null, code_tries = 0, updated_at = now()
   where agent_id = me;
  -- P1126: the verified cell is also the phone live transfers ring.
  update profiles set phone = l.pending_phone where id = me;
  return jsonb_build_object('ok', true, 'phone', l.pending_phone);
end;
$function$;
