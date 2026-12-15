-- p1184_team_join_link — pgTAP checks for 340_p1184_team_join_link.sql: the permanent team sign-up link. Leaders only
-- see / switch / replace it; codes are never readable directly; a signed-in agent previews then confirms (leaving
-- another team only on confirm); new accounts are put on by the service role; the leader + admins get an alert; an
-- off / replaced / paused-agency link says 'off'; joiners can be removed.
--
-- RUN: `npm run test:sql -- supabase/tests/p1184_team_join_link.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- Lee leads our team (Saint Imperial), Ben is on it. Oscar owns Rivera Agency, Ana is on it. Cara and Dan are solo.
-- Adam is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1184000-0000-4000-8000-00000000000a'::uuid, 'p1184_lee@example.invalid', 'Lee Leader', 'agent'),
               ('a1184000-0000-4000-8000-00000000000b'::uuid, 'p1184_ben@example.invalid', 'Ben Member', 'agent'),
               ('a1184000-0000-4000-8000-00000000000c'::uuid, 'p1184_cara@example.invalid', 'Cara Solo', 'agent'),
               ('a1184000-0000-4000-8000-00000000000d'::uuid, 'p1184_dan@example.invalid', 'Dan Newman', 'agent'),
               ('a1184000-0000-4000-8000-00000000000e'::uuid, 'p1184_oscar@example.invalid', 'Oscar Owner', 'agent'),
               ('a1184000-0000-4000-8000-00000000000f'::uuid, 'p1184_ana@example.invalid', 'Ana Rivera', 'agent'),
               ('a1184000-0000-4000-8000-000000000010'::uuid, 'p1184_adam@example.invalid', 'Adam Admin', 'admin')) u(id, email, name, role);
update public.profiles set is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none'
 where id::text like 'a1184000-%';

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
  ('b1184000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1184000-0000-4000-8000-00000000000a', 'a1184000-0000-4000-8000-00000000000a', 'house', 'active', true),
  ('b1184000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1184000-0000-4000-8000-00000000000e', 'a1184000-0000-4000-8000-00000000000e', 'agency', 'active', true);
select public.agent_team_put('a1184000-0000-4000-8000-00000000000a', 'b1184000-0000-4000-8000-000000000001', 'leader', 'a1184000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1184000-0000-4000-8000-00000000000b', 'b1184000-0000-4000-8000-000000000001', 'admin', 'a1184000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1184000-0000-4000-8000-00000000000e', 'b1184000-0000-4000-8000-000000000002', 'leader', 'a1184000-0000-4000-8000-00000000000e');
select public.agent_team_put('a1184000-0000-4000-8000-00000000000f', 'b1184000-0000-4000-8000-000000000002', 'admin', 'a1184000-0000-4000-8000-00000000000e');

-- 1. Who can see / change the link ----------------------------------------------------------------------------------
select pg_temp.as_anon();
select throws_ok($$ select public.team_join_link() $$, '42501', null, 'anon cannot read a team link');
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000c');
select throws_ok($$ select public.team_join_link() $$, '42501', 'Team Leaders only', 'a solo agent cannot read a team link');
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_join_link() $$, '42501', 'Team Leaders only', 'a team member (not the leader) cannot read it');
select throws_ok($$ select public.team_join_link_set(false) $$, '42501', 'Team Leaders only', 'a team member cannot switch it off');
select throws_ok($$ select public.team_join_link_new() $$, '42501', 'Team Leaders only', 'a team member cannot make a new one');
select throws_ok($$ select * from public.team_join_links $$, '42501', null, 'nobody signed in reads the codes table');
select throws_ok($$ select public.team_link_info('saint-imperial') $$, '42501', null, 'team_link_info is service role only');
select throws_ok($$ select public.team_link_put('a1184000-0000-4000-8000-00000000000b', 'saint-imperial') $$, '42501', null, 'team_link_put is service role only');

select pg_temp.as_user('a1184000-0000-4000-8000-00000000000a');
insert into r select 'lee', public.team_join_link();
select pg_temp.as_owner();
select is((select v->>'code' from r where k = 'lee'), 'saint-imperial', 'our team''s link is its name as a slug');
select is((select (v->>'on')::boolean from r where k = 'lee'), true, 'a new link starts on');
select is((select v->>'team' from r where k = 'lee'), 'Saint Imperial', 'the leader sees the team name');
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000e');
insert into r select 'oscar', public.team_join_link();
select pg_temp.as_owner();
select matches((select v->>'code' from r where k = 'oscar'), '^[0-9a-f]{10}$', 'an agency gets a random code');
select is((select count(*)::int from public.team_join_links), 2, 'asking twice never makes a second link');

-- 2. Opening it -------------------------------------------------------------------------------------------------------
select is(public.team_link_info('Saint-Imperial')->>'state', 'ok', 'codes match whatever the case');
select is(public.team_link_info('nope-nope')->>'state', 'invalid', 'an unknown code is invalid');
select is(public.team_link_info((select v->>'code' from r where k = 'oscar'))->>'owner', 'Oscar', 'an agency link names the owner (first name)');

-- 3. A signed-in agent confirms ----------------------------------------------------------------------------------------
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000c');
select is(public.team_link_join('saint-imperial', false)->>'state', 'ask', 'a solo agent is asked first');
select pg_temp.as_owner();
select is(public.agent_team_of('a1184000-0000-4000-8000-00000000000c'), null, 'previewing changes nothing');
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000c');
select is(public.team_link_join('saint-imperial', true)->>'state', 'joined', 'confirming joins');
select pg_temp.as_owner();
select is(public.agent_team_of('a1184000-0000-4000-8000-00000000000c'), 'b1184000-0000-4000-8000-000000000001'::uuid, 'Cara is on Saint Imperial');
select is((select how from public.agent_team_members where agent_id = 'a1184000-0000-4000-8000-00000000000c'), 'link', 'marked as joined by link');
select is((select title from public.notifications where profile_id = 'a1184000-0000-4000-8000-00000000000a' and type = 'team_link_joined'),
          'New agent joined Saint Imperial: Cara Solo', 'the Team Leader is told');
select is((select count(*)::int from public.notifications where profile_id = 'a1184000-0000-4000-8000-000000000010' and type = 'team_link_joined_admin'),
          1, 'admins are told');
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000c');
select is(public.team_link_join('saint-imperial', true)->>'state', 'here', 'opening it again: already here');

select pg_temp.as_user('a1184000-0000-4000-8000-00000000000f');
insert into r select 'ana', public.team_link_join('saint-imperial', false);
select pg_temp.as_owner();
select is((select v->>'from' from r where k = 'ana'), 'Rivera Agency', 'someone on another team is told which team they''d leave');
select is(public.agent_team_of('a1184000-0000-4000-8000-00000000000f'), 'b1184000-0000-4000-8000-000000000002'::uuid, 'no silent switch');
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000f');
select is(public.team_link_join('saint-imperial', true)->>'state', 'joined', 'confirming moves them');
select pg_temp.as_owner();
select is((select count(*)::int from public.notifications where profile_id = 'a1184000-0000-4000-8000-00000000000e' and title = 'Ana Rivera left your team'),
          1, 'the old team''s leader is told they left');
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000e');
select is(public.team_link_join('saint-imperial', true)->>'state', 'leader', 'a Team Leader can''t join another team by link');

-- 4. Off, on, new ------------------------------------------------------------------------------------------------------
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000a');
select is((public.team_join_link_set(false)->>'on')::boolean, false, 'the leader switches it off');
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000d');
select is(public.team_link_join('saint-imperial', true)->>'state', 'off', 'a switched-off link says off');
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000a');
select public.team_join_link_set(true);
insert into r select 'new', public.team_join_link_new();
select pg_temp.as_owner();
select matches((select v->>'code' from r where k = 'new'), '^saint-imperial-[0-9a-f]{4}$', 'a new link gets a new code');
select is(public.team_link_info('saint-imperial')->>'state', 'off', 'the old code stops working');

-- 5. A new account (claim-invite) and removing them ----------------------------------------------------------------
select is((public.team_link_put('a1184000-0000-4000-8000-00000000000d', (select v->>'code' from r where k = 'new'))->>'ok')::boolean, true, 'a new account goes on the team');
select is(public.agent_team_of('a1184000-0000-4000-8000-00000000000d'), 'b1184000-0000-4000-8000-000000000001'::uuid, 'Dan is on Saint Imperial');
select pg_temp.as_user('a1184000-0000-4000-8000-00000000000a');
select is((public.team_remove_member('a1184000-0000-4000-8000-00000000000d')->>'ok')::boolean, true, 'the leader can remove someone who joined by link');

-- 6. A paused agency's link is off --------------------------------------------------------------------------------------
select pg_temp.as_owner();
update public.agent_teams set status = 'paused', active = false where id = 'b1184000-0000-4000-8000-000000000002';
select is(public.team_link_info((select v->>'code' from r where k = 'oscar'))->>'state', 'off', 'a paused agency''s link is off');

select * from finish();
rollback;
