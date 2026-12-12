-- p1136_dialer_zones — pgTAP checks for 312_p1136_dialer_zones.sql: when a state's calling window shuts (Sundays, DST,
-- a state across two zones); the Dialer calls whoever's window shuts first, ahead of fewer tries; my_dialer_hours gives
-- the rules and, when nobody can be called, when the next person can; anon is locked out.
--
-- RUN: `npm run test:sql -- supabase/tests/p1136_dialer_zones.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', 'a1136000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated', 'p1136_a@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', 'Ana Agent'), now(), now();
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago' where id = 'a1136000-0000-4000-8000-00000000000a';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.rows(pfx text, n int, st text) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('first', 'P' || chr(64 + g), 'last', 'Q', 'phone', pfx || g, 'state', st)) from generate_series(1, n) g
$$;
-- ── a. when the window shuts (made-up state codes, rolled back) ─────────────────────────────────────────────────────
insert into public.state_call_rules (state, tz, call_start, call_end, sun_start, sun_end) values
  ('QA', array['America/New_York'], '08:00', '21:00', null, null),
  ('QB', array['America/Chicago'], '09:00', '21:00', '12:00', '18:00'),
  ('QC', array['America/Los_Angeles'], '08:00', '21:00', null, null),
  ('QD', array['America/New_York', 'America/Chicago'], '08:00', '20:00', null, null),
  ('QE', array['America/Phoenix'], '08:00', '21:00', null, null);
create function pg_temp.shut(st text, at_ timestamptz) returns timestamptz language sql as $$
  select public.call_window_close(r, at_) from public.state_call_rules r where r.state = st
$$;
select is(pg_temp.shut('QA', '2026-12-08 15:00Z'), '2026-12-09 02:00Z'::timestamptz, 'a1 Eastern 9 PM in winter is 02:00 UTC');
select is(pg_temp.shut('QB', '2026-12-06 17:00Z'), '2026-12-07 00:00Z'::timestamptz, 'a2 a Sunday rule shuts at its Sunday time');
select is(pg_temp.shut('QC', '2026-03-08 20:00Z'), '2026-03-09 04:00Z'::timestamptz, 'a3 on the spring-forward day Pacific 9 PM is daylight time');
select is(pg_temp.shut('QD', '2026-12-08 15:00Z'), '2026-12-09 01:00Z'::timestamptz, 'a4 a state across two zones shuts with its earliest zone');
select is(pg_temp.shut('QE', '2026-07-08 15:00Z'), '2026-07-09 04:00Z'::timestamptz, 'a5 Arizona keeps standard time in summer');

-- ── b. the queue: whoever's window shuts first ─────────────────────────────────────────────────────────────────────
select pg_temp.as_owner();
insert into public.recovery_config (id) values (true) on conflict do nothing;
update public.recovery_config set reactivation_live = true, sms_live = false, dialer_live = true;
insert into public.state_call_rules (state, tz, call_start, call_end) values
  ('TX', array['America/Chicago'], '00:00', '23:59:59'), ('CA', array['America/Los_Angeles'], '00:00', '23:59:59')
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = null, sun_end = null;
insert into public.agent_lead_settings (agent_id, states, licensed_states, licensed_at)
values ('a1136000-0000-4000-8000-00000000000a', '{TX,CA}', '{TX,CA}', now())
on conflict (agent_id) do update set states = excluded.states, licensed_states = excluded.licensed_states;
select public.reactivation_card_record('a1136000-0000-4000-8000-00000000000a', 'pm_a', 'fp_p1136', 'credit', 'visa', '4242', 'ok');
create temp table p1136_l (k text, r jsonb);
grant all on p1136_l to authenticated;
select pg_temp.as_user('a1136000-0000-4000-8000-00000000000a');
insert into p1136_l select 'one', public.reactivation_create('Both coasts', pg_temp.rows('512713600', 2, 'TX') || pg_temp.rows('310713600', 2, 'CA'),
                                                            true, 'p1100-draft', 'mortgage_protection');
select pg_temp.as_owner();
insert into public.dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at) values ('a1136000-0000-4000-8000-00000000000a', 'active', 0, 1500, 500, public.billing_today(), public.billing_today() + 7, now()) on conflict (agent_id) do nothing;  -- P1157: campaigns run on the weekly plan
select public.reactivation_start_list((r ->> 'list_id')::uuid, 'a1136000-0000-4000-8000-00000000000a') from p1136_l;
delete from public.dialer_subscriptions where agent_id = 'a1136000-0000-4000-8000-00000000000a' and price_cents = 0;  -- P1157: only to start the list; this test starts the plan itself
select pg_temp.as_user('a1136000-0000-4000-8000-00000000000a');
select public.dialer_subscribe();
select public.reactivation_set_mode((r ->> 'list_id')::uuid, 'dialer') from p1136_l;
select pg_temp.as_owner();
-- Which state's window shuts first right now (Texas's midnight is two hours before California's, unless the date differs).
create temp table p1136_first as
  select r.state from public.state_call_rules r where r.state in ('TX', 'CA') order by public.call_window_close(r, now()) limit 1;
-- The first-to-shut state has already had a try (on an earlier day): it still goes first.
update public.reactivation_contacts set dial_tries = 1, dial_last_at = now() - interval '3 days'
 where agent_id = 'a1136000-0000-4000-8000-00000000000a' and state = (select state from p1136_first);
insert into public.deedstone_numbers (id, phone, label) values ('c1136000-0000-4000-8000-000000000001', '+12145551136', 'Dallas 1136');
insert into public.deedstone_agent_lines (agent_id, number_id, call_phone) values ('a1136000-0000-4000-8000-00000000000a', 'c1136000-0000-4000-8000-000000000001', '+15125550136')
on conflict (agent_id) do update set number_id = excluded.number_id, call_phone = excluded.call_phone;
create temp table p1136_s (k text, r jsonb);
insert into p1136_s select 'open', public.dialer_session_open('a1136000-0000-4000-8000-00000000000a', 'desktop');
select public.dialer_agent_on((select (r ->> 'session_id')::uuid from p1136_s), 'CA1136');
insert into p1136_s select 'c1', public.dialer_claim_next((select (r ->> 'session_id')::uuid from p1136_s where k = 'open'));
select is((select c.state from public.reactivation_contacts c where c.phone = (select r ->> 'phone' from p1136_s where k = 'c1') and c.agent_id = 'a1136000-0000-4000-8000-00000000000a'),
          (select state from p1136_first), 'b1 the state whose window shuts first is called first, ahead of fewer tries');

-- ── c. my_dialer_hours ─────────────────────────────────────────────────────────────────────────────────────────────
select public.dialer_call_done((select (r ->> 'call_id')::uuid from p1136_s where k = 'c1'), 'completed', 'machine_start', 0);
select public.dialer_session_end((select (r ->> 'session_id')::uuid from p1136_s where k = 'open'), 'stopped');
-- Everyone tried today: nobody can be called until tomorrow in their own zone.
update public.reactivation_contacts set dial_tries = 1, dial_last_at = now() where agent_id = 'a1136000-0000-4000-8000-00000000000a';
select pg_temp.as_user('a1136000-0000-4000-8000-00000000000a');
select is((public.my_dialer() ->> 'ready')::int, 0, 'c1 nobody can be called right now');
create temp table p1136_h as select public.my_dialer_hours() h;
select ok((select jsonb_array_length(h -> 'rules') >= 2 from p1136_h), 'c2 the calling rules come back');
select is((select (h ->> 'waiting')::int from p1136_h), 4, 'c3 four people are still waiting');
select ok((select (h ->> 'next_open')::timestamptz > now() and (h ->> 'next_open')::timestamptz <= now() + interval '1 day' from p1136_h),
          'c4 the next one opens tomorrow, in their own zone');
select is((select h ->> 'next_state' from p1136_h), 'TX', 'c5 Texas reaches tomorrow first');
select pg_temp.as_anon();
select throws_ok($$ select public.my_dialer_hours() $$, '42501', null, 'c6 anon is locked out');

select * from finish();
rollback;
