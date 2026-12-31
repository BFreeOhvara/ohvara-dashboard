begin;
update public.app_settings set same_for_all = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1233: the Tracker's own notifications, on the test team. Tess owns it (it used to be her agency, older than Saint Imperial), Casey is the made-up second leader.
-- Lee owns Saint Imperial, Ben is on it. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1366000-0000-4000-8000-000000000001'::uuid, 'p1233_tess@example.invalid', 'Tess Agent'),
               ('a1366000-0000-4000-8000-000000000002'::uuid, 'test-leader-2@ohvara.internal', 'Casey Rivers'),
               ('a1366000-0000-4000-8000-00000000000a'::uuid, 'p1233_lee2@example.invalid', 'Lee Leader'),
               ('a1366000-0000-4000-8000-00000000000b'::uuid, 'p1233_ben2@example.invalid', 'Ben Agent'),
               ('a1366000-0000-4000-8000-0000000000ad'::uuid, 'p1233_ada2@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'active', phone = null where id::text like 'a1366000-%';
update public.profiles set role = 'admin' where id = 'a1366000-0000-4000-8000-0000000000ad';
update public.profiles set is_test = true where id = 'a1366000-0000-4000-8000-000000000002';
update public.profiles set stripe_customer_id = 'cus_tess' where id = 'a1366000-0000-4000-8000-000000000001';
create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.tess() returns void language sql as $$ select pg_temp.as_user('a1366000-0000-4000-8000-000000000001') $$;
create function pg_temp.casey() returns void language sql as $$ select pg_temp.as_user('a1366000-0000-4000-8000-000000000002') $$;
create function pg_temp.lee() returns void language sql as $$ select pg_temp.as_user('a1366000-0000-4000-8000-00000000000a') $$;
create function pg_temp.ada() returns void language sql as $$ select pg_temp.as_user('a1366000-0000-4000-8000-0000000000ad') $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
update public.agent_teams set active = false where kind = 'house';
insert into public.agent_teams (id, name, leader_id, kind, status, active, created_at, period_start, period_end, plan_cents) values
  ('b1366000-0000-4000-8000-000000000001', 'CC Test Agency', 'a1366000-0000-4000-8000-000000000001', 'agency', 'ended', false, now() - interval '2 years', current_date - 40, current_date - 10, 29900),
  ('b1366000-0000-4000-8000-000000000002', 'Saint Imperial', 'a1366000-0000-4000-8000-00000000000a', 'house', 'active', true, now(), null, null, null);
select public.agent_team_put('a1366000-0000-4000-8000-00000000000a', 'b1366000-0000-4000-8000-000000000002', 'leader', 'a1366000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1366000-0000-4000-8000-00000000000b', 'b1366000-0000-4000-8000-000000000002', 'admin', 'a1366000-0000-4000-8000-00000000000a');
insert into public.team_people (team_id, name, step) values ('b1366000-0000-4000-8000-000000000002', 'Real Person', 'contracting');
create function pg_temp.n(q text) returns int language plpgsql security definer as $$ declare r int; begin execute q into r; return r; end $$;

-- on
update public.agent_teams set is_test = true, active = true where id = 'b1366000-0000-4000-8000-000000000001';
select public.test_team_fill();


update public.team_ai set cfg = cfg || '{"tracker_notes": true}'::jsonb where team_id = 'b1366000-0000-4000-8000-000000000001';
insert into public.team_ai (team_id, is_on) values ('b1366000-0000-4000-8000-000000000002', true) on conflict (team_id) do update set is_on = true;
create function pg_temp.t() returns uuid language sql as $$ select 'b1366000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.p(n text) returns uuid language sql security definer as $$ select id from public.team_people where team_id = 'b1366000-0000-4000-8000-000000000001' and name = n $$;
create function pg_temp.k(n text) returns text language sql security definer as $$ select id || '|result:x' from public.team_people where team_id = 'b1366000-0000-4000-8000-000000000001' and name = n $$;
create function pg_temp.asks(who uuid, q jsonb, notes jsonb default '[]', x jsonb default '{}') returns int language sql security definer as $$
  select public.team_tracker_post(jsonb_build_object('team_id', 'b1366000-0000-4000-8000-000000000001', 'leader_id', who, 'asks', q, 'notes', notes) || x) $$;
create function pg_temp.q(n text) returns jsonb language sql security definer as $$
  select jsonb_build_array(jsonb_build_object('key', id || '|result:x', 'ask', jsonb_build_object('key', 'result:x', 'person_id', id, 'name', n, 'topic', 'exam', 'urgent', 0, 'text', 'Did they pass?',
    'answers', '[{"id":"passed","label":"Passed","changes":[{"result":"passed"}]},{"id":"failed","label":"Didn’t pass","changes":[{"result":"failed"}]},{"id":"unsure","label":"Not sure","again":1,"unsure":true}]'::jsonb)))
    from public.team_people where team_id = 'b1366000-0000-4000-8000-000000000001' and name = n $$;

-- a. switched per team
select ok(public.tracker_notes_on(pg_temp.t()), 'a on for the test team');
select ok(not public.tracker_notes_on('b1366000-0000-4000-8000-000000000002'), 'a off for Saint Imperial');
select pg_temp.lee();
select is(public.team_tracker_asks() ->> 'on', 'false', 'a Lee has nothing new yet');
select is((select count(*)::int from jsonb_array_elements(public.my_notification_list()) x where x ->> 'type' like 'tracker%'), 0, 'a nor the settings');
select is((select count(*)::int from jsonb_array_elements(public.my_notification_list()) x where x ->> 'type' like 'team\_ai%'), 2, 'a and keeps Athena''s');
select pg_temp.as_user('a1366000-0000-4000-8000-00000000000b');
select is(public.team_tracker_asks() ->> 'on', 'false', 'a a regular agent gets nothing');
select is((select count(*)::int from jsonb_array_elements(public.my_notification_list()) x where x ->> 'type' like 'tracker%' or x ->> 'type' like 'team\_ai%'), 0, 'a and no Tracker or Athena row in the settings');
select throws_ok('select * from public.team_tracker_news', '42501', null, 'a can''t read the news');
select throws_ok('select public.team_tracker_post(''{}'')', '42501', null, 'a can''t write any');
select throws_ok('select public.team_tracker_ask_undo(''x'')', '42501', null, 'a can''t undo');
select pg_temp.as_owner();
select is(public.team_tracker_post(jsonb_build_object('team_id', 'b1366000-0000-4000-8000-000000000001', 'leader_id', 'a1366000-0000-4000-8000-00000000000b', 'asks', '[]'::jsonb, 'notes', '[{"type":"tracker_move","title":"x","key":"x","keys":["x"],"link":"/"}]'::jsonb)), 0, 'a and is never sent any');
select is(public.team_tracker_post(jsonb_build_object('team_id', 'b1366000-0000-4000-8000-000000000002', 'leader_id', 'a1366000-0000-4000-8000-00000000000a', 'notes', '[{"type":"tracker_move","title":"x","key":"x","keys":["x"],"link":"/"}]'::jsonb)), 0, 'a nothing goes to a team it is off for');
select pg_temp.tess();
select is((select count(*)::int from jsonb_array_elements(public.my_notification_list()) x where x ->> 'type' like 'tracker%'), 4, 'a Tess has the four');
select throws_ok('select public.set_notification_mute(''tracker_question'', true)', '22023', null, 'a the questions can''t be muted');
select lives_ok('select public.set_notification_mute(''tracker_exam'', true)', 'a the rest can');
select pg_temp.as_owner();

-- b. one alert, the right one on the phone
insert into public.push_devices (profile_id, platform, token) select u, 'ios', 'tok' || u from unnest(array['a1366000-0000-4000-8000-000000000001'::uuid, 'a1366000-0000-4000-8000-000000000002'::uuid]) u;
select is(pg_temp.asks('a1366000-0000-4000-8000-000000000001', pg_temp.q('Marcus Bell'), jsonb_build_array(
  jsonb_build_object('type', 'tracker_question', 'title', 'Did Marcus pass?', 'key', 'q1', 'keys', '["q1"]'::jsonb, 'push', true, 'link', '/x', 'asks', jsonb_build_array(pg_temp.k('Marcus Bell'))),
  jsonb_build_object('type', 'tracker_exam', 'title', 'Priya tests today', 'key', 'e1', 'keys', '["e1"]'::jsonb, 'push', true, 'link', '/x'),
  jsonb_build_object('type', 'tracker_stuck', 'title', 'Quiet one', 'key', 's1', 'keys', '["s1"]'::jsonb, 'push', false, 'link', '/x'))), 3, 'b three written');
select is(pg_temp.asks('a1366000-0000-4000-8000-000000000001', '[]', '[{"type":"tracker_stuck","title":"Quiet one","key":"s1","keys":["s1"],"push":false,"link":"/x"}]'), 0, 'b the same one never twice');
select is((select jsonb_agg(title order by title) from public.notification_pushes where profile_id = 'a1366000-0000-4000-8000-000000000001'), '["Did Marcus pass?"]'::jsonb, 'b one push: the muted and the quiet ones stay in the bell');
select ok((select bool_and(send_after <= now()) from public.notification_pushes where type = 'tracker_question'), 'b goes now: the run kept to the leader''s own hours');
select is((select count(*)::int from public.notifications where profile_id = 'a1366000-0000-4000-8000-000000000001' and type like 'tracker%' and in_bell), 2, 'b the question is not a bell row of its own');
select pg_temp.asks('a1366000-0000-4000-8000-000000000002', pg_temp.q('Marcus Bell'), jsonb_build_array(jsonb_build_object('type', 'tracker_question', 'title', 'Did Marcus pass?', 'key', 'q1', 'keys', '["q1"]'::jsonb, 'push', true, 'link', '/x', 'asks', jsonb_build_array(pg_temp.k('Marcus Bell')))));
select is((select times from public.team_ai_asks where ask_key = pg_temp.k('Marcus Bell')), 1, 'b both leaders, one question');
select is((select count(*)::int from jsonb_array_elements(public.team_ai_tick_data()) t, jsonb_array_elements(t -> 'leaders') l where l ->> 'id' = 'a1366000-0000-4000-8000-000000000001' and l -> 'told' ? 's1' and l -> 'muted' ? 'tracker_exam' and (t ->> 'notes')::boolean), 1, 'b the next run knows what was told and muted');
select is((select jsonb_agg(t -> 'notes' order by t ->> 'team') from jsonb_array_elements(public.team_ai_tick_data()) t), '[true, false]'::jsonb, 'b and that Saint Imperial is still on the old way');

-- c. first answer settles it; the other leader's waiting alert is dropped; no news on top
select pg_temp.casey();
select is(jsonb_array_length(public.team_ai_answer(pg_temp.k('Marcus Bell'), 'Passed', null, jsonb_build_array(jsonb_build_object('person_id', pg_temp.p('Marcus Bell'), 'changes', '[{"result":"passed"}]'::jsonb)))), 1, 'c Casey: passed');
select pg_temp.tess();
select throws_ok(format('select public.team_ai_answer(%L, ''Didn’t pass'', null, ''[]'')', pg_temp.k('Marcus Bell')), 'P0001', 'That one is already answered', 'c Tess at the same second is told, nothing is written over');
select is((select x ->> 'by' || ': ' || (x ->> 'said') from jsonb_array_elements(public.team_tracker_asks('America/New_York') -> 'asks') x where x ->> 'id' = pg_temp.k('Marcus Bell')), 'Casey Rivers: Passed', 'c and sees who said what');
select is(public.team_tracker_asks() ->> 'tz', 'America/New_York', 'c the time zone they''re in is kept');
select pg_temp.as_owner();
select is((select count(*)::int from public.notification_pushes where type = 'tracker_question' and status = 'queued'), 0, 'c no alert about an answered question');
select is((select count(*)::int from public.team_tracker_news), 0, 'c an answer isn''t news as well');
select is(pg_temp.asks('a1366000-0000-4000-8000-000000000001', '[]', jsonb_build_array(jsonb_build_object('type', 'tracker_question', 'title', 'Late', 'key', 'q9', 'keys', '["q9"]'::jsonb, 'push', true, 'link', '/x', 'asks', jsonb_build_array(pg_temp.k('Marcus Bell'))))), 0, 'c answered between reading and writing: not sent');
select pg_temp.asks('a1366000-0000-4000-8000-000000000001', pg_temp.q('Marcus Bell'));
select is((select status from public.team_ai_asks where ask_key = pg_temp.k('Marcus Bell')), 'answered', 'c nor asked again');

-- d. Undo by the other leader
select pg_temp.tess();
select lives_ok(format('select public.team_tracker_ask_undo(%L)', pg_temp.k('Marcus Bell')), 'd Tess takes it back');
select pg_temp.as_owner();
select is((select step || ' ' || (dates ? 'exam_result')::text from public.team_people where id = pg_temp.p('Marcus Bell')), 'exam false', 'd Marcus is where he was');
select is((select status from public.team_ai_asks where ask_key = pg_temp.k('Marcus Bell')), 'open', 'd and it is open again');
select is((select count(*)::int from public.team_tracker_news), 0, 'd quietly');

-- e. "Not sure" is one leader's; both = asked again tomorrow
select pg_temp.tess();
select lives_ok(format('select public.team_ai_unsure(%L, %L)', pg_temp.k('Marcus Bell'), current_date + 1), 'e Tess isn''t sure');
select is((select x ->> 'unsure' from jsonb_array_elements(public.team_tracker_asks() -> 'asks') x where x ->> 'id' = pg_temp.k('Marcus Bell')), 'true', 'e off her list today');
select pg_temp.casey();
select is((select x ->> 'unsure' from jsonb_array_elements(public.team_tracker_asks() -> 'asks') x where x ->> 'id' = pg_temp.k('Marcus Bell')), 'false', 'e still on Casey''s');
select public.team_ai_unsure(pg_temp.k('Marcus Bell'), (current_date + 1)::text);
select is((select x ->> 'status' from jsonb_array_elements(public.team_tracker_asks() -> 'asks') x where x ->> 'id' = pg_temp.k('Marcus Bell')), 'snoozed', 'e both: it waits');
select lives_ok(format('select public.team_tracker_ask_undo(%L)', pg_temp.k('Marcus Bell')), 'e and can be opened again');

-- f. what counts as news, and who did it
select pg_temp.tess();
select public.team_tracker_change(pg_temp.p('Simone Hartley'), '{"step":"contracting"}');
select public.team_tracker_change(pg_temp.p('Marcus Bell'), '{"result":"passed"}');
select public.team_tracker_change(pg_temp.p('Marcus Dunn'), '{"blocker":"no test dates nearby"}');
select public.team_tracker_change(pg_temp.p('Marcus Dunn'), '{"done":"exam_booked","date":"2027-01-08T10:00"}');
select public.team_tracker_change(pg_temp.p('Marcus Dunn'), '{"done":"exam_booked","date":"2027-01-09"}');
select public.team_tracker_change(pg_temp.p('Owen Pratt'), '{"note":"called"}');
select public.team_tracker_change(pg_temp.p('Tasha Monroe'), '{"out":"left"}');
select pg_temp.as_owner();
select is((select jsonb_agg(p.name || ': ' || w.kind || coalesce(' ' || w.note, '') || coalesce(' was ' || w.old_note, '') order by w.id) from public.team_tracker_news w join public.team_people p on p.id = w.person_id),
  '["Simone Hartley: step","Marcus Bell: result passed","Marcus Dunn: stuck no test dates nearby","Marcus Dunn: exam 2027-01-08T10:00","Marcus Dunn: exam 2027-01-09 was 2027-01-08T10:00","Tasha Monroe: out"]'::jsonb, 'f one line per thing that happened, none for a note');
select is((select count(*)::int from public.team_tracker_news where by_id is distinct from 'a1366000-0000-4000-8000-000000000001'), 0, 'f and who did it');
update public.team_people set step = 'academy' where team_id = 'b1366000-0000-4000-8000-000000000002' and name = 'Real Person';
select is((select count(*)::int from public.team_tracker_news where team_id <> pg_temp.t()), 0, 'f nothing is kept for a team it is off for');
delete from public.team_people where id = pg_temp.p('Simone Hartley');
select is((select count(*)::int from public.team_tracker_news where kind = 'step'), 0, 'f a deleted person takes their news along');

-- g. the admin's buttons
select pg_temp.ada();
select is(public.team_tracker_asks() ->> 'on', 'false', 'g an admin isn''t a leader');
select lives_ok('select public.admin_test_team_answer()', 'g the second leader answers one');
select lives_ok('select public.admin_test_team_reset()', 'g reset');
select pg_temp.as_owner();
select is((select count(*)::int from public.notifications where type like 'tracker%' and profile_id in (select public.team_leaders(pg_temp.t()))), 0, 'g starts clean');
select ok(public.tracker_notes_on(pg_temp.t()), 'g and stays on');
select is((select count(*)::int from public.team_tracker_news where team_id = pg_temp.t()), 0, 'g with no old news');
select * from finish();
rollback;
