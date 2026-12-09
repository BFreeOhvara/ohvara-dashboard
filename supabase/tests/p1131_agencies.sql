-- p1131_agencies — pgTAP checks for 308_p1131_agencies.sql and 309_p1131_team_pays.sql: Start a team (card, pending,
-- paid → Agency Owner), agency prices for owner and agents (house team unchanged), what the owner pays for goes on his
-- card (whole and split charges, the team Dialer for agents who join later), a decline (owner told, agent heads-up, past
-- due, retry), removing / leaving, cancel at period end, admin pause / resume / remove, and anon locked out.
--
-- RUN: `npm run test:sql -- supabase/tests/p1131_agencies.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(64);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1131000-0000-4000-8000-00000000000a'::uuid, 'p1131_owner@example.invalid', 'Olivia Owner'),
               ('a1131000-0000-4000-8000-00000000000b'::uuid, 'p1131_b@example.invalid', 'Ben Agent'),
               ('a1131000-0000-4000-8000-00000000000c'::uuid, 'p1131_c@example.invalid', 'Cara Agent'),
               ('a1131000-0000-4000-8000-00000000000e'::uuid, 'p1131_e@example.invalid', 'Eve Public'),
               ('a1131000-0000-4000-8000-00000000000d'::uuid, 'p1131_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago'
 where id in ('a1131000-0000-4000-8000-00000000000a', 'a1131000-0000-4000-8000-00000000000b', 'a1131000-0000-4000-8000-00000000000c',
              'a1131000-0000-4000-8000-00000000000e');
update public.profiles set stripe_customer_id = 'cus_owner' where id = 'a1131000-0000-4000-8000-00000000000a';
update public.profiles set stripe_customer_id = 'cus_ben' where id = 'a1131000-0000-4000-8000-00000000000b';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1131000-0000-4000-8000-00000000000d';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.agency() returns public.agent_teams language sql as $$
  select * from public.agent_teams where leader_id = 'a1131000-0000-4000-8000-00000000000a' and kind = 'agency'
$$;
create function pg_temp.notes(u uuid, t text) returns bigint language sql as $$
  select count(*) from public.notifications where profile_id = u and type = t
$$;

select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
-- A house team (ours) led by nobody in this test except via admin below.
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon;

-- ── a. Start a team ────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.agency_start('Olivia Agency', '1234567', '6-15') $$, 'P0001', 'Add a card in Billing first', 'a1 no card: asked to add one');
select pg_temp.as_owner();
update public.agent_billing_plans set card_on_file_at = now(), card_label = 'Visa ending 4242' where agent_id = 'a1131000-0000-4000-8000-00000000000a';
insert into public.agent_billing_plans (agent_id, card_on_file_at, card_label) values ('a1131000-0000-4000-8000-00000000000a', now(), 'Visa ending 4242')
on conflict (agent_id) do update set card_on_file_at = excluded.card_on_file_at, card_label = excluded.card_label;
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.agency_start('X', '1234567', '6-15') $$, '22023', null, 'a2 a one-letter name is refused');
select throws_ok($$ select public.agency_start('Olivia Agency', 'abc', '6-15') $$, '22023', null, 'a3 an NPN needs numbers');
insert into r select 'start', public.agency_start('Olivia Agency', '1234567', '6-15');
select pg_temp.as_owner();
select is((select r.v ->> 'status' from r where k = 'start'), 'pending', 'a4 not on until the first $299 is paid');
select is((select status from pg_temp.agency()), 'pending', 'a5 the agency is pending');
select is((select active from pg_temp.agency()), false, 'a6 and off (no team tools, no prices) while pending');
select is((select amount_cents from public.lead_spend_charges where kind = 'agency_month' and agent_id = 'a1131000-0000-4000-8000-00000000000a'), 29900,
  'a7 one $299 Agency plan charge on the owner');
-- Starting again before it's paid re-uses the same charge.
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.agency_start('Olivia Agency', '1234567', '6-15') $$, 'a8 starting again is fine');
select pg_temp.as_owner();
select is((select count(*) from public.lead_spend_charges where kind = 'agency_month'), 1::bigint, 'a9 still one charge');
-- The card is declined: still pending, the owner is told.
select public.lead_spend_charge_result((select id from public.lead_spend_charges where kind = 'agency_month'), 'failed', 'pi_x', 'card_declined');
select is((select status from pg_temp.agency()), 'pending', 'a10 a declined first payment leaves it pending');
select is(pg_temp.notes('a1131000-0000-4000-8000-00000000000a', 'billing_charge_failed'), 1::bigint, 'a11 the owner is told the card was declined');
-- Retry, paid: Agency Owner at once.
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000a');
select public.agency_start('Olivia Agency', '1234567', '6-15');
select pg_temp.as_owner();
select is((select status from public.lead_spend_charges where kind = 'agency_month'), 'due', 'a12 the same charge goes again');
select public.lead_spend_charge_result((select id from public.lead_spend_charges where kind = 'agency_month'), 'paid', 'pi_y', null);
select is((select status from pg_temp.agency()), 'active', 'a13 paid: the agency is on');
select is(public.agent_team_led_by('a1131000-0000-4000-8000-00000000000a'), (select id from pg_temp.agency()), 'a14 the owner leads it (Team Leader tools)');
select is(public.agent_team_of('a1131000-0000-4000-8000-00000000000a'), (select id from pg_temp.agency()), 'a15 and is on it');
select is((select period_end - period_start from pg_temp.agency()) between 28 and 31, true, 'a16 a month paid');

-- ── b. Agency prices for the owner and his agents; our team unchanged ───────────────────────────────────────────────
select public.agent_team_put('a1131000-0000-4000-8000-00000000000b', (select id from pg_temp.agency()), 'invite', 'a1131000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1131000-0000-4000-8000-00000000000c', (select id from pg_temp.agency()), 'invite', 'a1131000-0000-4000-8000-00000000000a');
select is((public.billing_book_for('a1131000-0000-4000-8000-00000000000b') -> 'tiers' -> 0 ->> 'monthly_cents')::int, 59900, 'b1 Fresh leads $599 for an agency agent');
select is((public.billing_book_for('a1131000-0000-4000-8000-00000000000b') -> 'setup' ->> 'fee_cents')::int, 14900, 'b2 setup $149');
select is((public.billing_book_for('a1131000-0000-4000-8000-00000000000b') ->> 'servicing_only_cents')::int, 42900, 'b3 Servicing $429 (P1138)');
select is((public.reactivation_settings_for('a1131000-0000-4000-8000-00000000000b')).delivered_cents, 1200, 'b4 uploaded leads $12');
select is((public.dialer_price_for('a1131000-0000-4000-8000-00000000000b') ->> 'cents')::int, 8900, 'b5 Dialer $89');
select is((public.billing_book_for('a1131000-0000-4000-8000-00000000000a') ->> 'servicing_only_cents')::int, 42900, 'b6 the owner gets agency prices too');
select is((public.dialer_price_for('a1131000-0000-4000-8000-00000000000e') ->> 'cents')::int, 9900, 'b7 a public agent still pays $99');
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000d');
select public.admin_team_leader_set('a1131000-0000-4000-8000-00000000000e', true, 'Our team');
select pg_temp.as_owner();
select is((public.reactivation_settings_for('a1131000-0000-4000-8000-00000000000e')).delivered_cents, 1000, 'b8 our own team still $10');
select is((public.dialer_price_for('a1131000-0000-4000-8000-00000000000e') ->> 'cents')::int, 7900, 'b9 and $79 Dialer');

-- ── c. The owner pays for things ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.agency_sponsor_set('dialer', null, true) $$, '42501', null, 'c1 only the owner can pay for the team');
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000a');
insert into r select 'dialer', public.agency_sponsor_set('dialer', null, true);
select pg_temp.as_owner();
select is((select r.v ->> 'agents' from r where k = 'dialer'), '2', 'c2 team Dialer covers both agents (not the owner)');
select is((select count(*) from public.dialer_subscriptions where agent_id in ('a1131000-0000-4000-8000-00000000000b', 'a1131000-0000-4000-8000-00000000000c')
             and status = 'active'), 2::bigint, 'c3 both agents have the Dialer on, no card of their own');
select is((select payer_id from public.lead_spend_charges where kind = 'dialer_month' and agent_id = 'a1131000-0000-4000-8000-00000000000b'),
  'a1131000-0000-4000-8000-00000000000a'::uuid, 'c4 Ben''s Dialer month goes on the owner''s card');
select is((select amount_cents from public.lead_spend_charges where kind = 'dialer_month' and agent_id = 'a1131000-0000-4000-8000-00000000000b'), 8900,
  'c5 at the agency price');
select is((select (x ->> 'customer') from public.lead_spend_claim_charges_p932(50, 'a1131000-0000-4000-8000-00000000000a') x
            where x ->> 'agent_id' = 'a1131000-0000-4000-8000-00000000000b' and x ->> 'kind' = 'dialer_month'), 'cus_owner',
  'c6 the charge engine bills the owner''s Stripe customer');
select is((public.agency_bill_lines((select id from pg_temp.agency())) ->> 'monthly_cents')::int, 17800, 'c7 Team dialer: 2 agents x $89 = $178/mo');
-- Someone joins later: added automatically, Dialer on from the day they join, on the owner's card.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'a1131000-0000-4000-8000-00000000000f', 'authenticated', 'authenticated', 'p1131_f@example.invalid',
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', 'Fay Late'), now(), now());
update public.profiles set role = 'agent', is_active = true, is_demo = false where id = 'a1131000-0000-4000-8000-00000000000f';
select public.agent_team_put('a1131000-0000-4000-8000-00000000000f', (select id from pg_temp.agency()), 'request', 'a1131000-0000-4000-8000-00000000000a');
select is((select payer_id from public.lead_spend_charges where kind = 'dialer_month' and agent_id = 'a1131000-0000-4000-8000-00000000000f'),
  'a1131000-0000-4000-8000-00000000000a'::uuid, 'c8 a late joiner gets the team Dialer on the owner''s card');
select is((public.agency_bill_lines((select id from pg_temp.agency())) ->> 'monthly_cents')::int, 26700, 'c9 the live total follows the roster');
-- Uploaded-lead appointments for one agent: whole charge on the owner's card.
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000a');
select public.agency_sponsor_set('uploaded_appts', 'a1131000-0000-4000-8000-00000000000c', true);
select throws_ok($$ select public.agency_sponsor_set('servicing', 'a1131000-0000-4000-8000-00000000000e', true) $$, 'P0001', null, 'c10 only agents on the team');
select pg_temp.as_owner();
insert into public.lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note)
values ('a1131000-0000-4000-8000-00000000000c', public.billing_week_of(public.billing_today()), 'reactivation_delivery', 1200, 'p1131_rd_c', 'Appointment');
select is((select payer_id from public.lead_spend_charges where key = 'p1131_rd_c'), 'a1131000-0000-4000-8000-00000000000a'::uuid, 'c11 Cara''s appointment fee: owner pays');
insert into public.lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note)
values ('a1131000-0000-4000-8000-00000000000b', public.billing_week_of(public.billing_today()), 'reactivation_delivery', 1200, 'p1131_rd_b', 'Appointment');
select is((select payer_id from public.lead_spend_charges where key = 'p1131_rd_b'), null, 'c12 Ben''s isn''t covered: Ben pays');
-- Fresh leads monthly for the team, not Servicing: a plan with both is split.
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000a');
select public.agency_sponsor_set('leads_monthly', null, true);
select pg_temp.as_owner();
insert into public.lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note, plan_cents, extra_cents, servicing_cents, products, tier_to, bill_from, bill_to)
values ('a1131000-0000-4000-8000-00000000000b', public.billing_week_of(public.billing_today()), 'plan_month', 104800 + 29900, 'p1131_pm_b',
        'Fresh leads + Servicing plan', 104800, 29900, 44900, '{leads,servicing}', 'leads', public.billing_today(), public.billing_today() + 30);
select is((select amount_cents from public.lead_spend_charges where key = 'p1131_pm_b'), 44900 + 29900, 'c13 Ben pays only Servicing (+ extra clients)');
select is((select amount_cents from public.lead_spend_charges where key = 'p1131_pm_b:team'), 59900, 'c14 the $599 Fresh leads part is its own charge');
select is((select payer_id from public.lead_spend_charges where key = 'p1131_pm_b:team'), 'a1131000-0000-4000-8000-00000000000a'::uuid, 'c15 on the owner''s card');

-- ── d. The owner's card declines ───────────────────────────────────────────────────────────────────────────────────
select public.lead_spend_charge_result((select id from public.lead_spend_charges where key = 'p1131_pm_b:team'), 'failed', 'pi_z', 'card_declined');
select is((select status from pg_temp.agency()), 'past_due', 'd1 a decline puts the team past due');
select isnt((select grace_until from pg_temp.agency()), null, 'd2 with grace days');
select is(pg_temp.notes('a1131000-0000-4000-8000-00000000000a', 'billing_charge_failed'), 2::bigint, 'd3 the owner is told (push + email)');
select is((select count(*) from public.notifications where profile_id = 'a1131000-0000-4000-8000-00000000000b' and type = 'agency_notice' and title like 'Heads-up%'),
  1::bigint, 'd4 Ben gets a heads-up');
select is(pg_temp.notes('a1131000-0000-4000-8000-00000000000b', 'billing_charge_failed'), 0::bigint, 'd5 Ben isn''t told his card failed');
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000a');
select is((public.agency_retry() ->> 'retried')::int, 1, 'd6 the owner retries after fixing his card');
select pg_temp.as_owner();
select public.lead_spend_charge_result((select id from public.lead_spend_charges where key = 'p1131_pm_b:team'), 'paid', 'pi_z2', null);
select is((select status from pg_temp.agency()), 'active', 'd7 paid: on again');

-- ── e. Roster changes ──────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000a');
select public.team_remove_member('a1131000-0000-4000-8000-00000000000f');
select pg_temp.as_owner();
select is(public.agent_team_of('a1131000-0000-4000-8000-00000000000f'), null, 'e1 the owner removes an agent');
select is((select status from public.dialer_subscriptions where agent_id = 'a1131000-0000-4000-8000-00000000000f'), 'canceling',
  'e2 their team-paid Dialer runs to the end of their month');
select is((public.dialer_price_for('a1131000-0000-4000-8000-00000000000f') ->> 'cents')::int, 9900, 'e3 public prices for them now');
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000c');
select lives_ok($$ select public.team_leave() $$, 'e4 an agent can leave the team');
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.team_leave() $$, 'P0001', null, 'e5 the owner can''t leave his own team');

-- ── f. Cancel at period end; the team ends ─────────────────────────────────────────────────────────────────────────
select is((public.agency_cancel() ->> 'status'), 'canceling', 'f1 cancel: on to the end of the month paid');
select pg_temp.as_owner();
select ok(pg_temp.notes('a1131000-0000-4000-8000-00000000000b', 'agency_notice') >= 1, 'f2 agents are told ahead');
update public.agent_teams set period_end = public.billing_today() where id = (select id from pg_temp.agency());
select public.agency_tick();
select is((select status from pg_temp.agency()), 'ended', 'f3 at period end the team ends');
select is(public.agent_team_of('a1131000-0000-4000-8000-00000000000b'), null, 'f4 the team is off');
select is((public.billing_book_for('a1131000-0000-4000-8000-00000000000b') ->> 'servicing_only_cents')::int, 49900, 'f5 Ben goes back to public prices');
select is((select count(*) from public.agency_sponsorships where status <> 'ended'), 0::bigint, 'f6 everything the owner paid for ends');
select is((select count(*) from public.agent_team_members where team_id = (select id from pg_temp.agency())), 2::bigint, 'f7 the roster (data) stays');

-- ── g. Admin ───────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000d');
select is(jsonb_array_length(public.admin_agencies() -> 'agencies'), 1, 'g1 admin sees the agency');
select is((select count(*) from jsonb_array_elements(public.admin_teams() -> 'teams') t where t ->> 'name' = 'Olivia Agency'), 0::bigint,
  'g2 the P1120 Teams list stays our own teams');
select public.admin_agency_set((select id from pg_temp.agency()), 'remove');
select pg_temp.as_owner();
select is((select status from pg_temp.agency()), 'removed', 'g3 admin can remove an agency');
select pg_temp.as_user('a1131000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.admin_agency_set((select id from public.agent_teams where kind = 'agency' limit 1), 'pause') $$, '42501', null,
  'g4 agents can''t use the admin controls');

-- ── h. Locked out ──────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_anon();
select throws_ok($$ select public.agency_start('A', '1', '1-5') $$, '42501', null, 'h1 anon can''t start a team');

select * from finish();
rollback;
