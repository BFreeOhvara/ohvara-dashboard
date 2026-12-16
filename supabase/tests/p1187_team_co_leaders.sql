-- p1187_team_co_leaders — pgTAP checks for 342_p1187_team_co_leaders.sql: more than one Team Leader. A leader can make
-- any teammate a Team Leader (and remove that again); members can't; nobody can demote or remove the owner; co-leaders
-- get every leader RPC but never the owner's billing; a leader of team A can't touch team B; alerts go to every leader.
--
-- RUN: `npm run test:sql -- supabase/tests/p1187_team_co_leaders.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

-- Saint Imperial (our team): Lee owns it; Ross, Cara, Dan are on it. Rivera Agency: Oscar owns it, Ana is on it.
-- Sam is solo, Nia joins later. Adam is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1187000-0000-4000-8000-00000000000a'::uuid, 'p1187_lee@example.invalid', 'Lee Owner', 'agent'),
               ('a1187000-0000-4000-8000-00000000000b'::uuid, 'p1187_ross@example.invalid', 'Ross Second', 'agent'),
               ('a1187000-0000-4000-8000-00000000000c'::uuid, 'p1187_cara@example.invalid', 'Cara Third', 'agent'),
               ('a1187000-0000-4000-8000-00000000000d'::uuid, 'p1187_dan@example.invalid', 'Dan Fourth', 'agent'),
               ('a1187000-0000-4000-8000-00000000000e'::uuid, 'p1187_oscar@example.invalid', 'Oscar Owner', 'agent'),
               ('a1187000-0000-4000-8000-00000000000f'::uuid, 'p1187_ana@example.invalid', 'Ana Rivera', 'agent'),
               ('a1187000-0000-4000-8000-000000000011'::uuid, 'p1187_sam@example.invalid', 'Sam Solo', 'agent'),
               ('a1187000-0000-4000-8000-000000000012'::uuid, 'p1187_nia@example.invalid', 'Nia Newman', 'agent'),
               ('a1187000-0000-4000-8000-000000000010'::uuid, 'p1187_adam@example.invalid', 'Adam Admin', 'admin')) u(id, email, name, role);
update public.profiles set is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none'
 where id::text like 'a1187000-%';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.role_of(u uuid) returns text language sql as $$ select role from public.agent_team_members where agent_id = u $$;
create function pg_temp.notes(u uuid, t text) returns int language sql as $$
  select count(*)::int from public.notifications where profile_id = u and type = t
$$;

select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon;

insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values
  ('b1187000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1187000-0000-4000-8000-00000000000a', 'a1187000-0000-4000-8000-00000000000a', 'house', 'active', true),
  ('b1187000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1187000-0000-4000-8000-00000000000e', 'a1187000-0000-4000-8000-00000000000e', 'agency', 'active', true);
select public.agent_team_put('a1187000-0000-4000-8000-00000000000a', 'b1187000-0000-4000-8000-000000000001', 'leader', 'a1187000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1187000-0000-4000-8000-00000000000b', 'b1187000-0000-4000-8000-000000000001', 'invite', 'a1187000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1187000-0000-4000-8000-00000000000c', 'b1187000-0000-4000-8000-000000000001', 'invite', 'a1187000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1187000-0000-4000-8000-00000000000d', 'b1187000-0000-4000-8000-000000000001', 'invite', 'a1187000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1187000-0000-4000-8000-00000000000e', 'b1187000-0000-4000-8000-000000000002', 'leader', 'a1187000-0000-4000-8000-00000000000e');
select public.agent_team_put('a1187000-0000-4000-8000-00000000000f', 'b1187000-0000-4000-8000-000000000002', 'admin', 'a1187000-0000-4000-8000-00000000000e');

-- 1. Roles ---------------------------------------------------------------------------------------------------------
select is(pg_temp.role_of('a1187000-0000-4000-8000-00000000000a'), 'leader', 'the owner''s row is a leader');
select is(pg_temp.role_of('a1187000-0000-4000-8000-00000000000b'), 'member', 'everyone else starts as a member');
select throws_ok($$ update public.agent_team_members set role = 'boss' where agent_id = 'a1187000-0000-4000-8000-00000000000b' $$,
  '23514', null, 'role is leader or member only');
update public.agent_team_members set role = 'member' where agent_id = 'a1187000-0000-4000-8000-00000000000a';
select is(pg_temp.role_of('a1187000-0000-4000-8000-00000000000a'), 'leader', 'the owner can''t be set to member, even directly');

-- 2. Who can make leaders --------------------------------------------------------------------------------------------
select pg_temp.as_anon();
select throws_ok($$ select public.team_leader_set('a1187000-0000-4000-8000-00000000000b', true) $$, '42501', null, 'anon can''t');
select pg_temp.as_user('a1187000-0000-4000-8000-000000000011');
select throws_ok($$ select public.team_leader_set('a1187000-0000-4000-8000-00000000000b', true) $$, '42501', 'Team Leaders only', 'a solo agent can''t');
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_leader_set('a1187000-0000-4000-8000-00000000000c', true) $$, '42501', 'Team Leaders only', 'a member can''t promote');
select throws_ok($$ select public.team_leader_set('a1187000-0000-4000-8000-00000000000b', true) $$, '42501', 'Team Leaders only', 'a member can''t promote themselves');
select throws_ok($$ select public.team_page() $$, '42501', 'Team leaders only', 'a member has no leader page yet');

select pg_temp.as_user('a1187000-0000-4000-8000-00000000000a');
select is((public.team_leader_set('a1187000-0000-4000-8000-00000000000b', true)->>'changed')::boolean, true, 'the owner makes Ross a Team Leader');
select pg_temp.as_owner();
select is(pg_temp.role_of('a1187000-0000-4000-8000-00000000000b'), 'leader', 'Ross is a leader');
select is((select title from public.notifications where profile_id = 'a1187000-0000-4000-8000-00000000000b' and type = 'team_joined' and title like '%Team Leader%'),
  'Lee made you a Team Leader of Saint Imperial', 'Ross is told who made him a Team Leader');
select is((select count(*)::int from public.agent_team_log where agent_id = 'a1187000-0000-4000-8000-00000000000b' and what = 'leader_on'), 1, 'logged');
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000a');
select is((public.team_leader_set('a1187000-0000-4000-8000-00000000000b', true)->>'changed')::boolean, false, 'again changes nothing');

-- 3. A co-leader can make and remove other leaders, never the owner ---------------------------------------------------
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000b');
select is((public.team_leader_set('a1187000-0000-4000-8000-00000000000c', true)->>'ok')::boolean, true, 'Ross makes Cara a Team Leader');
select is((public.team_leader_set('a1187000-0000-4000-8000-00000000000c', false)->>'ok')::boolean, true, 'Ross removes Cara as a leader');
select pg_temp.as_owner();
select is(pg_temp.role_of('a1187000-0000-4000-8000-00000000000c'), 'member', 'Cara is a member again, still on the team');
select is((select count(*)::int from public.notifications where profile_id = 'a1187000-0000-4000-8000-00000000000c' and title = 'You''re no longer a Team Leader of Saint Imperial'),
  1, 'Cara is told');
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_leader_set('a1187000-0000-4000-8000-00000000000a', false) $$, '42501', 'The team''s owner is always a Team Leader', 'a co-leader can''t demote the owner');
select throws_ok($$ select public.team_remove_member('a1187000-0000-4000-8000-00000000000a') $$, '42501', 'Nobody can remove the team''s owner', 'a co-leader can''t remove the owner');
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.team_leader_set('a1187000-0000-4000-8000-00000000000a', false) $$, '42501', 'The team''s owner is always a Team Leader', 'the owner can''t step down either');
select throws_ok($$ select public.team_remove_member('a1187000-0000-4000-8000-00000000000a') $$, 'P0001', 'You can''t remove yourself', 'the owner can''t remove himself');

-- 4. Team A's leader can't act on team B ---------------------------------------------------------------------------
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_leader_set('a1187000-0000-4000-8000-00000000000f', true) $$, 'P0002', 'Not on your team', 'Ross can''t promote Ana (other team)');
select throws_ok($$ select public.team_leader_set('a1187000-0000-4000-8000-00000000000e', false) $$, 'P0002', 'Not on your team', 'Ross can''t touch the agency owner');
select throws_ok($$ select public.team_remove_member('a1187000-0000-4000-8000-00000000000f') $$, 'P0002', 'Not on your team', 'Ross can''t remove Ana');

-- 5. Every leader RPC works for a co-leader --------------------------------------------------------------------------
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000b');
insert into r select 'page', public.team_page();
select is((select v->'team'->>'name' from r where k = 'page'), 'Saint Imperial', 'team_page works for Ross');
select is((select (v->>'owner')::boolean from r where k = 'page'), false, 'team_page says Ross isn''t the owner');
select is((select count(*)::int from r, jsonb_array_elements(v->'agents') a where k = 'page' and (a->>'leader')::boolean), 2, 'two leaders on the roster (Lee, Ross)');
select is((select a->>'name' from r, jsonb_array_elements(v->'agents') a where k = 'page' and (a->>'owner')::boolean), 'Lee Owner', 'the owner is marked');
select lives_ok($$ select public.team_live() $$, 'team_live works for Ross');
select lives_ok($$ select public.team_invites() $$, 'team_invites works for Ross');
select lives_ok($$ select public.team_live_calls() $$, 'team_live_calls works for Ross');
select lives_ok($$ select public.team_stats() $$, 'team_stats works for Ross');
select lives_ok($$ select public.team_requests() $$, 'team_requests works for Ross');
select is((public.team_join_link()->>'code'), 'saint-imperial', 'Ross sees the team sign-up link');
insert into r select 'mine', public.my_team();
select is((select (v->>'leader')::boolean from r where k = 'mine'), true, 'my_team: Ross leads');
select is((select (v->>'owner')::boolean from r where k = 'mine'), false, 'my_team: Ross isn''t the owner');
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000a');
select is((public.my_team()->>'owner')::boolean, true, 'my_team: Lee is the owner');

-- 6. A co-leader never touches the owner's billing -------------------------------------------------------------------
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.agency_sponsor_set('dialer', 'a1187000-0000-4000-8000-00000000000c', true) $$, '42501', 'Team owners only', 'Ross can''t pay for agents on Lee''s card');
select is((public.my_agency()->'team'), 'null'::jsonb, 'my_agency shows Ross no team to run billing for');
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000e');
select is((public.team_leader_set('a1187000-0000-4000-8000-00000000000f', true)->>'ok')::boolean, true, 'Oscar makes Ana a leader of his agency');
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000f');
select throws_ok($$ select public.agency_cancel() $$, 'P0001', 'No team to cancel', 'Ana can''t end the agency');
select is((public.team_page()->>'owner')::boolean, false, 'Ana gets the agency''s leader page, not as owner');

-- 7. Members see every leader marked ---------------------------------------------------------------------------------
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000d');
insert into r select 'member', public.team_member_page();
select is((select count(*)::int from r, jsonb_array_elements(v->'agents') a where k = 'member' and (a->>'leader')::boolean), 2, 'Dan sees two Team Leaders');
select is((select count(*)::int from r, jsonb_array_elements(v->'agents') a where k = 'member' and (a->>'owner')::boolean), 1, 'and one owner');

-- 8. Alerts go to every leader ---------------------------------------------------------------------------------------
select pg_temp.as_owner();
select public.team_link_joined('a1187000-0000-4000-8000-000000000012', 'b1187000-0000-4000-8000-000000000001');
select is(pg_temp.notes('a1187000-0000-4000-8000-00000000000a', 'team_link_joined'), 1, 'link join: the owner is told');
select is(pg_temp.notes('a1187000-0000-4000-8000-00000000000b', 'team_link_joined'), 1, 'link join: the co-leader is told');
select is(pg_temp.notes('a1187000-0000-4000-8000-00000000000c', 'team_link_joined'), 0, 'link join: a member isn''t');
select pg_temp.as_user('a1187000-0000-4000-8000-000000000012');
select lives_ok($$ select public.team_leave() $$, 'Nia leaves');
select pg_temp.as_owner();
select is((select count(*)::int from public.notifications where profile_id = 'a1187000-0000-4000-8000-00000000000b' and title = 'Nia Newman left Saint Imperial'), 1, 'the co-leader hears Nia left');

-- 9. Removing, moving, stepping down ---------------------------------------------------------------------------------
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000b');
select is((public.team_leader_set('a1187000-0000-4000-8000-00000000000c', true)->>'ok')::boolean, true, 'Ross makes Cara a leader again');
select is((public.team_remove_member('a1187000-0000-4000-8000-00000000000c')->>'ok')::boolean, true, 'a co-leader can remove another co-leader');
select pg_temp.as_owner();
select public.agent_team_put('a1187000-0000-4000-8000-00000000000f', 'b1187000-0000-4000-8000-000000000001', 'admin', 'a1187000-0000-4000-8000-000000000010');
select is(pg_temp.role_of('a1187000-0000-4000-8000-00000000000f'), 'member', 'a leader moved to another team starts there as a member');
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000b');
select is((public.team_leader_set('a1187000-0000-4000-8000-00000000000b', false)->>'ok')::boolean, true, 'a co-leader can step down (the owner stays a leader)');
select throws_ok($$ select public.team_page() $$, '42501', 'Team leaders only', 'and then has no leader page');

-- 10. Leaving one team for another by sign-up link tells every leader of the old team ---------------------------------
select pg_temp.as_owner();
select public.agent_team_put('a1187000-0000-4000-8000-000000000011', 'b1187000-0000-4000-8000-000000000002', 'admin', 'a1187000-0000-4000-8000-000000000010');
select public.agent_team_put('a1187000-0000-4000-8000-000000000012', 'b1187000-0000-4000-8000-000000000002', 'admin', 'a1187000-0000-4000-8000-000000000010');
select pg_temp.as_user('a1187000-0000-4000-8000-00000000000e');
select is((public.team_leader_set('a1187000-0000-4000-8000-000000000011', true)->>'ok')::boolean, true, 'Oscar makes Sam a leader of Rivera Agency');
select pg_temp.as_user('a1187000-0000-4000-8000-000000000012');
select is((public.team_link_join('saint-imperial', true)->>'state'), 'joined', 'Nia moves from Rivera to Saint Imperial by link');
select pg_temp.as_owner();
select is((select count(*)::int from public.notifications where profile_id = 'a1187000-0000-4000-8000-000000000011' and title = 'Nia Newman left Rivera Agency'), 1, 'Rivera''s co-leader hears Nia left');

select * from finish();
rollback;
