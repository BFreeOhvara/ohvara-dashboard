-- 329_p1166_campaign_weeks.sql — P1166 (Brayden, Dec 12): the agent's Overview adapts to what they pay for. An agent on the
-- Dialer + Text campaign (no Fresh leads) gets a "This week" card: texts sent, replies / hot leads, calls made, connect
-- rate, appointments booked and Dialer hours, with a chart of the same by week. The agent can't read these tables
-- (sms_outbox, reactivation_*, dialer_calls are admin-read only), so one read-only function returns their own weeks.
--
-- my_campaign_weeks(p_weeks): the last p_weeks Monday-to-Sunday weeks on Central time (the Dialer's clock, as
-- dialer_day_start), oldest first, the running week last:
--   week      the Monday, 'YYYY-MM-DD'
--   texts     campaign texts sent (sms_outbox purpose rx_*, sent), as dialer_texts_used counts them
--   replies   texts back from their campaign leads
--   hot       campaign leads that turned hot (reactivation_contacts.hot_at)
--   dials     Dialer calls placed;  connects  the ones a person picked up (connected_at)
--   booked    campaign leads delivered to the agent with an appointment (leads.reactivated_at + appointment_at)
--   minutes   Dialer minutes used (dialer_usage_minutes, the same count as the weekly allowance)
-- Reads only the signed-in agent's rows. No writes. Not callable signed out.

create or replace function public.my_campaign_weeks(p_weeks int default 8) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  n  int := least(greatest(coalesce(p_weeks, 8), 1), 26);
  d0 date := date_trunc('week', now() at time zone 'America/Chicago')::date;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'week', to_char(w.d, 'YYYY-MM-DD'),
             'texts', (select count(*) from sms_outbox o
                        where o.agent_id = me and o.status = 'sent' and o.purpose like 'rx\_%' and o.sent_at >= w.s and o.sent_at < w.e),
             'replies', (select count(*) from reactivation_replies r where r.agent_id = me and r.created_at >= w.s and r.created_at < w.e),
             'hot', (select count(*) from reactivation_contacts c where c.agent_id = me and c.hot_at >= w.s and c.hot_at < w.e),
             'dials', (select count(*) from dialer_calls k where k.agent_id = me and k.created_at >= w.s and k.created_at < w.e),
             'connects', (select count(*) from dialer_calls k where k.agent_id = me and k.created_at >= w.s and k.created_at < w.e and k.connected_at is not null),
             'booked', (select count(*) from leads l join reactivation_contacts c on c.id = l.reactivation_id
                         where c.agent_id = me and l.reactivated_at >= w.s and l.reactivated_at < w.e and l.appointment_at is not null),
             'minutes', dialer_usage_minutes(me, w.d, w.d + 7)
           ) order by w.d), '[]'::jsonb)
      from (select d0 - 7 * i as d,
                   (d0 - 7 * i)::timestamp at time zone 'America/Chicago' as s,
                   (d0 - 7 * i + 7)::timestamp at time zone 'America/Chicago' as e
              from generate_series(0, n - 1) i) w);
end;
$$;
revoke all on function public.my_campaign_weeks(int) from public, anon;
grant execute on function public.my_campaign_weeks(int) to authenticated;
