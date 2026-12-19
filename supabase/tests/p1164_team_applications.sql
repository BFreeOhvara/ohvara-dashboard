-- p1164_team_applications — pgTAP checks for 327_p1164_team_applications.sql: an application from the Saint Imperial
-- page is saved on our house team (service role only), names capitalized, the Team Leader and admins get a bell alert
-- (email on by default), a second submit while one is open is a no-op, and only the leader/admins can list them.
--
-- RUN: `npm run test:sql -- supabase/tests/p1164_team_applications.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1164000-0000-4000-8000-00000000000a'::uuid, 'p1164_nate@example.invalid', 'Nate Lead'),
               ('a1164000-0000-4000-8000-00000000000b'::uuid, 'p1164_other@example.invalid', 'Olive Other'),
               ('a1164000-0000-4000-8000-00000000000c'::uuid, 'p1164_admin@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false where id::text like 'a1164000-%';
update public.profiles set role = 'admin' where id = 'a1164000-0000-4000-8000-00000000000c';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_service() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon, service_role;

-- No house team yet: refused.
select pg_temp.as_service();
select throws_ok($$ select team_application_add('a', 'b', 'x@example.com', '+14695550134', 'TX', true, '1-2') $$, 'P0001', 'No team to join yet', 'no house team: refused');

select pg_temp.as_owner();
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active)
values ('b1164000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1164000-0000-4000-8000-00000000000a', 'a1164000-0000-4000-8000-00000000000a', 'house', 'active', true);
select public.agent_team_put('a1164000-0000-4000-8000-00000000000a', 'b1164000-0000-4000-8000-000000000001', 'leader', 'a1164000-0000-4000-8000-00000000000a');

-- Who can save one.
select pg_temp.as_anon();
select throws_ok($$ select team_application_add('a', 'b', 'x@example.com', '+14695550134', 'TX', true, '1-2') $$, '42501', null, 'anon can''t call it');
select pg_temp.as_user('a1164000-0000-4000-8000-00000000000b');
select throws_ok($$ select team_application_add('a', 'b', 'x@example.com', '+14695550134', 'TX', true, '1-2') $$, '42501', null, 'a signed-in agent can''t call it');
select throws_ok($$ select * from team_applications $$, '42501', null, 'agents can''t read the table');

select pg_temp.as_service();
insert into r select 'add', team_application_add('jane', 'DOE', ' Jane@Example.com ', '+14695550134', 'tx', false, 'new', 'hi', '/saint-imperial');
select is((select v from r where k = 'add'), '{"ok": true}'::jsonb, 'saved');
insert into r select 'again', team_application_add('Jane', 'Doe', 'jane@example.com', '+14695550134', 'TX', false, 'new');
select is((select v from r where k = 'again'), '{"ok": true, "again": true}'::jsonb, 'second submit while open: no-op');

select pg_temp.as_owner();
select is((select count(*)::int from team_applications), 1, 'one row');
select is((select first_name || ' ' || last_name || ' ' || email || ' ' || state from team_applications),
          'Jane Doe jane@example.com TX', 'names capitalized, email lowercased, state upper');
select is((select team_id from team_applications), 'b1164000-0000-4000-8000-000000000001'::uuid, 'on Saint Imperial');
select is((select count(*)::int from notifications where profile_id = 'a1164000-0000-4000-8000-00000000000a' and type = 'team_application'), 1, 'P1210: the Team Leader is told again (P1165 had it admins only)');
select is((select count(*)::int from notifications where profile_id = 'a1164000-0000-4000-8000-00000000000c' and type = 'team_application_admin'), 1, 'admin alerted');
select ok((select email_default and email_via = 'notify' from notification_types where type = 'team_application'), 'leader alert emails by default');
select is(public.notify_email_on('a1164000-0000-4000-8000-00000000000c', 'team_application_admin'), true, 'admin email on by default');

-- Who can list them.
select pg_temp.as_user('a1164000-0000-4000-8000-00000000000a');
select throws_ok($$ select team_applications_open() $$, '42501', null, 'P1165: the Team Leader can''t list them (admins only)');
select pg_temp.as_user('a1164000-0000-4000-8000-00000000000c');
select is((team_applications_open() -> 0 ->> 'name'), 'Jane Doe', 'admin sees it');
select pg_temp.as_user('a1164000-0000-4000-8000-00000000000b');
select throws_ok($$ select team_applications_open() $$, '42501', null, 'another agent can''t list them');

select * from finish();
rollback;
