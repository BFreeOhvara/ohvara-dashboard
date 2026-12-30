-- p1238_ideas — pgTAP checks for migration 375: ideas through Athena. Off until turned on, own team only, nothing private
-- reaches a leader, and Raven's functions refuse a leader, an agent and anyone signed out.
-- RUN: node scripts/run-sql-tests.mjs supabase/tests/p1238_ideas.sql   (local PGlite only, rolled back)
begin;
update public.app_settings set same_for_all = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', 'p1238_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', 'Test ' || u.n), now(), now()
  from (values ('f1238000-0000-4000-8000-00000000000a'::uuid, 'lead_a'), ('f1238000-0000-4000-8000-00000000000b'::uuid, 'colead_b'), ('f1238000-0000-4000-8000-00000000000c'::uuid, 'agent_c'),
               ('f1238000-0000-4000-8000-00000000000e'::uuid, 'other_e'), ('f1238000-0000-4000-8000-00000000000d'::uuid, 'admin_z')) as u(id, n);
update public.profiles set is_active = true where id::text like 'f1238000%';
update public.profiles set role = 'admin' where id = 'f1238000-0000-4000-8000-00000000000d';
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1238000-0000-4000-8000-000000000001', 'P1238 One', 'f1238000-0000-4000-8000-00000000000a', null, 'house', 'active', true, now()),
  ('b1238000-0000-4000-8000-000000000002', 'P1238 Two', 'f1238000-0000-4000-8000-00000000000e', null, 'house', 'active', true, now());
insert into public.agent_team_members (team_id, agent_id, role, how) select t::uuid, a::uuid, r, 'admin' from (values ('b1238000-0000-4000-8000-000000000001', 'f1238000-0000-4000-8000-00000000000a', 'leader'), ('b1238000-0000-4000-8000-000000000001', 'f1238000-0000-4000-8000-00000000000b', 'leader'),
  ('b1238000-0000-4000-8000-000000000001', 'f1238000-0000-4000-8000-00000000000c', 'member'), ('b1238000-0000-4000-8000-000000000002', 'f1238000-0000-4000-8000-00000000000e', 'leader')) x(t, a, r) on conflict do nothing;
update public.agent_team_members set role = 'leader' where agent_id = 'f1238000-0000-4000-8000-00000000000b';
insert into public.athena_people (agent_id, is_on) select id, true from public.profiles where id::text like 'f1238000%' and role::text = 'agent';
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$ begin perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claims', jsonb_build_object('sub', p, 'role', 'authenticated')::text, true); end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$ begin perform set_config('role', 'anon', true); perform set_config('request.jwt.claims', '{"role":"anon"}', true); end $$;
create or replace function pg_temp.as_owner() returns void language plpgsql as $$ begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;
create temp table v (k text primary key, id uuid); grant all on v to public;

-- a. off for every team until it is turned on
select is(public.ideas_for('f1238000-0000-4000-8000-00000000000a'), null, 'a1 off by default');
select throws_ok($$ select public.idea_save('f1238000-0000-4000-8000-00000000000a', '{"title":"x","short":"y"}') $$, '42501', null, 'a2 nothing saves while off');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.ideas_team_set('b1238000-0000-4000-8000-000000000001', true) $$, '42501', null, 'a3 a leader can’t turn it on');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000d');
select lives_ok($$ select public.ideas_team_set('b1238000-0000-4000-8000-000000000001', true) $$, 'a4 an admin can');
select lives_ok($$ select public.ideas_team_set('b1238000-0000-4000-8000-000000000002', true) $$, 'a5 and for a second team');

-- b. saved once, with everything Raven needs
select pg_temp.as_owner();
insert into v select 'i', public.idea_save('f1238000-0000-4000-8000-00000000000a', '{"title":"New agents book their own mock call","short":"They pick from the open times.","today":"4 or 5 texts","who_for":"New agents","touches":["who_sees_what"],"worry":"SECRETWORRY","page":"Team","words":[{"by":"them","text":"can they just book it"}]}');
insert into v select 'e', public.idea_save('f1238000-0000-4000-8000-00000000000e', '{"title":"Other team idea","short":"Theirs."}');
update public.ideas set created_at = now() + interval '1 second' where id = (select id from v where k = 'e');   -- one clock inside a test
select throws_ok($$ select public.idea_save('f1238000-0000-4000-8000-00000000000c', '{"title":"x","short":"y"}') $$, '42501', null, 'b1 an agent who doesn’t lead can’t');

-- c. what each person sees
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000a');
select is(jsonb_array_length(public.ideas_mine()), 1, 'c1 the leader sees their team’s one');
select ok(public.ideas_mine()::text !~ 'SECRETWORRY|who_sees_what|Other team|book it', 'c2 never the worry, what it touches, the raw words or another team');
select throws_ok($$ select * from public.ideas $$, '42501', null, 'c3 no direct read');
select throws_ok($$ select * from public.idea_people $$, '42501', null, 'c4 nor who');
select throws_ok($$ select public.ideas_for('f1238000-0000-4000-8000-00000000000e') $$, '42501', null, 'c5 can’t ask as someone else');
select throws_ok($$ select public.idea_save('f1238000-0000-4000-8000-00000000000a', '{"title":"x","short":"y"}') $$, '42501', null, 'c6 only the server saves');
select throws_ok($$ select public.idea_tell('f1238000-0000-4000-8000-00000000000e', 'idea_news', 'x', 'x', 'x', '/agent', null, false, 'x') $$, '42501', null, 'c7 can’t put words in her mouth');
select throws_ok($$ select public.idea_want((select id from v where k = 'e'), true) $$, '42501', null, 'c8 can’t join another team’s idea');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000c');
select is(public.ideas_mine(), null, 'c9 an agent sees none');
select throws_ok($$ select public.idea_want((select id from v where k = 'i'), true) $$, '42501', null, 'c10 and joins none');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000b');
select is(public.ideas_mine() -> 0 ->> 'mine', 'false', 'c11 a co-leader sees it as someone else’s');
select lives_ok($$ select public.idea_want((select id from v where k = 'i'), true) $$, 'c12 and wants it too');
select is(public.ideas_mine() -> 0 ->> 'wants', '2', 'c13 two of them');

-- d. Raven's functions: refused for a leader, an agent and signed out
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.raven_ideas() $$, '42501', null, 'd1 leader can’t read');
select throws_ok($$ select public.raven_idea_set((select id from v where k = 'i'), 'queued', '1300') $$, '42501', null, 'd2 leader can’t set');
select throws_ok($$ select public.raven_ideas_live('1300', array[(select id from v where k = 'i')]) $$, '42501', null, 'd3 leader can’t mark live');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000c');
select throws_ok($$ select public.raven_ideas() $$, '42501', null, 'd4 agent can’t read');
select throws_ok($$ select public.raven_idea_set((select id from v where k = 'i'), 'queued', '1300') $$, '42501', null, 'd5 agent can’t set');
select pg_temp.as_anon();
select throws_ok($$ select public.raven_ideas() $$, '42501', null, 'd6 signed out can’t read');
select throws_ok($$ select public.raven_idea_set(gen_random_uuid(), 'queued', '1300') $$, '42501', null, 'd7 signed out can’t set');
select throws_ok($$ select public.raven_ideas_live('1300', '{}') $$, '42501', null, 'd8 signed out can’t mark live');
select throws_ok($$ select public.ideas_mine() $$, '42501', null, 'd9 signed out sees no list');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000d');
select is(jsonb_array_length(public.raven_ideas(false) -> 'ideas'), 2, 'd10 an admin reads both teams');

-- e. Raven reads and answers
select pg_temp.as_owner();
select is(public.raven_ideas(false) -> 'ideas' -> 0 ->> 'worry', 'SECRETWORRY', 'e1 her worry is there');
select is(public.raven_ideas(false) -> 'ideas' -> 0 ->> 'needs_ok', 'true', 'e2 who can see what waits for an OK');
select is(jsonb_array_length(public.raven_ideas() -> 'ideas' -> 0 -> 'people'), 2, 'e3 one idea, both names');
select ok((select read_at is not null from public.ideas where id = (select id from v where k = 'i')), 'e4 reading marks it read');
select throws_ok($$ select public.raven_idea_set((select id from v where k = 'i'), 'live') $$, '22023', null, 'e5 not a status Raven can set');
select throws_ok($$ select public.raven_idea_set((select id from v where k = 'i'), 'queued') $$, '22023', null, 'e6 queued needs a prompt number');
select throws_ok($$ select public.raven_idea_set((select id from v where k = 'i'), 'not_now') $$, '22023', null, 'e7 not now needs a reason');
select throws_ok($$ select public.raven_idea_set((select id from v where k = 'i'), 'question', null, null, 'Brayden asks: move it?') $$, '22023', null, 'e8 no names to a leader');
select is(public.raven_idea_set((select id from v where k = 'i'), 'question', null, null, 'Can they move it once it is booked?') ->> 'asked', 'true', 'e9 a question back');
select lives_ok($$ select public.raven_idea_set((select id from v where k = 'i'), 'question', null, null, 'Can they move it once it is booked?') $$, 'e10 said twice');
select is((select count(*)::int from public.athena_messages where agent_id = 'f1238000-0000-4000-8000-00000000000a'), 1, 'e11 asked once, in the chat');
select is((select count(*)::int from public.notifications where profile_id = 'f1238000-0000-4000-8000-00000000000a' and type = 'idea_question'), 1, 'e12 and once in the bell');
select is((select count(*)::int from public.athena_messages where agent_id = 'f1238000-0000-4000-8000-00000000000b'), 0, 'e13 only the person whose idea it is');
select is(public.ideas_for('f1238000-0000-4000-8000-00000000000a') -> 0 ->> 'status', 'question', 'e14 their list shows it');
select is(public.ideas_for('f1238000-0000-4000-8000-00000000000b') -> 0 ->> 'status', 'new', 'e15 the co-leader’s doesn’t');

-- f. the answer, its Undo, and back to Raven
insert into v select 'n', (public.idea_add('f1238000-0000-4000-8000-00000000000a', (select id from v where k = 'i'), 'Once, up to the night before') ->> 'note')::uuid;
select is((select status || coalesce(question, '-') from public.ideas where id = (select id from v where k = 'i')), 'new-', 'f1 answered: back on the morning list');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.idea_add_undo((select id from v where k = 'n')) $$, 'P0001', null, 'f2 only the person who said it');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.idea_add_undo((select id from v where k = 'n')) $$, 'f3 Undo');
select is(public.ideas_mine() -> 0 ->> 'say', 'Can they move it once it is booked?', 'f4 the question is open again');
select pg_temp.as_owner();
select throws_ok($$ select public.idea_add('f1238000-0000-4000-8000-00000000000e', (select id from v where k = 'i'), 'me too') $$, 'P0001', null, 'f5 another team can’t add to it');
select public.idea_add('f1238000-0000-4000-8000-00000000000a', (select id from v where k = 'i'), 'Once, up to the night before');
select is((select x -> 'added' -> 0 ->> 'asked' from jsonb_array_elements(public.raven_ideas() -> 'ideas') x where x ->> 'id' = (select id::text from v where k = 'i')), 'Can they move it once it is booked?', 'f6 Raven gets the question with its answer');

-- the review's cases (Dec 24): nothing said late is lost, and Undo never reaches back past a read
insert into v select 'late', (public.idea_add('f1238000-0000-4000-8000-00000000000b', (select id from v where k = 'i'), 'Only for Texas') ->> 'note')::uuid;
select throws_ok($$ select public.raven_idea_set((select id from v where k = 'i'), 'queued', '1300') $$, '55000', null, 'f7 something was said since the read: read again first');
select ok(public.raven_ideas()::text ~ 'Only for Texas', 'f8 and it is there');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.idea_add_undo((select id from v where k = 'late')) $$, 'P0001', null, 'f9 no Undo once it was read');
select pg_temp.as_owner();
select public.raven_idea_set((select id from v where k = 'i'), 'question', null, null, 'And who can cancel it?');
insert into v select 'q1', id from public.idea_notes where asked like 'Can they move%';
select public.idea_add('f1238000-0000-4000-8000-00000000000a', (select id from v where k = 'i'), 'Any leader');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.idea_add_undo((select id from v where k = 'q1')) $$, 'P0001', null, 'f10 an old answer can’t be taken back after the next question');
select pg_temp.as_owner();
select public.raven_ideas();

-- g. built, live, not now
select lives_ok($$ select public.raven_idea_set((select id from v where k = 'i'), 'queued', 'P1300') $$, 'g1 queued');
select is(public.ideas_for('f1238000-0000-4000-8000-00000000000a') -> 0 ->> 'status', 'queued', 'g2 Being built');
select is(public.raven_ideas_live('1299', array[(select id from v where k = 'i')]) ->> 'live', '0', 'g3 another prompt can’t mark it live');
select throws_ok($$ select public.raven_ideas_live('1300', array[(select id from v where k = 'i')], 'https://evil.example') $$, '22023', null, 'g4 the button only opens the portal');
select is(public.raven_ideas_live('1300', array[(select id from v where k = 'i')], '/agent/team') ->> 'live', '1', 'g5 live');
select is(public.raven_ideas_live('1300', array[(select id from v where k = 'i')], '/agent/team') ->> 'live', '0', 'g6 once');
select is((select count(*)::int from public.notifications where type = 'idea_news' and title = 'Your idea is live' and link = '/agent/team'), 2, 'g7 everyone who wanted it hears, once');
select throws_ok($$ select public.raven_idea_set((select id from v where k = 'i'), 'not_now', null, 'Changed our mind about it') $$, '22023', null, 'g8 live is final');
select lives_ok($$ select public.raven_idea_set((select id from v where k = 'e'), 'not_now', null, 'Your group chat already does this well.') $$, 'g9 not now');
select is(public.ideas_for('f1238000-0000-4000-8000-00000000000e') -> 0 ->> 'say', 'Your group chat already does this well.', 'g10 with its reason');
select is((select short from public.ideas where id = (select id from v where k = 'i')), 'They pick from the open times.', 'g11 the words never changed');

-- h. nobody read it in 3 days: one note. A bug, and its Undo
insert into v select 'w', public.idea_save('f1238000-0000-4000-8000-00000000000a', '{"title":"Waits","short":"Waits."}');
select is(public.ideas_waiting(), 0, 'h1 not yet');
update public.ideas set created_at = now() - interval '4 days' where id = (select id from v where k = 'w');
select is(public.ideas_waiting(), 0, 'h1b an old idea with a fresh answer isn’t late');
update public.ideas set changed_at = now() - interval '4 days' where id = (select id from v where k = 'w');
select is(public.ideas_waiting(), 1, 'h2 one note');
select is(public.ideas_waiting(), 0, 'h3 and only one');
insert into v select 'b', public.idea_bug('f1238000-0000-4000-8000-00000000000a', 'Book the exam opens the wrong site', '/agent/team');
select is(jsonb_array_length(public.raven_ideas(false) -> 'bugs'), 1, 'h4 Raven reads the bug too');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.idea_bug_undo((select id from v where k = 'b')) $$, 'P0001', null, 'h5 not somebody else’s report');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.idea_bug_undo((select id from v where k = 'b')) $$, 'h6 Undo');

-- i. off again, or no longer a leader
select pg_temp.as_owner();
update public.athena_people set is_on = false where agent_id = 'f1238000-0000-4000-8000-00000000000a';
select is(public.ideas_for('f1238000-0000-4000-8000-00000000000a'), null, 'i1 Athena off: no ideas');
select is(public.idea_asker((select id from v where k = 'i')), 'f1238000-0000-4000-8000-00000000000b'::uuid, 'i2 a question goes to the next leader on it');
-- j. out loud: two ideas are two cards, the same one again replaces the first
insert into v select 'c1', public.athena_act('{"agent_id":"f1238000-0000-4000-8000-00000000000b","kind":"idea","payload":{"title":"One"}}');
insert into v select 'c2', public.athena_act('{"agent_id":"f1238000-0000-4000-8000-00000000000b","kind":"idea","payload":{"title":"Two"}}');
insert into v select 'c3', public.athena_act('{"agent_id":"f1238000-0000-4000-8000-00000000000b","kind":"idea","payload":{"title":"Two"}}');
select is((select string_agg(a.status, ',' order by v.k) from public.athena_actions a join v on v.id = a.id where v.k in ('c1', 'c2', 'c3')), 'waiting,stale,waiting', 'j1 two ideas out loud');
select pg_temp.as_user('f1238000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.athena_act('{}') $$, '42501', null, 'j2 still nobody’s to call');
-- k. a deleted account takes its exact words with it
select pg_temp.as_owner();
select public.account_delete('f1238000-0000-4000-8000-00000000000a');
select is((select count(*)::int from public.idea_people where agent_id = 'f1238000-0000-4000-8000-00000000000a' and words <> '[]'::jsonb) + (select count(*)::int from public.idea_notes where agent_id = 'f1238000-0000-4000-8000-00000000000a'), 0, 'k1 their words are gone');
select ok(exists (select 1 from public.ideas where id = (select id from v where k = 'i')), 'k2 the idea stays');
select * from finish();
rollback;
