-- P1182 — the Dialer shows who it is calling. my_dialer() as 320, plus 'lines': one entry per line being dialed (and the
-- ones that just ended, for ten seconds, so "No answer" / "Voicemail, skipped" / "Busy" is seen): name, state, status and
-- the LAST FOUR digits only (the full number stays server-side until someone answers). Same call, same joins: no extra
-- lookup per ring. The connected card ('call') already carries name, phone, state, age, mortgage, lead date, source, list,
-- tries and past texts.
create or replace function public.my_dialer() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); st dialer_settings; sub dialer_subscriptions; s dialer_sessions; c dialer_calls; rc reactivation_contacts;
        rl reactivation_lists; used int := 0; texts int := 0; pr jsonb; card jsonb := null; ready int; ringing int := 0; lns jsonb := '[]'::jsonb;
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
    if c.id is null or c.status = 'dialing' then
      select coalesce(jsonb_agg(q.x order by q.at), '[]'::jsonb) into lns from (
        select dc.created_at as at, jsonb_build_object('call_id', dc.id, 'status', dc.status, 'ended_at', dc.ended_at, 'last4', right(dc.phone, 4),
                 'name', nullif(btrim(coalesce(k.first_name, '') || ' ' || coalesce(k.last_name, '')), ''), 'state', k.state) as x
          from dialer_calls dc join reactivation_contacts k on k.id = dc.contact_id
         where dc.session_id = s.id
           and (dc.status = 'dialing' or (dc.status in ('machine', 'no_answer', 'busy', 'failed') and dc.ended_at > now() - interval '10 seconds'))
         order by dc.created_at desc limit 4) q;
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
    'lines', lns,
    'ready', ready,
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'mode', l.mode, 'lead_type', l.lead_type) order by l.created_at desc)
                  from reactivation_lists l where l.agent_id = me and l.status in ('working', 'draft')), '[]'::jsonb),
    'today', dialer_stats_for(me, date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago'),
    'month', dialer_stats_for(me, now() - interval '30 days'));
end;
$$;
revoke all on function public.my_dialer() from public, anon;
grant execute on function public.my_dialer() to authenticated;
