-- p1139_verified_cell — pgTAP checks for 317_p1139_verified_cell.sql: new agents must verify a cell (never demo, test
-- or admin accounts; accounts that existed at 317 never); the Twilio Verify bookkeeping (bad number, a number another
-- agent holds, the hourly limit, a failed send given back, the cell saved only for the number the code went to, both
-- places set); a headset ('browser') session opens without ringing and only its own agent can join it; a cell is
-- still required to dial; signed-in and signed-out callers can't touch the service functions.
--
-- RUN: `npm run test:sql -- supabase/tests/p1139_verified_cell.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1139000-0000-4000-8000-00000000000a'::uuid, 'p1139_a@example.invalid', 'Ana New'),
               ('a1139000-0000-4000-8000-00000000000b'::uuid, 'p1139_b@example.invalid', 'Bo Other'),
               ('a1139000-0000-4000-8000-00000000000c'::uuid, 'p1139_c@example.invalid', 'Cy Demo'),
               ('a1139000-0000-4000-8000-00000000000e'::uuid, 'p1139_e@example.invalid', 'Ed Test'),
               ('a1139000-0000-4000-8000-00000000000d'::uuid, 'p1139_d@example.invalid', 'Dee Admin'),
               ('a1139000-0000-4000-8000-00000000000f'::uuid, 'p1139_f@example.invalid', 'Flo Old')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, is_test = false, timezone = 'America/Chicago'
 where id in ('a1139000-0000-4000-8000-00000000000a', 'a1139000-0000-4000-8000-00000000000b', 'a1139000-0000-4000-8000-00000000000f');
update public.profiles set role = 'agent', is_active = true, is_demo = true where id = 'a1139000-0000-4000-8000-00000000000c';
update public.profiles set role = 'agent', is_active = true, is_test = true where id = 'a1139000-0000-4000-8000-00000000000e';
update public.profiles set role = 'admin', is_active = true where id = 'a1139000-0000-4000-8000-00000000000d';
-- Flo stands in for an agent who existed when 317 ran (the migration set everyone then to false).
update public.profiles set cell_gate = false where id = 'a1139000-0000-4000-8000-00000000000f';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.must(u uuid) returns boolean language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(u);
  r := public.my_deedstone_phone();
  perform pg_temp.as_owner();
  return (r ->> 'must')::boolean;
end $$;

-- ── a. who must verify ─────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_owner();
select ok((select cell_gate from public.profiles where id = 'a1139000-0000-4000-8000-00000000000a'), 'a1 a new profile is gated by default');
select is(pg_temp.must('a1139000-0000-4000-8000-00000000000a'), true, 'a2 a new agent must verify a cell');
select is(pg_temp.must('a1139000-0000-4000-8000-00000000000c'), false, 'a3 a demo (App Review) agent never');
select is(pg_temp.must('a1139000-0000-4000-8000-00000000000e'), false, 'a4 a test agent never');
select is(pg_temp.must('a1139000-0000-4000-8000-00000000000d'), false, 'a5 an admin never');
select is(pg_temp.must('a1139000-0000-4000-8000-00000000000f'), false, 'a6 an agent from before 317 only gets the locked Dialer');

-- ── b. sending a code ──────────────────────────────────────────────────────────────────────────────────────────────
select is(public.cell_verify_begin('a1139000-0000-4000-8000-00000000000a', '12') ->> 'reason', 'bad_phone', 'b1 a bad number');
select is(public.cell_verify_begin('a1139000-0000-4000-8000-00000000000d', '2145550100') ->> 'reason', 'not_agent', 'b2 only agents');
select is(public.cell_verify_begin('a1139000-0000-4000-8000-00000000000c', '2145550100') ->> 'reason', 'demo', 'b3 a demo account sends nothing');
insert into public.deedstone_agent_lines (agent_id, call_phone, call_phone_at) values ('a1139000-0000-4000-8000-00000000000b', '+15125550139', now());
select is(public.cell_verify_begin('a1139000-0000-4000-8000-00000000000a', '(512) 555-0139') ->> 'reason', 'taken', 'b4 a number another agent holds');
select is(public.cell_verify_begin('a1139000-0000-4000-8000-00000000000a', '(214) 555-0100'),
          '{"ok": true, "phone": "+12145550100"}'::jsonb, 'b5 ok: the number in E.164');
select is((select pending_phone from public.deedstone_agent_lines where agent_id = 'a1139000-0000-4000-8000-00000000000a'), '+12145550100', 'b6 the number waits for its code');
select public.cell_verify_begin('a1139000-0000-4000-8000-00000000000a', '2145550100') from generate_series(1, 4);
select is(public.cell_verify_begin('a1139000-0000-4000-8000-00000000000a', '2145550100') ->> 'reason', 'too_many', 'b7 five an hour, then no');
select public.cell_verify_unsend('a1139000-0000-4000-8000-00000000000a');
select is(public.cell_verify_begin('a1139000-0000-4000-8000-00000000000a', '2145550100') ->> 'ok', 'true', 'b8 a failed send gives the try back');
select is(public.my_deedstone_phone() ->> 'phone', null, 'b9 nothing saved yet');

-- ── c. the code was right ──────────────────────────────────────────────────────────────────────────────────────────
select is(public.cell_verify_pending('a1139000-0000-4000-8000-00000000000a') ->> 'phone', '+12145550100', 'c1 pending reads the number');
select is(public.cell_verify_wrong('a1139000-0000-4000-8000-00000000000a'), 1, 'c2 a wrong code is counted');
select is(public.cell_verify_done('a1139000-0000-4000-8000-00000000000a', '+19725550100') ->> 'reason', 'no_code', 'c3 only the number the code went to');
select is(public.cell_verify_done('a1139000-0000-4000-8000-00000000000a', '+12145550100') ->> 'ok', 'true', 'c4 verified');
select is((select call_phone from public.deedstone_agent_lines where agent_id = 'a1139000-0000-4000-8000-00000000000a'), '+12145550100', 'c5 the Dialer cell is set');
select is((select phone from public.profiles where id = 'a1139000-0000-4000-8000-00000000000a'), '+12145550100', 'c6 live transfers ring it too');
select is((select pending_phone from public.deedstone_agent_lines where agent_id = 'a1139000-0000-4000-8000-00000000000a'), null, 'c7 nothing left waiting');

-- ── d. headset sessions ────────────────────────────────────────────────────────────────────────────────────────────
insert into public.recovery_config (id) values (true) on conflict do nothing;
update public.recovery_config set dialer_live = true;
insert into public.deedstone_numbers (id, phone, label) values ('c1139000-0000-4000-8000-000000000001', '+12145551139', 'Dallas 1139');
insert into public.dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end)
values ('a1139000-0000-4000-8000-00000000000a', 'active', 9900, 1500, 500, current_date, current_date + 30),
       ('a1139000-0000-4000-8000-00000000000f', 'active', 9900, 1500, 500, current_date, current_date + 30);
create temp table t (k text, r jsonb);
insert into t select 'open', public.dialer_session_open('a1139000-0000-4000-8000-00000000000a', 'browser');
select is((select r ->> 'ok' from t), 'true', 'd1 a headset session opens');
select is((select via || '/' || status from public.dialer_sessions where id = (select (r ->> 'session_id')::uuid from t)), 'browser/ringing_agent', 'd2 browser, waiting for the browser');
select is(public.dialer_browser_on((select (r ->> 'session_id')::uuid from t), 'a1139000-0000-4000-8000-00000000000b', 'CAx') ->> 'ok', 'false', 'd3 another agent can’t join it');
select is(public.dialer_browser_on((select (r ->> 'session_id')::uuid from t), 'a1139000-0000-4000-8000-00000000000a', 'CAbrowser') ->> 'ok', 'true', 'd4 its own agent joins');
select is((select status from public.dialer_sessions where id = (select (r ->> 'session_id')::uuid from t)), 'live', 'd5 live once joined');
select is(public.dialer_session_open('a1139000-0000-4000-8000-00000000000f', 'browser') ->> 'reason', 'no_cell', 'd6 no verified cell, no dialing (any mode)');

-- ── e. locked doors ────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1139000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.cell_verify_done('a1139000-0000-4000-8000-00000000000a', '+12145550100') $$, '42501', null, 'e1 an agent can’t mark their own cell verified');
select pg_temp.as_anon();
select throws_ok($$ select public.dialer_browser_on('d1139000-0000-4000-8000-000000000001', 'a1139000-0000-4000-8000-00000000000a', 'CA') $$, '42501', null, 'e2 signed out: no');

select * from finish();
rollback;
