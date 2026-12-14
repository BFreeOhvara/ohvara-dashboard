-- p1159_team_page — pgTAP checks for 321_p1159_team_page.sql: the Team page's one read (team_page), the team's pending
-- invites (team_invites) and cancelling one (team_invite_cancel). Leaders only; never another team's invites.
--
-- RUN: `npm run test:sql -- supabase/tests/p1159_team_page.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1159000-0000-4000-8000-00000000000a'::uuid, 'p1159_lead@example.invalid', 'Lee Leader'),
               ('a1159000-0000-4000-8000-00000000000b'::uuid, 'p1159_b@example.invalid', 'Ben Agent'),
               ('a1159000-0000-4000-8000-00000000000c'::uuid, 'p1159_c@example.invalid', 'Cara Solo'),
               ('a1159000-0000-4000-8000-00000000000d'::uuid, 'p1159_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none'
 where id in ('a1159000-0000-4000-8000-00000000000a', 'a1159000-0000-4000-8000-00000000000b', 'a1159000-0000-4000-8000-00000000000c');
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1159000-0000-4000-8000-00000000000d';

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

-- Saint Imperial: Lee leads, Ben is on it. Cara is on no team.
select pg_temp.as_user('a1159000-0000-4000-8000-00000000000d');
select public.admin_team_leader_set('a1159000-0000-4000-8000-00000000000a', true, 'Saint Imperial');
select public.admin_team_member_set('a1159000-0000-4000-8000-00000000000b', (select id from public.agent_teams where leader_id = 'a1159000-0000-4000-8000-00000000000a' and kind = 'house'));
select pg_temp.as_owner();

-- P1169: AP is what the agent entered (sale_ap). Ben submitted two clients this month with $1,200 + $600 AP, one Not Approved (doesn't count), one archived.
insert into public.policies (agent_id, client_first_name, client_last_name, status, monthly_premium, created_at, archived_at, sale_ap) values
  ('a1159000-0000-4000-8000-00000000000b', 'Ann', 'A', 'Submitted', 100, now(), null, 1200),
  ('a1159000-0000-4000-8000-00000000000b', 'Bo', 'B', 'In Effect', 50, now(), null, 600),
  ('a1159000-0000-4000-8000-00000000000b', 'Cy', 'C', 'Not Approved', 300, now(), null, 3600),
  ('a1159000-0000-4000-8000-00000000000b', 'Di', 'D', 'Submitted', 400, now(), now(), 4800),
  ('a1159000-0000-4000-8000-00000000000b', 'Ed', 'E', 'Submitted', 999, now() - interval '70 days', null, 11988);

-- Invites: two from Lee's team (one still pending, one used), one admin invite with no team.
insert into public.rep_invites (id, token, role, created_by, channel, invited_email, team_id) values
  ('b1159000-0000-4000-8000-000000000001', 'p1159-t1', 'agent', 'a1159000-0000-4000-8000-00000000000a', 'email', 'new1@example.invalid',
   (select id from public.agent_teams where leader_id = 'a1159000-0000-4000-8000-00000000000a' and kind = 'house')),
  ('b1159000-0000-4000-8000-000000000002', 'p1159-t2', 'agent', 'a1159000-0000-4000-8000-00000000000a', 'sms', null,
   (select id from public.agent_teams where leader_id = 'a1159000-0000-4000-8000-00000000000a' and kind = 'house')),
  ('b1159000-0000-4000-8000-000000000003', 'p1159-t3', 'agent', 'a1159000-0000-4000-8000-00000000000d', 'email', 'other@example.invalid', null);
update public.rep_invites set invited_phone = '+15125550111', used_at = now() where id = 'b1159000-0000-4000-8000-000000000002';

-- ── a. team_page as the leader ────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1159000-0000-4000-8000-00000000000a');
insert into r select 'page', public.team_page();
insert into r select 'inv', public.team_invites();
select pg_temp.as_owner();
select is((select v #>> '{team,name}' from r where k = 'page'), 'Saint Imperial', 'a1 team name from the database');
select is((select v ->> 'role' from r where k = 'page'), 'leader', 'a2 our team: Team Leader');
select is((select jsonb_array_length(v -> 'agents') from r where k = 'page'), 2, 'a3 him and his agent');
create temp table ben as select x from r, jsonb_array_elements(v -> 'agents') x where k = 'page' and x ->> 'name' = 'Ben Agent';
select is((select (x #>> '{month,sales}')::int from ben), 2, 'a4 two sales this month (Not Approved, archived and older ones left out)');
select is((select (x #>> '{month,ap}')::numeric from ben), 1800::numeric, 'a5 AP $1,800 this month');
select is((select (x ->> 'on')::boolean from ben), false, 'a6 nothing on yet');
select is((select (x ->> 'leader')::boolean from ben), false, 'a7 Ben is not the leader');
select ok((select (x ->> 'dialer_minutes_week') is not null from ben), 'a8 Dialer minutes this week given');
select is((select (x ->> 'leader')::boolean from r, jsonb_array_elements(v -> 'agents') x where k = 'page' and x ->> 'name' = 'Lee Leader'), true, 'a9 Lee is marked leader');

-- ── b. invites ────────────────────────────────────────────────────────────────────────────────────────────────────────
select is((select jsonb_array_length(v) from r where k = 'inv'), 1, 'b1 only the pending invite from his team');
select is((select v #>> '{0,to}' from r where k = 'inv'), 'new1@example.invalid', 'b2 with where it went');
select pg_temp.as_user('a1159000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.team_invite_cancel('b1159000-0000-4000-8000-000000000003') $$, 'P0002', null, 'b3 another sender''s invite: not his to cancel');
select throws_ok($$ select public.team_invite_cancel('b1159000-0000-4000-8000-000000000002') $$, 'P0002', null, 'b4 a used invite can''t be cancelled');
select lives_ok($$ select public.team_invite_cancel('b1159000-0000-4000-8000-000000000001') $$, 'b5 cancels his pending invite');
select is(jsonb_array_length(public.team_invites()), 0, 'b6 nothing pending after');
select pg_temp.as_owner();
select ok((select expires_at <= now() from public.rep_invites where id = 'b1159000-0000-4000-8000-000000000001'), 'b7 the invite stops working now');

-- ── c. not a leader / anon ────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1159000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_page() $$, '42501', 'Team leaders only', 'c1 an agent on the team: no team page');
select pg_temp.as_user('a1159000-0000-4000-8000-00000000000c');
select throws_ok($$ select public.team_invites() $$, '42501', 'Team leaders only', 'c2 a solo agent: no invites');
select pg_temp.as_anon();
select throws_ok($$ select public.team_page() $$, '42501', null, 'c3 anon can''t call it');
select throws_ok($$ select public.team_invite_cancel('b1159000-0000-4000-8000-000000000001') $$, '42501', null, 'c4 anon can''t cancel');

select * from finish();
rollback;
