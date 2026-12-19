begin;
create extension if not exists pgtap with schema extensions;
select plan(56);

-- P1210: Recruiting tab + every leader told + the WhatsApp team roster.
-- Lee owns Saint Imperial (house); Ross is a co-leader; Ben is a member. Oscar owns Rivera Agency. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1210000-0000-4000-8000-00000000000a'::uuid, 'p1210_lee@example.invalid', 'Lee Leader'),
               ('a1210000-0000-4000-8000-00000000000c'::uuid, 'p1210_ross@example.invalid', 'Ross Colead'),
               ('a1210000-0000-4000-8000-00000000000b'::uuid, 'p1210_ben@example.invalid', 'Ben Agent'),
               ('a1210000-0000-4000-8000-00000000000e'::uuid, 'p1210_oscar@example.invalid', 'Oscar Owner'),
               ('a1210000-0000-4000-8000-0000000000ad'::uuid, 'p1210_ada@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null
 where id::text like 'a1210000-%';
update public.profiles set role = 'admin' where id = 'a1210000-0000-4000-8000-0000000000ad';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_bot() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.bells(u uuid, t text) returns int language sql as $$
  select count(*)::int from public.notifications where profile_id = u and type = t
$$;

select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon, service_role;
create function pg_temp.app(k text) returns uuid language sql as $$ select (v #>> '{}')::uuid from r where r.k = 'id:' || $1 $$;

insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1210000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1210000-0000-4000-8000-00000000000a', 'a1210000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '2 years'),
  ('b1210000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1210000-0000-4000-8000-00000000000e', 'a1210000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
-- the replayed database may already hold another house team; make ours the one everything picks
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1210000-0000-4000-8000-000000000001';
select public.agent_team_put('a1210000-0000-4000-8000-00000000000a', 'b1210000-0000-4000-8000-000000000001', 'leader', 'a1210000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1210000-0000-4000-8000-00000000000c', 'b1210000-0000-4000-8000-000000000001', 'admin', 'a1210000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1210000-0000-4000-8000-00000000000b', 'b1210000-0000-4000-8000-000000000001', 'admin', 'a1210000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1210000-0000-4000-8000-00000000000e', 'b1210000-0000-4000-8000-000000000002', 'leader', 'a1210000-0000-4000-8000-00000000000e');
-- Lee makes Ross a Team Leader (P1187).
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000a');
select public.team_leader_set('a1210000-0000-4000-8000-00000000000c', true);
select pg_temp.as_owner();

-- ── a. who can do what ─────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_anon();
select throws_ok($$ select public.team_recruits() $$, '42501', null, 'a1 signed out: no Recruiting');
select throws_ok($$ select public.team_application_add('A', 'B', 'a@b.co', '+15125550100', 'TX', true, 'new') $$, '42501', null, 'a2 signed out: can''t add an application directly');
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_recruits() $$, '42501', null, 'a3 a member (not a leader) can''t see Recruiting');
select throws_ok($$ select public.team_wa_roster() $$, '42501', null, 'a4 nor the WhatsApp roster');
select throws_ok($$ select * from public.team_application_log $$, '42501', null, 'a5 nobody reads the log table directly');
select throws_ok($$ select public.team_bot_recruits_take() $$, '42501', null, 'a6 only the bot takes the Discord queue');
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000e');
select throws_ok($$ select public.team_recruits() $$, '42501', null, 'a7 an agency owner (not our house team) can''t see Recruiting');

-- ── b. an application from the site: path + ad source; every leader told once ──────────────────────────────────────
select pg_temp.as_bot();
insert into r select 'b1', public.team_application_add('maria', 'lopez', 'Maria@Example.com', '+15125550101', 'tx', false, 'new', 'Hi',
  '/get-licensed?utm_source=facebook', 'getting_licensed',
  '{"source":"facebook","medium":"paid","campaign":"dec-recruit","content":"vid1","landing":"/get-licensed","evil":"x","term":5}');
select is((select v->>'ok' from r where k = 'b1'), 'true', 'b1 saved');
select pg_temp.as_owner();
select is((select path from public.team_applications where email = 'maria@example.com'), 'getting_licensed', 'b2 path stored');
select is((select utm from public.team_applications where email = 'maria@example.com'),
          '{"source":"facebook","medium":"paid","campaign":"dec-recruit","content":"vid1","landing":"/get-licensed"}'::jsonb, 'b3 only the ad keys kept (strings only)');
select is((select stage from public.team_applications where email = 'maria@example.com'), 'new', 'b4 starts New');
insert into r select 'id:maria', to_jsonb(id) from public.team_applications where email = 'maria@example.com';
select is(pg_temp.bells('a1210000-0000-4000-8000-00000000000a', 'team_application'), 1, 'b5 the owner leader is told');
select is(pg_temp.bells('a1210000-0000-4000-8000-00000000000c', 'team_application'), 1, 'b6 the co-leader is told too');
select is(pg_temp.bells('a1210000-0000-4000-8000-00000000000b', 'team_application'), 0, 'b7 a member is not');
select is(pg_temp.bells('a1210000-0000-4000-8000-0000000000ad', 'team_application_admin'), 1, 'b8 the admin gets his own alert');
select is((select link from public.notifications where profile_id = 'a1210000-0000-4000-8000-00000000000c' and type = 'team_application'),
          '/agent/team?tab=recruiting', 'b9 the alert opens the Recruiting tab');
select ok((select detail from public.notifications where profile_id = 'a1210000-0000-4000-8000-00000000000c' and type = 'team_application') like '%getting licensed% from facebook.',
          'b10 the alert says the path and the ad source');
select pg_temp.as_bot();
insert into r select 'b11', public.team_application_add('Maria', 'Lopez', 'maria@example.com', '+15125550101', 'TX', false, 'new');
select pg_temp.as_owner();
select is((select v->>'again' from r where k = 'b11'), 'true', 'b11 the same email while open: thanks again');
select is(pg_temp.bells('a1210000-0000-4000-8000-00000000000c', 'team_application'), 1, 'b12 and nobody is told twice');
-- the old team-apply call (9 named arguments) still works; "Team builder" note → path team
select pg_temp.as_bot();
select lives_ok($$ select public.team_application_add(p_first => 'Tom', p_last => 'Team', p_email => 'tom@example.com', p_phone => '+15125550102',
  p_state => 'FL', p_licensed => true, p_years => '3-5', p_note => 'Team builder: leads a team', p_source => '/leaders') $$, 'b13 the old 9-argument call still works');
select pg_temp.as_owner();
select is((select path from public.team_applications where email = 'tom@example.com'), 'team', 'b14 a Team builder note → path team');

-- ── c. the Discord queue (#leaders-chat): each new application once, no phone / email ───────────────────────────────
select pg_temp.as_bot();
insert into r select 'c1', public.team_bot_recruits_take();
select is((select jsonb_array_length(v) from r where k = 'c1'), 2, 'c1 both new applications come out');
select is((select x->>'source' from r, jsonb_array_elements(v) x where k = 'c1' and x->>'name' = 'Maria Lopez'), 'facebook', 'c2 with the ad source');
select ok((select not (v->0 ? 'phone') and not (v->0 ? 'email') from r where k = 'c1'), 'c3 no phone or email for Discord');
select is(jsonb_array_length(public.team_bot_recruits_take()), 0, 'c4 taken once');
select public.team_bot_recruits_back(array[(select (v->0->>'id')::uuid from r where k = 'c1')]);
select is(jsonb_array_length(public.team_bot_recruits_take()), 1, 'c5 given back (Discord failed) → comes out again');

-- ── d. two leaders both see and work it; every change logged ───────────────────────────────────────────────────────
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000c');
insert into r select 'd1', public.team_recruits();
select is((select jsonb_array_length(v->'apps') from r where k = 'd1'), 2, 'd1 the co-leader sees both applications');
select is((select jsonb_array_length(v->'leaders') from r where k = 'd1'), 2, 'd2 both leaders listed for "who''s handling it"');
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000a');
select is((select jsonb_array_length(public.team_recruits()->'apps')), 2, 'd3 the owner sees the same');
select pg_temp.as_user('a1210000-0000-4000-8000-0000000000ad');
select is((select jsonb_array_length(public.team_recruits()->'apps')), 2, 'd4 an admin sees them');
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000c');
select lives_ok($$ select public.team_recruit_update(pg_temp.app('maria'), 'contacted', 'Left a voicemail') $$,
                'd5 Ross moves Maria to Contacted with a note');
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000a');
insert into r select 'd6', public.team_recruits()->'apps';
select is((select a->>'stage' from r, jsonb_array_elements(v) a where k = 'd6' and a->>'email' = 'maria@example.com'), 'contacted', 'd6 Lee sees the new stage');
select is((select jsonb_array_length(a->'log') from r, jsonb_array_elements(v) a where k = 'd6' and a->>'email' = 'maria@example.com'), 2, 'd7 two log lines: stage + note');
select is((select a->'log'->1->>'by' from r, jsonb_array_elements(v) a where k = 'd6' and a->>'email' = 'maria@example.com'), 'Ross Colead', 'd8 the log says who');
select lives_ok($$ select public.team_recruit_update(pg_temp.app('maria'), p_assign => 'a1210000-0000-4000-8000-00000000000c') $$,
                'd9 Lee hands Maria to Ross');
select pg_temp.as_owner();
select is((select assigned_to from public.team_applications where email = 'maria@example.com'), 'a1210000-0000-4000-8000-00000000000c'::uuid, 'd10 Ross is handling it');
select is((select count(*)::int from public.notifications where profile_id = 'a1210000-0000-4000-8000-00000000000c' and title like 'Lee Leader gave you an applicant%'),
          1, 'd11 Ross is told he has her');
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.team_recruit_update(pg_temp.app('maria'), p_assign => 'a1210000-0000-4000-8000-00000000000b') $$,
                 'P0001', 'Only a Team Leader can handle it', 'd12 only a leader can be handling it');
select throws_ok($$ select public.team_recruit_update(pg_temp.app('maria'), 'hired') $$,
                 'P0001', 'Pick a stage', 'd13 no made-up stage');
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_recruit_update(pg_temp.app('maria'), 'interview') $$,
                 '42501', null, 'd14 a member can''t change it');
-- Not a fit closes it (out of the admin's open list); back to Interview opens it again.
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000a');
select public.team_recruit_update(pg_temp.app('maria'), 'not_fit');
select pg_temp.as_owner();
select is((select status || '/' || stage from public.team_applications where email = 'maria@example.com'), 'declined/not_fit', 'd15 Not a fit closes it');
select is((select count(*)::int from public.team_application_log g join public.team_applications a on a.id = g.application_id
            where a.email = 'maria@example.com' and g.to_stage = 'not_fit'), 1, 'd16 logged once (no double from the trigger)');
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000a');
select public.team_recruit_update(pg_temp.app('maria'), 'interview');
select pg_temp.as_owner();
select is((select status || '/' || stage from public.team_applications where email = 'maria@example.com'), 'pending/interview', 'd17 back to Interview opens it again');
-- An admin's Decline (send-agent-invite) also lands as Not a fit, logged.
update public.team_applications set status = 'declined', decided_by = 'a1210000-0000-4000-8000-0000000000ad', decided_at = now() where email = 'tom@example.com';
select is((select stage from public.team_applications where email = 'tom@example.com'), 'not_fit', 'd18 an admin''s Decline → Not a fit');
select is((select by_name from public.team_application_log g join public.team_applications a on a.id = g.application_id where a.email = 'tom@example.com'),
          'Ada Admin', 'd19 logged with who');

-- ── e. the WhatsApp roster: every number, account or not, deals or not ─────────────────────────────────────────────
select pg_temp.as_bot();
select public.team_win_sync(null, 'M1', '+15125550901', 'Izzy 🔥', now() - interval '10 minutes', '[{"carrier":"Americo","ap":1200}]');
select public.team_win_sync(null, 'M2', '+15125550902', 'Ross WA', now() - interval '20 minutes', '[{"carrier":"Aetna","ap":2400}]');
select public.team_win_sync(null, 'M3', '+15125550902', 'Ross WA', now() - interval '40 days', '[{"carrier":"Aetna","ap":600}]');
select pg_temp.as_owner();
-- a number that only filled in /name (no deal yet)
insert into public.team_wa_senders (team_id, sender_key, real_name, named_via, first_at, last_at)
values ('b1210000-0000-4000-8000-000000000001', '+15125550903', 'Quinn Named', 'self', now(), now());
update public.team_wa_senders set real_name = 'Ross Colead', named_via = 'self' where sender_key = '+15125550902';
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000c');
insert into r select 'e1', public.team_wa_roster();
select is((select jsonb_array_length(v) from r where k = 'e1'), 3, 'e1 all three numbers listed (one with no deals)');
select is((select v->0->>'name' from r where k = 'e1'), 'Izzy 🔥', 'e2 no name yet → first, by WhatsApp name');
select is((select (v->0->>'named')::boolean from r where k = 'e1'), false, 'e3 flagged as needing a name');
select is((select (x->'today'->>'ap')::numeric from r, jsonb_array_elements(v) x where k = 'e1' and x->>'sender_key' = '+15125550902'), 2400::numeric, 'e4 today''s AP');
select is((select (x->'all'->>'deals')::int from r, jsonb_array_elements(v) x where k = 'e1' and x->>'sender_key' = '+15125550902'), 2, 'e5 all-time deals');
select is((select (x->'month'->>'deals')::int from r, jsonb_array_elements(v) x where k = 'e1' and x->>'sender_key' = '+15125550903'), 0, 'e6 the /name-only number shows with 0 deals');
select is((select x->'match'->>'name' from r, jsonb_array_elements(v) x where k = 'e1' and x->>'sender_key' = '+15125550902'), 'Ross Colead', 'e7 same name as an agent on the team → suggested link');
-- Ross verifies that cell on his profile → the number is him (no duplicate person), suggestion gone.
select pg_temp.as_owner();
update public.profiles set phone = '+15125550902' where id = 'a1210000-0000-4000-8000-00000000000c';
select pg_temp.as_user('a1210000-0000-4000-8000-00000000000a');
insert into r select 'e8', public.team_wa_roster();
select is((select x->>'agent' from r, jsonb_array_elements(v) x where k = 'e8' and x->>'sender_key' = '+15125550902'), 'Ross Colead', 'e8 linked by phone automatically');
select ok((select x->'match' = 'null'::jsonb from r, jsonb_array_elements(v) x where k = 'e8' and x->>'sender_key' = '+15125550902'), 'e9 no suggestion once linked');
-- A leader fills Izzy's name → relabels everywhere (roster + Discord board)
select public.team_wa_name('+15125550901', 'Isaiah Stone');
select is((select x->>'name' from jsonb_array_elements(public.team_wa_roster()) x where x->>'sender_key' = '+15125550901'), 'Isaiah Stone', 'e10 name fill → relabeled');
select pg_temp.as_bot();
select is((select b->>'name' from jsonb_array_elements(public.team_board(null)->'today') b where (b->>'ap')::numeric = 1200), 'Isaiah S.', 'e11 the Discord board relabels too');

select * from finish();
rollback;
