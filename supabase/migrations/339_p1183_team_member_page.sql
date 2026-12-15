-- 339_p1183_team_member_page.sql — P1183 (Brayden, Dec 15): every agent on a team gets the Team tab, read-only.
--
--   * team_member_page(): the signed-in agent's own team only (agent_team_of: one team per agent), for any member
--     (the Team Leader / owner keeps team_page). Our team (kind house) always; an agency only while it's on.
--     Returns the team's name, each member as "First L." with their avatar colour, Team Leader tag, a live "on a call"
--     yes/no (no who or how long), and AP + rank for today / this week / this month / all time. No sales counts,
--     appointments, Dialer numbers, last active, billing or settings. Rank = AP, ties to more sales, then name (the
--     leader's leaderboard rule) without showing the sales.
--   * wins: the team's last 20 sales in 30 days: agent "First L.", carrier, product, AP, when. Never the client.
--   * trend: the team's AP by day (last 30) and by month (last 12), as team_page.
--   Nothing else changes: team_page, team_live, team_invites and every write stay leaders/owners only.

begin;

-- "Ana Rivera" → "Ana R."; one word stays as is.
create or replace function public.team_short_name(p_name text) returns text
language sql immutable set search_path = public as $$
  select case when w[2] is null then coalesce(w[1], 'Agent')
              else w[1] || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.' end
    from (select regexp_split_to_array(nullif(btrim(coalesce(p_name, '')), ''), '\s+') w) s
$$;
revoke all on function public.team_short_name(text) from public, anon;
grant execute on function public.team_short_name(text) to authenticated;

-- Every sale of a team (team_page's rule): a lead marked Sold, or a client submitted without a lead with an AP.
-- Internal: only the functions below call it (no grant to signed-in users).
create or replace function public.team_sales_of(p_team uuid)
returns table (agent uuid, at timestamptz, ap numeric, carrier text, product text)
language sql stable security definer set search_path = public as $$
  select l.assigned_rep_id, coalesce(l.outcome_at, l.created_at), l.sale_ap, nullif(btrim(l.sale_carrier), ''), nullif(btrim(l.sale_product), '')
    from leads l join agent_team_members m on m.agent_id = l.assigned_rep_id and m.team_id = p_team
   where l.outcome = 'sold' and l.lead_type <> 'cancellation'
  union all
  select c.agent_id, c.created_at, c.sale_ap, nullif(btrim(c.carrier_name), ''), nullif(btrim(coalesce(c.sale_product, c.product_name)), '')
    from policies c join agent_team_members m on m.agent_id = c.agent_id and m.team_id = p_team
   where c.sale_ap is not null and c.archived_at is null and c.status::text not in ('Follow-up', 'Not Interested', 'Not Approved')
$$;
revoke all on function public.team_sales_of(uuid) from public, anon, authenticated;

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
    select p.id, coalesce(nullif(btrim(p.full_name), ''), 'Agent') full_name, p.avatar_color, p.id = t.leader_id leader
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
           'leader', r.leader, 'you', r.id = me,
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
revoke all on function public.team_member_page() from public, anon;
grant execute on function public.team_member_page() to authenticated;

commit;
