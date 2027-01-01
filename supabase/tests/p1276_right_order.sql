-- p1276_right_order — pgTAP checks for 400_p1276_right_order.sql: the leader's form before orientation, cleared last and only when nothing else is open,
-- a test booked while the course goes on, and the new ticks. The order against the pages' own lists: src/p1276.test.js.
-- RUN: `npm run test:sql -- supabase/tests/p1276_right_order.sql` (PGlite, in memory). Never against live.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
grant usage on schema extensions to recruit;
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1276000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.s(k text) returns uuid language sql immutable as $$ select ('51276000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.p(k text) returns uuid language sql immutable as $$ select ('b1276000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.t(n int) returns uuid language sql immutable as $$ select ('c1276000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.be(k text, r text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', r, 'session_id', pg_temp.s(k))::text, true), set_config('role', r, true); $$;
create function pg_temp.bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('role', 'service_role', true); $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', 'p1276_' || k || '@example.com', jsonb_build_object('provider', 'email', 'role', 'agent'), jsonb_build_object('full_name', nm), now(), now()
  from (values ('a', 'Casey Rivers'), ('b', 'Ben Agent')) x(k, nm);
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values (pg_temp.t(1), 'Saint Test', pg_temp.u('a'), pg_temp.u('a'), 'house', 'active', true);
insert into public.door_teams (team_id, is_on) values (pg_temp.t(1), true) on conflict (team_id) do update set is_on = true;      -- P1300: the Academy, orientation and VTR are only for a team that has Eterna
select public.agent_team_put(pg_temp.u('a'), pg_temp.t(1), 'leader', pg_temp.u('a')); select public.agent_team_put(pg_temp.u('b'), pg_temp.t(1), 'admin', pg_temp.u('a'));
insert into public.team_tracker_settings (team_id, paths_on) values (pg_temp.t(1), true) on conflict (team_id) do update set paths_on = true;
insert into public.team_ai (team_id, is_on, cfg) values (pg_temp.t(1), true, '{"tracker_notes":true}') on conflict (team_id) do update set is_on = true, cfg = excluded.cfg;
update public.team_tracker_settings set own_updates = true where team_id = pg_temp.t(1);
delete from public.team_people where team_id = pg_temp.t(1) and agent_id is null;
-- 1 Marcus: new, on day one. 2 Dana: licensed before. 3 Nora: on the Tracker, no portal. 4 Pat: failed once. 5 Ben: already an agent, at sign off.
insert into public.team_people (id, team_id, name, step, npn, dates) values
  (pg_temp.p('1'), pg_temp.t(1), 'Marcus Dunn', 'studying', null, '{}'), (pg_temp.p('2'), pg_temp.t(1), 'Dana Ortiz', 'contracting', '20010044', '{}'),
  (pg_temp.p('3'), pg_temp.t(1), 'Nora None', 'signoff', '20010045', '{}'), (pg_temp.p('4'), pg_temp.t(1), 'Pat Again', 'studying', null, '{}');
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', null, 'p1276_' || k || '@example.com', '{"provider":"email","role":"recruit"}', '{}', now(), now() from (values ('d'), ('e'), ('f')) x(k);
insert into public.team_path (person_id, team_id, email, made_by, user_id, sent_at, info, token, tz)
select pg_temp.p(n), pg_temp.t(1), 'p1276_' || k || '@example.com', pg_temp.u('a'), pg_temp.u(k), now(), i::jsonb, repeat(k, 64), 'America/New_York' from (values ('1', 'd', '{"state":"Texas"}'), ('2', 'e', '{"npn":"20010044"}'), ('4', 'f', '{}')) x(n, k, i);
insert into auth.sessions (id, user_id) select pg_temp.s(k), pg_temp.u(k) from (values ('a'), ('b'), ('d'), ('e'), ('f')) x(k);
create function pg_temp.day(n int, t text default null) returns text language sql stable as $$ select to_char((now() at time zone 'America/New_York')::date + n, 'YYYY-MM-DD') || coalesce('T' || t, '') $$;
-- what a recruit does, what their leader does, and what comes back
create function pg_temp.rec(k text, c jsonb) returns text language plpgsql as $$ begin perform pg_temp.be(k, 'recruit'); perform public.recruit_save(c, 'America/New_York'); perform pg_temp.owner(); return 'saved'; exception when others then perform pg_temp.owner(); return sqlerrm; end $$;
create function pg_temp.lead(n text, c jsonb) returns text language plpgsql as $$ begin perform pg_temp.be('a'); perform public.team_tracker_change(pg_temp.p(n), c); perform pg_temp.owner(); return 'saved'; exception when others then perform pg_temp.owner(); return sqlerrm; end $$;
create function pg_temp.fill(n text, c jsonb) returns text language plpgsql as $$ begin perform pg_temp.be('a'); perform public.recruit_fill(pg_temp.p(n), c); perform pg_temp.owner(); return 'saved'; exception when others then perform pg_temp.owner(); return sqlerrm; end $$;
create function pg_temp.at(n text) returns text language sql volatile as $$ select step from public.team_people where id = pg_temp.p(n) $$;
create function pg_temp.open(n text) returns int language sql volatile as $$ select cardinality(public.team_steps_open(p)) from public.team_people p where id = pg_temp.p(n) $$;
create function pg_temp.words(n text) returns text language sql volatile as $$ select public.team_open_words(p) from public.team_people p where id = pg_temp.p(n) $$;
create function pg_temp.has(n text, k text) returns boolean language sql volatile as $$ select coalesce((select w.done from public.team_path w where w.person_id = p.id), '{}') || p.done ? k from public.team_people p where id = pg_temp.p(n) $$;

-- ── a. the course goes on after they book ──
select ok((select bool_and(not has_function_privilege(r, f, 'execute')) from unnest(array['anon', 'authenticated', 'recruit']) r, unnest(array['public.team_course_open(team_people)', 'public.team_form_in(team_people)', 'public.team_steps_open(team_people)', 'public.team_open_words(team_people)']) f), 'a0 nobody calls the helpers');
select is(pg_temp.rec('d', '{"done":"course_start"}'), 'saved', 'a1 day one');
select is(pg_temp.rec('d', jsonb_build_object('done', 'exam_booked', 'date', pg_temp.day(16, '10:30'))), 'saved', 'a2 a test date on day one');
select is(pg_temp.at('1'), 'studying', 'a3 still studying');
select is((select dates ->> 'exam_at' from public.team_people where id = pg_temp.p('1')), pg_temp.day(16, '10:30'), 'a4 with the date');
select is(pg_temp.rec('d', '{"chapters":5}'), 'saved', 'a5 and the chapters go on');
select is(pg_temp.rec('d', '{"result":"passed"}'), 'Your test hasn''t started yet', 'a6 no result before the day');
select is(pg_temp.rec('d', jsonb_build_object('done', 'exam_booked', 'date', pg_temp.day(17, '08:00'))), 'saved', 'a7 it moved');
select is(pg_temp.rec('d', '{"chapters":12}') || pg_temp.at('1'), 'savedstudying', 'a8 twelve chapters, and the course exam is still there');
select is(pg_temp.rec('d', '{"done":"course_exam"}') || pg_temp.at('1'), 'savedexam', 'a9 the course is done: now the test is next');
select is((select string_agg(text, ' | ' order by at, id) from public.team_people_log where person_id = pg_temp.p('1') and text like '%→%'), 'Studying → Exam booked', 'a10 History says it once');
-- somebody without a portal goes to Exam booked right away, like before
update public.team_people set step = 'studying' where id = pg_temp.p('3');
select is(pg_temp.lead('3', jsonb_build_object('done', 'exam_booked', 'date', pg_temp.day(4))) || pg_temp.at('3'), 'savedexam', 'a11 no portal: as before');
-- a leader books it for somebody with a portal
select is(pg_temp.lead('4', jsonb_build_object('done', 'exam_booked', 'date', pg_temp.day(4))) || pg_temp.at('4'), 'savedstudying', 'a12 a portal: they go on studying');
update public.team_people set dates = dates || jsonb_build_object('exam_at', pg_temp.day(0, '00:01')) where id = pg_temp.p('4');
select is(pg_temp.rec('f', '{"result":"failed"}') || pg_temp.at('4'), 'savedstudying', 'a13 they took it before the course was done, and didn''t pass');
select is(pg_temp.rec('f', '{"result":"passed"}'), 'Add your test date first', 'a14 no second answer about the old date');
select is(pg_temp.lead('4', jsonb_build_object('done', 'exam_booked', 'date', pg_temp.day(5))), 'saved', 'a14a their leader books the new date');
select is((select dates ->> 'retake_at' = pg_temp.day(5) and not dates ? 'said_result' from public.team_people where id = pg_temp.p('4')), true, 'a14b and their page asks how that one went');
select is(pg_temp.rec('f', jsonb_build_object('done', 'exam_booked', 'date', pg_temp.day(0, '00:02'))), 'saved', 'a15 a new date');
select is((select dates ->> 'exam_at' = pg_temp.day(0, '00:01') and dates ->> 'retake_at' = pg_temp.day(0, '00:02') from public.team_people where id = pg_temp.p('4')), true, 'a16 kept apart from the first');
select is(pg_temp.rec('f', '{"done":"course_exam"}') || pg_temp.at('4'), 'savedstudying', 'a17 finishing the course doesn''t undo a failed test');
select is(pg_temp.rec('f', '{"result":"passed"}') || pg_temp.at('4'), 'savedpassed', 'a18 the second time it worked');

-- ── b. their leader's form opens orientation ──
update public.team_people set step = 'passed', npn = '20010046', dates = dates || '{"exam_result":"passed"}', done = done || '{"exam_passed":true,"license":true,"npn_issued":true}' where id = pg_temp.p('1');
select is(pg_temp.rec('d', jsonb_build_object('done', 'orientation', 'date', pg_temp.day(1, '15:00'))), 'Your leader sends one form first', 'b1 not before the form');
select is(pg_temp.fill('1', jsonb_build_object('done', 'orientation', 'date', pg_temp.day(1, '15:00'))), 'Send Eterna their form first', 'b2 nor by their leader');
-- signing up for the last sign off early doesn't stand in for the form
select is(pg_temp.rec('d', jsonb_build_object('done', 'sign_off', 'date', pg_temp.day(2, '12:00'))) || pg_temp.rec('d', jsonb_build_object('done', 'orientation', 'date', pg_temp.day(1, '15:00'))), 'savedYour leader sends one form first', 'b2a the sign off never opens orientation');
select ok((select 'Send Eterna the upline form' = any (public.team_steps_open(p)) from public.team_people p where id = pg_temp.p('1')), 'b2b and the form stays on the leader''s list');
update public.team_people set done = done - 'sign_off', dates = dates - 'signoff_session_at' where id = pg_temp.p('1');
-- the page gets the recruit's own clock, so a leader somewhere else picks the right hour
select is(public.my_path_me(pg_temp.p('1')) ->> 'tz', 'America/New_York', 'b2c their clock');
select is(string_agg(pg_temp.rec('d', jsonb_build_object('done', k)), ',' order by k), 'Your leader marks that one,Your leader marks that one,Your leader marks that one', 'b3 the leader''s own three stay the leader''s') from unnest(array['cleared', 'upline', 'vtr']) k;
select is(pg_temp.rec('d', '{"done":"carrier_proof"}') || pg_temp.has('1', 'carrier_proof'), 'savedtrue', 'b4 carrier proof is theirs to tick, and it''s on the leader''s list');
select is(pg_temp.rec('d', '{"done":"headshot"}') || pg_temp.has('1', 'headshot'), 'savedtrue', 'b5 the headshot too');
select is(pg_temp.lead('1', '{"done":"upline"}'), 'saved', 'b6 the leader sends it');
select is((select text from public.team_people_log where person_id = pg_temp.p('1') order by at desc, id desc limit 1), 'Send Eterna their form', 'b7 and History has its real name');
select is(pg_temp.rec('d', jsonb_build_object('done', 'orientation', 'date', pg_temp.day(-4, '15:00'))), 'Pick a day from today on', 'b8 not last week''s');
select is(pg_temp.rec('d', jsonb_build_object('done', 'orientation', 'date', pg_temp.day(-3, '15:00'))), 'saved', 'b9 this week''s, up to its last day');
select is(pg_temp.rec('d', jsonb_build_object('done', 'fingerprints_booked', 'date', pg_temp.day(-1))), 'Pick a day from today on', 'b10 nothing else goes back');

-- ── c. cleared is last ──
select ok(pg_temp.lead('1', '{"done":"cleared"}') like 'Not yet. Still to do: Your info, A new email just for insurance, E&O insurance and % more', 'c1 not with steps open, and it says which');
select pg_temp.bot();
select throws_ok($$ select public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a')) $$, 'P0001', 'Clear them for calls first', 'c2 the form alone doesn''t make an agent');
select pg_temp.owner();
update public.team_path set done = done || '{"info":1,"new_email":1,"eo":1,"aml":1,"profile":1,"groups":1,"contracts":1,"states":1,"rec_script":1,"rec_ssn":1,"rec_bank":1,"rec_think":1,"rec_family":1}' where person_id = pg_temp.p('1');
update public.team_people set done = done || '{"eterna":1,"vtr":1,"expectations":1,"academy_exam":1,"crm":1,"state_proof":1}' where id = pg_temp.p('1');
select is(pg_temp.lead('1', '{"done":"cleared"}'), 'Not yet. Still to do: Pass 8 mock calls, 6 practice recordings and New Agent Sign Off', 'c3 three left, by name');
select is(pg_temp.lead('1', '{"done":"mocks"}') || pg_temp.rec('d', '{"recording":"paper","on":true}'), 'savedsaved', 'c4 two of them');
select is(pg_temp.lead('1', '{"done":"cleared"}'), 'Not yet. Still to do: New Agent Sign Off', 'c5 one step open is enough to say no');
select is(pg_temp.rec('d', jsonb_build_object('done', 'sign_off', 'date', pg_temp.day(2, '12:00'))), 'saved', 'c6 signed up for the sign off');
select is(pg_temp.open('1'), 0, 'c7 nothing left');
-- "NPN issued" ticked, and nobody typed the number
update public.team_people set npn = null where id = pg_temp.p('1');
select is(pg_temp.lead('1', '{"done":"cleared"}'), 'Not yet. Still to do: NPN on file', 'c7a a tick without the number isn''t enough');
update public.team_people set npn = '20010046' where id = pg_temp.p('1');
select is(pg_temp.lead('1', '{"done":"cleared"}'), 'saved', 'c8 cleared');
select is(pg_temp.lead('1', '{"undo":"cleared"}') || pg_temp.has('1', 'cleared'), 'savedfalse', 'c9 and it can be taken back');
select is(pg_temp.lead('1', '{"undo":"orientation"}') || pg_temp.lead('1', '{"done":"cleared"}'), 'savedNot yet. Still to do: Register for orientation', 'c10 a step taken back closes it again');
select is(pg_temp.lead('1', jsonb_build_object('done', 'orientation', 'date', pg_temp.day(3))) || pg_temp.lead('1', '{"done":"cleared"}'), 'savedsaved', 'c11 a leader ticks both');
select pg_temp.bot();
select is(public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a')) ->> 'ok', 'true', 'c12 now they''re an agent');
select pg_temp.owner();

-- ── d. already licensed, and no portal ──
select is(pg_temp.words('2'), 'Your info, A new email just for insurance, E&O insurance and ' || (pg_temp.open('2') - 3) || ' more', 'd1 a licensed one is never asked for the course, the test or the license');
select ok(not exists (select 1 from public.team_people p, unnest(public.team_steps_open(p)) x where p.id = pg_temp.p('2') and x ~ 'exam$|course|license|NPN|chapters'), 'd2 not one of them');
select ok(exists (select 1 from public.team_people p, unnest(public.team_steps_open(p)) x where p.id = pg_temp.p('2') and x = 'Your last agency'), 'd3 but about their last agency');
-- applied as licensed, and nobody has the number: their page asks for it, and nobody clears them without it
insert into public.team_applications (id, team_id, first_name, last_name, email, phone, state, path, licensed, stage, years) values (pg_temp.t(9), pg_temp.t(1), 'Dana', 'Ortiz', 'p1276_e@example.com', '+15125550144', 'TX', 'licensed', true, 'contracting', 'new');
update public.team_people set npn = null, application_id = pg_temp.t(9) where id = pg_temp.p('2');
select ok((select 'NPN on file' = any (public.team_steps_open(p)) and not 'Pass the exam' = any (public.team_steps_open(p)) from public.team_people p where id = pg_temp.p('2')), 'd3a licensed, no NPN on file: asked for that and not for the test');
select is(pg_temp.rec('e', '{"done":"npn_issued","info":{"npn":"20010044"}}'), 'saved', 'd3b they type it on their page');
select ok((select npn = '20010044' and not 'NPN on file' = any (public.team_steps_open(p)) from public.team_people p where id = pg_temp.p('2')), 'd3c and it''s done');
update public.team_people set application_id = null, done = '{}', dates = '{}' where id = pg_temp.p('2'); delete from public.team_applications where id = pg_temp.t(9);
update public.team_people set step = 'signoff', done = '{"crm":1,"upline":1,"state_proof":1,"mocks":1}', dates = '{"orientation_at":"2026-12-28"}', states = '{TX,GA,FL,AL,AZ,CO,MD,MI,MS}' where id = pg_temp.p('3');
select is(pg_temp.words('3'), 'Get your states and Final sign-off', 'd4 no portal: the Tracker''s own list, nine states isn''t ten');
update public.team_people set states = states || '{TX,NC}' where id = pg_temp.p('3');
select is(pg_temp.words('3'), 'Final sign-off', 'd5 ten different ones is');
update public.team_tracker_settings set rules = rules || '{"states_now":12}' where team_id = pg_temp.t(1);
select is(pg_temp.words('3'), 'Get your states and Final sign-off', 'd6 the team''s own number counts');
update public.team_tracker_settings set rules = rules || '{"states_now":2,"states":["TX","GA"],"states_later":6}' where team_id = pg_temp.t(1);
select is(pg_temp.words('3'), 'Final sign-off', 'd7 and its own list');
select is(pg_temp.lead('3', '{"done":"signoff"}') || pg_temp.lead('3', '{"done":"cleared"}'), 'savedsaved', 'd8 then cleared');

-- ── e. what the page gets ──
select is((public.recruit_view(pg_temp.p('2'), false) -> 'rules') - '{path,plan}'::text[], '{"states":2,"states_later":6,"lead_states":["TX","GA"]}'::jsonb, 'e1 how many states, now and later, and which count');
update public.team_tracker_settings set rules = rules - '{states_later,states}'::text[] where team_id = pg_temp.t(1);
select is((public.recruit_view(pg_temp.p('2'), false) -> 'rules') - '{path,plan}'::text[], '{"states":2}'::jsonb, 'e2 nothing extra when the team changed nothing');
select is(public.my_path_me(pg_temp.p('2')) ->> 'has_carriers', 'false', 'e3 no contracts yet');
update public.team_people set carriers = '[{"name":"Americo","status":"Sent to Carrier"}]', dates = dates || '{"eterna_at":"2026-12-20","signoff_at":"2026-12-24"}' where id = pg_temp.p('2');
select ok(public.my_path_me(pg_temp.p('2')) #>> '{carriers,0,name}' = 'Americo' and not public.my_path_me(pg_temp.p('2')) #> '{carriers,0}' ?| '{src,by}' and public.my_path_me(pg_temp.p('2')) ->> 'has_carriers' = 'true', 'e4 their own page says which (P1300), never who typed it');
select is(public.my_path_me(pg_temp.p('2')) -> 'dates', '{"eterna_at":"2026-12-20","signoff_at":"2026-12-24"}'::jsonb, 'e5 the dates the leader''s list goes by');
insert into public.recruit_links (hash, person_id, how) values (public.recruit_hash(repeat('8', 64)), pg_temp.p('2'), 'mail');
select is(public.recruit_link_look(repeat('8', 64)) ->> 'licensed', 'true', 'e6 the welcome knows they have a license');

-- ── f. an agent's own answers ──
delete from public.team_people where agent_id = pg_temp.u('b');
insert into public.team_people (id, team_id, agent_id, name, step, npn, done, states) values (pg_temp.p('5'), pg_temp.t(1), pg_temp.u('b'), 'Ben Agent', 'signoff', '20010047', '{"states":{"at":"2026-12-01"}}', '{TX}');
select is((public.team_own_answer(pg_temp.p('5'), 'step:carrier_proof', '{"id":"yes"}') ->> 'ok') || pg_temp.has('5', 'carrier_proof'), 'truetrue', 'f1 carrier proof from the agent''s own card');
select throws_ok($$ select public.team_own_answer(pg_temp.p('5'), 'step:orientation', jsonb_build_object('id', 'yes', 'date', pg_temp.day(1))) $$, 'P0001', 'Your leader sends one form first', 'f2 orientation waits for the form there too');
update public.team_people set done = done || '{"upline":1}' where id = pg_temp.p('5');
select is(public.team_own_answer(pg_temp.p('5'), 'step:orientation', jsonb_build_object('id', 'yes', 'date', pg_temp.day(-3))) ->> 'ok', 'true', 'f3 and opens with it');
select is(public.team_own_facts('{"facts":{"done":["states_more"]}}', p), true, 'f4 the 15 states question is open') from public.team_people p where id = pg_temp.p('5');
insert into public.team_own_asks (person_id, ask_key, team_id, told, ask) values (pg_temp.p('5'), 'more_states', pg_temp.t(1), array[now()], '{"key":"more_states","kind":"more_states","text":"Do you have 15 yet?","facts":{"done":["states_more"]},"answers":[{"id":"yes","label":"I have 15","changes":[{"done":"states_more"}]},{"id":"not_yet","label":"Not yet","changes":[]}]}');
select is(public.team_own_answer(pg_temp.p('5'), 'more_states', '{"id":"not_yet"}') ->> 'said', 'Not yet', 'f5 Not yet');
select is((select status || '/' || coalesce(next_on::text, 'never') from public.team_own_asks where person_id = pg_temp.p('5') and ask_key = 'more_states'), 'answered/never', 'f6 and it never comes back');
select is((select count(*)::int from public.team_people_log where person_id = pg_temp.p('5') and text ~* 'states'), 0, 'f7 nothing on the leader''s page about it');
select lives_ok($$ select public.team_own_undo(pg_temp.p('5'), 'more_states') $$, 'f8 taken back');
select is(public.team_own_answer(pg_temp.p('5'), 'more_states', '{"id":"yes"}') ->> 'said', 'I have 15', 'f9 they have them');
select is((select done ? 'states_more' from public.team_people where id = pg_temp.p('5')), true, 'f10 saved');
select * from finish();
rollback;
