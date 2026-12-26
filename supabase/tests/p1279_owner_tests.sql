-- p1279_owner_tests — pgTAP checks for the "Tests that need you" page: only the admin whose test it is, only their own
-- verified cell, only the robot, one call at a time; and what each way a call can end is said to be.
-- RUN: `npm run test:sql -- supabase/tests/p1279_owner_tests.sql` (PGlite, in memory). Never against live.
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1279000-0000-4000-8000-00000000000a'::uuid, 'p1279_a@example.invalid', 'Bea Boss'),
               ('a1279000-0000-4000-8000-00000000000b'::uuid, 'p1279_b@example.invalid', 'Oli Other'),
               ('a1279000-0000-4000-8000-00000000000c'::uuid, 'p1279_c@example.invalid', 'Tess Agent')) u(id, email, name);
update public.profiles set role = 'admin', is_active = true where id in ('a1279000-0000-4000-8000-00000000000a', 'a1279000-0000-4000-8000-00000000000b');
update public.profiles set role = 'agent', is_active = true, is_demo = true where id = 'a1279000-0000-4000-8000-00000000000c';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create function pg_temp.go(who text default 'a') returns jsonb language sql as $$ select public.owner_test_begin(('a1279000-0000-4000-8000-00000000000' || who)::uuid, 'real_call') $$;
create function pg_temp.last() returns public.owner_test_runs language sql as $$ select * from public.owner_test_runs order by started_at desc, id limit 1 $$;
create function pg_temp.call() returns uuid language sql as $$ select call_id from pg_temp.last() $$;
-- the last run, settled: "result/why"
create function pg_temp.said() returns text language sql as $$ select coalesce(r.result, 'open') || '/' || coalesce(r.why, '-') from public.owner_test_settle((select id from pg_temp.last())) r $$;
-- everything so far happened an hour ago, so the next run is the newest
create function pg_temp.old() returns void language sql as $$ update public.owner_test_runs set started_at = started_at - interval '1 hour' $$;

select pg_temp.as_owner();
delete from public.state_call_rules;
insert into public.state_call_rules (state, tz, call_start, call_end) values ('TX', array['America/Chicago'], '00:00', '23:59:59'), ('HI', array['Pacific/Honolulu'], '00:00', '23:59:59');
insert into public.deedstone_numbers (id, phone, label, pool, active, status) values ('a1279000-0000-4000-8000-0000000000e1', '+15125550120', 'p1279', 'main', true, 'active');
insert into public.deedstone_agent_lines (agent_id, number_id, call_phone, call_phone_at) values ('a1279000-0000-4000-8000-00000000000c', 'a1279000-0000-4000-8000-0000000000e1', '+15125550110', now());
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, assigned_rep_id, created_at, first_call_outcome, call_consent_at) values
  ('a1279000-0000-4000-8000-0000000000f1', 'Robot', 'Robot Tester', '+15125550190', 'TX', 'mortgage_protection', 'a1279000-0000-4000-8000-00000000000c', now(), 'transferred', now());

-- a. whose test, whose phone
select is(pg_temp.go() ->> 'reason', 'not_set_up', 'a1 nobody is set up until a row says so');
insert into public.owner_test_setup (test_key, admin_id, cell, agent_id, lead_id) values ('real_call', 'a1279000-0000-4000-8000-00000000000a', '+15125550110', 'a1279000-0000-4000-8000-00000000000c', 'a1279000-0000-4000-8000-0000000000f1');
select is(pg_temp.go('b') ->> 'reason', 'not_set_up', 'a2 another admin can''t ring this phone');
select is(pg_temp.go('c') ->> 'reason', 'not_admin', 'a3 an agent can''t');
update public.deedstone_agent_lines set call_phone = '+15125550111';
select is(pg_temp.go() ->> 'reason', 'cell_changed', 'a4 the verified phone became someone else''s: nothing rings');
update public.deedstone_agent_lines set call_phone = '+15125550110';
update public.leads set phone = '+15125550110' where id = 'a1279000-0000-4000-8000-0000000000f1';
select is(pg_temp.go() ->> 'reason', 'no_robot', 'a5 it never calls your own phone from your own phone');
update public.leads set phone = '+15125550190' where id = 'a1279000-0000-4000-8000-0000000000f1';
select is(public.owner_test_target('a1279000-0000-4000-8000-00000000000a', 'real_call'), '{"ok": true, "robot": "+15125550190"}'::jsonb, 'a6 what it would call');
select is((select count(*)::int from public.deedstone_calls), 0, 'a7 no call was started by any of that');

-- b. the tap
select is(public.deedstone_call_begin('a1279000-0000-4000-8000-00000000000c', 'a1279000-0000-4000-8000-0000000000f1', null) ->> 'reason', 'demo', 'b1 a sample account''s own Call button still refuses');
create temp table g as select pg_temp.go() j;
select ok((select (j ->> 'ok')::boolean and j ->> 'agent_phone' = '+15125550110' and j ->> 'client_phone' = '+15125550190' and j ->> 'from' = '+15125550120' from g), 'b2 rings the verified cell, calls the robot');
select is(public.deedstone_call_begin('a1279000-0000-4000-8000-00000000000c', 'a1279000-0000-4000-8000-0000000000f1', null) ->> 'reason', 'demo', 'b3 and refuses again right after');
create temp table g2 as select pg_temp.go() j;
select is((select j ->> 'run_id' from g2), (select j ->> 'run_id' from g), 'b4 a second tap gets the same run');
select is((select count(*)::int from public.deedstone_calls), 1, 'b5 one call, not two');
select is(pg_temp.said(), 'open/-', 'b6 it''s going');

-- c. the whole way, through the functions the phone company's messages use
select pg_temp.as_user('a1279000-0000-4000-8000-00000000000a');
select is(public.owner_tests() #>> '{tests,0,run,step}', 'calling_agent', 'c1 the page: calling your phone');
select is(public.owner_tests() #>> '{tests,0,cell}', '0110', 'c2 it shows only the last 4');
select pg_temp.as_owner();
update public.deedstone_calls set status = 'agent_on', agent_on_at = now(), agent_call_sid = 'CA1' where id = pg_temp.call();
select ok((public.deedstone_call_connect(pg_temp.call()) ->> 'ok')::boolean, 'c3 pressed 1');
update public.deedstone_calls set status = 'live', connected_at = now() - interval '21 seconds' where id = pg_temp.call();
select throws_ok(format('select public.owner_test_heard(%L, true)', (pg_temp.last()).id), '42501', null, 'c4 the question waits for the end');
select public.deedstone_call_finish(pg_temp.call(), 'done');
select pg_temp.as_user('a1279000-0000-4000-8000-00000000000a');
select is(public.owner_tests() #>> '{tests,0,run,result}', 'works', 'c5 it works');
select is(auth.uid(), 'a1279000-0000-4000-8000-00000000000a'::uuid, 'c6 the admin is still the admin after');
select is(public.owner_tests() #> '{tests,0,run,checks}', '{"rang": true, "pressed": true, "connected": true, "saved": true, "result": true, "secs": 21}'::jsonb, 'c7 every check, and 21 seconds');
select is(public.owner_test_heard((public.owner_tests() #>> '{tests,0,run,id}')::uuid, false) #>> '{tests,0,run,heard}', 'false', 'c8 couldn''t hear it');
select is(public.owner_test_heard((public.owner_tests() #>> '{tests,0,run,id}')::uuid, true) #>> '{tests,0,run,heard}', 'true', 'c9 heard it');
select pg_temp.as_user('a1279000-0000-4000-8000-00000000000c');
select is(public.my_pending_call(), null, 'c10 Test Agent isn''t asked how it went');
select pg_temp.as_owner();
select is((select outcome from public.leads where id = 'a1279000-0000-4000-8000-0000000000f1'), null, 'c11 the robot is no sale and no follow-up');

-- d. each way it can stop
select pg_temp.old(); select pg_temp.go();
select public.deedstone_call_finish(pg_temp.call(), 'agent_no_answer');
select is(pg_temp.said(), 'not_done/agent_no_answer', 'd1 nobody picked up');
select pg_temp.old(); select pg_temp.go();
update public.deedstone_calls set status = 'agent_on', agent_on_at = now() where id = pg_temp.call();
select public.deedstone_call_finish(pg_temp.call(), 'done');
select is(pg_temp.said(), 'not_done/no_press', 'd2 1 wasn''t pressed');
select pg_temp.old(); select pg_temp.go();
update public.deedstone_calls set status = 'ended', end_reason = 'ring_failed', ended_at = now() where id = pg_temp.call();
select is(pg_temp.said(), 'broke/ring_failed', 'd3 the phone couldn''t be rung');
select pg_temp.old(); select pg_temp.go();
update public.deedstone_calls set status = 'agent_on', agent_on_at = now() where id = pg_temp.call(); select public.deedstone_call_connect(pg_temp.call());
select public.deedstone_call_finish(pg_temp.call(), 'client_no_answer');
select is(pg_temp.said(), 'broke/client_no_answer', 'd4 the robot never picked up');
select pg_temp.old(); select pg_temp.go();
update public.deedstone_calls set status = 'agent_on', agent_on_at = now() where id = pg_temp.call(); select public.deedstone_call_connect(pg_temp.call());
select public.deedstone_call_finish(pg_temp.call(), 'done');
select is(pg_temp.said(), 'not_done/agent_hung_up', 'd5 hung up before the robot came on');
select pg_temp.old(); select pg_temp.go();
update public.deedstone_calls set status = 'live', agent_on_at = now(), connected_at = now() - interval '9 seconds', conference = 'x' where id = pg_temp.call();
select public.deedstone_call_finish(pg_temp.call(), 'done'); delete from public.inbound_events where detail ->> 'call_id' = pg_temp.call()::text;
select is(pg_temp.said(), 'broke/not_saved', 'd6 it connected but isn''t on the timeline');
select pg_temp.old(); select pg_temp.go();
update public.deedstone_calls set created_at = now() - interval '2 minutes' where id = pg_temp.call();
select is(pg_temp.said(), 'broke/no_word_calling_agent', 'd7 the phone company never said a word');
select is(pg_temp.go() ->> 'reason', 'busy', 'd8 that call may still be on, so no second one');
select is((select count(*)::int from public.deedstone_calls where status <> 'ended'), 1, 'd9 still one');

-- e. at night the robot lives where it's daytime
update public.deedstone_calls set status = 'ended';
update public.state_call_rules set call_start = '00:00', call_end = '00:00:01' where state = 'TX';
select pg_temp.old(); select ok((pg_temp.go() ->> 'ok')::boolean, 'e1 it still goes');
select is((select state from public.deedstone_calls where id = pg_temp.call()), 'HI', 'e2 from a state where calling is allowed now');

-- f. locked doors
select pg_temp.as_user('a1279000-0000-4000-8000-00000000000c');
select throws_ok('select public.owner_tests()', '42501', null, 'f1 an agent can''t open the page');
select throws_ok('select public.owner_test_heard(gen_random_uuid(), true)', '42501', null, 'f2 or answer');
select throws_ok('select * from public.owner_test_setup', '42501', null, 'f3 or read whose phone');
select pg_temp.as_user('a1279000-0000-4000-8000-00000000000b');
select is(public.owner_tests(), '{"tests": []}'::jsonb, 'f4 another admin sees none of it');
select throws_ok(format('select public.owner_test_heard(%L, true)', gen_random_uuid()), '42501', null, 'f5 and can''t answer for them');
select throws_ok('select public.owner_test_begin(''a1279000-0000-4000-8000-00000000000a'', ''real_call'')', '42501', null, 'f6 and can''t start it past the function');
select pg_temp.as_owner();
select ok(not has_function_privilege('anon', 'public.owner_tests()', 'execute') and not has_function_privilege('anon', 'public.owner_test_heard(uuid, boolean)', 'execute')
          and not has_function_privilege('authenticated', 'public.owner_test_settle(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.owner_test_target(uuid, text)', 'execute')
          and not has_table_privilege('authenticated', 'public.owner_test_runs', 'select'), 'f7 signed out: nothing. Signed in: only the page''s two');

-- g. a deleted account leaves no phone number here
update public.profiles set deleted_at = now() where id = 'a1279000-0000-4000-8000-00000000000a';
select is((select count(*)::int from public.owner_test_setup), 0, 'g1 their cell is gone');
select is((select count(*)::int from public.owner_test_runs), 0, 'g2 and their tests');
select * from finish();
rollback;
