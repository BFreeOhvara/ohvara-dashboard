-- 336_p1175_campaign_days.sql — P1175 (Brayden, Dec 14): the Overview's Dialer + Text chart shows from day one. With
-- fewer than 2 finished weeks it charts THIS week by day (Mon-Sun) in the agent's own time zone: the days so far with
-- their real numbers, the days still ahead at 0 (the line drops and runs flat to Sunday). A new account: a flat line.
--
-- my_campaign_days(): seven rows, Monday first, of the running week in profiles.timezone (America/Chicago when unset
-- or not a known zone). Same counts as my_campaign_weeks (migration 329), by day:
--   day       'YYYY-MM-DD';  ahead  true for a day that hasn't started yet (its counts are 0)
--   texts, replies, hot, dials, connects, booked
-- Reads only the signed-in agent's rows. No writes. Not callable signed out.

create or replace function public.my_campaign_days() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  tz text;
  today date;
  d0 date;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select p.timezone into tz from profiles p where p.id = me;
  if tz is null or not exists (select 1 from pg_timezone_names z where z.name = tz) then tz := 'America/Chicago'; end if;
  today := (now() at time zone tz)::date;
  d0 := date_trunc('week', today)::date;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'day', to_char(w.d, 'YYYY-MM-DD'),
             'ahead', w.d > today,
             'texts', case when w.d > today then 0 else (select count(*) from sms_outbox o
                        where o.agent_id = me and o.status = 'sent' and o.purpose like 'rx\_%' and o.sent_at >= w.s and o.sent_at < w.e) end,
             'replies', case when w.d > today then 0 else (select count(*) from reactivation_replies r where r.agent_id = me and r.created_at >= w.s and r.created_at < w.e) end,
             'hot', case when w.d > today then 0 else (select count(*) from reactivation_contacts c where c.agent_id = me and c.hot_at >= w.s and c.hot_at < w.e) end,
             'dials', case when w.d > today then 0 else (select count(*) from dialer_calls k where k.agent_id = me and k.created_at >= w.s and k.created_at < w.e) end,
             'connects', case when w.d > today then 0 else (select count(*) from dialer_calls k where k.agent_id = me and k.created_at >= w.s and k.created_at < w.e and k.connected_at is not null) end,
             'booked', case when w.d > today then 0 else (select count(*) from leads l join reactivation_contacts c on c.id = l.reactivation_id
                         where c.agent_id = me and l.reactivated_at >= w.s and l.reactivated_at < w.e and l.appointment_at is not null) end
           ) order by w.d), '[]'::jsonb)
      from (select d0 + i as d,
                   (d0 + i)::timestamp at time zone tz as s,
                   (d0 + i + 1)::timestamp at time zone tz as e
              from generate_series(0, 6) i) w);
end;
$$;
revoke all on function public.my_campaign_days() from public, anon;
grant execute on function public.my_campaign_days() to authenticated;
