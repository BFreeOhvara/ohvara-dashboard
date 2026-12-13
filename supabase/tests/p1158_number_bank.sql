-- p1158_number_bank — pgTAP checks for 322_p1158_number_bank.sql: a new agent on the plan is silently given a home
-- number in their area code (none → a Suggested buy, filled when one is bought); the Dialer's caller ID follows local
-- presence (home on an area match → pool same area code → same state → home → any); a number at the 75/day cap rotates
-- to the next; a lead who answered keeps the number they saw (Dialer and portal Call); a call back rings the agent who
-- last called that person from that number, never another agent; nobody matched → neutral, with an alert to the one
-- agent who owns the lead; a main number with no match still goes to the VA desk; a sharp answer-rate drop rests a
-- number; retiring a home number re-homes the agent; buying is off by default; anon and agents are locked out.
--
-- RUN: `npm run test:sql -- supabase/tests/p1158_number_bank.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1158000-0000-4000-8000-00000000000a'::uuid, 'p1158_a@example.invalid', 'Ana Agent', 'agent'),
               ('a1158000-0000-4000-8000-00000000000c'::uuid, 'p1158_c@example.invalid', 'Cal Other', 'agent'),
               ('a1158000-0000-4000-8000-00000000000e'::uuid, 'p1158_e@example.invalid', 'Eve Florida', 'agent'),
               ('a1158000-0000-4000-8000-00000000000f'::uuid, 'p1158_f@example.invalid', 'Fay Alaska', 'agent'),
               ('a1158000-0000-4000-8000-00000000000d'::uuid, 'p1158_d@example.invalid', 'Dee Admin', 'admin')) u(id, email, name, role);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago'
 where id in ('a1158000-0000-4000-8000-00000000000a', 'a1158000-0000-4000-8000-00000000000c', 'a1158000-0000-4000-8000-00000000000e', 'a1158000-0000-4000-8000-00000000000f');
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1158000-0000-4000-8000-00000000000d';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.num(p text) returns uuid language sql as $$ select id from public.deedstone_numbers where phone = p $$;
create function pg_temp.home(a uuid) returns text language sql as $$ select (public.bank_home_of(a)).phone $$;
create function pg_temp.pick(a uuid, ph text, st text) returns text language sql as $$ select (public.bank_pick(a, ph, st)).phone $$;
create function pg_temp.fill(p text, n int) returns void language sql as $$
  insert into public.deedstone_number_use (number_id, kind, agent_id) select pg_temp.num(p), 'dialer', null from generate_series(1, n)
$$;

select pg_temp.as_owner();
insert into public.recovery_config (id) values (true) on conflict do nothing;
update public.recovery_config set reactivation_live = true, sms_live = false, dialer_live = true;
insert into public.state_call_rules (state, tz, call_start, call_end) values ('TX', array['America/Chicago'], '00:00', '23:59:59')
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = null, sun_end = null;
insert into public.agent_lead_settings (agent_id, states, licensed_states, licensed_at) values
  ('a1158000-0000-4000-8000-00000000000a', '{TX}', '{TX}', now()), ('a1158000-0000-4000-8000-00000000000e', '{FL}', '{FL}', now()),
  ('a1158000-0000-4000-8000-00000000000f', '{AK}', '{AK}', now())
on conflict (agent_id) do update set states = excluded.states, licensed_states = excluded.licensed_states;
select public.reactivation_card_record('a1158000-0000-4000-8000-00000000000a', 'pm_a', 'fp_p1158', 'credit', 'visa', '4242', 'ok');

-- The main Kinward line we own today (469), plus a bank: two Dallas 214s, an Austin 512 (TX) and a Miami 305 (FL).
insert into public.deedstone_numbers (phone, label) values ('+14695558416', 'Kinward main');
insert into public.deedstone_numbers (phone, pool, state, twilio_sid, created_at) values
  ('+12145550001', 'bank', 'TX', 'PN' || repeat('1', 32), now() - interval '4 minutes'),
  ('+12145550002', 'bank', 'TX', 'PN' || repeat('2', 32), now() - interval '3 minutes'),
  ('+15125550003', 'bank', 'TX', 'PN' || repeat('3', 32), now() - interval '2 minutes'),
  ('+13055550004', 'bank', 'FL', 'PN' || repeat('4', 32), now() - interval '1 minutes');
insert into public.deedstone_agent_lines (agent_id, number_id, call_phone) values
  ('a1158000-0000-4000-8000-00000000000a', pg_temp.num('+14695558416'), '+12145550137'),
  ('a1158000-0000-4000-8000-00000000000c', pg_temp.num('+14695558416'), '+12145550138'),
  ('a1158000-0000-4000-8000-00000000000e', null, '+13055550139'),
  ('a1158000-0000-4000-8000-00000000000f', null, '+19075550140');

-- ── a. silent home numbers ──────────────────────────────────────────────────────────────────────────────────────────
select is((select buy_live from public.number_bank_settings where id), false, 'a1 buying is off until Brayden turns it on');
select is((select daily_cap from public.number_bank_settings where id), 75, 'a2 each number is capped at 75 calls a day');
create temp table t (k text, r jsonb);
grant all on t to authenticated;
select pg_temp.as_user('a1158000-0000-4000-8000-00000000000a');
insert into t select 'list', public.reactivation_create('Bank', jsonb_build_array(
  jsonb_build_object('first', 'Lou', 'last', 'Local', 'phone', '2145551001', 'state', 'TX'),
  jsonb_build_object('first', 'Hal', 'last', 'Houston', 'phone', '7135551002', 'state', 'TX')), true, 'p1100-draft', 'mortgage_protection');
select pg_temp.as_owner();
insert into public.dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at) values ('a1158000-0000-4000-8000-00000000000a', 'active', 0, 1500, 500, public.billing_today(), public.billing_today() + 7, now()) on conflict (agent_id) do nothing;
select public.reactivation_start_list((r ->> 'list_id')::uuid, 'a1158000-0000-4000-8000-00000000000a') from t where k = 'list';
select is(pg_temp.home('a1158000-0000-4000-8000-00000000000a'), '+12145550001', 'a3 starting the plan silently gives a home number in their cell''s area code');
select is((select count(*)::int from public.number_bank_log where action = 'home_assign' and agent_id = 'a1158000-0000-4000-8000-00000000000a'), 1, 'a4 the assignment is logged');
insert into public.dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at) values
  ('a1158000-0000-4000-8000-00000000000e', 'active', 0, 1500, 500, public.billing_today(), public.billing_today() + 7, now()),
  ('a1158000-0000-4000-8000-00000000000f', 'active', 0, 1500, 500, public.billing_today(), public.billing_today() + 7, now());
select is(pg_temp.home('a1158000-0000-4000-8000-00000000000e'), '+13055550004', 'a5 a Miami agent gets the 305 number');
select is(pg_temp.home('a1158000-0000-4000-8000-00000000000f'), null, 'a6 no number in Alaska: no home yet');
select is((select count(*)::int from public.number_suggestions where status = 'open' and reason = 'home' and area_code = '907'), 1,
  'a7 ... and a Suggested buy for area code 907 instead');
select ok((select bool_and((public.bank_home_of(x)).phone is distinct from '+12145550001') from unnest(array[
  'a1158000-0000-4000-8000-00000000000e'::uuid, 'a1158000-0000-4000-8000-00000000000f'::uuid]) x), 'a8 a home number belongs to one agent');

-- ── b. caller ID per Dialer call ────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.pick('a1158000-0000-4000-8000-00000000000a', '+12145559999', 'TX'), '+12145550001', 'b1 same area code as the home number: the home number');
select ok(pg_temp.pick('a1158000-0000-4000-8000-00000000000a', '+17135559999', 'TX') in ('+12145550002', '+15125550003'),
  'b2 no 713 number: a Texas pool number');
select is(pg_temp.pick('a1158000-0000-4000-8000-00000000000a', '+13055559999', 'FL'), '+12145550001',
  'b3 305 is Eve''s home number, never a pool number for Ana: Ana''s own home number');
select is(pg_temp.pick('a1158000-0000-4000-8000-00000000000a', '+12065559999', 'WA'), '+12145550001', 'b4 nothing matches: the agent''s own number');
select pg_temp.fill('+12145550001', 75);
select is(pg_temp.pick('a1158000-0000-4000-8000-00000000000a', '+12145559999', 'TX'), '+12145550002', 'b5 the home number hit 75 today: the next 214 number');
select pg_temp.fill('+12145550002', 75);
select is(pg_temp.pick('a1158000-0000-4000-8000-00000000000a', '+12145559999', 'TX'), '+15125550003', 'b6 both 214s full: same state');
select pg_temp.fill('+15125550003', 75);
select is(pg_temp.pick('a1158000-0000-4000-8000-00000000000a', '+12145559999', 'TX'), null, 'b7 everything full: no bank number (the old number is used)');
delete from public.deedstone_number_use;

-- End to end: the Dialer's next call goes out from the picked number and counts against it.
select pg_temp.as_user('a1158000-0000-4000-8000-00000000000a');
select public.reactivation_set_mode((select (r ->> 'list_id')::uuid from t where k = 'list'), 'dialer');
select pg_temp.as_owner();
insert into t select 'open', public.dialer_session_open('a1158000-0000-4000-8000-00000000000a', 'desktop');
select public.dialer_agent_on((select (r ->> 'session_id')::uuid from t where k = 'open'), 'CAagent');
create function pg_temp.sess() returns uuid language sql as $$ select (r ->> 'session_id')::uuid from t where k = 'open' $$;
create function pg_temp.cid(k_ text) returns uuid language sql as $$ select (r ->> 'call_id')::uuid from t where k = k_ $$;
insert into t select 'c1', public.dialer_claim_next(pg_temp.sess());
select is((select r ->> 'from' from t where k = 'c1'), '+12145550001', 'b8 the Dialer calls a 214 lead from the 214 home number');
select is((select from_number from public.dialer_calls where id = pg_temp.cid('c1')), '+12145550001', 'b9 ... saved on the call');
select is(public.deedstone_today(pg_temp.num('+12145550001')), 1, 'b10 ... and counted toward its 75');
select is((select r ->> 'from' from t where k = 'open'), '+14695558416', 'b11 the agent''s own leg still uses their Kinward line');

-- ── c. sticky per lead ──────────────────────────────────────────────────────────────────────────────────────────────
select public.dialer_call_sid(pg_temp.cid('c1'), 'CAline1');
insert into t select 'h1', public.dialer_human(pg_temp.cid('c1'), 'human');
select is((select number_id from public.lead_numbers where agent_id = 'a1158000-0000-4000-8000-00000000000a' and phone = '+12145551001'),
  pg_temp.num('+12145550001'), 'c1 the lead answered: the number they saw is kept for them');
select pg_temp.fill('+12145550001', 80);
select is(pg_temp.pick('a1158000-0000-4000-8000-00000000000a', '+12145551001', 'TX'), '+12145550001',
  'c2 a later Dialer call to them uses the same number, even past the cap');
select ok(pg_temp.pick('a1158000-0000-4000-8000-00000000000a', '+12145551001', 'TX') <> coalesce(pg_temp.pick('a1158000-0000-4000-8000-00000000000a', '+12145558888', 'TX'), ''),
  'c3 a new lead in the same area code rotates off the full number');
delete from public.deedstone_number_use where kind = 'dialer' and agent_id is null;
select public.dialer_call_done(pg_temp.cid('c1'), 'completed', 'human', 60);
select public.dialer_call_outcome('a1158000-0000-4000-8000-00000000000a', pg_temp.cid('c1'), 'follow_up');
select public.dialer_session_end(pg_temp.sess(), 'stopped', 'a1158000-0000-4000-8000-00000000000a');
insert into t select 'pc', public.deedstone_call_begin('a1158000-0000-4000-8000-00000000000a', (select (r ->> 'lead_id')::uuid from t where k = 'h1'), null);
select is((select r ->> 'from' from t where k = 'pc'), '+12145550001', 'c4 a portal Call to that lead uses the number they already know');
update public.deedstone_calls set status = 'ended' where id = (select (r ->> 'call_id')::uuid from t where k = 'pc');
-- A client with no number yet gets the agent's home number on a portal Call.
insert into public.leads (id, assigned_rep_id, phone, state, contact_name, business_name, qualifier_answers) values
  ('b1158000-0000-4000-8000-000000000001', 'a1158000-0000-4000-8000-00000000000a', '8175550123', 'TX', 'Fort Worth Client', 'Fort Worth Client',
   jsonb_build_object('consent_at', now()));
insert into t select 'pc2', public.deedstone_call_begin('a1158000-0000-4000-8000-00000000000a', 'b1158000-0000-4000-8000-000000000001', null);
select is((select r ->> 'from' from t where k = 'pc2'), '+12145550001', 'c5 a client with no number yet: the agent''s home number');
update public.deedstone_calls set status = 'live' where id = (select (r ->> 'call_id')::uuid from t where k = 'pc2');
select is((select number_id from public.lead_numbers where phone = '+18175550123'), pg_temp.num('+12145550001'), 'c6 once they talk, it sticks');
update public.deedstone_calls set status = 'ended' where id = (select (r ->> 'call_id')::uuid from t where k = 'pc2');

-- ── d. callbacks ────────────────────────────────────────────────────────────────────────────────────────────────────
-- Cal called the same person from the same number 20 days ago; Ana's Dialer call is the latest.
insert into public.deedstone_calls (agent_id, number_id, from_number, client_phone, status, direction, created_at)
values ('a1158000-0000-4000-8000-00000000000c', pg_temp.num('+12145550001'), '+12145550001', '+12145551001', 'ended', 'out', now() - interval '20 days');
select is((public.team_through_take('+12145551001', '+12145550001', 'CAin1') ->> 'team_number')::boolean, true, 'd1 a call back to a bank number takes the agent-line path');
insert into t select 'in1', public.team_inbound_start('CAin1', '+12145551001', '+12145550001');
select is((select agent_id from public.deedstone_calls where inbound_sid = 'CAin1'), 'a1158000-0000-4000-8000-00000000000a'::uuid,
  'd2 it rings the agent who last called them from it (Ana, not Cal)');
select is((select r ->> 'agent_phone' from t where k = 'in1'), '+12145550137', 'd3 ... on Ana''s Call my phone number');
select is((select r ->> 'notice' from t where k = 'in1'), 'false', 'd4 no team-monitoring notice for an agent not on a team');
select is((public.team_inbound_start('CAin1', '+12145551001', '+12145550001') ->> 'again')::boolean, true, 'd5 a retried webhook doesn''t ring twice');
-- Cal called them more recently, but from another number: a call to Ana's number still goes to Ana.
insert into public.deedstone_calls (agent_id, number_id, from_number, client_phone, status, direction, created_at)
values ('a1158000-0000-4000-8000-00000000000c', pg_temp.num('+15125550003'), '+15125550003', '+12145551001', 'ended', 'out', now() - interval '1 minute');
select is((select x.agent_id from public.bank_callback_agent(pg_temp.num('+12145550001'), '+12145551001') x), 'a1158000-0000-4000-8000-00000000000a'::uuid,
  'd6 never the wrong agent: each number answers for its own calls');
select is((select x.agent_id from public.bank_callback_agent(pg_temp.num('+15125550003'), '+12145551001') x), 'a1158000-0000-4000-8000-00000000000c'::uuid,
  'd7 ... and the 512 number rings Cal');
-- Nobody we know.
insert into t select 'in2', public.team_inbound_start('CAin2', '+16025550000', '+12145550002');
select ok((select (r ->> 'neutral')::boolean and r ->> 'call_id' is null from t where k = 'in2'), 'd8 an unknown caller: the neutral greeting, nobody rung');
select ok((select not (r ? 'agent_name') from t where k = 'in2'), 'd9 ... with no names');
-- Ana's own lead calls a number nobody called them from: neutral greeting, and Ana gets a missed-call alert.
insert into t select 'in3', public.team_inbound_start('CAin3', '+18175550123', '+12145550002');
select ok((select (r ->> 'neutral')::boolean and r ->> 'call_id' is not null from t where k = 'in3'), 'd10 a known lead with no match: neutral greeting, message kept');
select is((select count(*)::int from public.notifications where profile_id = 'a1158000-0000-4000-8000-00000000000a' and type = 'bank_missed_call'), 1,
  'd11 ... and the agent whose lead it is gets a missed-call alert');
select is((public.team_through_take('+16025550000', '+14695558416', 'CAin4') ->> 'team_number')::boolean, false,
  'd12 the main line with no match still goes to the VA desk');
select is((select x.agent_id from public.bank_callback_agent(pg_temp.num('+13055550004'), '+19995550000') x), 'a1158000-0000-4000-8000-00000000000e'::uuid,
  'd13 a stranger calling Eve''s home number rings Eve (it is her line)');

-- ── e. resting, buying, retiring, leaving ───────────────────────────────────────────────────────────────────────────
-- 512: 40 calls last week at 50% answered, then 40 in the last 2 days at 10%.
insert into public.dialer_calls (session_id, agent_id, contact_id, list_id, phone, from_number, status, created_at)
select pg_temp.sess(), 'a1158000-0000-4000-8000-00000000000a', c.id, c.list_id, c.phone, '+15125550003',
       case when g % 2 = 0 then 'completed' else 'no_answer' end, now() - interval '5 days'
  from public.reactivation_contacts c, generate_series(1, 40) g where c.phone = '+17135551002';
insert into public.dialer_calls (session_id, agent_id, contact_id, list_id, phone, from_number, status, created_at)
select pg_temp.sess(), 'a1158000-0000-4000-8000-00000000000a', c.id, c.list_id, c.phone, '+15125550003',
       case when g % 10 = 0 then 'completed' else 'no_answer' end, now() - interval '1 hour'
  from public.reactivation_contacts c, generate_series(1, 40) g where c.phone = '+17135551002';
select ok(public.bank_rest_check(pg_temp.num('+15125550003')), 'e1 a sharp answer-rate drop rests the number');
select ok((select status = 'resting' and rest_until > now() + interval '71 hours' from public.deedstone_numbers where phone = '+15125550003'),
  'e2 ... for 3 days');
select ok(coalesce(pg_temp.pick('a1158000-0000-4000-8000-00000000000a', '+15125559999', 'TX'), '') <> '+15125550003', 'e3 a resting number isn''t used');
select public.bank_number_saved('+19075550009', 'PN' || repeat('9', 32), 'AK', 115, 'a1158000-0000-4000-8000-00000000000d');
select is(pg_temp.home('a1158000-0000-4000-8000-00000000000f'), '+19075550009', 'e4 the 907 number bought: the waiting Alaska agent gets it');
select is((select count(*)::int from public.number_bank_log where action = 'buy' and cost_cents = 115), 1, 'e5 the buy is logged with its monthly cost');
select public.bank_number_retired(pg_temp.num('+13055550004'), 'a1158000-0000-4000-8000-00000000000d');
select ok(pg_temp.home('a1158000-0000-4000-8000-00000000000e') is null
  and exists (select 1 from public.number_suggestions where status = 'open' and reason = 'home' and agent_id = 'a1158000-0000-4000-8000-00000000000e'),
  'e6 retiring Eve''s number: no home, and a Suggested buy for her');
update public.dialer_subscriptions set status = 'ended' where agent_id = 'a1158000-0000-4000-8000-00000000000a';
select ok((select home_released_at is not null from public.deedstone_agent_lines where agent_id = 'a1158000-0000-4000-8000-00000000000a')
  and pg_temp.home('a1158000-0000-4000-8000-00000000000a') = '+12145550001', 'e7 leaving the plan: released, but callbacks reach Ana for 30 days');

-- ── f. who can see it ───────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1158000-0000-4000-8000-00000000000d');
select ok(jsonb_array_length(public.admin_number_bank() -> 'numbers') >= 5, 'f1 admin sees the bank');
select pg_temp.as_user('a1158000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.admin_number_bank() $$, '42501', null, 'f2 agents never see it');
select throws_ok($$ select public.bank_pick('a1158000-0000-4000-8000-00000000000a', '+12145550000', 'TX') $$, '42501', null, 'f3 agents can''t pick numbers');
select pg_temp.as_anon();
select throws_ok($$ select public.admin_number_bank() $$, '42501', null, 'f4 anon is locked out');

select * from finish();
rollback;
