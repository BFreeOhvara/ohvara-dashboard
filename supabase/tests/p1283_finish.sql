begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1283: Lee owns Saint Imperial (house), Ross co-leads and also sells, Ben sells, Nia is new. Oscar owns Rivera Agency. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1283000-0000-4000-8000-00000000000a'::uuid, 'p1283_lee@example.invalid', 'Lee Leader'), ('a1283000-0000-4000-8000-00000000000c'::uuid, 'p1283_ross@example.invalid', 'Ross Colead'),
               ('a1283000-0000-4000-8000-00000000000b'::uuid, 'p1283_ben@example.invalid', 'Ben Agent'), ('a1283000-0000-4000-8000-00000000000e'::uuid, 'p1283_oscar@example.invalid', 'Oscar Owner'),
               ('a1283000-0000-4000-8000-0000000000ad'::uuid, 'p1283_ada@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none' where id::text like 'a1283000-%';
update public.profiles set role = 'admin' where id = 'a1283000-0000-4000-8000-0000000000ad';
create function pg_temp.as_user(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', 'a1283000-0000-4000-8000-0000000000' || p, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1283000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1283000-0000-4000-8000-00000000000a', 'a1283000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '2 years'),
  ('b1283000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1283000-0000-4000-8000-00000000000e', 'a1283000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1283000-0000-4000-8000-000000000001';
select public.agent_team_put('a1283000-0000-4000-8000-00000000000a', 'b1283000-0000-4000-8000-000000000001', 'leader', 'a1283000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1283000-0000-4000-8000-00000000000c', 'b1283000-0000-4000-8000-000000000001', 'admin', 'a1283000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1283000-0000-4000-8000-00000000000b', 'b1283000-0000-4000-8000-000000000001', 'admin', 'a1283000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1283000-0000-4000-8000-00000000000e', 'b1283000-0000-4000-8000-000000000002', 'leader', 'a1283000-0000-4000-8000-00000000000e');
select pg_temp.as_user('0a');
select public.team_leader_set('a1283000-0000-4000-8000-00000000000c', true);
select pg_temp.as_owner();
insert into public.team_people (id, team_id, agent_id, name, step, stats) values
  ('c1283000-0000-4000-8000-000000000001', 'b1283000-0000-4000-8000-000000000001', 'a1283000-0000-4000-8000-00000000000b', 'Ben Agent', 'selling', '{"close":10,"m3":85}'),
  ('c1283000-0000-4000-8000-000000000002', 'b1283000-0000-4000-8000-000000000001', 'a1283000-0000-4000-8000-00000000000c', 'Ross Colead', 'selling', '{}'),
  ('c1283000-0000-4000-8000-000000000003', 'b1283000-0000-4000-8000-000000000001', null, 'Nia New', 'studying', '{}');

-- Lee is a leader with no row on the Agents page (the sync skips leaders). Eterna knows him as "Leander Leader".
delete from public.team_people where team_id = 'b1283000-0000-4000-8000-000000000001' and agent_id = 'a1283000-0000-4000-8000-00000000000a';
insert into public.door_teams (team_id, is_on, oks) values ('b1283000-0000-4000-8000-000000000001', true, '{"onboarding":3}');
select is(public.door_ctx('b1283000-0000-4000-8000-000000000001', 'onboarding', 'run-1') -> 'team', '[{"id":"a1283000-0000-4000-8000-00000000000a","name":"Lee Leader","npn":null,"mail":null}]'::jsonb, 'a1 only the one with no row is offered (P1289: with their number and proven email)');
select is((public.door_take('b1283000-0000-4000-8000-000000000001', 'onboarding', 'run-1', public.door_today(), jsonb_build_object('items', '[]'::jsonb, 'found', '[]'::jsonb, 'got', 1, 'others', '[]'::jsonb,
  'asks', jsonb_build_array(jsonb_build_object('key', 'leander leader', 'name', 'Leander Leader', 'npn', '20012345', 'options', '[]'::jsonb, 'who', '["a1283000-0000-4000-8000-00000000000a"]'::jsonb, 'row', jsonb_build_object('name', 'Leander Leader', 'npn', '20012345', 'onb', jsonb_build_object('status', 'Approved', 'at', null)))))) ->> 'ok'), 'true', 'a2 taken');
insert into public.door_others (team_id, key, npn, name) values ('b1283000-0000-4000-8000-000000000001', 'leander leader', '20012345', 'Leander Leader');
select is(public.door_for('b1283000-0000-4000-8000-000000000001') #>> '{asks,0,options,0,name}', 'Lee Leader', 'a3 the question offers him');
select is((select count(*)::int from public.team_people where team_id = 'b1283000-0000-4000-8000-000000000001' and name ilike 'lee%'), 0, 'a4 nobody joined by a guess');
-- the policies only have his name, no license number: still one question, and one answer settles both
insert into public.door_asks (team_id, key, name, npn, who) values ('b1283000-0000-4000-8000-000000000001', 'leander leader', 'Leander Leader', null, '{a1283000-0000-4000-8000-00000000000a}');
select is(jsonb_array_length(public.door_for('b1283000-0000-4000-8000-000000000001') -> 'asks'), 1, 'a4b the same name without its number isn’t asked twice');
create function pg_temp.ask() returns uuid language sql security definer as $$ select id from public.door_asks where key = 'leander leader' and npn is not null $$;
select pg_temp.as_user('0b');
select throws_ok($$ select public.door_ask_answer(pg_temp.ask(), 'a1283000-0000-4000-8000-00000000000a') $$, '42501', null, 'a5 a plain agent can’t answer');
select pg_temp.as_user('0c');
select throws_ok($$ select public.door_ask_answer(pg_temp.ask(), 'a1283000-0000-4000-8000-00000000000b') $$, 'P0001', null, 'a6 nor name somebody who wasn’t offered');
select lives_ok($$ select public.door_ask_answer(pg_temp.ask(), 'a1283000-0000-4000-8000-00000000000a') $$, 'a7 a co-leader says it’s him');
select pg_temp.as_owner();
select is((select jsonb_build_array(name, step, npn, eterna ->> 'status') from public.team_people where agent_id = 'a1283000-0000-4000-8000-00000000000a'), '["Lee Leader","selling","20012345","Approved"]'::jsonb, 'a8 he has a row now, with what Eterna said');
select is((select count(*)::int from public.door_asks a join public.team_people p on p.agent_id = 'a1283000-0000-4000-8000-00000000000a' and a.person_id = p.id and a.status = 'answered' where a.key = 'leander leader'), 2, 'a9 remembered for the next read');
select is((select count(*)::int from public.door_others where key = 'leander leader'), 0, 'a10 and off the “not here” list');
select is(public.door_ctx('b1283000-0000-4000-8000-000000000001', 'onboarding', 'run-2') -> 'team', '[]'::jsonb, 'a11 nobody left to offer');
select public.team_people_sync('b1283000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.team_people where agent_id = 'a1283000-0000-4000-8000-00000000000a' and out is null), 1, 'a12 the next sync keeps that one row');

-- b. ideas: 10 a day for each bot, and the reason
create function pg_temp.i(w text, n int) returns jsonb language sql as $$ select jsonb_agg(jsonb_build_object('title', w || ' idea ' || g || ' ' || random(), 'saw', 'x')) from generate_series(1, n) g $$;
delete from public.ideas where source = 'grok';
select is(public.door_ideas('b1283000-0000-4000-8000-000000000001', pg_temp.i('Checker:', 10)) ->> 'result', '10 added to the list', 'b1 ten from one bot');
select matches(public.door_ideas('b1283000-0000-4000-8000-000000000001', pg_temp.i('checker -', 1)) ->> 'error', '^Checker may send 10 ideas a day, and 10 came in', 'b2 the eleventh hears why');
select is(public.door_ideas('b1283000-0000-4000-8000-000000000001', pg_temp.i('Improver:', 3)) ->> 'result', '3 added to the list', 'b3 another bot still gets through');
select is(public.door_ideas('b1283000-0000-4000-8000-000000000001', pg_temp.i('Tester:', 8) || pg_temp.i('Improver:', 8)) ? 'error', true, 'b4 one bot over: nothing kept');
select is((select count(*)::int from public.ideas where source = 'grok'), 13, 'b5 really nothing');
select is(public.door_ideas('b1283000-0000-4000-8000-000000000001', pg_temp.i('Alpha', 6)) ->> 'result', '6 added to the list', 'b6 no bot’s name: they share ten');
select matches(public.door_ideas('b1283000-0000-4000-8000-000000000001', pg_temp.i('Beta', 6)) ->> 'error', 'share 10 a day', 'b7 and hear it');

-- c. the bot stopped: phone, email, and its own chat
update public.door_teams set chat = 'https://grok.com/bot/00000000-0000-4000-8000-000000000000' where team_id = 'b1283000-0000-4000-8000-000000000001';
select throws_ok($$ update public.door_teams set chat = 'https://grok.com.evil.co/bot/00000000-0000-4000-8000-000000000000' $$, '23514', null, 'c1 no other address');
select public.door_stop('b1283000-0000-4000-8000-000000000001', 'signed_out');
create function pg_temp.bells() returns int language sql security definer as $$ select count(*)::int from public.notifications where type = 'eterna_stop' and profile_id = 'a1283000-0000-4000-8000-0000000000ad' $$;
select is((select jsonb_build_array(title, link, needs_action, push) from public.notifications where type = 'eterna_stop' and profile_id = 'a1283000-0000-4000-8000-0000000000ad'), '["Sign the Eterna bot in again","https://grok.com/bot/00000000-0000-4000-8000-000000000000",true,true]'::jsonb, 'c2 what it says and opens');
select is((select count(*)::int from public.notification_emails where type = 'eterna_stop' and profile_id = 'a1283000-0000-4000-8000-0000000000ad' and link like 'https://grok.com/bot/%'), 1, 'c3 and by email');
select public.door_stop('b1283000-0000-4000-8000-000000000001', 'signed_out');
select is(pg_temp.bells(), 1, 'c4 not twice the same morning');
update public.door_teams set alerted_at = now() - interval '23 hours' where team_id = 'b1283000-0000-4000-8000-000000000001';
select set_config('p1283.x', public.door_stop('b1283000-0000-4000-8000-000000000001', 'signed_out')::text, true);
select is((select alerted_at > now() - interval '1 minute' from public.door_teams where team_id = 'b1283000-0000-4000-8000-000000000001'), true, 'c5 still out the next morning: it tells again');
select is((select count(*)::int from public.notifications where type = 'eterna_stop' and profile_id in ('a1283000-0000-4000-8000-00000000000a', 'a1283000-0000-4000-8000-00000000000b')), 0, 'c6 admins only');

-- d. Retention's next step: admins only
insert into public.save_teams (team_id, is_on) values ('b1283000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set is_on = true;
insert into public.retention_teams (team_id, is_on) values ('b1283000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set is_on = true;
select pg_temp.as_user('0a');
select is(public.retention_team() ? 'next', false, 'd1 a leader isn’t told what an admin should do');
select is(public.retention_team() ->> 'me', 'a1283000-0000-4000-8000-00000000000a', 'd2 the rest is the same');
select pg_temp.as_user('ad');
select is(public.retention_team() -> 'next' ->> 'stopped', 'true', 'd3 an admin is');
select is(jsonb_path_exists(public.door_admin(), '$[*].chat ? (@ like_regex "^https://grok")'), true, 'd4 and the drawer has the link');
select pg_temp.as_owner();
select * from finish();
rollback;
