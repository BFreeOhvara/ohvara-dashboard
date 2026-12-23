-- p1165_team_live — pgTAP checks for 328_p1165_team_live.sql: join requests and applications reach admins only, the
-- Team page's live read (team_live: On a call · Dialing · Available · Offline, today's calls), and the Listen log
-- (team_listen_start / _stop / _end_sid, dialer_listening for the agent).
--
-- RUN: `npm run test:sql -- supabase/tests/p1165_team_live.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1165000-0000-4000-8000-00000000000a'::uuid, 'p1165_lead@example.invalid', 'Lee Leader'),
               ('a1165000-0000-4000-8000-00000000000b'::uuid, 'p1165_b@example.invalid', 'Ben Agent'),
               ('a1165000-0000-4000-8000-00000000000c'::uuid, 'p1165_c@example.invalid', 'Cara Solo'),
               ('a1165000-0000-4000-8000-00000000000d'::uuid, 'p1165_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none'
 where id in ('a1165000-0000-4000-8000-00000000000a', 'a1165000-0000-4000-8000-00000000000b', 'a1165000-0000-4000-8000-00000000000c');
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1165000-0000-4000-8000-00000000000d';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;

select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon;
-- Only our test team is "ours" (agent_team_ours picks Saint Imperial first).
update public.agent_teams set active = false where kind = 'house';

select pg_temp.as_user('a1165000-0000-4000-8000-00000000000d');
select public.admin_team_leader_set('a1165000-0000-4000-8000-00000000000a', true, 'Saint Imperial');
select public.admin_team_member_set('a1165000-0000-4000-8000-00000000000b', (select id from public.agent_teams where leader_id = 'a1165000-0000-4000-8000-00000000000a' and kind = 'house'));
select pg_temp.as_owner();
create function pg_temp.lee_alerts(t text) returns bigint language sql as $$
  select count(*) from public.notifications where profile_id = 'a1165000-0000-4000-8000-00000000000a' and type = t
$$;
create function pg_temp.dee_alerts(t text) returns bigint language sql as $$
  select count(*) from public.notifications where profile_id = 'a1165000-0000-4000-8000-00000000000d' and type = t
$$;

-- ── a. join requests: admins only ─────────────────────────────────────────────────────────────────────────────────────
-- P1232: nobody can send a one-tap request anymore; one from before is still the admins' to answer.
insert into public.agent_team_requests (agent_id, team_id) values ('a1165000-0000-4000-8000-00000000000c', public.agent_team_ours());
select is(pg_temp.lee_alerts('team_join_request'), 0::bigint, 'a1 the Team Leader gets no join-request alert');
select pg_temp.as_user('a1165000-0000-4000-8000-00000000000c');
select throws_ok('select public.team_request_join()', 'P0001', null, 'a2 a one-tap request says to apply instead');
select pg_temp.as_owner();
select is((select fires from public.notification_types where type = 'team_join_request'), false, 'a3 the leader alert type no longer fires');
select pg_temp.as_user('a1165000-0000-4000-8000-00000000000a');
select is(public.team_requests(), '[]'::jsonb, 'a4 the Team Leader''s request list is empty');
select throws_ok($$ select public.team_decide((select id from public.agent_team_requests limit 1), true) $$, '42501', null, 'a5 the Team Leader can''t answer a request');
select pg_temp.as_user('a1165000-0000-4000-8000-00000000000d');
select is(jsonb_array_length(public.admin_team_requests()), 1, 'a6 the admin sees it');

-- ── b. Saint Imperial page applications: admins only ──────────────────────────────────────────────────────────────────
select pg_temp.as_owner();
select public.team_application_add('Pat', 'Apply', 'pat@example.invalid', '+15125550165', 'tx', true, '1-2', null, 'test');
select is(pg_temp.lee_alerts('team_application'), 1::bigint, 'b1 P1210: the Team Leader gets the application alert again');
select is(pg_temp.dee_alerts('team_application_admin'), 1::bigint, 'b2 the admin gets it');
select pg_temp.as_user('a1165000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.team_applications_open() $$, '42501', null, 'b3 the Team Leader can''t list applications');
select pg_temp.as_user('a1165000-0000-4000-8000-00000000000d');
select is(jsonb_array_length(public.team_applications_open()), 1, 'b4 the admin can');

-- ── c. live status ────────────────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.live(who uuid) returns jsonb language sql as $$
  select x from r, jsonb_array_elements(v) x where k = 'live' and (x ->> 'agent_id')::uuid = who
$$;
create function pg_temp.read_live() returns void language plpgsql as $$
begin
  perform pg_temp.as_user('a1165000-0000-4000-8000-00000000000a');
  delete from r where k = 'live';
  insert into r select 'live', public.team_live();
  perform pg_temp.as_owner();
end; $$;

select pg_temp.read_live();
select is((select jsonb_array_length(v) from r where k = 'live'), 2, 'c1 him and his agent');
select is(pg_temp.live('a1165000-0000-4000-8000-00000000000b') ->> 'status', 'offline', 'c2 Ben: Offline (portal not open)');

select pg_temp.as_user('a1165000-0000-4000-8000-00000000000b');
select public.presence_ping();
select pg_temp.read_live();
select is(pg_temp.live('a1165000-0000-4000-8000-00000000000b') ->> 'status', 'available', 'c3 Ben opens the portal: Available');
select is(pg_temp.live('a1165000-0000-4000-8000-00000000000a') ->> 'status', 'offline', 'c4 Lee: still Offline');

insert into public.dialer_sessions (id, agent_id, via, status, live_at) values ('d1165000-0000-4000-8000-000000000001', 'a1165000-0000-4000-8000-00000000000b', 'desktop', 'live', now());
select pg_temp.read_live();
select is(pg_temp.live('a1165000-0000-4000-8000-00000000000b') ->> 'status', 'dialing', 'c5 Ben starts the Dialer: Dialing');

insert into public.reactivation_lists (id, agent_id, name, price_cents_each, attest_text, attest_version, attested_at)
values ('e1165000-0000-4000-8000-000000000001', 'a1165000-0000-4000-8000-00000000000b', 'P1165 list', 10, 'ok', 'p1165', now());
insert into public.reactivation_contacts (id, list_id, agent_id, first_name, last_name, phone, state)
values ('f1165000-0000-4000-8000-000000000001', 'e1165000-0000-4000-8000-000000000001', 'a1165000-0000-4000-8000-00000000000b', 'Mary', 'Lead', '+15125551165', 'TX');
insert into public.dialer_calls (id, session_id, agent_id, contact_id, list_id, phone, status, connected_at) values
  ('c1165000-0000-4000-8000-000000000001', 'd1165000-0000-4000-8000-000000000001', 'a1165000-0000-4000-8000-00000000000b',
   'f1165000-0000-4000-8000-000000000001', 'e1165000-0000-4000-8000-000000000001', '+15125551165', 'connected', now() - interval '134 seconds'),
  ('c1165000-0000-4000-8000-000000000002', 'd1165000-0000-4000-8000-000000000001', 'a1165000-0000-4000-8000-00000000000b',
   'f1165000-0000-4000-8000-000000000001', 'e1165000-0000-4000-8000-000000000001', '+15125551165', 'no_answer', null);
select pg_temp.read_live();
select is(pg_temp.live('a1165000-0000-4000-8000-00000000000b') ->> 'status', 'call', 'c6 Ben picks up: On a call');
select is(pg_temp.live('a1165000-0000-4000-8000-00000000000b') #>> '{call,client}', 'Mary', 'c7 with the lead''s first name');
select is((pg_temp.live('a1165000-0000-4000-8000-00000000000b') #>> '{call,id}')::uuid, 'c1165000-0000-4000-8000-000000000001'::uuid, 'c8 the call id (for Listen)');
select is((pg_temp.live('a1165000-0000-4000-8000-00000000000b') ->> 'calls_today')::int, 2, 'c9 two calls today');
select is((pg_temp.live('a1165000-0000-4000-8000-00000000000b') #>> '{call,listening}')::boolean, false, 'c10 not listening yet');

-- ── d. Listen in ──────────────────────────────────────────────────────────────────────────────────────────────────────
select isnt(public.team_listen_start('a1165000-0000-4000-8000-00000000000a', 'c1165000-0000-4000-8000-000000000001', 'listen', 'CAlee1'), null, 'd1 Lee drops in: logged');
select is(public.team_listen_start('a1165000-0000-4000-8000-00000000000c', 'c1165000-0000-4000-8000-000000000001', 'listen', 'CAcara'), null, 'd2 not his team: nothing logged');
select pg_temp.read_live();
select is((pg_temp.live('a1165000-0000-4000-8000-00000000000b') #>> '{call,listening}')::boolean, true, 'd3 the Team page shows he''s listening');
select pg_temp.as_user('a1165000-0000-4000-8000-00000000000b');
select is(public.dialer_listening(), '["Lee"]'::jsonb, 'd4 Ben sees "Lee is listening"');
select pg_temp.as_user('a1165000-0000-4000-8000-00000000000a');
select is((public.team_listen_stop('c1165000-0000-4000-8000-000000000001') ->> 'ended')::int, 1, 'd5 Stop listening ends it');
select pg_temp.as_user('a1165000-0000-4000-8000-00000000000b');
select is(public.dialer_listening(), '[]'::jsonb, 'd6 the indicator goes away');

select pg_temp.as_owner();
select public.team_listen_start('a1165000-0000-4000-8000-00000000000a', 'c1165000-0000-4000-8000-000000000001', 'listen', 'CAlee2');
select public.team_listen_end_sid('CAlee2');
select pg_temp.as_user('a1165000-0000-4000-8000-00000000000b');
select is(public.dialer_listening(), '[]'::jsonb, 'd7 his line leaving the call ends it too');

select pg_temp.as_owner();
select public.team_listen_start('a1165000-0000-4000-8000-00000000000a', 'c1165000-0000-4000-8000-000000000001', 'listen', 'CAlee3');
update public.dialer_calls set status = 'completed', ended_at = now() where id = 'c1165000-0000-4000-8000-000000000001';
select pg_temp.as_user('a1165000-0000-4000-8000-00000000000b');
select is(public.dialer_listening(), '[]'::jsonb, 'd8 the call ending ends it');
select pg_temp.as_owner();
select is((select count(*) from public.team_listens where call_id = 'c1165000-0000-4000-8000-000000000001' and leader_id = 'a1165000-0000-4000-8000-00000000000a' and mode = 'listen'),
          3::bigint, 'd9 every listen is in the log (who, which call, when)');
select pg_temp.read_live();
select is(pg_temp.live('a1165000-0000-4000-8000-00000000000b') ->> 'status', 'dialing', 'd10 call over, still dialing');

-- ── e. who can call what ──────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1165000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_live() $$, '42501', null, 'e1 not a Team Leader: no team_live');
select throws_ok($$ select public.team_listen_start('a1165000-0000-4000-8000-00000000000b', 'c1165000-0000-4000-8000-000000000001', 'listen', 'x') $$,
                 '42501', null, 'e2 the portal can''t write the log itself');
select pg_temp.as_anon();
select throws_ok($$ select public.presence_ping() $$, '42501', null, 'e3 signed out: no presence');
select throws_ok($$ select public.dialer_listening() $$, '42501', null, 'e4 signed out: no listening read');

select * from finish();
rollback;
