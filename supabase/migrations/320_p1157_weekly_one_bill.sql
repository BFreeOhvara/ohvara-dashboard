-- 320 — P1157 (Brayden + Nate, Dec 12): fewer things to pay for.
--
--   1. Dialer + Text campaign is ONE weekly plan: $149 public / $129 agency / $109 our team (Saint Imperial). The bill day
--      is the day they start it; every 7 days it renews. 25 dialer hours and 2,000 texts a week, reset each bill day, no
--      roll-over. Over 25 hours: $5 an hour; over 2,000 texts: $10 per started 1,000. Extra time and texts go on the next
--      weekly charge (one charge: the new week + last week's extra). Texting (old-lead campaigns) needs the plan; while
--      sms_live is off only the dialer half works. Uploading leads is part of the plan.
--      It stays on dialer_subscriptions / lead_spend_charges kinds dialer_month + dialer_overage (names kept so the
--      team-pays trigger, charge router and Stripe descriptor need no change); every word says "week".
--   2. No more per-appointment / hot-lead charge for uploaded leads: reactivation_bill marks a delivery 'waived'
--      (included in the plan) and does what a paid one did (lead shows, hot-lead alert, booked notice), with no $ words.
--   3. ONE monthly bill: Fresh leads + Servicing (+ extra 100s) were already one plan_month charge. Now:
--        - adding something while a monthly bill runs charges only the days left to the bill date today (prorated), then
--          it's part of the one bill. The first monthly thing they buy sets the bill date.
--        - the agency Team fee joins the owner's bill: started while their plan runs → prorated to their bill date;
--          a plan bought while the team runs → prorated to the team's date. On the shared day one plan_month charge
--          carries the plan + team fee (team_fee_cents); agency_tick leaves that day to billing_plan_month_run.
--        - turning something off: unchanged (stays on until the next bill date, then drops; no refunds or credits).
--   4. Prices: Fresh leads / setup / Servicing are already right per tier (295, 298, 308). Our team's Servicing is $399
--      flat (no extra-100 blocks): agent_team_settings.servicing_step_cents = 0.
--   5. Admin: admin_dialer shows and saves the three weekly prices + texts; admin_agent_bills gives each agent's weekly
--      and monthly totals for Admin › Agents.
--
-- NOT APPLIED until Brayden says yes. Tests: supabase/tests/p1157_weekly_one_bill.sql (PGlite).

begin;

-- ── 1. Weekly plan: settings and the subscription row ─────────────────────────────────────────────────────────────
alter table public.dialer_settings
  add column if not exists texts_included int not null default 2000 check (texts_included >= 0),
  add column if not exists text_block int not null default 1000 check (text_block > 0),
  add column if not exists text_block_cents int not null default 1000 check (text_block_cents >= 0);
update public.dialer_settings set public_cents = 14900, team_cents = 10900, included_minutes = 1500, overage_cents_per_hour = 500,
       texts_included = 2000, text_block = 1000, text_block_cents = 1000, updated_at = now() where id;
update public.agency_settings set dialer_cents = 12900, updated_at = now() where id;
update public.agent_team_settings set servicing_step_cents = 0, updated_at = now() where id;
-- The defaults follow (the portal's price mirrors are checked against them).
alter table public.dialer_settings alter column public_cents set default 14900;
alter table public.dialer_settings alter column team_cents set default 10900;
alter table public.agency_settings alter column dialer_cents set default 12900;
alter table public.agent_team_settings alter column servicing_step_cents set default 0;

alter table public.dialer_subscriptions
  add column if not exists texts_included int,
  add column if not exists text_block int,
  add column if not exists text_block_cents int,
  add column if not exists warned_t80 date,
  add column if not exists warned_t100 date;

-- The plan's price for this agent (their team's tier) and what a week includes.
create or replace function public.dialer_price_for(p_agent uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('team', x.k is not null, 'agency', x.k = 'agency',
           'cents', case x.k when 'agency' then (select dialer_cents from agency_settings where id) when 'house' then s.team_cents else s.public_cents end,
           'included_minutes', s.included_minutes, 'overage_cents_per_hour', s.overage_cents_per_hour,
           'texts_included', s.texts_included, 'text_block', s.text_block, 'text_block_cents', s.text_block_cents, 'period_days', 7)
    from dialer_settings s, lateral (select agent_team_kind(p_agent) k) x where s.id
$$;
revoke all on function public.dialer_price_for(uuid) from public, anon, authenticated;

-- Old-lead texts we sent for the agent in [from, to) (Chicago days). Only sent ones count.
create or replace function public.dialer_texts_used(p_agent uuid, p_from date, p_to date) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from sms_outbox o
   where o.agent_id = p_agent and o.status = 'sent' and o.purpose like 'rx\_%'
     and o.sent_at >= (p_from::timestamp at time zone 'America/Chicago') and o.sent_at < (p_to::timestamp at time zone 'America/Chicago')
$$;
revoke all on function public.dialer_texts_used(uuid, date, date) from public, anon, authenticated;

-- Is the weekly plan on (texts and campaigns run only then)?
create or replace function public.dialer_plan_on(p_agent uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from dialer_subscriptions where agent_id = p_agent and status in ('active', 'canceling'))
$$;
revoke all on function public.dialer_plan_on(uuid) from public, anon;
grant execute on function public.dialer_plan_on(uuid) to service_role;

-- Last week's extra (hours + texts) in cents, with words.
create or replace function public.dialer_week_extra(sub public.dialer_subscriptions) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare used int := dialer_usage_minutes(sub.agent_id, sub.period_start, sub.period_end); texts int := dialer_texts_used(sub.agent_id, sub.period_start, sub.period_end);
        over_min int; over_t int; blocks int; h int := 0; t int := 0; w text[] := '{}';
begin
  over_min := greatest(0, used - coalesce(sub.included_minutes, 0));
  if over_min > 0 and coalesce(sub.overage_cents_per_hour, 0) > 0 then
    h := ceil(over_min * sub.overage_cents_per_hour / 60.0)::int;
    w := w || (over_min || ' extra min $' || to_char(h / 100.0, 'FM999,990.00'));
  end if;
  over_t := greatest(0, texts - coalesce(sub.texts_included, 2000));
  if over_t > 0 and coalesce(sub.text_block_cents, 0) > 0 then
    blocks := ceil(over_t / coalesce(nullif(sub.text_block, 0), 1000)::numeric)::int;
    t := blocks * sub.text_block_cents;
    w := w || (to_char(over_t, 'FM999,999,990') || ' extra texts $' || to_char(t / 100.0, 'FM999,990.00'));
  end if;
  return jsonb_build_object('minutes', used, 'texts', texts, 'hours_cents', h, 'texts_cents', t, 'cents', h + t, 'words', array_to_string(w, ', '));
end; $$;
revoke all on function public.dialer_week_extra(public.dialer_subscriptions) from public, anon, authenticated;

create or replace function public.dialer_week_note(p_from date, p_to date, pr jsonb) returns text
language sql immutable set search_path = public as $$
  select 'Dialer + Text campaign, ' || to_char(p_from, 'Mon FMDD') || ' to ' || to_char(p_to, 'Mon FMDD') || ' · '
         || trim(to_char((pr->>'included_minutes')::int / 60.0, 'FM9990.9'), '.') || ' hours + '
         || to_char(coalesce((pr->>'texts_included')::int, 2000), 'FM999,990') || ' texts'
$$;
revoke all on function public.dialer_week_note(date, date, jsonb) from public, anon, authenticated;

-- Start (or restart) the weekly plan for an agent: the row, and this week's charge. Returns the charge id (or null).
create or replace function public.dialer_begin(p_agent uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare pr jsonb := dialer_price_for(p_agent); d date := billing_today(); e date := billing_today() + 7; ch uuid;
begin
  insert into dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, texts_included, text_block,
                                    text_block_cents, period_start, period_end, started_at, cancel_at, ended_at, warned_80, warned_100,
                                    warned_t80, warned_t100)
  values (p_agent, 'active', (pr->>'cents')::int, (pr->>'included_minutes')::int, (pr->>'overage_cents_per_hour')::int,
          (pr->>'texts_included')::int, (pr->>'text_block')::int, (pr->>'text_block_cents')::int, d, e, now(), null, null, null, null, null, null)
  on conflict (agent_id) do update set status = 'active', price_cents = excluded.price_cents, included_minutes = excluded.included_minutes,
    overage_cents_per_hour = excluded.overage_cents_per_hour, texts_included = excluded.texts_included, text_block = excluded.text_block,
    text_block_cents = excluded.text_block_cents, period_start = d, period_end = e, started_at = now(), cancel_at = null,
    ended_at = null, warned_80 = null, warned_100 = null, warned_t80 = null, warned_t100 = null, updated_at = now();
  if (pr->>'cents')::int > 0 then
    insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note, bill_from, bill_to)
    values (p_agent, billing_week_of(d), 'dialer_month', (pr->>'cents')::int, 'dialer_month:' || p_agent || ':' || d,
            left(dialer_week_note(d, e, pr), 300), d, e)
    on conflict (key) do nothing returning id into ch;
  end if;
  return ch;
end; $$;
revoke all on function public.dialer_begin(uuid) from public, anon, authenticated;

create or replace function public.dialer_start_for(p_agent uuid) returns text
language plpgsql security definer set search_path = public as $$
declare sub dialer_subscriptions;
begin
  select * into sub from dialer_subscriptions where agent_id = p_agent for update;
  if sub.agent_id is not null and sub.status in ('active', 'past_due') then return 'had'; end if;
  if sub.agent_id is not null and sub.status = 'canceling' then
    update dialer_subscriptions set status = 'active', cancel_at = null, updated_at = now() where agent_id = p_agent;
    return 'kept';
  end if;
  perform dialer_begin(p_agent);
  return 'started';
end; $$;
revoke all on function public.dialer_start_for(uuid) from public, anon, authenticated;

create or replace function public.dialer_subscribe() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); sub dialer_subscriptions; pr jsonb; ch uuid;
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
  if agency_covers(me, 'dialer') is null and (select card_on_file_at from agent_billing_plans where agent_id = me) is null and not reactivation_card_ok(me) then
    raise exception 'Add a card in Billing first' using hint = 'no_card';
  end if;
  pr := dialer_price_for(me);
  ch := dialer_begin(me);
  if ch is not null then
    begin
      perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', me));
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('status', 'active', 'charge_id', ch, 'price_cents', (pr->>'cents')::int, 'period_end', billing_today() + 7);
end; $$;
revoke all on function public.dialer_subscribe() from public, anon;
grant execute on function public.dialer_subscribe() to authenticated;

-- What starting it costs, in words the screen shows ("Today: $149. Then $149 every Tuesday.").
create or replace function public.dialer_quote() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); pr jsonb; d date := billing_today(); covered boolean;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  pr := dialer_price_for(me);
  covered := agency_covers(me, 'dialer') is not null;
  return pr || jsonb_build_object('today_cents', case when covered then 0 else (pr->>'cents')::int end, 'then_cents', (pr->>'cents')::int,
    'weekday', trim(to_char(d, 'FMDay')), 'starts', d, 'renews', d + 7, 'team_pays', covered);
end; $$;
revoke all on function public.dialer_quote() from public, anon;
grant execute on function public.dialer_quote() to authenticated;

-- A decline on the weekly plan: past due (the banner reads it), told in words.
create or replace function public.dialer_charge_result(p_id uuid, p_status text, p_pi text, p_failure text) returns jsonb
language plpgsql security definer set search_path = public as $$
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
      'Your Dialer + Text campaign charge of $' || to_char(c.amount_cents / 100.0, 'FM999,990.00') || ' was declined. Update your card in Billing to keep dialing and texting.',
      '/billing', true, 'dialer_charge_failed:' || c.id || ':' || (c.attempts + 1));
  elsif p_status = 'paid' and c.kind = 'dialer_month' then
    update dialer_subscriptions set status = 'active', updated_at = now() where agent_id = c.agent_id and status = 'past_due';
  end if;
  return jsonb_build_object('status', p_status);
end; $$;
revoke all on function public.dialer_charge_result(uuid, text, text, text) from public, anon, authenticated;

-- The tick (every 5 min): stale sessions, hour + text alerts, the weekly renewal (new week + last week's extra, one charge).
create or replace function public.dialer_tick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare d date := billing_today(); sub dialer_subscriptions; used int; texts int; pct numeric; tpct numeric; amt int; ended int := 0; warned int := 0;
        rolled int := 0; agents uuid[] := '{}'; a uuid; ne date; pr jsonb; x jsonb; note text;
begin
  update dialer_sessions set status = 'ended', ended_at = now(), end_reason = case when status = 'dial_wait' then 'dial_late' else 'no_answer_agent' end
   where (status = 'dial_wait' and dial_by < now() - interval '30 seconds')
      or (status = 'ringing_agent' and created_at < now() - interval '3 minutes');
  get diagnostics ended = row_count;
  update dialer_sessions set status = 'ended', ended_at = now(), end_reason = 'too_long'
   where status in ('live', 'paused') and live_at < now() - interval '8 hours';
  update dialer_calls set status = 'no_answer', ended_at = now() where status = 'dialing' and created_at < now() - interval '5 minutes';

  for sub in select * from dialer_subscriptions where status in ('active', 'canceling', 'past_due') for update loop
    used := dialer_usage_minutes(sub.agent_id, sub.period_start, sub.period_end);
    pct := case when sub.included_minutes > 0 then used * 100.0 / sub.included_minutes else 0 end;
    if pct >= 100 and sub.warned_100 is distinct from sub.period_start then
      perform notify(sub.agent_id, 'dialer_usage', 'You''ve used all ' || round(sub.included_minutes / 60.0) || ' Dialer hours this week',
        'Extra time is $' || to_char(sub.overage_cents_per_hour / 100.0, 'FM990.00') || ' an hour, added to your next weekly charge. Your hours reset on '
          || to_char(sub.period_end, 'Mon FMDD') || '.', '/dialer', false, 'dialer_100:' || sub.agent_id || ':' || sub.period_start);
      update dialer_subscriptions set warned_100 = sub.period_start, warned_80 = sub.period_start where agent_id = sub.agent_id;
      warned := warned + 1;
    elsif pct >= 80 and sub.warned_80 is distinct from sub.period_start then
      perform notify(sub.agent_id, 'dialer_usage', '80% of your Dialer hours used',
        round(used / 60.0, 1) || ' of ' || round(sub.included_minutes / 60.0) || ' hours used this week. Extra time is $'
          || to_char(sub.overage_cents_per_hour / 100.0, 'FM990.00') || ' an hour.', '/dialer', false, 'dialer_80:' || sub.agent_id || ':' || sub.period_start);
      update dialer_subscriptions set warned_80 = sub.period_start where agent_id = sub.agent_id;
      warned := warned + 1;
    end if;
    texts := dialer_texts_used(sub.agent_id, sub.period_start, sub.period_end);
    tpct := case when coalesce(sub.texts_included, 0) > 0 then texts * 100.0 / sub.texts_included else 0 end;
    if tpct >= 100 and sub.warned_t100 is distinct from sub.period_start then
      perform notify(sub.agent_id, 'dialer_usage', 'You''ve used all ' || to_char(sub.texts_included, 'FM999,990') || ' texts this week',
        'Extra texts are $' || to_char(coalesce(sub.text_block_cents, 1000) / 100.0, 'FM990.00') || ' per ' || to_char(coalesce(sub.text_block, 1000), 'FM999,990')
          || ', added to your next weekly charge. Your texts reset on ' || to_char(sub.period_end, 'Mon FMDD') || '.',
        '/leads', false, 'dialer_t100:' || sub.agent_id || ':' || sub.period_start);
      update dialer_subscriptions set warned_t100 = sub.period_start, warned_t80 = sub.period_start where agent_id = sub.agent_id;
      warned := warned + 1;
    elsif tpct >= 80 and sub.warned_t80 is distinct from sub.period_start then
      perform notify(sub.agent_id, 'dialer_usage', '80% of your texts used',
        to_char(texts, 'FM999,990') || ' of ' || to_char(sub.texts_included, 'FM999,990') || ' texts sent this week. Extra texts are $'
          || to_char(coalesce(sub.text_block_cents, 1000) / 100.0, 'FM990.00') || ' per ' || to_char(coalesce(sub.text_block, 1000), 'FM999,990') || '.',
        '/leads', false, 'dialer_t80:' || sub.agent_id || ':' || sub.period_start);
      update dialer_subscriptions set warned_t80 = sub.period_start where agent_id = sub.agent_id;
      warned := warned + 1;
    end if;

    continue when sub.period_end > d;
    x := dialer_week_extra(sub);
    if sub.status = 'canceling' or sub.status = 'past_due' and sub.period_end < d - 7 then
      -- Ending: last week's extra on its own, then it's off.
      if (x->>'cents')::int > 0 then
        insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note, bill_from, bill_to)
        values (sub.agent_id, billing_week_of(d), 'dialer_overage', (x->>'cents')::int, 'dialer_overage:' || sub.agent_id || ':' || sub.period_start,
                left('Dialer + Text campaign extra, ' || to_char(sub.period_start, 'Mon FMDD') || ' to ' || to_char(sub.period_end, 'Mon FMDD') || ': ' || (x->>'words'), 300),
                sub.period_start, sub.period_end)
        on conflict (key) do nothing;
        agents := agents || sub.agent_id;
      end if;
      update dialer_subscriptions set status = 'ended', ended_at = now(), updated_at = now() where agent_id = sub.agent_id;
      update reactivation_lists set mode = 'texts', updated_at = now() where agent_id = sub.agent_id and mode <> 'texts';
      update dialer_sessions set status = 'ended', ended_at = now(), end_reason = 'dialer_ended' where agent_id = sub.agent_id and status <> 'ended';
    elsif sub.status = 'active' then
      ne := sub.period_end + 7;
      pr := dialer_price_for(sub.agent_id);
      update dialer_subscriptions set period_start = sub.period_end, period_end = ne, price_cents = (pr->>'cents')::int,
             included_minutes = (pr->>'included_minutes')::int, overage_cents_per_hour = (pr->>'overage_cents_per_hour')::int,
             texts_included = (pr->>'texts_included')::int, text_block = (pr->>'text_block')::int, text_block_cents = (pr->>'text_block_cents')::int,
             updated_at = now()
       where agent_id = sub.agent_id;
      amt := (pr->>'cents')::int + (x->>'cents')::int;
      if amt > 0 then
        note := dialer_week_note(sub.period_end, ne, pr) || case when (x->>'cents')::int > 0 then ' · last week: ' || (x->>'words') else '' end;
        insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note, bill_from, bill_to)
        values (sub.agent_id, billing_week_of(d), 'dialer_month', amt, 'dialer_month:' || sub.agent_id || ':' || sub.period_end, left(note, 300),
                sub.period_end, ne)
        on conflict (key) do nothing;
        agents := agents || sub.agent_id;
      end if;
      rolled := rolled + 1;
    end if;
  end loop;
  foreach a in array array(select distinct y from unnest(agents) y) loop
    begin
      perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', a));
    exception when others then null;
    end;
  end loop;
  return jsonb_build_object('sessions_ended', ended, 'warned', warned, 'renewed', rolled);
end; $$;
revoke all on function public.dialer_tick() from public, anon, authenticated;
grant execute on function public.dialer_tick() to service_role;

-- The agent's Dialer page / Billing: as 315, plus texts this week and whether texting is on yet.
create or replace function public.my_dialer() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); st dialer_settings; sub dialer_subscriptions; s dialer_sessions; c dialer_calls; rc reactivation_contacts;
        rl reactivation_lists; used int := 0; texts int := 0; pr jsonb; card jsonb := null; ready int; ringing int := 0;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into st from dialer_settings where id;
  select * into sub from dialer_subscriptions where agent_id = me;
  pr := dialer_price_for(me);
  if sub.agent_id is not null then
    used := dialer_usage_minutes(me, sub.period_start, sub.period_end);
    texts := dialer_texts_used(me, sub.period_start, sub.period_end);
  end if;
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
    'texting_live', coalesce((select sms_live from recovery_config limit 1), false),
    'settings', jsonb_build_object('max_tries', st.max_tries),
    'price', pr,
    'subscription', case when sub.agent_id is null then null else jsonb_build_object('status', sub.status, 'price_cents', sub.price_cents,
        'included_minutes', sub.included_minutes, 'overage_cents_per_hour', sub.overage_cents_per_hour, 'period_start', sub.period_start,
        'period_end', sub.period_end, 'cancel_at', sub.cancel_at, 'texts_included', coalesce(sub.texts_included, st.texts_included),
        'text_block', coalesce(sub.text_block, st.text_block), 'text_block_cents', coalesce(sub.text_block_cents, st.text_block_cents),
        'weekday', trim(to_char(sub.period_end, 'FMDay'))) end,
    'usage', jsonb_build_object('minutes', used, 'included', coalesce(sub.included_minutes, st.included_minutes),
        'pct', case when coalesce(sub.included_minutes, 0) > 0 then round(used * 100.0 / sub.included_minutes) else 0 end),
    'texts', jsonb_build_object('sent', texts, 'included', coalesce(sub.texts_included, st.texts_included),
        'pct', case when coalesce(sub.texts_included, 0) > 0 then round(texts * 100.0 / sub.texts_included) else 0 end),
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

-- Admin › Dialer settings: the three weekly prices (public, agency, our team) and what a week includes.
create or replace function public.admin_dialer() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare st dialer_settings;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into st from dialer_settings where id;
  return jsonb_build_object('settings', (to_jsonb(st) - 'id') || jsonb_build_object('agency_cents', (select dialer_cents from agency_settings where id)),
    'live', coalesce((select dialer_live from recovery_config limit 1), false),
    'agents', coalesce((select jsonb_agg(jsonb_build_object('agent_id', d.agent_id, 'name', p.full_name, 'status', d.status,
        'price_cents', d.price_cents, 'period_end', d.period_end,
        'minutes', dialer_usage_minutes(d.agent_id, d.period_start, d.period_end), 'included', d.included_minutes,
        'texts', dialer_texts_used(d.agent_id, d.period_start, d.period_end), 'texts_included', d.texts_included,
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
    texts_included         = coalesce((p->>'texts_included')::int, texts_included),
    text_block_cents       = coalesce((p->>'text_block_cents')::int, text_block_cents),
    updated_at = now()
   where id;
  if p ? 'agency_cents' then
    update agency_settings set dialer_cents = (p->>'agency_cents')::int, updated_at = now() where id;
  end if;
  return admin_dialer();
end;
$$;
revoke all on function public.admin_dialer_save(jsonb) from public, anon;
grant execute on function public.admin_dialer_save(jsonb) to authenticated;

-- Texts go out only while the weekly plan is on (as 307, plus dialer_plan_on in each loop).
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
              and dialer_plan_on(rc.agent_id)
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
              and rc.link_due_at <= now() and coalesce(rc.txt_state, '') <> 'dnc' and rc.spoken_at is null and dialer_plan_on(rc.agent_id)
            limit 200 for update skip locked loop
    perform sms_enqueue(r.phone, r.state, r.agent_id, r.id, 1, 'rx_link', reactivation_text_body(r.id, 'link'), now(), 'rx:' || r.id || ':link');
    update reactivation_contacts set link_sent_at = now(), updated_at = now() where id = r.id;
    links := links + 1;
  end loop;
  for r in select rc.* from reactivation_contacts rc where rc.status = 'not_now' and rc.txt_state = 'paused' and rc.checkin_at <= now()
              and rc.spoken_at is null and dialer_plan_on(rc.agent_id)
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

-- A campaign starts only with the weekly plan on (the $1 card check in lead-spend still runs before this).
create or replace function public.reactivation_start_list(p_list uuid, p_agent uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare rl reactivation_lists; lim jsonb; need_scrub boolean; n_dnc int := 0;
begin
  select * into rl from reactivation_lists where id = p_list for update;
  if rl.id is null or rl.agent_id is distinct from p_agent then raise exception 'No such list' using errcode = '42501'; end if;
  if rl.status <> 'draft' or rl.model <> 'per_delivered' then raise exception 'This list has already started' using hint = 'already_paid'; end if;
  if not reactivation_card_ok(p_agent) then raise exception 'Check your card first' using hint = 'no_card'; end if;
  if not dialer_plan_on(p_agent) then raise exception 'Start Dialer + Text campaign first' using hint = 'no_weekly'; end if;
  lim := reactivation_limits(p_agent);
  if rl.callable > (lim ->> 'room')::int then
    raise exception 'You can have up to % people in your campaigns at once.', lim ->> 'max_callable' using hint = 'over_limit';
  end if;
  need_scrub := coalesce((select scrub_required from reactivation_settings where id), false);
  if need_scrub then
    update reactivation_lists set status = 'waiting_scrub', paid_at = now(), updated_at = now() where id = p_list;
    update reactivation_contacts set status = 'waiting_scrub', updated_at = now() where list_id = p_list and status <> 'removed';
  else
    update reactivation_contacts set status = 'removed', removed_reason = 'dnc', next_at = null, updated_at = now()
     where list_id = p_list and status <> 'removed' and sms_blocked(phone);
    get diagnostics n_dnc = row_count;
    update reactivation_lists set status = 'working', paid_at = now(), started_at = now(), callable = callable - n_dnc,
           removed = case when n_dnc > 0 then jsonb_set(coalesce(removed, '{}'::jsonb), '{dnc}', to_jsonb(coalesce((removed ->> 'dnc')::int, 0) + n_dnc))
                          else removed end,
           updated_at = now()
     where id = p_list;
    update reactivation_contacts set status = 'queued', next_at = now(), updated_at = now() where list_id = p_list and status <> 'removed';
  end if;
  return jsonb_build_object('status', case when need_scrub then 'waiting_scrub' else 'working' end, 'dnc_removed', n_dnc);
end;
$$;
revoke all on function public.reactivation_start_list(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reactivation_start_list(uuid, uuid) to service_role;

-- The new-agent ramp (300 people until 3 paid appointments) protected unpaid per-appointment bills; with the plan paid
-- up front it's off for anyone on the plan. Delivered ('waived') counts like paid did.
create or replace function public.reactivation_limits(p_agent uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s reactivation_settings; paid int; active int; calls int; is_new boolean;
begin
  select * into s from reactivation_settings where id;
  select count(*) into paid from reactivation_deliveries where agent_id = p_agent and status in ('paid', 'waived');
  select coalesce(sum(callable), 0) into active from reactivation_lists
   where agent_id = p_agent and status in ('waiting_scrub', 'working', 'paused');
  select count(*) into calls from ai_calls where agent_id = p_agent and reactivation_contact_id is not null
     and created_at >= ((now() at time zone 'America/Chicago')::date)::timestamp at time zone 'America/Chicago';
  is_new := paid < s.new_until_paid and not dialer_plan_on(p_agent);
  return jsonb_build_object('is_new', is_new, 'paid', paid, 'until_paid', s.new_until_paid, 'active', active,
    'max_callable', case when is_new then s.new_max_callable else s.max_callable end,
    'room', greatest(0, case when is_new then s.new_max_callable - active else s.max_callable - active end),
    'daily_calls', case when is_new then s.new_daily_calls else s.daily_calls end, 'calls_today', calls);
end;
$$;
revoke execute on function public.reactivation_limits(uuid) from public, anon, authenticated;

-- ── 2. No per-appointment charge: a delivery is included in the plan ──────────────────────────────────────────────
create or replace function public.reactivation_bill(p_delivery uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare d reactivation_deliveries; l leads; what text;
begin
  select * into d from reactivation_deliveries where id = p_delivery for update;
  if d.id is null or d.status <> 'pending' or d.bill_after > now() then return null; end if;
  update reactivation_deliveries set status = 'waived', amount_cents = 0, paid_at = now(), failure = null, updated_at = now() where id = d.id;
  update leads set reactivated_at = coalesce(reactivated_at, now()), delivered_at = coalesce(delivered_at, now())
   where id = d.lead_id returning * into l;
  what := case d.kind when 'booked' then 'appointment booked' when 'hot_lead' then 'hot lead' else 'live call' end;
  insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
  values (d.lead_id, d.agent_id, 'note', 'Reactivated: ' || what || '. Included in your plan.',
          jsonb_build_object('reactivation', true, 'delivery', d.id), 'Our team', 'team');
  if d.kind = 'hot_lead' then
    perform reactivation_hot_alert(d.id);
  else
    perform notify(d.agent_id, case when d.kind = 'booked' then 'appointment_booked' else 'reactivation_delivered' end,
      case when d.kind = 'booked' then 'New appointment from your old leads' else 'Live call from your old leads' end,
      coalesce(nullif(l.contact_name, ''), 'Someone on your list') || case when d.kind = 'booked' then ' booked a call with you.' else ' was connected to you.' end,
      '/leads?lead=' || d.lead_id, false, 'reactivation_delivered:' || d.id, jsonb_build_object('lead_id', d.lead_id));
  end if;
  perform billing_log(d.agent_id, 'reactivation_delivered', null, jsonb_build_object('delivery', d.id, 'cents', 0, 'kind', d.kind), 'Included in the plan');
  return null;
end;
$$;
revoke all on function public.reactivation_bill(uuid) from public, anon, authenticated;
grant execute on function public.reactivation_bill(uuid) to service_role;

-- Anything still waiting to be charged per appointment is let go (never charged).
update public.lead_spend_charges set status = 'cancelled', note = left(coalesce(note, '') || ' · per-appointment charge removed (P1157)', 300), updated_at = now()
 where kind = 'reactivation_delivery' and status in ('due', 'failed');
update public.reactivation_deliveries set status = 'waived', amount_cents = 0, failure = null, updated_at = now()
 where status in ('pending', 'failed');

-- ── 3. One monthly bill ──────────────────────────────────────────────────────────────────────────────────────────
alter table public.lead_spend_charges add column if not exists team_fee_cents int check (team_fee_cents >= 0);
alter table public.lead_spend_charges drop constraint if exists lead_spend_charges_month_check;
alter table public.lead_spend_charges add constraint lead_spend_charges_month_check
  check (kind <> 'plan_month' or (plan_cents is not null and bill_from is not null and bill_to is not null
         and amount_cents = plan_cents + coalesce(extra_cents, 0) + coalesce(team_fee_cents, 0)));

-- The agency an agent owns and is paying for (on, or past due / ending but not over).
create or replace function public.billing_team_led(p_agent uuid) returns public.agent_teams
language sql stable security definer set search_path = public as $$
  select * from agent_teams where leader_id = p_agent and kind = 'agency' and status in ('active', 'past_due', 'canceling')
   order by created_at desc limit 1
$$;
revoke all on function public.billing_team_led(uuid) from public, anon, authenticated;

-- A monthly product plan that bills (the same rules billing_plan_month_run uses), as of p_day.
create or replace function public.billing_month_running(p_agent uuid, p_day date default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from agent_billing_plans pl join profiles p on p.id = pl.agent_id
   where pl.agent_id = p_agent and pl.plan = 'paid' and pl.setup_paid_at is not null and pl.paid_start is not null
     and pl.paid_start <= coalesce(p_day, billing_today())
     and ('leads' = any(pl.picked) or 'servicing' = any(pl.picked))
     and p.role = 'agent' and coalesce(p.is_active, true) and not p.is_demo and not coalesce(p.billing_exempt, false)
     and coalesce(p.billing_status, 'none') not in ('canceled', 'lapsed', 'exempt'))
$$;
revoke all on function public.billing_month_running(uuid, date) from public, anon, authenticated;

-- The agent's monthly bill day, if anything monthly runs: their plan's cycle, else their agency's. null = nothing yet
-- (the first monthly thing they buy sets it). { start, next, days, left, from: 'plan' | 'team' }.
create or replace function public.billing_month_anchor(p_agent uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date := billing_today(); bm jsonb; t agent_teams;
begin
  if billing_month_running(p_agent) then
    bm := billing_bill_month(p_agent);
    return bm || jsonb_build_object('from', 'plan');
  end if;
  t := billing_team_led(p_agent);
  if t.id is not null and t.period_start is not null and t.period_end > today then
    return jsonb_build_object('start', t.period_start, 'next', t.period_end, 'days', t.period_end - t.period_start,
                              'left', t.period_end - today, 'from', 'team');
  end if;
  return null;
end; $$;
revoke all on function public.billing_month_anchor(uuid) from public, anon, authenticated;

-- The one monthly bill as it stands: plan + extra clients + the team fee.
create or replace function public.billing_month_total(p_agent uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare m jsonb; n int := 0; t agent_teams;
begin
  if billing_month_running(p_agent) then
    m := agent_membership_due(p_agent);
    n := coalesce((m->>'plan_cents')::int, 0) + coalesce((m->>'extra_clients_cents')::int, 0);
    -- Removing something: from the next bill it's not there.
    if (m->'products_next') is not null and jsonb_typeof(m->'products_next') = 'array' then
      if not (m->'products_next') ? 'leads' then n := n - coalesce((m->>'lead_plan_cents')::int, 0); end if;
      if not (m->'products_next') ? 'servicing' then n := n - coalesce((m->>'servicing_cents')::int, 0) - coalesce((m->>'extra_clients_cents')::int, 0); end if;
    end if;
  end if;
  t := billing_team_led(p_agent);
  if t.id is not null and t.status in ('active', 'past_due') then n := n + coalesce(t.plan_cents, 0); end if;
  return greatest(0, n);
end; $$;
revoke all on function public.billing_month_total(uuid) from public, anon, authenticated;

-- Days left of the bill month, as a share of the price.
create or replace function public.billing_prorate(p_cents int, a jsonb) returns int
language sql immutable set search_path = public as $$
  select case when a is null or coalesce((a->>'days')::int, 0) <= 0 then p_cents
              else round(p_cents * least((a->>'left')::int, (a->>'days')::int)::numeric / (a->>'days')::int)::int end
$$;
revoke all on function public.billing_prorate(int, jsonb) from public, anon, authenticated;

-- Adding Fresh leads or Servicing (as 295's quote), now prorated to the bill day when a monthly bill already runs.
create or replace function public.billing_product_quote(p_product text, p_tier text default null, p_daily_cents int default null, p_agent uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := coalesce(p_agent, auth.uid()); pl agent_billing_plans; book jsonb; bm jsonb; running boolean; monthly int;
        plan int; setup int; sq jsonb; label text; tier text; from_svc boolean := false; svc int; today date := billing_today();
        nxt date; a jsonb; frm date; then_c int;
begin
  if me is null or (p_agent is not null and auth.uid() is not null and p_agent <> auth.uid() and not is_admin()) then
    raise exception 'Not your account' using errcode = '42501';
  end if;
  if p_product not in ('leads', 'servicing', 'reactivation') then raise exception 'Pick a product' using errcode = '22023', hint = 'bad_product'; end if;
  select * into pl from agent_billing_plans where agent_id = me;
  if pl.agent_id is null or (pl.signed_up_at is null and pl.setup_paid_at is null) then
    raise exception 'Sign up first' using errcode = 'P0001', hint = 'not_signed_up';
  end if;
  if p_product = any(pl.picked) then
    if pl.picked_next is not null and not (p_product = any(pl.picked_next)) then
      raise exception 'It''s set to end on %. Keep it instead.', to_char(pl.picked_next_from, 'Mon FMDD') using errcode = 'P0001', hint = 'pending_removal';
    end if;
    raise exception 'You already have it' using errcode = 'P0001', hint = 'already_have';
  end if;
  if p_product = 'reactivation' then
    return jsonb_build_object('product', 'reactivation', 'label', 'Reactivation', 'setup_cents', 0, 'plan_cents', 0, 'monthly_cents', 0,
      'days', '[]'::jsonb, 'spend_cents', 0, 'fee_cents', 0, 'fee_rate', 0, 'total_cents', 0, 'prorated', false, 'upgrade', false);
  end if;
  book := billing_book_for(me);
  if p_product = 'servicing' and 'leads' = any(pl.picked) and book->>'included_added_clients' is not null then
    raise exception 'Servicing is included in your lead plan' using errcode = 'P0001', hint = 'included';
  end if;
  running := pl.paid_start is not null and pl.paid_start <= today and ('leads' = any(pl.picked) or 'servicing' = any(pl.picked));
  if p_product = 'servicing' then
    monthly := (book->>'servicing_only_cents')::int; label := 'Servicing'; tier := 'servicing';
    setup := case when pl.setup_paid_at is null then coalesce((book->'setup'->>'fee_cents')::int, 0) else 0 end;
    sq := jsonb_build_object('days', '[]'::jsonb, 'spend_cents', 0, 'fee_cents', 0, 'fee_rate', 0, 'daily_cents', 0);
  else
    sq := billing_signup_quote_p933(p_tier, p_daily_cents, me);
    monthly := (sq->>'plan_cents')::int; label := sq->>'label'; tier := sq->>'tier';
    setup := case when pl.leads_setup_at is null and (book->>'included_added_clients' is not null or pl.setup_paid_at is null)
                  then coalesce((book->'setup'->>'fee_cents')::int, 0) else 0 end;
    from_svc := running and 'servicing' = any(pl.picked) and book->>'included_added_clients' is not null;
  end if;
  svc := (book->>'servicing_only_cents')::int;
  a := billing_month_anchor(me);
  if from_svc then
    bm := billing_bill_month(me);
    plan := greatest(0, monthly - svc);
    nxt := (bm->>'next')::date; frm := (bm->>'start')::date; a := null;
  elsif a is not null then
    -- P1157: part of the one monthly bill: the days left to the bill day today, then the whole price on the bill day.
    plan := billing_prorate(monthly, a);
    nxt := (a->>'next')::date;
    frm := case when a->>'from' = 'team' then (a->>'start')::date else today end;
  else
    plan := monthly;
    nxt := (today + interval '1 month')::date; frm := today;
  end if;
  then_c := billing_month_total(me) + monthly + case when from_svc then -svc else 0 end;
  return jsonb_build_object('product', p_product, 'tier', tier, 'label', label, 'monthly_cents', monthly, 'plan_cents', plan,
    'prorated', a is not null and plan <> monthly, 'upgrade', from_svc, 'from_label', case when from_svc then 'Servicing' end,
    'from_cents', case when from_svc then svc end,
    'days_left', case when a is not null then least((a->>'left')::int, (a->>'days')::int) end,
    'days_in_month', case when a is not null then least(31, greatest(28, (a->>'days')::int)) end,
    'anchor_from', a->>'from',
    'bill_from', frm::text, 'bill_to', nxt::text,
    'setup_cents', setup, 'days', sq->'days', 'daily_cents', (sq->>'daily_cents')::int, 'spend_cents', (sq->>'spend_cents')::int,
    'fee_cents', (sq->>'fee_cents')::int, 'fee_rate', (sq->>'fee_rate')::numeric,
    'total_cents', setup + plan + (sq->>'spend_cents')::int + (sq->>'fee_cents')::int,
    'then_cents', then_c, 'bill_day', extract(day from nxt)::int);
end; $$;
revoke all on function public.billing_product_quote(text, text, int, uuid) from public, anon;
grant execute on function public.billing_product_quote(text, text, int, uuid) to authenticated, service_role;

-- As 295's billing_product_add; a prorated charge carries days_left (so the paid handler keeps the bill day), and a
-- plan bought while only the agency runs takes the agency's day (paid_start = the team's period start).
create or replace function public.billing_product_add(p_product text, p_tier text default null, p_daily_cents int default null, p_agent uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := coalesce(p_agent, auth.uid()); p record; pl agent_billing_plans; q jsonb; open_c lead_spend_charges; n int; ch uuid;
        missing text[];
begin
  if me is null or (p_agent is not null and auth.uid() is not null and p_agent <> auth.uid() and not is_admin()) then
    raise exception 'Not your account' using errcode = '42501';
  end if;
  select role, is_demo, billing_exempt into p from profiles where id = me;
  if p.role is distinct from 'agent' then raise exception 'Only agents are billed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('billing_product:' || me, 0));
  q := billing_product_quote(p_product, p_tier, p_daily_cents, me);
  select * into pl from agent_billing_plans where agent_id = me;
  if p_product = 'reactivation' then
    update agent_billing_plans set picked = picked || '{reactivation}'::text[], updated_at = now() where agent_id = me;
    perform billing_log(me, 'product_add', jsonb_build_object('products', pl.picked), jsonb_build_object('products', pl.picked || '{reactivation}'::text[]), 'Added Reactivation');
    return q || jsonb_build_object('status', 'added');
  end if;
  if p.is_demo then raise exception 'Test accounts are never charged' using hint = 'test_account'; end if;
  if p.billing_exempt then raise exception 'Your account isn''t billed' using hint = 'comped'; end if;
  if pl.card_on_file_at is null then raise exception 'Add a card first' using hint = 'no_card'; end if;
  if p_product = 'leads' then
    missing := signup_details_missing(me);
    if cardinality(coalesce(missing, '{}')) > 0 then
      raise exception 'Finish your details first' using errcode = 'P0001', hint = 'details_missing';
    end if;
  end if;
  select * into open_c from lead_spend_charges where agent_id = me and kind = 'product_add' and p_product = any(products)
     and status in ('due', 'processing') limit 1;
  if found then return jsonb_build_object('charge_id', open_c.id, 'total_cents', open_c.amount_cents, 'status', open_c.status, 'existing', true); end if;
  update lead_spend_charges set status = 'cancelled', note = left(coalesce(note, '') || ' · replaced', 300), updated_at = now()
   where agent_id = me and kind = 'product_add' and p_product = any(products) and status = 'failed';
  -- Only the agency runs: the plan joins its bill day (the paid handler keeps paid_start when set; a stale one from an
  -- old plan would pull the wrong day, so clear it — nothing monthly of theirs runs, so nothing reads it).
  if q->>'anchor_from' = 'team' then
    update agent_billing_plans set paid_start = null, updated_at = now() where agent_id = me;
  end if;
  select count(*) into n from lead_spend_charges where agent_id = me and kind = 'product_add';
  insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note, for_day, spend_cents, fee_cents, fee_rate,
                                  setup_cents, plan_cents, servicing_cents, tier_from, tier_to, bill_from, bill_to,
                                  plan_daily_cents, products, days_left, days_in_month)
  values (me, billing_week_of(billing_today()), 'product_add', (q->>'total_cents')::int, 'product_add:' || me || ':' || (n + 1),
          left('Added ' || (q->>'label') || case when p_product = 'leads' then ' plan' else '' end
               || case when (q->>'setup_cents')::int > 0 then ' · setup $' || to_char((q->>'setup_cents')::int / 100.0, 'FM999,990.00') else '' end
               || case when (q->>'upgrade')::boolean then ' · the difference from Servicing $'
                       when (q->>'days_left') is not null then ' · ' || to_char(billing_today(), 'Mon FMDD') || ' to ' || to_char((q->>'bill_to')::date, 'Mon FMDD') || ' $'
                       else ' · first month $' end
               || to_char((q->>'plan_cents')::int / 100.0, 'FM999,990.00')
               || case when (q->>'spend_cents')::int > 0
                       then ' · first ' || jsonb_array_length(q->'days') || ' days: $' || to_char((q->>'spend_cents')::int / 100.0, 'FM999,990.00')
                            || ' to your ads · $' || to_char((q->>'fee_cents')::int / 100.0, 'FM999,990.00') || ' booking desk' else '' end, 300),
          case when (q->>'spend_cents')::int > 0 then billing_today() + 1 end, nullif((q->>'spend_cents')::int, 0), nullif((q->>'fee_cents')::int, 0),
          (q->>'fee_rate')::numeric, (q->>'setup_cents')::int, (q->>'plan_cents')::int,
          case when p_product = 'servicing' then (q->>'plan_cents')::int end,
          case when (q->>'upgrade')::boolean then 'servicing' end, q->>'tier', (q->>'bill_from')::date, (q->>'bill_to')::date,
          nullif((q->>'daily_cents')::int, 0), array[p_product], (q->>'days_left')::int, (q->>'days_in_month')::int)
  returning id into ch;
  perform billing_log(me, 'product_add_charge', null, q, 'Adding ' || (q->>'label'));
  return q || jsonb_build_object('charge_id', ch, 'status', 'due');
end; $$;
revoke all on function public.billing_product_add(text, text, int, uuid) from public, anon, authenticated;
grant execute on function public.billing_product_add(text, text, int, uuid) to service_role;

-- First sign-up (as 268) when the agent already runs an agency: the plan part is prorated to the team's bill day and
-- the plan takes that day. Otherwise unchanged.
alter function public.billing_signup_quote(text, int, uuid, text[]) rename to billing_signup_quote_p1116;
alter function public.billing_signup_start(text, int, uuid, text[]) rename to billing_signup_start_p1116;
revoke all on function public.billing_signup_quote_p1116(text, int, uuid, text[]) from public, anon, authenticated;
revoke all on function public.billing_signup_start_p1116(text, int, uuid, text[]) from public, anon, authenticated;

create or replace function public.billing_signup_quote(p_tier text, p_daily_cents int, p_agent uuid default null, p_products text[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := coalesce(p_agent, auth.uid()); q jsonb := billing_signup_quote_p1116(p_tier, p_daily_cents, p_agent, p_products); a jsonb; pc int; np int;
begin
  pc := coalesce((q->>'plan_cents')::int, 0);
  a := billing_month_anchor(me);
  if pc <= 0 or a is null or a->>'from' <> 'team' then
    return q || jsonb_build_object('then_cents', coalesce(billing_month_total(me), 0) + pc, 'bill_to', (billing_today() + interval '1 month')::date::text);
  end if;
  np := billing_prorate(pc, a);
  return q || jsonb_build_object('plan_cents', np, 'total_cents', (q->>'total_cents')::int - pc + np, 'prorated', true,
    'days_left', (a->>'left')::int, 'days_in_month', least(31, greatest(28, (a->>'days')::int)), 'bill_to', a->>'next',
    'then_cents', billing_month_total(me) + pc);
end; $$;
revoke all on function public.billing_signup_quote(text, int, uuid, text[]) from public, anon;
grant execute on function public.billing_signup_quote(text, int, uuid, text[]) to authenticated, service_role;

create or replace function public.billing_signup_start(p_tier text, p_daily_cents int, p_agent uuid default null, p_products text[] default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := coalesce(p_agent, auth.uid()); a jsonb := billing_month_anchor(coalesce(p_agent, auth.uid())); r jsonb; c lead_spend_charges; np int;
begin
  r := billing_signup_start_p1116(p_tier, p_daily_cents, p_agent, p_products);
  if a is null or a->>'from' <> 'team' or r->>'charge_id' is null then return r; end if;
  select * into c from lead_spend_charges where id = (r->>'charge_id')::uuid and status = 'due' and kind = 'signup' for update;
  if c.id is null or coalesce(c.plan_cents, 0) <= 0 then return r; end if;
  np := billing_prorate(c.plan_cents, a);
  update lead_spend_charges set plan_cents = np, amount_cents = amount_cents - c.plan_cents + np,
         bill_from = (a->>'start')::date, bill_to = (a->>'next')::date, days_left = (a->>'left')::int,
         days_in_month = least(31, greatest(28, (a->>'days')::int)),
         note = left(coalesce(note, '') || ' · to ' || to_char((a->>'next')::date, 'Mon FMDD') || ' (your team''s bill day)', 300), updated_at = now()
   where id = c.id;
  return r || jsonb_build_object('plan_cents', np, 'total_cents', c.amount_cents - c.plan_cents + np, 'prorated', true, 'bill_to', a->>'next');
end; $$;
revoke all on function public.billing_signup_start(text, int, uuid, text[]) from public, anon, authenticated;
grant execute on function public.billing_signup_start(text, int, uuid, text[]) to service_role;

-- Starting an agency while a monthly plan runs: the Team fee for the days left to the bill day, then on the one bill.
create or replace function public.agency_start(p_name text, p_npn text, p_size text, p_agree boolean default false, p_agree_version text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); pr profiles; t agent_teams; nm text := btrim(coalesce(p_name, '')); v_npn text := regexp_replace(coalesce(p_npn, ''), '\D', '', 'g');
        a agency_settings; d date := billing_today(); e date; ch uuid; an jsonb; fee int;
begin
  select * into pr from profiles where id = me;
  if me is null or pr.role::text is distinct from 'agent' or not coalesce(pr.is_active, true) then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  if char_length(nm) not between 2 and 60 then raise exception 'Give your team a name (2 to 60 characters)' using errcode = '22023', hint = 'name'; end if;
  if v_npn !~ '^[0-9]{1,10}$' then raise exception 'Enter your NPN (numbers only)' using errcode = '22023', hint = 'npn'; end if;
  if p_size is null or p_size not in ('1-5', '6-15', '16-50', '50+') then raise exception 'Pick about how many agents' using errcode = '22023', hint = 'size'; end if;
  if not coalesce(p_agree, false) or coalesce(p_agree_version, '') <> 'p1132-v1' then
    raise exception 'Tick the agreement first' using errcode = '22023', hint = 'agree';
  end if;
  if agent_team_led_by(me) is not null then raise exception 'You already lead a team' using errcode = 'P0001', hint = 'leader'; end if;
  if agent_team_of(me) is not null then
    raise exception 'Leave your current team first' using errcode = 'P0001', hint = 'on_team';
  end if;
  if (select card_on_file_at from agent_billing_plans where agent_id = me) is null and not reactivation_card_ok(me) then
    raise exception 'Add a card in Billing first' using errcode = 'P0001', hint = 'no_card';
  end if;
  select * into a from agency_settings where id;
  select * into t from agent_teams where leader_id = me and kind = 'agency' order by created_at desc limit 1 for update;
  if t.id is not null and agency_is_on(t.status) then raise exception 'Your team is already on' using errcode = 'P0001', hint = 'on'; end if;
  if t.id is not null and t.status = 'removed' then raise exception 'Ohvara turned off your team. Contact support.' using errcode = 'P0001', hint = 'removed'; end if;
  if t.id is not null and t.status = 'paused' then raise exception 'Ohvara paused your team. Contact support.' using errcode = 'P0001', hint = 'paused'; end if;
  an := case when billing_month_running(me) then billing_month_anchor(me) end;
  e := coalesce((an->>'next')::date, (d + interval '1 month')::date);
  fee := billing_prorate(a.plan_cents, an);
  if t.id is null then
    insert into agent_teams (name, leader_id, created_by, kind, npn, size_hint, status, active, plan_cents)
    values (nm, me, me, 'agency', v_npn, p_size, 'pending', false, a.plan_cents) returning * into t;
  else
    update agent_teams set name = nm, npn = v_npn, size_hint = p_size, status = 'pending', active = false, plan_cents = a.plan_cents,
           ended_at = null, end_reason = null, grace_until = null
     where id = t.id returning * into t;
  end if;
  insert into agent_team_log (team_id, agent_id, what, by_id, detail) values (t.id, me, 'agency_start', me, jsonb_build_object('size', p_size));
  insert into agency_owner_agreements (team_id, owner_id, version, agreement_text) values (t.id, me, p_agree_version, 'I’m starting an agency on Ohvara. I’ll be charged the Agency plan fee now and every month until I cancel. I’m responsible for every charge I choose to pay for my agents, including for every agent on my team for anything I pay for “for the whole team”, and I’ll remove agents who leave. I confirm the NPN I gave is mine and that my agents are licensed for the states they work in.');
  select id into ch from lead_spend_charges where team_id = t.id and kind = 'agency_month' and status in ('due', 'processing', 'failed')
   order by created_at desc limit 1;
  if ch is not null then
    update lead_spend_charges set status = 'due', updated_at = now() where id = ch and status = 'failed';
  elsif fee > 0 then
    insert into lead_spend_charges (agent_id, team_id, week_start, kind, amount_cents, key, note, bill_from, bill_to)
    values (me, t.id, billing_week_of(d), 'agency_month', fee, 'agency_month:' || t.id || ':' || d || ':' || extract(epoch from now())::bigint,
            left('Ohvara Agency team fee, ' || nm || ', ' || to_char(d, 'Mon FMDD') || ' to ' || to_char(e, 'Mon FMDD')
                 || case when an is not null then ' (to your bill day)' else '' end, 300), d, e)
    returning id into ch;
  else
    perform agency_turn_on(t.id, d, e);
    return jsonb_build_object('team_id', t.id, 'status', 'active');
  end if;
  begin
    perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', me));
  exception when others then null;
  end;
  return jsonb_build_object('team_id', t.id, 'status', 'pending', 'charge_id', ch, 'price_cents', fee, 'monthly_cents', a.plan_cents, 'bill_to', e);
end; $$;
revoke all on function public.agency_start(text, text, text, boolean, text) from public, anon;
grant execute on function public.agency_start(text, text, text, boolean, text) to authenticated;

-- What starting an agency costs today and then (for the confirm words).
create or replace function public.agency_quote() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); a agency_settings; an jsonb; e date;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into a from agency_settings where id;
  an := case when billing_month_running(me) then billing_month_anchor(me) end;
  e := coalesce((an->>'next')::date, (billing_today() + interval '1 month')::date);
  return jsonb_build_object('today_cents', billing_prorate(a.plan_cents, an), 'monthly_cents', a.plan_cents,
    'then_cents', billing_month_total(me) + a.plan_cents, 'bill_to', e, 'bill_day', extract(day from e)::int, 'prorated', an is not null);
end; $$;
revoke all on function public.agency_quote() from public, anon;
grant execute on function public.agency_quote() to authenticated;

-- The day's one monthly bill: plan + extra clients + (for an agency owner whose team renews the same day) the team fee.
create or replace function public.billing_plan_month_run(p_day date default null) returns integer
language plpgsql security definer set search_path = public as $$
declare d date := coalesce(p_day, billing_today()); a record; bm jsonb; m jsonb; n int := 0; plan int; extra int; label text; t agent_teams;
        fee int; tid uuid;
begin
  for a in select pl.agent_id from agent_billing_plans pl join profiles p on p.id = pl.agent_id
            where pl.plan = 'paid' and pl.setup_paid_at is not null and pl.paid_start is not null and pl.paid_start < d
              and ('leads' = any(pl.picked) or 'servicing' = any(pl.picked))
              and p.role = 'agent' and coalesce(p.is_active, true) and not p.is_demo and not coalesce(p.billing_exempt, false)
              and coalesce(p.billing_status, 'none') not in ('canceled', 'lapsed', 'exempt') loop
    bm := billing_bill_month(a.agent_id);
    continue when (bm->>'start')::date <> d;
    continue when exists (select 1 from lead_spend_charges c where c.key = 'plan_month:' || a.agent_id || ':' || d);
    m := agent_membership_due(a.agent_id);
    plan := coalesce((m->>'plan_cents')::int, 0); extra := coalesce((m->>'extra_clients_cents')::int, 0);
    fee := 0; tid := null;
    t := billing_team_led(a.agent_id);
    if t.id is not null and t.status in ('active', 'past_due') and t.period_end = d then
      fee := coalesce((select plan_cents from agency_settings where id), t.plan_cents, 0);
      tid := t.id;
    end if;
    continue when plan + extra + fee <= 0;
    label := coalesce(m->'tier'->>'label', 'Plan') || case when (m->>'lead_plan_cents')::int > 0 and (m->>'servicing_cents')::int > 0 then ' + Servicing' else '' end;
    insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note, plan_cents, extra_cents, servicing_cents, products,
                                    tier_to, bill_from, bill_to, team_fee_cents)
    values (a.agent_id, billing_week_of(d), 'plan_month', plan + extra + fee, 'plan_month:' || a.agent_id || ':' || d,
            left(case when plan + extra > 0 then label || ' plan' else 'Monthly bill' end || ', ' || to_char(d, 'Mon FMDD') || ' to ' || to_char((bm->>'next')::date, 'Mon FMDD')
                 || case when extra > 0 then ' · extra clients $' || to_char(extra / 100.0, 'FM999,990.00') else '' end
                 || case when fee > 0 then ' · team fee $' || to_char(fee / 100.0, 'FM999,990.00') else '' end, 300),
            plan, extra, nullif((m->>'servicing_cents')::int, 0), array(select jsonb_array_elements_text(m->'products')),
            coalesce(m->'tier'->>'key', 'servicing'), d, (bm->>'next')::date, nullif(fee, 0))
    on conflict (key) do nothing;
    if found then
      n := n + 1;
      if tid is not null then
        update agent_teams set period_start = d, period_end = (bm->>'next')::date, plan_cents = fee where id = tid and period_end = d;
      end if;
    end if;
  end loop;
  return n;
end; $$;
revoke all on function public.billing_plan_month_run(date) from public, anon, authenticated;

-- The agency tick as 308/live, except a team whose owner's plan bills the same day: billing_plan_month_run renews it
-- on the one bill (it runs from billing_daily_sweep; until then the team just waits).
create or replace function public.agency_tick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare d date := billing_today(); a agency_settings; t agent_teams; ne date; renewed int := 0; ended int := 0; reminded int := 0;
        owners uuid[] := '{}'; o uuid; n int; lines jsonb; bm jsonb;
begin
  select * into a from agency_settings where id;
  for t in select * from agent_teams where kind = 'agency' and status in ('active', 'past_due', 'canceling') for update loop
    if t.status in ('past_due', 'canceling') and t.grace_until is not null and t.grace_until < now() then
      perform agency_end(t.id, 'unpaid', null); ended := ended + 1; continue;
    end if;
    if t.status = 'active' and t.period_end - d <= a.remind_days and t.period_end > d and t.reminded_for is distinct from t.period_end then
      select count(*) into n from agent_team_members where team_id = t.id;
      lines := agency_bill_lines(t.id);
      perform notify(t.leader_id, 'agency_notice', 'Your team bill on ' || to_char(t.period_end, 'Mon FMDD'),
        n || case when n = 1 then ' person' else ' people' end || ' on your team. Team fee $' || to_char(t.plan_cents / 100.0, 'FM999,990')
          || coalesce(' + team items about $' || to_char(nullif((lines->>'monthly_cents')::int, 0) / 100.0, 'FM999,990') || ' a month', '')
          || '. You''re billed for everyone on your team. Remove agents who leave.',
        '/agent/team?tab=billing', false, 'agency_remind:' || t.id || ':' || t.period_end, '{}'::jsonb);
      update agent_teams set reminded_for = t.period_end where id = t.id;
      reminded := reminded + 1;
    end if;
    continue when t.period_end is null or t.period_end > d;
    if t.status = 'canceling' then
      perform agency_end(t.id, 'canceled', null); ended := ended + 1; continue;
    end if;
    -- On the owner's one monthly bill: left to billing_plan_month_run (same day, same rules).
    if billing_month_running(t.leader_id, d - 1) then
      bm := billing_bill_month(t.leader_id);
      continue when (bm->>'start')::date = t.period_end and t.period_end = d;
    end if;
    ne := (t.period_end + interval '1 month')::date;
    update agent_teams set period_start = t.period_end, period_end = ne, plan_cents = a.plan_cents where id = t.id;
    if a.plan_cents > 0 then
      insert into lead_spend_charges (agent_id, team_id, week_start, kind, amount_cents, key, note, bill_from, bill_to)
      values (t.leader_id, t.id, billing_week_of(d), 'agency_month', a.plan_cents, 'agency_month:' || t.id || ':' || t.period_end,
              left('Ohvara Agency team fee, ' || t.name || ', ' || to_char(t.period_end, 'Mon FMDD') || ' to ' || to_char(ne, 'Mon FMDD'), 300),
              t.period_end, ne)
      on conflict (key) do nothing;
      owners := owners || t.leader_id;
    end if;
    renewed := renewed + 1;
  end loop;
  perform agency_sponsors_tick();
  foreach o in array array(select distinct x from unnest(owners) x) loop
    begin
      perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', o));
    exception when others then null;
    end;
  end loop;
  return jsonb_build_object('renewed', renewed, 'ended', ended, 'reminded', reminded);
end; $$;
revoke all on function public.agency_tick() from public, anon, authenticated;
grant execute on function public.agency_tick() to service_role;

-- Results: a monthly bill that carried the team fee also moves the team (paid → back on; declined → past due + grace).
create or replace function public.lead_spend_charge_result(p_id uuid, p_status text, p_pi text default null, p_failure text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c lead_spend_charges; r jsonb; t agent_teams;
begin
  select * into c from lead_spend_charges where id = p_id;
  if not found then raise exception 'no such charge'; end if;
  if c.kind = 'agency_month' then return agency_charge_result(p_id, p_status, p_pi, p_failure); end if;
  if c.kind = 'agency_sponsor' or (c.team_id is not null and c.kind <> 'agency_month') then
    return agency_sponsor_result(p_id, p_status, p_pi, p_failure);
  end if;
  if c.kind in ('dialer_month', 'dialer_overage') then return dialer_charge_result(p_id, p_status, p_pi, p_failure); end if;
  if c.kind <> 'reactivation_delivery' then
    r := lead_spend_charge_result_p955(p_id, p_status, p_pi, p_failure);
    if c.kind = 'plan_month' and coalesce(c.team_fee_cents, 0) > 0 and c.status not in ('paid', 'cancelled') then
      t := billing_team_led(c.agent_id);
      if t.id is not null then
        if p_status = 'paid' and t.status = 'past_due'
           and not exists (select 1 from lead_spend_charges x where x.team_id = t.id and x.status = 'failed')
           and not exists (select 1 from lead_spend_charges x where x.agent_id = c.agent_id and x.kind = 'plan_month' and x.status = 'failed' and x.id <> c.id) then
          update agent_teams set status = 'active', grace_until = null where id = t.id;
        elsif p_status = 'failed' then
          perform agency_past_due(t.id, c.amount_cents, 'Your monthly bill');
        end if;
      end if;
    end if;
    return r;
  end if;
  if p_status not in ('paid', 'processing', 'failed') then raise exception 'bad status'; end if;
  select * into c from lead_spend_charges where id = p_id for update;
  if c.status in ('paid', 'cancelled') then return jsonb_build_object('status', c.status, 'duplicate', true); end if;
  return reactivation_delivery_result(c, p_status, p_pi, p_failure);
end; $$;
revoke all on function public.lead_spend_charge_result(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.lead_spend_charge_result(uuid, text, text, text) to service_role;

-- The Billing page's two sections in one call: Weekly (the plan, hours and texts this week) and Monthly (each item, the
-- bill day and the total).
create or replace function public.my_bills() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); sub dialer_subscriptions; a jsonb; m jsonb; t agent_teams; items jsonb := '[]'::jsonb; running boolean;
        nx jsonb; ext jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into sub from dialer_subscriptions where agent_id = me and status <> 'ended';
  if sub.agent_id is not null then ext := dialer_week_extra(sub); end if;
  running := billing_month_running(me);
  a := billing_month_anchor(me);
  if running then
    m := agent_membership_due(me);
    nx := m->'products_next';
    if (m->>'lead_plan_cents')::int > 0 then
      items := items || jsonb_build_array(jsonb_build_object('key', 'leads', 'label', 'Fresh leads', 'cents', (m->>'lead_plan_cents')::int,
        'ending', nx is not null and jsonb_typeof(nx) = 'array' and not nx ? 'leads')); end if;
    if (m->>'servicing_cents')::int > 0 then
      items := items || jsonb_build_array(jsonb_build_object('key', 'servicing', 'label', 'Servicing', 'cents', (m->>'servicing_cents')::int,
        'ending', nx is not null and jsonb_typeof(nx) = 'array' and not nx ? 'servicing')); end if;
    if (m->>'extra_clients_cents')::int > 0 then
      items := items || jsonb_build_array(jsonb_build_object('key', 'extra', 'label', 'Extra clients', 'cents', (m->>'extra_clients_cents')::int,
        'ending', nx is not null and jsonb_typeof(nx) = 'array' and not nx ? 'servicing')); end if;
  end if;
  t := billing_team_led(me);
  if t.id is not null then
    items := items || jsonb_build_array(jsonb_build_object('key', 'team_fee', 'label', 'Team fee', 'cents', t.plan_cents, 'ending', t.status = 'canceling'));
  end if;
  return jsonb_build_object(
    'weekly', case when sub.agent_id is null then null else jsonb_build_object('status', sub.status, 'price_cents', sub.price_cents,
        'period_start', sub.period_start, 'period_end', sub.period_end, 'weekday', trim(to_char(sub.period_end, 'FMDay')),
        'minutes', (ext->>'minutes')::int, 'included_minutes', sub.included_minutes, 'overage_cents_per_hour', sub.overage_cents_per_hour,
        'texts', (ext->>'texts')::int, 'texts_included', sub.texts_included, 'text_block', sub.text_block, 'text_block_cents', sub.text_block_cents,
        'extra_cents', (ext->>'cents')::int, 'next_cents', case when sub.status = 'active' then sub.price_cents else 0 end + (ext->>'cents')::int,
        'team_pays', agency_covers(me, 'dialer') is not null, 'cancel_at', sub.cancel_at) end,
    'texting_live', coalesce((select sms_live from recovery_config limit 1), false),
    'monthly', jsonb_build_object('items', items, 'total_cents', billing_month_total(me), 'next', a->>'next', 'start', a->>'start',
        'bill_day', case when a is not null then extract(day from (a->>'next')::date)::int end));
end; $$;
revoke all on function public.my_bills() from public, anon;
grant execute on function public.my_bills() to authenticated;

-- Admin › Agents: each agent's weekly and monthly totals.
create or replace function public.admin_agent_bills() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('agent_id', p.id,
      'weekly_cents', case when d.status in ('active', 'past_due') then d.price_cents else 0 end,
      'weekly_status', d.status, 'weekly_next', d.period_end,
      'monthly_cents', billing_month_total(p.id), 'monthly_next', billing_month_anchor(p.id)->>'next'))
    from profiles p left join dialer_subscriptions d on d.agent_id = p.id and d.status <> 'ended'
   where p.role = 'agent'), '[]'::jsonb);
end; $$;
revoke all on function public.admin_agent_bills() from public, anon;
grant execute on function public.admin_agent_bills() to authenticated;

-- P1157: an appointment included in the plan ('waived') counts as delivered everywhere 'paid' did
-- (free rebook, the admin's per-account counts, the campaign card's Delivered count).
create or replace function public.reactivation_deliver(p_call uuid, p_kind text)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare c ai_calls; rc reactivation_contacts; s reactivation_settings; did uuid; free_ boolean;
begin
  select * into c from ai_calls where id = p_call;
  select * into rc from reactivation_contacts where id = c.reactivation_contact_id;
  if rc.id is null then return null; end if;
  s := reactivation_settings_for(rc.agent_id);
  if exists (select 1 from reactivation_deliveries where contact_id = rc.id and status in ('pending', 'charging', 'failed')) then
    return jsonb_build_object('status', 'already_owed');
  end if;
  free_ := exists (select 1 from reactivation_deliveries where contact_id = rc.id and status in ('paid', 'waived'));
  insert into reactivation_deliveries (contact_id, list_id, agent_id, lead_id, call_id, kind, status, amount_cents, bill_after)
  values (rc.id, rc.list_id, rc.agent_id, c.lead_id, c.id, p_kind, case when free_ then 'free_rebook' else 'pending' end,
          case when free_ then 0 else s.delivered_cents end,
          case when p_kind = 'transferred' then now() + make_interval(secs => s.transfer_min_secs) else now() end)
  returning id into did;
  if free_ then
    insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
    values (c.lead_id, rc.agent_id, 'note', 'Rebooked by our team. No charge (already delivered).', jsonb_build_object('reactivation', true, 'free_rebook', true), 'Our team', 'team');
    return jsonb_build_object('status', 'free_rebook', 'delivery_id', did);
  end if;
  if p_kind = 'booked' then perform reactivation_bill(did); end if;
  return jsonb_build_object('status', 'pending', 'delivery_id', did);
end;
$function$;

create or replace function public.admin_reactivation_view()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s reactivation_settings;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into s from reactivation_settings where id;
  return jsonb_build_object(
    'settings', jsonb_build_object('delivered_cents', s.delivered_cents, 'transfer_min_secs', s.transfer_min_secs,
                  'new_until_paid', s.new_until_paid, 'new_max_callable', s.new_max_callable, 'new_daily_calls', s.new_daily_calls,
                  'max_callable', s.max_callable, 'daily_calls', s.daily_calls, 'watch_calls', s.watch_calls,
                  'max_attempts', s.max_attempts, 'pause_stop_rate', s.pause_stop_rate, 'pause_min_reached', s.pause_min_reached,
                  'scrub_provider', s.scrub_provider, 'scrub_required', s.scrub_required, 'live', coalesce((select reactivation_live from recovery_config limit 1), false),
                  'numbers', (select count(*) from deedstone_numbers where active and pool = 'reactivation')),
    'lists', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status, 'agent_id', l.agent_id, 'model', l.model,
               'agent', (select full_name from profiles where id = l.agent_id), 'created_at', l.created_at, 'uploaded', l.uploaded,
               'removed', l.removed, 'callable', l.callable, 'amount_cents', l.amount_cents, 'refunded_cents', l.refunded_cents,
               'paused_at', l.paused_at, 'pause_reason', l.pause_reason, 'pause_kind', l.pause_kind, 'dupes', l.dupes,
               'progress', reactivation_progress(l.id),
               'delivered', (select count(*) from reactivation_deliveries d where d.list_id = l.id and d.status in ('paid', 'waived')),
               'charged_cents', (select coalesce(sum(d.amount_cents - d.refunded_cents), 0) from reactivation_deliveries d where d.list_id = l.id and d.status in ('paid', 'refunded')),
               'cost_cents', (select coalesce(sum(c.cost_cents), 0) from ai_calls c join reactivation_contacts rc on rc.id = c.reactivation_contact_id
                               where rc.list_id = l.id)) order by l.created_at desc)
               from reactivation_lists l where l.status <> 'cancelled'), '[]'::jsonb),
    -- Each account: calls and their AI cost vs paid deliveries. Many calls and nothing paid = watch (an admin to-do).
    'accounts', coalesce((select jsonb_agg(a order by (a ->> 'watch')::boolean desc, (a ->> 'calls')::int desc) from (
        select jsonb_build_object('agent_id', p.id, 'agent', p.full_name,
          'calls', (select count(*) from ai_calls c where c.agent_id = p.id and c.reactivation_contact_id is not null),
          'cost_cents', (select coalesce(sum(c.cost_cents), 0) from ai_calls c where c.agent_id = p.id and c.reactivation_contact_id is not null),
          'paid', (select count(*) from reactivation_deliveries d where d.agent_id = p.id and d.status in ('paid', 'waived')),
          'paid_cents', (select coalesce(sum(d.amount_cents - d.refunded_cents), 0) from reactivation_deliveries d where d.agent_id = p.id and d.status in ('paid', 'refunded')),
          'owed', (select count(*) from reactivation_deliveries d where d.agent_id = p.id and d.status = 'failed'),
          'free_rebooks', (select count(*) from reactivation_deliveries d where d.agent_id = p.id and d.status = 'free_rebook'),
          'dupes', (select coalesce(sum(l.dupes), 0) from reactivation_lists l where l.agent_id = p.id and l.status <> 'cancelled'),
          'card', (select jsonb_build_object('status', c.status, 'brand', c.brand, 'last4', c.last4, 'funding', c.funding, 'at', c.checked_at)
                     from reactivation_cards c where c.agent_id = p.id order by c.checked_at desc limit 1),
          'shared_card', exists (select 1 from reactivation_cards c where c.agent_id = p.id and c.status = 'shared'),
          'limits', reactivation_limits(p.id),
          'watch', (select count(*) from ai_calls c where c.agent_id = p.id and c.reactivation_contact_id is not null) >= s.watch_calls
                   and not exists (select 1 from reactivation_deliveries d where d.agent_id = p.id and d.status in ('paid', 'waived'))) as a
          from profiles p
         where exists (select 1 from reactivation_lists l where l.agent_id = p.id and l.status <> 'cancelled')
            or exists (select 1 from reactivation_cards c where c.agent_id = p.id)) x), '[]'::jsonb));
end;
$$;

create or replace function public.my_reactivation_lists()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status, 'created_at', l.created_at, 'model', l.model,
           'lead_type', l.lead_type, 'mode', l.mode, 'uploaded', l.uploaded, 'removed', l.removed, 'callable', l.callable, 'amount_cents', l.amount_cents,
           'price_cents_each', l.price_cents_each, 'refunded_cents', l.refunded_cents, 'paid_at', l.paid_at, 'started_at', l.started_at,
           'pause_kind', l.pause_kind, 'pause_reason', l.pause_reason, 'progress', reactivation_progress(l.id),
           'dialer', (select jsonb_build_object('dialed', count(*), 'connected', count(*) filter (where x.connected_at is not null)) from dialer_calls x where x.list_id = l.id),
           'merged_count', (select count(*) from reactivation_lists m where m.merged_into = l.id),
           'delivered', (select count(*) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status in ('paid', 'waived')),
           'charged_cents', (select coalesce(sum(d.amount_cents - d.refunded_cents), 0) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status in ('paid', 'refunded')),
           'owed', (select count(*) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status in ('failed', 'charging', 'pending')))
           order by l.created_at desc), '[]'::jsonb)
    from reactivation_lists l where l.agent_id = auth.uid() and l.status not in ('cancelled', 'merged')
$$;

-- P1157: the team page's lines. A team Dialer + Text campaign is weekly: shown a week, kept out of the monthly total.
-- Uploaded-lead appointments are no longer charged, so a team can't pay for them (old rows are hidden).
create or replace function public.agency_bill_lines(p_team uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a agency_settings; t agent_teams; s agency_sponsorships; lines jsonb := '[]'::jsonb; total int := 0; n int; unit int; amt int;
        who jsonb; used int; book jsonb; hs agent_team_settings;
begin
  select * into a from agency_settings where id;
  select * into t from agent_teams where id = p_team;
  book := agency_team_book(price_book(billing_today()));
  -- P1156: our own team's Team Leader pays our team prices (no team fee).
  if t.kind = 'house' then
    select * into hs from agent_team_settings where id;
    a.dialer_cents := (select team_cents from dialer_settings where id);
    a.leads_monthly_cents := hs.leads_monthly_cents; a.servicing_cents := hs.servicing_cents;
    a.delivered_cents := hs.delivered_cents; a.setup_fee_cents := hs.setup_fee_cents;
    a.servicing_base_clients := coalesce(hs.servicing_cap_clients, 1000000); a.servicing_step_cents := hs.servicing_step_cents;
    a.plan_cents := 0;
    book := agent_team_book(price_book(billing_today()));
  end if;
  for s in select * from agency_sponsorships where team_id = p_team and status <> 'ended' and product <> 'uploaded_appts'
            order by array_position(array['dialer', 'leads_monthly', 'servicing', 'uploaded_appts', 'leads_spend', 'leads_setup'], product), agent_id nulls first loop
    -- Who this covers right now: the roster (not the owner), or the one agent; monthly items only for agents who have them.
    select coalesce(jsonb_agg(jsonb_build_object('agent_id', m.agent_id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'),
             'cents', case s.product
               when 'dialer' then a.dialer_cents
               when 'leads_monthly' then a.leads_monthly_cents
               when 'servicing' then a.servicing_cents + billing_extra_clients_cents(book,
                   greatest(0, coalesce((billing_client_counts(m.agent_id)->>'total')::int, 0) - a.servicing_base_clients))
               else 0 end) order by p.full_name), '[]'::jsonb), count(*)
      into who, n
      from agent_team_members m join profiles p on p.id = m.agent_id
     where m.team_id = p_team and m.agent_id <> t.leader_id and (s.agent_id is null or m.agent_id = s.agent_id)
       and (s.product not in ('leads_monthly', 'servicing') or billing_has(m.agent_id, case when s.product = 'servicing' then 'servicing' else 'leads' end));
    unit := case s.product when 'dialer' then a.dialer_cents when 'leads_monthly' then a.leads_monthly_cents
                           when 'servicing' then a.servicing_cents when 'uploaded_appts' then a.delivered_cents
                           when 'leads_setup' then a.setup_fee_cents else null end;
    amt := case when s.product in ('dialer', 'leads_monthly', 'servicing')
                then coalesce((select sum((x->>'cents')::int) from jsonb_array_elements(who) x), 0) else 0 end;
    select coalesce(sum(c.amount_cents), 0) into used from lead_spend_charges c
     where c.team_id = p_team and c.status = 'paid' and c.created_at > now() - interval '30 days'
       and (s.agent_id is null or c.agent_id = s.agent_id)
       and case s.product when 'uploaded_appts' then c.kind = 'reactivation_delivery' when 'leads_spend' then c.kind = 'nightly'
                          when 'dialer' then c.kind in ('dialer_month', 'dialer_overage')
                          when 'leads_setup' then c.kind = 'agency_sponsor' and c.note ilike '%setup%'
                          when 'leads_monthly' then c.kind in ('plan_month', 'agency_sponsor') and c.note ilike '%leads%'
                          when 'servicing' then c.kind in ('plan_month', 'agency_sponsor') and c.note ilike '%servicing%' end;
    total := total + case when s.product = 'dialer' then 0 else amt end;   -- P1157: the Dialer + Text campaign is weekly, not on the month
    lines := lines || jsonb_build_array(jsonb_build_object(
      'id', s.id, 'product', s.product, 'scope', case when s.agent_id is null then 'team' else 'agent' end, 'agent_id', s.agent_id,
      'agent', (select coalesce(nullif(btrim(full_name), ''), 'Agent') from profiles where id = s.agent_id),
      'status', s.status, 'ends_on', s.ends_on, 'monthly', s.product in ('dialer', 'leads_monthly', 'servicing'), 'weekly', s.product = 'dialer',
      'count', n, 'unit_cents', unit, 'monthly_cents', amt, 'paid_30d_cents', used, 'agents', who));
  end loop;
  return jsonb_build_object('lines', lines, 'monthly_cents', total, 'plan_cents', coalesce(t.plan_cents, a.plan_cents));
end; $$;

commit;
