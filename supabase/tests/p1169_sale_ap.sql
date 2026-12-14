-- p1169_sale_ap — pgTAP checks for 331_p1169_sale_ap.sql: AP asked when a lead is marked Sold (lead_mark_sold), edited
-- later (lead_sale_set, policy_sale_set), my_sales, and team_page's periods (today/week/month/all), no_ap, avatar_color
-- and trend.
--
-- RUN: `npm run test:sql -- supabase/tests/p1169_sale_ap.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1169000-0000-4000-8000-00000000000a'::uuid, 'p1169_lead@example.invalid', 'Lee Leader'),
               ('a1169000-0000-4000-8000-00000000000b'::uuid, 'p1169_b@example.invalid', 'Ben Agent'),
               ('a1169000-0000-4000-8000-00000000000c'::uuid, 'p1169_c@example.invalid', 'Cara Solo'),
               ('a1169000-0000-4000-8000-00000000000d'::uuid, 'p1169_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none'
 where id in ('a1169000-0000-4000-8000-00000000000a', 'a1169000-0000-4000-8000-00000000000b', 'a1169000-0000-4000-8000-00000000000c');
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1169000-0000-4000-8000-00000000000d';
update public.profiles set avatar_color = 'green' where id = 'a1169000-0000-4000-8000-00000000000b';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;

select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon;

select pg_temp.as_user('a1169000-0000-4000-8000-00000000000d');
select public.admin_team_leader_set('a1169000-0000-4000-8000-00000000000a', true, 'Saint Imperial');
select public.admin_team_member_set('a1169000-0000-4000-8000-00000000000b', (select id from public.agent_teams where leader_id = 'a1169000-0000-4000-8000-00000000000a' and kind = 'house'));
select pg_temp.as_owner();

-- Ben's leads: k1/k2 booked (to be sold now), k3 sold 40 days ago with no AP (an old sale), k4 sold 400 days ago with AP.
-- Cara's lead c1 (another agent, not on the team).
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id,
                          inbound_stage, outcome, outcome_at, sale_ap, booking_id, created_at)
select l.id::uuid, 'Lead', 'Lead ' || l.n, l.phone, 'TX', 'mortgage_protection', 'meta', l.rep::uuid, l.stage, l.outcome, l.at, l.ap, null, now() - interval '3 days'
  from (values
    ('c1169000-0000-4000-8000-000000000001', 'k1', '+15125511691', 'a1169000-0000-4000-8000-00000000000b', 'met',    null,   null::timestamptz,              null::numeric),
    ('c1169000-0000-4000-8000-000000000002', 'k2', '+15125511692', 'a1169000-0000-4000-8000-00000000000b', 'met',    null,   null,                           null),
    ('c1169000-0000-4000-8000-000000000003', 'k3', '+15125511693', 'a1169000-0000-4000-8000-00000000000b', 'sold',   'sold', now() - interval '40 days',     null),
    ('c1169000-0000-4000-8000-000000000004', 'k4', '+15125511694', 'a1169000-0000-4000-8000-00000000000b', 'sold',   'sold', now() - interval '400 days',    900),
    ('c1169000-0000-4000-8000-000000000005', 'c1', '+15125511695', 'a1169000-0000-4000-8000-00000000000c', 'booked', null,   null,                           null)
  ) l(id, n, phone, rep, stage, outcome, at, ap);

-- ── a. marking Sold asks for AP ────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1169000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.lead_mark_sold('c1169000-0000-4000-8000-000000000001', null) $$, '22023', 'Add the annual premium (AP)', 'a1 AP is required');
select throws_ok($$ select public.lead_mark_sold('c1169000-0000-4000-8000-000000000001', 0) $$, '22023', null, 'a2 AP above 0');
select throws_ok($$ select public.lead_mark_sold('c1169000-0000-4000-8000-000000000001', 20000000) $$, '22023', null, 'a3 an AP too big is refused');
select pg_temp.as_owner();
select is((select outcome from public.leads where id = 'c1169000-0000-4000-8000-000000000001'), null, 'a4 refused: the lead is not marked sold');
select pg_temp.as_user('a1169000-0000-4000-8000-00000000000b');
select is(public.lead_mark_sold('c1169000-0000-4000-8000-000000000001', 1800.456, ' Mutual of Omaha ', 'Term life', 'Term 20'), 'sold', 'a5 marked Sold with AP');
select public.lead_mark_sold('c1169000-0000-4000-8000-000000000002', 2400);
select pg_temp.as_owner();
select is((select sale_ap from public.leads where id = 'c1169000-0000-4000-8000-000000000001'), 1800.46::numeric(12,2), 'a6 AP saved, two decimals');
select is((select sale_carrier from public.leads where id = 'c1169000-0000-4000-8000-000000000001'), 'Mutual of Omaha', 'a7 carrier trimmed');
select is((select sale_product from public.leads where id = 'c1169000-0000-4000-8000-000000000001'), 'Term life', 'a8 product saved');
select is((select outcome from public.leads where id = 'c1169000-0000-4000-8000-000000000001'), 'sold', 'a9 outcome sold');
select is((select count(*) from public.inbound_events where lead_id = 'c1169000-0000-4000-8000-000000000001' and kind = 'outcome' and label = 'Sold'), 1::bigint, 'a10 the Sold event is logged as before');
select pg_temp.as_user('a1169000-0000-4000-8000-00000000000c');
select throws_ok($$ select public.lead_mark_sold('c1169000-0000-4000-8000-000000000001', 500) $$, '42501', null, 'a11 another agent can''t mark Ben''s lead');

-- ── b. editing AP later ────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1169000-0000-4000-8000-00000000000b');
select public.lead_sale_set('c1169000-0000-4000-8000-000000000003', 600, null, 'Final expense');
select throws_ok($$ select public.lead_sale_set('c1169000-0000-4000-8000-000000000003', -5) $$, '22023', null, 'b1 edit needs a real AP');
select pg_temp.as_owner();
update public.leads set inbound_stage = 'booked', outcome = null where id = 'c1169000-0000-4000-8000-000000000005';
select pg_temp.as_user('a1169000-0000-4000-8000-00000000000c');
select throws_ok($$ select public.lead_sale_set('c1169000-0000-4000-8000-000000000005', 100) $$, '55000', 'Mark it Sold first', 'b2 only a sold lead takes an AP');
select throws_ok($$ select public.lead_sale_set('c1169000-0000-4000-8000-000000000003', 100) $$, '42501', null, 'b3 not another agent''s lead');
select pg_temp.as_owner();
select is((select sale_ap from public.leads where id = 'c1169000-0000-4000-8000-000000000003'), 600::numeric(12,2), 'b4 the old sale now has AP');
select pg_temp.as_anon();
select throws_ok($$ select public.lead_sale_set('c1169000-0000-4000-8000-000000000003', 100) $$, '42501', null, 'b5 signed-out callers refused');

-- A client Ben submitted without a lead, given AP; another of Cara's.
select pg_temp.as_owner();
insert into public.policies (id, agent_id, client_first_name, client_last_name, status, monthly_premium, created_at) values
  ('d1169000-0000-4000-8000-000000000001', 'a1169000-0000-4000-8000-00000000000b', 'Pat', 'P', 'Submitted', 100, now()),
  ('d1169000-0000-4000-8000-000000000002', 'a1169000-0000-4000-8000-00000000000c', 'Cy', 'C', 'Submitted', 100, now());
select pg_temp.as_user('a1169000-0000-4000-8000-00000000000b');
select public.policy_sale_set('d1169000-0000-4000-8000-000000000001', 1200, 'Whole life');
select throws_ok($$ select public.policy_sale_set('d1169000-0000-4000-8000-000000000002', 1200) $$, '42501', null, 'b6 not another agent''s client');
insert into r select 'mine', public.my_sales();
select pg_temp.as_owner();
select is((select jsonb_array_length(v) from r where k = 'mine'), 4, 'b7 my_sales: Ben''s four sold leads');

-- ── c. team_page by period ──────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1169000-0000-4000-8000-00000000000a');
insert into r select 'page', public.team_page();
select pg_temp.as_owner();
create temp table ben as select x from r, jsonb_array_elements(v -> 'agents') x where k = 'page' and x ->> 'name' = 'Ben Agent';
select is((select (x #>> '{today,sales}')::int from ben), 3, 'c1 today: two leads sold + the client submitted');
select is((select (x #>> '{today,ap}')::numeric from ben), 5400.46::numeric, 'c2 today AP 1,800.46 + 2,400 + 1,200');
select is((select (x #>> '{month,sales}')::int from ben), 3, 'c3 the month leaves out the 40-day-old sale');
select is((select (x #>> '{all,sales}')::int from ben), 5, 'c4 all time: five sales');
select is((select (x #>> '{all,ap}')::numeric from ben), 6900.46::numeric, 'c5 all time AP');
select is((select (x ->> 'avatar_color') from ben), 'green', 'c6 the saved avatar colour');
select is((select jsonb_array_length(v #> '{trend,days}') from r where k = 'page'), 30, 'c7 30 days of trend');
select is((select jsonb_array_length(v #> '{trend,months}') from r where k = 'page'), 12, 'c8 12 months of trend');
select is((select (v #>> '{trend,days,29}')::numeric from r where k = 'page'), 5400.46::numeric, 'c9 today''s AP is the trend''s last day');
-- An old sale with no AP counts as a sale with $0 and shows in no_ap.
select pg_temp.as_owner();
update public.leads set sale_ap = null where id = 'c1169000-0000-4000-8000-000000000002';
select pg_temp.as_user('a1169000-0000-4000-8000-00000000000a');
insert into r select 'page2', public.team_page();
select pg_temp.as_owner();
select is((select (x #>> '{today,no_ap}')::int from r, jsonb_array_elements(v -> 'agents') x where k = 'page2' and x ->> 'name' = 'Ben Agent'), 1, 'c10 a sale with no AP is flagged');

select * from finish();
rollback;
