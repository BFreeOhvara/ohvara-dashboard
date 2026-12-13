-- 321_p1159_team_page.sql — P1159: the Team tab (Team Leader of our team, or an agency owner).
--
-- Read-only additions, nothing changes in any table:
--   * team_page()            one read for the page: the team, and per agent this week's and this month's appointments,
--                            sales and AP, Dialer hours this week, on / nothing on yet, last active.
--   * team_invites()         the team's pending invites (sent, not used, not expired).
--   * team_invite_cancel(id) cancels one pending invite (it stops working now). Resend = send-agent-invite again: it
--                            already expires the live invite to the same email/phone and sends a fresh one.
-- Week = Monday to now, month = the 1st to now, both in the leader's own time zone (America/Chicago if unset).
-- Appointments count like team_stats (P1120); a sale = a policy submitted in the period (not Follow-up / Not
-- Interested / Not Approved, not archived); AP = those policies' annual_premium.

create or replace function public.team_page() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; t agent_teams; tz text; nowl timestamp; d_wk date; d_mo date;
        wk_at timestamptz; mo_at timestamptz; agents jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  tid := agent_team_led_by(me);
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  select * into t from agent_teams where id = tid;
  select coalesce(nullif(btrim(timezone), ''), 'America/Chicago') into tz from profiles where id = me;
  begin nowl := now() at time zone tz; exception when others then tz := 'America/Chicago'; nowl := now() at time zone tz; end;
  d_wk := date_trunc('week', nowl)::date; d_mo := date_trunc('month', nowl)::date;
  wk_at := d_wk::timestamp at time zone tz; mo_at := d_mo::timestamp at time zone tz;

  select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) into agents from (
    select jsonb_build_object(
      'agent_id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'),
      'leader', p.id = t.leader_id, 'you', p.id = me, 'joined_at', m.joined_at,
      'on', coalesce(p.billing_exempt, false) or servicing_active(p.id) or leads_active(p.id) or dialer_plan_on(p.id),
      'week', jsonb_build_object('appointments', ap.wk, 'sales', po.wk_n, 'ap', po.wk_ap),
      'month', jsonb_build_object('appointments', ap.mo, 'sales', po.mo_n, 'ap', po.mo_ap),
      'dialer_minutes_week', dialer_usage_minutes(p.id, d_wk, d_wk + 7),
      'dialer_month', dialer_stats_for(p.id, mo_at),
      'last_active', greatest((select max(last_seen_at) from push_devices where profile_id = p.id),
                              (select u.last_sign_in_at from auth.users u where u.id = p.id))) x
      from agent_team_members m join profiles p on p.id = m.agent_id
      cross join lateral (
        select count(*) filter (where coalesce(l.delivered_at, l.created_at) >= wk_at) wk, count(*) mo
          from leads l
         where l.assigned_rep_id = p.id and l.lead_type <> 'cancellation'
           and l.inbound_product is distinct from 'live_call'
           and (l.booking_id is not null or l.va_outcome = 'booked' or l.outcome is not null)
           and coalesce(l.delivered_at, l.created_at) >= mo_at) ap
      cross join lateral (
        select count(*) filter (where c.created_at >= wk_at) wk_n,
               coalesce(sum(c.annual_premium) filter (where c.created_at >= wk_at), 0) wk_ap,
               count(*) mo_n, coalesce(sum(c.annual_premium), 0) mo_ap
          from policies c
         where c.agent_id = p.id and c.archived_at is null and c.created_at >= mo_at
           and c.status::text not in ('Follow-up', 'Not Interested', 'Not Approved')) po
     where m.team_id = tid) s;

  return jsonb_build_object(
    'team', jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind, 'status', t.status),
    'role', case when t.kind = 'agency' then 'owner' else 'leader' end,
    'week_start', d_wk, 'month_start', d_mo, 'tz', tz,
    'agents', agents);
end; $$;
revoke all on function public.team_page() from public, anon;
grant execute on function public.team_page() to authenticated;

create or replace function public.team_invites() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := agent_team_led_by(auth.uid());
begin
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'channel', i.channel,
           'to', case when i.channel = 'sms' then i.invited_phone else i.invited_email end,
           'sent_at', i.created_at, 'expires_at', i.expires_at) order by i.created_at desc)
      from rep_invites i
     where i.team_id = tid and i.used_at is null and i.expires_at > now()
       and coalesce(i.invited_email, i.invited_phone) is not null), '[]'::jsonb);
end; $$;
revoke all on function public.team_invites() from public, anon;
grant execute on function public.team_invites() to authenticated;

create or replace function public.team_invite_cancel(p_invite uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare tid uuid := agent_team_led_by(auth.uid());
begin
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  update rep_invites set expires_at = now()
   where id = p_invite and team_id = tid and used_at is null and expires_at > now();
  if not found then raise exception 'That invite was already used or cancelled' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok', true);
end; $$;
revoke all on function public.team_invite_cancel(uuid) from public, anon;
grant execute on function public.team_invite_cancel(uuid) to authenticated;
