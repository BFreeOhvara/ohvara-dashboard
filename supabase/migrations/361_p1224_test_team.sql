-- 361_p1224_test_team — a permanent test team for Brayden (Dec 22): Test Agent's old "CC Test Agency" comes back on as OUR kind of team
-- (house: no fee, no period, no renewal), marked is_test, with a second made-up Team Leader and 12 made-up people, one per
-- situation. New team features go here before Saint Imperial.
--   * Never billed: a house team has no plan fee and agency_tick never reads it; test_team_keep holds the plan and period empty;
--     never_bill_test_team drops any charge row for the team or anyone on it before it exists (Stripe only ever hears about
--     charge rows) and turns one that comes back to life into cancelled; billing_customer_of says "no customer".
--   * Separate: agent_team_ours and team_bot_team (Discord, the boards, applications) skip it, the join list and the admin
--     team lists leave it out, its sign-up links don't work in public, and agents on either side can't read each other's profile.
--   * admin_test_team_reset(): the 12 people again, dates moved to today, Athena's check-in straight after.
--   * admin_test_team_answer(): the second leader answers the first open question, the same way a tap does.
-- Test Agent must stay is_test = false (is_demo = true): an is_test login only sees sample info.
-- Tests: supabase/tests/p1224_test_team.sql.

-- 1. The mark -------------------------------------------------------------------------------------------------------
alter table public.agent_teams add column if not exists is_test boolean not null default false;
create unique index if not exists agent_teams_one_test on public.agent_teams ((true)) where is_test;
comment on column public.agent_teams.is_test is 'P1224: the one test team. No fee, never billed, never on a board, in Discord or in an admin list.';

create or replace function public.test_team_id()
returns uuid language sql stable security definer set search_path = public as $$ select id from agent_teams where is_test $$;
create or replace function public.on_test_team(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from agent_teams t where t.is_test
    and (t.leader_id = p_user or exists (select 1 from agent_team_members m where m.team_id = t.id and m.agent_id = p_user)))
$$;
-- null = the signed-in person isn't an agent (admins and VAs aren't behind the wall)
create or replace function public.my_test_side()
returns boolean language sql stable security definer set search_path = public as $$
  select case when (select role::text from profiles where id = auth.uid()) = 'agent' then on_test_team(auth.uid()) end
$$;
revoke execute on function public.test_team_id(), public.on_test_team(uuid), public.my_test_side() from public, anon;
grant execute on function public.test_team_id(), public.on_test_team(uuid), public.my_test_side() to authenticated, service_role;

-- 2. Never billed ---------------------------------------------------------------------------------------------------
create or replace function public.test_team_keep()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.is_test then new.is_test := true; end if;
  if new.is_test then
    new.kind := 'house'; new.status := 'active'; new.plan_cents := null; new.period_start := null; new.period_end := null;
    new.grace_until := null; new.reminded_for := null; new.ended_at := null; new.end_reason := null;
  end if;
  return new;
end; $$;
drop trigger if exists test_team_keep on public.agent_teams;
create trigger test_team_keep before insert or update on public.agent_teams for each row execute function public.test_team_keep();

create or replace function public.never_bill_test_team()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not (coalesce(new.team_id = test_team_id(), false) or on_test_team(new.agent_id) or on_test_team(new.payer_id)) then return new; end if;
  if tg_op = 'INSERT' then return null; end if;
  if new.status in ('due', 'processing', 'awaiting', 'failed') then new.status := 'cancelled'; end if;
  return new;
end; $$;
-- named to run before every other charge trigger
drop trigger if exists a_never_bill_test_team on public.lead_spend_charges;
create trigger a_never_bill_test_team before insert or update on public.lead_spend_charges
  for each row execute function public.never_bill_test_team();
revoke execute on function public.test_team_keep(), public.never_bill_test_team() from public, anon, authenticated;

-- 3. Separate ---------------------------------------------------------------------------------------------------------
-- The live functions, each with only the is_test part added.
CREATE OR REPLACE FUNCTION public.agent_team_ours()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select id from agent_teams where active and kind = 'house' and not is_test
   order by (lower(btrim(name)) = 'saint imperial') desc, created_at
   limit 1
$function$;

CREATE OR REPLACE FUNCTION public.team_bot_team(p_team uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(p_team, (select id from agent_teams where kind = 'house' and active and not is_test order by created_at limit 1))
$function$;

CREATE OR REPLACE FUNCTION public.leader_link_live(p_slug text)
 RETURNS leader_links
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.* from leader_links l join agent_teams t on t.id = l.team_id
   where l.slug = lower(btrim(coalesce(p_slug, ''))) and l.is_on and l.retired_at is null and t.active and t.kind = 'house' and not t.is_test
     and l.leader_id in (select team_leaders(l.team_id))
$function$;

CREATE OR REPLACE FUNCTION public.my_team()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    into teams from agent_teams x join profiles p on p.id = x.leader_id where x.active and x.kind = 'house' and not x.is_test and not on_test_team(me);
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
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_teams()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s agent_team_settings; va jsonb; m0 date := date_trunc('month', billing_today())::date;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into s from agent_team_settings where id;
  va := coalesce(admin_va_minutes(null)->'agents', '[]'::jsonb);
  return jsonb_build_object(
    'settings', to_jsonb(s) - 'id',
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'active', t.active, 'leader_id', t.leader_id,
               'leader', coalesce(nullif(btrim(lp.full_name), ''), 'Leader'),
               'pending', (select count(*) from agent_team_requests r where r.team_id = t.id and r.status = 'pending')) order by t.created_at)
             from agent_teams t join profiles lp on lp.id = t.leader_id where t.kind = 'house' and not t.is_test), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(x order by x->>'name') from (
      select jsonb_build_object('agent_id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'), 'team_id', m.team_id,
        'how', m.how, 'joined_at', m.joined_at,
        'clients', (billing_client_counts(p.id)->>'total')::int,
        'servicing', servicing_active(p.id),
        'va_minutes', coalesce((select (a->>'minutes')::int from jsonb_array_elements(va) a where a->>'agent_id' = p.id::text), 0),
        'va_cost_cents', coalesce((select (a->>'va_cost_cents')::int from jsonb_array_elements(va) a where a->>'agent_id' = p.id::text), 0),
        'cell', (select call_phone is not null from deedstone_agent_lines where agent_id = p.id),
        'number', (select jsonb_build_object('id', n.id, 'phone', n.phone, 'registration', n.registration, 'registration_at', n.registration_at,
                     'twilio', n.twilio_sid is not null)
                     from deedstone_numbers n where n.pool = 'team' and n.active and n.agent_id = p.id),
        'calls_30d', cs.n, 'answered_30d', cs.answered, 'minutes_month', cs.mins) x
        from agent_team_members m join profiles p on p.id = m.agent_id join agent_teams tt on tt.id = m.team_id and tt.kind = 'house' and not tt.is_test
        cross join lateral (
          select count(*) filter (where c.created_at > now() - interval '30 days' and c.direction = 'out') n,
                 count(*) filter (where c.created_at > now() - interval '30 days' and c.direction = 'out' and c.connected_at is not null) answered,
                 round(coalesce(sum(extract(epoch from (coalesce(c.ended_at, now()) - c.connected_at)) / 60.0)
                   filter (where c.connected_at is not null and (c.created_at at time zone 'America/Chicago')::date >= m0), 0))::int mins
            from deedstone_calls c where c.agent_id = p.id and c.conference is not null) cs) s), '[]'::jsonb),
    'agents', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), p.email)) order by p.full_name)
             from profiles p where p.role::text = 'agent' and coalesce(p.is_active, true) and not coalesce(p.is_demo, false)
               and p.deleted_at is null), '[]'::jsonb),
    'cost', jsonb_build_object('per_min', s.cost_in_min + s.cost_out_min + 2 * s.cost_conf_min,
                               'coach_per_min', s.cost_in_min + s.cost_conf_min, 'number_month', s.cost_number_month));
end; $function$;

CREATE OR REPLACE FUNCTION public.team_applications_open()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.first_name || ' ' || a.last_name,
           'email', a.email, 'phone', a.phone, 'state', a.state, 'licensed', a.licensed, 'years', a.years, 'note', a.note,
           'team', t.name, 'at', a.created_at) order by a.created_at)
    from team_applications a join agent_teams t on t.id = a.team_id
   where a.status = 'pending' and t.kind = 'house' and not t.is_test), '[]'::jsonb);
end; $function$;

CREATE OR REPLACE FUNCTION public.team_recruits()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := auth.uid(); adm boolean := is_admin(); tid uuid := team_recruit_team();
begin
  if me is null or (not adm and tid is null) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'me', me,
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name)
                           from profiles p where p.id in (select team_leaders(coalesce(tid, agent_team_ours())))), '[]'::jsonb),
    'apps', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'first', a.first_name, 'last', a.last_name, 'name', a.first_name || ' ' || a.last_name,
        'email', a.email, 'phone', a.phone, 'state', a.state, 'licensed', a.licensed, 'path', a.path, 'years', a.years,
        'note', a.note, 'source', a.source, 'utm', a.utm, 'at', a.created_at, 'stage', a.stage, 'stage_at', a.stage_at,
        'status', a.status, 'invited', a.invite_id is not null, 'team', t.name,
        'assigned_to', a.assigned_to, 'assigned_name', ap.full_name,
        'log', coalesce((select jsonb_agg(jsonb_build_object('at', g.at, 'by', g.by_name, 'kind', g.kind, 'from', g.from_stage,
                                 'to', g.to_stage, 'note', g.note) order by g.at desc, g.id desc)
                           from team_application_log g where g.application_id = a.id), '[]'::jsonb))
        order by a.created_at desc)
      from team_applications a join agent_teams t on t.id = a.team_id left join profiles ap on ap.id = a.assigned_to
     where t.kind = 'house' and (adm and not t.is_test or a.team_id = tid)), '[]'::jsonb));
end; $function$;

CREATE OR REPLACE FUNCTION public.recruit_calls(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := auth.uid(); adm boolean := is_admin(); tid uuid := team_recruit_team();
begin
  if me is null or (not adm and tid is null) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  return jsonb_build_object('me', me, 'admin', adm, 'leader', tid is not null,
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name)
                           from profiles p where p.id in (select team_leaders(coalesce(tid, agent_team_ours())))), '[]'::jsonb),
    'calls', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'at', c.starts_at, 'minutes', c.minutes, 'tz', c.tz, 'owner_id', c.owner_id, 'owner_name', op.full_name,
        'claimed_at', c.claimed_at, 'outcome', c.outcome, 'created_at', c.created_at, 'moved_at', c.moved_at,
        'app', jsonb_build_object('id', a.id, 'first', a.first_name, 'name', a.first_name || ' ' || a.last_name, 'email', a.email,
                 'phone', a.phone, 'state', a.state, 'licensed', a.licensed, 'path', a.path, 'years', a.years, 'note', a.note,
                 'source', a.source, 'utm', a.utm, 'stage', a.stage, 'status', a.status),
        'requests', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'from_id', q.from_id, 'from_name', fp.full_name, 'at', q.created_at)
                                 order by q.created_at)
                                from recruit_call_requests q join profiles fp on fp.id = q.from_id
                               where q.call_id = c.id and q.status = 'pending'), '[]'::jsonb))
        order by c.starts_at)
      from recruit_calls c join team_applications a on a.id = c.application_id join agent_teams t on t.id = c.team_id
      left join profiles op on op.id = c.owner_id
     where c.status = 'booked' and t.kind = 'house' and (adm and not t.is_test or c.team_id = tid)
       and c.starts_at >= coalesce(p_from, now() - interval '14 days') and c.starts_at < coalesce(p_to, now() + interval '30 days')), '[]'::jsonb));
end; $function$;

CREATE OR REPLACE FUNCTION public.billing_customer_of(p_agent uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select stripe_customer_id from profiles where id = p_agent and role = 'agent' and not on_test_team(p_agent)
$function$;

drop policy if exists agent_teams_read on public.agent_teams;
create policy agent_teams_read on public.agent_teams for select to authenticated using (is_admin() and not is_test);
drop policy if exists agent_team_members_read on public.agent_team_members;
create policy agent_team_members_read on public.agent_team_members for select to authenticated
  using (is_admin() and team_id is distinct from (select public.test_team_id()));
drop policy if exists profiles_test_team_wall on public.profiles;
create policy profiles_test_team_wall on public.profiles as restrictive for select to authenticated using (
  id = auth.uid() or role::text <> 'agent' or (select public.my_test_side()) is null
  or public.on_test_team(id) = (select public.my_test_side()));

-- 4. The 12 people, with today's dates --------------------------------------------------------------------------------------
create or replace function public.test_team_fill()
returns void language plpgsql security definer set search_path = public as $$
declare
  tid uuid := test_team_id(); own uuid; two uuid; own_name text; two_name text; tz text := 'America/Chicago';
  d date := (now() at time zone 'America/Chicago')::date; h int := extract(hour from now() at time zone 'America/Chicago');
  dow int := extract(dow from now() at time zone 'America/Chicago'); x jsonb; ago int; at0 timestamptz; prefs jsonb;
  lead_states text[] := array['AL','AZ','CO','FL','GA','MD','MI','MS','NV','NM','NC','OH','PA','SC','TN','TX','VA'];
  ok3 jsonb; ok4 jsonb;
begin
  if tid is null then raise exception 'No test team yet' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  select leader_id into own from agent_teams where id = tid;
  select id into two from profiles where email = 'test-leader-2@ohvara.internal';
  select full_name into own_name from profiles where id = own; select full_name into two_name from profiles where id = two;

  update agent_teams set active = true where id = tid and not active;
  insert into agent_team_members (agent_id, team_id, how, added_by, role) values (own, tid, 'leader', own, 'leader'), (two, tid, 'admin', own, 'leader')
  on conflict (agent_id) do update set team_id = excluded.team_id, role = 'leader';
  update agent_team_members set role = 'leader' where team_id = tid and agent_id = two and role <> 'leader';   -- moving teams makes someone a member first
  insert into team_ai (team_id, is_on, cap_cents) values (tid, true, 500) on conflict (team_id) do update set is_on = true;

  -- what she spent this month stays: the cap has to keep counting
  delete from team_ai_messages where team_id = tid; delete from team_ai_actions where team_id = tid; delete from team_ai_asks where team_id = tid;
  delete from team_ai_todos where team_id = tid; delete from team_ai_prefs where team_id = tid;
  delete from team_people where team_id = tid; delete from team_wins where team_id = tid; delete from team_wa_senders where team_id = tid;
  insert into team_tracker_settings (team_id, rules, imports) values (tid, '{}', jsonb_build_object(
    'contracting', jsonb_build_object('at', now() - interval '1 day', 'by', own_name), 'agent360', jsonb_build_object('at', now() - interval '1 day', 'by', own_name)))
  on conflict (team_id) do update set rules = excluded.rules, imports = excluded.imports, updated_at = now();

  ok3 := jsonb_build_array(jsonb_build_object('name', 'Americo', 'status', 'Completed', 'at', d - 20), jsonb_build_object('name', 'Corebridge', 'status', 'Completed', 'at', d - 18),
                           jsonb_build_object('name', 'Mutual of Omaha', 'status', 'Partial', 'at', d - 20));
  ok4 := ok3 || jsonb_build_array(jsonb_build_object('name', 'Foresters', 'status', 'Completed', 'at', d - 15));

  -- [who, step, days in it, handler (1 = Test Agent, 2 = the second leader), the rest]
  for x in select * from jsonb_array_elements(jsonb_build_array(
    jsonb_build_object('n', 'Tasha Monroe', 'p', 31, 's', 'applied', 'a', 0),
    jsonb_build_object('n', 'Devon Pryor', 'p', 32, 's', 'call', 'a', 1, 'h', 1),
    -- past the week-2 cutoff, no exam; shares a first name with the one testing today
    jsonb_build_object('n', 'Marcus Dunn', 'p', 33, 's', 'studying', 'a', 17, 'h', 2, 'pct', 35, 'dates', jsonb_build_object('course_start', d - 17), 'did', array['course_start']),
    jsonb_build_object('n', 'Marcus Bell', 'p', 34, 's', 'exam', 'a', 5, 'h', 1, 'pct', 100,
      'dates', jsonb_build_object('course_start', d - 13, 'exam_at', d || 'T09:00'), 'did', array['course_start', 'exam_booked']),
    jsonb_build_object('n', 'Priya Nolan', 'p', 35, 's', 'exam', 'a', 3, 'h', 2, 'pct', 100,
      'dates', jsonb_build_object('course_start', d - 11, 'exam_at', (d + 1) || 'T14:00'), 'did', array['course_start', 'exam_booked']),
    jsonb_build_object('n', 'Caleb Stroud', 'p', 36, 's', 'passed', 'a', 1, 'h', 1, 'pct', 100,
      'dates', jsonb_build_object('course_start', d - 15, 'exam_at', (d - 1) || 'T10:00', 'exam_result', 'passed', 'exam_result_at', d - 1), 'did', array['course_start', 'exam_booked', 'exam_passed']),
    jsonb_build_object('n', 'Simone Hartley', 'p', 37, 's', 'npn', 'a', 6, 'h', 2, 'pct', 100,
      'dates', jsonb_build_object('exam_result', 'passed', 'exam_result_at', d - 9, 'fingerprints_at', d - 7, 'fingerprints_done', d - 7, 'license_at', d - 7, 'npn_applied_at', d - 6),
      'did', array['exam_passed', 'fingerprints_booked', 'fingerprints_done', 'license', 'npn_applied']),
    -- stuck on carriers
    jsonb_build_object('n', 'Gavin Ortega', 'p', 38, 's', 'contracting', 'a', 20, 'h', 1, 'npn', '99900038', 'st', 7,
      'dates', jsonb_build_object('npn_at', d - 21, 'eterna_at', d - 20), 'cars', jsonb_build_array(
        jsonb_build_object('name', 'Americo', 'status', 'Sent to Carrier', 'at', d - 16), jsonb_build_object('name', 'Mutual of Omaha', 'status', 'Partial', 'at', d - 18),
        jsonb_build_object('name', 'Corebridge', 'status', 'Sent to Producer', 'at', d - 9), jsonb_build_object('name', 'Ethos', 'status', 'Not Started', 'at', null))),
    jsonb_build_object('n', 'Nadia Voss', 'p', 39, 's', 'academy', 'a', 5, 'h', 2, 'npn', '99900039', 'st', 12, 'cars', ok3,
      'dates', jsonb_build_object('npn_at', d - 24, 'eterna_at', d - 22), 'did', array['state_proof', 'prework', 'expectations'], 'train', array[(d - 3)::text, (d - 4)::text]),
    jsonb_build_object('n', 'Victor Lang', 'p', 40, 's', 'signoff', 'a', 3, 'h', 1, 'npn', '99900040', 'st', 15, 'cars', ok4,
      'dates', jsonb_build_object('npn_at', d - 30, 'eterna_at', d - 28, 'orientation_at', d + 6), 'did', array['crm', 'state_proof', 'prework', 'expectations'], 'train', array[(d - 1)::text, (d - 2)::text, (d - 3)::text, (d - 4)::text, (d - 5)::text]),
    -- selling, and gone quiet
    jsonb_build_object('n', 'Jada Whitfield', 'p', 41, 's', 'selling', 'a', 60, 'h', 2, 'npn', '99900041', 'st', 17, 'cars', ok4,
      'dates', jsonb_build_object('live_at', d - 58), 'stats', jsonb_build_object('close', 19, 'calls', 140, 'm3', 84)),
    jsonb_build_object('n', 'Owen Pratt', 'p', 42, 's', 'selling', 'a', 70, 'h', 1, 'npn', '99900042', 'st', 14, 'cars', ok4,
      'dates', jsonb_build_object('live_at', d - 66), 'stats', jsonb_build_object('close', 11, 'calls', 72, 'm3', 71)))) loop
    ago := (x ->> 'a')::int; at0 := now() - make_interval(days => ago);
    insert into team_people (team_id, name, phone, email, npn, program, step, step_at, step_dates, dates, done, carriers, states, stats, training, course_pct, handler,
                             sender_keys, confirmed_at, confirmed_by, imported_at, created_at)
    values (tid, x ->> 'n', '+151255501' || (x ->> 'p'), lower(replace(x ->> 'n', ' ', '.')) || '@example.com', x ->> 'npn', case when x ? 'npn' then 'Spark' end,
            x ->> 's', at0, jsonb_build_object(x ->> 's', at0), coalesce(x -> 'dates', '{}'),
            coalesce((select jsonb_object_agg(k, jsonb_build_object('at', at0, 'by', own_name)) from jsonb_array_elements_text(x -> 'did') k), '{}'),
            coalesce(x -> 'cars', '[]'), lead_states[1:(x ->> 'st')::int], x -> 'stats', coalesce((select array_agg(k) from jsonb_array_elements_text(x -> 'train') k), '{}'), (x ->> 'pct')::int,
            case x ->> 'h' when '1' then own when '2' then two end,
            case when x ->> 's' = 'selling' then array['+151255501' || (x ->> 'p')] else '{}' end,
            at0, case x ->> 'h' when '2' then two_name else own_name end, case when x ? 'cars' then now() - interval '1 day' end, at0);
  end loop;
  insert into team_people_log (person_id, at, by_name, kind, text)
  select id, step_at, confirmed_by, 'step', 'Moved to ' || team_step_word(step) from team_people where team_id = tid;

  -- sales, on their WhatsApp numbers; already "gone" for Discord, so nothing could post them
  insert into team_wa_senders (team_id, sender_key, real_name, named_via, first_at, last_at)
  select tid, sender_keys[1], name, 'self', step_at, now() from team_people where team_id = tid and step = 'selling';
  insert into team_wins (team_id, source_msg_id, sender_key, sender_name, carrier, ap, posted_at, discord_state)
  select tid, 'TEST-' || gen_random_uuid(), k, w, c, a, now() - make_interval(hours => hrs), 'gone'
    from (values ('+15125550141', 'Jada Whitfield', 'Americo', 1284.00, 2), ('+15125550141', 'Jada Whitfield', 'Mutual of Omaha', 1920.00, 26), ('+15125550141', 'Jada Whitfield', 'Corebridge', 1104.00, 124),
                 ('+15125550141', 'Jada Whitfield', 'Americo', 1560.00, 270), ('+15125550142', 'Owen Pratt', 'Americo', 980.00, 388), ('+15125550142', 'Owen Pratt', 'Foresters', 1340.00, 560)) v(k, w, c, a, hrs);

  -- Her check-in comes right after a reset. Outside her normal hours the test leaders get no quiet time, so that still holds.
  prefs := case when h between 9 and 20 and dow <> 0 then '{}'::jsonb else '{"hour":0,"quiet_from":0,"quiet_to":0,"days":[0,1,2,3,4,5,6]}'::jsonb end;
  insert into team_ai_prefs (team_id, leader_id, prefs, tz) values (tid, own, prefs, tz), (tid, two, prefs, tz);
end; $$;
revoke execute on function public.test_team_fill() from public, anon, authenticated;

-- 5. The admin's two buttons ------------------------------------------------------------------------------------------------
create or replace function public.admin_test_team()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tid uuid := test_team_id(); two uuid;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if tid is null then return jsonb_build_object('on', false); end if;
  select id into two from profiles where email = 'test-leader-2@ohvara.internal';
  return (select jsonb_build_object('on', t.active, 'name', t.name, 'leader', (select full_name from profiles where id = t.leader_id), 'second', (select full_name from profiles where id = two),
    'people', (select count(*) from team_people p where p.team_id = tid and p.out is null),
    'open', (select count(*) from team_ai_asks k where k.team_id = tid and k.status = 'open'),
    'charges', (select count(*) from lead_spend_charges c where (c.team_id = tid or on_test_team(c.agent_id) or on_test_team(c.payer_id)) and c.status <> 'cancelled'),
    'athena', (select is_on from team_ai where team_id = tid), 'cap', (select cap_cents from team_ai where team_id = tid), 'spent', round(team_ai_spent(tid) / 10000.0, 1),
    'reset_at', (select max(at) from agent_team_log where team_id = tid and what = 'test_reset')) from agent_teams t where t.id = tid);
end; $$;

create or replace function public.admin_test_team_reset()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  perform test_team_fill();
  insert into agent_team_log (team_id, what, by_id) values (test_team_id(), 'test_reset', auth.uid());
  perform team_ai_kick();
  return admin_test_team();
end; $$;

create or replace function public.admin_test_team_answer()
returns jsonb language plpgsql security definer set search_path = public as $$
declare tid uuid := test_team_id(); own uuid; two uuid; two_name text; q team_ai_asks; a jsonb; r jsonb; said text; nxt text; chg jsonb := '[]'; was text := current_setting('request.jwt.claims', true);
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select leader_id into own from agent_teams where id = tid;
  select id, full_name into two, two_name from profiles where email = 'test-leader-2@ohvara.internal';
  -- the first open question as Test Agent sees them
  select k.* into q from team_ai_messages m cross join lateral jsonb_array_elements(m.cards) with ordinality c(card, n)
    join team_ai_asks k on k.team_id = tid and k.ask_key = c.card ->> 'ask_id' and k.status = 'open'
   where m.team_id = tid and m.leader_id = own order by m.at desc, c.n limit 1;
  if q.ask_key is null then raise exception 'No open question right now. Reset the test team, then try again in a minute.' using errcode = 'P0001'; end if;
  if jsonb_typeof(q.ask -> 'rows') = 'array' then
    r := q.ask -> 'rows' -> 0; said := (r ->> 'label') || ': Done';
    chg := jsonb_build_array(jsonb_build_object('carrier', jsonb_build_object('name', r ->> 'id', 'status', 'Completed')));
  else
    select x into a from jsonb_array_elements(q.ask -> 'answers') with ordinality z(x, n) where jsonb_typeof(x -> 'changes') = 'array' and x ->> 'id' <> 'remove' order by n limit 1;
    if a is null then select x into a from jsonb_array_elements(q.ask -> 'answers') with ordinality z(x, n) where x ? 'again' and not x ? 'unsure' order by n limit 1; end if;
    if a is null then select x into a from jsonb_array_elements(q.ask -> 'answers') with ordinality z(x, n) where not x ? 'date' and not x ? 'words' and not x ? 'draft' and x ->> 'id' <> 'remove' order by n limit 1; end if;
    if a is null then raise exception '% needs a day picked for this one. Answer it yourself, then try the next.', two_name using errcode = 'P0001'; end if;
    said := a ->> 'label'; chg := coalesce(a -> 'changes', '[]');
    nxt := case when a ? 'again' then ((now() at time zone 'America/Chicago')::date + (a ->> 'again')::int)::text end;
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', two, 'role', 'authenticated')::text, true);
  perform team_ai_answer(q.ask_key, said, nxt, case when jsonb_array_length(chg) > 0
    then jsonb_build_array(jsonb_build_object('person_id', coalesce(a ->> 'person_id', q.person_id::text), 'changes', chg)) else '[]'::jsonb end);
  perform set_config('request.jwt.claims', coalesce(was, ''), true);
  return admin_test_team() || jsonb_build_object('answered', jsonb_build_object('ask', q.ask ->> 'text', 'said', said, 'by', two_name));
end; $$;
revoke execute on function public.admin_test_team(), public.admin_test_team_reset(), public.admin_test_team_answer() from public, anon;
grant execute on function public.admin_test_team(), public.admin_test_team_reset(), public.admin_test_team_answer() to authenticated;

-- 6. Turn it on. Only where Test Agent's old agency exists (the live database). ------------------------------------------------------
-- The second leader has no password and no way to sign in; is_test keeps the account out of every list.
do $$
declare tid uuid := 'bd8e5c95-dbef-46df-bc48-4bafbb1ce654'; own uuid := '3f2b2df7-40b1-4921-80e2-09981c819642'; two uuid := '7e570000-0000-4000-8000-000000000002';
begin
  if not exists (select 1 from agent_teams where id = tid and leader_id = own) then return; end if;
  if not exists (select 1 from auth.users where id = two) then
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', two, 'authenticated', 'authenticated', 'test-leader-2@ohvara.internal', '', now(),
            '{"provider":"email","providers":["email"],"role":"agent"}', '{"full_name":"Casey Rivers"}', now(), now(), '', '', '', '');
  end if;
  update profiles set is_test = true, timezone = 'America/Chicago' where id = two;
  update agent_teams set is_test = true, active = true where id = tid;
  insert into agent_team_log (team_id, agent_id, what, detail) values (tid, own, 'test_grant', '{"why":"P1224: permanent test team, no fee, never billed"}');
  perform test_team_fill();
end $$;
