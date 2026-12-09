-- 314_p1137_two_lines — P1137: the Dialer rings 2 leads at once (about 120+ dials an hour instead of 60-80).
--
-- Brayden (Dec 9): "start with 2 lines."
--
-- How it runs (edge: _shared/dialer.ts fillLines, dialer-voice, dialer-call):
--   Lines at once (admin, Leads › Your own leads › Dialer): 1 or 2, default 2 for every agent; 3 shows but is locked.
--   Agents never see or change it. The Dialer keeps that many leads ringing (same rules as before: each lead's own
--   calling hours from P1136, whoever's window shuts first, answering-machine detection). A line that ends with no
--   person (machine, no answer, busy) is refilled at once while nobody is on the line with the agent.
--   First human wins: the first lead a person answers joins the agent's room; every other line still ringing is
--   cancelled before it's answered (Twilio Status=canceled only touches calls not yet answered). A cancelled lead
--   gets that try back (tries and "last dialed" go back to what they were), so it can be dialed again.
--   Both answer at the same moment: the second person hears "Sorry we missed you, this is Kinward Protection. Please
--   call us back at 469-896-8416." and the call ends; the lead is marked Callback needed (dial_outcome
--   'callback_needed'), stays in the campaign (its try is given back, but it isn't dialed again the same day), and
--   the call counts as an abandon.
--   Abandon rate per agent per day (Central) = abandons / (people connected + abandons). Over 3%
--   (dialer_settings.abandon_max_pct) their Dialer drops to 1 line for the rest of that day by itself, and admins
--   get a note. The next day it's back to the admin setting.
--   Billing is unchanged: hours are the time the Dialer is on (dialer_usage_minutes), not lines × time.
--
-- NOT APPLIED until Brayden says yes.

begin;

-- ── Settings ─────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.dialer_settings alter column lines_at_once set default 2;
alter table public.dialer_settings add column if not exists abandon_max_pct numeric(4,1) not null default 3.0
  check (abandon_max_pct between 0.5 and 10);
update public.dialer_settings set lines_at_once = 2, updated_at = now() where id and lines_at_once = 1;

-- The safety drop: the Central day the agent's Dialer went to 1 line, and the rate that did it.
alter table public.dialer_subscriptions
  add column if not exists lines_dropped_on  date,
  add column if not exists lines_dropped_pct numeric(5,1);

-- ── Calls: abandoned, and what to give back when a line is cancelled ─────────────────────────────────────────────
alter table public.dialer_calls drop constraint if exists dialer_calls_status_check;
alter table public.dialer_calls add constraint dialer_calls_status_check
  check (status in ('dialing', 'connected', 'completed', 'machine', 'no_answer', 'busy', 'failed', 'canceled', 'abandoned'));
alter table public.dialer_calls
  add column if not exists prev_dial_last_at timestamptz,    -- the lead's dial_last_at before this try
  add column if not exists abandoned_at      timestamptz;
create index if not exists dialer_calls_abandon_idx on public.dialer_calls (agent_id, abandoned_at) where abandoned_at is not null;

alter table public.reactivation_contacts drop constraint if exists reactivation_contacts_dial_outcome_check;
alter table public.reactivation_contacts add constraint reactivation_contacts_dial_outcome_check
  check (dial_outcome in ('no_answer', 'follow_up', 'not_interested', 'sold', 'machine', 'busy', 'failed', 'no_pickup', 'callback_needed'));

-- Admin note when an agent's Dialer drops to 1 line.
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort)
select 'dialer_abandons', array['admin'], 'An agent''s Dialer dropped to 1 line (abandons over 3%)', false, null, true, true,
       false, true, coalesce((select max(sort) from public.notification_types), 0) + 1
 where not exists (select 1 from public.notification_types where type = 'dialer_abandons');

-- ── Helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────
-- The Dialer's day (Central, the billing clock) and when it started.
create or replace function public.dialer_day(p_at timestamptz default now()) returns date
language sql stable set search_path = public as $$ select (p_at at time zone 'America/Chicago')::date $$;
create or replace function public.dialer_day_start(p_at timestamptz default now()) returns timestamptz
language sql stable set search_path = public as $$ select (dialer_day(p_at)::timestamp) at time zone 'America/Chicago' $$;
revoke all on function public.dialer_day(timestamptz) from public, anon, authenticated;
revoke all on function public.dialer_day_start(timestamptz) from public, anon, authenticated;

-- Lines an agent's Dialer uses right now: the admin setting (3 is locked: at most 2), or 1 on a day it dropped.
create or replace function public.dialer_lines_for(p_agent uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when (select lines_dropped_on from dialer_subscriptions where agent_id = p_agent) = dialer_day() then 1
              else least(2, greatest(1, coalesce((select lines_at_once from dialer_settings where id), 1))) end
$$;
revoke all on function public.dialer_lines_for(uuid) from public, anon, authenticated;
grant execute on function public.dialer_lines_for(uuid) to service_role;

-- People who picked up and abandons since p_since: { connects, abandons, pct }.
create or replace function public.dialer_abandons_for(p_agent uuid, p_since timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('connects', x.c, 'abandons', x.a,
           'pct', case when x.c + x.a > 0 then round(x.a * 100.0 / (x.c + x.a), 1) else 0 end)
    from (select count(*) filter (where connected_at is not null) c, count(*) filter (where abandoned_at is not null) a
            from dialer_calls where agent_id = p_agent and created_at >= p_since) x
$$;
revoke all on function public.dialer_abandons_for(uuid, timestamptz) from public, anon, authenticated;

-- ── The next person to dial: up to the agent's lines at once ─────────────────────────────────────────────────────
-- Same as 312 (who's callable, whose window shuts first) except: busy only while someone is on the line with the agent
-- (or waiting for their tap) or every line is already ringing. Saves the lead's last-dialed time so a cancelled line
-- can give the try back.
create or replace function public.dialer_claim_next(p_session uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s dialer_sessions; st dialer_settings; rc reactivation_contacts; cid uuid; waiting int; ringing int;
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
  insert into dialer_calls (session_id, agent_id, contact_id, list_id, lead_id, phone, from_number, prev_dial_last_at)
  values (p_session, s.agent_id, rc.id, rc.list_id, rc.lead_id, rc.phone, s.from_number, rc.dial_last_at)
  returning id into cid;
  update reactivation_contacts set dial_tries = dial_tries + 1, dial_last_at = now(), last_called_at = now(), updated_at = now() where id = rc.id;
  insert into call_attempts (phone, lead_id) values (rc.phone, rc.lead_id);
  return jsonb_build_object('ok', true, 'call_id', cid, 'phone', rc.phone, 'from', s.from_number, 'ring_secs', st.ring_secs);
end;
$$;
revoke all on function public.dialer_claim_next(uuid) from public, anon, authenticated;
grant execute on function public.dialer_claim_next(uuid) to service_role;

-- ── A person answered ────────────────────────────────────────────────────────────────────────────────────────────
-- The session row is locked first, so two lines answered at the same moment are decided one after the other.
-- First one: connected (as in 307) and the other ringing lines come back to be cancelled. Any later one while the
-- agent is on a call: an abandon (Callback needed), and the agent may drop to 1 line for the day.
create or replace function public.dialer_human(p_call uuid, p_answered_by text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare c dialer_calls; s dialer_sessions; lid uuid; notice text; agent_name text; others jsonb; ab jsonb; st dialer_settings; sid uuid;
begin
  select session_id into sid from dialer_calls where id = p_call;
  if sid is null then return jsonb_build_object('ok', false); end if;
  select * into s from dialer_sessions where id = sid for update;
  select * into c from dialer_calls where id = p_call for update;
  agent_name := coalesce(nullif(split_part(btrim((select full_name from profiles where id = c.agent_id)), ' ', 1), ''), 'your agent');
  if s.status not in ('live', 'paused') or c.status <> 'dialing' then
    update dialer_calls set status = 'canceled', answered_by = left(p_answered_by, 40), ended_at = now() where id = p_call and status = 'dialing';
    return jsonb_build_object('ok', false, 'agent', agent_name);
  end if;

  if exists (select 1 from dialer_calls where session_id = sid and id <> p_call and (status = 'connected' or (status = 'completed' and outcome is null))) then
    update dialer_calls set status = 'abandoned', abandoned_at = now(), ended_at = now(), answered_by = left(p_answered_by, 40) where id = p_call;
    -- Stays in the campaign: the try is given back, but not dialed again today (dial_last_at stays now).
    update reactivation_contacts set dial_outcome = 'callback_needed', last_outcome = 'callback_needed',
           dial_tries = greatest(0, dial_tries - 1), updated_at = now()
     where id = c.contact_id;
    select * into st from dialer_settings where id;
    ab := dialer_abandons_for(c.agent_id, dialer_day_start());
    if (ab->>'pct')::numeric > st.abandon_max_pct and dialer_lines_for(c.agent_id) > 1 then
      update dialer_subscriptions set lines_dropped_on = dialer_day(), lines_dropped_pct = (ab->>'pct')::numeric, updated_at = now()
       where agent_id = c.agent_id;
      perform route_notify_admins('dialer_abandons', 'A Dialer dropped to 1 line',
        coalesce(nullif(btrim((select full_name from profiles where id = c.agent_id)), ''), 'An agent') || '''s abandon rate is '
          || to_char((ab->>'pct')::numeric, 'FM990.0') || '% today (' || (ab->>'abandons') || ' of ' || ((ab->>'connects')::int + (ab->>'abandons')::int)
          || ' pickups, limit ' || to_char(st.abandon_max_pct, 'FM990.0') || '%). Their Dialer is on 1 line for the rest of today.',
        '/admin/leads', 'dialer_drop:' || c.agent_id::text || ':' || dialer_day()::text);
      ab := ab || jsonb_build_object('dropped', true);
    end if;
    return jsonb_build_object('ok', false, 'abandon', true, 'agent', agent_name, 'abandons', ab);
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
  -- The other lines still ringing: dialer-voice cancels them (only calls not yet answered are touched).
  select coalesce(jsonb_agg(call_sid), '[]'::jsonb) into others
    from dialer_calls where session_id = sid and id <> p_call and status = 'dialing' and call_sid is not null;
  return jsonb_build_object('ok', true, 'conference', 'dialer-' || c.session_id, 'lead_id', lid, 'notice', notice, 'agent', agent_name,
                            'cancel_sids', others);
end;
$$;
revoke all on function public.dialer_human(uuid, text) from public, anon, authenticated;
grant execute on function public.dialer_human(uuid, text) to service_role;

-- ── A lead's leg ended ───────────────────────────────────────────────────────────────────────────────────────────
-- As in 307, plus: a line we cancelled before it was answered gives the lead its try back.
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
    if st = 'canceled' then
      update reactivation_contacts set dial_tries = greatest(0, dial_tries - 1), dial_last_at = c.prev_dial_last_at,
             last_outcome = 'canceled', updated_at = now()
       where id = c.contact_id;
    else
      update reactivation_contacts set dial_outcome = case st when 'machine' then 'machine' when 'busy' then 'busy' when 'failed' then 'failed' else 'no_pickup' end,
             last_outcome = st, voicemail_left = false, updated_at = now()
       where id = c.contact_id;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'session_id', c.session_id, 'session_status', s.status, 'connected', false);
end;
$$;
revoke all on function public.dialer_call_done(uuid, text, text, int) from public, anon, authenticated;
grant execute on function public.dialer_call_done(uuid, text, text, int) to service_role;

-- ── The agent's Dialer screen ────────────────────────────────────────────────────────────────────────────────────
-- As in 307, except: the card is the person on the line (or waiting for the tap) first; with several ringing it names
-- nobody and says how many ring ('ringing'). Lines at once is no longer sent to agents.
create or replace function public.my_dialer() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); st dialer_settings; sub dialer_subscriptions; s dialer_sessions; c dialer_calls; rc reactivation_contacts;
        rl reactivation_lists; used int := 0; pr jsonb; card jsonb := null; ready int; ringing int := 0;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into st from dialer_settings where id;
  select * into sub from dialer_subscriptions where agent_id = me;
  pr := dialer_price_for(me);
  if sub.agent_id is not null then used := dialer_usage_minutes(me, sub.period_start, sub.period_end); end if;
  select * into s from dialer_sessions where agent_id = me and status <> 'ended' order by created_at desc limit 1;
  if s.id is not null then
    select count(*) into ringing from dialer_calls where session_id = s.id and status = 'dialing';
    select * into c from dialer_calls where session_id = s.id
       and (status in ('dialing', 'connected') or (status = 'completed' and outcome is null))
     order by (status = 'dialing'), created_at desc limit 1;
    if c.id is not null then
      select * into rc from reactivation_contacts where id = c.contact_id;
      select * into rl from reactivation_lists where id = c.list_id;
      card := jsonb_build_object('call_id', c.id, 'status', c.status, 'connected_at', c.connected_at, 'lead_id', c.lead_id,
        'ringing', ringing,
        'name', case when c.status = 'dialing' and ringing > 1 then null else nullif(btrim(coalesce(rc.first_name, '') || ' ' || coalesce(rc.last_name, '')), '') end,
        'phone', case when c.status <> 'dialing' then rc.phone end, 'state', case when c.status = 'dialing' and ringing > 1 then null else rc.state end,
        'age', case when c.status = 'dialing' and ringing > 1 then null else rc.age end,
        'mortgage_cents', case when c.status = 'dialing' and ringing > 1 then null else rc.mortgage_cents end,
        'lead_type', rl.lead_type, 'lead_date', case when c.status = 'dialing' and ringing > 1 then null else rc.lead_date end,
        'source', case when c.status = 'dialing' and ringing > 1 then null else rc.source end, 'campaign', rl.name, 'tries', rc.dial_tries,
        'texts', case when c.status = 'dialing' then '[]'::jsonb else coalesce((select jsonb_agg(t order by t->>'at') from (
            select jsonb_build_object('at', o.sent_at, 'from', 'us', 'body', o.body) t from sms_outbox o where o.contact_id = rc.id and o.status = 'sent'
            union all
            select jsonb_build_object('at', r.created_at, 'from', 'them', 'body', r.body) from reactivation_replies r where r.contact_id = rc.id) q), '[]'::jsonb) end);
    end if;
  end if;
  select count(*) into ready from reactivation_contacts x join reactivation_lists l on l.id = x.list_id
   where l.agent_id = me and l.status = 'working' and l.mode in ('dialer', 'both') and dialer_can_call(x, st.max_tries);
  return jsonb_build_object(
    'live', coalesce((select dialer_live from recovery_config limit 1), false),
    'settings', jsonb_build_object('max_tries', st.max_tries),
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

-- ── Admin: Leads › Your own leads › Dialer ───────────────────────────────────────────────────────────────────────
-- Adds each agent's lines today (1 when they dropped), and abandons today and over 30 days.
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
        'minutes', dialer_usage_minutes(d.agent_id, d.period_start, d.period_end), 'included', d.included_minutes,
        'lines', dialer_lines_for(d.agent_id), 'dropped', d.lines_dropped_on = dialer_day(),
        'today', dialer_abandons_for(d.agent_id, dialer_day_start()),
        'month', dialer_abandons_for(d.agent_id, now() - interval '30 days')) order by p.full_name)
       from dialer_subscriptions d join profiles p on p.id = d.agent_id where d.status <> 'ended'), '[]'::jsonb));
end;
$$;
revoke all on function public.admin_dialer() from public, anon;
grant execute on function public.admin_dialer() to authenticated;

create or replace function public.admin_dialer_save(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare lines int := (p->>'lines_at_once')::int;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if lines is not null and lines not in (1, 2) then raise exception '3 lines at once is coming later' using hint = 'coming_later'; end if;
  update dialer_settings set
    lines_at_once          = coalesce(lines, lines_at_once),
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

commit;
