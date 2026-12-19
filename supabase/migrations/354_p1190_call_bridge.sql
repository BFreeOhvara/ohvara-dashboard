-- 354_p1190_call_bridge — every Call button rings the agent's verified cell and connects the lead (P1190, Brayden Dec 16).
--
-- "They click Call. It calls the agent and connects them in. We'd know if it connected or not, no answer, so they don't
--  even have to mark no answer."
--
-- The engine is P916's agent Call (fulfillment-call agent_call → help-voice ds_*), reversing P1126's "no bridge": the
-- agent's verified cell (P1139, deedstone_agent_lines.call_phone) rings first, they press 1, then the lead is dialed from
-- the agent's number. The lead now joins a conference (call-<id>) instead of a plain <Dial>, so a Team Leader's Listen in
-- (P1120/P1165) works on these calls too. Every way a call ends goes through deedstone_call_finish (below).
--
--   1. deedstone_calls: talk_secs, outcome (no_answer | sold | follow_up | not_interested | no_show | booked), outcome_auto
--      (the system marked it), outcome_flow (what No answer ran: hot | no_show | logged), outcome_at, texted/text_at.
--   2. inbound_events kind 'agent_call': each dialed call on the lead's timeline ("Called · 3 min", "Called · no answer").
--   3. deedstone_call_connect (pressed 1): also names the conference, the agent's team (Listen in, the Team page dot) and
--      returns the team-monitoring notice for team agents' calls.
--   4. deedstone_call_finish (service role, help-voice): closes the row once, whatever ended it.
--        never dialed (no answer on the agent's cell, didn't press 1) → ended, nothing marked
--        lead didn't answer / busy / failed while ringing → No answer, automatically (deedstone_call_no_answer)
--        agent hung up while the lead was ringing → ended, nothing marked
--        connected → ended with talk_secs; the agent's "How did the call go?" pop-up gives the result
--   5. deedstone_call_no_answer: the lead's No answer flow. A hot lead (Your own leads) → P1186's
--      reactivation_hot_no_answer ("Is now a bad time?" text, the follow-up texts). A booked appointment whose time has
--      come → lead_mark_no_show (the rebook flow), with the agent's own P1107 checks. Anything else → logged only.
--   6. my_call_outcome (the pop-up's result, or "No answer / voicemail" from it), my_call_undo (Undo on the auto No answer),
--      my_pending_call (an answered call still owing a result: the pop-up comes back until it's given).
--   7. agent_activity_feed: dialed calls show in Activity (kind agent_call).

begin;

-- ── 1. the call row ─────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.deedstone_calls add column if not exists talk_secs int;
alter table public.deedstone_calls add column if not exists outcome text;
alter table public.deedstone_calls add column if not exists outcome_auto boolean not null default false;
alter table public.deedstone_calls add column if not exists outcome_flow text;
alter table public.deedstone_calls add column if not exists outcome_at timestamptz;
alter table public.deedstone_calls add column if not exists texted boolean;
alter table public.deedstone_calls add column if not exists text_at timestamptz;
alter table public.deedstone_calls drop constraint if exists deedstone_calls_outcome_check;
alter table public.deedstone_calls add constraint deedstone_calls_outcome_check
  check (outcome is null or outcome in ('no_answer', 'sold', 'follow_up', 'not_interested', 'no_show', 'booked'));
alter table public.deedstone_calls drop constraint if exists deedstone_calls_outcome_flow_check;
alter table public.deedstone_calls add constraint deedstone_calls_outcome_flow_check
  check (outcome_flow is null or outcome_flow in ('hot', 'no_show', 'logged'));
comment on column public.deedstone_calls.outcome is 'P1190: the call''s result. no_answer can be automatic (outcome_auto).';

-- ── 2. the timeline ─────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.inbound_events drop constraint if exists inbound_events_kind_check;
alter table public.inbound_events add constraint inbound_events_kind_check check (kind in (
  'came_in', 'text_sent', 'text_received', 'va_call', 'booked', 'reminder', 'transferred', 'missed', 'no_show', 'rebooked',
  'follow_up', 'outcome', 'note', 'became_client', 'agent_call'));

-- "3 min", "45 s"
create or replace function public.call_len_words(p_secs int) returns text
language sql immutable set search_path = public as $$
  select case when coalesce(p_secs, 0) < 60 then coalesce(p_secs, 0) || ' s' else round(p_secs / 60.0)::int || ' min' end
$$;
revoke all on function public.call_len_words(int) from public, anon;

-- ── 3. pressed 1 ────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.deedstone_call_connect(p_call uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare c deedstone_calls; chk record; tid uuid; notice text;
begin
  select * into c from deedstone_calls where id = p_call for update;
  if c.id is null or c.status not in ('calling_agent', 'agent_on') then return jsonb_build_object('ok', false, 'reason', 'gone'); end if;
  select * into chk from predial_eval(c.client_phone, c.state, c.lead_id, 'call', now(), c.policy_id, false);
  if not chk.ok then
    update deedstone_calls set status = 'ended', end_reason = 'predial_' || chk.reason, ended_at = now() where id = p_call;
    return jsonb_build_object('ok', false, 'reason', chk.reason);
  end if;
  tid := agent_team_of(c.agent_id);
  if tid is not null then
    select coalesce(nullif(btrim(monitor_notice), ''), 'This call may be monitored for quality.') into notice from agent_team_settings limit 1;
    notice := coalesce(notice, 'This call may be monitored for quality.');
  end if;
  update deedstone_calls set status = 'calling_client', agent_on_at = coalesce(agent_on_at, now()),
         conference = 'call-' || id::text, team_id = tid
   where id = p_call;
  perform predial_log_attempt(c.client_phone, c.lead_id, c.policy_id, null, c.agent_id);
  return jsonb_build_object('ok', true, 'from', c.from_number, 'client_phone', c.client_phone, 'name', c.client_name,
                            'conference', 'call-' || c.id::text, 'notice', notice);
end;
$$;
revoke all on function public.deedstone_call_connect(uuid) from public, anon, authenticated;
grant execute on function public.deedstone_call_connect(uuid) to service_role;

-- ── 5. the lead's No answer flow ────────────────────────────────────────────────────────────────────────────────────
-- Runs as the call's agent (P1186's function reads auth.uid()), then puts the caller's claims back.
create or replace function public.deedstone_call_no_answer(p_call uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare c deedstone_calls; l leads; flow text := 'logged'; r jsonb := '{}'::jsonb; old_sub text; old_claims text; appt timestamptz;
begin
  select * into c from deedstone_calls where id = p_call for update;
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'gone'); end if;
  if c.lead_id is not null then
    select * into l from leads where id = c.lead_id;
    old_sub := current_setting('request.jwt.claim.sub', true);
    old_claims := current_setting('request.jwt.claims', true);
    perform set_config('request.jwt.claim.sub', c.agent_id::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', c.agent_id, 'role', 'authenticated')::text, true);
    if l.id is not null and l.assigned_rep_id = c.agent_id and l.reactivated_at is not null
       and exists (select 1 from reactivation_contacts rc where rc.id = l.reactivation_id and rc.status = 'hot') then
      begin
        r := coalesce(reactivation_hot_no_answer(c.lead_id), '{}'::jsonb); flow := 'hot';
      exception when others then r := '{}'::jsonb; flow := 'logged';
      end;
    elsif l.id is not null and l.inbound_stage = 'booked'
          and coalesce(l.outcome, '') not in ('sold', 'not_interested', 'follow_up') then
      appt := lead_appt_at(c.lead_id);
      if appt is not null and appt <= now() then
        begin
          r := coalesce(lead_mark_no_show(c.lead_id), '{}'::jsonb);
          flow := case when coalesce((r ->> 'recorded')::boolean, false) then 'no_show' else 'logged' end;
        exception when others then r := '{}'::jsonb; flow := 'logged';
        end;
      end if;
    end if;
    perform set_config('request.jwt.claim.sub', coalesce(old_sub, ''), true);
    perform set_config('request.jwt.claims', coalesce(old_claims, ''), true);
  end if;
  update deedstone_calls set outcome = 'no_answer', outcome_flow = flow, outcome_at = now(),
         texted = case when flow = 'hot' then coalesce((r ->> 'texted')::boolean, false) end,
         text_at = case when flow = 'hot' then nullif(r ->> 'text_at', '')::timestamptz end
   where id = p_call;
  return jsonb_build_object('ok', true, 'flow', flow, 'texted', flow = 'hot' and coalesce((r ->> 'texted')::boolean, false),
                            'text_at', r ->> 'text_at');
end;
$$;
revoke all on function public.deedstone_call_no_answer(uuid) from public, anon, authenticated;
grant execute on function public.deedstone_call_no_answer(uuid) to service_role;

-- ── 4. the call ended ───────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.deedstone_call_finish(p_call uuid, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare c deedstone_calls; why text := coalesce(nullif(btrim(p_reason), ''), 'done'); secs int; na jsonb; actor text;
begin
  select * into c from deedstone_calls where id = p_call for update;
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'gone'); end if;
  if c.status = 'ended' then return jsonb_build_object('ok', true, 'already', true, 'outcome', c.outcome); end if;
  select coalesce(nullif(btrim(full_name), ''), 'Agent') into actor from profiles where id = c.agent_id;

  if c.status = 'live' then
    secs := greatest(0, extract(epoch from now() - coalesce(c.connected_at, now()))::int);
    update deedstone_calls set status = 'ended', end_reason = 'done', ended_at = now(), talk_secs = secs where id = p_call;
    if c.lead_id is not null then
      insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_id, actor_name, actor_role)
      values (c.lead_id, c.agent_id, 'agent_call', 'Called · ' || call_len_words(secs),
              jsonb_build_object('call_id', c.id, 'connected', true, 'secs', secs), c.agent_id, actor, 'agent');
    end if;
    return jsonb_build_object('ok', true, 'connected', true, 'secs', secs);
  end if;

  if c.status = 'calling_client' and why in ('client_no_answer', 'client_busy', 'client_failed') then
    update deedstone_calls set status = 'ended', end_reason = why, ended_at = now(), talk_secs = 0, outcome_auto = true where id = p_call;
    na := deedstone_call_no_answer(p_call);
    if c.lead_id is not null then
      insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_id, actor_name, actor_role)
      values (c.lead_id, c.agent_id, 'agent_call',
              'Called · no answer' || case when coalesce((na ->> 'texted')::boolean, false) then ' · texted them' else '' end,
              jsonb_build_object('call_id', c.id, 'connected', false, 'why', why, 'flow', na ->> 'flow'), c.agent_id, actor, 'agent');
    end if;
    return jsonb_build_object('ok', true, 'connected', false, 'outcome', 'no_answer') || na;
  end if;

  update deedstone_calls set status = 'ended', ended_at = now(),
         end_reason = case when c.status = 'calling_client' then 'agent_hung_up' else why end
   where id = p_call;
  return jsonb_build_object('ok', true, 'connected', false);
end;
$$;
revoke all on function public.deedstone_call_finish(uuid, text) from public, anon, authenticated;
grant execute on function public.deedstone_call_finish(uuid, text) to service_role;

-- ── 6. the agent's side ─────────────────────────────────────────────────────────────────────────────────────────────
-- The pop-up's result on the call row. 'no_answer' from the pop-up ("No answer / voicemail": a voicemail picked up) runs
-- the lead's No answer flow, like an unanswered call.
create or replace function public.my_call_outcome(p_call uuid, p_outcome text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); c deedstone_calls; na jsonb := '{}'::jsonb;
begin
  select * into c from deedstone_calls where id = p_call;
  if me is null or c.id is null or c.agent_id <> me then raise exception 'Not your call' using errcode = '42501'; end if;
  if p_outcome is null or p_outcome not in ('no_answer', 'sold', 'follow_up', 'not_interested', 'no_show', 'booked') then
    raise exception 'Pick a result' using errcode = '22023';
  end if;
  if c.outcome is not null then return jsonb_build_object('ok', true, 'already', true, 'outcome', c.outcome); end if;
  if p_outcome = 'no_answer' then
    na := deedstone_call_no_answer(p_call);
  else
    update deedstone_calls set outcome = p_outcome, outcome_at = now() where id = p_call;
  end if;
  return jsonb_build_object('ok', true, 'outcome', p_outcome) || na;
end;
$$;
revoke all on function public.my_call_outcome(uuid, text) from public, anon;
grant execute on function public.my_call_outcome(uuid, text) to authenticated;

-- Undo on the automatic No answer (within 5 minutes): puts the lead back as it was (P1186's undo for a hot lead, the
-- no-show undo for an appointment) and clears the call's result. The call itself stays on the record.
create or replace function public.my_call_undo(p_call uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); c deedstone_calls;
begin
  select * into c from deedstone_calls where id = p_call for update;
  if me is null or c.id is null or c.agent_id <> me then raise exception 'Not your call' using errcode = '42501'; end if;
  if c.outcome is distinct from 'no_answer' then return jsonb_build_object('ok', false, 'reason', 'nothing'); end if;
  if c.outcome_at < now() - interval '5 minutes' then raise exception 'Too late to undo' using errcode = '55000'; end if;
  if c.outcome_flow = 'hot' and c.lead_id is not null then perform reactivation_hot_no_answer_undo(c.lead_id); end if;
  if c.outcome_flow = 'no_show' and c.lead_id is not null then perform lead_undo_no_show(c.lead_id); end if;
  update deedstone_calls set outcome = null, outcome_flow = null, outcome_at = null, outcome_auto = false, texted = null, text_at = null
   where id = p_call;
  update inbound_events set label = 'Called · no answer'
   where lead_id = c.lead_id and kind = 'agent_call' and detail ->> 'call_id' = c.id::text;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.my_call_undo(uuid) from public, anon;
grant execute on function public.my_call_undo(uuid) to authenticated;

-- The agent's last answered call (24 h) about a lead, ended, with no result, whose lead isn't Sold or Not interested
-- since: the "How did the call go?" pop-up opens again on the next page load.
create or replace function public.my_pending_call()
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(x) from (
    select c.id as call_id, c.lead_id, c.client_name as name, c.client_phone as phone, c.talk_secs, c.connected_at, c.ended_at
      from deedstone_calls c join leads l on l.id = c.lead_id
     where c.agent_id = auth.uid() and c.direction = 'out' and c.dial_by is null and c.status = 'ended'
       and c.connected_at is not null and c.outcome is null and c.created_at > now() - interval '24 hours'
       and not (coalesce(l.outcome, '') in ('sold', 'not_interested') or coalesce(l.inbound_stage, '') in ('sold', 'lost'))
     order by c.created_at desc limit 1) x
$$;
revoke all on function public.my_pending_call() from public, anon;
grant execute on function public.my_pending_call() to authenticated;

-- ── 7. Activity ─────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.agent_activity_feed(p_from timestamptz, p_to timestamptz, p_agent uuid default null,
                                                      p_limit integer default 1000)
returns table(id text, kind text, at timestamptz, lead_id uuid, agent_id uuid, title text, meta jsonb)
language sql stable security definer set search_path = public as $$
  select t.* from public.agent_activity_feed_p1013(p_from, p_to, p_agent, p_limit) t
   where t.agent_id is null or public.profile_shown(t.agent_id)
  union all
  select 'agent_call:' || c.id::text, 'agent_call', coalesce(c.ended_at, c.created_at), c.lead_id, c.agent_id,
         case when c.connected_at is not null then 'You called them · ' || call_len_words(c.talk_secs)
              else 'You called · no answer' || case when c.texted then ' · texted them' else '' end end,
         jsonb_build_object('name', c.client_name, 'policy_id', c.policy_id, 'secs', c.talk_secs, 'outcome', c.outcome)
    from deedstone_calls c
   where c.direction = 'out' and c.dial_by is null and c.status = 'ended'
     and (c.connected_at is not null or c.outcome_auto)
     and coalesce(c.ended_at, c.created_at) >= p_from and coalesce(c.ended_at, c.created_at) < p_to
     and ((p_agent is null and (c.agent_id = auth.uid() or public.is_admin()))
          or (c.agent_id = p_agent and (p_agent = auth.uid() or public.is_admin())))
     and public.profile_shown(c.agent_id)
$$;

commit;
