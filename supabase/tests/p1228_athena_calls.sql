begin;
update public.app_settings set same_for_all = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1228: Athena's calls. Same people as the P1224 test. Lee owns Saint Imperial (house), Ross co-leads, Ben is a member. Oscar owns Rivera Agency and
-- Rita is on it. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1228000-0000-4000-8000-00000000000a'::uuid, 'p1228_lee@example.invalid', 'Lee Leader'),
               ('a1228000-0000-4000-8000-00000000000c'::uuid, 'p1228_ross@example.invalid', 'Ross Colead'),
               ('a1228000-0000-4000-8000-00000000000b'::uuid, 'p1228_ben@example.invalid', 'Ben Agent'),
               ('a1228000-0000-4000-8000-00000000000e'::uuid, 'p1228_oscar@example.invalid', 'Oscar Owner'),
               ('a1228000-0000-4000-8000-00000000000f'::uuid, 'p1228_rita@example.invalid', 'Rita Rivera'),
               ('a1228000-0000-4000-8000-0000000000ad'::uuid, 'p1228_ada@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null where id::text like 'a1228000-%';
update public.profiles set role = 'admin' where id = 'a1228000-0000-4000-8000-0000000000ad';
create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.lee() returns void language sql as $$ select pg_temp.as_user('a1228000-0000-4000-8000-00000000000a') $$;
create function pg_temp.ada() returns void language sql as $$ select pg_temp.as_user('a1228000-0000-4000-8000-0000000000ad') $$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true); $$;
create function pg_temp.as_bot() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true); $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1228000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1228000-0000-4000-8000-00000000000a', 'a1228000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '2 years'),
  ('b1228000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1228000-0000-4000-8000-00000000000e', 'a1228000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1228000-0000-4000-8000-000000000001';
select public.agent_team_put('a1228000-0000-4000-8000-00000000000a', 'b1228000-0000-4000-8000-000000000001', 'leader', 'a1228000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1228000-0000-4000-8000-00000000000c', 'b1228000-0000-4000-8000-000000000001', 'admin', 'a1228000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1228000-0000-4000-8000-00000000000b', 'b1228000-0000-4000-8000-000000000001', 'admin', 'a1228000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1228000-0000-4000-8000-00000000000e', 'b1228000-0000-4000-8000-000000000002', 'leader', 'a1228000-0000-4000-8000-00000000000e');
select public.agent_team_put('a1228000-0000-4000-8000-00000000000f', 'b1228000-0000-4000-8000-000000000002', 'leader', 'a1228000-0000-4000-8000-00000000000e');
select pg_temp.lee();
select public.team_leader_set('a1228000-0000-4000-8000-00000000000c', true);
select pg_temp.as_owner();
create function pg_temp.pid(n text) returns uuid language sql security definer as $$ select id from public.team_people where name = n $$;
create function pg_temp.person(n text) returns public.team_people language sql security definer as $$ select p from public.team_people p where name = n $$;
create function pg_temp.seen(n text) returns jsonb language sql as $$ select x from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = n $$;
create function pg_temp.board() returns jsonb language sql security definer as $$ select public.team_board('b1228000-0000-4000-8000-000000000001') -> 'week' $$;
create function pg_temp.people() returns int language sql security definer as $$ select count(*)::int from public.team_people $$;


-- It is 2 PM where Lee is, whenever this runs.
create function pg_temp.zone_at(h int) returns text language sql as $$
  select case when d >= 0 then 'Etc/GMT+' || d else 'Etc/GMT-' || -d end from (select ((extract(hour from now() at time zone 'UTC')::int - h + 14 + 24) % 24) - 14 + case when ((extract(hour from now() at time zone 'UTC')::int - h + 14 + 24) % 24) - 14 > 12 then -24 else 0 end d) x $$;
create function pg_temp.oscar() returns void language sql as $$ select pg_temp.as_user('a1228000-0000-4000-8000-00000000000e') $$;
create function pg_temp.ross() returns void language sql as $$ select pg_temp.as_user('a1228000-0000-4000-8000-00000000000c') $$;
create function pg_temp.ben() returns void language sql as $$ select pg_temp.as_user('a1228000-0000-4000-8000-00000000000b') $$;
create function pg_temp.block(f boolean default false) returns text language sql security definer as $$ select public.team_ai_call_block('b1228000-0000-4000-8000-000000000001', 'a1228000-0000-4000-8000-00000000000a', f) $$;
create function pg_temp.start(x jsonb default '{}') returns jsonb language sql as $$ select public.team_ai_call_start('{"team_id":"b1228000-0000-4000-8000-000000000001","leader_id":"a1228000-0000-4000-8000-00000000000a","asks":["a|1","a|2","a|3","nope"],"opener":"o1","closer":"c1"}'::jsonb || x) $$;
create function pg_temp.today() returns date language sql security definer as $$ select (now() at time zone (select tz from public.team_ai_prefs where leader_id = 'a1228000-0000-4000-8000-00000000000a'))::date $$;
create function pg_temp.call(c uuid) returns public.team_ai_calls language sql security definer as $$ select x from public.team_ai_calls x where id = c $$;
create temp table v (k text primary key, id uuid); grant all on v to authenticated, service_role;
create function pg_temp.v(x text) returns uuid language sql as $$ select id from v where k = x $$;

insert into public.team_people (team_id, name, phone, step, step_dates) values
  ('b1228000-0000-4000-8000-000000000001', 'Curtis Yates', '+15125550301', 'exam', '{}'), ('b1228000-0000-4000-8000-000000000001', 'Malik Osborne', '+15125550302', 'studying', '{}'),
  ('b1228000-0000-4000-8000-000000000002', 'Other Team', '+15125550303', 'studying', '{}');
insert into public.team_ai (team_id, is_on) values ('b1228000-0000-4000-8000-000000000001', true);
insert into public.team_ai_prefs (team_id, leader_id, tz) values ('b1228000-0000-4000-8000-000000000001', 'a1228000-0000-4000-8000-00000000000a', pg_temp.zone_at(14)), ('b1228000-0000-4000-8000-000000000001', 'a1228000-0000-4000-8000-00000000000c', pg_temp.zone_at(14));
insert into public.deedstone_agent_lines (agent_id, call_phone, call_phone_at) values ('a1228000-0000-4000-8000-00000000000a', '+15125550199', now()), ('a1228000-0000-4000-8000-00000000000b', '+15125550198', now());
insert into public.team_ai_asks (team_id, ask_key, person_id, ask, asked_on, shown)
select 'b1228000-0000-4000-8000-000000000001', 'a|' || n, pg_temp.pid('Curtis Yates'), jsonb_build_object('text', 'Q' || n, 'urgent', n, 'person_id', pg_temp.pid('Curtis Yates'), 'answers', '[]'::jsonb), pg_temp.today(),
       jsonb_build_object('a1228000-0000-4000-8000-00000000000a', pg_temp.today(), 'a1228000-0000-4000-8000-00000000000c', pg_temp.today()) from generate_series(1, 3) n;

-- ── a. who can use what ──
select pg_temp.as_anon();
select throws_ok('select public.team_ai_calls_home()', '42501', null, 'signed out: no');
select pg_temp.ben();
select throws_ok('select public.team_ai_calls_home()', '42501', null, 'an agent: no');
select throws_ok($q$select public.team_ai_calls_set('{"on":true}')$q$, '42501', null, 'an agent can’t turn calls on');
select pg_temp.lee();
select throws_ok('select public.team_ai_call_due()', '42501', null, 'a leader can’t run the calls');
select throws_ok('select pg_temp.start()', '42501', null, 'a leader can’t start one');
select throws_ok($q$select public.team_ai_call_as(gen_random_uuid(), 'team_tracker', '{}')$q$, '42501', null, 'nor act as somebody');
select throws_ok($q$select public.team_ai_calls_admin('{"on":true}')$q$, '42501', null, 'nor switch the team on');
select throws_ok('select * from public.team_ai_calls', '42501', null, 'the calls can’t be read');
select throws_ok('select * from public.team_ai_call_consents', '42501', null, 'nor the consents');
select is(public.team_ai_calls_home(), '{"ready":false}'::jsonb, 'not on for the team: nothing to see');
select throws_ok($q$select public.team_ai_calls_set('{"on":true}')$q$, 'P0001', 'Calls aren''t on for your team yet', 'and no turning it on');

-- ── b. the switches ──
select pg_temp.ada();
select throws_ok($q$select public.team_ai_calls_admin('{"on":true}', 'b1228000-0000-4000-8000-000000000001')$q$, 'P0001', 'Athena has no phone number yet', 'no number, no calls');
select pg_temp.as_bot();
select is(public.team_ai_line_set('{"number":"+17375550100","agent_id":"ag1"}') ->> 'number', '+17375550100', 'her line is set');
select pg_temp.ada();
select throws_ok($q$select public.team_ai_calls_admin('{"cap":-1}', 'b1228000-0000-4000-8000-000000000001')$q$, 'P0001', null, 'a limit below zero: no');
select lives_ok($q$select public.team_ai_calls_admin('{"on":true,"cap":500}', 'b1228000-0000-4000-8000-000000000001')$q$, 'an admin turns calls on for the team');
select pg_temp.as_owner();
select is(pg_temp.block(), 'not_asked_for', 'on for the team is not on for a leader');
select pg_temp.ross();
select throws_ok($q$select public.team_ai_calls_set('{"on":true,"words":"x"}')$q$, 'P0001', 'Verify your cell first, on the Phone page', 'no verified cell: no');
select pg_temp.lee();
select is(public.team_ai_calls_home() -> 'on', 'false'::jsonb, 'off until they say so');
select is(public.team_ai_calls_home() ->> 'cell', '0199', 'only the last 4 of the cell');
select throws_ok($q$select public.team_ai_calls_set('{"on":true}')$q$, 'P0001', 'That changed. Read it again and turn it on', 'consent needs the exact words');
select throws_ok($q$select public.team_ai_calls_set('{"at":1260}')$q$, 'P0001', null, 'nothing at 9 PM');
select throws_ok($q$select public.team_ai_calls_set('{"at":450}')$q$, 'P0001', null, 'nothing before 8 AM');
select throws_ok($q$select public.team_ai_calls_set('{"at":540}')$q$, 'P0001', 'Pick a time after your written check-in', 'after the written one');
select throws_ok($q$select public.team_ai_calls_set('{"days":[]}')$q$, 'P0001', 'Pick the days', 'at least one day');
select is((public.team_ai_calls_set(jsonb_build_object('on', true, 'at', 840, 'days', '[0,1,2,3,4,5,6]'::jsonb, 'words', public.team_ai_calls_home() ->> 'words')) ->> 'on')::boolean, true, 'they turn it on');
select lives_ok($q$select public.team_ai_calls_set(jsonb_build_object('on', true, 'words', public.team_ai_calls_home() ->> 'words'))$q$, 'twice is fine');
select pg_temp.as_owner();
select is((select count(*)::int from public.team_ai_call_consents), 1, 'one consent on record');
select ok((select phone = '+15125550199' and words like '%an AI, may call my cell ending 0199%' and how = 'settings' from public.team_ai_call_consents), 'with the cell and the words');

-- ── c. when she may call ──
select is(pg_temp.block(), 'check_in_first', 'the written check-in goes first');
update public.team_ai_prefs set checked_on = pg_temp.today();
select is(pg_temp.block(), null, 'then she may');
select is(pg_temp.block(true), 'test_team_only', 'no “call now” on a real team');
update public.team_ai_prefs set tz = pg_temp.zone_at(21) where leader_id = 'a1228000-0000-4000-8000-00000000000a';
select is(pg_temp.block(), 'night', '9 PM: no');
update public.team_ai_prefs set prefs = '{"quiet_from":0,"quiet_to":0}' where leader_id = 'a1228000-0000-4000-8000-00000000000a';
select is(pg_temp.block(), 'night', 'and no setting changes that');
update public.team_ai_prefs set tz = pg_temp.zone_at(7) where leader_id = 'a1228000-0000-4000-8000-00000000000a';
select is(pg_temp.block(), 'night', '7 AM: no');
update public.team_ai_prefs set prefs = '{"quiet_from":13,"quiet_to":15}', tz = pg_temp.zone_at(14) where leader_id = 'a1228000-0000-4000-8000-00000000000a';
select is(pg_temp.block(), 'quiet', 'their own quiet hours count too');
update public.team_ai_prefs set prefs = '{}' where leader_id = 'a1228000-0000-4000-8000-00000000000a';
update public.team_ai_call_prefs set at_min = 720;
select is(pg_temp.block(), 'not_time', 'two hours late is too late');
update public.team_ai_call_prefs set at_min = 900;
select is(pg_temp.block(), 'not_time', 'early is too early');
update public.team_ai_call_prefs set at_min = 840, days = array[(extract(dow from pg_temp.today())::int + 1) % 7];
select is(pg_temp.block(), 'not_time', 'not on a day they didn’t pick');
update public.team_ai_call_prefs set days = '{0,1,2,3,4,5,6}';
update public.deedstone_agent_lines set call_phone = '+15125550197' where agent_id = 'a1228000-0000-4000-8000-00000000000a';
select is(pg_temp.block(), 'new_cell', 'a new cell needs a new yes');
select pg_temp.lee(); select is(public.team_ai_calls_home() -> 'new_cell', 'true'::jsonb, 'and the page says so'); select pg_temp.as_owner();
update public.deedstone_agent_lines set call_phone = '+15125550199' where agent_id = 'a1228000-0000-4000-8000-00000000000a';
update public.team_ai set is_on = false; select is(pg_temp.block(), 'off', 'Athena off = calls off'); update public.team_ai set is_on = true;
update public.team_ai set call_cap_cents = 50; select is(pg_temp.block(), 'limit', 'a call that could pass the limit isn’t made'); update public.team_ai set call_cap_cents = 500;

-- ── d. one call ──
select pg_temp.as_bot();
select is(jsonb_array_length(public.team_ai_call_due() -> 'due'), 1, 'one leader is due');
insert into v select 'c1', (pg_temp.start() ->> 'id')::uuid;
select is((pg_temp.call(pg_temp.v('c1'))).asks, array['a|1', 'a|2', 'a|3'], 'the open questions, in order, and nothing made up');
select is((pg_temp.call(pg_temp.v('c1'))).kind, 'daily', 'the day’s call');
select is(pg_temp.start() ->> 'no', 'busy', 'nobody else on the team at the same time');
select is(public.team_ai_call_get(pg_temp.v('c1')) -> 'facts' ->> 'name', 'Lee Leader', 'who it is with');
select ok(public.team_ai_call_get(pg_temp.v('c1'))::text !~ '\+1512', 'no phone number goes to the AI');
select is(public.team_ai_call_get(pg_temp.v('c1')) -> 'facts' -> 'met', 'false'::jsonb, 'they haven’t talked yet');
select ok((select bool_or(p ->> 'name' = 'Curtis Yates') and not bool_or(p ->> 'name' = 'Other Team') from jsonb_array_elements(public.team_ai_call_as(pg_temp.v('c1'), 'team_tracker') -> 'people') p), 'she sees that leader’s team, not the other');
select lives_ok($q$select public.team_ai_call_as(pg_temp.v('c1'), 'team_ai_do', jsonb_build_object('p_person', pg_temp.pid('Curtis Yates'), 'p_changes', '[{"result":"passed"}]'::jsonb))$q$, 'a change on the call saves');
select throws_ok($q$select public.team_ai_call_as(pg_temp.v('c1'), 'team_ai_do', jsonb_build_object('p_person', pg_temp.pid('Curtis Yates'), 'p_changes', '[{"out":"left"}]'::jsonb))$q$, 'P0001', 'Taking someone off needs your tap', 'taking someone off doesn’t');
select throws_ok($q$select public.team_ai_call_as(pg_temp.v('c1'), 'team_ai_do', jsonb_build_object('p_person', pg_temp.pid('Other Team'), 'p_changes', '[{"confirm":true}]'::jsonb))$q$, 'P0001', null, 'another team’s person: no');
select throws_ok($q$select public.team_ai_call_as(pg_temp.v('c1'), 'team_ai_confirm', '{}')$q$, '42501', 'Not on a call', 'no tapping Yes for them');
select throws_ok($q$select public.team_ai_call_as(pg_temp.v('c1'), 'team_tracker_rules', '{}')$q$, '42501', 'Not on a call', 'no rules');
select lives_ok($q$insert into v select 'rm', (public.team_ai_call_as(pg_temp.v('c1'), 'team_ai_propose', jsonb_build_object('p_kind', 'change', 'p_person', pg_temp.pid('Malik Osborne'), 'p_payload', '{"changes":[{"out":"left"}]}'::jsonb, 'p_title', 'Remove Malik?')) #>> '{}')::uuid$q$, 'a removal can be put on a card');
select lives_ok($q$select public.team_ai_call_as(pg_temp.v('c1'), 'team_ai_answer', jsonb_build_object('p_ask', 'a|1', 'p_said', 'Passed', 'p_changes', jsonb_build_array(jsonb_build_object('person_id', pg_temp.pid('Curtis Yates'), 'changes', '[{"note":"by phone"}]'::jsonb))))$q$, 'an answer settles the question');
select lives_ok($q$select public.team_ai_call_as(pg_temp.v('c1'), 'team_ai_unsure', jsonb_build_object('p_ask', 'a|2', 'p_next', (pg_temp.today() + 2)::text))$q$, '“not sure” leaves it open');
select pg_temp.as_owner();
select is((pg_temp.person('Curtis Yates')).step, 'passed', 'it is on the Tracker');
select is((pg_temp.person('Malik Osborne')).out, null, 'the removal waits');
select ok((select bool_and(call_id = pg_temp.v('c1') and leader_id = 'a1228000-0000-4000-8000-00000000000a') from public.team_ai_actions), 'every change knows its call and its leader');
select ok(exists (select 1 from public.team_people_log where by_name = 'Lee Leader (told Athena by phone)'), 'the history says it was by phone');
select is(current_setting('athena.call', true), '', 'and the call isn’t left switched on');
select throws_ok($q$select public.team_ai_do(null, pg_temp.pid('Curtis Yates'), '[{"confirm":true}]')$q$, '42501', null, 'nobody signed in: no change without a call');
select pg_temp.lee();
select throws_ok($q$select public.team_ai_do(null, (select id from v where k = 'rm'), '[{"confirm":true}]')$q$, 'P0001', 'Say that again', 'the app can’t use the call’s way in');
select throws_ok($q$select public.team_ai_do(null, null, '[{"confirm":true}]')$q$, 'P0001', 'Say that again', 'nor with nothing');

-- ── e. call me later, the end, no second call ──
select pg_temp.as_bot();
select is(public.team_ai_call_set(pg_temp.v('c1'), '{"provider_id":"p1","mem":{"turn":2},"pending":{"x":1},"cards":[{"type":"done"}],"later":60}') -> 'ok', 'true'::jsonb, 'later today');
select is(public.team_ai_call_set(pg_temp.v('c1'), '{"asks":["zz|after:exam"]}') -> 'ok', 'true'::jsonb, 'a follow-up question joins the call');
select ok('zz|after:exam' = any((pg_temp.call(pg_temp.v('c1'))).asks), 'and is on its list');
update public.team_ai_calls set asks = array_remove(asks, 'zz|after:exam');
select is(public.team_ai_call_set(pg_temp.v('c1'), '{"later":700}') ->> 'no', 'too_late', 'not tonight after nine');
select is((pg_temp.call(pg_temp.v('c1'))).pending, '{"x":1}'::jsonb, 'what was read back waits');
select is(public.team_ai_call_done(pg_temp.v('c1'), '{"outcome":"answered","secs":90,"transcript":"secret","post":{"text":"From our call","cards":[]}}'), true, 'the end');
select is(public.team_ai_call_done(pg_temp.v('c1'), '{"outcome":"answered","secs":90,"micros":180000,"post":{"text":"From our call","cards":[]}}'), false, 'the end again: only the price is added');
select throws_ok($q$select public.team_ai_call_as(pg_temp.v('c1'), 'team_tracker')$q$, 'P0001', 'That call is over', 'nothing after the end');
select pg_temp.as_owner();
select is((select count(*)::int from public.team_ai_messages where text = 'From our call' and leader_id = 'a1228000-0000-4000-8000-00000000000a'), 1, 'one summary in the chat');
select is((pg_temp.call(pg_temp.v('c1'))).micros, 180000::bigint, 'the price is kept');
select is((pg_temp.call(pg_temp.v('c1'))).transcript, null, 'no transcript for a real team');
select ok((select met_at is not null from public.team_ai_call_prefs where leader_id = 'a1228000-0000-4000-8000-00000000000a'), 'next time she skips the introduction');
select is(pg_temp.block(), 'called', 'one call a day');
update public.team_ai_calls set callback_at = now() - interval '5 minutes';
select is(public.team_ai_call_facts((select team_id from public.team_ai_calls where id = pg_temp.v('c1')), 'a1228000-0000-4000-8000-00000000000a') -> 'back', 'true'::jsonb, 'she knows they asked for this call');
select is(pg_temp.block(), null, 'except the one they asked for');
select pg_temp.as_bot();
insert into v select 'c2', (pg_temp.start() ->> 'id')::uuid;
select is((pg_temp.call(pg_temp.v('c2'))).kind, 'callback', 'the later call');
select is((pg_temp.call(pg_temp.v('c2'))).asks, array['a|3'], 'only what is still open for them');
select is(public.team_ai_call_set(pg_temp.v('c2'), '{"later":60}') ->> 'no', 'once', 'one “later” a day');
select public.team_ai_call_done(pg_temp.v('c2'), '{"outcome":"voicemail","secs":8,"micros":9000,"post":{"text":"never","cards":[]}}');
select is(pg_temp.start() ->> 'no', 'called', 'and no redial after a voicemail');
select pg_temp.as_owner();
select is((select count(*)::int from public.team_ai_messages where text = 'never'), 0, 'nothing is posted for a voicemail');

-- ── f. they call her ──
select pg_temp.as_bot();
insert into v select 'in', (public.team_ai_call_in('+15125550199', 'p-in') ->> 'id')::uuid;
select is((pg_temp.call(pg_temp.v('in'))).leader_id, 'a1228000-0000-4000-8000-00000000000a'::uuid, 'known by the verified cell');
select is((public.team_ai_call_in('+15125550199', 'p-in') ->> 'id')::uuid, pg_temp.v('in'), 'asked twice, one call');
select is(public.team_ai_call_set(pg_temp.v('in'), '{"later":60}') ->> 'no', 'once', 'she doesn’t ring back a call they made');
select is(public.team_ai_call_in('+15125550198', 'p-ben') ->> 'no', 'unknown', 'an agent’s cell: not a leader');
select is(public.team_ai_call_in('+15125559999', 'p-x1') ->> 'no', 'unknown', 'a stranger');
select is(public.team_ai_call_in('+15125559999', 'p-x2') ->> 'no', 'unknown', 'twice');
select is(public.team_ai_call_in('+15125559999', 'p-x3') ->> 'no', 'reject', 'then it doesn’t pick up');
select is(public.team_ai_call_in(null, 'p-h1') ->> 'no', 'unknown', 'a hidden number is a stranger');
select is(public.team_ai_call_in('anonymous', 'p-h2') ->> 'no', 'unknown', 'whatever it says');
select throws_ok($q$select public.team_ai_call_as((public.team_ai_call_in('+15125550196', 'p-y') ->> 'id')::uuid, 'team_tracker')$q$, 'P0001', 'That call is over', 'a stranger’s call can’t read or change anything');
-- “stop calling me”
select public.team_ai_call_set(pg_temp.v('in'), '{"stop":"stop calling me please"}');
select pg_temp.as_owner();
select ok((select not is_on from public.team_ai_call_prefs where leader_id = 'a1228000-0000-4000-8000-00000000000a'), 'said on a call: off');
select ok(exists (select 1 from public.team_ai_call_consents where what = 'off' and how = 'said_stop' and words = 'stop calling me please'), 'with their words on record');
select is(pg_temp.block(), 'not_asked_for', 'no more calls');
update public.team_ai set call_cap_cents = 60 where team_id = 'b1228000-0000-4000-8000-000000000001';
select pg_temp.as_bot();
select is(public.team_ai_call_in('+15125550199', 'p-in2') ->> 'no', 'limit', 'at the limit she says so instead');
select pg_temp.ada();
select is(public.team_ai_calls_home() -> 'admin' -> 'cap', '60'::jsonb, 'the admin sees the limit');
select * from finish();
rollback;
