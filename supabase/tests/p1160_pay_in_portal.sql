-- p1160_pay_in_portal — pgTAP checks for 324_p1160_pay_in_portal.sql: with no card a purchase is paid in the portal's
-- window (charge 'awaiting', never charged off-session, nothing on until paid), with a card nothing changes, the Dialer
-- starts on payment, a closed window turns nothing on, 24-hour expiry, the team owner's card gate, and the service-only calls.
--
-- RUN: `npm run test:sql -- supabase/tests/p1160_pay_in_portal.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(33);
-- P1011 (333): Servicing is closed by default; these checks buy it, so open it.
insert into public.app_settings (id) select 1 where not exists (select 1 from public.app_settings);
update public.app_settings set servicing_open = true;

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1160000-0000-4000-8000-00000000000a'::uuid, 'p1160_new@example.invalid', 'Nia New'),
               ('a1160000-0000-4000-8000-00000000000b'::uuid, 'p1160_svc@example.invalid', 'Sam Servicing'),
               ('a1160000-0000-4000-8000-00000000000c'::uuid, 'p1160_card@example.invalid', 'Cal Card'),
               ('a1160000-0000-4000-8000-00000000000d'::uuid, 'p1160_owner@example.invalid', 'Olu Owner'),
               ('a1160000-0000-4000-8000-00000000000e'::uuid, 'p1160_house@example.invalid', 'Hal House'),
               ('a1160000-0000-4000-8000-00000000000f'::uuid, 'p1160_houselead@example.invalid', 'Hana Lead'),
               ('a1160000-0000-4000-8000-000000000010'::uuid, 'p1160_rx@example.invalid', 'Rex React')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'active'
 where id::text like 'a1160000-%';
update public.profiles set stripe_customer_id = 'cus_' || right(id::text, 2) where id::text like 'a1160000-%';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true), set_config('ohvara.pay_here', '', true);
$$;
create function pg_temp.day(d text) returns void language sql as $$ select set_config('ohvara.today', d, true); $$;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon;

select pg_temp.as_owner();
set local session_replication_role = replica;
update public.billing_price_book set effective_from = '2026-11-01' where version = 4;
set local session_replication_role = origin;
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agency_settings (id) values (true) on conflict do nothing;
update public.dialer_settings set public_cents = 14900, team_cents = 10900, included_minutes = 1500, overage_cents_per_hour = 500,
       texts_included = 2000, text_block = 1000, text_block_cents = 1000 where id;
update public.agency_settings set dialer_cents = 12900, plan_cents = 29900, leads_monthly_cents = 59900, servicing_cents = 42900,
       setup_fee_cents = 14900, servicing_step_cents = 24900 where id;
-- Only Cal has a card. Everyone else has never added one.
insert into public.agent_billing_plans (agent_id) select id from public.profiles where id::text like 'a1160000-%' on conflict (agent_id) do nothing;
update public.agent_billing_plans set card_on_file_at = now(), card_label = 'Visa ending 4242' where agent_id = 'a1160000-0000-4000-8000-00000000000c';
update public.agent_billing_plans set signed_up_at = now(), plan = 'paid', picked = '{reactivation}'
 where agent_id in ('a1160000-0000-4000-8000-00000000000b', 'a1160000-0000-4000-8000-00000000000c');
-- Our team (house): Hana leads it (no card), Hal is on it.
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active)
values ('b1160000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1160000-0000-4000-8000-00000000000f', 'a1160000-0000-4000-8000-00000000000f', 'house', 'active', true);
select public.agent_team_put('a1160000-0000-4000-8000-00000000000f', 'b1160000-0000-4000-8000-000000000001', 'leader', 'a1160000-0000-4000-8000-00000000000f');
select public.agent_team_put('a1160000-0000-4000-8000-00000000000e', 'b1160000-0000-4000-8000-000000000001', 'admin', 'a1160000-0000-4000-8000-00000000000f');
select pg_temp.day('2026-12-15');

-- ── a. Dialer + Text campaign, no card: paid in the window, starts only once paid ────────────────────────────────
select pg_temp.as_user('a1160000-0000-4000-8000-00000000000a');
insert into r select 'd1', public.dialer_subscribe();
insert into r select 'd2', public.dialer_subscribe();
select pg_temp.as_owner();
select is((select v ->> 'status' from r where k = 'd1'), 'pay', 'a1 no card: the Dialer asks for the in-portal payment (no "Add a card" error)');
select is((select status from public.lead_spend_charges where id = (select (v ->> 'charge_id')::uuid from r where k = 'd1')), 'awaiting', 'a2 its charge waits for the window');
select is((select amount_cents from public.lead_spend_charges where id = (select (v ->> 'charge_id')::uuid from r where k = 'd1')), 14900, 'a3 $149, the first week');
select is((select v ->> 'charge_id' from r where k = 'd2'), (select v ->> 'charge_id' from r where k = 'd1'), 'a4 pressing again reuses the same payment');
select is((select count(*)::int from public.dialer_subscriptions where agent_id = 'a1160000-0000-4000-8000-00000000000a'), 0, 'a5 nothing is on before it is paid');
select is((select count(*)::int from public.lead_spend_claim_charges(25, 'a1160000-0000-4000-8000-00000000000a')), 0, 'a6 the run never charges it off-session');
select public.lead_spend_charge_result((select (v ->> 'charge_id')::uuid from r where k = 'd1'), 'paid', 'pi_win1', null);
select is((select status from public.dialer_subscriptions where agent_id = 'a1160000-0000-4000-8000-00000000000a'), 'active', 'a7 paid → the weekly plan is on');
select is((select period_end from public.dialer_subscriptions where agent_id = 'a1160000-0000-4000-8000-00000000000a'), '2026-12-22'::date, 'a8 a week from the day it was paid');
select is((select count(*)::int from public.lead_spend_charges where agent_id = 'a1160000-0000-4000-8000-00000000000a' and kind = 'dialer_month'), 1, 'a9 charged once, not twice');
-- The card saved by that payment (lead-spend records it), then renewals charge it off-session as usual.
select public.billing_card_saved('a1160000-0000-4000-8000-00000000000a', 'Visa ending 4242');
select pg_temp.day('2026-12-22');
select public.dialer_tick();
select is((select status from public.lead_spend_charges where key = 'dialer_month:a1160000-0000-4000-8000-00000000000a:2026-12-22'), 'due', 'a10 the next week renews off-session on the saved card');
select pg_temp.day('2026-12-15');

-- ── b. A closed window turns nothing on ──────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1160000-0000-4000-8000-000000000010');
insert into r select 'x1', public.dialer_subscribe();
select pg_temp.as_owner();
select is(public.billing_pay_cancel((select (v ->> 'charge_id')::uuid from r where k = 'x1'), 'a1160000-0000-4000-8000-00000000000a'), null, 'b1 someone else can''t close it');
select is(public.billing_pay_cancel((select (v ->> 'charge_id')::uuid from r where k = 'x1'), 'a1160000-0000-4000-8000-000000000010'), null, 'b2 closed (no PaymentIntent yet)');
select is((select status from public.lead_spend_charges where id = (select (v ->> 'charge_id')::uuid from r where k = 'x1')), 'cancelled', 'b3 the charge is cancelled');
select is((select count(*)::int from public.dialer_subscriptions where agent_id = 'a1160000-0000-4000-8000-000000000010'), 0, 'b4 and the Dialer stays off');

-- ── c. Servicing, no card: in the window; with a card: Confirm, charged to the saved card ─────────────────────────
-- (lead-spend calls it with the service role, for the signed-in agent)
insert into r select 's1', public.billing_product_add('servicing', null, null, 'a1160000-0000-4000-8000-00000000000b');
insert into r select 's2', public.billing_product_add('servicing', null, null, 'a1160000-0000-4000-8000-00000000000c');
select pg_temp.as_owner();
select is((select v ->> 'status' from r where k = 's1'), 'awaiting', 'c1 no card: Servicing waits for the window');
select is((select v ->> 'status' from r where k = 's2'), 'due', 'c2 a saved card: charged off-session as before');
select is((select (v ->> 'payer')::uuid from (select public.billing_pay_get((select (v ->> 'charge_id')::uuid from r where k = 's1'), 'a1160000-0000-4000-8000-00000000000b') v) x),
          'a1160000-0000-4000-8000-00000000000b'::uuid, 'c3 the window reads its own charge');
select is(public.billing_pay_get((select (v ->> 'charge_id')::uuid from r where k = 's1'), 'a1160000-0000-4000-8000-00000000000c'), null, 'c4 and nobody else''s');
select public.lead_spend_charge_result((select (v ->> 'charge_id')::uuid from r where k = 's1'), 'paid', 'pi_win2', null);
select ok((select 'servicing' = any(picked) from public.agent_billing_plans where agent_id = 'a1160000-0000-4000-8000-00000000000b'), 'c5 paid → Servicing is on');

-- ── d. A Team Leader with no card: his card first (saved in the same window), never "go to Billing" ──────────────
select pg_temp.as_user('a1160000-0000-4000-8000-00000000000f');
select throws_ok($$select public.agency_sponsor_set('dialer', 'a1160000-0000-4000-8000-00000000000e', true)$$, 'P0001', 'Pay with your card first',
                 'd1 the owner''s card is asked for in the window, not in Billing');
select pg_temp.as_owner();

-- ── e. Starting an agency ($299), no card: in the window; the team turns on when paid ─────────────────────────────
select pg_temp.as_user('a1160000-0000-4000-8000-00000000000d');
insert into r select 'ag', public.agency_start('Olu Agency', '1234567', '1-5', true, 'p1132-v1');
select pg_temp.as_owner();
select is((select v ->> 'status' from r where k = 'ag'), 'pay', 'e1 no card: the team fee is paid in the window');
select is((select status from public.lead_spend_charges where id = (select (v ->> 'charge_id')::uuid from r where k = 'ag')), 'awaiting', 'e2 its charge waits');
select public.lead_spend_charge_result((select (v ->> 'charge_id')::uuid from r where k = 'ag'), 'paid', 'pi_win3', null);
select is((select status from public.agent_teams where leader_id = 'a1160000-0000-4000-8000-00000000000d' and kind = 'agency'), 'active', 'e3 paid → the agency is on');

-- ── f. Sign-up: reactivation only needs no card; Servicing waits for the window ──────────────────────────────────
select is((public.billing_signup_start('servicing', null, 'a1160000-0000-4000-8000-000000000010', '{reactivation}') ->> 'free')::boolean, true,
          'f1 Your own leads only: open, no card needed');
select is(public.billing_signup_start('servicing', null, 'a1160000-0000-4000-8000-00000000000e', '{servicing}') ->> 'status', 'awaiting',
          'f2 a paid sign-up with no card waits for the window');

-- ── g. Only inside a purchase: a renewal or nightly charge is never held for a window ────────────────────────────
insert into public.lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note)
values ('a1160000-0000-4000-8000-00000000000b', '2026-12-14', 'va_cost', 500, 'p1160_test_plain', 'test');
select is((select status from public.lead_spend_charges where key = 'p1160_test_plain'), 'due', 'g1 a charge made outside a purchase stays due');

-- ── h. 24 hours unpaid: cancelled, its PaymentIntent handed back to cancel ───────────────────────────────────────
select public.billing_pay_pi((select (v ->> 'charge_id')::uuid from r where k = 's1'), 'pi_ignored');  -- paid already: untouched
update public.lead_spend_charges set stripe_pi = 'pi_old', updated_at = now() - interval '25 hours' where agent_id = 'a1160000-0000-4000-8000-00000000000e' and status = 'awaiting';
select is((select count(*)::int from public.billing_pay_awaiting() x where (x ->> 'expired')::boolean and x ->> 'pi' = 'pi_old'), 1, 'h1 expired after 24 hours: handed to the run to re-read, then cancel');
update public.lead_spend_charges set stripe_pi = null where stripe_pi = 'pi_old';
select public.billing_pay_awaiting();
select is((select status from public.lead_spend_charges where agent_id = 'a1160000-0000-4000-8000-00000000000e' and kind = 'signup'), 'cancelled', 'h2 never opened: cancelled here');
select is((select stripe_pi from public.lead_spend_charges where id = (select (v ->> 'charge_id')::uuid from r where k = 's1')), 'pi_win2', 'h3 a paid charge keeps its PaymentIntent');

-- ── j. The only card can't be removed while something renews ─────────────────────────────────────────────────────
select ok(public.billing_renews('a1160000-0000-4000-8000-00000000000a'), 'j1 the Dialer renews: the only card stays');
select ok(not public.billing_renews('a1160000-0000-4000-8000-000000000010'), 'j2 nothing renews: it may go');

-- ── i. Locked down ───────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1160000-0000-4000-8000-00000000000b');
select throws_ok($$select public.billing_pay_get(gen_random_uuid(), 'a1160000-0000-4000-8000-00000000000b')$$, '42501', null, 'i1 agents can''t call the window''s server calls');
select pg_temp.as_anon();
select throws_ok($$select public.billing_pay_awaiting()$$, '42501', null, 'i2 anon can''t either');
select pg_temp.as_owner();

select * from finish();
rollback;
