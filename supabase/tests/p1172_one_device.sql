-- p1172_one_device — pgTAP checks for 334_p1172_one_device.sql: one web + one phone session per account, the old
-- one revoked server-side (row + auth.sessions), the guard refuses a revoked session, security bell/email once,
-- admins never limited, Admin › Agents counts.
--
-- RUN: `npm run test:sql -- supabase/tests/p1172_one_device.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

update public.app_settings set self_signup_open = false where id = 1;

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', 'a1172000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated',
   'p1172_a@example.invalid', '{"provider":"email","role":"agent"}', '{"full_name":"Agent A"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a1172000-0000-4000-8000-00000000000c', 'authenticated', 'authenticated',
   'p1172_c@example.invalid', '{"provider":"email","role":"agent"}', '{"full_name":"Admin C"}', now(), now());
update public.profiles set role = 'agent', is_active = true, is_demo = false, email = 'p1172_a@example.invalid' where id = 'a1172000-0000-4000-8000-00000000000a';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1172000-0000-4000-8000-00000000000c';

insert into auth.sessions (id, user_id, created_at) values
  ('51172000-0000-4000-8000-000000000001', 'a1172000-0000-4000-8000-00000000000a', now()),
  ('51172000-0000-4000-8000-000000000002', 'a1172000-0000-4000-8000-00000000000a', now()),
  ('51172000-0000-4000-8000-000000000003', 'a1172000-0000-4000-8000-00000000000a', now()),
  ('51172000-0000-4000-8000-000000000004', 'a1172000-0000-4000-8000-00000000000c', now()),
  ('51172000-0000-4000-8000-000000000005', 'a1172000-0000-4000-8000-00000000000c', now()),
  ('51172000-0000-4000-8000-000000000007', 'a1172000-0000-4000-8000-00000000000a', now()),
  ('51172000-0000-4000-8000-000000000008', 'a1172000-0000-4000-8000-00000000000a', now()),
  ('51172000-0000-4000-8000-000000000009', 'a1172000-0000-4000-8000-00000000000a', now());

-- as(user, session): claims for the next statements.
create function pg_temp.as_(u text, s text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'session_id', s)::text, true);
  select set_config('role', 'authenticated', true);
$$;

-- ── A: web s1, phone s3, then web s2 ──────────────────────────────────────────────────────────────────────────
select pg_temp.as_('a1172000-0000-4000-8000-00000000000a', '51172000-0000-4000-8000-000000000001');
select is((public.device_sign_in('web', 'Chrome on Windows', 'America/Chicago') ->> 'replaced')::int, 0, 'd1 first computer signs in, nothing replaced');
select pg_temp.as_('a1172000-0000-4000-8000-00000000000a', '51172000-0000-4000-8000-000000000003');
select is((public.device_sign_in('phone', 'Ohvara app on iPhone', 'America/Chicago') ->> 'replaced')::int, 0, 'd2 a phone beside the computer replaces nothing');
select pg_temp.as_('a1172000-0000-4000-8000-00000000000a', '51172000-0000-4000-8000-000000000002');
select is((public.device_sign_in('web', 'Safari on Mac', 'America/New_York') ->> 'replaced')::int, 1, 'd3 a second computer replaces the first');
select is((public.device_sign_in('web', 'Safari on Mac', 'America/New_York') ->> 'new')::boolean, false, 'd4 the same session again is a heartbeat');
reset role;

select is((select revoked_reason from public.account_devices where session_id = '51172000-0000-4000-8000-000000000001'), 'replaced', 'd5 the first computer is marked replaced');
select is((select count(*) from auth.sessions where id = '51172000-0000-4000-8000-000000000001'), 0::bigint, 'd6 its auth session is deleted (refresh token gone)');
select is((select count(*) from auth.sessions where id = '51172000-0000-4000-8000-000000000003'), 1::bigint, 'd7 the phone stays signed in');
select is((select count(*) from public.notifications where profile_id = 'a1172000-0000-4000-8000-00000000000a' and type = 'new_device_sign_in'), 1::bigint, 'd8 one security bell');
select ok((select detail from public.notifications where profile_id = 'a1172000-0000-4000-8000-00000000000a' and type = 'new_device_sign_in') like 'New sign-in: Safari on Mac, New York time zone, %Change your password.', 'd9 bell names the device, place and what to do');
select is((select count(*) from public.notification_emails where profile_id = 'a1172000-0000-4000-8000-00000000000a' and type = 'new_device_sign_in'), 1::bigint, 'd10 one security email queued');

-- ── The guard ─────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_('a1172000-0000-4000-8000-00000000000a', '51172000-0000-4000-8000-000000000001');
select throws_ok('select public.session_guard()', 'PT401', 'signed_out_elsewhere', 'g1 the replaced session is refused');
select is((public.device_sign_in('web', 'Chrome on Windows', null) ->> 'revoked')::boolean, true, 'g2 it can''t re-register itself');
select pg_temp.as_('a1172000-0000-4000-8000-00000000000a', '51172000-0000-4000-8000-000000000002');
select lives_ok('select public.session_guard()', 'g3 the new computer passes');
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok('select public.session_guard()', 'g4 no session (anon / service) passes');
select set_config('request.jwt.claims', 'not json', true);
select lives_ok('select public.session_guard()', 'g5 bad claims fail open');
select ok((select array_to_string(rolconfig, ',') from pg_roles where rolname = 'authenticator') like '%pgrst.db_pre_request=public.session_guard%', 'g6 PostgREST runs the guard before each request');

select is(public.device_out_reason('51172000-0000-4000-8000-000000000001'), '{"kind": "web", "replaced": true}'::jsonb, 'o1 the signed-out computer can learn why');
select is(public.device_out_reason('51172000-0000-4000-8000-000000000002'), '{"replaced": false}'::jsonb, 'o2 a live session says nothing');

-- ── Signed out already (gone) and idle (quiet) ─────────────────────────────────────────────────────────────────
delete from auth.sessions where id = '51172000-0000-4000-8000-000000000002';
select pg_temp.as_('a1172000-0000-4000-8000-00000000000a', '51172000-0000-4000-8000-000000000007');
select is((public.device_sign_in('web', 'Edge on Windows', 'America/Chicago') ->> 'notified')::boolean, false, 'q1 replacing a session that already ended sends nothing');
reset role;
select is((select revoked_reason from public.account_devices where session_id = '51172000-0000-4000-8000-000000000002'), 'gone', 'q2 it closes as gone');
update public.account_devices set last_seen_at = now() - interval '8 days', signed_in_at = now() - interval '8 days' where session_id = '51172000-0000-4000-8000-000000000007';
select pg_temp.as_('a1172000-0000-4000-8000-00000000000a', '51172000-0000-4000-8000-000000000008');
select is((public.device_sign_in('web', 'Chrome on Windows', 'America/Chicago') ->> 'notified')::boolean, false, 'q3 a computer unused for 7 days is signed out quietly');
reset role;
select is((select revoked_reason from public.account_devices where session_id = '51172000-0000-4000-8000-000000000007'), 'replaced_idle', 'q4 marked replaced_idle');

-- ── Admins are not limited ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_('a1172000-0000-4000-8000-00000000000c', '51172000-0000-4000-8000-000000000004');
select public.device_sign_in('web', 'Chrome', null);
select pg_temp.as_('a1172000-0000-4000-8000-00000000000c', '51172000-0000-4000-8000-000000000005');
select is((public.device_sign_in('web', 'Firefox', null) ->> 'replaced')::int, 0, 'a1 an admin''s second computer replaces nothing');
reset role;
select is((select count(*) from auth.sessions where user_id = 'a1172000-0000-4000-8000-00000000000c'), 2::bigint, 'a2 both admin sessions live');

-- ── Admin › Agents counts ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_('a1172000-0000-4000-8000-00000000000c', '51172000-0000-4000-8000-000000000005');
select is((public.admin_device_stats() -> 'a1172000-0000-4000-8000-00000000000a' ->> 'forced')::int, 1, 's1 forced sign-outs this week: 1 (gone and idle don''t count)');
select ok(public.admin_device_stats() -> 'a1172000-0000-4000-8000-00000000000c' is null, 's2 admins aren''t listed');
select pg_temp.as_('a1172000-0000-4000-8000-00000000000a', '51172000-0000-4000-8000-000000000008');
select throws_ok('select public.admin_device_stats()', '42501', null, 's3 an agent can''t read the counts');
reset role;

-- ── Test accounts (App Review logins) are not limited (335) ───────────────────────────────────────────────────
update public.profiles set is_test = true where id = 'a1172000-0000-4000-8000-00000000000c';
update public.profiles set role = 'agent' where id = 'a1172000-0000-4000-8000-00000000000c';
insert into auth.sessions (id, user_id, created_at) values
  ('51172000-0000-4000-8000-000000000010', 'a1172000-0000-4000-8000-00000000000c', now()),
  ('51172000-0000-4000-8000-000000000011', 'a1172000-0000-4000-8000-00000000000c', now());
select pg_temp.as_('a1172000-0000-4000-8000-00000000000c', '51172000-0000-4000-8000-000000000010');
select public.device_sign_in('phone', 'Ohvara app on iPhone', null);
select pg_temp.as_('a1172000-0000-4000-8000-00000000000c', '51172000-0000-4000-8000-000000000011');
select is((public.device_sign_in('phone', 'Ohvara app on iPad', null) ->> 'replaced')::int, 0, 't1 a test account''s second phone replaces nothing');
reset role;
select is((select count(*) from auth.sessions where id in ('51172000-0000-4000-8000-000000000010', '51172000-0000-4000-8000-000000000011')), 2::bigint, 't2 both test-account phones stay signed in');

select * from finish();
rollback;
