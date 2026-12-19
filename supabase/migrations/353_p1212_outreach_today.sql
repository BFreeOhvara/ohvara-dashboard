-- P1212 — Leads › Outreach: the All view's Today row shows calls and texts together, so the Dialer's day/30-day numbers
-- (dialer_stats_for, read by my_dialer 'today' / 'month' and the Team page) also count texts sent and replies.
-- Read-only, same security as before (security definer, no grant to anyone: only my_dialer and the team functions call
-- it). Before this is applied the portal leaves the two text tiles out (outreach1212.js todayRow).
-- NOT APPLIED until Brayden says yes.

create index if not exists sms_outbox_agent_sent_idx on public.sms_outbox (agent_id, sent_at) where status = 'sent';
create index if not exists reactivation_replies_agent_day_idx on public.reactivation_replies (agent_id, created_at desc);

create or replace function public.dialer_stats_for(p_agent uuid, p_since timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('dials', count(*), 'connects', count(*) filter (where connected_at is not null),
           'talk_secs', coalesce(sum(talk_secs) filter (where connected_at is not null), 0),
           'sold', count(*) filter (where outcome = 'sold'),
           'texts_sent', (select count(*) from sms_outbox o where o.agent_id = p_agent and o.status = 'sent' and o.sent_at >= p_since),
           'replies', (select count(*) from reactivation_replies r where r.agent_id = p_agent and r.created_at >= p_since))
    from dialer_calls where agent_id = p_agent and created_at >= p_since
$$;
revoke all on function public.dialer_stats_for(uuid, timestamptz) from public, anon, authenticated;
