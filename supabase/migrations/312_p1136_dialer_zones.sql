-- 312_p1136_dialer_zones — P1136 (Brayden, Dec 8): the Dialer says which time zones can be called and dials whoever's
-- window closes first. "On the corner of the dial page, it just says like the time zones and what times are allowed to
-- call them... and then your best time."
--
-- 1. call_window_close(rule, at): when the state's calling window shuts today (the earliest close across its zones).
-- 2. dialer_claim_next: same rules as 307 (only people callable right now), now ordered by whose window closes first,
--    so east goes first while the east is open and the west is called last in the evening. Then fewest tries, oldest.
-- 3. my_dialer_hours(): the calling rules per state (the page converts them to the agent's own time) and, for the
--    agent's own waiting people, when the next one can be called and in which state, for "No one on your list can be
--    called right now. Eastern opens at 8:00 AM."
-- No table changes.

create or replace function public.call_window_close(r public.state_call_rules, p_at timestamptz)
returns timestamptz language plpgsql stable set search_path = public as $$
declare z text; day date; e time; c timestamptz; best timestamptz;
begin
  foreach z in array r.tz loop
    day := (p_at at time zone z)::date;
    e := case when extract(dow from day) = 0 and r.sun_end is not null then r.sun_end else r.call_end end;
    c := (day + e) at time zone z;
    if best is null or c < best then best := c; end if;
  end loop;
  return best;
end;
$$;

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
   order by (select call_window_close(r, now()) from state_call_rules r where r.state = c.state),
            c.dial_tries, coalesce(c.dial_last_at, c.created_at), c.created_at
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

-- The page's numbers. Rules are not secret (the hours the law allows); the next-open time is only over the caller's own
-- waiting people: someone already tried today waits for tomorrow's window in their time zone (tries on different days).
create or replace function public.my_dialer_hours() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); st dialer_settings; nxt timestamptz; nst text; waiting int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into st from dialer_settings where id;
  with w as (
    select c.state, c.dial_last_at, r as rule
      from reactivation_contacts c join reactivation_lists l on l.id = c.list_id join state_call_rules r on r.state = c.state
     where l.agent_id = me and l.status = 'working' and l.mode in ('dialer', 'both')
       and c.status in ('queued', 'texting', 'link_sent', 'no_answer') and c.spoken_at is null and c.dial_tries < coalesce(st.max_tries, 3)
       and not sms_blocked(c.phone)
  ), t as (
    select state, call_window_next(rule, case
             when dial_last_at is not null and (dial_last_at at time zone (rule).tz[1])::date >= (now() at time zone (rule).tz[1])::date
             then (((now() at time zone (rule).tz[1])::date + 1)::timestamp at time zone (rule).tz[1])
             else now() end) at_
      from w
  )
  select (select count(*) from w), t.at_, t.state into waiting, nxt, nst from t where t.at_ is not null order by t.at_ limit 1;
  if waiting is null then
    select count(*) into waiting from reactivation_contacts c join reactivation_lists l on l.id = c.list_id
     where l.agent_id = me and l.status = 'working' and l.mode in ('dialer', 'both')
       and c.status in ('queued', 'texting', 'link_sent', 'no_answer') and c.spoken_at is null and c.dial_tries < coalesce(st.max_tries, 3)
       and not sms_blocked(c.phone);
  end if;
  return jsonb_build_object(
    'rules', coalesce((select jsonb_agg(jsonb_build_object('state', r.state, 'tz', to_jsonb(r.tz),
               'start', to_char(r.call_start, 'HH24:MI'), 'end', to_char(r.call_end, 'HH24:MI'),
               'sun_start', to_char(r.sun_start, 'HH24:MI'), 'sun_end', to_char(r.sun_end, 'HH24:MI')) order by r.state)
             from state_call_rules r), '[]'::jsonb),
    'waiting', coalesce(waiting, 0),
    'next_open', nxt,
    'next_state', nst);
end;
$$;
revoke all on function public.my_dialer_hours() from public, anon;
grant execute on function public.my_dialer_hours() to authenticated;
revoke all on function public.call_window_close(public.state_call_rules, timestamptz) from public, anon, authenticated;
