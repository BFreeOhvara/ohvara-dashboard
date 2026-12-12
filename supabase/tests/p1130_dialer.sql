-- p1130_dialer — pgTAP checks for 306_p1130_one_campaign.sql and 307_p1130_dialer.sql: an upload can join a running
-- campaign of its type; every upload and merge skips phones already in one of the agent's campaigns; a merge keeps
-- everyone's place in the texts; Texts / Dialer / Both needs the add-on; the Dialer calls one person at a time within
-- the rules (hours, opt-outs, tries on different days); a person picked up is connected, texting stops and they are
-- never charged later; the 80% warning and month end (extra time, renewal); anon is locked out.
--
-- RUN: `npm run test:sql -- supabase/tests/p1130_dialer.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1130000-0000-4000-8000-00000000000a'::uuid, 'p1130_a@example.invalid', 'Ana Agent'),
               ('a1130000-0000-4000-8000-00000000000b'::uuid, 'p1130_b@example.invalid', 'Ben Other'),
               ('a1130000-0000-4000-8000-00000000000d'::uuid, 'p1130_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago'
 where id in ('a1130000-0000-4000-8000-00000000000a', 'a1130000-0000-4000-8000-00000000000b');
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1130000-0000-4000-8000-00000000000d';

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
  select jsonb_agg(jsonb_build_object('first', 'P' || chr(64 + g), 'last', 'Q', 'phone', pfx || g, 'state', 'TX')) from generate_series(1, n) g
$$;

select pg_temp.as_owner();
insert into public.recovery_config (id) values (true) on conflict do nothing;
update public.recovery_config set reactivation_live = true, sms_live = false, dialer_live = true;
insert into public.state_call_rules (state, tz, call_start, call_end) values ('TX', array['America/Chicago'], '00:00', '23:59:59')
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = null, sun_end = null;
insert into public.agent_lead_settings (agent_id, states, licensed_states, licensed_at)
values ('a1130000-0000-4000-8000-00000000000a', '{TX}', '{TX}', now())
on conflict (agent_id) do update set states = excluded.states, licensed_states = excluded.licensed_states;
select public.reactivation_card_record('a1130000-0000-4000-8000-00000000000a', 'pm_a', 'fp_p1130', 'credit', 'visa', '4242', 'ok');

-- ── a. one campaign for many uploads ───────────────────────────────────────────────────────────────────────────────
create temp table p1130_l (k text, r jsonb);
grant all on p1130_l to authenticated;
select pg_temp.as_user('a1130000-0000-4000-8000-00000000000a');
insert into p1130_l select 'one', public.reactivation_create('First upload', pg_temp.rows('512713000', 4), true, 'p1100-draft', 'mortgage_protection');
select pg_temp.as_owner();
insert into public.dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at) values ('a1130000-0000-4000-8000-00000000000a', 'active', 0, 1500, 500, public.billing_today(), public.billing_today() + 7, now()) on conflict (agent_id) do nothing;  -- P1157: campaigns run on the weekly plan
select public.reactivation_start_list((r ->> 'list_id')::uuid, 'a1130000-0000-4000-8000-00000000000a') from p1130_l where k = 'one';
select pg_temp.as_user('a1130000-0000-4000-8000-00000000000a');
-- Second upload: 2 phones already in the campaign + 3 new, added to the running campaign.
insert into p1130_l select 'add', public.reactivation_create('Second upload',
  pg_temp.rows('512713000', 2) || pg_temp.rows('512714000', 3), true, 'p1100-draft', 'mortgage_protection', (select (r ->> 'list_id')::uuid from p1130_l where k = 'one'));
select is((select r ->> 'duplicates' from p1130_l where k = 'add'), '2', 'a1 adding to a campaign skips the 2 already in it');
select is((select r ->> 'added' from p1130_l where k = 'add'), 'true', 'a2 the answer says it was added');
select is((select r ->> 'list_id' from p1130_l where k = 'add'), (select r ->> 'list_id' from p1130_l where k = 'one'), 'a3 into the same campaign');
select pg_temp.as_owner();
select is((select count(*)::int from public.reactivation_contacts where list_id = (select (r ->> 'list_id')::uuid from p1130_l where k = 'one') and status = 'queued'),
          7, 'a4 the campaign now has 7, the new ones queued straight away');
select pg_temp.as_user('a1130000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.reactivation_create('Wrong type', pg_temp.rows('512715000', 1), true, 'p1100-draft', 'final_expense',
                    (select (r ->> 'list_id')::uuid from p1130_l where k = 'one')) $$, null, null, 'a5 a campaign of another type is refused');
-- A new campaign: a phone already in another campaign is a duplicate too.
insert into p1130_l select 'new', public.reactivation_create('Third upload', pg_temp.rows('512714000', 1) || pg_temp.rows('512716000', 3), true, 'p1100-draft', 'mortgage_protection');
select is((select r ->> 'duplicates' from p1130_l where k = 'new'), '1', 'a6 a new campaign skips a phone already in another campaign');
select is((select r ->> 'callable' from p1130_l where k = 'new')::int, 3, 'a7 the other 3 are in');

-- ── b. merge: everyone keeps their place, nobody twice ──────────────────────────────────────────────────────────────
select pg_temp.as_owner();
select public.reactivation_start_list((r ->> 'list_id')::uuid, 'a1130000-0000-4000-8000-00000000000a') from p1130_l where k = 'new';
delete from public.dialer_subscriptions where agent_id = 'a1130000-0000-4000-8000-00000000000a' and price_cents = 0;  -- P1157: only to start the list; this test starts the plan itself
-- Someone in the first campaign is already 3 texts in; put a copy of them in the new campaign (as an old upload would).
update public.reactivation_contacts set txt_step = 3 where phone = public.sms_e164('5127130001') and list_id = (select (r ->> 'list_id')::uuid from p1130_l where k = 'one');
insert into public.reactivation_contacts (list_id, agent_id, first_name, last_name, phone, state, status, txt_step)
select (r ->> 'list_id')::uuid, 'a1130000-0000-4000-8000-00000000000a', 'P', 'A', public.sms_e164('5127130001'), 'TX', 'queued', 0 from p1130_l where k = 'new';
select pg_temp.as_user('a1130000-0000-4000-8000-00000000000a');
insert into p1130_l select 'merge', public.reactivation_merge((select (r ->> 'list_id')::uuid from p1130_l where k = 'one'), array[(select (r ->> 'list_id')::uuid from p1130_l where k = 'new')]);
select is((select r ->> 'duplicates' from p1130_l where k = 'merge'), '1', 'b1 the person in both is kept once');
select pg_temp.as_owner();
select is((select txt_step from public.reactivation_contacts where phone = public.sms_e164('5127130001') and status <> 'removed'), 3, 'b2 the one kept is the one furthest along');
select is((select count(*)::int from public.reactivation_contacts where phone = public.sms_e164('5127130001') and status <> 'removed'), 1, 'b3 nobody is in twice');
select is((select status from public.reactivation_lists where id = (select (r ->> 'list_id')::uuid from p1130_l where k = 'new')), 'merged', 'b4 the other campaign is merged');
select is((select count(*)::int from public.reactivation_contacts where list_id = (select (r ->> 'list_id')::uuid from p1130_l where k = 'one') and status <> 'removed'),
          10, 'b5 everyone is in the one campaign');
select pg_temp.as_user('a1130000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.reactivation_merge((select (r ->> 'list_id')::uuid from p1130_l where k = 'one'), array[gen_random_uuid()]) $$,
                 null, null, 'b6 another agent can''t merge your campaigns');

-- ── c. the add-on and the campaign mode ─────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1130000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.reactivation_set_mode((select (r ->> 'list_id')::uuid from p1130_l where k = 'one'), 'dialer') $$,
                 null, null, 'c1 Dialer mode needs the add-on');
select is(public.dialer_subscribe() ->> 'status', 'active', 'c2 adding the Dialer');
select pg_temp.as_owner();
select is((select amount_cents from public.lead_spend_charges where agent_id = 'a1130000-0000-4000-8000-00000000000a' and kind = 'dialer_month'), 14900,
          'c3 one $149 weekly charge is made (P1157)');
select ok((select note ~ '25 hours \+ 2,000 texts' from public.lead_spend_charges where agent_id = 'a1130000-0000-4000-8000-00000000000a' and kind = 'dialer_month'),
          'c4 its line says the hours included');
select pg_temp.as_user('a1130000-0000-4000-8000-00000000000a');
select is(public.reactivation_set_mode((select (r ->> 'list_id')::uuid from p1130_l where k = 'one'), 'both') ->> 'mode', 'both', 'c5 the campaign is on Both');
select is((public.my_dialer() -> 'subscription' ->> 'status'), 'active', 'c6 my_dialer shows the add-on');

-- ── d. one call at a time, within the rules ─────────────────────────────────────────────────────────────────────────
select pg_temp.as_owner();
insert into public.deedstone_numbers (id, phone, label) values ('c1130000-0000-4000-8000-000000000001', '+12145551130', 'Dallas 1130');
insert into public.deedstone_agent_lines (agent_id, number_id, call_phone) values ('a1130000-0000-4000-8000-00000000000a', 'c1130000-0000-4000-8000-000000000001', '+15125550199')
on conflict (agent_id) do update set number_id = excluded.number_id, call_phone = excluded.call_phone;
-- One person opted out, one marked not interested: never called.
insert into public.dnc_numbers (phone, internal) values (public.sms_e164('5127130002'), true) on conflict do nothing;
update public.reactivation_contacts set status = 'not_interested' where phone = public.sms_e164('5127130003');
-- P1137 (315) made 2 lines the default; this file checks the one-line Dialer.
update public.dialer_settings set lines_at_once = 1 where id;
create temp table p1130_s (k text, r jsonb);
insert into p1130_s select 'open', public.dialer_session_open('a1130000-0000-4000-8000-00000000000a', 'desktop');
select is((select r ->> 'cell' from p1130_s where k = 'open'), '+15125550199', 'd1 desktop rings the agent''s verified cell');
select is((select r ->> 'from' from p1130_s where k = 'open'), '+12145551130', 'd2 caller ID is the agent''s Kinward number');
select is((public.dialer_session_open('a1130000-0000-4000-8000-00000000000a', 'desktop') ->> 'reason'), null, 'd3 (a second open replaces a stale unconnected one)');
delete from p1130_s;
insert into p1130_s select 'open', public.dialer_session_open('a1130000-0000-4000-8000-00000000000a', 'desktop');
select ok((public.dialer_agent_on((select (r ->> 'session_id')::uuid from p1130_s), 'CAagent') ->> 'ok')::boolean, 'd4 the agent answers: live');
select is((public.dialer_session_open('a1130000-0000-4000-8000-00000000000a', 'desktop') ->> 'reason'), 'already_on', 'd5 one Dialer at a time');
insert into p1130_s select 'c1', public.dialer_claim_next((select (r ->> 'session_id')::uuid from p1130_s where k = 'open'));
select ok((select (r ->> 'ok')::boolean from p1130_s where k = 'c1'), 'd6 the first person is claimed');
select is((public.dialer_claim_next((select (r ->> 'session_id')::uuid from p1130_s where k = 'open')) ->> 'reason'), 'busy', 'd7 one line: nobody else while that call rings');
select ok((select r ->> 'phone' from p1130_s where k = 'c1') not in (public.sms_e164('5127130002'), public.sms_e164('5127130003')), 'd8 never an opted-out or not-interested person');
-- A machine: skipped, the next one starts.
select is((public.dialer_call_done((select (r ->> 'call_id')::uuid from p1130_s where k = 'c1'), 'completed', 'machine_start', 0) ->> 'connected'), 'false', 'd9 a machine is skipped');
insert into p1130_s select 'c2', public.dialer_claim_next((select (r ->> 'session_id')::uuid from p1130_s where k = 'open'));
-- A person picks up.
insert into p1130_s select 'h', public.dialer_human((select (r ->> 'call_id')::uuid from p1130_s where k = 'c2'), 'human');
select is((select r ->> 'conference' from p1130_s where k = 'h'), 'dialer-' || (select r ->> 'session_id' from p1130_s where k = 'open'), 'd10 they join the agent''s line');
select ok((select spoken_at is not null and txt_state is distinct from 'active' from public.reactivation_contacts c join public.dialer_calls x on x.contact_id = c.id
            where x.id = (select (r ->> 'call_id')::uuid from p1130_s where k = 'c2')), 'd11 Both mode: texting stops once they''ve talked');
select ok((select delivered_at is not null from public.leads where id = (select (r ->> 'lead_id')::uuid from p1130_s where k = 'h')), 'd12 the lead is on the agent''s board');
select is((public.dialer_call_outcome('a1130000-0000-4000-8000-00000000000b', (select (r ->> 'call_id')::uuid from p1130_s where k = 'c2'), 'sold') ->> 'reason'),
          'not_yours', 'd13 only the agent records the outcome');
select ok((public.dialer_call_outcome('a1130000-0000-4000-8000-00000000000a', (select (r ->> 'call_id')::uuid from p1130_s where k = 'c2'), 'follow_up') ->> 'ok')::boolean, 'd14 Follow up recorded');
-- The machine from c1 isn't tried again today (different days).
select is((select count(*)::int from public.dialer_calls where contact_id = (select contact_id from public.dialer_calls where id = (select (r ->> 'call_id')::uuid from p1130_s where k = 'c1'))),
          1, 'd15 a try per day at most');

-- ── e. never charged for someone reached on the Dialer ─────────────────────────────────────────────────────────────
insert into public.reactivation_deliveries (contact_id, list_id, agent_id, lead_id, kind, status, amount_cents, bill_after)
select x.contact_id, x.list_id, x.agent_id, x.lead_id, 'booked', 'pending', 1500, now()
  from public.dialer_calls x where x.id = (select (r ->> 'call_id')::uuid from p1130_s where k = 'c2');
select is((select d.status || '/' || d.amount_cents from public.reactivation_deliveries d join public.dialer_calls x on x.contact_id = d.contact_id
            where x.id = (select (r ->> 'call_id')::uuid from p1130_s where k = 'c2')), 'free_rebook/0', 'e1 a booking from someone reached on the Dialer is $0');

-- ── f. 80% warning, month end ──────────────────────────────────────────────────────────────────────────────────────
select public.dialer_session_end((select (r ->> 'session_id')::uuid from p1130_s where k = 'open'), 'stopped', 'a1130000-0000-4000-8000-00000000000a');
insert into public.dialer_sessions (agent_id, via, status, live_at, ended_at, end_reason)
values ('a1130000-0000-4000-8000-00000000000a', 'desktop', 'ended', now() - interval '21 hours', now() - interval '1 minute', 'test');
select public.dialer_tick();
select is((select count(*)::int from public.notifications where profile_id = 'a1130000-0000-4000-8000-00000000000a' and type = 'dialer_usage'), 1, 'f1 the 80% warning');
select public.dialer_tick();
select is((select count(*)::int from public.notifications where profile_id = 'a1130000-0000-4000-8000-00000000000a' and type = 'dialer_usage'), 1, 'f2 only once');
-- Month end with 30 hours used: 5 extra hours = $25, and the next month.
update public.dialer_sessions set live_at = now() - interval '30 hours' where end_reason = 'test';
update public.dialer_subscriptions set period_start = public.billing_today() - 30, period_end = public.billing_today() where agent_id = 'a1130000-0000-4000-8000-00000000000a';
update public.dialer_sessions set live_at = (public.billing_today() - 3)::timestamp at time zone 'America/Chicago', ended_at = ((public.billing_today() - 3)::timestamp at time zone 'America/Chicago') + interval '30 hours'
 where end_reason = 'test';
-- (the first month's charge was keyed by its start date, 30 days ago)
update public.lead_spend_charges set key = 'dialer_month:a1130000-0000-4000-8000-00000000000a:' || (public.billing_today() - 30) where kind = 'dialer_month';
select public.dialer_tick();
select ok((select amount_cents between 17390 and 17410 from public.lead_spend_charges where agent_id = 'a1130000-0000-4000-8000-00000000000a' and kind = 'dialer_month'
            and key = 'dialer_month:a1130000-0000-4000-8000-00000000000a:' || public.billing_today()),
          'f3 extra time at $5 an hour goes on the next weekly charge (P1157: $149 + $25)');
select is((select count(*)::int from public.lead_spend_charges where agent_id = 'a1130000-0000-4000-8000-00000000000a' and kind = 'dialer_month'), 2, 'f4 the next month is charged');

-- ── g. who can call what ────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_anon();
select throws_ok($$ select public.my_dialer() $$, '42501', null, 'g1 anon can''t read a Dialer');
select throws_ok($$ select public.dialer_claim_next(gen_random_uuid()) $$, '42501', null, 'g2 anon can''t dial');
select pg_temp.as_user('a1130000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.dialer_session_open('a1130000-0000-4000-8000-00000000000a', 'desktop') $$, '42501', null, 'g3 an agent can''t open a session around the function');
select throws_ok($$ select public.admin_dialer_save('{"lines_at_once": 2}'::jsonb) $$, '42501', null, 'g4 an agent can''t change Dialer settings');
select pg_temp.as_user('a1130000-0000-4000-8000-00000000000d');
select throws_ok($$ select public.admin_dialer_save('{"lines_at_once": 3}'::jsonb) $$, null, '3 lines at once is coming later', 'g5 3 lines is locked (P1137: 1 or 2)');

select * from finish();
rollback;
