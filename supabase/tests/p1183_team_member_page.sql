-- p1183_team_member_page — pgTAP checks for 339_p1183_team_member_page.sql: team_member_page() is the members' read of
-- their own team only (leaderboard AP + rank, wins, roster with "on a call"), never another team's, never for a solo
-- agent, never billing or leader-only numbers; an agency's members only while it's on. Leader reads stay leaders only.
--
-- RUN: `npm run test:sql -- supabase/tests/p1183_team_member_page.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

-- Lee leads our team (Saint Imperial), Ben is on it. Oscar owns an agency (Rivera Agency), Ana is on it. Cara is solo.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1183000-0000-4000-8000-00000000000a'::uuid, 'p1183_lee@example.invalid', 'Lee Leader'),
               ('a1183000-0000-4000-8000-00000000000b'::uuid, 'p1183_ben@example.invalid', 'Ben van Agent'),
               ('a1183000-0000-4000-8000-00000000000c'::uuid, 'p1183_cara@example.invalid', 'Cara Solo'),
               ('a1183000-0000-4000-8000-00000000000e'::uuid, 'p1183_oscar@example.invalid', 'Oscar Owner'),
               ('a1183000-0000-4000-8000-00000000000f'::uuid, 'p1183_ana@example.invalid', 'Ana Rivera')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none'
 where id::text like 'a1183000-%';
update public.profiles set avatar_color = 'green' where id = 'a1183000-0000-4000-8000-00000000000b';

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

insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values
  ('b1183000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1183000-0000-4000-8000-00000000000a', 'a1183000-0000-4000-8000-00000000000a', 'house', 'active', true),
  ('b1183000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1183000-0000-4000-8000-00000000000e', 'a1183000-0000-4000-8000-00000000000e', 'agency', 'active', true);
select public.agent_team_put('a1183000-0000-4000-8000-00000000000a', 'b1183000-0000-4000-8000-000000000001', 'leader', 'a1183000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1183000-0000-4000-8000-00000000000b', 'b1183000-0000-4000-8000-000000000001', 'admin', 'a1183000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1183000-0000-4000-8000-00000000000e', 'b1183000-0000-4000-8000-000000000002', 'leader', 'a1183000-0000-4000-8000-00000000000e');
select public.agent_team_put('a1183000-0000-4000-8000-00000000000f', 'b1183000-0000-4000-8000-000000000002', 'admin', 'a1183000-0000-4000-8000-00000000000e');

-- Sales: Ben 2 today (1800 + 600, Mutual of Omaha / Term life on the first); Lee 1 today (2000); Ana 1 today (5000);
-- Cara (solo) 1 today. Ben's 2nd sale has no carrier. Lee and Ben tie on 2400 vs 2000? No: Ben 2400 > Lee 2000.
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id,
                          inbound_stage, outcome, outcome_at, sale_ap, sale_carrier, sale_product, created_at)
select l.id::uuid, 'Lead', l.cname, l.phone, 'TX', 'mortgage_protection', 'meta', l.rep::uuid, 'sold', 'sold', now() - interval '1 minute' * l.m, l.ap, l.car, l.prod, now() - interval '3 days'
  from (values
    ('c1183000-0000-4000-8000-000000000001', 'Mary Client', '+15125511831', 'a1183000-0000-4000-8000-00000000000b', 1800::numeric, 'Mutual of Omaha', 'Term life', 5),
    ('c1183000-0000-4000-8000-000000000002', 'Tom Client',  '+15125511832', 'a1183000-0000-4000-8000-00000000000b', 600,           null,              null,        4),
    ('c1183000-0000-4000-8000-000000000003', 'Sue Client',  '+15125511833', 'a1183000-0000-4000-8000-00000000000a', 2000,          'Americo',         'IUL',       3),
    ('c1183000-0000-4000-8000-000000000004', 'Rae Client',  '+15125511834', 'a1183000-0000-4000-8000-00000000000f', 5000,          'Aetna',           'Final expense', 2),
    ('c1183000-0000-4000-8000-000000000005', 'Joe Client',  '+15125511835', 'a1183000-0000-4000-8000-00000000000c', 9000,          'Aflac',           'Term life', 1)
  ) l(id, cname, phone, rep, ap, car, prod, m);

-- ── a. who may call it ────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_anon();
select throws_ok($$ select public.team_member_page() $$, '42501', null, 'a1 signed out: refused');
select pg_temp.as_user('a1183000-0000-4000-8000-00000000000c');
select throws_ok($$ select public.team_member_page() $$, '42501', 'Team members only', 'a2 a solo agent gets nothing');
select pg_temp.as_user('a1183000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_page() $$, '42501', 'Team leaders only', 'a3 a member still can''t read the leader''s team_page');
select throws_ok($$ select public.team_live() $$, '42501', 'Team leaders only', 'a4 a member can''t read team_live (who is on a call with whom)');
select throws_ok($$ select public.team_invites() $$, '42501', null, 'a5 a member can''t read invites');
select throws_ok($$ select * from public.team_sales_of('b1183000-0000-4000-8000-000000000002') $$, '42501', null, 'a6 the internal sales read is not callable');

-- ── b. a member of our team (Ben) ─────────────────────────────────────────────────────────────────────────────────
insert into r select 'ben', public.team_member_page();
select pg_temp.as_owner();
select is((select v #>> '{team,id}' from r where k = 'ben'), 'b1183000-0000-4000-8000-000000000001', 'b1 Ben reads his own team');
select is((select v #>> '{team,name}' from r where k = 'ben'), 'Saint Imperial', 'b2 team name from the database');
select is((select v ->> 'role' from r where k = 'ben'), 'member', 'b3 role member');
select is((select jsonb_array_length(v -> 'agents') from r where k = 'ben'), 2, 'b4 two people on the roster (Lee, Ben)');
select ok(not exists (select 1 from r, jsonb_array_elements(v -> 'agents') x where k = 'ben' and x ->> 'agent_id' in ('a1183000-0000-4000-8000-00000000000f', 'a1183000-0000-4000-8000-00000000000e', 'a1183000-0000-4000-8000-00000000000c')),
          'b5 nobody from another team or solo on Ben''s roster');
select is((select x ->> 'name' from r, jsonb_array_elements(v -> 'agents') x where k = 'ben' and (x ->> 'you')::boolean), 'Ben A.', 'b6 names are First L. (Ben van Agent → Ben A.)');
select is((select (x ->> 'leader')::boolean from r, jsonb_array_elements(v -> 'agents') x where k = 'ben' and x ->> 'name' = 'Lee L.'), true, 'b7 Lee tagged Team Leader');
select is((select x ->> 'avatar_color' from r, jsonb_array_elements(v -> 'agents') x where k = 'ben' and (x ->> 'you')::boolean), 'green', 'b8 avatar colour');
select is((select (x #>> '{today,ap}')::numeric from r, jsonb_array_elements(v -> 'agents') x where k = 'ben' and (x ->> 'you')::boolean), 2400::numeric, 'b9 Ben''s AP today');
select is((select (x #>> '{today,rank}')::int from r, jsonb_array_elements(v -> 'agents') x where k = 'ben' and (x ->> 'you')::boolean), 1, 'b10 Ben is #1 today');
select is((select (x #>> '{week,rank}')::int from r, jsonb_array_elements(v -> 'agents') x where k = 'ben' and x ->> 'name' = 'Lee L.'), 2, 'b11 Lee is #2 this week');
select is((select (x ->> 'on_call')::boolean from r, jsonb_array_elements(v -> 'agents') x where k = 'ben' and (x ->> 'you')::boolean), false, 'b12 on_call is a yes/no');
-- No leader-only numbers on a member's rows.
select is((select count(*) from r, jsonb_array_elements(v -> 'agents') x, jsonb_object_keys(x) key where k = 'ben'
            and key in ('sales', 'appointments', 'dialer_minutes_week', 'dialer_month', 'last_active', 'on', 'joined_at', 'call', 'calls_today')), 0::bigint,
          'b13 no sales counts, appointments, Dialer numbers, last active or call details');
select is((select count(*) from r, jsonb_array_elements(v -> 'agents') x, jsonb_object_keys(x -> 'month') key where k = 'ben' and key not in ('ap', 'rank')), 0::bigint,
          'b14 each period is AP and rank only');
select ok((select not (v ? 'prices') and not (v ? 'roster') and not (v ? 'invites') and not (v ? 'requests') from r where k = 'ben'), 'b15 no billing, invites or requests');
-- Wins: the team's sales, newest first, no client.
select is((select jsonb_array_length(v -> 'wins') from r where k = 'ben'), 3, 'b16 three team wins (Ben 2, Lee 1), not Ana''s or Cara''s');
select is((select v #>> '{wins,0,name}' from r where k = 'ben'), 'Lee L.', 'b17 newest win first');
select is((select w ->> 'carrier' from r, jsonb_array_elements(v -> 'wins') w where k = 'ben' and (w ->> 'ap')::numeric = 1800), 'Mutual of Omaha', 'b18 win has carrier');
select is((select w ->> 'product' from r, jsonb_array_elements(v -> 'wins') w where k = 'ben' and (w ->> 'ap')::numeric = 1800), 'Term life', 'b19 win has product');
select is((select count(*) from r, jsonb_array_elements(v -> 'wins') w, jsonb_object_keys(w) key where k = 'ben'
            and key not in ('agent_id', 'name', 'avatar_color', 'carrier', 'product', 'ap', 'at', 'sources')), 0::bigint, 'b20 no client info on a win (P1188: + sources)');
select ok((select position('Client' in v::text) = 0 and position('+1512551183' in v::text) = 0 from r where k = 'ben'), 'b21 no client name or phone anywhere');
select is((select jsonb_array_length(v #> '{trend,days}') from r where k = 'ben'), 30, 'b22 trend: 30 days');

-- ── c. a member of an agency (Ana): only her agency ───────────────────────────────────────────────────────────────
select pg_temp.as_user('a1183000-0000-4000-8000-00000000000f');
insert into r select 'ana', public.team_member_page();
select pg_temp.as_owner();
select is((select v #>> '{team,name}' from r where k = 'ana'), 'Rivera Agency', 'c1 Ana reads her agency');
select ok(not exists (select 1 from r, jsonb_array_elements(v -> 'agents') x where k = 'ana' and x ->> 'agent_id' in ('a1183000-0000-4000-8000-00000000000a', 'a1183000-0000-4000-8000-00000000000b')),
          'c2 member of team B never sees team A''s people');
select ok(not exists (select 1 from r, jsonb_array_elements(v -> 'wins') w where k = 'ana' and w ->> 'agent_id' <> 'a1183000-0000-4000-8000-00000000000f'),
          'c3 nor team A''s wins');
-- An agency that's paused: its members get nothing.
update public.agent_teams set status = 'paused' where id = 'b1183000-0000-4000-8000-000000000002';
select pg_temp.as_user('a1183000-0000-4000-8000-00000000000f');
select throws_ok($$ select public.team_member_page() $$, 'P0001', 'Your team is off right now', 'c4 a paused agency: refused');

select * from finish();
rollback;
