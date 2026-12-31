-- p1280_athena_team — pgTAP checks for migration 404: Athena for a whole team, joiners too, and nobody but an admin or the server turns it on.
-- RUN: node scripts/run-sql-tests.mjs supabase/tests/p1280_athena_team.sql   (local PGlite only, rolled back)
begin;
update public.app_settings set same_for_all = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', 'p1280_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', 'Test ' || u.n), now(), now()
  from (values ('f1280000-0000-4000-8000-00000000000a'::uuid, 'lead_a'), ('f1280000-0000-4000-8000-00000000000b'::uuid, 'colead_b'), ('f1280000-0000-4000-8000-00000000000c'::uuid, 'agent_c'),
               ('f1280000-0000-4000-8000-00000000000e'::uuid, 'other_e'), ('f1280000-0000-4000-8000-00000000000d'::uuid, 'admin_z')) as u(id, n);
update public.profiles set is_active = true where id::text like 'f1280000%';
update public.profiles set role = 'admin' where id = 'f1280000-0000-4000-8000-00000000000d';
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1280000-0000-4000-8000-000000000001', 'P1280 One', 'f1280000-0000-4000-8000-00000000000a', null, 'house', 'active', true, now()),
  ('b1280000-0000-4000-8000-000000000002', 'P1280 Two', 'f1280000-0000-4000-8000-00000000000e', null, 'house', 'active', true, now());
insert into public.agent_team_members (team_id, agent_id, role, how) select t::uuid, a::uuid, r, 'admin' from (values ('b1280000-0000-4000-8000-000000000001', 'f1280000-0000-4000-8000-00000000000a', 'leader'), ('b1280000-0000-4000-8000-000000000001', 'f1280000-0000-4000-8000-00000000000b', 'leader'),
  ('b1280000-0000-4000-8000-000000000001', 'f1280000-0000-4000-8000-00000000000c', 'member'), ('b1280000-0000-4000-8000-000000000002', 'f1280000-0000-4000-8000-00000000000e', 'leader')) x(t, a, r) on conflict do nothing;
update public.agent_team_members set role = 'leader' where agent_id = 'f1280000-0000-4000-8000-00000000000b';
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$ begin perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claims', jsonb_build_object('sub', p, 'role', 'authenticated')::text, true); end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$ begin perform set_config('role', 'anon', true); perform set_config('request.jwt.claims', '{"role":"anon"}', true); end $$;
create or replace function pg_temp.as_owner() returns void language plpgsql as $$ begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

create or replace function pg_temp.has() returns text language sql as $$ select coalesce(string_agg(right(agent_id::text, 1), '' order by agent_id), '') from public.athena_people where is_on and agent_id::text like 'f1280000%' $$;

select is(pg_temp.has(), '', 'a1 nobody by default');
select pg_temp.as_user('f1280000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.athena_team_set('b1280000-0000-4000-8000-000000000001', true) $$, '42501', null, 'a2 a leader can’t turn it on');
select throws_ok($$ select * from public.athena_teams $$, '42501', null, 'a3 no direct read');
select pg_temp.as_anon();
select throws_ok($$ select public.athena_team_set('b1280000-0000-4000-8000-000000000001', true) $$, '42501', null, 'a4 nor anyone signed out');
select pg_temp.as_user('f1280000-0000-4000-8000-00000000000d');
select is((public.athena_team_set('b1280000-0000-4000-8000-000000000001', true) ->> 'people')::int, 3, 'a5 an admin can: three people');
select pg_temp.as_owner();
select is(pg_temp.has(), 'abc', 'a6 only that team');
select is((select count(*)::int from public.athena_people where agent_id::text like 'f1280000%' and (voice_ok or voice_on or cap_cents <> 500)), 0, 'a7 typing only, $5');
select pg_temp.as_user('f1280000-0000-4000-8000-00000000000c');
select is(public.athena_home() ->> 'on', 'true', 'b1 a plain agent has her');
select is(public.athena_home() ->> 'voice_ok', 'false', 'b2 not out loud');
select lives_ok($$ select public.athena_facts() $$, 'b3 and she can read their day');
select pg_temp.as_owner();
delete from public.agent_team_members where agent_id = 'f1280000-0000-4000-8000-00000000000e';
select public.agent_team_put('f1280000-0000-4000-8000-00000000000e', 'b1280000-0000-4000-8000-000000000001', 'invite', null);
select is(pg_temp.has(), 'abce', 'c1 someone who joins gets her');
select public.agent_team_put('f1280000-0000-4000-8000-00000000000e', 'b1280000-0000-4000-8000-000000000002', 'invite', null);
select is(pg_temp.has(), 'abc', 'c2 and loses her on another team');
select public.athena_team_set('b1280000-0000-4000-8000-000000000001', false);
select is(pg_temp.has(), '', 'c3 one call turns it off for all');
select * from finish();
rollback;
