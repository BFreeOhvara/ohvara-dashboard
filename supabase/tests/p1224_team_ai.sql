begin;
update public.app_settings set same_for_all = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1224: Athena. Same people as the P1223 test. Lee owns Saint Imperial (house), Ross co-leads, Ben is a member. Oscar owns Rivera Agency and
-- Rita is on it. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1224000-0000-4000-8000-00000000000a'::uuid, 'p1224_lee@example.invalid', 'Lee Leader'),
               ('a1224000-0000-4000-8000-00000000000c'::uuid, 'p1224_ross@example.invalid', 'Ross Colead'),
               ('a1224000-0000-4000-8000-00000000000b'::uuid, 'p1224_ben@example.invalid', 'Ben Agent'),
               ('a1224000-0000-4000-8000-00000000000e'::uuid, 'p1224_oscar@example.invalid', 'Oscar Owner'),
               ('a1224000-0000-4000-8000-00000000000f'::uuid, 'p1224_rita@example.invalid', 'Rita Rivera'),
               ('a1224000-0000-4000-8000-0000000000ad'::uuid, 'p1224_ada@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null where id::text like 'a1224000-%';
update public.profiles set role = 'admin' where id = 'a1224000-0000-4000-8000-0000000000ad';
create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.lee() returns void language sql as $$ select pg_temp.as_user('a1224000-0000-4000-8000-00000000000a') $$;
create function pg_temp.ada() returns void language sql as $$ select pg_temp.as_user('a1224000-0000-4000-8000-0000000000ad') $$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true); $$;
create function pg_temp.as_bot() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true); $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1224000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1224000-0000-4000-8000-00000000000a', 'a1224000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '2 years'),
  ('b1224000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1224000-0000-4000-8000-00000000000e', 'a1224000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1224000-0000-4000-8000-000000000001';
select public.agent_team_put('a1224000-0000-4000-8000-00000000000a', 'b1224000-0000-4000-8000-000000000001', 'leader', 'a1224000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1224000-0000-4000-8000-00000000000c', 'b1224000-0000-4000-8000-000000000001', 'admin', 'a1224000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1224000-0000-4000-8000-00000000000b', 'b1224000-0000-4000-8000-000000000001', 'admin', 'a1224000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1224000-0000-4000-8000-00000000000e', 'b1224000-0000-4000-8000-000000000002', 'leader', 'a1224000-0000-4000-8000-00000000000e');
select public.agent_team_put('a1224000-0000-4000-8000-00000000000f', 'b1224000-0000-4000-8000-000000000002', 'leader', 'a1224000-0000-4000-8000-00000000000e');
select pg_temp.lee();
select public.team_leader_set('a1224000-0000-4000-8000-00000000000c', true);
select pg_temp.as_owner();
create function pg_temp.pid(n text) returns uuid language sql security definer as $$ select id from public.team_people where name = n $$;
create function pg_temp.person(n text) returns public.team_people language sql security definer as $$ select p from public.team_people p where name = n $$;
create function pg_temp.seen(n text) returns jsonb language sql as $$ select x from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = n $$;
create function pg_temp.board() returns jsonb language sql security definer as $$ select public.team_board('b1224000-0000-4000-8000-000000000001') -> 'week' $$;
create function pg_temp.people() returns int language sql security definer as $$ select count(*)::int from public.team_people $$;

-- Applicants: Maria (getting licensed), Tom (licensed). WhatsApp: Izzy sells, Quinn only gave a name, Ross's own number.
select pg_temp.as_bot();
select public.team_application_add('Maria', 'Lopez', 'maria@example.com', '+15125550101', 'TX', false, 'new', null, '/', 'getting_licensed');
select public.team_application_add('Tom', 'Team', 'tom@example.com', '+15125550102', 'FL', true, '3-5', null, '/', 'licensed');
select public.team_win_sync(null, 'M1', '+15125550901', 'Izzy', now() - interval '10 minutes', '[{"carrier":"Americo","ap":1200}]');
select public.team_win_sync(null, 'M2', '+15125550902', 'Ross WA', now() - interval '20 minutes', '[{"carrier":"Aetna","ap":2400}]');
select pg_temp.as_owner();
insert into public.team_wa_senders (team_id, sender_key, real_name, named_via, first_at, last_at) values ('b1224000-0000-4000-8000-000000000001', '+15125550903', 'Quinn Named', 'self', now(), now());
update public.team_wa_senders set real_name = 'Isaiah Stone' where sender_key = '+15125550901';
update public.profiles set phone = '+15125550902' where id = 'a1224000-0000-4000-8000-00000000000c';

-- ── a. who can get in ──────────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.oscar() returns void language sql as $$ select pg_temp.as_user('a1224000-0000-4000-8000-00000000000e') $$;
create function pg_temp.ross() returns void language sql as $$ select pg_temp.as_user('a1224000-0000-4000-8000-00000000000c') $$;
create function pg_temp.msg(t text) returns uuid language sql as $$ select (public.team_ai_say(t) ->> 'id')::uuid $$;
create function pg_temp.asks(k text) returns text language sql security definer as $$ select status from public.team_ai_asks where ask_key = k $$;
create function pg_temp.act_status(a uuid) returns text language sql security definer as $$ select status from public.team_ai_actions where id = a $$;
create function pg_temp.app(f text) returns public.team_applications language sql security definer as $$ select a from public.team_applications a where first_name = f $$;
create function pg_temp.said_by(n text) returns text language sql security definer as $$ select string_agg(distinct by_name, '|') from public.team_people_log l join public.team_people p on p.id = l.person_id where p.name = n and l.by_id is not null $$;
create temp table v (k text primary key, id uuid); grant all on v to authenticated, service_role;
create function pg_temp.v(x text) returns uuid language sql as $$ select id from v where k = x $$;

-- ── a. who can get in ──────────────────────────────────────────────────────────────────────────────────────────────
create temp table calls (n text, q text, who text);
insert into calls values
  ('home', 'select public.team_ai_home()', 'leader'), ('say', $q$select public.team_ai_say('hi')$q$, 'leader'), ('do', $q$select public.team_ai_do(gen_random_uuid(), gen_random_uuid(), '[{"confirm":true}]')$q$, 'leader'),
  ('add', $q$select public.team_ai_add(gen_random_uuid(), 'Some One')$q$, 'leader'), ('propose', $q$select public.team_ai_propose(gen_random_uuid(), null, 'rule', null, '{"rules":{}}', 'x')$q$, 'leader'),
  ('confirm', 'select public.team_ai_confirm(gen_random_uuid(), true)', 'leader'), ('undo', 'select public.team_ai_undo(gen_random_uuid())', 'leader'), ('answer', $q$select public.team_ai_answer('x', 'x', null, '[]')$q$, 'leader'),
  ('todo', $q$select public.team_ai_todo_add(auth.uid(), null, 'x', null, false)$q$, 'leader'), ('todo done', 'select public.team_ai_todo_done(gen_random_uuid(), true)', 'leader'), ('prefs', $q$select public.team_ai_prefs_set('{"hour":10}')$q$, 'leader'),
  ('unsure', $q$select public.team_ai_unsure('x', '2026-12-24')$q$, 'leader'),
  ('settings', $q$select public.team_ai_settings('{"on":true}')$q$, 'admin'),
  ('post', $q$select public.team_ai_post('{}')$q$, 'bot'), ('ask set', $q$select public.team_ai_ask_set(gen_random_uuid(), '{}', 'closed')$q$, 'bot'), ('tick', 'select public.team_ai_tick_data()', 'bot'), ('pinged', 'select public.team_ai_todo_pinged(gen_random_uuid())', 'bot'),
  ('apply', $q$select public.team_ai_apply(gen_random_uuid(), gen_random_uuid(), '[]', null, null, true)$q$, 'nobody'), ('person', 'select public.team_ai_person(gen_random_uuid(), gen_random_uuid())', 'nobody'), ('snap', 'select public.team_ai_snap(gen_random_uuid())', 'nobody'),
  ('kick', 'select public.team_ai_kick()', 'nobody'), ('messages', 'select * from public.team_ai_messages', 'nobody'), ('actions', 'select * from public.team_ai_actions', 'nobody'), ('usage', 'select * from public.team_ai_usage', 'nobody'),
  ('forge usage', $q$insert into public.team_ai_usage (team_id, model, micros) values (gen_random_uuid(), 'x', 0)$q$, 'nobody'), ('switch', 'update public.team_ai set is_on = true', 'nobody');
grant select on calls to authenticated, anon;
select pg_temp.as_anon();
select throws_ok(q, '42501', null, 'a signed out: refused ' || n) from calls;
select pg_temp.as_user('a1224000-0000-4000-8000-00000000000b');
select throws_ok(q, '42501', null, 'a a regular agent (Ben): refused ' || n) from calls;
select pg_temp.oscar();
select throws_ok(q, '42501', null, 'a another agency''s owner: refused ' || n) from calls;
select pg_temp.lee();
select throws_ok(q, '42501', null, 'a a Team Leader: refused ' || n) from calls where who <> 'leader';
select is(public.team_ai_home() ->> 'on', 'false', 'a off until an admin turns her on');
select throws_ok(q, 'P0001', 'This isn''t on for your team yet', 'a off: refused ' || n) from calls where who = 'leader' and n <> 'home';
select pg_temp.ada();
select throws_ok($q$select public.team_ai_settings('{"cfg":{"name":"A"}}')$q$, 'P0001', null, 'a a name is 2 to 20 letters');
select lives_ok($q$select public.team_ai_settings('{"on":true,"cap":500}')$q$, 'a an admin turns her on');
select is(public.team_ai_home() ->> 'is_on', 'true', 'a the admin sees it''s on');
select pg_temp.lee();
select is(public.team_ai_home('America/Denver') ->> 'on', 'true', 'a on for Lee');
select is(public.team_ai_home('Not/AZone') ->> 'tz', 'America/Denver', 'a a made-up time zone is ignored');
select is(jsonb_array_length(public.team_tracker() -> 'people') >= 3, true, 'a the Tracker has people');

-- ── b. a change: saved as the leader, named in the history, undone exactly ─────────────────────────────────────────
insert into v select 'm1', pg_temp.msg('maria started today');
select throws_ok(format($q$select public.team_ai_do(%L, %L, '[{"out":"left"}]')$q$, pg_temp.v('m1'), pg_temp.pid('Maria Lopez')), 'P0001', 'Taking someone off needs your tap', 'b she can''t take anyone off by herself');
select throws_ok(format($q$select public.team_ai_do(%L, %L, '[{"note":"ok"},{"out":"left"}]')$q$, pg_temp.v('m1'), pg_temp.pid('Maria Lopez')), 'P0001', null, 'b not hidden behind another change either');
select throws_ok(format($q$select public.team_ai_do(%L, %L, '[{"commission":5}]')$q$, pg_temp.v('m1'), pg_temp.pid('Maria Lopez')), 'P0001', null, 'b unknown fields are refused');
select throws_ok(format($q$select public.team_ai_do(gen_random_uuid(), %L, '[{"confirm":true}]')$q$, pg_temp.pid('Maria Lopez')), 'P0001', 'Say that again', 'b no change without a message of the leader''s own');
create temp table was as select (pg_temp.person('Maria Lopez')).*; grant select on was to authenticated;
create temp table wasapp as select (pg_temp.app('Maria')).*; grant select on wasapp to authenticated;
insert into v select 'a1', (public.team_ai_do(pg_temp.v('m1'), pg_temp.pid('Maria Lopez'),
  '[{"done":"exam_booked","date":"2026-12-30T10:00"},{"result":"passed"},{"done":"fingerprints_booked","date":"2027-01-02"},{"blocker":"No car"},{"note":"Doing great"},{"carrier":{"name":"Ethos","status":"Partial"}},{"train":"2026-12-18"}]') ->> 'id')::uuid;
select is((pg_temp.person('Maria Lopez')).step, 'passed', 'b passed');
select is((pg_temp.app('Maria')).stage, 'passed', 'b her Recruiting card moved too');
select is((pg_temp.person('Maria Lopez')).dates ->> 'fingerprints_at', '2027-01-02', 'b fingerprints');
select is((pg_temp.person('Maria Lopez')).carriers -> 0 ->> 'status', 'Partial', 'b the carrier');
select is(pg_temp.said_by('Maria Lopez'), 'Lee Leader (told Athena)', 'b the history says who said it, through her');
select is((pg_temp.person('Maria Lopez')).confirmed_by, 'Lee Leader', 'b last confirmed by Lee');
select pg_temp.ross();
select throws_ok(format($q$select public.team_ai_undo(%L)$q$, pg_temp.v('a1')), 'P0001', null, 'b another leader can''t undo Lee''s');
select throws_ok(format($q$select public.team_ai_do(%L, %L, '[{"confirm":true}]')$q$, pg_temp.v('m1'), pg_temp.pid('Maria Lopez')), 'P0001', 'Say that again', 'b nor use Lee''s message');
select pg_temp.lee();
select lives_ok(format($q$select public.team_ai_undo(%L)$q$, pg_temp.v('a1')), 'b undo');
select is((select to_jsonb(p) - 'updated_at' from pg_temp.person('Maria Lopez') p), (select to_jsonb(w) - 'updated_at' from was w), 'b the whole record is exactly as it was');
select is((pg_temp.app('Maria')).stage || (pg_temp.app('Maria')).stage_at, (select stage || stage_at from wasapp), 'b and her Recruiting card');
select throws_ok(format($q$select public.team_ai_undo(%L)$q$, pg_temp.v('a1')), 'P0001', 'That can''t be undone', 'b once only');
select is((select step from pg_temp.person('Maria Lopez')), (pg_temp.seen('Maria Lopez')) ->> 'step', 'b and it stays put when the Tracker is read again');
-- someone changed the same thing since
insert into v select 'a2', (public.team_ai_do(pg_temp.v('m1'), pg_temp.pid('Izzy'), '[{"course_pct":50}]') ->> 'id')::uuid where pg_temp.pid('Izzy') is not null;
insert into v select 'a2', (public.team_ai_do(pg_temp.v('m1'), pg_temp.pid('Isaiah Stone'), '[{"course_pct":50}]') ->> 'id')::uuid where pg_temp.pid('Izzy') is null;
select public.team_tracker_change((select pg_temp.pid('Isaiah Stone')), '{"course_pct":75}');
select throws_ok(format($q$select public.team_ai_undo(%L)$q$, pg_temp.v('a2')), 'P0001', null, 'b undo never overwrites newer work');
select is((pg_temp.person('Isaiah Stone')).course_pct, 75, 'b the newer change is still there');

-- ── c. adding someone ──────────────────────────────────────────────────────────────────────────────────────────────
insert into v select 'm2', pg_temp.msg('add jada cole');
insert into v select 'a3', (public.team_ai_add(pg_temp.v('m2'), 'Jada Cole', '5125550188', 'studying', '2026-12-15') ->> 'id')::uuid;
select is((pg_temp.person('Jada Cole')).dates ->> 'course_start', '2026-12-15', 'c added with the day they started');
select throws_ok(format($q$select public.team_ai_add(%L, 'Jada Cole')$q$, pg_temp.v('m2')), 'P0001', 'Jada Cole is already on the Agents list', 'c no doubles');
select throws_ok(format($q$select public.team_ai_add(%L, 'Bad Phone', '555')$q$, pg_temp.v('m2')), 'P0001', null, 'c a bad phone is refused');
select public.team_ai_undo(pg_temp.v('a3'));
select is((pg_temp.person('Jada Cole')).out, 'left', 'c undo takes them back off (the record is kept)');

-- ── d. what waits for a tap ────────────────────────────────────────────────────────────────────────────────────────
insert into v select 'w1', public.team_ai_propose(pg_temp.v('m2'), null, 'change', pg_temp.pid('Tom Team'), '{"changes":[{"note":"Why they left: new job"},{"out":"left"}]}', 'Remove Tom Team?');
select is((pg_temp.person('Tom Team')).out, null, 'd nothing happened yet');
select pg_temp.ross();
select throws_ok(format($q$select public.team_ai_confirm(%L, true)$q$, pg_temp.v('w1')), 'P0001', null, 'd only the leader who asked can tap it');
select pg_temp.lee();
select public.team_ai_confirm(pg_temp.v('w1'), true);
select is((pg_temp.person('Tom Team')).out, 'left', 'd removed after the tap');
select throws_ok(format($q$select public.team_ai_confirm(%L, true)$q$, pg_temp.v('w1')), 'P0001', null, 'd once');
select public.team_ai_undo(pg_temp.v('w1'));
select is((pg_temp.person('Tom Team')).out, null, 'd and back again with Undo');
insert into v select 'w2', public.team_ai_propose(pg_temp.v('m2'), null, 'change', pg_temp.pid('Tom Team'), '{"changes":[{"out":"left"}]}', 'Remove Tom Team?');
select public.team_ai_confirm(pg_temp.v('w2'), false);
select is(pg_temp.act_status(pg_temp.v('w2')) || coalesce((pg_temp.person('Tom Team')).out, ' still here'), 'no still here', 'd "No, leave it"');
insert into v select 'w3', public.team_ai_propose(pg_temp.v('m2'), null, 'rule', null, '{"rules":{"partial_counts":["Mutual of Omaha","Ethos"]},"before":{"partial_counts":["Mutual of Omaha"]}}', 'Change the rule?');
select is(public.team_tracker() -> 'rules' -> 'partial_counts', null, 'd the rule waits');
select public.team_ai_confirm(pg_temp.v('w3'), true);
select is(public.team_tracker() -> 'rules' -> 'partial_counts', '["Mutual of Omaha","Ethos"]'::jsonb, 'd changed');
select public.team_ai_undo(pg_temp.v('w3'));
select is(public.team_tracker() -> 'rules' -> 'partial_counts', '["Mutual of Omaha"]'::jsonb, 'd and undone');
select throws_ok(format($q$select public.team_ai_propose(%L, null, 'rule', null, '{"rules":{"discord_daily":true}}', 'x')$q$, pg_temp.v('m2')), 'P0001', null, 'd the Discord switch isn''t hers to propose');
-- another team's person
select pg_temp.as_owner();
insert into public.team_people (id, team_id, name) values ('c1224000-0000-4000-8000-000000000001', 'b1224000-0000-4000-8000-000000000002', 'Rita Rivera');
select pg_temp.lee();
select throws_ok(format($q$select public.team_ai_do(%L, 'c1224000-0000-4000-8000-000000000001', '[{"confirm":true}]')$q$, pg_temp.v('m2')), 'P0001', 'That person is gone', 'd another team''s person can''t be changed');
select throws_ok(format($q$select public.team_ai_propose(%L, null, 'change', 'c1224000-0000-4000-8000-000000000001', '{"changes":[{"out":"left"}]}', 'x')$q$, pg_temp.v('m2')), 'P0001', null, 'd or proposed');
select is(public.team_ai_home()::text like '%Rita Rivera%', false, 'd or seen');
-- more than five people in one message
insert into v select 'm3', pg_temp.msg('everyone is on 10 percent');
select public.team_tracker_add('Bulk ' || x) from unnest(array['One', 'Two', 'Three', 'Four', 'Five', 'Six']) x;
select lives_ok(format($q$select public.team_ai_do(%L, %L, '[{"course_pct":10}]')$q$, pg_temp.v('m3'), pg_temp.pid('Bulk ' || x)), 'd five are fine: ' || x) from unnest(array['One', 'Two', 'Three', 'Four', 'Five']) x;
select throws_ok(format($q$select public.team_ai_do(%L, %L, '[{"course_pct":10}]')$q$, pg_temp.v('m3'), pg_temp.pid('Bulk Six')), 'P0001', 'That many people at once needs your tap', 'd the sixth waits for a tap');
select lives_ok(format($q$select public.team_ai_do(%L, %L, '[{"course_pct":20}]')$q$, pg_temp.v('m3'), pg_temp.pid('Bulk One')), 'd the same person again is not a sixth');

-- ── e. check-ins ───────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_bot();
create function pg_temp.post(x jsonb) returns uuid language sql as $$ select public.team_ai_post(jsonb_build_object('team_id', 'b1224000-0000-4000-8000-000000000001', 'leader_id', 'a1224000-0000-4000-8000-00000000000a') || x) $$;
create temp table asked as select pg_temp.pid('Maria Lopez') || '|start:x' k, jsonb_build_object('key', 'start:x', 'person_id', pg_temp.pid('Maria Lopez'), 'text', 'Did Maria start?', 'urgent', 8, 'answers', '[]'::jsonb) a;
grant select on asked to authenticated, service_role;
select isnt(pg_temp.post((select jsonb_build_object('text', 'Morning, Lee. 1 thing today.', 'checked', '2026-12-21', 'cards', jsonb_build_array(jsonb_build_object('type', 'ask', 'ask_id', k)), 'asks', jsonb_build_array(jsonb_build_object('key', k, 'ask', a)),
  'notify', '{"title":"1 thing today","detail":"Did Maria start?","key":"lee:2026-12-21"}'::jsonb) from asked)), null, 'e a check-in is posted');
select is(pg_temp.post('{"text":"again","checked":"2026-12-21"}'), null, 'e one a day, even if two runs overlap');
select is((select count(*)::int from public.team_ai_tick_data() d, jsonb_array_elements(d) t where t ->> 'team_id' = 'b1224000-0000-4000-8000-000000000001'), 1, 'e the run sees the team');
select is(public.team_ai_tick_data()::text ~ '(5125550101|maria@example|Doing great)', false, 'e without phones, emails or notes');
select pg_temp.as_owner();
select is((select count(*)::int from public.notifications where profile_id = 'a1224000-0000-4000-8000-00000000000a' and type = 'team_ai' and link = '/agent/team?tab=agents&athena=1'), 1, 'e one notification, and it opens her');
select pg_temp.lee();
select is(public.team_ai_home() -> 'asks' -> (select k from asked) ->> 'status', 'open', 'e the question is on Lee''s sheet');
select pg_temp.ross();
select is(public.team_ai_home() -> 'messages', '[]'::jsonb, 'e and not on Ross''s');
select pg_temp.lee();
select throws_ok(format($q$select public.team_ai_answer(%L, 'x', null, '[{"person_id":"%s","changes":[{"confirm":true}]}]')$q$, (select k from asked), pg_temp.pid('Tom Team')), 'P0001', null, 'e an answer only changes the person asked about');
select throws_ok(format($q$select public.team_ai_answer(%L, 'Remove', null, '[{"person_id":"%s","changes":[{"out":"left"}]}]')$q$, (select k from asked), pg_temp.pid('Maria Lopez')), 'P0001', 'Taking someone off needs your tap', 'e Remove still asks first');
insert into v select 'e1', (public.team_ai_answer((select k from asked), 'Yes', null, jsonb_build_array(jsonb_build_object('person_id', pg_temp.pid('Maria Lopez'), 'changes', '[{"course_pct":25}]'::jsonb))) -> 0 ->> 'id')::uuid;
select is((pg_temp.person('Maria Lopez')).course_pct, 25, 'e a tap saves');
select throws_ok(format($q$select public.team_ai_answer(%L, 'Yes', null, '[]')$q$, (select k from asked)), 'P0001', 'That one is already answered', 'e once');
select public.team_ai_undo(pg_temp.v('e1'));
select is(pg_temp.asks((select k from asked)), 'open', 'e undo opens the question again');
select public.team_ai_answer((select k from asked), 'Not yet', '2026-12-23', '[]');
select is(pg_temp.asks((select k from asked)), 'snoozed', 'e "Not yet" comes back later');
select pg_temp.as_bot();
select pg_temp.post((select jsonb_build_object('asks', jsonb_build_array(jsonb_build_object('key', k, 'ask', a))) from asked));
select public.team_ai_ask_set('b1224000-0000-4000-8000-000000000001', array[(select k from asked)], 'unconfirmed');
select pg_temp.ross();
select is(public.team_ai_home() -> 'unconfirmed' ->> pg_temp.pid('Maria Lopez')::text, 'true', 'e Unconfirmed shows for both leaders');
select lives_ok(format($q$select public.team_ai_answer(%L, 'Yes', null, '[]')$q$, (select k from asked)), 'e and the other leader can answer');

-- ── f. to-dos, settings, the cap ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.lee();
insert into v select 't1', (public.team_ai_todo_add('a1224000-0000-4000-8000-00000000000c', null, 'Call Owen', '2026-12-22T09:30', true) ->> 'id')::uuid;
select throws_ok($q$select public.team_ai_todo_add('a1224000-0000-4000-8000-00000000000b', null, 'x', null, false)$q$, 'P0001', null, 'f to-dos are for leaders');
select throws_ok($q$select public.team_ai_todo_add('a1224000-0000-4000-8000-00000000000c', null, 'x', '2026-13-40', false)$q$, 'P0001', null, 'f a real day');
select pg_temp.ross();
select is(jsonb_array_length(public.team_ai_home() -> 'todos'), 1, 'f Ross has it');
select public.team_ai_todo_done(pg_temp.v('t1'), true);
select is(public.team_ai_home() -> 'todos' -> 0 ->> 'done', 'true', 'f done');
select throws_ok($q$select public.team_ai_prefs_set('{"hour":25}')$q$, 'P0001', null, 'f a real hour');
select lives_ok($q$select public.team_ai_prefs_set('{"hour":7,"days":[1,3,5],"x":1}')$q$, 'f prefs save');
select is(public.team_ai_home() -> 'prefs', '{"hour":7,"days":[1,3,5]}'::jsonb, 'f only known ones');
select pg_temp.as_bot();
select pg_temp.post('{"text":"ok","usage":{"model":"claude-haiku-5-5","tokens":{"in":1},"micros":5000000}}');
select pg_temp.lee();
select is(public.team_ai_home() ->> 'spent', '500.0', 'f the month''s cost, in cents');
select throws_ok($q$select public.team_ai_say('hello')$q$, 'P0001', null, 'f past the cap she stops listening');
select lives_ok($q$select public.team_ai_todo_add(auth.uid(), null, 'Still works', null, false)$q$, 'f the rest still works');
select pg_temp.ada();
select public.team_ai_settings('{"on":false}');
select pg_temp.lee();
select throws_ok($q$select public.team_ai_answer('x', 'x', null, '[]')$q$, 'P0001', 'This isn''t on for your team yet', 'f off again means off');
select pg_temp.as_owner();
select is(public.team_ai_kick(), false, 'f and the ten-minute run does nothing');

-- ── g. every leader is asked, the first answer settles it; carriers keep who said it ───────────────────────────────
select pg_temp.as_owner();
create function pg_temp.q(k text) returns public.team_ai_asks language sql security definer as $$ select a from public.team_ai_asks a where ask_key = k $$;
create function pg_temp.car(n text, c text) returns jsonb language sql security definer as $$ select x from public.team_people p, jsonb_array_elements(p.carriers) x where p.name = n and x ->> 'name' = c $$;
create temp table g as select pg_temp.pid('Tom Team') pid, pg_temp.pid('Tom Team') || '|carriers:a' k, pg_temp.pid('Tom Team') || '|still:b' k2; grant select on g to authenticated, service_role;
create function pg_temp.ask(k text, who text) returns uuid language sql as $$ select pg_temp.post(jsonb_build_object('leader_id', 'a1224000-0000-4000-8000-00000000000' || who, 'text', 'q', 'cards', jsonb_build_array(jsonb_build_object('type', 'ask', 'ask_id', k)),
  'asks', jsonb_build_array(jsonb_build_object('key', k, 'ask', jsonb_build_object('key', split_part(k, '|', 2), 'person_id', split_part(k, '|', 1), 'text', 'Any news?', 'urgent', 5, 'answers', '[]'::jsonb))))) $$;
create function pg_temp.chg(c text, s text) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('person_id', (select pid from g), 'changes', jsonb_build_array(jsonb_build_object('carrier', jsonb_build_object('name', c, 'status', s))))) $$;
select pg_temp.ada();
select public.team_ai_settings('{"on":true,"cap":5000}');
select pg_temp.as_bot();
select pg_temp.ask(k, 'a') from g; select pg_temp.ask(k, 'c') from g; select pg_temp.ask(k2, 'a') from g; select pg_temp.ask(k2, 'c') from g;
select pg_temp.as_owner();
select is((select count(*)::int from jsonb_object_keys((pg_temp.q((select k from g))).shown)), 2, 'g one question, both leaders have it');
select is((pg_temp.q((select k from g))).times, 1, 'g two leaders on one day is still the first time');
update public.team_ai_asks set asked_on = asked_on - 1 where ask_key = (select k from g);
select pg_temp.as_bot(); select pg_temp.ask(k, 'a') from g; select pg_temp.ask(k, 'c') from g;
select is((pg_temp.q((select k from g))).times, 2, 'g the next day is the second, once');
select pg_temp.ross();
select is(public.team_ai_home() -> 'asks' -> (select k from g) ->> 'status', 'open', 'g open for Ross');
insert into v select 'g1', (public.team_ai_answer((select k from g), 'Mutual of Omaha: Done', null, pg_temp.chg('Mutual of Omaha', 'Completed')) -> 0 ->> 'id')::uuid;
select is(pg_temp.car('Tom Team', 'Mutual of Omaha') - 'on' - 'at', '{"name":"Mutual of Omaha","status":"Completed","src":"leader","by":"Ross Colead"}'::jsonb, 'g saved with who said it');
select isnt(pg_temp.car('Tom Team', 'Mutual of Omaha') ->> 'on', null, 'g and when');
select pg_temp.lee();
select is(public.team_ai_home() -> 'asks' -> (select k from g) ->> 'by', 'Ross Colead', 'g Lee sees it closed, and by whom');
select throws_ok(format($q$select public.team_ai_answer(%L, 'Mutual of Omaha: Rejected', null, pg_temp.chg('Mutual of Omaha', 'Rejected'))$q$, (select k from g)), 'P0001', 'That one is already answered', 'g the second answer never overwrites');
select is(pg_temp.car('Tom Team', 'Mutual of Omaha') ->> 'status', 'Completed', 'g still Ross''s answer');
select throws_ok(format($q$select public.team_ai_answer(%L, 'x', null, '[]', 'Something else')$q$, (select k from g)), 'P0001', 'That one is already answered', 'g nor when it isn''t the answer they saw');
select pg_temp.as_bot();
select pg_temp.ask(k, 'a') from g;
select is(pg_temp.asks((select k from g)), 'answered', 'g a late check-in doesn''t open it again');
select pg_temp.lee();
select lives_ok(format($q$select public.team_ai_answer(%L, 'Mutual of Omaha: Done, Ethos: Partial', null, pg_temp.chg('Ethos', 'Partial'), 'Mutual of Omaha: Done', true)$q$, (select k from g)), 'g a carrier Ross didn''t answer is added');
select is(pg_temp.car('Tom Team', 'Mutual of Omaha') ->> 'status', 'Completed', 'g beside his');
-- not sure
select public.team_ai_unsure((select k2 from g), '2027-01-05');
select is(pg_temp.asks((select k2 from g)), 'open', 'g "Not sure" leaves it open for Ross');
select is(public.team_ai_home() -> 'asks' -> (select k2 from g) ->> 'unsure', 'true', 'g and Lee isn''t asked again');
select pg_temp.ross();
insert into v select 'g2', (public.team_ai_answer((select k2 from g), 'Still in', null, jsonb_build_array(jsonb_build_object('person_id', (select pid from g), 'changes', '[{"course_pct":40}]'::jsonb))) -> 0 ->> 'id')::uuid;
select pg_temp.lee();
select lives_ok(format($q$select public.team_ai_answer(%L, 'No', null, %L, 'Still in')$q$, (select k2 from g), jsonb_build_array(jsonb_build_object('person_id', (select pid from g), 'changes', '[{"note":"no"}]'::jsonb))), 'g Lee saw it and corrects it');
select is(pg_temp.act_status(pg_temp.v('g2')), 'undone', 'g Ross''s is put back first');
select is((pg_temp.person('Tom Team')).course_pct, null, 'g exactly');
select throws_ok(format($q$select public.team_ai_unsure(%L, '2027-01-05')$q$, (select k2 from g)), 'P0001', 'That one is already answered', 'g not sure about a settled one');
select pg_temp.as_bot(); select pg_temp.ask((select pid || '|still:c' from g), 'a'); select pg_temp.ask((select pid || '|still:c' from g), 'c');
select pg_temp.lee(); select public.team_ai_unsure((select pid || '|still:c' from g), '2027-01-05');
select pg_temp.ross(); select public.team_ai_unsure((select pid || '|still:c' from g), '2027-01-05');
select is(pg_temp.asks((select pid || '|still:c' from g)), 'snoozed', 'g nobody is sure: she comes back to it');
-- "Remove" and then "No, leave it"
select pg_temp.as_bot(); select pg_temp.ask((select pid || '|cut:d' from g), 'a');
select pg_temp.lee(); select public.team_ai_answer((select pid || '|cut:d' from g), 'Remove', null, '[]');
insert into v select 'g3', public.team_ai_propose(null, (select pid || '|cut:d' from g), 'change', (select pid from g), '{"changes":[{"out":"left"}]}', 'Remove?');
select public.team_ai_confirm(pg_temp.v('g3'), false);
select is(pg_temp.asks((select pid || '|cut:d' from g)), 'open', 'g left as they were: the question is open again');
-- a file never changes what a leader said
select pg_temp.ada();
create function pg_temp.file(asof text, cars jsonb) returns jsonb language sql as $$ select public.team_tracker_import('contracting', jsonb_build_array(jsonb_build_object('id', (select pid from g), 'name', 'Tom Team', 'patch', jsonb_build_object('as_of', asof, 'carriers', cars)))) $$;
select pg_temp.file('2020-01-01', '[{"name":"Mutual of Omaha","status":"Sent to Carrier","at":"2019-12-01"},{"name":"Americo","status":"Partial","at":"2019-12-01"}]');
select is(pg_temp.car('Tom Team', 'Mutual of Omaha') ->> 'status' || coalesce(pg_temp.car('Tom Team', 'Mutual of Omaha') ->> 'file', ''), 'Completed', 'g an older file is ignored where a leader spoke');
select is(pg_temp.car('Tom Team', 'Americo') - 'at', '{"name":"Americo","status":"Partial","src":"eterna","on":"2020-01-01"}'::jsonb, 'g what nobody said comes from the file, with its date');
select is(pg_temp.car('Tom Team', 'Ethos') ->> 'status', 'Partial', 'g and what the file leaves out stays');
select pg_temp.file(null, '[{"name":"Mutual of Omaha","status":"Rejected","at":"2026-12-20"}]');
select is(pg_temp.car('Tom Team', 'Mutual of Omaha') ->> 'status', 'Completed', 'g a newer file that disagrees doesn''t change it');
select is(pg_temp.car('Tom Team', 'Mutual of Omaha') -> 'file' ->> 'status', 'Rejected', 'g it is kept beside it to ask about');
select pg_temp.lee();
insert into v select 'g4', pg_temp.msg('toms mutual is done');
select public.team_ai_do(pg_temp.v('g4'), (select pid from g), '[{"carrier":{"name":"Mutual of Omaha","status":"Completed"}}]');
select is(pg_temp.car('Tom Team', 'Mutual of Omaha') - 'on' - 'at', '{"name":"Mutual of Omaha","status":"Completed","src":"leader","by":"Lee Leader","file_no":"Rejected"}'::jsonb, 'g the leader decides');
select pg_temp.ada();
select pg_temp.file(null, '[{"name":"Mutual of Omaha","status":"Rejected","at":"2026-12-20"}]');
select is(pg_temp.car('Tom Team', 'Mutual of Omaha') -> 'file', null, 'g and the same file isn''t asked about again');
select pg_temp.file(null, '[{"name":"Mutual of Omaha","status":"Completed","at":"2026-12-21"}]');
select is(pg_temp.car('Tom Team', 'Mutual of Omaha') ->> 'src', 'eterna', 'g once the file agrees, that''s settled too');
select pg_temp.as_owner();
select * from finish();
rollback;
