begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1224: the test team. Tess owns it (it used to be her agency, older than Saint Imperial), Casey is the made-up second leader.
-- Lee owns Saint Imperial, Ben is on it. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1361000-0000-4000-8000-000000000001'::uuid, 'p1224_tess@example.invalid', 'Tess Agent'),
               ('a1361000-0000-4000-8000-000000000002'::uuid, 'test-leader-2@ohvara.internal', 'Casey Rivers'),
               ('a1361000-0000-4000-8000-00000000000a'::uuid, 'p1224_lee2@example.invalid', 'Lee Leader'),
               ('a1361000-0000-4000-8000-00000000000b'::uuid, 'p1224_ben2@example.invalid', 'Ben Agent'),
               ('a1361000-0000-4000-8000-0000000000ad'::uuid, 'p1224_ada2@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'active', phone = null where id::text like 'a1361000-%';
update public.profiles set role = 'admin' where id = 'a1361000-0000-4000-8000-0000000000ad';
update public.profiles set is_test = true where id = 'a1361000-0000-4000-8000-000000000002';
update public.profiles set stripe_customer_id = 'cus_tess' where id = 'a1361000-0000-4000-8000-000000000001';
create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.tess() returns void language sql as $$ select pg_temp.as_user('a1361000-0000-4000-8000-000000000001') $$;
create function pg_temp.casey() returns void language sql as $$ select pg_temp.as_user('a1361000-0000-4000-8000-000000000002') $$;
create function pg_temp.lee() returns void language sql as $$ select pg_temp.as_user('a1361000-0000-4000-8000-00000000000a') $$;
create function pg_temp.ada() returns void language sql as $$ select pg_temp.as_user('a1361000-0000-4000-8000-0000000000ad') $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
update public.agent_teams set active = false where kind = 'house';
insert into public.agent_teams (id, name, leader_id, kind, status, active, created_at, period_start, period_end, plan_cents) values
  ('b1361000-0000-4000-8000-000000000001', 'CC Test Agency', 'a1361000-0000-4000-8000-000000000001', 'agency', 'ended', false, now() - interval '2 years', current_date - 40, current_date - 10, 29900),
  ('b1361000-0000-4000-8000-000000000002', 'Saint Imperial', 'a1361000-0000-4000-8000-00000000000a', 'house', 'active', true, now(), null, null, null);
select public.agent_team_put('a1361000-0000-4000-8000-00000000000a', 'b1361000-0000-4000-8000-000000000002', 'leader', 'a1361000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1361000-0000-4000-8000-00000000000b', 'b1361000-0000-4000-8000-000000000002', 'admin', 'a1361000-0000-4000-8000-00000000000a');
insert into public.team_people (team_id, name, step) values ('b1361000-0000-4000-8000-000000000002', 'Real Person', 'contracting');
create function pg_temp.n(q text) returns int language plpgsql security definer as $$ declare r int; begin execute q into r; return r; end $$;

-- on
update public.agent_teams set is_test = true, active = true where id = 'b1361000-0000-4000-8000-000000000001';
select public.test_team_fill();

-- a. never billed
select is((select jsonb_build_array(kind, status, plan_cents, period_start, period_end) from public.agent_teams where is_test), '["house","active",null,null,null]'::jsonb, 'a no fee, no period, nothing to renew');
update public.agent_teams set kind = 'agency', plan_cents = 29900, period_end = current_date, is_test = false where is_test;
select is((select jsonb_build_array(kind, plan_cents, period_end) from public.agent_teams where id = 'b1361000-0000-4000-8000-000000000001' and is_test), '["house",null,null]'::jsonb, 'a and it can''t be given one');
select lives_ok('select public.agency_tick()', 'a the renewal timer runs');
insert into public.lead_spend_charges (agent_id, team_id, week_start, kind, amount_cents, key) values ('a1361000-0000-4000-8000-000000000001', 'b1361000-0000-4000-8000-000000000001', current_date, 'agency_month', 29900, 'tt1');
insert into public.lead_spend_charges (agent_id, week_start, kind, amount_cents, key) values ('a1361000-0000-4000-8000-000000000001', current_date, 'dialer_month', 9900, 'tt2'), ('a1361000-0000-4000-8000-000000000002', current_date, 'dialer_month', 9900, 'tt3');
select is(pg_temp.n($$select count(*) from public.lead_spend_charges where key like 'tt%' or team_id = 'b1361000-0000-4000-8000-000000000001'$$), 0, 'a a charge for the team or anyone on it is never written');
insert into public.lead_spend_charges (agent_id, week_start, kind, amount_cents, key) values ('a1361000-0000-4000-8000-00000000000b', current_date, 'dialer_month', 9900, 'real1');
select is(pg_temp.n($$select count(*) from public.lead_spend_charges where key = 'real1' and status in ('due', 'awaiting')$$), 1, 'a everyone else is still charged');
select is(public.billing_customer_of('a1361000-0000-4000-8000-000000000001'), null, 'a Stripe has no customer for the test login');

-- b. separate
select is(public.agent_team_ours(), 'b1361000-0000-4000-8000-000000000002'::uuid, 'b our team is Saint Imperial');
select is(public.team_bot_team(null), 'b1361000-0000-4000-8000-000000000002'::uuid, 'b Discord posts for Saint Imperial, though the test team is older');
select is(pg_temp.n($$select count(*) from jsonb_array_elements(public.team_bot_todo(null) -> 'post')$$), 0, 'b no test sale waits for Discord');
select is(public.team_board(null) -> 'month', '[]'::jsonb, 'b no test sale on Saint Imperial''s board');
select pg_temp.lee();
select is((select jsonb_agg(x ->> 'name' order by x ->> 'name') from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' <> 'Ben Agent'), '["Real Person"]'::jsonb, 'b Lee''s Tracker has only Lee''s people');
select is((select count(*)::int from public.profiles where id::text like 'a1361000-%' and full_name in ('Tess Agent', 'Casey Rivers')), 0, 'b Lee can''t read the test leaders');
select is((select count(*)::int from public.profiles where full_name = 'Ben Agent'), 1, 'b Lee still reads Ben');
select is(jsonb_array_length(public.team_page() -> 'agents'), 2, 'b Lee''s Team page: Lee and Ben');
select pg_temp.tess();
select is(jsonb_array_length(public.team_tracker() -> 'people'), 12, 'b Tess has the 12');
select is((select count(*)::int from public.profiles where full_name in ('Lee Leader', 'Ben Agent')), 0, 'b Tess can''t read Saint Imperial''s agents');
select is(public.my_team() -> 'teams', '[]'::jsonb, 'b nor the list of teams to join');
select is(jsonb_array_length(public.team_recruits() -> 'apps'), 0, 'b nor its applicants');
select is((select count(*)::int from jsonb_array_elements(public.team_page() -> 'agents')), 2, 'b Tess''s Team page: Tess and Casey');
select is((select jsonb_agg(x ->> 'name' order by x ->> 'name') from jsonb_array_elements(public.team_page() -> 'senders') x), '["Jada Whitfield","Owen Pratt"]'::jsonb, 'b and the two who sell');
select pg_temp.ada();
select is((select jsonb_agg(x ->> 'name') from jsonb_array_elements(public.admin_teams() -> 'teams') x where (x ->> 'active')::boolean), '["Saint Imperial"]'::jsonb, 'b the admin''s teams leave it out');
select is((select count(*)::int from public.agent_teams where name = 'CC Test Agency') + (select count(*)::int from public.agent_team_members where team_id = 'b1361000-0000-4000-8000-000000000001'), 0, 'b and so do the tables behind the admin''s agent list');
select is((select count(*)::int from public.agent_teams where name = 'Saint Imperial'), 1, 'b which still show ours');
select is((select count(*)::int from public.profiles where full_name = 'Tess Agent'), 1, 'b an admin still sees Test Agent''s login');

-- c. the 12
select pg_temp.as_owner();
select is((select count(distinct step)::int from public.team_people where team_id = public.test_team_id()), 10, 'c all ten steps');
select is((select count(*)::int from public.team_people where team_id = public.test_team_id() and (phone !~ '^\+151255501[0-9]{2}$' or email !~ '@example\.com$')), 0, 'c only 555 numbers and example.com emails');
select is((select dates ->> 'exam_at' from public.team_people where name = 'Marcus Bell'), (now() at time zone 'America/Chicago')::date || 'T09:00', 'c an exam today');

-- d. the buttons
select pg_temp.tess();
select throws_ok('select public.admin_test_team_reset()', '42501', 'Admins only', 'd an agent can''t reset');
select throws_ok('select public.admin_test_team_answer()', '42501', 'Admins only', 'd nor answer for Casey');
select throws_ok('select public.admin_test_team()', '42501', 'Admins only', 'd nor look');
select throws_ok('select public.test_team_fill()', '42501', null, 'd the filler is nobody''s');
select pg_temp.as_owner();
delete from public.team_people where name = 'Tasha Monroe'; update public.team_people set out = 'left' where name = 'Marcus Dunn'; update public.team_people set step = 'npn' where name = 'Marcus Bell';
insert into public.team_ai_usage (team_id, model, micros) values (public.test_team_id(), 'x', 12345);
select pg_temp.ada();
select throws_ok('select public.admin_test_team_answer()', 'P0001', null, 'd nothing open yet: it says so');
select is((select jsonb_build_array(r -> 'on', r -> 'people', r -> 'cap', r -> 'charges', r -> 'athena') from public.admin_test_team_reset() r), '[true,12,500,0,true]'::jsonb, 'd reset: 12 again, $5 cap, no charges, Athena on');
select pg_temp.as_owner();
select is((select step from public.team_people where name = 'Marcus Bell'), 'exam', 'd back where he was');
select is(pg_temp.n('select count(*) from public.team_ai_usage where team_id = public.test_team_id()'), 1, 'd what she spent still counts');
select is(pg_temp.n($$select count(*) from public.team_people where name = 'Real Person'$$), 1, 'd Saint Imperial is untouched');

-- e. someone else answers first
create function pg_temp.ask(who text, a text) returns jsonb language sql security definer as $$
  select jsonb_build_object('key', p.id || '|t', 'ask', a::jsonb || jsonb_build_object('person_id', p.id, 'text', 'Q ' || who)) from public.team_people p where p.name = who and p.team_id = public.test_team_id() $$;
create function pg_temp.post(a jsonb) returns void language sql security definer as $$
  select public.team_ai_post(jsonb_build_object('team_id', public.test_team_id(), 'leader_id', l, 'text', 'hi', 'day', current_date, 'cards', jsonb_build_array(jsonb_build_object('type', 'ask', 'ask_id', a ->> 'key')), 'asks', jsonb_build_array(a)))
    from public.team_leaders(public.test_team_id()) l $$;
select pg_temp.post(pg_temp.ask('Marcus Bell', '{"answers":[{"id":"passed","label":"Passed","changes":[{"result":"passed"}]},{"id":"failed","label":"Failed","changes":[{"result":"failed"}]}]}'));
select pg_temp.ada();
select is(public.admin_test_team_answer() -> 'answered', '{"by":"Casey Rivers","ask":"Q Marcus Bell","said":"Passed"}'::jsonb, 'e Casey answers Test Agent''s first open question');
select is(auth.uid(), 'a1361000-0000-4000-8000-0000000000ad'::uuid, 'e and the admin is the admin again');
select pg_temp.tess();
select is((select jsonb_build_array(v ->> 'status', v ->> 'said', v ->> 'by') from jsonb_each(public.team_ai_home() -> 'asks') e(k, v)), '["answered","Passed","Casey Rivers"]'::jsonb, 'e Test Agent sees who answered and what');
select throws_ok(format($q$select public.team_ai_answer(%L, 'Failed', null, '[]')$q$, (select k from jsonb_each(public.team_ai_home() -> 'asks') e(k, v))), 'P0001', 'That one is already answered', 'e a late tap can''t replace it');
select pg_temp.as_owner();
select is((select dates ->> 'exam_result' from public.team_people where name = 'Marcus Bell'), 'passed', 'e and it''s on the Tracker');
select pg_temp.post(pg_temp.ask('Josiah', '{"rows":[{"id":"Americo","label":"Americo","status":"Sent to Carrier"}],"choices":[],"answers":[]}'));
select pg_temp.ada();
select is(public.admin_test_team_answer() -> 'answered' ->> 'said', 'Americo: Done', 'e a carrier question');
select pg_temp.as_owner();
select pg_temp.post(pg_temp.ask('Marcus Dunn', '{"answers":[{"id":"booked","label":"Booked","date":"exam_booked"},{"id":"blocker","label":"Real blocker","words":"What?"},{"id":"remove","label":"Remove","changes":[{"out":"left"}]},{"id":"not_yet","label":"Give them a day","again":1}]}'));
select pg_temp.ada();
select is(public.admin_test_team_answer() -> 'answered' ->> 'said', 'Give them a day', 'e never Remove');
select pg_temp.as_owner();
-- 362: the check-in gets the last 4 of a phone and never the phone; the test names sound alike
select is((select count(*)::int from jsonb_array_elements(team_ai_tick_data()) t, jsonb_array_elements(t -> 'people') p where p ->> 'phone' is not null or p ->> 'email' is not null), 0, 'no phone or email in the check-in data');
select ok((select count(*) > 0 and bool_and(p ->> 'tail' ~ '^[0-9]{4}$') from jsonb_array_elements(team_ai_tick_data()) t, jsonb_array_elements(t -> 'people') p where p ->> 'name' in ('Kiana Pryor', 'Kiani Nolan', 'Josian Stroud', 'Josiah')), 'only the last 4');
select * from finish();
rollback;
