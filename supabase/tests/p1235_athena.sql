-- p1235_athena — pgTAP checks for the P1235 migration: Athena for every agent. Off until turned on, each person sees and
-- settles only their own, a card runs once, the cap stops paid messages, reminders go out once, nobody writes her words.
-- RUN: node scripts/run-sql-tests.mjs supabase/tests/p1235_athena.sql   (local PGlite only, rolled back)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', 'p1235_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', 'Test ' || u.n), now(), now()
  from (values ('f1235000-0000-4000-8000-00000000000a'::uuid, 'agent_a'), ('f1235000-0000-4000-8000-00000000000b'::uuid, 'agent_b'), ('f1235000-0000-4000-8000-00000000000d'::uuid, 'admin_z')) as u(id, n);
update public.profiles set is_active = true, timezone = 'America/Chicago' where id::text like 'f1235000%';
update public.profiles set role = 'admin' where id = 'f1235000-0000-4000-8000-00000000000d';
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$ begin perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claims', jsonb_build_object('sub', p, 'role', 'authenticated')::text, true); end $$;
create or replace function pg_temp.as_owner() returns void language plpgsql as $$ begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;
create temp table v (k text primary key, id uuid); grant all on v to public;

-- a. off until an admin turns her on
select pg_temp.as_user('f1235000-0000-4000-8000-00000000000a');
select is(public.athena_home() ->> 'on', 'false', 'a1 off by default');
select throws_ok($$ select public.athena_say('hi') $$, '42501', null, 'a2 no message while she is off');
select throws_ok($$ select public.athena_set('f1235000-0000-4000-8000-00000000000a', '{"on":true}') $$, '42501', null, 'a3 an agent can’t turn her on');
select pg_temp.as_user('f1235000-0000-4000-8000-00000000000d');
select lives_ok($$ select public.athena_set('f1235000-0000-4000-8000-00000000000a', '{"on":true}') $$, 'a4 an admin can');
select lives_ok($$ select public.athena_set('f1235000-0000-4000-8000-00000000000b', '{"on":true}') $$, 'a5 and for a second agent');
select throws_ok($$ select public.athena_set('f1235000-0000-4000-8000-00000000000d', '{"on":true}') $$, 'P0001', null, 'a6 agents only');

-- b. nobody touches the tables or her side
select pg_temp.as_user('f1235000-0000-4000-8000-00000000000a');
select is(public.athena_home() ->> 'on', 'true', 'b1 on');
select throws_ok($$ select * from public.athena_messages $$, '42501', null, 'b2 no direct read');
select throws_ok($$ select public.athena_post('{"agent_id":"f1235000-0000-4000-8000-00000000000a","text":"x"}') $$, '42501', null, 'b3 can’t write her words');
select throws_ok($$ select public.athena_act('{}') $$, '42501', null, 'b4 can’t make a card');
select throws_ok($$ select public.athena_claim('f1235000-0000-4000-8000-00000000000a', gen_random_uuid()) $$, '42501', null, 'b5 can’t claim a card');
select throws_ok($$ select public.athena_remind() $$, '42501', null, 'b6 can’t run reminders');

-- c. each person their own
insert into v select 'm', (public.athena_say('note on denise', 'America/Denver') ->> 'id')::uuid;
select is(jsonb_array_length(public.athena_home() -> 'messages'), 1, 'c1 A sees the message');
select pg_temp.as_user('f1235000-0000-4000-8000-00000000000b');
select is(jsonb_array_length(public.athena_home() -> 'messages'), 0, 'c2 B sees nothing of A');
select pg_temp.as_owner();
insert into v select 'card', public.athena_act(jsonb_build_object('agent_id', 'f1235000-0000-4000-8000-00000000000a', 'message_id', (select id from v where k = 'm'), 'kind', 'book_lead', 'who', 'Lena Fox', 'words', 'booked'));
select throws_ok($$ select public.athena_claim('f1235000-0000-4000-8000-00000000000b', (select id from v where k = 'card')) $$, 'P0001', null, 'c3 B can’t tap A’s card');
select is(public.athena_claim('f1235000-0000-4000-8000-00000000000a', (select id from v where k = 'card')) ->> 'status', 'running', 'c4 A can');
select throws_ok($$ select public.athena_claim('f1235000-0000-4000-8000-00000000000a', (select id from v where k = 'card')) $$, 'P0001', null, 'c5 once: the second tap finds nothing');
select public.athena_settle('f1235000-0000-4000-8000-00000000000a', (select id from v where k = 'card'), 'done');
select throws_ok($$ select public.athena_claim('f1235000-0000-4000-8000-00000000000a', (select id from v where k = 'card'), true) $$, 'P0001', null, 'c6 no Undo on something that can’t be undone');
insert into v select 'old', public.athena_act('{"agent_id":"f1235000-0000-4000-8000-00000000000a","kind":"book_lead"}');
update public.athena_actions set at = now() - interval '2 hours' where id = (select id from v where k = 'old');
select throws_like($$ select public.athena_claim('f1235000-0000-4000-8000-00000000000a', (select id from v where k = 'old')) $$, '%card is old%', 'c7 an old card is refused');

-- d. the cap, and what still works past it
select public.athena_post('{"agent_id":"f1235000-0000-4000-8000-00000000000a","usage":{"model":"m","micros":5000000}}');
select pg_temp.as_user('f1235000-0000-4000-8000-00000000000a');
select throws_like($$ select public.athena_say('hi') $$, '%limit for this month%', 'd1 capped at $5');
select is(public.athena_home() ->> 'capped', 'true', 'd2 the chat knows');
insert into v select 't', (public.athena_todo_add('Call Denise', to_char(now() at time zone 'America/Denver' + interval '2 minutes', 'YYYY-MM-DD"T"HH24:MI'), true) ->> 'id')::uuid;
select is(jsonb_array_length(public.athena_home() -> 'todos'), 1, 'd3 to-dos still work');
select throws_ok($$ select public.athena_todo_add('Late', '2020-01-01', true) $$, 'P0001', null, 'd4 no reminder in the past');
select throws_ok($$ select public.athena_todo_add('Bad', '2027-02-31', true) $$, 'P0001', null, 'd5 no made-up date');
select pg_temp.as_user('f1235000-0000-4000-8000-00000000000b');
select lives_ok($$ select public.athena_say('hi') $$, 'd6 B isn’t capped by A');
select throws_ok($$ select public.athena_todo_done((select id from v where k = 't'), true) $$, 'P0001', null, 'd7 B can’t tick A’s to-do');
select is(public.athena_todo_drop((select id from v where k = 't')) ->> 'ok', 'false', 'd8 or drop it');

-- e. reminders go out once
select pg_temp.as_owner();
update public.athena_todos set remind_at = now() - interval '1 minute' where id = (select id from v where k = 't');
select is(public.athena_remind(), 1, 'e1 due: sent');
select is(public.athena_remind(), 0, 'e2 not twice');
select is((select count(*)::int from public.notifications where type = 'athena_todo'), 1, 'e3 in the bell');

-- f. notes: Undo takes back that note only, and Activity shows one line
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id)
values ('f1235000-0000-4000-8000-0000000000a1', 'Denise Carter', 'Denise Carter', '+12145551235', 'TX', 'mortgage_protection', 'meta', 'f1235000-0000-4000-8000-00000000000a');
insert into public.policies (id, agent_id, client_first_name, client_last_name, notes) values ('f1235000-0000-4000-8000-0000000000c1', 'f1235000-0000-4000-8000-00000000000a', 'Gloria', 'Santos', 'Old note');
select pg_temp.as_user('f1235000-0000-4000-8000-00000000000a');
insert into v select 'n1', public.add_inbound_note('f1235000-0000-4000-8000-0000000000a1', 'Mine by hand');
insert into v select 'n2', public.add_inbound_note('f1235000-0000-4000-8000-0000000000a1', 'Wants the price');
select public.agent_add_client_note('f1235000-0000-4000-8000-0000000000c1', 'Call after 5');
select pg_temp.as_owner();
insert into v select 'an', public.athena_act(jsonb_build_object('agent_id', 'f1235000-0000-4000-8000-00000000000a', 'status', 'done', 'kind', 'note', 'who', 'Denise Carter', 'words', 'Note added', 'lead_id', 'f1235000-0000-4000-8000-0000000000a1', 'undo', jsonb_build_object('event', (select id from v where k = 'n2'))));
select is((select string_agg(kind || '|' || what, ',') from public.activity_log where lead_id = 'f1235000-0000-4000-8000-0000000000a1' and kind in ('athena', 'note')), 'athena|Note added', 'f1 one line in Activity');
select public.athena_claim('f1235000-0000-4000-8000-00000000000a', (select id from v where k = 'an'), true);
select lives_ok($$ select public.athena_unnote('f1235000-0000-4000-8000-00000000000a', jsonb_build_object('event', (select id from v where k = 'n2'))) $$, 'f2 undone');
select public.athena_settle('f1235000-0000-4000-8000-00000000000a', (select id from v where k = 'an'), 'undone');
select is((select count(*)::int from public.inbound_events where id in (select id from v where k in ('n1', 'n2'))), 1, 'f3 the other note stays');
select is((select meta ->> 'undone' from public.activity_log where ref = 'athena:' || (select id from v where k = 'an')), 'true', 'f4 Activity says Undone');
select throws_ok($$ select public.athena_unnote('f1235000-0000-4000-8000-00000000000b', jsonb_build_object('event', (select id from v where k = 'n1'))) $$, 'P0001', null, 'f5 not someone else’s note');
select lives_ok($$ select public.athena_unnote('f1235000-0000-4000-8000-00000000000a', jsonb_build_object('policy', 'f1235000-0000-4000-8000-0000000000c1', 'line', (select split_part(notes, E'\n', 2) from public.policies where id = 'f1235000-0000-4000-8000-0000000000c1'))) $$, 'f6 a client note too');
select is((select notes from public.policies where id = 'f1235000-0000-4000-8000-0000000000c1'), 'Old note', 'f7 exactly back');

-- g. what she reads is only theirs, and a live call is the same person with a short list
select pg_temp.as_user('f1235000-0000-4000-8000-00000000000a');
select is(jsonb_array_length(public.athena_facts() -> 'leads') || '/' || jsonb_array_length(public.athena_facts() -> 'clients'), '1/1', 'g1 A reads A’s lead and client');
select pg_temp.as_user('f1235000-0000-4000-8000-00000000000b');
select is(jsonb_array_length(public.athena_facts() -> 'leads') || '/' || jsonb_array_length(public.athena_facts() -> 'clients') || '/' || jsonb_array_length(public.athena_facts() -> 'events'), '0/0/0', 'g2 B reads none of it');
select throws_ok($$ select public.athena_call_as(gen_random_uuid(), 'athena_facts') $$, '42501', null, 'g3 nobody runs a call by hand');
select pg_temp.as_owner();
select throws_ok($$ select public.athena_call_open('f1235000-0000-4000-8000-00000000000b', '{}') $$, 'P0001', null, 'g4 no talking until it is switched on');
update public.athena_people set voice_ok = true, voice_on = true;
insert into v select 'call', (public.athena_call_open('f1235000-0000-4000-8000-00000000000b', '{}') ->> 'id')::uuid;
select is(public.athena_call_as((select id from v where k = 'call'), 'athena_facts') ->> 'name', 'Test agent_b', 'g5 the call is B');
select throws_ok($$ select public.athena_call_as((select id from v where k = 'call'), 'add_inbound_note', '{"p_lead":"f1235000-0000-4000-8000-0000000000a1","p_note":"x"}') $$, '42501', null, 'g6 B’s call can’t write on A’s lead');
select throws_ok($$ select public.athena_call_as((select id from v where k = 'call'), 'lead_mark_sold') $$, '42501', null, 'g7 a result needs a tap');
select throws_like($$ select public.athena_call_open('f1235000-0000-4000-8000-00000000000a', '{}') $$, '%limit for this month%', 'g8 capped people can’t talk either');
select public.athena_call_done((select id from v where k = 'call'), '{"micros":100000,"secs":60}'), public.athena_call_done((select id from v where k = 'call'), '{"micros":100000}');
select is(public.athena_spent('f1235000-0000-4000-8000-00000000000b'), 100000::bigint, 'g9 the price is counted once');
select throws_ok($$ select public.athena_call_as((select id from v where k = 'call'), 'athena_facts') $$, 'P0001', null, 'g10 over is over');
select * from finish();
rollback;
