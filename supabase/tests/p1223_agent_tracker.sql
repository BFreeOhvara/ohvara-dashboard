begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1223: the Agent Tracker. Lee owns Saint Imperial (house), Ross co-leads, Ben is a member. Oscar owns Rivera Agency and
-- Rita is on it. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1223000-0000-4000-8000-00000000000a'::uuid, 'p1223_lee@example.invalid', 'Lee Leader'),
               ('a1223000-0000-4000-8000-00000000000c'::uuid, 'p1223_ross@example.invalid', 'Ross Colead'),
               ('a1223000-0000-4000-8000-00000000000b'::uuid, 'p1223_ben@example.invalid', 'Ben Agent'),
               ('a1223000-0000-4000-8000-00000000000e'::uuid, 'p1223_oscar@example.invalid', 'Oscar Owner'),
               ('a1223000-0000-4000-8000-00000000000f'::uuid, 'p1223_rita@example.invalid', 'Rita Rivera'),
               ('a1223000-0000-4000-8000-0000000000ad'::uuid, 'p1223_ada@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null where id::text like 'a1223000-%';
update public.profiles set role = 'admin' where id = 'a1223000-0000-4000-8000-0000000000ad';
create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.lee() returns void language sql as $$ select pg_temp.as_user('a1223000-0000-4000-8000-00000000000a') $$;
create function pg_temp.ada() returns void language sql as $$ select pg_temp.as_user('a1223000-0000-4000-8000-0000000000ad') $$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true); $$;
create function pg_temp.as_bot() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true); $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1223000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1223000-0000-4000-8000-00000000000a', 'a1223000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '2 years'),
  ('b1223000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1223000-0000-4000-8000-00000000000e', 'a1223000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1223000-0000-4000-8000-000000000001';
select public.agent_team_put('a1223000-0000-4000-8000-00000000000a', 'b1223000-0000-4000-8000-000000000001', 'leader', 'a1223000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1223000-0000-4000-8000-00000000000c', 'b1223000-0000-4000-8000-000000000001', 'admin', 'a1223000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1223000-0000-4000-8000-00000000000b', 'b1223000-0000-4000-8000-000000000001', 'admin', 'a1223000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1223000-0000-4000-8000-00000000000e', 'b1223000-0000-4000-8000-000000000002', 'leader', 'a1223000-0000-4000-8000-00000000000e');
select public.agent_team_put('a1223000-0000-4000-8000-00000000000f', 'b1223000-0000-4000-8000-000000000002', 'leader', 'a1223000-0000-4000-8000-00000000000e');
select pg_temp.lee();
select public.team_leader_set('a1223000-0000-4000-8000-00000000000c', true);
select pg_temp.as_owner();
create function pg_temp.pid(n text) returns uuid language sql security definer as $$ select id from public.team_people where name = n $$;
create function pg_temp.person(n text) returns public.team_people language sql security definer as $$ select p from public.team_people p where name = n $$;
create function pg_temp.seen(n text) returns jsonb language sql as $$ select x from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = n $$;
create function pg_temp.board() returns jsonb language sql security definer as $$ select public.team_board('b1223000-0000-4000-8000-000000000001') -> 'week' $$;
create function pg_temp.people() returns int language sql security definer as $$ select count(*)::int from public.team_people $$;

-- Applicants: Maria (getting licensed), Tom (licensed). WhatsApp: Izzy sells, Quinn only gave a name, Ross's own number.
select pg_temp.as_bot();
select public.team_application_add('Maria', 'Lopez', 'maria@example.com', '+15125550101', 'TX', false, 'new', null, '/', 'getting_licensed');
select public.team_application_add('Tom', 'Team', 'tom@example.com', '+15125550102', 'FL', true, '3-5', null, '/', 'licensed');
select public.team_win_sync(null, 'M1', '+15125550901', 'Izzy', now() - interval '10 minutes', '[{"carrier":"Americo","ap":1200}]');
select public.team_win_sync(null, 'M2', '+15125550902', 'Ross WA', now() - interval '20 minutes', '[{"carrier":"Aetna","ap":2400}]');
select pg_temp.as_owner();
insert into public.team_wa_senders (team_id, sender_key, real_name, named_via, first_at, last_at) values ('b1223000-0000-4000-8000-000000000001', '+15125550903', 'Quinn Named', 'self', now(), now());
update public.team_wa_senders set real_name = 'Isaiah Stone' where sender_key = '+15125550901';
update public.profiles set phone = '+15125550902' where id = 'a1223000-0000-4000-8000-00000000000c';

-- ── a. who can get in ──────────────────────────────────────────────────────────────────────────────────────────────
create temp table calls (n text, q text);
insert into calls values ('read', 'select public.team_tracker()'), ('change', $q$select public.team_tracker_change(gen_random_uuid(), '{"confirm":true}')$q$),
  ('add', $q$select public.team_tracker_add('Some One')$q$), ('rules', $q$select public.team_tracker_rules('{"exam_watch":1}')$q$),
  ('import', $q$select public.team_tracker_import('sheet', '[]')$q$), ('bot', 'select public.team_bot_tracker()'), ('sync', $q$select public.team_people_sync('b1223000-0000-4000-8000-000000000001')$q$),
  ('json', $q$select public.team_people_json('b1223000-0000-4000-8000-000000000001')$q$), ('table', 'select * from public.team_people'), ('log', 'select * from public.team_people_log'),
  ('settings', 'select * from public.team_tracker_settings'), ('write', $q$insert into public.team_people (team_id, name) values ('b1223000-0000-4000-8000-000000000001', 'x')$q$);
grant select on calls to authenticated, anon;
select pg_temp.as_anon();
select throws_ok(q, '42501', null, 'a signed out: refused ' || n) from calls;
select pg_temp.as_user('a1223000-0000-4000-8000-00000000000b');
select throws_ok(q, '42501', null, 'a a regular agent (Ben): refused ' || n) from calls;
select pg_temp.as_user('a1223000-0000-4000-8000-00000000000e');
select throws_ok(q, '42501', null, 'a another agency''s owner: refused ' || n) from calls;
select pg_temp.lee();
select throws_ok(q, '42501', null, 'a even a Team Leader: refused ' || n) from calls where n in ('import', 'bot', 'sync', 'json', 'table', 'log', 'settings', 'write');

-- ── b. filled by itself, one record each ───────────────────────────────────────────────────────────────────────────
select lives_ok('select public.team_tracker()', 'b1 a Team Leader opens it');
select is(pg_temp.people(), 5, 'b2 Maria, Tom, Ben, Isaiah, Quinn: no leaders, nobody from the other agency');
select public.team_tracker(); 
select is(pg_temp.people(), 5, 'b3 opening it again adds nobody');
select is(pg_temp.seen('Maria Lopez') ->> 'step', 'applied', 'b4 an applicant starts at Applied');
select is(pg_temp.seen('Isaiah Stone') ->> 'step', 'selling', 'b5 a number with an approved deal is Selling');
select is((pg_temp.seen('Isaiah Stone') #>> '{sales,week,ap}')::numeric, 1200::numeric, 'b6 with this week''s AP');
select is(pg_temp.seen('Isaiah Stone') #>> '{sales,week,ap}', (select b ->> 'ap' from jsonb_array_elements(pg_temp.board()) b where b ->> 'name' = 'Isaiah S.'), 'b7 the same number the leaderboard shows');
select ok(pg_temp.seen('Ross WA') is null and pg_temp.seen('Ross Colead') is null, 'b8 a leader''s own number is not a person here');
select is(pg_temp.seen('Quinn Named') -> 'sales', 'null'::jsonb, 'b9 no deals: no sales, not zero');
select ok((public.team_tracker() ->> 'admin') = 'false', 'b10 a leader is told he is not an admin');
select pg_temp.ada();
select is(jsonb_array_length(public.team_tracker() -> 'people'), 5, 'b11 an admin sees the same people');

-- ── c. one path: the Tracker and Recruiting move together ──────────────────────────────────────────────────────────
select pg_temp.lee();
select public.team_tracker_change(pg_temp.pid('Maria Lopez'), '{"step":"studying"}');
select is((select a ->> 'stage' from jsonb_array_elements(public.team_recruits() -> 'apps') a where a ->> 'first' = 'Maria'), 'studying', 'c1 moved on the Tracker → moved on Recruiting');
select ok((pg_temp.seen('Maria Lopez') ->> 'step_at')::timestamptz > now() - interval '1 minute', 'c2 the step is dated');
select public.team_tracker_change(pg_temp.pid('Maria Lopez'), '{"done":"course_start","date":"2026-12-10"}');
select public.team_tracker_change(pg_temp.pid('Maria Lopez'), '{"done":"exam_booked","date":"2026-12-29T10:30"}');
select is(pg_temp.seen('Maria Lopez') ->> 'step', 'exam', 'c3 exam booked → Exam booked');
select is(pg_temp.seen('Maria Lopez') #>> '{dates,exam_at}', '2026-12-29T10:30', 'c4 with its day and time');
select is(pg_temp.seen('Maria Lopez') #>> '{done,exam_booked,by}', 'Lee Leader', 'c4b and it is ticked off');
select public.team_tracker_change(pg_temp.pid('Maria Lopez'), '{"result":"failed"}');
select is((pg_temp.seen('Maria Lopez') ->> 'step') || '/' || (pg_temp.seen('Maria Lopez') #>> '{dates,exam_result}'), 'studying/failed', 'c5 failed → back at Studying, remembered');
select public.team_tracker_change(pg_temp.pid('Maria Lopez'), '{"done":"exam_booked","date":"2027-01-08T09:00"}');
select is((pg_temp.seen('Maria Lopez') ->> 'step') || '/' || (pg_temp.seen('Maria Lopez') #>> '{dates,retake_at}'), 'studying/2027-01-08T09:00', 'c6 the next booking is the retake');
select public.team_tracker_change(pg_temp.pid('Maria Lopez'), '{"result":"passed"}');
select public.team_recruit_update((pg_temp.person('Maria Lopez')).application_id, 'npn');
select is(pg_temp.seen('Maria Lopez') ->> 'step', 'npn', 'c7 moved on Recruiting → moved on the Tracker');
select pg_temp.as_owner();
update public.team_applications set stage = 'joined' where first_name = 'Maria';
select pg_temp.lee();
select is(pg_temp.seen('Maria Lopez') ->> 'step', 'npn', 'c8 "Joined" never sends anyone back');
select public.team_tracker_change(pg_temp.pid('Maria Lopez'), '{"handler":"a1223000-0000-4000-8000-00000000000c"}');
select is((select a ->> 'assigned_name' from jsonb_array_elements(public.team_recruits() -> 'apps') a where a ->> 'first' = 'Maria'), 'Ross Colead', 'c9 who has them is one answer on both tabs');
select throws_ok($$ select public.team_tracker_change(pg_temp.pid('Quinn Named'), '{"handler":"a1223000-0000-4000-8000-00000000000b"}') $$, 'P0001', null, 'c10 only a leader can have them');
select public.team_recruit_update((pg_temp.person('Tom Team')).application_id, 'not_fit');
select is(pg_temp.seen('Tom Team') ->> 'out', 'not_fit', 'c11 Not a fit is off the page');
select ok(jsonb_array_length(pg_temp.seen('Maria Lopez') -> 'log') >= 6, 'c12 one history: both tabs'' changes');
select is(pg_temp.seen('Maria Lopez') ->> 'confirmed_by', 'Lee Leader', 'c13 who last confirmed it');
-- everything else a leader taps
select public.team_tracker_change(pg_temp.pid('Quinn Named'), '{"done":"prework"}');
select public.team_tracker_change(pg_temp.pid('Quinn Named'), '{"check_at":"2026-12-28"}');
select public.team_tracker_change(pg_temp.pid('Quinn Named'), '{"train":"2026-12-18"}');
select public.team_tracker_change(pg_temp.pid('Quinn Named'), '{"train":"2026-12-18"}');
select public.team_tracker_change(pg_temp.pid('Quinn Named'), '{"blocker":"no test dates"}');
select public.team_tracker_change(pg_temp.pid('Quinn Named'), '{"note":"Called, all good"}');
select is(pg_temp.seen('Quinn Named') -> 'training', '["2026-12-18"]'::jsonb, 'c14 a training day counts once');
select is(pg_temp.seen('Quinn Named') ->> 'check_at', '2026-12-28', 'c15 the next check date');
select is(pg_temp.seen('Quinn Named') #>> '{done,prework,by}', 'Lee Leader', 'c16 Done says who');
select is(pg_temp.seen('Quinn Named') #>> '{blocker,note}', 'no test dates', 'c17 the blocker is kept');
select throws_ok(format($$ select public.team_tracker_change(pg_temp.pid('Quinn Named'), %L) $$, c), 'P0001', null, 'c18 refused: ' || c)
  from (values ('{"step":"boss"}'), ('{"done":"money"}'), ('{"course_pct":140}'), ('{"result":"great"}'), ('{"done":"exam_booked","date":"soon"}'), ('{"done":"exam_booked","date":"2026-13-45"}'), ('[]')) t(c);
select public.team_tracker_change(pg_temp.pid('Quinn Named'), '{"out":"left"}');
select is(pg_temp.seen('Quinn Named') ->> 'out', 'left', 'c19 left the team: hidden, record kept');

-- ── d. adding by hand ──────────────────────────────────────────────────────────────────────────────────────────────
select lives_ok($$ select public.team_tracker_add('Nora  Bell', '(512) 555-0777', 'studying') $$, 'd1 a leader adds someone');
select is((pg_temp.person('Nora Bell')).handler, 'a1223000-0000-4000-8000-00000000000a'::uuid, 'd2 and has them');
select throws_ok($$ select public.team_tracker_add('nora bell') $$, 'P0001', null, 'd3 not twice');
select public.team_tracker_add('Quinn Named', null, 'academy');
select is((pg_temp.seen('Quinn Named') ->> 'step') || coalesce(pg_temp.seen('Quinn Named') ->> 'out', ''), 'academy', 'd4 someone who left comes back with their history');
select is(pg_temp.people(), 6, 'd5 still one record each');

-- ── e. the file ────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.ada();
create temp table f (v jsonb); grant all on f to authenticated;
insert into f values (jsonb_build_array(
  jsonb_build_object('id', pg_temp.pid('Ben Agent'), 'name', 'Ben Agent', 'patch', '{"npn":"20019999","program":"Spark","states":["TX","FL","Texas"],"carriers":[{"name":"Americo","status":"Completed","at":"2026-12-01","writing_number":"WN-77"},{"name":"Ethos","status":"Sent to Carrier","at":"12/2/26"}],"commission":"900","balance":-50,"debt":"12"}'::jsonb),
  '{"id":null,"name":"Zyire New","patch":{"npn":"20018888","carriers":[{"name":"Corebridge","status":"Completed","at":"2026-12-03"}],"phone":"5125550000","stats":{"close":50}}}'::jsonb));
select is((select public.team_tracker_import('contracting', v) from f), '{"ok":true,"added":1,"changed":1}'::jsonb, 'e1 one new, one changed');
select is((select public.team_tracker_import('contracting', v) from f), '{"ok":true,"added":0,"changed":2}'::jsonb, 'e2 the same file again adds nobody');
select is(pg_temp.people(), 7, 'e3 no duplicates');
select is((select jsonb_agg(c - 'src' - 'on') from jsonb_array_elements((pg_temp.person('Ben Agent')).carriers) c), '[{"at":"2026-12-01","name":"Americo","status":"Completed"},{"at":null,"name":"Ethos","status":"Sent to Carrier"}]'::jsonb, 'e4 carrier, status, date: nothing else');
select is((pg_temp.person('Ben Agent')).carriers -> 0 ->> 'src', 'eterna', 'e4 and that it came from Eterna (P1224)');
select is((pg_temp.person('Ben Agent')).states, array['FL', 'TX'], 'e5 state codes only');
select ok((select to_jsonb(pg_temp.person('Ben Agent'))::text !~* 'commission|balance|debt|WN-77'), 'e6 money and writing numbers never reach the record');
select ok((pg_temp.person('Zyire New')).phone is null and (pg_temp.person('Zyire New')).stats is null, 'e7 a contracting file only sets contracting');
select public.team_tracker_import('agent360', '[{"id":null,"name":"Zyire New","patch":{"stats":{"close":18.5,"calls":44,"m3":80,"commission":999}}}]');
select is((pg_temp.person('Zyire New')).stats, '{"close":18.5,"calls":44,"m3":80}'::jsonb, 'e8 Agent 360: three numbers, matched by exact name');
select ok((public.team_tracker() #>> '{imports,contracting,at}') is not null and (public.team_tracker() #>> '{imports,agent360,by}') = 'Ada Admin', 'e9 "Eterna data as of"');
select public.team_tracker_import('sheet', '[{"id":null,"name":"Nora Bell","patch":{"phone":"5125559999","course_pct":40,"step":"selling","dates":{"course_start":"2026-12-01"}}}]');
select is((pg_temp.person('Nora Bell')).phone || '/' || (pg_temp.person('Nora Bell')).step || '/' || (pg_temp.person('Nora Bell')).course_pct, '+15125550777/studying/40', 'e10 the sheet fills blanks, never overwrites a leader');

-- ── f. joining records ─────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_owner();
insert into public.team_people (team_id, name, npn) values ('b1223000-0000-4000-8000-000000000002', 'Rita Rivera', '20017777');
update public.profiles set phone = '+15125550901' where id = 'a1223000-0000-4000-8000-00000000000b';
select pg_temp.lee();
select ok(pg_temp.seen('Rita Rivera') is null, 'f1 another team''s person never shows');
select throws_ok($$ select public.team_tracker_change(pg_temp.pid('Rita Rivera'), '{"note":"hi"}') $$, 'P0001', 'That person is gone', 'f2 nor can a leader change one');
select ok(pg_temp.seen('Isaiah Stone') is not null, 'f3 a leader named this number Isaiah, and Ben typed the same phone: two people until somebody says so (P1264)');
select public.team_wa_link('+15125550901', 'a1223000-0000-4000-8000-00000000000b');
select ok(pg_temp.seen('Isaiah Stone') is null, 'f3 Izzy''s number turns out to be Ben''s: one person');
select is((pg_temp.seen('Ben Agent') #>> '{sales,week,ap}')::numeric, 1200::numeric, 'f4 with the deals, counted once');
select is(pg_temp.seen('Ben Agent') ->> 'step', 'selling', 'f5 and he is Selling');
select ok((pg_temp.person('Ben Agent')).npn = '20019999', 'f6 nothing he had was lost');
-- a second number named after someone already here: one person, both numbers' deals
select pg_temp.as_bot();
select public.team_win_sync(null, 'M7', '+15125550907', 'zy', now() - interval '5 minutes', '[{"carrier":"Americo","ap":300}]');
select pg_temp.lee();
select is(pg_temp.seen('zy') ->> 'step', 'selling', 'f6a a new number with a deal shows by its WhatsApp name');
select public.team_wa_name('+15125550907', 'Zyire New');
select ok(pg_temp.seen('zy') is null and (select count(*) from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = 'Zyire New') = 1, 'f6b named after Zyire: one record');
select is((pg_temp.seen('Zyire New') #>> '{sales,week,ap}')::numeric, 300::numeric, 'f6c with that number''s deals');
select ok((pg_temp.person('Zyire New')).npn = '20018888' and pg_temp.seen('Zyire New') ->> 'step' = 'selling', 'f6d and nothing lost');
-- a deleted deal stops counting
select pg_temp.as_owner();
update public.team_wins set deleted_at = now() where sender_key = '+15125550901';
select pg_temp.lee();
select is(pg_temp.seen('Ben Agent') -> 'sales', 'null'::jsonb, 'f7 a removed deal is gone here too');
-- a deal on an applicant's phone moves the Recruiting card too
select pg_temp.as_bot();
select public.team_win_sync(null, 'M9', '+15125550101', 'Maria L', now() + interval '1 second', '[{"carrier":"Americo","ap":700}]');
select pg_temp.lee();
select is(pg_temp.seen('Maria Lopez') ->> 'step', 'selling', 'f8 an applicant''s first approved deal → Selling');
select is((select a ->> 'stage' from jsonb_array_elements(public.team_recruits() -> 'apps') a where a ->> 'first' = 'Maria'), 'selling', 'f9 on Recruiting too');

-- ── g. rules + the Discord line ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_bot();
select ok(public.team_bot_tracker() is null, 'g1 Discord is off until somebody turns it on');
select pg_temp.lee();
select lives_ok($$ select public.team_tracker_rules('{"exam_watch":8,"exam_off":12,"carriers_needed_only":true,"states":["TX","FL"],"evil":1,"discord_daily":false}') $$, 'g2 a leader edits the rules');
select is(public.team_tracker() -> 'rules', '{"eterna":false,"exam_off":12,"exam_watch":8,"carriers_needed_only":true,"states":["TX","FL"],"discord_daily":false}'::jsonb, 'g3 saved, only the known ones (eterna: this team has none, P1300)');
select throws_ok($$ select public.team_tracker_rules('{"discord_daily":true}') $$, '42501', null, 'g4 a leader can''t turn Discord on');
select throws_ok($$ select public.team_tracker_rules('{"exam_watch":20}') $$, 'P0001', null, 'g5 Off Track must be later than Watch');
select throws_ok($$ select public.team_tracker_rules('{"deal_off":"soon"}') $$, 'P0001', null, 'g6 numbers only');
select pg_temp.ada();
select public.team_tracker_rules('{"discord_daily":true}');
select pg_temp.as_bot();
select ok((select not (x ? 'phone') and not (x ? 'email') and not (x ? 'npn') and not (x ? 'log') from jsonb_array_elements(public.team_bot_tracker() -> 'people') x limit 1), 'g7 on: the bot gets steps and dates, no contact details');

select * from finish();
rollback;
