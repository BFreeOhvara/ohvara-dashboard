-- p1245_own_updates — pgTAP checks for 390: agents update themselves, leaders just look.
-- RUN: `npm run test:sql -- supabase/tests/p1245_own_updates.sql` (PGlite, in memory). Never against live.
begin;
update public.app_settings set same_for_all = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();
grant usage on schema extensions to recruit;
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1245000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.s(k text) returns uuid language sql immutable as $$ select ('51245000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.p(k text) returns uuid language sql immutable as $$ select ('b1245000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.t(n int) returns uuid language sql immutable as $$ select ('c1245000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.be(k text, r text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', r, 'session_id', pg_temp.s(k))::text, true), set_config('role', r, true); $$;
create function pg_temp.bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('role', 'service_role', true); $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create temp table r (k text primary key, v jsonb); grant all on r to authenticated, anon, service_role, recruit;

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', 'p1245_' || k || '@example.com', jsonb_build_object('provider', 'email', 'role', 'agent'), jsonb_build_object('full_name', nm), now(), now()
  from (values ('a', 'Casey Rivers'), ('b', 'Ben Agent'), ('c', 'Olga Other'), ('f', 'Fay Agent')) x(k, nm);
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values
  (pg_temp.t(1), 'Saint Test', pg_temp.u('a'), pg_temp.u('a'), 'house', 'active', true), (pg_temp.t(2), 'Other Team', pg_temp.u('c'), pg_temp.u('c'), 'house', 'active', true);
select public.agent_team_put(pg_temp.u('a'), pg_temp.t(1), 'leader', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('b'), pg_temp.t(1), 'admin', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('c'), pg_temp.t(2), 'leader', pg_temp.u('c'));
select public.agent_team_put(pg_temp.u('f'), pg_temp.t(2), 'admin', pg_temp.u('c'));
insert into public.team_tracker_settings (team_id, paths_on) values (pg_temp.t(1), true), (pg_temp.t(2), true) on conflict (team_id) do update set paths_on = true;
insert into public.team_ai (team_id, is_on, cfg) values (pg_temp.t(1), true, '{"tracker_notes":true}'), (pg_temp.t(2), true, '{"tracker_notes":true}') on conflict (team_id) do update set is_on = true, cfg = excluded.cfg;
delete from public.team_people where team_id in (pg_temp.t(1), pg_temp.t(2));
insert into public.team_people (id, team_id, agent_id, name, step, npn, phone, email, dates) values
  (pg_temp.p('1'), pg_temp.t(1), pg_temp.u('b'), 'Ben Agent', 'exam', null, '+15125550145', 'p1245_b@example.com', jsonb_build_object('exam_at', to_char(now() - interval '1 day', 'YYYY-MM-DD') || 'T10:00', 'course_start', '2026-01-01')),
  (pg_temp.p('2'), pg_temp.t(1), null, 'Priya Nolan', 'passed', null, null, 'p1245_q@example.com', '{"exam_result":"passed","exam_result_at":"2026-01-05"}'),
  (pg_temp.p('3'), pg_temp.t(1), null, 'Nora None', 'studying', null, null, null, '{}'),
  (pg_temp.p('4'), pg_temp.t(2), pg_temp.u('f'), 'Fay Agent', 'contracting', '20010045', null, null, '{}');
create function pg_temp.q(k text) returns jsonb language sql stable as $$ select jsonb_build_object('key', k, 'kind', 'result', 'urgent', 0, 'text', 'How did your test go?', 'short', 'the test',
  'facts', jsonb_build_object('step', 'exam', 'dates', jsonb_build_object('exam_at', (select dates ->> 'exam_at' from public.team_people where id = pg_temp.p('1')))),
  'answers', '[{"id":"passed","label":"Passed","changes":[{"result":"passed"}]},{"id":"failed","label":"Didn’t pass","changes":[{"result":"failed"}]},{"id":"moved","label":"It moved","date":"exam_booked","time":true},{"id":"not_yet","label":"Not yet","again":2},{"id":"stuck","label":"Something’s in the way","words":"What?"}]'::jsonb) $$;
grant execute on all functions in schema pg_temp to authenticated, service_role, recruit;

-- ── a. off = exactly as before ──
select pg_temp.bot();
select is(public.team_own_data(pg_temp.t(1)), '{"on":false}'::jsonb, 'a1 off by default');
select is(public.team_own_send(pg_temp.t(1), pg_temp.p('1'), pg_temp.q('result:x'), 'T', 'D'), null, 'a2 off: nothing is asked');
select public.team_tracker_post(jsonb_build_object('team_id', pg_temp.t(1), 'leader_id', pg_temp.u('a'), 'asks', jsonb_build_array(jsonb_build_object('key', pg_temp.p('1') || '|result:x', 'ask', jsonb_build_object('key', 'result:x', 'person_id', pg_temp.p('1'), 'text', 'Did Ben pass?', 'answers', '[]'::jsonb)))));
select pg_temp.owner(); select is((select count(*)::int from public.team_ai_asks where team_id = pg_temp.t(1) and status = 'open'), 1, 'a3 off: a leader still gets a question');
select pg_temp.be('b'); select is(public.my_next_step(), '{"on":false}'::jsonb, 'a4 off: no card');
select ok(not exists (select 1 from jsonb_array_elements(public.my_notification_list()) x where x ->> 'type' like 'my\_step%' or x ->> 'type' like 'tracker%'), 'a5 off: no new rows in Settings for an agent');
select pg_temp.be('a'); select ok(not public.team_tracker() ? 'own' and (public.team_tracker_asks() ->> 'own') = 'false', 'a6 off: the page gets nothing new');
select ok(exists (select 1 from jsonb_array_elements(public.my_notification_list()) x where x ->> 'type' = 'tracker_question') and not exists (select 1 from jsonb_array_elements(public.my_notification_list()) x where x ->> 'type' = 'tracker_day'), 'a7 off: a leader''s settings are the same');

-- ── b. the switch ──
select pg_temp.owner(); select public.team_own_switch(pg_temp.t(1), true);
select is((select status from public.team_ai_asks where team_id = pg_temp.t(1)), 'closed', 'b1 the open question to leaders closes');
select pg_temp.bot();
select public.team_tracker_post(jsonb_build_object('team_id', pg_temp.t(1), 'leader_id', pg_temp.u('a'), 'asks', jsonb_build_array(jsonb_build_object('key', pg_temp.p('1') || '|npn:1', 'ask', jsonb_build_object('key', 'npn:1', 'person_id', pg_temp.p('1'), 'text', 'NPN?', 'answers', '[]'::jsonb)))));
select public.team_ai_post(jsonb_build_object('team_id', pg_temp.t(1), 'leader_id', pg_temp.u('a'), 'asks', jsonb_build_array(jsonb_build_object('key', pg_temp.p('1') || '|npn:2', 'ask', jsonb_build_object('key', 'npn:2', 'person_id', pg_temp.p('1'), 'text', 'NPN?', 'answers', '[]'::jsonb)))));
select pg_temp.owner(); select is((select count(*)::int from public.team_ai_asks where team_id = pg_temp.t(1) and status <> 'closed'), 0, 'b2 nobody can make a question for a leader now');
select pg_temp.bot();
insert into r select 'd', public.team_own_data(pg_temp.t(1));
select is((select v #>> array['people', pg_temp.p('1')::text, 'how'] from r where k = 'd'), 'bell', 'b3 an account: the bell');
select is((select v #>> array['people', pg_temp.p('2')::text, 'how'] from r where k = 'd'), 'unsent', 'b4 an email, no portal yet');
select is((select v #>> array['people', pg_temp.p('3')::text, 'how'] from r where k = 'd'), 'none', 'b5 no email, no account: no way to reach them');

-- ── c. asking: once a day ──
select is(public.team_own_send(pg_temp.t(1), pg_temp.p('1'), pg_temp.q('result:x'), 'How did your test go?', 'One tap'), 'bell', 'c1 asked in the bell');
select is(public.team_own_send(pg_temp.t(1), pg_temp.p('1'), pg_temp.q('result:x'), 'How did your test go?', 'One tap'), null, 'c2 not twice in a day');
select is(public.team_own_send(pg_temp.t(1), pg_temp.p('1'), pg_temp.q('other:x'), 'Another', 'thing'), null, 'c3 nor another thing that day');
select is(public.team_own_send(pg_temp.t(1), pg_temp.p('3'), pg_temp.q('result:x'), 'x', 'y'), null, 'c4 nobody without a way to reach them');
select is(public.team_own_send(pg_temp.t(2), pg_temp.p('4'), pg_temp.q('result:x'), 'x', 'y'), null, 'c5 not another team');
select pg_temp.owner();
select is((select count(*)::int from public.notifications where profile_id = pg_temp.u('b') and type = 'my_step'), 1, 'c6 one bell row');
select is((select count(*)::int from public.notifications where profile_id = pg_temp.u('a') and type like 'tracker%'), 0, 'c7 the leader heard nothing');
update public.team_own_asks set told = array[now() - interval '1 day']; update public.notifications set dedupe_key = 'yesterday' where type = 'my_step';
select pg_temp.bot(); select is(public.team_own_send(pg_temp.t(1), pg_temp.p('1'), pg_temp.q('result:x'), 'How did your test go?', 'Just checking'), 'bell', 'c8 the next day: a nudge');
select pg_temp.owner(); select is((select count(*)::int from public.notifications where profile_id = pg_temp.u('b') and type = 'my_step_nudge'), 1, 'c9 marked as a reminder');

-- ── d. answering, undo, and what isn't allowed ──
select pg_temp.be('b');
insert into r select 'c', public.my_next_step();
select is((select v #>> '{ask,text}' from r where k = 'c'), 'How did your test go?', 'd1 the card asks it');
select ok(not (select v::text from r where k = 'c') ~ 'p1245_b@|5125550145', 'd2 no email or phone in the card');
select throws_ok($$select public.my_next_answer('result:x', '{"id":"nope"}')$$, 'P0001', 'That answer is gone', 'd3 only an answer that was offered');
select throws_ok($$select public.my_next_answer('result:nope', '{"id":"passed"}')$$, 'P0001', null, 'd4 only a question that exists');
select throws_ok($$select public.my_next_answer('step:exam_passed', '{"id":"yes"}')$$, 'P0001', 'Your leader marks that one', 'd5 no ticking a step that isn''t theirs');
select throws_ok($$select public.my_next_answer('result:x', '{"id":"moved","date":"2020-01-01"}')$$, 'P0001', 'Pick a day from today on', 'd6 a day in the past');
insert into r select 'a', public.my_next_answer('result:x', '{"id":"failed"}');
select is((select v ->> 'said' from r where k = 'a'), 'Didn’t pass', 'd7 saved');
select pg_temp.owner(); select is((select step from public.team_people where id = pg_temp.p('1')), 'studying', 'd8 their step moved');
select is((select confirmed_by from public.team_people where id = pg_temp.p('1')), 'Ben (their page)', 'd9 under their own name');
select pg_temp.be('b'); select throws_ok($$select public.my_next_answer('result:x', '{"id":"passed"}')$$, 'P0001', null, 'd10 answered once');
select public.my_next_undo('result:x');
select pg_temp.owner(); select is((select step || coalesce(dates ->> 'exam_result', '-') from public.team_people where id = pg_temp.p('1')), 'exam-', 'd11 undo puts everything back');
select is((select status from public.team_own_asks where person_id = pg_temp.p('1') and ask_key = 'result:x'), 'open', 'd12 and the question is open again');
select pg_temp.be('b'); select public.my_next_answer('result:x', '{"id":"passed"}');
select pg_temp.be('a'); insert into r select 't', public.team_tracker();
select is((select v #>> array['own', 'people', pg_temp.p('1')::text, 'last', 'said'] from r where k = 't'), 'Passed', 'd13 the leader sees it at once');
select pg_temp.owner(); select is((select step from public.team_people where id = pg_temp.p('1')), 'passed', 'd14 moved to Passed');

-- ── e. "Not yet", and closing by itself ──
update public.team_own_asks set told = '{}';
select pg_temp.bot();
insert into r select 'f1', jsonb_build_object('key', 'after:license', 'urgent', 4, 'text', 'Did you buy it?', 'facts', '{"step":"passed","dates":{"license_at":null},"done":["license"]}'::jsonb, 'answers', '[{"id":"yes","label":"I bought it","changes":[{"done":"license"}]},{"id":"not_yet","label":"Not yet","again":1}]'::jsonb);
select is(public.team_own_send(pg_temp.t(1), pg_temp.p('1'), (select v from r where k = 'f1'), 'Did you buy it?', 'x'), 'bell', 'e1 asked');
select pg_temp.be('b'); select public.my_next_answer('after:license', '{"id":"not_yet"}');
select pg_temp.owner(); select is((select status || ' ' || (next_on > current_date - 1)::text from public.team_own_asks where ask_key = 'after:license'), 'later true', 'e2 not yet = later');
select pg_temp.bot(); select is(public.team_own_send(pg_temp.t(1), pg_temp.p('1'), (select v from r where k = 'f1'), 'x', 'x'), null, 'e3 not asked again before then');
select pg_temp.be('a'); select public.team_tracker_change(pg_temp.p('1'), '{"done":"license"}');
select pg_temp.owner(); select is((select status from public.team_own_asks where ask_key = 'after:license'), 'closed', 'e4 a leader who knows taps it in: the question closes');
select pg_temp.be('b'); select is(public.my_next_step() -> 'ask', 'null'::jsonb, 'e5 and leaves the card');

-- ── f. a leader's buttons ──
select throws_ok(format('select public.team_own_nudge(%L)', pg_temp.p('1')), '42501', null, 'f1 an agent can''t nudge');
select throws_ok(format('select public.team_own_confirm(%L, %L)', pg_temp.p('1'), 'exam_passed'), '42501', null, 'f2 or confirm their own word');
select pg_temp.be('c'); select throws_ok(format('select public.team_own_nudge(%L)', pg_temp.p('1')), 'P0001', null, 'f3 another team''s leader can''t');
select pg_temp.owner(); update public.team_own_asks set told = '{}'; delete from public.notifications where profile_id = pg_temp.u('b');
select pg_temp.be('a'); select is(public.team_own_nudge(pg_temp.p('1')) ->> 'how', 'bell', 'f4 a nudge goes out');
select throws_like(format('select public.team_own_nudge(%L)', pg_temp.p('1')), '%already got one today%', 'f5 once a day');
select throws_like(format('select public.team_own_nudge(%L)', pg_temp.p('3')), '%no way to message%', 'f6 nobody to send it to');
select public.team_own_confirm(pg_temp.p('1'), 'exam_passed');
select pg_temp.owner(); select is((select done -> 'exam_passed' ->> 'by' || ' ' || step from public.team_people where id = pg_temp.p('1')), 'Casey Rivers passed', 'f7 confirmed by the leader, the step stays');
select pg_temp.be('a'); select throws_ok($$select public.team_own_rules('{"from":3}')$$, 'P0001', null, 'f8 never at night');
select public.team_own_rules('{"quiet_days":4,"nudges":1}'); select is(public.team_tracker() #>> '{rules,own,quiet_days}', '4', 'f9 limits are settings');

-- ── g. the recruit's portal and its email ──
-- (an NPN on file used to hide every question from a licensed person)
select pg_temp.owner(); select ok(public.team_own_facts('{"facts":{"step":"contracting"}}', p), 'f10 a licensed person can be asked') from public.team_people p where id = pg_temp.p('4'); select pg_temp.be('a');
insert into r select 'q', public.recruit_link(pg_temp.p('2'), 'p1245_q@example.com');
select pg_temp.bot(); insert into public.pending_signups (email, role) values ('p1245_q@example.com', 'recruit');
select pg_temp.owner();
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', pg_temp.u('e'), 'authenticated', 'recruit', 'p1245_q@example.com', '{}', '{}', now(), now());
insert into auth.sessions (id, user_id) select pg_temp.s(k), pg_temp.u(k) from (values ('a'), ('b'), ('e')) x(k);
select public.recruit_account(pg_temp.p('2'), pg_temp.u('e')); select public.team_path_sent(pg_temp.p('2')); update public.team_path set mail_at = null, tz = 'America/Chicago', tz_known = true;
select pg_temp.bot();
insert into r select 'f2', jsonb_build_object('key', 'after:license', 'urgent', 4, 'text', 'Did you buy your state license?', 'facts', '{"step":"passed","dates":{"license_at":null}}'::jsonb, 'answers', '[{"id":"yes","label":"I bought it","changes":[{"done":"license"}]},{"id":"not_yet","label":"Not yet","again":1}]'::jsonb);
select is(public.team_own_send(pg_temp.t(1), pg_temp.p('2'), (select v from r where k = 'f2'), 'x', 'y'), 'mail', 'g1 somebody with a portal: by email');
insert into r select 'ml', public.my_path_mail_list((current_date + 1 + time '18:00') at time zone 'America/Chicago');
select is((select x #>> '{own,ask,key}' from r, jsonb_array_elements(v) x where k = 'ml' and x ->> 'person_id' = pg_temp.p('2')::text), 'after:license', 'g2 the email run gets it');
select is(public.my_path_mail_take(pg_temp.p('2'), 'ask:x:0'), true, 'g3 taken'); select public.team_own_told(pg_temp.p('2'), 'after:license');
select is(public.my_path_mail_take(pg_temp.p('2'), 'other'), false, 'g4 one email a day');
select is(public.team_own_send(pg_temp.t(1), pg_temp.p('2'), (select v from r where k = 'f2'), 'x', 'y'), null, 'g5 and nothing else that day');
select pg_temp.be('a'); select throws_like(format('select public.recruit_nudge(%L)', pg_temp.p('2')), '%already got an email today%', 'g6 not even a nudge');
select pg_temp.be('e', 'recruit'); insert into r select 'rh', public.recruit_home();
select is((select v #>> '{own,ask,key}' from r where k = 'rh'), 'after:license', 'g7 their portal asks the same');
insert into r select 'rs', public.recruit_save('{"own":{"key":null,"pick":{"id":"yes"}}}');
select is((select v #>> '{own,last,said}' from r where k = 'rs'), 'I bought it', 'g8 the email''s one tap finds the question by itself');
select public.recruit_save('{"own_undo":"after:license"}');
select pg_temp.owner(); select is((select dates ->> 'license_at' from public.team_people where id = pg_temp.p('2')), null, 'g9 undo from the portal');
select pg_temp.be('e', 'recruit'); select throws_ok('select public.my_next_step()', '42501', null, 'g10 a recruit has no other door');

-- ── h. who can call what ──
select pg_temp.be('b');
select throws_ok(format('select public.%s', x), '42501', null, 'h ' || x) from (values ('team_own_data(null)'), ('team_own_send(null,null,null,null,null)'), ('team_own_answer(null,null,null)'), ('team_own_undo(null,null)'), ('team_own_switch(null,true)'), ('team_own_json(null)'), ('team_own_apply(null,null,null)'), ('team_own_told(null,null)'), ('my_own_person()')) v(x);
select throws_ok('select * from public.team_own_asks', '42501', null, 'h table');
select pg_temp.be('f'); select is(public.my_next_step(), '{"on":false}'::jsonb, 'h2 the other team: nothing');

-- ── i. off again ──
select pg_temp.owner(); select public.team_own_switch(pg_temp.t(1), false);
select is((select count(*)::int from public.team_own_asks where status in ('open', 'later')), 0, 'i1 off: nothing stays open');
select pg_temp.be('b'); select is(public.my_next_step(), '{"on":false}'::jsonb, 'i2 off: no card');
select * from finish();
rollback;
