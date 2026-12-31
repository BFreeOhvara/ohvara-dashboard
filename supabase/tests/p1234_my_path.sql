begin;
update public.app_settings set same_for_all = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1234: My Path, on the test team (migration 369). Tess owns it (it used to be her agency, older than Saint Imperial), Casey is the made-up second leader.
-- Lee owns Saint Imperial, Ben is on it. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1366000-0000-4000-8000-000000000001'::uuid, 'p1234_tess@example.invalid', 'Tess Agent'),
               ('a1366000-0000-4000-8000-000000000002'::uuid, 'test-leader-2@ohvara.internal', 'Casey Rivers'),
               ('a1366000-0000-4000-8000-00000000000a'::uuid, 'p1234_lee2@example.invalid', 'Lee Leader'),
               ('a1366000-0000-4000-8000-00000000000b'::uuid, 'p1234_ben2@example.invalid', 'Ben Agent'),
               ('a1366000-0000-4000-8000-0000000000ad'::uuid, 'p1234_ada2@example.invalid', 'Ada Admin')) u(id, email, name);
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

-- four pretend recruits: passes first time, fails once, goes silent in week one, already licensed
insert into public.team_people (team_id, name, step, email, npn) values
  (pg_temp.t(), 'Marcus Reed', 'studying', 'marcus@example.invalid', null), (pg_temp.t(), 'Fay Second', 'studying', 'fay@example.invalid', null),
  (pg_temp.t(), 'Sid Silent', 'studying', null, null), (pg_temp.t(), 'Dana Ortiz', 'contracting', 'dana@example.invalid', '20010044');
create table pg_temp.k(n text primary key, t text); grant all on pg_temp.k to public;
create function pg_temp.v(n_ text) returns jsonb language plpgsql security definer as $$ declare r jsonb; begin select public.my_path_view(t, 'America/New_York') into r from pg_temp.k where n = n_; return r; end $$;
create function pg_temp.s(n_ text, c jsonb) returns jsonb language plpgsql security definer as $$ declare r jsonb; begin select public.my_path_save(t, c, 'America/New_York') into r from pg_temp.k where n = n_; return r; end $$;
create function pg_temp.e(n_ text, c jsonb) returns text language plpgsql security definer as $$ begin perform pg_temp.s(n_, c); return 'saved'; exception when others then return sqlerrm; end $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.day(n int, t text default null) returns text language sql as $$ select to_char((now() at time zone 'America/New_York')::date + n, 'YYYY-MM-DD') || coalesce('T' || t, '') $$;
create function pg_temp.info(x jsonb default '{}') returns jsonb language sql as $$ select '{"first":"Marcus","last":"Reed","email":"marcus.vtr@example.com","phone":"(512) 555-0142","street":"","city":"","zip":"","state":"Texas","npn":"","past":"","start":""}'::jsonb || x $$;

-- a. on for the test team only; a leader makes the page, nobody else
select is((select array_agg(team_id) from public.team_tracker_settings where paths_on), null, 'a the file turns on only a test team that exists');
insert into public.team_tracker_settings (team_id, paths_on) values (pg_temp.t(), true) on conflict (team_id) do update set paths_on = true;
select pg_temp.lee();
select is(pg_temp.try($q$ select public.team_path_make(id) from (select 'b1366000-0000-4000-8000-000000000002'::uuid id) x $q$), 'Their page isn''t on for this team yet', 'a off for Saint Imperial');
select is(public.team_tracker() ? 'paths', false, 'a and its Tracker has no page tools');
select is(pg_temp.try(format('select public.team_path_make(%L)', pg_temp.p('Marcus Reed'))), 'Their page isn''t on for this team yet', 'a another team''s leader gets nothing');
select pg_temp.as_user('a1366000-0000-4000-8000-00000000000b');
select is(pg_temp.try(format('select public.team_path_make(%L)', pg_temp.p('Marcus Reed'))), 'Team Leaders only', 'a an agent can''t make one');
select ok(pg_temp.try($q$ select public.my_path_view('x') $q$) like 'permission denied%', 'a a signed-in user can''t call the recruit''s side');
select ok(pg_temp.try($q$ select * from public.team_path $q$) like 'permission denied%', 'a nor read the table');
select pg_temp.tess();
insert into pg_temp.k select n, public.team_path_make(pg_temp.p(n)) ->> 'token' from unnest(array['Marcus Reed', 'Fay Second', 'Dana Ortiz']) n;
select is(pg_temp.try(format('select public.team_path_make(%L)', pg_temp.p('Sid Silent'))), 'Add their email first', 'a no email on file: asked for');
insert into pg_temp.k select 'Sid Silent', public.team_path_make(pg_temp.p('Sid Silent'), 'sid@example.invalid') ->> 'token';
select is((select count(distinct t)::int from pg_temp.k where t ~ '^[0-9a-f]{64}$'), 4, 'a four different links');
select is(public.team_path_make(pg_temp.p('Marcus Reed')) ->> 'token', (select t from pg_temp.k where n = 'Marcus Reed'), 'a sending again keeps the link');
select pg_temp.as_owner();

-- b. the page shows only them
select is(pg_temp.v('Marcus Reed') -> 'me' ->> 'name', 'Marcus Reed', 'b their name');
select is(pg_temp.v('Marcus Reed') -> 'me' ->> 'leader', 'Tess', 'b their leader''s first name');
select ok(pg_temp.v('Marcus Reed')::text !~* 'fay|sid|dana|email"|blocker|sales|"carriers"', 'b nobody else, no money, no notes');
select is(pg_temp.try($q$ select public.my_path_view(repeat('a', 64)) $q$), 'This link doesn''t work anymore. Ask your leader for a new one.', 'b a made-up link');

-- c. passes first time
select is(pg_temp.e('Marcus Reed', jsonb_build_object('info', pg_temp.info())), 'Tick the box to share your info', 'c no agreeing, no saving');
select is(pg_temp.e('Marcus Reed', jsonb_build_object('info', pg_temp.info('{"ssn":"1"}'), 'agree', true)), 'We don''t keep that here', 'c a key that isn''t on the form is refused');
select is(pg_temp.e('Marcus Reed', jsonb_build_object('info', pg_temp.info('{"street":"123-45-6789"}'), 'agree', true)), 'Don''t put your Social Security number here', 'c nor typed into another box');
select is(pg_temp.e('Marcus Reed', jsonb_build_object('info', pg_temp.info('{"last":""}'), 'agree', true)), 'Add your first and last name', 'c both names');
select is(pg_temp.e('Marcus Reed', jsonb_build_object('info', pg_temp.info('{"zip":"787"}'), 'agree', true)), 'A ZIP code is 5 digits', 'c a real ZIP');
select is(pg_temp.e('Marcus Reed', jsonb_build_object('info', pg_temp.info(), 'agree', true, 'words', 'Yes, share my info')), 'saved', 'c saved once agreed');
select is(pg_temp.v('Marcus Reed') -> 'me' -> 'done', '{"info":true,"new_email":true}', 'c info and email are done; no address yet = no profile');
select is(pg_temp.e('Marcus Reed', '{"done":"course_start"}'), 'saved', 'c started');
select is(jsonb_array_length(pg_temp.v('Marcus Reed') -> 'me' -> 'course' -> 'list'), 1, 'c chapter 1 is open');
select is(pg_temp.e('Marcus Reed', '{"chapters":13}'), 'Pick a chapter', 'c there are 12');
select is(pg_temp.e('Marcus Reed', '{"chapters":4}'), 'saved', 'c 4 done');
select is(pg_temp.v('Marcus Reed') -> 'me' -> 'course' -> 'list' -> 4 ->> 'end', null, 'c 5 is open');
select is((select course_pct from public.team_people where id = pg_temp.p('Marcus Reed')), 33, 'c the Tracker''s old percent follows');
select is(pg_temp.e('Marcus Reed', '{"chapters":3}'), 'saved', 'c tapped too far: back one');
select is(jsonb_array_length(pg_temp.v('Marcus Reed') -> 'me' -> 'course' -> 'list'), 4, 'c three done, one open');
select is(pg_temp.v('Marcus Reed') -> 'me' ->> 'streak', '1', 'c one day');
select is(public.my_path_streak(array[current_date, current_date - 1, current_date - 2, current_date - 4], current_date), 3, 'c three in a row');
select is(public.my_path_streak(array[current_date - 1, current_date - 2], current_date), 2, 'c today isn''t over yet');
select is(public.my_path_streak(array[current_date - 2], current_date), 0, 'c a missed day ends it');
select is(pg_temp.e('Marcus Reed', '{"chapters":12}'), 'saved', 'c all 12');
select is(pg_temp.e('Marcus Reed', '{"done":"course_exam"}'), 'saved', 'c course exam');
select is(pg_temp.e('Marcus Reed', '{"done":"exam_booked"}'), 'Pick a day and time', 'c a booking needs its date');
select is(pg_temp.e('Marcus Reed', jsonb_build_object('done', 'exam_booked', 'date', pg_temp.day(-1, '10:30'))), 'Pick a day from today on', 'c not in the past');
select is(pg_temp.e('Marcus Reed', jsonb_build_object('done', 'exam_booked', 'date', pg_temp.day(3, '10:30'))), 'saved', 'c booked');
select is((select step from public.team_people where id = pg_temp.p('Marcus Reed')), 'exam', 'c the Tracker moved');
select is(pg_temp.e('Marcus Reed', '{"result":"passed"}'), 'Your test hasn''t started yet', 'c can''t pass a test that hasn''t happened');
select is(pg_temp.e('Marcus Reed', '{"done":"signoff"}'), 'Your leader marks that one', 'c the final sign-off stays the leader''s');
select is(pg_temp.e('Marcus Reed', '{"done":"sign_off"}'), 'Pick a day and time', 'c the Eterna session needs its date');
select is(pg_temp.e('Marcus Reed', jsonb_build_object('done', 'sign_off', 'date', pg_temp.day(9, '12:00'))), 'saved', 'c signed up for it');
select is(pg_temp.v('Marcus Reed') -> 'me' -> 'dates' ->> 'signoff_session_at', pg_temp.day(9, '12:00'), 'c with its date');
select ok((select not dates ? 'signoff_at' and done ->> 'signoff' is null from public.team_people where id = pg_temp.p('Marcus Reed')), 'c which isn''t the final sign-off');
select is(pg_temp.e('Marcus Reed', '{"recording":"video","on":true}'), 'Pick a recording', 'c only the six');
select is(pg_temp.e('Marcus Reed', '{"recording":"ssn"}'), 'Pick a recording', 'c on or off, nothing else');
select is(string_agg(pg_temp.e('Marcus Reed', jsonb_build_object('recording', r, 'on', true)), ','), 'saved,saved,saved,saved,saved,saved', 'c all six') from unnest(array['script', 'ssn', 'bank', 'think', 'family', 'paper']) r;
select is(pg_temp.e('Marcus Reed', '{"recording":"ssn","on":false}'), 'saved', 'c one taken back');
select ok(not (pg_temp.v('Marcus Reed') -> 'me' -> 'done' ? 'rec_ssn') and pg_temp.v('Marcus Reed') -> 'me' -> 'done' ? 'rec_bank', 'c only that one');
select is((select count(*)::int from public.team_people_log where person_id = pg_temp.p('Marcus Reed') and text = 'Made all 6 sign off recordings'), 1, 'c the leader hears once');
select is(pg_temp.v('Marcus Reed') -> 'rules' ->> 'states', '10', 'c 10 states until the team changes it');
update public.team_tracker_settings set rules = rules || '{"states_now":15}' where team_id = pg_temp.t();
select is(pg_temp.v('Marcus Reed') -> 'rules' ->> 'states', '15', 'c and the page follows the setting');
update public.team_tracker_settings set rules = rules - 'states_now' where team_id = pg_temp.t();
select is(pg_temp.e('Marcus Reed', '{"done":"eterna"}'), 'Your leader marks that one', 'c the leader''s steps stay the leader''s');
update public.team_people set dates = dates || jsonb_build_object('exam_at', pg_temp.day(-1, '10:30')) where id = pg_temp.p('Marcus Reed');
select is(pg_temp.e('Marcus Reed', '{"result":"passed"}'), 'saved', 'c passed');
select is((select step || '/' || (dates ->> 'exam_result') from public.team_people where id = pg_temp.p('Marcus Reed')), 'passed/passed', 'c on the Tracker');
select pg_temp.tess();
select is(public.team_tracker() -> 'paths' -> pg_temp.p('Marcus Reed')::text ->> 'said', 'passed', 'c "says they passed"');
select is(public.team_tracker() -> 'paths' -> pg_temp.p('Marcus Reed')::text -> 'info' ->> 'phone', '(512) 555-0142', 'c the leader has their info');
select public.team_tracker_change(pg_temp.p('Marcus Reed'), '{"confirm":true}');
select pg_temp.as_owner();
update public.team_people set confirmed_at = now() + interval '1 second' where id = pg_temp.p('Marcus Reed');
select pg_temp.tess();
select is(public.team_tracker() -> 'paths' -> pg_temp.p('Marcus Reed')::text ->> 'said', null, 'c a leader confirmed: just passed');
select pg_temp.as_owner();
select is(pg_temp.e('Marcus Reed', '{"done":"license"}'), 'saved', 'c license bought');
select is(pg_temp.e('Marcus Reed', jsonb_build_object('info', pg_temp.info('{"npn":"20019999","street":"418 Pecan St","city":"Austin","zip":"78702","start":"Now"}'), 'agree', true)), 'saved', 'c NPN in');
select is((select npn from public.team_people where id = pg_temp.p('Marcus Reed')), '20019999', 'c on the Tracker too');
select ok(pg_temp.v('Marcus Reed') -> 'me' -> 'done' ?& array['npn_issued', 'profile'], 'c both steps done');
select ok((select count(*) from public.team_tracker_news where person_id = pg_temp.p('Marcus Reed') and kind = 'result' and note = 'passed' and by_id is null) = 1, 'c the leaders'' bell gets the result');

-- d. fails once, books again, passes
select pg_temp.e('Fay Second', '{"chapters":12}'), pg_temp.e('Fay Second', jsonb_build_object('done', 'exam_booked', 'date', pg_temp.day(0, '00:00')));
select is(pg_temp.e('Fay Second', '{"result":"failed"}'), 'saved', 'd didn''t pass');
select is((select step || '/' || (done ? 'exam_booked')::text from public.team_people where id = pg_temp.p('Fay Second')), 'studying/false', 'd back to studying');
select is(pg_temp.e('Fay Second', '{"result":"passed"}'), 'Add your test date first', 'd no date, no result');
select is(pg_temp.e('Fay Second', jsonb_build_object('done', 'exam_booked', 'date', pg_temp.day(0, '00:00'))), 'saved', 'd a new date');
select ok((select dates ? 'retake_at' and not dates ? 'said_result' from public.team_people where id = pg_temp.p('Fay Second')), 'd kept as the retake');
select is(pg_temp.e('Fay Second', '{"result":"passed"}'), 'saved', 'd passed the second time');
select is((select step from public.team_people where id = pg_temp.p('Fay Second')), 'passed', 'd moved on');

-- e. silent in week one: one nudge email, then the leaders, never removed
select pg_temp.v('Sid Silent') is not null;
select pg_temp.e('Sid Silent', '{"done":"course_start"}');
update public.team_path set course = jsonb_set(course, '{at}', to_jsonb(now() - interval '50 hours')) where person_id = pg_temp.p('Sid Silent');
create function pg_temp.at(h int) returns timestamptz language sql as $$ select ((now() at time zone 'America/Chicago')::date + make_interval(hours => h)) at time zone 'America/Chicago' $$;
update public.team_path set course = jsonb_set(course, '{at}', to_jsonb(pg_temp.at(12) - interval '50 hours')), opened_at = pg_temp.at(12) - interval '60 hours' where person_id = pg_temp.p('Sid Silent');
select is(public.my_path_quiet(pg_temp.at(3)), 0, 'e nobody is told at 3 AM');
select is(public.my_path_quiet(pg_temp.at(12)), 2, 'e both leaders are told');
select is(public.my_path_quiet(pg_temp.at(12)), 0, 'e once');
select is((select out from public.team_people where id = pg_temp.p('Sid Silent')), null, 'e and he is still on the team');
select is(pg_temp.e('Sid Silent', '{"stuck":"Money is tight right now: until Friday"}'), 'saved', 'e says he is stuck');
select is((select blocker ->> 'note' from public.team_people where id = pg_temp.p('Sid Silent')), 'Money is tight right now: until Friday', 'e on the Tracker');
select ok(exists (select 1 from public.team_tracker_news where person_id = pg_temp.p('Sid Silent') and kind = 'stuck'), 'e and in the bell');

-- f. already licensed
select is(pg_temp.v('Dana Ortiz') -> 'me' ->> 'path', 'licensed', 'f no course for her');
select is(pg_temp.e('Dana Ortiz', '{"chapters":1}'), 'You''re past the course', 'f none by hand either');

-- g. the board
select is(pg_temp.v('Marcus Reed') -> 'group', '[{"id":"r1","name":"Sid S.","done":0}]', 'g first name, initial, chapter; the ones who took the test are off it');

-- h. emails: one a day, in the daytime, only to pages a leader sent
select is(public.my_path_mail_list(pg_temp.at(12)), '[]', 'h nothing before a leader sends it');
select public.team_path_sent(person_id) from public.team_path;
update public.team_path set mail_at = now() - interval '2 days';
select is(jsonb_array_length(public.my_path_mail_list(pg_temp.at(12))), 4, 'h all four could get one');
select is(jsonb_array_length(public.my_path_mail_list(pg_temp.at(22))), 0, 'h not at night');
select ok(public.my_path_mail_take(pg_temp.p('Marcus Reed'), 'passed'), 'h taken');
select ok(not public.my_path_mail_take(pg_temp.p('Marcus Reed'), 'license'), 'h one a day');
select public.my_path_mail_back(pg_temp.p('Marcus Reed'), 'passed');
select ok(public.my_path_mail_take(pg_temp.p('Marcus Reed'), 'passed'), 'h given back when it didn''t send');
select ok(public.my_path_stop((select stop_code from public.team_path where person_id = pg_temp.p('Fay Second'))), 'h stopped from the email');
select is(pg_temp.v('Fay Second') -> 'me' ->> 'reminders', 'false', 'h off');
select ok(not public.my_path_mail_take(pg_temp.p('Fay Second'), 'passed'), 'h nothing after stop');
select ok(not public.my_path_stop(gen_random_uuid()), 'h a made-up code does nothing');
select ok(public.my_path_first(pg_temp.t()) ? pg_temp.p('Marcus Reed')::text and not public.my_path_first(pg_temp.t()) ? pg_temp.p('Fay Second')::text, 'h asked first only if we can reach them');

-- i. files
create table pg_temp.f as select public.my_path_file_new((select t from pg_temp.k where n = 'Marcus Reed'), 'License receipt', 'receipt.pdf', 'pdf') j; grant all on pg_temp.f to public;
select is(pg_temp.try($q$ select public.my_path_file_done((select t from pg_temp.k where n = 'Marcus Reed'), (select (j ->> 'id')::uuid from pg_temp.f)) $q$), 'That file didn''t upload. Try again.', 'i no upload, no file');
insert into storage.objects (bucket_id, name) select 'recruit-files', j ->> 'path' from pg_temp.f;
select is(public.my_path_file_done((select t from pg_temp.k where n = 'Marcus Reed'), (select (j ->> 'id')::uuid from pg_temp.f)) -> 'me' -> 'files' -> 0 ->> 'kind', 'License receipt', 'i there it is');
select is(pg_temp.try($q$ select public.my_path_file((select t from pg_temp.k where n = 'Dana Ortiz'), (select (j ->> 'id')::uuid from pg_temp.f)) $q$), 'That file isn''t here', 'i not for another recruit');
select is(pg_temp.try($q$ select public.my_path_file_new((select t from pg_temp.k where n = 'Marcus Reed'), 'Driver license', 'x', 'jpg') $q$), 'Pick what the file is', 'i no license photos');
select pg_temp.tess();
select is(public.team_path_file((select (j ->> 'id')::uuid from pg_temp.f)), (select j ->> 'path' from pg_temp.f), 'i their leader can open it');
select pg_temp.lee();
select is(pg_temp.try($q$ select public.team_path_file((select (j ->> 'id')::uuid from pg_temp.f)) $q$), 'That file isn''t here', 'i another team''s leader can''t');

-- j. the link: replaced, another address, too old, removed, joined records
select pg_temp.tess();
create table pg_temp.r as select public.team_path_make(pg_temp.p('Marcus Reed'), null, true) ->> 'token' t; grant all on pg_temp.r to public;
select pg_temp.as_owner();
select is(pg_temp.e('Marcus Reed', '{"done":"eo"}'), 'This link doesn''t work anymore. Ask your leader for a new one.', 'j the old link is dead');
update pg_temp.k set t = (select t from pg_temp.r) where n = 'Marcus Reed';
select is(pg_temp.v('Marcus Reed') -> 'me' ->> 'npn', '20019999', 'j the new one has everything');
select pg_temp.tess();
select isnt(public.team_path_make(pg_temp.p('Dana Ortiz'), 'right@example.invalid') ->> 'token', (select t from pg_temp.k where n = 'Dana Ortiz'), 'j the wrong address got it: a new link');
select is(pg_temp.try(format('select public.team_path_rules(%L)', '{"chapter_watch":3,"chapter_off":3}')), 'Off Track has to be more days than Watch', 'j limits make sense');
select is(pg_temp.try(format('select public.team_path_rules(%L)', '{"course_link":"javascript:1"}')), 'The course link starts with https://', 'j a safe link');
select public.team_path_rules('{"chapter_off":5,"nope":1}');
select is(public.team_tracker() -> 'rules' -> 'path', '{"chapter_off":5}', 'j saved');
select public.team_tracker_rules('{"exam_watch":9}');
select is(public.team_tracker() -> 'rules' -> 'path' ->> 'chapter_off', '5', 'j the Tracker''s own settings keep it');
select public.team_tracker_change(pg_temp.p('Marcus Reed'), '{"out":"left"}');
select pg_temp.as_owner();
select is(pg_temp.v('Marcus Reed'), '{"me":{"out":true,"team":"CC Test Agency"}}', 'j left the team: goodbye and nothing else');
select is(pg_temp.e('Marcus Reed', '{"done":"eo"}'), 'This page is closed', 'j and nothing saves');
insert into public.team_people (team_id, name, step) values (pg_temp.t(), 'Sidney Silent', 'studying');
select public.team_people_merge(pg_temp.p('Sidney Silent'), pg_temp.p('Sid Silent'));
select is(pg_temp.v('Sid Silent') -> 'me' ->> 'name', 'Sidney Silent', 'j two records joined: the link still works');
update public.team_path set expires_at = now() - interval '1 minute' where person_id = pg_temp.p('Sidney Silent');
select is(pg_temp.e('Sid Silent', '{"chapters":2}'), 'This link doesn''t work anymore. Ask your leader for a new one.', 'j too old');
-- k: exactly what a leader's screen is sent at each stage. src/panel1234.test.js reads these same five answers from
-- this file and opens the person's page with them, so a stage the screen can't show fails there.
insert into public.team_people (team_id, name, step, email) select pg_temp.t(), n, 'studying', 'k@example.invalid' from unnest(array['Kay Sent', 'Kay Opened', 'Kay Agreed', 'Kay Expired', 'Kay Unsent']) n;
select pg_temp.tess();
select public.team_path_make(pg_temp.p(n), 'k@example.invalid') from unnest(array['Kay Sent', 'Kay Opened', 'Kay Agreed', 'Kay Expired', 'Kay Unsent']) n;
select pg_temp.as_owner();
select public.my_path_view(token) from public.team_path where person_id in (pg_temp.p('Kay Opened'), pg_temp.p('Kay Agreed'));
select public.my_path_save(token, jsonb_build_object('info', pg_temp.info('{}'), 'agree', true)) from public.team_path where person_id = pg_temp.p('Kay Agreed');
update public.team_path w set token = md5(p.name) || md5(p.name), made_at = '2026-12-23 21:00+00', sent_at = case when p.name <> 'Kay Unsent' then '2026-12-23 21:00+00'::timestamptz end, opened_at = case when opened_at is not null then '2026-12-23 22:00+00'::timestamptz end,
       agreed_at = case when agreed_at is not null then '2026-12-23 22:10+00'::timestamptz end, expires_at = case when p.name = 'Kay Expired' then now() - interval '1 minute' else expires_at end
  from public.team_people p where p.id = w.person_id and p.name like 'Kay %';
create function pg_temp.shape(n text) returns jsonb language sql as $$ select (public.team_paths_json(pg_temp.t()) -> pg_temp.p(n)::text) || jsonb_build_object('own_done', coalesce((select jsonb_object_agg(k, true) from jsonb_object_keys(team_paths_json(pg_temp.t()) -> pg_temp.p(n)::text -> 'own_done') k), '{}')) $$;
select is(pg_temp.shape('Kay Sent'), '{"st": null, "path": null, "past_carriers": false, "before": null, "course": null, "said": null, "agreed_at": null, "info": null, "path_link": {"sent_at": "2026-12-23T21:00:00+00:00", "mailed": true, "copied": false, "opened_at": null, "email": "k@example.invalid", "reminders": true}, "pace": null, "own_done": {}, "checkins": [], "files": []}'::jsonb, 'k just sent'); -- shape:sent
select is(pg_temp.shape('Kay Unsent'), '{"st": null, "path": null, "past_carriers": false, "before": null, "course": null, "said": null, "agreed_at": null, "info": null, "path_link": {"sent_at": "2026-12-23T21:00:00+00:00", "mailed": false, "copied": false, "opened_at": null, "email": "k@example.invalid", "reminders": true}, "pace": null, "own_done": {}, "checkins": [], "files": []}'::jsonb, 'k the email never went out'); -- shape:unsent
select is(pg_temp.shape('Kay Opened'), '{"st": null, "path": null, "past_carriers": false, "before": null, "course": null, "said": null, "agreed_at": null, "info": null, "path_link": {"sent_at": "2026-12-23T21:00:00+00:00", "mailed": true, "copied": false, "opened_at": "2026-12-23T22:00:00+00:00", "email": "k@example.invalid", "reminders": true}, "pace": null, "own_done": {}, "checkins": [], "files": []}'::jsonb, 'k opened'); -- shape:opened
select is(pg_temp.shape('Kay Agreed'), '{"st": null, "path": null, "past_carriers": false, "before": null, "course": null, "said": null, "agreed_at": "2026-12-23T22:10:00+00:00", "info": {"first":"Marcus","last":"Reed","email":"marcus.vtr@example.com","phone":"(512) 555-0142","street":"","city":"","zip":"","state":"Texas","npn":"","past":"","start":""}, "path_link": {"sent_at": "2026-12-23T21:00:00+00:00", "mailed": true, "copied": false, "opened_at": "2026-12-23T22:00:00+00:00", "email": "k@example.invalid", "reminders": true}, "pace": null, "own_done": {"info": true, "new_email": true}, "checkins": [], "files": []}'::jsonb, 'k agreed'); -- shape:agreed
select is(pg_temp.shape('Kay Expired'), '{"st": null, "path": null, "past_carriers": false, "before": null, "course": null, "said": null, "agreed_at": null, "info": null, "path_link": {"sent_at": "2026-12-23T21:00:00+00:00", "mailed": true, "copied": false, "opened_at": null, "email": "k@example.invalid", "reminders": true}, "pace": null, "own_done": {}, "checkins": [], "files": []}'::jsonb, 'k ran out'); -- shape:expired
update public.team_tracker_settings set paths_on = false;
select is(pg_temp.e('Fay Second', '{"done":"eo"}'), 'This link doesn''t work anymore. Ask your leader for a new one.', 'j switched off for the team');
select * from finish();
rollback;
