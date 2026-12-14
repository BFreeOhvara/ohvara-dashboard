-- 331_p1169_sale_ap.sql — P1169: the annual premium (AP) on every sale, and the Team page's numbers by period.
--
--   * leads.sale_ap / sale_carrier / sale_product / sale_ap_at: what the agent sold, asked when they mark a lead Sold.
--   * policies.sale_ap / sale_product: the same for a client the agent submits without a lead (Submit with no lead).
--   * lead_mark_sold(lead, ap, carrier, product, note): marks the lead Sold (set_inbound_outcome, every lock unchanged)
--     and saves the AP in the same call. AP is required, in dollars, above 0.
--   * lead_sale_set(lead, ap, carrier, product): the agent edits the AP later (the lead must already be Sold).
--   * policy_sale_set(policy, ap, product): the AP of a client submitted without a lead.
--   * my_sales(): the signed-in agent's sold leads with their AP (the Leads page merges it into each lead).
--   * team_page(): each agent's appointments, sales and AP for today, this week, this month and all time, sales without
--     AP counted ($0) as no_ap, the agent's avatar_color, and the team's AP trend (last 30 days, last 12 months).
--     A sale = a lead marked Sold (outcome_at) or a client submitted without a lead with an AP; AP = what the agent
--     entered. Periods are in the leader's time zone (America/Chicago if unset), as before.

alter table public.leads
  add column if not exists sale_ap numeric(12,2) check (sale_ap is null or (sale_ap > 0 and sale_ap <= 10000000)),
  add column if not exists sale_carrier text check (sale_carrier is null or length(sale_carrier) <= 120),
  add column if not exists sale_product text check (sale_product is null or length(sale_product) <= 80),
  add column if not exists sale_ap_at timestamptz;

alter table public.policies
  add column if not exists sale_ap numeric(12,2) check (sale_ap is null or (sale_ap > 0 and sale_ap <= 10000000)),
  add column if not exists sale_product text check (sale_product is null or length(sale_product) <= 80);

-- AP in dollars: required, above 0, at most $10,000,000, two decimals.
create or replace function public.sale_ap_check(p_ap numeric) returns numeric
language plpgsql immutable set search_path = public as $$
begin
  if p_ap is null or p_ap <= 0 then raise exception 'Add the annual premium (AP)' using errcode = '22023'; end if;
  if p_ap > 10000000 then raise exception 'That AP looks too big. Check it' using errcode = '22023'; end if;
  return round(p_ap, 2);
end; $$;
revoke all on function public.sale_ap_check(numeric) from public, anon, authenticated;

create or replace function public.lead_mark_sold(p_lead uuid, p_ap numeric, p_carrier text default null,
                                                 p_product text default null, p_note text default null)
returns text
language plpgsql volatile security definer set search_path = public as $$
declare v_ap numeric := public.sale_ap_check(p_ap); v_stage text;
begin
  v_stage := public.set_inbound_outcome(p_lead, 'sold', p_note);
  update leads set sale_ap = v_ap,
                   sale_carrier = left(nullif(btrim(coalesce(p_carrier, '')), ''), 120),
                   sale_product = left(nullif(btrim(coalesce(p_product, '')), ''), 80),
                   sale_ap_at = now()
   where id = p_lead;
  return v_stage;
end; $$;
revoke all on function public.lead_mark_sold(uuid, numeric, text, text, text) from public, anon;
grant execute on function public.lead_mark_sold(uuid, numeric, text, text, text) to authenticated;

create or replace function public.lead_sale_set(p_lead uuid, p_ap numeric, p_carrier text default null, p_product text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); v_ap numeric := public.sale_ap_check(p_ap); l record;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select id, assigned_rep_id, outcome into l from leads where id = p_lead for update;
  if not found or not coalesce(public.is_admin()
       or (l.assigned_rep_id = me and exists (select 1 from profiles where id = me and is_active)), false) then
    raise exception 'Only the lead''s agent can do this' using errcode = '42501';
  end if;
  if l.outcome is distinct from 'sold' then raise exception 'Mark it Sold first' using errcode = '55000'; end if;
  update leads set sale_ap = v_ap,
                   sale_carrier = left(nullif(btrim(coalesce(p_carrier, '')), ''), 120),
                   sale_product = left(nullif(btrim(coalesce(p_product, '')), ''), 80),
                   sale_ap_at = now()
   where id = p_lead;
  return jsonb_build_object('ok', true, 'ap', v_ap);
end; $$;
revoke all on function public.lead_sale_set(uuid, numeric, text, text) from public, anon;
grant execute on function public.lead_sale_set(uuid, numeric, text, text) to authenticated;

create or replace function public.policy_sale_set(p_policy uuid, p_ap numeric, p_product text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); v_ap numeric := public.sale_ap_check(p_ap); c record;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select id, agent_id into c from policies where id = p_policy and archived_at is null for update;
  if not found or not coalesce(public.is_admin()
       or (c.agent_id = me and exists (select 1 from profiles where id = me and is_active)), false) then
    raise exception 'Only the client''s agent can do this' using errcode = '42501';
  end if;
  update policies set sale_ap = v_ap, sale_product = left(nullif(btrim(coalesce(p_product, '')), ''), 80) where id = p_policy;
  return jsonb_build_object('ok', true, 'ap', v_ap);
end; $$;
revoke all on function public.policy_sale_set(uuid, numeric, text) from public, anon;
grant execute on function public.policy_sale_set(uuid, numeric, text) to authenticated;

create or replace function public.my_sales() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('lead_id', l.id, 'ap', l.sale_ap, 'carrier', l.sale_carrier,
                                               'product', l.sale_product, 'at', coalesce(l.outcome_at, l.created_at))), '[]'::jsonb)
    from leads l
   where auth.uid() is not null and l.assigned_rep_id = auth.uid() and l.outcome = 'sold'
$$;
revoke all on function public.my_sales() from public, anon;
grant execute on function public.my_sales() to authenticated;

create or replace function public.team_page() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; t agent_teams; tz text; nowl timestamp; d_day date; d_wk date; d_mo date;
        day_at timestamptz; wk_at timestamptz; mo_at timestamptz; agents jsonb; trend jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  tid := agent_team_led_by(me);
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  select * into t from agent_teams where id = tid;
  select coalesce(nullif(btrim(timezone), ''), 'America/Chicago') into tz from profiles where id = me;
  begin nowl := now() at time zone tz; exception when others then tz := 'America/Chicago'; nowl := now() at time zone tz; end;
  d_day := nowl::date; d_wk := date_trunc('week', nowl)::date; d_mo := date_trunc('month', nowl)::date;
  day_at := d_day::timestamp at time zone tz; wk_at := d_wk::timestamp at time zone tz; mo_at := d_mo::timestamp at time zone tz;

  select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) into agents from (
    select jsonb_build_object(
      'agent_id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'), 'avatar_color', p.avatar_color,
      'leader', p.id = t.leader_id, 'you', p.id = me, 'joined_at', m.joined_at,
      'on', coalesce(p.billing_exempt, false) or servicing_active(p.id) or leads_active(p.id) or dialer_plan_on(p.id),
      'today', jsonb_build_object('appointments', ap.td, 'sales', so.td_n, 'ap', so.td_ap, 'no_ap', so.td_x),
      'week',  jsonb_build_object('appointments', ap.wk, 'sales', so.wk_n, 'ap', so.wk_ap, 'no_ap', so.wk_x),
      'month', jsonb_build_object('appointments', ap.mo, 'sales', so.mo_n, 'ap', so.mo_ap, 'no_ap', so.mo_x),
      'all',   jsonb_build_object('appointments', ap.al, 'sales', so.al_n, 'ap', so.al_ap, 'no_ap', so.al_x),
      'dialer_minutes_week', dialer_usage_minutes(p.id, d_wk, d_wk + 7),
      'dialer_month', dialer_stats_for(p.id, mo_at),
      'last_active', greatest((select max(last_seen_at) from push_devices where profile_id = p.id),
                              (select u.last_sign_in_at from auth.users u where u.id = p.id))) x
      from agent_team_members m join profiles p on p.id = m.agent_id
      cross join lateral (
        select count(*) filter (where q.at >= day_at) td, count(*) filter (where q.at >= wk_at) wk,
               count(*) filter (where q.at >= mo_at) mo, count(*) al
          from (select coalesce(l.delivered_at, l.created_at) at
                  from leads l
                 where l.assigned_rep_id = p.id and l.lead_type <> 'cancellation'
                   and l.inbound_product is distinct from 'live_call'
                   and (l.booking_id is not null or l.va_outcome = 'booked' or l.outcome is not null)) q) ap
      cross join lateral (
        select count(*) filter (where s.at >= day_at) td_n, coalesce(sum(s.ap) filter (where s.at >= day_at), 0) td_ap,
               count(*) filter (where s.at >= day_at and s.ap is null) td_x,
               count(*) filter (where s.at >= wk_at) wk_n, coalesce(sum(s.ap) filter (where s.at >= wk_at), 0) wk_ap,
               count(*) filter (where s.at >= wk_at and s.ap is null) wk_x,
               count(*) filter (where s.at >= mo_at) mo_n, coalesce(sum(s.ap) filter (where s.at >= mo_at), 0) mo_ap,
               count(*) filter (where s.at >= mo_at and s.ap is null) mo_x,
               count(*) al_n, coalesce(sum(s.ap), 0) al_ap, count(*) filter (where s.ap is null) al_x
          from (select coalesce(l.outcome_at, l.created_at) at, l.sale_ap ap
                  from leads l
                 where l.assigned_rep_id = p.id and l.outcome = 'sold' and l.lead_type <> 'cancellation'
                union all
                select c.created_at, c.sale_ap
                  from policies c
                 where c.agent_id = p.id and c.sale_ap is not null and c.archived_at is null
                   and c.status::text not in ('Follow-up', 'Not Interested', 'Not Approved')) s) so
     where m.team_id = tid) z;

  with s as (
    select (coalesce(l.outcome_at, l.created_at) at time zone tz)::date d, coalesce(l.sale_ap, 0) ap
      from leads l join agent_team_members m on m.agent_id = l.assigned_rep_id and m.team_id = tid
     where l.outcome = 'sold' and l.lead_type <> 'cancellation'
    union all
    select (c.created_at at time zone tz)::date, c.sale_ap
      from policies c join agent_team_members m on m.agent_id = c.agent_id and m.team_id = tid
     where c.sale_ap is not null and c.archived_at is null and c.status::text not in ('Follow-up', 'Not Interested', 'Not Approved'))
  select jsonb_build_object(
    'days', (select jsonb_agg(coalesce((select sum(s.ap) from s where s.d = g::date), 0) order by g)
               from generate_series((d_day - 29)::timestamp, d_day::timestamp, interval '1 day') g),
    'months', (select jsonb_agg(coalesce((select sum(s.ap) from s where date_trunc('month', s.d::timestamp) = g), 0) order by g)
                 from generate_series(d_mo::timestamp - interval '11 months', d_mo::timestamp, interval '1 month') g))
    into trend;

  return jsonb_build_object(
    'team', jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind, 'status', t.status),
    'role', case when t.kind = 'agency' then 'owner' else 'leader' end,
    'day_start', d_day, 'week_start', d_wk, 'month_start', d_mo, 'tz', tz,
    'agents', agents, 'trend', trend);
end; $$;
revoke all on function public.team_page() from public, anon;
grant execute on function public.team_page() to authenticated;
