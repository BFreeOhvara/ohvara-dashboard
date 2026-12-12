-- p1137_two_lines — pgTAP checks for 315_p1137_two_lines.sql: Lines at once defaults to 2; two leads ring together and a
-- third waits; the first person to answer joins and the other ringing line comes back to be cancelled; a cancelled line
-- gives the lead its try back; a second person answering while the agent talks is an abandon (Callback needed, stays in
-- the campaign); under 3% abandons keeps 2 lines, over 3% drops to 1 line for the day and admins get a note; the drop
-- ends the next day; admin can set 1 or 2 (3 is locked); agents never get the setting; anon is locked out.
--
-- RUN: `npm run test:sql -- supabase/tests/p1137_two_lines.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1137000-0000-4000-8000-00000000000a'::uuid, 'p1137_a@example.invalid', 'Ana Agent'),
               ('a1137000-0000-4000-8000-00000000000d'::uuid, 'p1137_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago' where id = 'a1137000-0000-4000-8000-00000000000a';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1137000-0000-4000-8000-00000000000d';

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
values ('a1137000-0000-4000-8000-00000000000a', '{TX}', '{TX}', now())
on conflict (agent_id) do update set states = excluded.states, licensed_states = excluded.licensed_states;
select public.reactivation_card_record('a1137000-0000-4000-8000-00000000000a', 'pm_a', 'fp_p1137', 'credit', 'visa', '4242', 'ok');
insert into public.deedstone_numbers (id, phone, label) values ('c1137000-0000-4000-8000-000000000001', '+12145551137', 'Dallas 1137');
insert into public.deedstone_agent_lines (agent_id, number_id, call_phone) values ('a1137000-0000-4000-8000-00000000000a', 'c1137000-0000-4000-8000-000000000001', '+15125550137')
on conflict (agent_id) do update set number_id = excluded.number_id, call_phone = excluded.call_phone;

create temp table t (k text, r jsonb);
grant all on t to authenticated;
select pg_temp.as_user('a1137000-0000-4000-8000-00000000000a');
insert into t select 'list', public.reactivation_create('Two lines', pg_temp.rows('51271370', 12), true, 'p1100-draft', 'mortgage_protection');
select pg_temp.as_owner();
insert into public.dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at) values ('a1137000-0000-4000-8000-00000000000a', 'active', 0, 1500, 500, public.billing_today(), public.billing_today() + 7, now()) on conflict (agent_id) do nothing;  -- P1157: campaigns run on the weekly plan
select public.reactivation_start_list((r ->> 'list_id')::uuid, 'a1137000-0000-4000-8000-00000000000a') from t where k = 'list';
delete from public.dialer_subscriptions where agent_id = 'a1137000-0000-4000-8000-00000000000a' and price_cents = 0;  -- P1157: only to start the list; this test starts the plan itself
select pg_temp.as_user('a1137000-0000-4000-8000-00000000000a');
select public.dialer_subscribe();
select public.reactivation_set_mode((select (r ->> 'list_id')::uuid from t where k = 'list'), 'dialer');
select ok(not (public.my_dialer() -> 'settings' ? 'lines_at_once'), 'a1 agents never get Lines at once');

-- ── a. the setting ──────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_owner();
select is((select lines_at_once from public.dialer_settings where id), 2, 'a2 Lines at once is 2 for everyone');
select is(public.dialer_lines_for('a1137000-0000-4000-8000-00000000000a'), 2, 'a3 the agent dials 2 lines');

-- ── b. two ring together, a third waits ─────────────────────────────────────────────────────────────────────────────
insert into t select 'open', public.dialer_session_open('a1137000-0000-4000-8000-00000000000a', 'desktop');
select public.dialer_agent_on((select (r ->> 'session_id')::uuid from t where k = 'open'), 'CAagent');
create function pg_temp.sess() returns uuid language sql as $$ select (r ->> 'session_id')::uuid from t where k = 'open' $$;
create function pg_temp.cid(k_ text) returns uuid language sql as $$ select (r ->> 'call_id')::uuid from t where k = k_ $$;
create function pg_temp.contact(k_ text) returns public.reactivation_contacts language sql as $$
  select c.* from public.reactivation_contacts c join public.dialer_calls x on x.contact_id = c.id where x.id = pg_temp.cid(k_)
$$;
-- 40 people connected earlier today (finished calls), so one abandon is under 3%.
insert into public.dialer_calls (session_id, agent_id, contact_id, list_id, phone, status, connected_at, ended_at, outcome, outcome_at)
select pg_temp.sess(), 'a1137000-0000-4000-8000-00000000000a', c.id, c.list_id, c.phone, 'completed', now(), now(), 'follow_up', now()
  from public.reactivation_contacts c, generate_series(1, 40) where c.phone = public.sms_e164('5127137012');
insert into t select 'c1', public.dialer_claim_next(pg_temp.sess());
insert into t select 'c2', public.dialer_claim_next(pg_temp.sess());
select ok((select (r ->> 'ok')::boolean from t where k = 'c1') and (select (r ->> 'ok')::boolean from t where k = 'c2'), 'b1 two leads ring at once');
select isnt((select r ->> 'phone' from t where k = 'c1'), (select r ->> 'phone' from t where k = 'c2'), 'b2 two different people');
insert into t select 'c3', public.dialer_claim_next(pg_temp.sess());
select is((select r ->> 'reason' from t where k = 'c3'), 'busy', 'b3 a third waits while both ring');
select public.dialer_call_sid(pg_temp.cid('c1'), 'CAline1'), public.dialer_call_sid(pg_temp.cid('c2'), 'CAline2');
select pg_temp.as_user('a1137000-0000-4000-8000-00000000000a');
select ok((public.my_dialer() -> 'call' ->> 'ringing') = '2' and (public.my_dialer() -> 'call' ->> 'name') is null, 'b4 the screen says 2 ring, naming nobody');

-- ── c. first human wins ─────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_owner();
insert into t select 'h1', public.dialer_human(pg_temp.cid('c1'), 'human');
select ok((select (r ->> 'ok')::boolean from t where k = 'h1'), 'c1 the first person who answers joins the agent');
select is((select r -> 'cancel_sids' from t where k = 'h1'), '["CAline2"]'::jsonb, 'c2 the other ringing line comes back to be cancelled');
select is(public.dialer_claim_next(pg_temp.sess()) ->> 'reason', 'busy', 'c3 nobody new is dialed while the agent talks');
select pg_temp.as_user('a1137000-0000-4000-8000-00000000000a');
select is(public.my_dialer() -> 'call' ->> 'call_id', pg_temp.cid('c1')::text, 'c4 the screen shows the person on the line');

-- ── d. both answered at the same moment: an abandon ─────────────────────────────────────────────────────────────────
select pg_temp.as_owner();
insert into t select 'h2', public.dialer_human(pg_temp.cid('c2'), 'human');
select ok((select (r ->> 'abandon')::boolean and not (r ->> 'ok')::boolean from t where k = 'h2'), 'd1 the second person is not connected (abandon)');
select is((select status from public.dialer_calls where id = pg_temp.cid('c2')), 'abandoned', 'd2 the call counts as an abandon');
select ok((select dial_outcome = 'callback_needed' and dial_tries = 0 and status in ('queued', 'texting', 'link_sent', 'no_answer') from pg_temp.contact('c2')),
          'd3 Callback needed, try given back, still in the campaign');
select ok(not public.dialer_can_call(pg_temp.contact('c2'), 3), 'd4 not dialed again the same day');
select is((public.dialer_abandons_for('a1137000-0000-4000-8000-00000000000a', public.dialer_day_start()) ->> 'pct')::numeric, 2.4, 'd5 1 of 42 pickups = 2.4%');
select is(public.dialer_lines_for('a1137000-0000-4000-8000-00000000000a'), 2, 'd6 under 3%: still 2 lines');
select is((select count(*)::int from public.notifications where type = 'dialer_abandons'), 0, 'd7 no admin note under 3%');

-- ── e. over 3%: 1 line for the day + admin note ─────────────────────────────────────────────────────────────────────
select public.dialer_call_outcome('a1137000-0000-4000-8000-00000000000a', pg_temp.cid('c1'), 'follow_up');
insert into t select 'c4', public.dialer_claim_next(pg_temp.sess());
insert into t select 'c5', public.dialer_claim_next(pg_temp.sess());
select public.dialer_human(pg_temp.cid('c4'), 'human');
insert into t select 'h5', public.dialer_human(pg_temp.cid('c5'), 'human');
select ok((select (r -> 'abandons' ->> 'dropped')::boolean from t where k = 'h5'), 'e1 2 of 44 = 4.5%: over 3%, it drops');
select is(public.dialer_lines_for('a1137000-0000-4000-8000-00000000000a'), 1, 'e2 the Dialer is on 1 line');
select is((select count(*)::int from public.notifications n join public.profiles p on p.id = n.profile_id
            where n.type = 'dialer_abandons' and p.id = 'a1137000-0000-4000-8000-00000000000d' and n.detail ~ '4\.5% today'), 1, 'e3 admin gets a note');
select public.dialer_call_outcome('a1137000-0000-4000-8000-00000000000a', pg_temp.cid('c4'), 'not_interested');
insert into t select 'c6', public.dialer_claim_next(pg_temp.sess());
select is(public.dialer_claim_next(pg_temp.sess()) ->> 'reason', 'busy', 'e4 one ringing is the limit now');

-- ── f. a cancelled line gives the try back ──────────────────────────────────────────────────────────────────────────
select public.dialer_call_done(pg_temp.cid('c6'), 'canceled', null, 0);
select ok((select dial_tries = 0 and dial_last_at is null from pg_temp.contact('c6')), 'f1 the cancelled lead has its try back');
select ok(public.dialer_can_call(pg_temp.contact('c6'), 3), 'f2 and can be dialed again');

-- ── g. admin ────────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1137000-0000-4000-8000-00000000000d');
select ok((select (a ->> 'lines')::int = 1 and (a ->> 'dropped')::boolean and (a -> 'today' ->> 'abandons')::int = 2
             from jsonb_array_elements(public.admin_dialer() -> 'agents') a), 'g1 admin sees 1 line today and 2 abandons');
select throws_ok($$ select public.admin_dialer_save('{"lines_at_once": 3}') $$, null, null, 'g2 3 lines is locked');
select is((public.admin_dialer_save('{"lines_at_once": 1}') -> 'settings' ->> 'lines_at_once'), '1', 'g3 admin can set 1 line');
select pg_temp.as_user('a1137000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.admin_dialer_save('{"lines_at_once": 2}') $$, '42501', null, 'g4 an agent can''t change it');

-- ── h. the drop ends the next day; anon locked out ──────────────────────────────────────────────────────────────────
select pg_temp.as_owner();
update public.dialer_settings set lines_at_once = 2 where id;
update public.dialer_subscriptions set lines_dropped_on = public.dialer_day() - 1 where agent_id = 'a1137000-0000-4000-8000-00000000000a';
select is(public.dialer_lines_for('a1137000-0000-4000-8000-00000000000a'), 2, 'h1 the next day it is back to 2 lines');
select pg_temp.as_anon();
select throws_ok($$ select public.dialer_lines_for('a1137000-0000-4000-8000-00000000000a') $$, '42501', null, 'h2 anon can''t read lines');

select * from finish();
rollback;
