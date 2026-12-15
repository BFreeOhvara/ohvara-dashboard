-- p1182_dialer_lines — pgTAP checks for 338_p1182_dialer_lines.sql: my_dialer() 'lines' lists each line being dialed with name,
-- state and last four digits only; an ended line stays visible ten seconds with its result; when someone answers, the
-- card carries the full lead and the rows go away.
--
-- RUN: `npm run test:sql -- supabase/tests/p1182_dialer_lines.sql` (PGlite, in memory). Never against live.

-- RUN: `npm run test:sql -- supabase/tests/p1182_two_lines.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1182000-0000-4000-8000-00000000000a'::uuid, 'p1182_a@example.invalid', 'Ana Agent'),
               ('a1182000-0000-4000-8000-00000000000d'::uuid, 'p1182_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago' where id = 'a1182000-0000-4000-8000-00000000000a';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1182000-0000-4000-8000-00000000000d';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.rows(pfx text, n int) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('first', 'P' || g, 'last', 'Q', 'phone', pfx || lpad(g::text, 2, '0'), 'state', 'TX')) from generate_series(1, n) g
$$;

select pg_temp.as_owner();
insert into public.recovery_config (id) values (true) on conflict do nothing;
update public.recovery_config set reactivation_live = true, sms_live = false, dialer_live = true;
insert into public.state_call_rules (state, tz, call_start, call_end) values ('TX', array['America/Chicago'], '00:00', '23:59:59')
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = null, sun_end = null;
insert into public.agent_lead_settings (agent_id, states, licensed_states, licensed_at)
values ('a1182000-0000-4000-8000-00000000000a', '{TX}', '{TX}', now())
on conflict (agent_id) do update set states = excluded.states, licensed_states = excluded.licensed_states;
select public.reactivation_card_record('a1182000-0000-4000-8000-00000000000a', 'pm_a', 'fp_p1182', 'credit', 'visa', '4242', 'ok');
insert into public.deedstone_numbers (id, phone, label) values ('c1182000-0000-4000-8000-000000000001', '+12145551182', 'Dallas 1182');
insert into public.deedstone_agent_lines (agent_id, number_id, call_phone) values ('a1182000-0000-4000-8000-00000000000a', 'c1182000-0000-4000-8000-000000000001', '+15125550137')
on conflict (agent_id) do update set number_id = excluded.number_id, call_phone = excluded.call_phone;

create temp table t (k text, r jsonb);
grant all on t to authenticated;
select pg_temp.as_user('a1182000-0000-4000-8000-00000000000a');
insert into t select 'list', public.reactivation_create('Two lines', pg_temp.rows('51271820', 12), true, 'p1100-draft', 'mortgage_protection');
select pg_temp.as_owner();
insert into public.dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at) values ('a1182000-0000-4000-8000-00000000000a', 'active', 0, 1500, 500, public.billing_today(), public.billing_today() + 7, now()) on conflict (agent_id) do nothing;  -- P1157: campaigns run on the weekly plan
select public.reactivation_start_list((r ->> 'list_id')::uuid, 'a1182000-0000-4000-8000-00000000000a') from t where k = 'list';
delete from public.dialer_subscriptions where agent_id = 'a1182000-0000-4000-8000-00000000000a' and price_cents = 0;  -- P1157: only to start the list; this test starts the plan itself
select pg_temp.as_user('a1182000-0000-4000-8000-00000000000a');
select public.dialer_subscribe();
select public.reactivation_set_mode((select (r ->> 'list_id')::uuid from t where k = 'list'), 'dialer');

select pg_temp.as_owner();
insert into t select 'open', public.dialer_session_open('a1182000-0000-4000-8000-00000000000a', 'desktop');
select public.dialer_agent_on((select (r ->> 'session_id')::uuid from t where k = 'open'), 'CAagent');
create function pg_temp.sess() returns uuid language sql as $$ select (r ->> 'session_id')::uuid from t where k = 'open' $$;
insert into t select 'c1', public.dialer_claim_next(pg_temp.sess());
insert into t select 'c2', public.dialer_claim_next(pg_temp.sess());
create function pg_temp.cid(k_ text) returns uuid language sql as $$ select (r ->> 'call_id')::uuid from t where k = k_ $$;

select pg_temp.as_user('a1182000-0000-4000-8000-00000000000a');
-- a. two lines ringing: both show name + state + last 4 only, no full number anywhere
select is(jsonb_array_length(public.my_dialer() -> 'lines'), 2, 'a1 two lines ringing = two rows');
select is((select count(*)::int from jsonb_array_elements(public.my_dialer() -> 'lines') x where x ->> 'status' = 'dialing' and x ->> 'name' = 'P1 Q'
          or x ->> 'status' = 'dialing' and x ->> 'name' = 'P2 Q'), 2, 'a2 each ringing row carries the lead name');
select ok((public.my_dialer() -> 'lines')::text not like '%+1512%' and (public.my_dialer() -> 'lines')::text not like '%5127182%', 'a3 the full number never leaves the server while ringing');
select ok((select bool_and((x ->> 'last4') ~ '^[0-9]{4}$' and x ->> 'state' = 'TX') from jsonb_array_elements(public.my_dialer() -> 'lines') x), 'a4 last four digits and state ride along');

-- b. one line ends with no answer: it stays visible as No answer
select pg_temp.as_owner();
select public.dialer_call_done(pg_temp.cid('c1'), 'no-answer', null, null);
select pg_temp.as_user('a1182000-0000-4000-8000-00000000000a');
select is((select x ->> 'status' from jsonb_array_elements(public.my_dialer() -> 'lines') x where x ->> 'call_id' = pg_temp.cid('c1')::text), 'no_answer', 'b1 the ended line shows no_answer');
select is((select count(*)::int from jsonb_array_elements(public.my_dialer() -> 'lines') x where x ->> 'status' = 'dialing'), 1, 'b2 the other line is still ringing');

-- c. a person answers: the card has the full lead, the other line is cancelled
select pg_temp.as_owner();
select public.dialer_human(pg_temp.cid('c2'), 'human');
select pg_temp.as_user('a1182000-0000-4000-8000-00000000000a');
select is(public.my_dialer() -> 'call' ->> 'status', 'connected', 'c1 the call is connected');
select ok((public.my_dialer() -> 'call' ->> 'phone') ~ '^\+1[0-9]{10}$' and (public.my_dialer() -> 'call' ->> 'name') like 'P_ Q' and (public.my_dialer() -> 'call' ->> 'tries') = '1', 'c2 the card has name, full phone and tries');
select ok(jsonb_array_length(public.my_dialer() -> 'lines') = 0, 'c3 no ringing rows once someone is on the line');
select * from finish();
rollback;
