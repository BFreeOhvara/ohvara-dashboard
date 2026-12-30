-- p1229_handbook — pgTAP checks for the handbook migration: off by default, that team only, leaders-only stays with leaders, nothing
-- changes without the right person, and what she couldn't answer is one line per question. Every word in here is made up.
-- RUN: node scripts/run-sql-tests.mjs supabase/tests/p1229_handbook.sql   (local PGlite only, rolled back)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', 'p1229_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', 'Test ' || u.n), now(), now()
  from (values ('f1229000-0000-4000-8000-00000000000a'::uuid, 'lead_a'), ('f1229000-0000-4000-8000-00000000000b'::uuid, 'agent_b'), ('f1229000-0000-4000-8000-00000000000c'::uuid, 'other_c'),
               ('f1229000-0000-4000-8000-00000000000d'::uuid, 'admin_d'), ('f1229000-0000-4000-8000-00000000000e'::uuid, 'alone_e')) as u(id, n);
update public.profiles set is_active = true where id::text like 'f1229000%';
update public.profiles set role = 'admin' where id = 'f1229000-0000-4000-8000-00000000000d';
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1229000-0000-4000-8000-000000000001', 'P1229 One', 'f1229000-0000-4000-8000-00000000000a', null, 'house', 'active', true, now()),
  ('b1229000-0000-4000-8000-000000000002', 'P1229 Two', 'f1229000-0000-4000-8000-00000000000c', null, 'house', 'active', true, now());
insert into public.agent_team_members (team_id, agent_id, role, how) values
  ('b1229000-0000-4000-8000-000000000001', 'f1229000-0000-4000-8000-00000000000a', 'leader', 'admin'), ('b1229000-0000-4000-8000-000000000001', 'f1229000-0000-4000-8000-00000000000b', 'member', 'admin'),
  ('b1229000-0000-4000-8000-000000000002', 'f1229000-0000-4000-8000-00000000000c', 'leader', 'admin') on conflict do nothing;
insert into public.athena_people (agent_id, is_on) select id, true from public.profiles where id::text like 'f1229000%' and role::text = 'agent' on conflict do nothing;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$ begin perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claims', jsonb_build_object('sub', p, 'role', 'authenticated')::text, true); end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$ begin perform set_config('role', 'anon', true); perform set_config('request.jwt.claims', '{"role":"anon"}', true); end $$;
create or replace function pg_temp.as_owner() returns void language plpgsql as $$ begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;
create temp table v (k text primary key, id uuid, t text); grant all on v to public;

-- a. off until an admin turns it on
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000a');
select is(public.handbook_mine(), null, 'a1 nothing by default');
select is(public.handbook_read(array['x'], 'x'), null, 'a2 and nothing to read');
select throws_ok($$ select public.handbook_set('b1229000-0000-4000-8000-000000000001', true) $$, '42501', null, 'a3 a leader can’t turn it on');
select throws_ok($$ select public.handbook_admin() $$, '42501', null, 'a4 nor open the admin screen');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000d');
select lives_ok($$ select public.handbook_set('b1229000-0000-4000-8000-000000000001', true, 'Acme', 'Dana') $$, 'a5 an admin can');
select lives_ok($$ select public.handbook_section_save('b1229000-0000-4000-8000-000000000001', '{"topic":"Office","title":"Opening a paid office","body":"You need 5 agents and $900 down.","also":"fund an office rent","leaders":true}') $$, 'a6 adds a leaders-only part');
select lives_ok($$ select public.handbook_section_save('b1229000-0000-4000-8000-000000000001', '{"topic":"States","title":"How many states","body":"You need 10 states to start.","also":"licenses","leaders":false}') $$, 'a7 and one for everyone');
select throws_ok($$ select public.handbook_section_save('b1229000-0000-4000-8000-000000000001', '{"title":"how MANY states","body":"Again."}') $$, 'P0001', null, 'a8 no title twice');
select throws_ok($$ select public.handbook_section_save('b1229000-0000-4000-8000-000000000002', '{"title":"Nothing there","body":"Again."}') $$, '23503', null, 'a9 not on a team that has no handbook');

-- b. who hears what
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000a');
select is(public.handbook_mine() ->> 'leads', 'true', 'b1 the leader leads');
select ok(public.handbook_mine()::text ~ 'paid office' and public.handbook_mine()::text ~ 'many states', 'b2 and sees both titles');
select is(public.handbook_read('{}', 'what do I need to fund an office') -> 'sections' -> 0 ->> 'title', 'Opening a paid office', 'b3 found by other words');
select is(public.handbook_read(array['how many STATES'], '') -> 'sections' -> 0 ->> 'body', 'You need 10 states to start.', 'b4 and by title');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000b');
select ok(public.handbook_mine()::text !~ 'office', 'b5 an agent’s list doesn’t show the leaders’ title');
select is(public.handbook_read(array['Opening a paid office'], 'fund an office') -> 'sections', '[]'::jsonb, 'b6 asking by its title gets nothing');
select is((public.handbook_read('{}', 'fund an office') ->> 'held')::int, 1, 'b7 only that a leader can help');
select ok(public.handbook_read('{}', 'fund an office')::text !~ '900|paid', 'b8 never a word of it');
select is(public.handbook_read('{}', 'how many states') -> 'held', '0'::jsonb, 'b9 an open one isn’t held');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000c');
select is(public.handbook_mine(), null, 'b10 another team’s leader gets nothing');
select is(public.handbook_read(array['How many states'], 'states'), null, 'b11 by any words');
select is(public.handbook_thumbs(), null, 'b12 no thumb');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000e');
select is(public.handbook_mine(), null, 'b13 nor someone on no team');
select is(public.handbook_talk(null), null, 'b14 nor the longer memory');
select throws_ok($$ select * from public.handbook_sections $$, '42501', null, 'b15 no direct read');
select throws_ok($$ select public.handbook_waiting('b1229000-0000-4000-8000-000000000001') $$, '42501', null, 'b16 no way around it');
select throws_ok($$ select public.handbook_miss('f1229000-0000-4000-8000-00000000000b', 'x') $$, '42501', null, 'b17 can’t ask as someone else');
select pg_temp.as_anon();
select throws_ok($$ select public.handbook_mine() $$, '42501', null, 'b18 signed out: refused');
select pg_temp.as_owner();
update public.agent_team_members set team_id = team_id where false;
update public.profiles set is_active = false where id = 'f1229000-0000-4000-8000-00000000000b';
select is(public.handbook_team('f1229000-0000-4000-8000-00000000000b'), null, 'b19 a switched-off agent loses it');
update public.profiles set is_active = true where id = 'f1229000-0000-4000-8000-00000000000b';

-- c. a leader corrects it
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.handbook_one('How many states') $$, '42501', null, 'c1 an agent can’t');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000a');
insert into v select 's', (public.handbook_one('how many states') ->> 'id')::uuid, null;
insert into v select 'w', (public.handbook_teach((select id from v where k = 's'), 'You need 10 states to start.', 'You need 12 states to start.') ->> 'was')::uuid, null;
select is(public.handbook_read(array['How many states'], '') -> 'sections' -> 0 ->> 'body', 'You need 12 states to start.', 'c2 saved');
select throws_ok($$ select public.handbook_teach((select id from v where k = 's'), 'You need 10 states to start.', 'You need 14.') $$, 'P0001', null, 'c3 not over something that changed since');
select throws_ok($$ select public.handbook_teach((select id from v where k = 's'), null, 'You need 14.') $$, 'P0001', null, 'c4 nor without saying what it was');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000c');
select throws_ok($$ select public.handbook_teach((select id from v where k = 's'), 'You need 12 states to start.', 'No.') $$, '42501', null, 'c5 another leader can’t');
select throws_ok($$ select public.handbook_undo((select id from v where k = 'w')) $$, '42501', null, 'c6 nor undo it');
select pg_temp.as_owner();
select is((select how || ' ' || (by_id = 'f1229000-0000-4000-8000-00000000000a') from public.handbook_was where id = (select id from v where k = 'w')), 'leader true', 'c7 with their name');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.handbook_undo((select id from v where k = 'w')) $$, 'c8 undo');
select is(public.handbook_one('How many states') ->> 'body', 'You need 10 states to start.', 'c9 puts it back');

-- d. what she couldn't answer
select pg_temp.as_owner();
select isnt(public.handbook_miss('f1229000-0000-4000-8000-00000000000a', 'How long does a release take?'), null, 'd1 kept');
select is(public.handbook_miss('f1229000-0000-4000-8000-00000000000b', 'how long do releases take'), (select id from public.handbook_questions limit 1), 'd2 the same question is the same line');
select isnt(public.handbook_miss('f1229000-0000-4000-8000-00000000000b', 'is there a dress code at the office'), (select id from public.handbook_questions order by at limit 1), 'd3 another one isn’t');
select is(public.handbook_miss('f1229000-0000-4000-8000-00000000000c', 'anything'), null, 'd4 not for a team without it');
insert into public.athena_messages (id, agent_id, role, text, at) values ('a1229000-0000-4000-8000-000000000001', 'f1229000-0000-4000-8000-00000000000b', 'you', 'can I wear shorts', now() - interval '2 minutes'), ('a1229000-0000-4000-8000-000000000002', 'f1229000-0000-4000-8000-00000000000b', 'athena', 'Yes.', now() - interval '1 minute');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.handbook_thumb('a1229000-0000-4000-8000-000000000002', true) $$, 'P0001', null, 'd5 not on someone else’s message');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000b');
select lives_ok($$ select public.handbook_thumb('a1229000-0000-4000-8000-000000000002', true) $$, 'd6 thumbs down');
select lives_ok($$ select public.handbook_thumb('a1229000-0000-4000-8000-000000000002', true) $$, 'd7 twice is once');
select is(jsonb_array_length(public.handbook_thumbs()), 1, 'd8 shown on it');
select is(jsonb_array_length(public.handbook_talk('a1229000-0000-4000-8000-000000000002')), 1, 'd9 the talk so far, without this one');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000d');
select ok((select q ->> 'times' = '2' and q -> 'people' = '["Test agent_b", "Test lead_a"]'::jsonb from jsonb_array_elements((select t -> 'questions' from jsonb_array_elements(public.handbook_admin()) t where t ->> 'name' = 'P1229 One')) q where q ->> 'question' ~ 'release'), 'd10 the admin sees who and how often');
select ok((select q ->> 'thumbs' = '1' from jsonb_array_elements((select t -> 'questions' from jsonb_array_elements(public.handbook_admin()) t where t ->> 'name' = 'P1229 One')) q where q ->> 'question' ~ 'shorts'), 'd11 and the thumb');
insert into v select 'q', (q ->> 'id')::uuid, null from jsonb_array_elements((select t -> 'questions' from jsonb_array_elements(public.handbook_admin()) t where t ->> 'name' = 'P1229 One')) q where q ->> 'question' ~ 'release';
select lives_ok($$ select public.handbook_section_save('b1229000-0000-4000-8000-000000000001', jsonb_build_object('title', 'How long a release takes', 'body', 'Up to 90 days.', 'question', (select id from v where k = 'q'))) $$, 'd12 adds the answer');
select ok(public.handbook_admin()::text !~ 'releases? take\?', 'd13 and the question is closed');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000b');
select is(public.handbook_read('{}', 'how long does a release take') -> 'sections' -> 0 ->> 'body', 'Up to 90 days.', 'd14 she knows it now');
select lives_ok($$ select public.handbook_thumb('a1229000-0000-4000-8000-000000000002', false) $$, 'd15 take the thumb back');
select is(public.handbook_thumbs(), '[]'::jsonb, 'd16 gone');

-- e. the agency's own documents: list, then words. They save by themselves (409); a part a leader changed by hand waits for a person
select pg_temp.as_owner();
update public.handbook_sections set source = 'State Guide', checked = '2026-01-01' where title = 'How many states';
select is(public.handbook_list('b1229000-0000-4000-8000-000000000001', '[{"title":"State Guide","updated":"Dec 1"},{"title":"Dress Code","updated":"Dec 2"}]') -> 'send', '["Dress Code", "State Guide"]'::jsonb, 'e1 new documents: send both');
select is(public.handbook_list('b1229000-0000-4000-8000-000000000002', '[]') -> 'off', 'true'::jsonb, 'e2 off for a team without it');
select is(jsonb_array_length(public.handbook_from('b1229000-0000-4000-8000-000000000001', 'State Guide', 'h1') -> 'sections'), 1, 'e3 what she has from it');
select is((public.handbook_propose('b1229000-0000-4000-8000-000000000001', 'State Guide', 'h1', '[{"title":"How many states","body":"You need 15 states to start.","leaders":false},{"title":"How long a release takes","body":"Hijack."},{"title":"State fees","body":"About $50 each.","topic":"States","leaders":false}]') ->> 'changes')::int, 2, 'e4 two changes; nothing from another source is touched');
select is(public.handbook_list('b1229000-0000-4000-8000-000000000001', '[{"title":"State Guide","updated":"Dec 1"},{"title":"Dress Code","updated":"Dec 2"}]') -> 'send', '["Dress Code"]'::jsonb, 'e5 not asked for again');
select is(public.handbook_list('b1229000-0000-4000-8000-000000000001', '[{"title":"State Guide","updated":"Dec 9"}]') -> 'send' ->> 0, 'Dress Code', 'e6 still the one we never got');
select ok(public.handbook_list('b1229000-0000-4000-8000-000000000001', '[{"title":"State Guide","updated":"Dec 9"}]') -> 'send' ? 'State Guide', 'e7 a new date asks again');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000b');
select is(public.handbook_read(array['How many states'], '') -> 'sections' -> 0 ->> 'body', 'You need 10 states to start.', 'e8 a leader wrote that part: she says the old one until someone taps Save');
select is(public.handbook_for_leader(), null, 'e9 an agent isn’t asked');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000a');
select is(jsonb_array_length(public.handbook_for_leader()), 1, 'e10 the leader is, about that one');
insert into v select 'c' || row_number() over (order by c ->> 'title'), (c ->> 'id')::uuid, c ->> 'title' from jsonb_array_elements(public.handbook_for_leader()) c;
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000c');
select throws_ok($$ select public.handbook_change_answer((select id from v where k = 'c1'), true) $$, '42501', null, 'e11 another team’s leader can’t');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.handbook_change_answer((select id from v where t = 'How many states'), true) $$, 'e12 OK');
select is(public.handbook_read(array['How many states'], '') -> 'sections' -> 0 ->> 'body', 'You need 15 states to start.', 'e13 now she says it');
select throws_ok($$ select public.handbook_change_answer((select id from v where t = 'How many states'), true) $$, 'P0001', null, 'e14 answered once');
select is(public.handbook_read(array['State fees'], '') -> 'sections' -> 0 ->> 'body', 'About $50 each.', 'e15 the new part saved by itself');
select pg_temp.as_owner();
insert into v select 'w9', w.id, null from public.handbook_was w join public.handbook_sections s on s.id = w.section_id where s.title = 'State fees';
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000c');
select throws_ok($$ select public.handbook_undo((select id from v where k = 'w9')) $$, '42501', null, 'e16 another team’s leader can’t take it back');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.handbook_undo((select id from v where k = 'w9')) $$, 'e17 Undo');
select ok(public.handbook_mine()::text !~ 'State fees', 'e18 and it’s gone again');

-- f. the weekly note, deleting an account, and turning it off
select pg_temp.as_owner();
select ok(public.handbook_week() >= 1, 'f1 one note for the admins');
select ok((select title from public.notifications where type = 'handbook_week' limit 1) ~ 'question', 'f2 it says so');
update public.profiles set deleted_at = now() where id = 'f1229000-0000-4000-8000-00000000000b';
select is((select count(*)::int from public.handbook_asks where agent_id = 'f1229000-0000-4000-8000-00000000000b'), 0, 'f3 a deleted account’s name is off every question');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000d');
select lives_ok($$ select public.handbook_set('b1229000-0000-4000-8000-000000000001', false) $$, 'f4 off');
select pg_temp.as_user('f1229000-0000-4000-8000-00000000000a');
select is(public.handbook_mine(), null, 'f5 she knows nothing again');
select * from finish();
rollback;
