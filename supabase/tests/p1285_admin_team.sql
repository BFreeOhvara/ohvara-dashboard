-- p1285_admin_team — an admin sees and can do what our own team's leaders can (410_p1285_admin_team), and What's new reads the real switches.
-- RUN: `npm run test:sql -- supabase/tests/p1285_admin_team.sql` (PGlite, in memory). Never against live.
begin;
update public.app_settings set same_for_all = false, delete_stops_charges = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();

-- Lee owns Saint Imperial, Ross co-leads, Ben is on it, Cara only has a row on the list. Tess owns the test team. Oscar owns Rivera Agency.
-- Ada is an admin on another clock, Ina an admin whose access is off, Vera is a VA.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1285000-0000-4000-8000-00000000000a'::uuid, 'p1285_lee@example.invalid', 'Lee Leader'), ('a1285000-0000-4000-8000-00000000000c'::uuid, 'p1285_ross@example.invalid', 'Ross Colead'),
               ('a1285000-0000-4000-8000-00000000000b'::uuid, 'p1285_ben@example.invalid', 'Ben Agent'), ('a1285000-0000-4000-8000-00000000000f'::uuid, 'p1285_tess@example.invalid', 'Tess Tester'),
               ('a1285000-0000-4000-8000-00000000000e'::uuid, 'p1285_oscar@example.invalid', 'Oscar Owner'), ('a1285000-0000-4000-8000-0000000000ad'::uuid, 'p1285_ada@example.invalid', 'Ada Admin'),
               ('a1285000-0000-4000-8000-0000000000a1'::uuid, 'p1285_ina@example.invalid', 'Ina Inactive'), ('a1285000-0000-4000-8000-0000000000fa'::uuid, 'p1285_vera@example.invalid', 'Vera Va')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/New_York', billing_status = 'none' where id::text like 'a1285000-%';
update public.profiles set role = 'admin', timezone = 'Pacific/Honolulu' where id = 'a1285000-0000-4000-8000-0000000000ad';
update public.profiles set role = 'admin', is_active = false where id = 'a1285000-0000-4000-8000-0000000000a1';
update public.profiles set role = 'fulfillment' where id = 'a1285000-0000-4000-8000-0000000000fa';
create function pg_temp.be(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', 'a1285000-0000-4000-8000-0000000000' || p, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true) $$;
create function pg_temp.own() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
update public.agent_teams set active = false;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, is_test, created_at) values
  ('b1285000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1285000-0000-4000-8000-00000000000a', 'a1285000-0000-4000-8000-00000000000a', 'house', 'active', true, false, now() - interval '1 year'),
  ('b1285000-0000-4000-8000-000000000002', 'CC Test Agency', 'a1285000-0000-4000-8000-00000000000f', 'a1285000-0000-4000-8000-00000000000f', 'house', 'active', true, true, now() - interval '2 years'),
  ('b1285000-0000-4000-8000-000000000003', 'Rivera Agency', 'a1285000-0000-4000-8000-00000000000e', 'a1285000-0000-4000-8000-00000000000e', 'agency', 'active', true, false, now());
select public.agent_team_put('a1285000-0000-4000-8000-00000000000a', 'b1285000-0000-4000-8000-000000000001', 'leader', 'a1285000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1285000-0000-4000-8000-00000000000c', 'b1285000-0000-4000-8000-000000000001', 'admin', 'a1285000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1285000-0000-4000-8000-00000000000b', 'b1285000-0000-4000-8000-000000000001', 'admin', 'a1285000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1285000-0000-4000-8000-00000000000f', 'b1285000-0000-4000-8000-000000000002', 'leader', 'a1285000-0000-4000-8000-00000000000f');
select public.agent_team_put('a1285000-0000-4000-8000-00000000000e', 'b1285000-0000-4000-8000-000000000003', 'leader', 'a1285000-0000-4000-8000-00000000000e');
update public.agent_team_members set role = 'leader' where agent_id = 'a1285000-0000-4000-8000-00000000000c';
insert into public.team_people (id, team_id, agent_id, name, step) values
  ('c1285000-0000-4000-8000-000000000001', 'b1285000-0000-4000-8000-000000000001', 'a1285000-0000-4000-8000-00000000000b', 'Ben Agent', 'selling'),
  ('c1285000-0000-4000-8000-000000000002', 'b1285000-0000-4000-8000-000000000001', null, 'Cara New', 'exam'),
  ('c1285000-0000-4000-8000-000000000003', 'b1285000-0000-4000-8000-000000000002', null, 'Not Ours', 'exam');
insert into public.team_wa_senders (team_id, sender_key, wa_name) values ('b1285000-0000-4000-8000-000000000001', '+15125550301', 'benny'), ('b1285000-0000-4000-8000-000000000002', '+15125550302', 'other');
insert into public.team_wins (team_id, source_msg_id, sender_key, sender_name, ap, carrier, posted_at) values
  ('b1285000-0000-4000-8000-000000000001', 'p1285-w1', '+15125550301', 'benny', 1200, 'Aetna', now()),
  ('b1285000-0000-4000-8000-000000000002', 'p1285-w2', '+15125550302', 'other', 999, 'Aetna', now());
create temp table v (k text primary key, j jsonb);
grant all on v to public;
create function pg_temp.keep(p text, j jsonb) returns void language sql as $$ insert into v values ($1, $2) on conflict (k) do update set j = excluded.j $$;
create function pg_temp.g(p text) returns jsonb language sql as $$ select j from v where k = $1 $$;
create function pg_temp.q(s text) returns text language plpgsql security definer as $$ declare r text; begin execute s into r; return r; end $$;

-- a. which team somebody runs
select is(public.team_run_by('a1285000-0000-4000-8000-00000000000a'), 'b1285000-0000-4000-8000-000000000001'::uuid, 'a1 the owner: their team');
select is(public.team_run_by('a1285000-0000-4000-8000-00000000000c'), 'b1285000-0000-4000-8000-000000000001'::uuid, 'a2 a co-leader: their team');
select is(public.team_run_by('a1285000-0000-4000-8000-00000000000f'), 'b1285000-0000-4000-8000-000000000002'::uuid, 'a3 the test team''s owner: the test team');
select is(public.team_run_by('a1285000-0000-4000-8000-00000000000e'), 'b1285000-0000-4000-8000-000000000003'::uuid, 'a4 an agency owner: their agency');
select is(public.team_run_by('a1285000-0000-4000-8000-0000000000ad'), 'b1285000-0000-4000-8000-000000000001'::uuid, 'a5 an admin: ours, not the test team and not an agency');
select is(public.team_run_by('a1285000-0000-4000-8000-00000000000b'), null, 'a6 an agent: none');
select is(public.team_run_by('a1285000-0000-4000-8000-0000000000fa'), null, 'a7 a VA: none');
select is(public.team_run_by('a1285000-0000-4000-8000-0000000000a1'), null, 'a8 an admin whose access is off: none');
select is(public.agent_team_led_by('a1285000-0000-4000-8000-0000000000ad'), null, 'a9 an admin still leads no team (sign-ups and news ask that)');
select is(has_function_privilege('authenticated', 'public.team_run_by(uuid)', 'execute') or has_function_privilege('authenticated', 'public.team_ask_scope()', 'execute')
       or has_function_privilege('authenticated', 'public.whats_new_day(timestamptz, text)', 'execute'), false, 'a10 nobody asks the helpers straight');

-- b. the same page, the same numbers
create function pg_temp.page(p text) returns jsonb language plpgsql as $$
declare j jsonb; begin
  perform pg_temp.be(p); j := public.team_page(); perform pg_temp.own();
  return (j - 'owner') || jsonb_build_object('agents', (select jsonb_agg(a - 'you' order by a ->> 'name') from jsonb_array_elements(j -> 'agents') a)); end $$;
select is(pg_temp.page('ad'), pg_temp.page('0a'), 'b1 the page: word for word what the owner gets, on the owner''s clock');
select is(pg_temp.page('ad') ->> 'tz', 'America/New_York', 'b2 their day, not the admin''s own');
select is(pg_temp.page('ad') #>> '{team,name}', 'Saint Imperial', 'b3 ours');
select is(jsonb_array_length(pg_temp.page('ad') -> 'agents'), 3, 'b4 everyone on it');
select ok(pg_temp.page('ad')::text not like '%Tess%' and pg_temp.page('ad')::text not like '%Oscar%' and pg_temp.page('ad')::text not like '%p1285-w2%', 'b5 nobody else''s team');
select pg_temp.be('0a'); select pg_temp.keep('live-lee', public.team_live());
select pg_temp.be('ad'); select pg_temp.keep('live-ada', public.team_live());
select is(pg_temp.g('live-ada'), pg_temp.g('live-lee'), 'b6 who''s on: the same');
select is(public.team_page() -> 'owner', 'false'::jsonb, 'b7 an admin doesn''t own it');
select pg_temp.own();
update public.retention_teams set is_on = false;
insert into public.retention_teams (team_id, is_on) values ('b1285000-0000-4000-8000-000000000002', true) on conflict (team_id) do update set is_on = true;
select pg_temp.be('ad'); select is(public.retention_on(), null, 'b8 Retention: off for ours = no tab, even while the test team has it');
select pg_temp.be('0a'); select is(public.retention_on(), null, 'b9 the same for the owner');
select pg_temp.own();
insert into public.retention_teams (team_id, is_on) values ('b1285000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set is_on = true;
select pg_temp.be('ad'); select is(public.retention_on(), 'team', 'b10 on for ours = the tab');
select pg_temp.keep('ret-ada', public.retention_team());
select pg_temp.be('0a'); select is(public.retention_on(), 'team', 'b11 and for the owner');
select pg_temp.keep('ret-lee', public.retention_team());
select is(pg_temp.g('ret-ada') - 'next' - 'me', pg_temp.g('ret-lee') - 'next' - 'me', 'b12 the same Retention numbers (the admin also sees what''s next to set up)');
select pg_temp.be('0b'); select ok(public.retention_on() is distinct from 'team', 'b13 an agent never gets the team''s');

-- c. everyone else is still refused, in the same words
create function pg_temp.no(p text, q text) returns text language plpgsql as $$
declare w text := 'let in'; begin
  perform pg_temp.be(p);
  begin execute q; exception when others then w := sqlstate || ' ' || sqlerrm; end;
  perform pg_temp.own(); return w; end $$;
create temp table acts (n int, q text, says text);
insert into acts values
  (1, 'select public.team_page()', '42501 Team leaders only'), (2, 'select public.team_live()', '42501 Team leaders only'), (3, 'select public.team_live_calls()', '42501 Team leaders only'),
  (4, $q$select public.team_leader_set('a1285000-0000-4000-8000-00000000000b', true)$q$, '42501 Team Leaders only'), (5, $q$select public.team_remove_member('a1285000-0000-4000-8000-00000000000c')$q$, '42501 Team owners only'),
  (6, 'select public.team_invites()', '42501 Team leaders only'), (7, $q$select public.team_invite_cancel('d1285000-0000-4000-8000-000000000001')$q$, '42501 Team leaders only'),
  (8, 'select public.team_join_link()', '42501 Team Leaders only'), (9, 'select public.team_join_link_set(false)', '42501 Team Leaders only'), (10, 'select public.team_join_link_new()', '42501 Team Leaders only'),
  (11, $q$select public.team_wa_link('+15125550301', null)$q$, '42501 Team leaders only'), (12, $q$select public.team_wa_name('+15125550301', 'Someone Else')$q$, '42501 Team leaders only'),
  (13, $q$select public.team_ai_answer('x', 'x', null, '[]')$q$, '42501 Team Leaders only'), (14, $q$select public.team_ai_unsure('x', '2026-12-30')$q$, '42501 Team Leaders only'),
  (15, $q$select public.team_ai_undo('d1285000-0000-4000-8000-000000000001')$q$, '42501 Team Leaders only'), (16, $q$select public.team_ai_confirm('d1285000-0000-4000-8000-000000000001', true)$q$, '42501 Team Leaders only'),
  (17, $q$select public.team_ai_propose(null, 'x', 'change', null, '{}', 'x')$q$, '42501 Team Leaders only'), (18, $q$select public.team_tracker_ask_undo('x')$q$, '42501 Team Leaders only'),
  (19, 'select public.admin_whats_new()', '42501 Admins only'), (20, 'select public.admin_whats_new_seen()', '42501 Admins only');
grant all on acts to public;
select is((select string_agg(n || ' ' || pg_temp.no('0b', q), '; ' order by n) from acts where pg_temp.no('0b', q) <> says), null, 'c1 an agent: all 20 refused as before');
select is((select string_agg(n || ' ' || pg_temp.no('fa', q), '; ' order by n) from acts where pg_temp.no('fa', q) <> says), null, 'c2 a VA: all 20');
select is((select string_agg(n || ' ' || pg_temp.no('a1', q), '; ' order by n) from acts where pg_temp.no('a1', q) <> says), null, 'c3 an admin whose access is off: all 20');
select is((select string_agg(n || ' ' || pg_temp.no('0a', q), '; ' order by n) from acts where n in (19, 20) and pg_temp.no('0a', q) <> says), null, 'c4 a Team Leader can''t open what''s the admin''s');
select is(pg_temp.q('select count(*) from public.agent_team_log where at > now() - interval ''1 hour'' and what <> ''joined'''), '0', 'c5 and none of it did anything');

-- d. people: saved as the admin
select pg_temp.be('ad');
select is(public.team_leader_set('a1285000-0000-4000-8000-00000000000b', true) ->> 'changed', 'true', 'd1 makes Ben a Team Leader');
select pg_temp.own();
select is((select what || ' ' || by_id from public.agent_team_log where agent_id = 'a1285000-0000-4000-8000-00000000000b' order by id desc limit 1), 'leader_on a1285000-0000-4000-8000-0000000000ad', 'd2 logged as the admin');
select is((select title from public.notifications where profile_id = 'a1285000-0000-4000-8000-00000000000b' and dedupe_key like 'team_leader:%' order by created_at desc limit 1), 'Ada made you a Team Leader of Saint Imperial', 'd3 Ben reads who did it');
select pg_temp.be('ad');
select is(public.team_leader_set('a1285000-0000-4000-8000-00000000000b', false) ->> 'leader', 'false', 'd4 and back');
select throws_ok($$select public.team_leader_set('a1285000-0000-4000-8000-00000000000a', false)$$, '42501', 'The team''s owner is always a Team Leader', 'd5 never the owner');
select throws_ok($$select public.team_leader_set('a1285000-0000-4000-8000-00000000000f', false)$$, 'P0002', 'Not on your team', 'd6 never the test team''s');
select throws_ok($$select public.team_remove_member('a1285000-0000-4000-8000-00000000000a')$$, '42501', 'Nobody can remove the team''s owner', 'd7 nor takes the owner off');
select throws_ok($$select public.team_remove_member('a1285000-0000-4000-8000-00000000000e')$$, 'P0002', 'Not on your team', 'd8 nor somebody from an agency');
select lives_ok($$select public.team_remove_member('a1285000-0000-4000-8000-00000000000c')$$, 'd9 takes Ross off');
select pg_temp.own();
select is((select what || ' ' || by_id from public.agent_team_log where agent_id = 'a1285000-0000-4000-8000-00000000000c' order by id desc limit 1), 'left a1285000-0000-4000-8000-0000000000ad', 'd10 logged as the admin');

-- e. WhatsApp numbers
select pg_temp.be('ad');
select is(public.team_wa_name('+15125550301', ' Benny   Boy ') ->> 'name', 'Benny Boy', 'e1 names a number');
select is((public.team_wa_link('+15125550301', 'a1285000-0000-4000-8000-00000000000b') ->> 'deals')::int, 1, 'e2 says whose it is');
select throws_ok($$select public.team_wa_name('+15125550302', 'Nope Nope')$$, 'P0001', 'That WhatsApp number isn''t on your team', 'e3 not the test team''s number');
select throws_ok($$select public.team_wa_link('+15125550301', 'a1285000-0000-4000-8000-00000000000f')$$, 'P0001', 'Pick an agent on your team', 'e4 nor to somebody else''s agent');
select pg_temp.own();
select is((select named_by::text || linked_by from public.team_wa_senders where sender_key = '+15125550301'), 'a1285000-0000-4000-8000-0000000000ada1285000-0000-4000-8000-0000000000ad', 'e5 both saved as the admin');

-- f. the sign-up link and invites
select pg_temp.be('0a'); select pg_temp.keep('link', public.team_join_link());
select pg_temp.be('ad');
select is(public.team_join_link() ->> 'code', pg_temp.g('link') ->> 'code', 'f1 the team''s own link, not a second one');
select is(public.team_join_link_set(false) -> 'on', 'false'::jsonb, 'f2 off');
select is(public.team_join_link_set(true) -> 'on', 'true'::jsonb, 'f3 on');
select isnt(public.team_join_link_new() ->> 'code', pg_temp.g('link') ->> 'code', 'f4 a new one');
select pg_temp.own();
select is((select made_by from public.team_join_links where team_id = 'b1285000-0000-4000-8000-000000000001' and retired_at is null), 'a1285000-0000-4000-8000-0000000000ad'::uuid, 'f5 made by the admin');
insert into public.rep_invites (id, token, role, created_by, sent_by, expires_at, channel, invited_email, team_id) values
  ('d1285000-0000-4000-8000-000000000001', 'p1285-a', 'agent', 'a1285000-0000-4000-8000-00000000000a', 'a1285000-0000-4000-8000-0000000000ad', now() + interval '7 days', 'email', 'one@example.invalid', 'b1285000-0000-4000-8000-000000000001'),
  ('d1285000-0000-4000-8000-000000000002', 'p1285-b', 'agent', 'a1285000-0000-4000-8000-00000000000a', null, now() + interval '7 days', 'email', 'two@example.invalid', 'b1285000-0000-4000-8000-000000000001'),
  ('d1285000-0000-4000-8000-000000000003', 'p1285-c', 'agent', 'a1285000-0000-4000-8000-00000000000f', null, now() + interval '7 days', 'email', 'three@example.invalid', 'b1285000-0000-4000-8000-000000000002');
select is((select actor_id from public.activity_log where ref = 'invite:d1285000-0000-4000-8000-000000000001'), 'a1285000-0000-4000-8000-0000000000ad'::uuid, 'f6 Activity: the admin pressed Send, though it''s from the owner');
select is((select actor_id from public.activity_log where ref = 'invite:d1285000-0000-4000-8000-000000000002'), 'a1285000-0000-4000-8000-00000000000a'::uuid, 'f7 anyone else''s: who it''s from, as before');
select pg_temp.be('ad');
select is(jsonb_array_length(public.team_invites()), 2, 'f8 sees our invites, not the test team''s');
select throws_ok($$select public.team_invite_cancel('d1285000-0000-4000-8000-000000000003')$$, 'P0002', 'That invite was already used or cancelled', 'f9 can''t cancel the test team''s');
select lives_ok($$select public.team_invite_cancel('d1285000-0000-4000-8000-000000000002')$$, 'f10 cancels ours');
select is(jsonb_array_length(public.team_invites()), 1, 'f11 and it''s off the list');

-- g. listening in: the agent reads who
select pg_temp.own();
insert into public.dialer_sessions (id, agent_id, via, status, live_at) values ('d1285000-0000-4000-8000-000000000011', 'a1285000-0000-4000-8000-00000000000b', 'desktop', 'live', now());
insert into public.reactivation_lists (id, agent_id, name, price_cents_each, attest_text, attest_version, attested_at) values ('e1285000-0000-4000-8000-000000000001', 'a1285000-0000-4000-8000-00000000000b', 'P1285 list', 10, 'ok', 'p1285', now());
insert into public.reactivation_contacts (id, list_id, agent_id, first_name, last_name, phone, state) values ('f1285000-0000-4000-8000-000000000001', 'e1285000-0000-4000-8000-000000000001', 'a1285000-0000-4000-8000-00000000000b', 'Mary', 'Lead', '+15125551285', 'TX');
insert into public.dialer_calls (id, session_id, agent_id, contact_id, list_id, phone, status, connected_at) values
  ('d1285000-0000-4000-8000-000000000012', 'd1285000-0000-4000-8000-000000000011', 'a1285000-0000-4000-8000-00000000000b', 'f1285000-0000-4000-8000-000000000001', 'e1285000-0000-4000-8000-000000000001', '+15125551285', 'connected', now() - interval '1 minute');
select is(public.team_coach_check('a1285000-0000-4000-8000-0000000000ad', 'd1285000-0000-4000-8000-000000000012') ->> 'ok', 'true', 'g1 an admin may join our agent''s call');
select is(public.team_coach_check('a1285000-0000-4000-8000-00000000000f', 'd1285000-0000-4000-8000-000000000012') ->> 'ok', 'false', 'g2 another team''s leader still can''t');
select is(public.team_coach_check('a1285000-0000-4000-8000-0000000000fa', 'd1285000-0000-4000-8000-000000000012') ->> 'ok', 'false', 'g3 nor a VA');
select isnt(public.team_listen_start('a1285000-0000-4000-8000-0000000000ad', 'd1285000-0000-4000-8000-000000000012', 'listen', 'CAada'), null, 'g4 listening is logged');
select is((select leader_id from public.team_listens where call_id = 'd1285000-0000-4000-8000-000000000012'), 'a1285000-0000-4000-8000-0000000000ad'::uuid, 'g5 as the admin');
select pg_temp.be('0b'); select is(public.dialer_listening(), '["Ada"]'::jsonb, 'g6 Ben sees "Ada is listening"');
select pg_temp.be('ad'); select is(jsonb_array_length(public.team_live_calls()), 1, 'g7 the call is on the list of live calls');
select is((public.team_listen_stop('d1285000-0000-4000-8000-000000000012') ->> 'ended')::int, 1, 'g8 and stops');

-- h. the questions about somebody's steps
select pg_temp.own();
insert into public.team_ai (team_id, is_on, cfg) values ('b1285000-0000-4000-8000-000000000001', true, '{"tracker_notes":true}') on conflict (team_id) do update set is_on = true, cfg = public.team_ai.cfg || '{"tracker_notes":true}';
create function pg_temp.k() returns text language sql as $$ select 'c1285000-0000-4000-8000-000000000002|result:x' $$;
create function pg_temp.ask() returns void language sql security definer as $$
  select public.team_tracker_post(jsonb_build_object('team_id', 'b1285000-0000-4000-8000-000000000001', 'leader_id', 'a1285000-0000-4000-8000-00000000000a', 'notes', '[]'::jsonb, 'asks',
    jsonb_build_array(jsonb_build_object('key', pg_temp.k(), 'ask', jsonb_build_object('key', 'result:x', 'person_id', 'c1285000-0000-4000-8000-000000000002', 'name', 'Cara New', 'topic', 'exam', 'urgent', 0, 'text', 'Did they pass?',
      'answers', '[{"id":"passed","label":"Passed","changes":[{"result":"passed"}]},{"id":"unsure","label":"Not sure","again":1,"unsure":true}]'::jsonb))))) $$;
select pg_temp.ask();
select pg_temp.be('0a'); select pg_temp.keep('asks-lee', public.team_tracker_asks('America/Chicago'));
select pg_temp.be('ad'); select pg_temp.keep('asks-ada', public.team_tracker_asks('America/Chicago'));
select is(pg_temp.g('asks-ada') -> 'on', 'true'::jsonb, 'h1 an admin sees them');
select is(pg_temp.g('asks-ada') - 'me' - 'prefs', pg_temp.g('asks-lee') - 'me' - 'prefs', 'h2 the same questions');
select pg_temp.own();
select is((select count(*)::int from public.team_ai_prefs where leader_id = 'a1285000-0000-4000-8000-0000000000ad'), 0, 'h3 looking makes no reminder settings for them');
select pg_temp.be('ad');
select lives_ok(format('select public.team_ai_unsure(%L, %L)', pg_temp.k(), (current_date + 1)::text), 'h4 "Not sure"');
select is((select x ->> 'unsure' from jsonb_array_elements(public.team_tracker_asks() -> 'asks') x), 'true', 'h5 off their list');
select pg_temp.be('0a'); select is((select x ->> 'unsure' || ' ' || (x ->> 'status') from jsonb_array_elements(public.team_tracker_asks() -> 'asks') x), 'false open', 'h6 still the leader''s to answer');
select pg_temp.be('ad');
select is(jsonb_array_length(public.team_ai_answer(pg_temp.k(), 'Passed', null, '[{"person_id":"c1285000-0000-4000-8000-000000000002","changes":[{"result":"passed"}]}]')), 1, 'h7 answers it');
select is((select x ->> 'by' || ': ' || (x ->> 'said') from jsonb_array_elements(public.team_tracker_asks() -> 'asks') x), 'Ada Admin: Passed', 'h8 said by the admin');
select pg_temp.own();
select isnt((select step from public.team_people where id = 'c1285000-0000-4000-8000-000000000002'), 'exam', 'h9 and it''s saved on Cara');
select ok(exists (select 1 from public.team_people_log where person_id = 'c1285000-0000-4000-8000-000000000002' and by_id = 'a1285000-0000-4000-8000-0000000000ad'), 'h10 in their history as the admin');
select pg_temp.be('ad'); select lives_ok(format('select public.team_tracker_ask_undo(%L)', pg_temp.k()), 'h11 Undo');
select pg_temp.own(); select is((select step from public.team_people where id = 'c1285000-0000-4000-8000-000000000002'), 'exam', 'h12 back where Cara was');
select pg_temp.be('ad');
select pg_temp.keep('act', to_jsonb(public.team_ai_propose(null, pg_temp.k(), 'change', 'c1285000-0000-4000-8000-000000000002', '{"changes":[{"out":"left"}]}', 'Take Cara off?')));
select pg_temp.be('0a'); select throws_ok(format('select public.team_ai_confirm(%L, true)', pg_temp.g('act') #>> '{}'), 'P0001', 'That one is already settled', 'h13 only who asked can confirm a Remove');
select pg_temp.be('ad'); select lives_ok(format('select public.team_ai_confirm(%L, true)', pg_temp.g('act') #>> '{}'), 'h14 the admin does');
select pg_temp.own(); select is((select out from public.team_people where id = 'c1285000-0000-4000-8000-000000000002'), 'left', 'h15 Cara is off');
select pg_temp.be('ad'); select throws_ok($$select public.team_ai_answer('c1285000-0000-4000-8000-000000000003|result:x', 'Passed', null, '[]')$$, 'P0001', 'That one is already up to date', 'h16 never the test team''s questions');

-- i. what stays a leader's own
select pg_temp.own();
insert into public.team_applications (id, team_id, first_name, last_name, email, phone, state, licensed) values ('e1285000-0000-4000-8000-000000000009', 'b1285000-0000-4000-8000-000000000001', 'Pat', 'Apply', 'pat@example.invalid', '+15125550999', 'TX', true);
insert into public.recruit_calls (id, team_id, application_id, starts_at, status) values ('f1285000-0000-4000-8000-000000000009', 'b1285000-0000-4000-8000-000000000001', 'e1285000-0000-4000-8000-000000000009', now() + interval '1 day', 'booked');
select pg_temp.be('ad');
select throws_ok($$select public.recruit_call_claim('f1285000-0000-4000-8000-000000000009')$$, '42501', 'Team Leaders only', 'i1 P1211: an admin can''t take a recruit call');
select throws_ok($$select public.recruit_call_request('f1285000-0000-4000-8000-000000000009')$$, '42501', null, 'i2 nor ask for one');
select throws_ok('select public.recruit_hours_mine()', '42501', 'Team Leaders only', 'i3 no call hours');
select throws_ok('select public.leader_link_set(true)', '42501', 'Team Leaders only', 'i4 no sign-up link of their own');
select throws_ok($$select public.team_ai_prefs_set('{"on":false}')$$, '42501', 'Team Leaders only', 'i5 no Athena settings');
select is(public.team_ai_home() -> 'on', 'false'::jsonb, 'i6 and Athena isn''t theirs');

-- j. What's new
select is(public.admin_whats_new() -> 'since', 'null'::jsonb, 'j1 the first time: everything');
select is(pg_temp.q('select count(*) from public.whats_new_visits'), '0', 'j2 reading writes nothing');
select is((select string_agg(x ->> 'name', ', ') from jsonb_array_elements(public.admin_whats_new() -> 'teams') x), 'CC Test Agency, Saint Imperial, Rivera Agency', 'j3 the teams, the test team first');
select is(public.admin_whats_new() #> '{on,ours}', '["b1285000-0000-4000-8000-000000000002","b1285000-0000-4000-8000-000000000001"]'::jsonb, 'j4 our own teams');
select is(public.admin_whats_new() #> '{on,retention}', '["b1285000-0000-4000-8000-000000000002","b1285000-0000-4000-8000-000000000001"]'::jsonb, 'j5 Retention: both');
select is(public.admin_whats_new() #> '{on,asks}', '["b1285000-0000-4000-8000-000000000001"]'::jsonb, 'j6 the questions: ours only');
select pg_temp.own(); update public.retention_teams set is_on = false where team_id = 'b1285000-0000-4000-8000-000000000001';
select pg_temp.be('ad'); select is(public.admin_whats_new() #> '{on,retention}', '["b1285000-0000-4000-8000-000000000002"]'::jsonb, 'j7 turned off for ours: right by itself');
select pg_temp.own(); update public.retention_teams set is_on = true where team_id = 'b1285000-0000-4000-8000-000000000001';
select pg_temp.be('ad'); select is(jsonb_array_length(public.admin_whats_new() #> '{on,retention}'), 2, 'j8 and on again');
select pg_temp.own(); update public.agent_teams set call_sheets_on = false; update public.app_settings set call_sheets_all = false, licensed_ask = 'test' where id = 1;
select pg_temp.be('ad'); select is((public.admin_whats_new() #> '{on,sheet}')::text || (public.admin_whats_new() #>> '{on,licensed}') || (public.admin_whats_new() #>> '{all,licensed}'), '[]["b1285000-0000-4000-8000-000000000002"]false', 'j9 the call sheet: nobody. The licensed question: the test team');
select pg_temp.own(); update public.app_settings set call_sheets_all = true, licensed_ask = 'all' where id = 1;
select pg_temp.be('ad'); select is((public.admin_whats_new() #>> '{all,sheet}') || (public.admin_whats_new() #>> '{all,licensed}'), 'truetrue', 'j10 both on for everyone');
select pg_temp.own(); update public.app_settings set delete_stops_charges = false where id = 1;
select pg_temp.be('ad'); select is((public.admin_whats_new() #>> '{on,charges}') || (public.admin_whats_new() #>> '{all,charges}'), '["b1285000-0000-4000-8000-000000000002"]false', 'j10b charges stop after a delete: the test team only');
select pg_temp.own(); update public.app_settings set delete_stops_charges = true where id = 1;
select pg_temp.be('ad'); select is((public.admin_whats_new() #>> '{on,charges}') || (public.admin_whats_new() #>> '{all,charges}'), '[]true', 'j10c turned on: everyone');
select is(public.admin_whats_new_seen('America/Chicago') -> 'ok', 'true'::jsonb, 'j11 they looked');
select is(public.admin_whats_new('America/Chicago') -> 'since', 'null'::jsonb, 'j12 still their first day: everything stays new');
select pg_temp.own(); update public.whats_new_visits set seen_at = now() - interval '3 days', since = now() - interval '9 days';
select pg_temp.be('ad'); select is((public.admin_whats_new('America/Chicago') ->> 'since')::timestamptz, now() - interval '3 days', 'j13 a new day: since the last visit');
select lives_ok('select public.admin_whats_new_seen(''America/Chicago'')', 'j14 looking again');
select is((public.admin_whats_new('America/Chicago') ->> 'since')::timestamptz, now() - interval '3 days', 'j15 it stays put for the rest of the day');
select lives_ok('select public.admin_whats_new(''Not/A_Zone''), public.admin_whats_new_seen(''Not/A_Zone'')', 'j16 a clock nobody knows is no trouble');
select pg_temp.own();
select is(has_table_privilege('authenticated', 'public.whats_new_visits', 'select'), false, 'j17 nobody reads the table straight');
select is(has_function_privilege('anon', 'public.admin_whats_new(text)', 'execute') or has_function_privilege('anon', 'public.admin_whats_new_seen(text)', 'execute'), false, 'j18 nor signed out');

select * from finish();
rollback;
