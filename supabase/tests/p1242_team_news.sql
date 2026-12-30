begin;
update public.app_settings set same_for_all = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select plan(59);
-- P1242: announcements, contests, interview questions. Lee owns Saint Imperial (house), Ross co-leads, Ben and Cara are members.
-- Oscar owns Rivera Agency (not switched on). Ada is an admin. The bot is the service role.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1242000-0000-4000-8000-00000000000a'::uuid, 'p1242_lee@example.invalid', 'Lee Leader'),
               ('a1242000-0000-4000-8000-00000000000c'::uuid, 'p1242_ross@example.invalid', 'Ross Colead'),
               ('a1242000-0000-4000-8000-00000000000b'::uuid, 'p1242_ben@example.invalid', 'Ben Agent'),
               ('a1242000-0000-4000-8000-00000000000d'::uuid, 'p1242_cara@example.invalid', 'Cara Agent'),
               ('a1242000-0000-4000-8000-00000000000e'::uuid, 'p1242_oscar@example.invalid', 'Oscar Owner'),
               ('a1242000-0000-4000-8000-0000000000ad'::uuid, 'p1242_ada@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null where id::text like 'a1242000-%';
update public.profiles set role = 'admin' where id = 'a1242000-0000-4000-8000-0000000000ad';
create function pg_temp.as_user(k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', 'a1242000-0000-4000-8000-0000000000' || lpad(k, 2, '0'), 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.as_bot() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true); $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create function pg_temp.bells(k text) returns int language sql security definer as $$
  select count(*)::int from public.notifications where profile_id = ('a1242000-0000-4000-8000-0000000000' || lpad(k, 2, '0'))::uuid and type = 'team_news' $$;
create temp table r (k text primary key, v jsonb); grant all on r to authenticated, anon, service_role;
create function pg_temp.id(x text) returns uuid language sql as $$ select (v ->> 'id')::uuid from r where k = x $$;
create function pg_temp.row(t text) returns jsonb language sql as $$ select x from jsonb_array_elements(public.team_news_mine() -> 'rows') x where x ->> 'title' = t $$;
create function pg_temp.day(n int) returns text language sql as $$ select to_char((now() at time zone 'America/Chicago')::date + n, 'YYYY-MM-DD') $$;

select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1242000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1242000-0000-4000-8000-00000000000a', 'a1242000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '2 years'),
  ('b1242000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1242000-0000-4000-8000-00000000000e', 'a1242000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1242000-0000-4000-8000-000000000001';
select public.agent_team_put('a1242000-0000-4000-8000-00000000000a', 'b1242000-0000-4000-8000-000000000001', 'leader', 'a1242000-0000-4000-8000-00000000000a');
select public.agent_team_put(('a1242000-0000-4000-8000-00000000000' || x)::uuid, 'b1242000-0000-4000-8000-000000000001', 'admin', 'a1242000-0000-4000-8000-00000000000a') from unnest(array['b', 'c', 'd']) x;
select public.agent_team_put('a1242000-0000-4000-8000-00000000000e', 'b1242000-0000-4000-8000-000000000002', 'leader', 'a1242000-0000-4000-8000-00000000000e');
select pg_temp.as_user('a'); select public.team_leader_set('a1242000-0000-4000-8000-00000000000c', true);

-- off until switched on
select is(public.team_news_mine() ->> 'on', 'false', 'a team that isn''t switched on sees nothing');
select throws_ok($$ select public.team_news_save(null, '{"title":"Hello team","body":"Hi"}') $$, '42501', null, 'and its leader can''t post');
select is((select count(*)::int from jsonb_array_elements(public.my_notification_list()) x where x ->> 'type' = 'team_news'), 0, 'no settings row either');
select pg_temp.as_owner();
insert into public.team_news_settings (team_id, is_on) values ('b1242000-0000-4000-8000-000000000001', true);

-- who may post
select pg_temp.as_user('b');
select is(public.team_news_mine() ->> 'leader', 'false', 'a member isn''t a leader');
select ok(not public.team_news_mine() ? 'alerts_left', 'and gets no leader numbers');
select throws_ok($$ select public.team_news_save(null, '{"title":"Hello team","body":"Hi"}') $$, '42501', null, 'a member can''t post');
select is((select count(*)::int from jsonb_array_elements(public.my_notification_list()) x where x ->> 'type' = 'team_news'), 1, 'a member can mute it');
select pg_temp.as_user('ad');
select throws_ok($$ select public.team_news_save(null, '{"title":"Hello team","body":"Hi"}') $$, '42501', null, 'an admin can''t post as a leader');
select pg_temp.as_user('e');
select is(public.team_news_mine() ->> 'on', 'false', 'another team sees nothing');

-- what's refused
select pg_temp.as_user('a');
select throws_ok($$ select public.team_news_save(null, '{"title":"Hi","body":"x"}') $$, 'P0001', 'Add a title.', 'a title is needed');
select throws_ok($$ select public.team_news_save(null, '{"title":"Hello"}') $$, 'P0001', 'Write what you want to tell them.', 'words are needed');
select throws_ok($$ select public.team_news_save(null, '{"title":"Contest","goal":"sales"}') $$, 'P0001', 'Pick the day the contest ends.', 'a contest needs an end');
select throws_ok(format($$ select public.team_news_save(null, '{"title":"Contest","goal":"sales","end":"%s"}') $$, pg_temp.day(-1)), 'P0001', null, 'the end can''t have passed');
select throws_ok($$ select public.team_news_save(null, '{"title":"Contest","goal":"calls","end":"2099-01-01"}') $$, 'P0001', 'Pick a goal from the list.', 'only known goals');
select throws_ok($$ select public.team_news_save(null, '{"title":"Hello","body":"x","picture":"b1242000-0000-4000-8000-000000000002/a.png"}') $$, 'P0001', null, 'not another team''s picture');

-- post one: once in each teammate's bell
insert into r select 'one', public.team_news_save(null, '{"title":"Call at 9","body":"Bring one question.","discord":true}');
select is((select v ->> 'alerted' from r where k = 'one'), 'true', 'the first alerts');
select is(array[pg_temp.bells('a'), pg_temp.bells('b'), pg_temp.bells('c'), pg_temp.bells('d'), pg_temp.bells('e')], array[0, 1, 1, 1, 0], 'everyone on the team but the one who posted');
select public.team_news_save(pg_temp.id('one'), '{"title":"Call at 10","body":"Bring one question."}');
select is(pg_temp.bells('b'), 1, 'an edit doesn''t alert again');
select is(public.team_news_mine() #>> '{rows,0,title}', 'Call at 10', 'the edit shows');
select is(public.team_news_mine() ->> 'alerts_left', '1', 'one alert left today');
select is(public.team_news_mine() #>> '{rows,0,discord}', 'false', 'Discord stays off when no channel is connected');

-- read
select pg_temp.as_user('b');
select is(public.team_news_mine() #>> '{rows,0,read}', 'false', 'not read yet');
select ok(not (public.team_news_mine() #> '{rows,0}') ? 'reads', 'a member doesn''t see who read it');
select public.team_news_read(pg_temp.id('one')); select public.team_news_read(pg_temp.id('one'));
select is(public.team_news_mine() #>> '{rows,0,read}', 'true', 'read');
select pg_temp.as_user('e'); select public.team_news_read(pg_temp.id('one'));
select pg_temp.as_user('c'); select public.team_news_read(pg_temp.id('one'));
select is(array[public.team_news_mine() #>> '{rows,0,reads}', public.team_news_mine() #>> '{rows,0,people}'], array['1', '2'], 'one of two teammates; leaders and strangers don''t count');
select pg_temp.as_owner();
select is((select read from public.notifications where type = 'team_news' and profile_id = 'a1242000-0000-4000-8000-00000000000b'), true, 'its bell row is read too');

-- two alerts a day; a deleted one still counts
select pg_temp.as_user('c');
insert into r select 'two', public.team_news_save(null, '{"title":"Second one","body":"b"}');
select public.team_news_delete(pg_temp.id('two'));
select is(pg_temp.bells('b'), 1, 'a deleted one leaves the bell');
insert into r select 'three', public.team_news_save(null, '{"title":"Third one","body":"c"}');
select is((select v ->> 'alerted' from r where k = 'three'), 'false', 'the third today only shows on Overview');
select is(pg_temp.bells('b'), 1, 'no third alert');
select is(jsonb_array_length(public.team_news_mine() -> 'rows'), 2, 'the deleted one is gone from the list');
select throws_ok($$ select public.team_news_save(pg_temp.id('two'), '{"title":"Back again","body":"b"}') $$, 'P0001', 'That announcement is gone.', 'and can''t be edited');

-- end early
select public.team_news_end(pg_temp.id('three'));
select ok(pg_temp.row('Third one') ->> 'ended_at' is not null, 'ended');
select throws_ok($$ select public.team_news_end(pg_temp.id('three')) $$, 'P0001', 'It already ended.', 'only once');
select throws_ok($$ select public.team_news_save(pg_temp.id('three'), '{"title":"Third one","body":"c"}') $$, 'P0001', null, 'an ended one can''t be edited');
select pg_temp.as_user('b');
select throws_ok($$ select public.team_news_end(pg_temp.id('one')) $$, '42501', null, 'a member can''t end');
select throws_ok($$ select public.team_news_delete(pg_temp.id('one')) $$, '42501', null, 'or delete');

-- a contest counts the leaderboard's own deals
select pg_temp.as_owner();
insert into public.team_wa_senders (team_id, sender_key, wa_name) select 'b1242000-0000-4000-8000-000000000001', 'k' || g, 'Seller ' || g from generate_series(1, 5) g;
insert into public.team_wins (id, team_id, source_msg_id, sender_key, sender_name, carrier, product, ap, posted_at)
select gen_random_uuid(), 'b1242000-0000-4000-8000-000000000001', 'p1242-' || g || '-' || n, 'k' || g, 'Seller ' || g, 'Americo', 'Term', 1000, now() from generate_series(1, 5) g, generate_series(1, 6 - g) n;
insert into public.team_wins (id, team_id, source_msg_id, sender_key, sender_name, carrier, product, ap, posted_at)
select gen_random_uuid(), 'b1242000-0000-4000-8000-000000000001', 'p1242-old-' || n, 'k5', 'Seller 5', 'Americo', 'Term', 9000, now() - interval '2 days' from generate_series(1, 9) n;   -- before it started: never counts
select pg_temp.as_user('a');
insert into r select 'c', public.team_news_save(null, jsonb_build_object('title', 'Most sales', 'goal', 'sales', 'prize', 'Dinner', 'end', pg_temp.day(3)));
select is(jsonb_array_length(pg_temp.row('Most sales') -> 'board'), 3, 'the top 3 only');
select is(pg_temp.row('Most sales') #>> '{board,0,sales}', '5', 'most sales first');
select ok((pg_temp.row('Most sales') #>> '{board,0,id}') like 'wa:%', 'a seller without an account has a coded id, never a phone number');
select pg_temp.as_owner();
update public.team_news set ended_at = team_news_day() - interval '1 hour' where id = pg_temp.id('c');
select pg_temp.as_user('b');
select is(pg_temp.row('Most sales') -> 'board', '[]'::jsonb, 'nothing counts after it ends');

-- an old post turned into a contest counts from that day, not from when it was first posted
select pg_temp.as_owner();
update public.team_news set count_from = now() - interval '9 days' where id = pg_temp.id('one');
select pg_temp.as_user('a');
select public.team_news_save(pg_temp.id('one'), jsonb_build_object('title', 'Now a contest', 'goal', 'ap', 'end', pg_temp.day(3)));
select is((pg_temp.row('Now a contest') ->> 'count_from')::timestamptz, (pg_temp.row('Most sales') ->> 'count_from')::timestamptz, 'a post turned into a contest counts from today');
-- Discord: only when connected and ticked, once
select pg_temp.as_owner();
update public.team_news_settings set discord_on = true where team_id = 'b1242000-0000-4000-8000-000000000001';
select pg_temp.as_user('a');
insert into r select 'd', public.team_news_save(null, '{"title":"On Discord","body":"d","discord":true}');
select public.team_news_save(null, '{"title":"Not on Discord","body":"d"}');
select throws_ok($$ select public.team_bot_news_take('b1242000-0000-4000-8000-000000000001') $$, '42501', null, 'only the bot takes them');
select pg_temp.as_bot();
insert into r select 'take', public.team_bot_news_take('b1242000-0000-4000-8000-000000000001');
select is((select array[jsonb_array_length(v)::text, v #>> '{0,title}'] from r where k = 'take'), array['1', 'On Discord'], 'only the ticked one');
select is(public.team_bot_news_take('b1242000-0000-4000-8000-000000000001'), '[]'::jsonb, 'once');
select public.team_bot_news_back(array[pg_temp.id('d')]);
select is(jsonb_array_length(public.team_bot_news_take('b1242000-0000-4000-8000-000000000001')), 1, 'one that didn''t post comes back');

-- interview questions
select public.team_application_add('Maria', 'Lopez', 'maria1242@example.com', '+15125550142', 'TX', true, '1-2', null, '/', 'licensed');
insert into r select 'app', jsonb_build_object('id', (select id from public.team_applications where email = 'maria1242@example.com'));
select pg_temp.as_user('c');
select is(jsonb_array_length(public.interview_sheet(pg_temp.id('app')) -> 'list'), 6, 'starts with the six');
select public.interview_answer(pg_temp.id('app'), 'own', '  Drove for herself two years ');
select is(public.interview_sheet(pg_temp.id('app')) #>> '{answers,own,a}', 'Drove for herself two years', 'an answer is kept');
select public.interview_questions_save('[{"id":"why","q":"Why sales, and why now?"}]');
select is(public.interview_sheet(pg_temp.id('app')) #>> '{answers,own,q}', 'Have you worked for yourself or been paid on a 1099 before? What did that mean to you?', 'an old answer keeps its question');
select throws_ok($$ select public.interview_answer(pg_temp.id('app'), 'own', 'x') $$, 'P0001', null, 'a removed question can''t be answered');
select throws_ok($$ select public.interview_questions_save('[{"id":"a","q":"How old are you?"}]') $$, 'P0001', 'Leave out age, health, family, religion and immigration.', 'no banned question');
select throws_ok($$ select public.interview_questions_save('[{"id":"a","q":"Can you work 40 hours a week?"}]') $$, 'P0001', 'Ask what hours they could give, not for set hours.', 'no set hours');
select is(public.interview_sheet(pg_temp.id('app')) #>> '{list,0,q}', 'Why sales, and why now?', 'a refused list changes nothing');
select public.interview_answer(pg_temp.id('app'), 'own', '');
select is(public.interview_sheet(pg_temp.id('app')) -> 'answers', '{}'::jsonb, 'an emptied answer is removed');
select pg_temp.as_user('b');
select is(public.interview_sheet(pg_temp.id('app')) ->> 'on', 'false', 'a member can''t see them');
select throws_ok($$ select public.interview_answer(pg_temp.id('app'), 'why', 'x') $$, '42501', null, 'or write one');
select pg_temp.as_user('ad');
select is(public.interview_sheet(pg_temp.id('app')) ->> 'on', 'false', 'nor an admin who isn''t a leader');

-- nothing is open
select pg_temp.as_owner();
select is((select count(*)::int from unnest(array['team_news_settings', 'team_news', 'team_news_reads', 'recruit_answers']) t, unnest(array['anon', 'authenticated']) w
            where has_table_privilege(w, 'public.' || t, 'select,insert,update,delete')), 0, 'no table is open');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'team\_news%' or p.proname like 'team\_bot\_news%' or p.proname like 'interview\_%') and has_function_privilege('anon', p.oid, 'execute')), 0, 'no function is open to visitors');
select is((select count(*)::int from public.team_news_settings s join public.agent_teams t on t.id = s.team_id where s.is_on and not t.is_test and t.id <> 'b1242000-0000-4000-8000-000000000001'), 0, 'the file switches on the test team only');
select * from finish();
rollback;
