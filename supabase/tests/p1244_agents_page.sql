begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1244: one Agents page: everyone once, by themselves. Lee owns Saint Imperial (house), Ross co-leads, Ben is a member. Oscar owns Rivera Agency and
-- Rita is on it. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1244000-0000-4000-8000-00000000000a'::uuid, 'p1244_lee@example.invalid', 'Lee Leader'),
               ('a1244000-0000-4000-8000-00000000000c'::uuid, 'p1244_ross@example.invalid', 'Ross Colead'),
               ('a1244000-0000-4000-8000-00000000000b'::uuid, 'p1244_ben@example.invalid', 'Ben Agent'),
               ('a1244000-0000-4000-8000-00000000000e'::uuid, 'p1244_oscar@example.invalid', 'Oscar Owner'),
               ('a1244000-0000-4000-8000-00000000000f'::uuid, 'p1244_rita@example.invalid', 'Rita Rivera'),
               ('a1244000-0000-4000-8000-0000000000ad'::uuid, 'p1244_ada@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null where id::text like 'a1244000-%';
update public.profiles set role = 'admin' where id = 'a1244000-0000-4000-8000-0000000000ad';
create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.lee() returns void language sql as $$ select pg_temp.as_user('a1244000-0000-4000-8000-00000000000a') $$;
create function pg_temp.ada() returns void language sql as $$ select pg_temp.as_user('a1244000-0000-4000-8000-0000000000ad') $$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true); $$;
create function pg_temp.as_bot() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true); $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1244000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1244000-0000-4000-8000-00000000000a', 'a1244000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '2 years'),
  ('b1244000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1244000-0000-4000-8000-00000000000e', 'a1244000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1244000-0000-4000-8000-000000000001';
select public.agent_team_put('a1244000-0000-4000-8000-00000000000a', 'b1244000-0000-4000-8000-000000000001', 'leader', 'a1244000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1244000-0000-4000-8000-00000000000c', 'b1244000-0000-4000-8000-000000000001', 'admin', 'a1244000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1244000-0000-4000-8000-00000000000b', 'b1244000-0000-4000-8000-000000000001', 'admin', 'a1244000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1244000-0000-4000-8000-00000000000e', 'b1244000-0000-4000-8000-000000000002', 'leader', 'a1244000-0000-4000-8000-00000000000e');
select public.agent_team_put('a1244000-0000-4000-8000-00000000000f', 'b1244000-0000-4000-8000-000000000002', 'leader', 'a1244000-0000-4000-8000-00000000000e');
select pg_temp.lee();
select public.team_leader_set('a1244000-0000-4000-8000-00000000000c', true);
select pg_temp.as_owner();
create function pg_temp.pid(n text) returns uuid language sql security definer as $$ select id from public.team_people where name = n $$;
create function pg_temp.person(n text) returns public.team_people language sql security definer as $$ select p from public.team_people p where name = n $$;
create function pg_temp.seen(n text) returns jsonb language sql as $$ select x from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = n $$;
create function pg_temp.board() returns jsonb language sql security definer as $$ select public.team_board('b1244000-0000-4000-8000-000000000001') -> 'week' $$;
create function pg_temp.people() returns int language sql security definer as $$ select count(*)::int from public.team_people $$;

create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.same(a text, b uuid, y boolean) returns text language sql as $$ select pg_temp.try(format('select public.team_people_same(%L, %L, %L)', pg_temp.pid(a), b, y)) $$;
insert into public.team_people (team_id, agent_id, name, step, step_at) values ('b1244000-0000-4000-8000-000000000001', 'a1244000-0000-4000-8000-00000000000c', 'Ross Colead', 'contracting', now() - interval '40 days');
insert into public.team_wa_senders (team_id, sender_key, wa_name, real_name, named_via, first_at, last_at) values
  ('b1244000-0000-4000-8000-000000000001', '+15125550903', 'Quinn', 'Quinn Named', 'self', now(), now());
select pg_temp.as_bot();
select public.team_application_add('Maria', 'Lopez', 'maria@example.com', '+15125550101', 'TX', false, 'new', null, '/', 'getting_licensed');
select public.team_win_sync(null, 'M1', '+15125550901', 'Izzy', now() - interval '10 minutes', '[{"carrier":"Americo","ap":1200}]');
select pg_temp.lee();

-- a. everyone lands by themselves, with a step from what we know, and a guess says so
select lives_ok('select public.team_tracker()', 'a it opens');
select is(pg_temp.seen('Ben Agent') ->> 'step', 'studying', 'a an account we know nothing about starts at Studying');
select is(pg_temp.seen('Ben Agent') ->> 'guess', 'true', 'a and it is marked as a guess');
select is(pg_temp.seen('Quinn Named') ->> 'step' || (pg_temp.seen('Quinn Named') ->> 'guess'), 'studyingtrue', 'a a WhatsApp name with no deals too');
select is(pg_temp.seen('Izzy') ->> 'step' || (pg_temp.seen('Izzy') ->> 'guess'), 'sellingfalse', 'a a posted deal is a fact: Selling');
select is(pg_temp.seen('Maria Lopez') ->> 'guess', 'false', 'a an applicant''s step comes from Recruiting, not a guess');
select is(pg_temp.seen('Ross Colead') ->> 'leader' || (pg_temp.seen('Ben Agent') ->> 'leader'), 'truefalse', 'a a Team Leader is known as one');
select is(pg_temp.seen('Izzy') -> 'sender_keys', '["+15125550901"]'::jsonb, 'a the list knows their number');
select public.team_tracker_change(pg_temp.pid('Ben Agent'), '{"confirm":true}');
select is(pg_temp.seen('Ben Agent') ->> 'guess', 'false', 'a "That''s right" settles it');
select pg_temp.as_owner();
update public.profiles set npn = '20019999' where id = 'a1244000-0000-4000-8000-00000000000b'; delete from public.team_people where name = 'Ben Agent';
select pg_temp.lee();
select is(pg_temp.seen('Ben Agent') ->> 'step' || (pg_temp.seen('Ben Agent') ->> 'guess'), 'contractingtrue', 'a a license on file: Contracting, still to check');

-- b. the same person from two places is one row
select pg_temp.as_owner();
insert into public.team_people (team_id, name, step, email, created_at) values ('b1244000-0000-4000-8000-000000000001', 'Maria L', 'studying', 'MARIA@example.com', now() - interval '3 days');
insert into public.team_people (team_id, name, step, npn) values ('b1244000-0000-4000-8000-000000000001', 'Benny A', 'selling', '20019999');
insert into public.activity_log (at, ref, kind, vis, team_id, who, what, person_id) select now(), 'p1244:1', 'tracker_step', 'team', 'b1244000-0000-4000-8000-000000000001', 'Benny A', 'x', pg_temp.pid('Benny A');
select pg_temp.lee(); select public.team_tracker();
select is(pg_temp.person('Maria L') is null and (pg_temp.person('Maria Lopez')).step = 'studying', true, 'b same email and first name: one row, the furthest step');
select is((pg_temp.person('Ben Agent')).aliases || (pg_temp.person('Ben Agent')).step, array['Benny A', 'selling'], 'b same license number: one row, the account stays');
select pg_temp.as_owner();
select is((select person_id from public.activity_log where ref = 'p1244:1'), pg_temp.pid('Ben Agent'), 'b and its Activity came along');
insert into public.team_people (team_id, name, step, phone) values ('b1244000-0000-4000-8000-000000000001', 'Twin One', 'studying', '+15125550777'), ('b1244000-0000-4000-8000-000000000001', 'Twin Two', 'studying', '+15125550777'),
  ('b1244000-0000-4000-8000-000000000001', 'Kara Wed', 'studying', '+15125550778'), ('b1244000-0000-4000-8000-000000000001', 'Luis Wed', 'studying', '+15125550778');
update public.team_people set not_same = array[pg_temp.pid('Twin One')] where name = 'Twin Two';
select pg_temp.lee(); select public.team_tracker();
select is(pg_temp.pid('Twin One') is not null and pg_temp.pid('Twin Two') is not null, true, 'b a shared phone a leader said is two people stays two');

select is(pg_temp.pid('Kara Wed') is not null and pg_temp.pid('Luis Wed') is not null, true, 'b a couple on one phone is never joined by itself');

-- c. "Same person?"
select is(pg_temp.same('Izzy', pg_temp.pid('Quinn Named'), false), 'ok', 'c two people');
select is((pg_temp.person('Izzy')).not_same || (pg_temp.person('Quinn Named')).not_same, array[pg_temp.pid('Quinn Named'), pg_temp.pid('Izzy')], 'c remembered on both');
select pg_temp.same('Izzy', pg_temp.pid('Quinn Named'), false);
select is(cardinality((pg_temp.person('Izzy')).not_same), 1, 'c once');
select is(pg_temp.same('Izzy', 'a1244000-0000-4000-8000-00000000000b', true), 'ok', 'c the number is Ben''s');
select is(pg_temp.pid('Izzy'), null, 'c one row');
select is((pg_temp.person('Ben Agent')).sender_keys, array['+15125550901'], 'c with the number');
select pg_temp.as_owner();
select is((select agent_id from public.team_wa_senders where sender_key = '+15125550901'), 'a1244000-0000-4000-8000-00000000000b'::uuid, 'c and the deals count for his account');
select is((select count(*)::int from public.team_people_log where person_id = pg_temp.pid('Ben Agent') and text = 'Same person as Izzy' and by_name = 'Lee Leader'), 1, 'c History says who joined them');
select pg_temp.lee();
select is(pg_temp.same('Ben Agent', 'a1244000-0000-4000-8000-00000000000c', true), 'They each have their own account', 'c two accounts are never joined');
select is(pg_temp.same('Ben Agent', gen_random_uuid(), true), 'That person is gone', 'c nobody there');
select is(pg_temp.try('select public.team_people_same(gen_random_uuid(), gen_random_uuid(), true)'), 'That person is already joined', 'c joined on another phone a moment ago');

-- d. who may
select pg_temp.as_owner();
create temp table q as select format('select public.team_people_same(%L, %L, true)', pg_temp.pid('Quinn Named'), pg_temp.pid('Ben Agent')) s; grant select on q to public;
select pg_temp.as_anon(); select throws_ok((select s from q), '42501', null, 'd signed out: refused');
select pg_temp.as_user('a1244000-0000-4000-8000-00000000000b'); select throws_ok((select s from q), '42501', null, 'd a regular agent: refused');
select is(pg_temp.try('select public.team_tracker()'), 'Team Leaders only', 'd and never sees anyone''s steps');
select pg_temp.as_user('a1244000-0000-4000-8000-00000000000e'); select throws_ok((select s from q), '42501', null, 'd another agency''s owner: refused');

-- e. nothing sent says Tracker, links open Agents (Admin's own tab is still called tracker in its address, P1237)
select pg_temp.as_owner();
select is((select coalesce(array_agg(proname::text), '{}') from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f' and prosrc ~ '(?<!admin/agents\?)tab=tracker|on the Tracker[.'']|Tracker rules|to the Tracker'''), '{}'::text[], 'e no function sends the old words');
select pg_temp.lee();
select public.team_tracker_change(pg_temp.pid('Quinn Named'), format('{"handler":"%s"}', 'a1244000-0000-4000-8000-00000000000c')::jsonb);
select pg_temp.as_owner();
select is((select detail || ' ' || link from public.notifications where profile_id = 'a1244000-0000-4000-8000-00000000000c' and title like '%gave you Quinn Named'), 'You''re handling Quinn Named. /agent/team?tab=agents', 'e the ping');

select * from finish();
rollback;
