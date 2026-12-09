-- 317_p1139_verified_cell — P1139 (Brayden, Dec 9): every agent has a real, verified cell.
--
-- "number should be a requirement... red error mark... connect their number in settings on the dialer screen."
--   1. The code now comes from Twilio Verify (a text first, "Call me instead" as the backup), sent and checked by the
--      cell-verify edge function. Twilio holds the code; the database only keeps the number waiting for it
--      (deedstone_agent_lines.pending_phone) and the send times (code_calls, the rate limit), and saves the cell once
--      Twilio says the code was right. The old voice code call (deedstone_code_begin / _confirm) stays in place, unused.
--   2. New agents must verify a cell before they use the portal (every path: email, Google, Apple, invite).
--      profiles.cell_gate is true for every new profile; everyone who exists today is set to false, so an existing agent
--      without a cell only sees the locked Dialer. Demo (App Review) and test accounts are never gated.
--   3. Desktop "Use this computer (headset)": a Dialer session can be opened 'browser' (the agent's browser joins the
--      conference through the TwiML app, fulfillment-voice dialer_session). Same rules as desktop; a verified cell is
--      still required to dial at all.

-- ── 1. Who must verify ──────────────────────────────────────────────────────────────────────────────────────────
alter table public.profiles add column if not exists cell_gate boolean not null default true;
update public.profiles set cell_gate = false where cell_gate;
comment on column public.profiles.cell_gate is
  'P1139: true = this agent must verify a cell before using the portal (new accounts). Existing accounts at 317 = false.';

-- ── 2. Twilio Verify bookkeeping (service role: cell-verify) ────────────────────────────────────────────────────
-- Before a send: the number is a US cell no other agent holds, and the agent is under the limits (5 an hour, 10 a day,
-- and 200 an hour across everyone, so a flood of fake sign-ups can't run up texts). Marks the number as waiting.
create or replace function public.cell_verify_begin(p_agent uuid, p_phone text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare e text := sms_e164(p_phone); l deedstone_agent_lines; me profiles;
begin
  if e is null or e !~ '^\+1[2-9][0-9]{9}$' then return jsonb_build_object('ok', false, 'reason', 'bad_phone'); end if;
  select * into me from profiles where id = p_agent;
  if me.id is null or me.role::text <> 'agent' or not coalesce(me.is_active, true) then
    return jsonb_build_object('ok', false, 'reason', 'not_agent');
  end if;
  if me.is_demo then return jsonb_build_object('ok', false, 'reason', 'demo'); end if;
  if exists (select 1 from deedstone_agent_lines where call_phone = e and agent_id <> p_agent) then
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end if;
  insert into deedstone_agent_lines (agent_id) values (p_agent) on conflict (agent_id) do nothing;
  select * into l from deedstone_agent_lines where agent_id = p_agent for update;
  if (select count(*) from unnest(l.code_calls) t where t > now() - interval '1 hour') >= 5
     or (select count(*) from unnest(l.code_calls) t where t > now() - interval '1 day') >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  if (select count(*) from deedstone_agent_lines dl, unnest(dl.code_calls) t where t > now() - interval '1 hour') >= 200 then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;
  update deedstone_agent_lines
     set pending_phone = e, code_hash = null, code_expires_at = now() + interval '10 minutes', code_tries = 0,
         code_calls = array(select t from unnest(l.code_calls) t where t > now() - interval '1 day') || now(),
         updated_at = now()
   where agent_id = p_agent;
  return jsonb_build_object('ok', true, 'phone', e);
end;
$$;
revoke all on function public.cell_verify_begin(uuid, text) from public, anon, authenticated;
grant execute on function public.cell_verify_begin(uuid, text) to service_role;

-- A send failed at Twilio: give the try back (the agent didn't get a code).
create or replace function public.cell_verify_unsend(p_agent uuid) returns void
language sql volatile security definer set search_path = public as $$
  update deedstone_agent_lines
     set code_calls = coalesce(code_calls[1:greatest(cardinality(code_calls) - 1, 0)], '{}'), updated_at = now()
   where agent_id = p_agent and cardinality(code_calls) > 0
$$;
revoke all on function public.cell_verify_unsend(uuid) from public, anon, authenticated;
grant execute on function public.cell_verify_unsend(uuid) to service_role;

-- The number waiting for a code (cell-verify check reads it, so the code is only ever checked for that number).
create or replace function public.cell_verify_pending(p_agent uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('phone', l.pending_phone, 'live', l.pending_phone is not null and l.code_expires_at > now(),
                            'tries', l.code_tries)
    from (select 1) x left join deedstone_agent_lines l on l.agent_id = p_agent
$$;
revoke all on function public.cell_verify_pending(uuid) from public, anon, authenticated;
grant execute on function public.cell_verify_pending(uuid) to service_role;

-- A wrong code (Twilio said no): count it. Five wrong codes and the agent needs a new code.
create or replace function public.cell_verify_wrong(p_agent uuid) returns int
language sql volatile security definer set search_path = public as $$
  update deedstone_agent_lines set code_tries = code_tries + 1, updated_at = now() where agent_id = p_agent
  returning code_tries
$$;
revoke all on function public.cell_verify_wrong(uuid) from public, anon, authenticated;
grant execute on function public.cell_verify_wrong(uuid) to service_role;

-- Twilio said the code was right: this is the agent's cell. Same two places P1126 deedstone_code_confirm sets (the
-- Dialer and team call-through read call_phone; live transfers read profiles.phone).
create or replace function public.cell_verify_done(p_agent uuid, p_phone text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare e text := sms_e164(p_phone); l deedstone_agent_lines;
begin
  select * into l from deedstone_agent_lines where agent_id = p_agent for update;
  if l.agent_id is null or l.pending_phone is null or l.pending_phone <> e then return jsonb_build_object('ok', false, 'reason', 'no_code'); end if;
  if exists (select 1 from deedstone_agent_lines where call_phone = e and agent_id <> p_agent) then
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end if;
  update deedstone_agent_lines
     set call_phone = e, call_phone_at = now(), pending_phone = null, code_hash = null, code_expires_at = null,
         code_tries = 0, updated_at = now()
   where agent_id = p_agent;
  update profiles set phone = e where id = p_agent;
  return jsonb_build_object('ok', true, 'phone', e);
end;
$$;
revoke all on function public.cell_verify_done(uuid, text) from public, anon, authenticated;
grant execute on function public.cell_verify_done(uuid, text) to service_role;

-- ── 3. What Settings, the Dialer and the sign-up gate read ──────────────────────────────────────────────────────
-- Body as live (Dec 9) plus 'must': this agent can't use the portal until a cell is verified.
create or replace function public.my_deedstone_phone()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'phone', l.call_phone, 'connected_at', l.call_phone_at,
    'pending', l.pending_phone is not null and l.code_expires_at > now(), 'pending_phone', l.pending_phone,
    'must', coalesce(p.cell_gate and p.role::text = 'agent' and not p.is_demo and not p.is_test, false))
    from (select 1) x
    left join profiles p on p.id = auth.uid()
    left join deedstone_agent_lines l on l.agent_id = auth.uid()
$$;
revoke all on function public.my_deedstone_phone() from public, anon;
grant execute on function public.my_deedstone_phone() to authenticated;

-- ── 4. Headset sessions ─────────────────────────────────────────────────────────────────────────────────────────
alter table public.dialer_sessions drop constraint if exists dialer_sessions_via_check;
alter table public.dialer_sessions add constraint dialer_sessions_via_check check (via in ('app', 'desktop', 'browser'));

-- Body as 307 (unchanged on live Dec 9) plus 'browser' (opens like desktop: ringing_agent until the browser joins;
-- dialer_tick ends it after 3 minutes if it never does).
create or replace function public.dialer_session_open(p_agent uuid, p_via text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare sub dialer_subscriptions; cell text; n deedstone_numbers; sid uuid; open_ dialer_sessions;
begin
  if p_via not in ('app', 'desktop', 'browser') then raise exception 'bad via' using errcode = '22023'; end if;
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

-- The browser leg (fulfillment-voice): only the session's own agent, while it waits for them.
create or replace function public.dialer_browser_on(p_session uuid, p_agent uuid, p_call_sid text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s dialer_sessions;
begin
  select * into s from dialer_sessions where id = p_session for update;
  if s.id is null or s.agent_id <> p_agent or s.via <> 'browser' or s.status <> 'ringing_agent' then
    return jsonb_build_object('ok', false);
  end if;
  update dialer_sessions set status = 'live', live_at = now(), agent_call_sid = p_call_sid where id = p_session;
  return jsonb_build_object('ok', true, 'conference', 'dialer-' || p_session);
end;
$$;
revoke all on function public.dialer_browser_on(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.dialer_browser_on(uuid, uuid, text) to service_role;
