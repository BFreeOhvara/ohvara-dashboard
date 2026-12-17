-- 342_p1187_team_co_leaders.sql — P1187 (Dec 16): more than one Team Leader.
-- Brayden: "I want team leaders to be able to make a team leader." A team keeps ONE owner (agent_teams.leader_id: the
-- person who owns / pays for the team) and can have any number of Team Leaders (agent_team_members.role = 'leader').
-- Every Team Leader gets the leader page and tools (invite, sign-up link, Listen in, roster, stats, remove, make /
-- remove leaders): those RPCs key off agent_team_led_by(), which now means "a leader of this team". Owner-only things
-- (what the team pays for, the team fee, ending the team) keep checking leader_id = me and are unchanged. Nobody can
-- remove or demote the owner. Alerts that went to "the Team Leader" (sign-up link joins, someone leaving) go to all.

-- 1. A role per member ----------------------------------------------------------------------------------------------
alter table public.agent_team_members add column if not exists role text not null default 'member';
alter table public.agent_team_members drop constraint if exists agent_team_members_role_check;
alter table public.agent_team_members add constraint agent_team_members_role_check check (role in ('leader', 'member'));
update public.agent_team_members m set role = 'leader'
  from public.agent_teams t where t.id = m.team_id and t.leader_id = m.agent_id and m.role <> 'leader';

-- The owner's row is always 'leader'; moving to another team starts as a member there.
create or replace function public.agent_team_member_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.agent_id = (select leader_id from agent_teams where id = new.team_id) then
    new.role := 'leader';
  elsif tg_op = 'UPDATE' and new.team_id is distinct from old.team_id then
    new.role := 'member';
  end if;
  return new;
end; $$;
revoke all on function public.agent_team_member_role() from public, anon, authenticated;
drop trigger if exists agent_team_member_role on public.agent_team_members;
create trigger agent_team_member_role before insert or update on public.agent_team_members
  for each row execute function public.agent_team_member_role();

-- 2. Who leads ------------------------------------------------------------------------------------------------------
-- The team a user leads (owner first): every leader-gated RPC uses this, so co-leaders get the same tools.
create or replace function public.agent_team_led_by(p_user uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select t.id from agent_teams t join profiles p on p.id = p_user
   where t.active and p.role::text = 'agent' and coalesce(p.is_active, true)
     and (t.leader_id = p_user
          or exists (select 1 from agent_team_members m where m.agent_id = p_user and m.team_id = t.id and m.role = 'leader'))
   order by (t.leader_id = p_user) desc, t.created_at
   limit 1
$$;

-- Everyone who leads a team (owner + co-leaders), for alerts.
create or replace function public.team_leaders(p_team uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select t.leader_id from agent_teams t where t.id = p_team and t.leader_id is not null
  union
  select m.agent_id from agent_team_members m join profiles p on p.id = m.agent_id
   where m.team_id = p_team and m.role = 'leader' and p.role::text = 'agent' and coalesce(p.is_active, true)
$$;
revoke all on function public.team_leaders(uuid) from public, anon, authenticated;

-- 3. Make / remove a Team Leader -------------------------------------------------------------------------------------
-- Any leader of the team, for anyone on it except the owner (always a leader). A co-leader may step down (the owner
-- stays, so the team is never left without a leader). The person hears about it.
create or replace function public.team_leader_set(p_agent uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; t agent_teams; m agent_team_members; nm text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  tid := agent_team_led_by(me);
  if tid is null then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if p_agent is null or p_on is null then raise exception 'Pick a teammate' using errcode = '22023'; end if;
  select * into t from agent_teams where id = tid;
  select * into m from agent_team_members where agent_id = p_agent and team_id = tid for update;
  if m.agent_id is null then raise exception 'Not on your team' using errcode = 'P0002'; end if;
  if p_agent = t.leader_id then
    raise exception 'The team''s owner is always a Team Leader' using errcode = '42501', hint = 'owner';
  end if;
  if p_on and not exists (select 1 from profiles where id = p_agent and role::text = 'agent' and coalesce(is_active, true)) then
    raise exception 'Only active agents can be Team Leaders' using errcode = 'P0001', hint = 'inactive';
  end if;
  if (m.role = 'leader') = p_on then return jsonb_build_object('ok', true, 'leader', p_on, 'changed', false); end if;
  if not p_on and not exists (select 1 from team_leaders(tid) x where x <> p_agent) then
    raise exception 'A team needs at least one Team Leader' using errcode = 'P0001', hint = 'last';
  end if;
  update agent_team_members set role = case when p_on then 'leader' else 'member' end where agent_id = p_agent;
  insert into agent_team_log (team_id, agent_id, what, by_id) values (tid, p_agent, case when p_on then 'leader_on' else 'leader_off' end, me);
  if p_agent <> me then
    nm := split_part(coalesce(nullif(btrim((select full_name from profiles where id = me)), ''), 'Your Team Leader'), ' ', 1);
    perform notify(p_agent, 'team_joined',
      case when p_on then nm || ' made you a Team Leader of ' || t.name else 'You''re no longer a Team Leader of ' || t.name end,
      case when p_on then 'You can now invite people, make other Team Leaders, see everyone''s stats and remove people. Open Team to start.'
           else nm || ' took off your Team Leader tools. You''re still on ' || t.name || '.' end,
      '/agent/team', false, 'team_leader:' || p_agent || ':' || p_on || ':' || now()::text, '{}'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'leader', p_on, 'changed', true);
end; $$;
revoke all on function public.team_leader_set(uuid, boolean) from public, anon;
grant execute on function public.team_leader_set(uuid, boolean) to authenticated;

-- 4. Leader pages: co-leaders are leaders; the owner flag is separate ------------------------------------------------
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
      'leader', p.id = t.leader_id or m.role = 'leader', 'owner', p.id = t.leader_id, 'you', p.id = me, 'joined_at', m.joined_at,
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
    'role', case when t.kind = 'agency' then 'owner' else 'leader' end, 'owner', t.leader_id = me,
    'day_start', d_day, 'week_start', d_wk, 'month_start', d_mo, 'tz', tz,
    'agents', agents, 'trend', trend);
end; $$;
create or replace function public.team_member_page() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); pr profiles; tid uuid; t agent_teams; tz text; nowl timestamp; d_day date; d_wk date; d_mo date;
        day_at timestamptz; wk_at timestamptz; mo_at timestamptz; agents jsonb; wins jsonb; trend jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into pr from profiles where id = me;
  if pr.role::text is distinct from 'agent' or not coalesce(pr.is_active, true) then raise exception 'Agents only' using errcode = '42501'; end if;
  tid := agent_team_of(me);
  if tid is null then raise exception 'Team members only' using errcode = '42501'; end if;
  select * into t from agent_teams where id = tid;
  if not (t.kind = 'house' or agency_is_on(t.status)) then raise exception 'Your team is off right now' using errcode = 'P0001', hint = 'off'; end if;

  tz := coalesce(nullif(btrim(pr.timezone), ''), 'America/Chicago');
  begin nowl := now() at time zone tz; exception when others then tz := 'America/Chicago'; nowl := now() at time zone tz; end;
  d_day := nowl::date; d_wk := date_trunc('week', nowl)::date; d_mo := date_trunc('month', nowl)::date;
  day_at := d_day::timestamp at time zone tz; wk_at := d_wk::timestamp at time zone tz; mo_at := d_mo::timestamp at time zone tz;

  with mem as (
    select p.id, coalesce(nullif(btrim(p.full_name), ''), 'Agent') full_name, p.avatar_color, (p.id = t.leader_id or m.role = 'leader') leader
      from agent_team_members m join profiles p on p.id = m.agent_id where m.team_id = tid),
  agg as (
    select mem.*,
           coalesce(sum(s.ap) filter (where s.at >= day_at), 0) td_ap, count(s.at) filter (where s.at >= day_at) td_n,
           coalesce(sum(s.ap) filter (where s.at >= wk_at), 0)  wk_ap, count(s.at) filter (where s.at >= wk_at)  wk_n,
           coalesce(sum(s.ap) filter (where s.at >= mo_at), 0)  mo_ap, count(s.at) filter (where s.at >= mo_at)  mo_n,
           coalesce(sum(s.ap), 0) al_ap, count(s.at) al_n
      from mem left join team_sales_of(tid) s on s.agent = mem.id
     group by mem.id, mem.full_name, mem.avatar_color, mem.leader),
  ranked as (
    select agg.*,
           row_number() over (order by td_ap desc, td_n desc, full_name, id) td_r,
           row_number() over (order by wk_ap desc, wk_n desc, full_name, id) wk_r,
           row_number() over (order by mo_ap desc, mo_n desc, full_name, id) mo_r,
           row_number() over (order by al_ap desc, al_n desc, full_name, id) al_r
      from agg)
  select coalesce(jsonb_agg(jsonb_build_object(
           'agent_id', r.id, 'name', team_short_name(r.full_name), 'avatar_color', r.avatar_color,
           'leader', r.leader, 'owner', r.id = t.leader_id, 'you', r.id = me,
           'on_call', exists (select 1 from dialer_calls d where d.agent_id = r.id and d.status = 'connected' and d.connected_at > now() - interval '3 hours')
                   or exists (select 1 from deedstone_calls c where c.agent_id = r.id and c.team_id = tid and c.conference is not null
                                and c.status = 'live' and c.created_at > now() - interval '3 hours'),
           'today', jsonb_build_object('ap', r.td_ap, 'rank', r.td_r),
           'week',  jsonb_build_object('ap', r.wk_ap, 'rank', r.wk_r),
           'month', jsonb_build_object('ap', r.mo_ap, 'rank', r.mo_r),
           'all',   jsonb_build_object('ap', r.al_ap, 'rank', r.al_r)) order by r.full_name, r.id), '[]'::jsonb)
    into agents from ranked r;

  select coalesce(jsonb_agg(w order by (w->>'at')::timestamptz desc), '[]'::jsonb) into wins from (
    select jsonb_build_object('agent_id', s.agent, 'name', team_short_name(p.full_name), 'avatar_color', p.avatar_color,
                              'carrier', s.carrier, 'product', s.product, 'ap', s.ap, 'at', s.at) w
      from team_sales_of(tid) s join profiles p on p.id = s.agent
     where s.at > now() - interval '30 days'
     order by s.at desc limit 20) z;

  with s as (select (x.at at time zone tz)::date d, coalesce(x.ap, 0) ap from team_sales_of(tid) x)
  select jsonb_build_object(
    'days', (select jsonb_agg(coalesce((select sum(s.ap) from s where s.d = g::date), 0) order by g)
               from generate_series((d_day - 29)::timestamp, d_day::timestamp, interval '1 day') g),
    'months', (select jsonb_agg(coalesce((select sum(s.ap) from s where date_trunc('month', s.d::timestamp) = g), 0) order by g)
                 from generate_series(d_mo::timestamp - interval '11 months', d_mo::timestamp, interval '1 month') g))
    into trend;

  return jsonb_build_object(
    'team', jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind),
    'role', 'member', 'tz', tz, 'day_start', d_day, 'week_start', d_wk, 'month_start', d_mo,
    'agents', agents, 'wins', wins, 'trend', trend);
end; $$;
create or replace function public.my_team() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; lid uuid; t agent_teams; req agent_team_requests; s agent_team_settings; a agency_settings;
        teams jsonb; own agent_teams; rt agent_teams;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  tid := agent_team_of(me); lid := agent_team_led_by(me);
  select * into s from agent_team_settings where id;
  select * into a from agency_settings where id;
  if tid is not null then select * into t from agent_teams where id = tid; end if;
  select * into req from agent_team_requests where agent_id = me and status = 'pending';
  if req.id is not null then select * into rt from agent_teams where id = req.team_id; end if;
  -- The agency this agent owns, in any state (pending, past due, ended...), for Start a team / team billing.
  select * into own from agent_teams where leader_id = me and kind = 'agency' order by (status in ('active', 'past_due', 'canceling', 'pending')) desc, created_at desc limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name,
           'leader', split_part(coalesce(nullif(btrim(p.full_name), ''), 'Team leader'), ' ', 1)) order by x.created_at), '[]'::jsonb)
    into teams from agent_teams x join profiles p on p.id = x.leader_id where x.active and x.kind = 'house';
  return jsonb_build_object(
    'team', case when t.id is null then null else jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind,
             'leader', (select split_part(coalesce(nullif(btrim(full_name), ''), 'Team leader'), ' ', 1) from profiles where id = t.leader_id)) end,
    'leader', lid is not null, 'led_team', lid,
    'owner', lid is not null and exists (select 1 from agent_teams o where o.id = lid and o.leader_id = me),
    'request', case when req.id is null then null else jsonb_build_object('id', req.id, 'team_id', req.team_id, 'team', rt.name, 'at', req.created_at) end,
    'teams', teams,
    'prices', case when t.kind = 'agency'
      then jsonb_build_object('delivered_cents', a.delivered_cents, 'leads_monthly_cents', a.leads_monthly_cents,
                              'setup_fee_cents', a.setup_fee_cents, 'servicing_cents', a.servicing_cents,
                              'servicing_cap_clients', a.servicing_base_clients, 'servicing_step_cents', a.servicing_step_cents,
                              'dialer_cents', a.dialer_cents, 'agency', true)
      else jsonb_build_object('delivered_cents', s.delivered_cents, 'leads_monthly_cents', s.leads_monthly_cents,
                              'setup_fee_cents', s.setup_fee_cents, 'servicing_cents', s.servicing_cents,
                              'servicing_cap_clients', s.servicing_cap_clients,
                              'dialer_cents', (select team_cents from dialer_settings where id)) end,
    'agency_prices', jsonb_build_object('plan_cents', a.plan_cents, 'delivered_cents', a.delivered_cents,
                              'leads_monthly_cents', a.leads_monthly_cents, 'setup_fee_cents', a.setup_fee_cents,
                              'servicing_cents', a.servicing_cents, 'servicing_cap_clients', a.servicing_base_clients,
                              'servicing_step_cents', a.servicing_step_cents, 'dialer_cents', a.dialer_cents),
    'own_agency', case when own.id is null then null else jsonb_build_object('id', own.id, 'name', own.name, 'status', own.status,
             'period_end', own.period_end, 'grace_until', own.grace_until) end,
    'routing', s.call_routing_on);
end; $$;
-- 5. Remove: any leader, never the owner ------------------------------------------------------------------------------
create or replace function public.team_remove_member(p_agent uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := agent_team_led_by(me);
begin
  if tid is null or (select kind from agent_teams where id = tid) not in ('agency', 'house') then
    raise exception 'Team owners only' using errcode = '42501';
  end if;
  if p_agent = me then raise exception 'You can''t remove yourself' using errcode = 'P0001', hint = 'self'; end if;
  -- P1187: any Team Leader can remove people, never the team's owner.
  if p_agent = (select leader_id from agent_teams where id = tid) then
    raise exception 'Nobody can remove the team''s owner' using errcode = '42501', hint = 'owner';
  end if;
  if not exists (select 1 from agent_team_members where agent_id = p_agent and team_id = tid) then
    raise exception 'Not on your team' using errcode = 'P0002';
  end if;
  perform agent_team_put(p_agent, null, 'removed', me);
  return jsonb_build_object('ok', true);
end; $$;
-- 6. Alerts that went to "the Team Leader" go to every leader ---------------------------------------------------------
create or replace function public.team_link_joined(p_agent uuid, p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t agent_teams; nm text; l uuid;
begin
  select * into t from agent_teams where id = p_team;
  perform agent_team_put(p_agent, p_team, 'link', t.leader_id);
  select coalesce(nullif(btrim(full_name), ''), 'A new agent') into nm from profiles where id = p_agent;
  -- P1187: every Team Leader of the team gets it, not just the owner.
  for l in select x from team_leaders(p_team) x where x <> p_agent loop
    begin
      perform notify(l, 'team_link_joined', 'New agent joined ' || t.name || ': ' || nm,
        nm || ' made their account from your team sign-up link.', '/agent/team', false,
        'team_link_joined:' || p_agent || ':' || p_team, '{}'::jsonb);
    exception when others then raise warning 'team_link_joined leader: %', sqlerrm;
    end;
  end loop;
  perform route_notify_admins('team_link_joined_admin', 'New agent joined ' || t.name || ': ' || nm,
    nm || ' joined ' || t.name || ' from its sign-up link.', '/admin/agents', 'team_link_joined:' || p_agent || ':' || p_team);
end; $$;
create or replace function public.team_leave() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; t agent_teams; nb date; l uuid; nm text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select team_id into tid from agent_team_members where agent_id = me;
  if tid is null then raise exception 'You''re not on a team' using errcode = 'P0001', hint = 'no_team'; end if;
  select * into t from agent_teams where id = tid;
  if t.leader_id = me then raise exception 'You lead this team' using errcode = 'P0001', hint = 'leader'; end if;
  nb := (billing_bill_month(me)->>'next')::date;
  perform agent_team_put(me, null, 'leave', me);
  if t.active then
    -- P1187: the owner (the bill line) and every other Team Leader hear about it.
    nm := coalesce((select nullif(btrim(full_name), '') from profiles where id = me), 'An agent');
    perform notify(t.leader_id, 'agency_notice', nm || ' left your team',
      'They''re off your roster now, so they''re no longer on your bill.', '/agent/team', false, 'team_left_owner:' || me || ':' || now()::text, '{}'::jsonb);
    for l in select x from team_leaders(tid) x where x <> t.leader_id loop
      perform notify(l, 'team_joined', nm || ' left ' || t.name, 'They''re off the team now.', '/agent/team', false,
        'team_left_leader:' || me || ':' || l || ':' || now()::text, '{}'::jsonb);
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'public_from', nb);
end; $$;
create or replace function public.team_link_join(p_code text, p_confirm boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); i jsonb := team_link_info(p_code); cur uuid; cur_name text; tid uuid; l uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if i->>'state' <> 'ok' then return jsonb_build_object('state', i->>'state'); end if;
  tid := (i->>'team_id')::uuid;
  if not exists (select 1 from profiles where id = me and role::text = 'agent' and coalesce(is_active, true) and deleted_at is null) then
    return jsonb_build_object('state', 'not_agent', 'team', i->>'team');
  end if;
  cur := agent_team_of(me);
  select name into cur_name from agent_teams where id = cur;
  if cur = tid then return jsonb_build_object('state', 'here', 'team', i->>'team'); end if;
  if agent_team_led_by(me) is not null or exists (select 1 from agent_teams where leader_id = me and kind = 'agency' and status = 'pending') then
    return jsonb_build_object('state', 'leader', 'team', i->>'team', 'from', cur_name);
  end if;
  if not coalesce(p_confirm, false) then
    return jsonb_build_object('state', 'ask', 'team', i->>'team', 'kind', i->>'kind', 'owner', i->>'owner', 'from', cur_name);
  end if;
  if cur is not null then
    -- Leaving a team tells its leader, the same as team_leave().
    perform notify((select leader_id from agent_teams where id = cur), 'agency_notice',
      coalesce((select nullif(btrim(full_name), '') from profiles where id = me), 'An agent') || ' left your team',
      'They joined ' || (i->>'team') || ' from its sign-up link.', '/agent/team', false,
      'team_left_owner:' || me || ':' || now()::text, '{}'::jsonb);
    -- P1187: and every other Team Leader of that team.
    for l in select x from team_leaders(cur) x where x <> (select leader_id from agent_teams where id = cur) loop
      perform notify(l, 'team_joined', coalesce((select nullif(btrim(full_name), '') from profiles where id = me), 'An agent') || ' left ' || coalesce(cur_name, 'your team'),
        'They joined ' || (i->>'team') || ' from its sign-up link.', '/agent/team', false,
        'team_left_leader:' || me || ':' || l || ':' || now()::text, '{}'::jsonb);
    end loop;
  end if;
  perform team_link_joined(me, tid);
  return jsonb_build_object('state', 'joined', 'team', i->>'team', 'from', cur_name);
end; $$;
-- 7. Grants for the redefined functions stay as they were (create or replace keeps them). ----------------------------
