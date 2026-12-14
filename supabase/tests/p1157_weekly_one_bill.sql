-- p1157_weekly_one_bill — pgTAP checks for 320_p1157_weekly_one_bill.sql: the weekly Dialer + Text campaign plan per tier
-- (start, hours + texts, extra on the next weekly charge, reset, decline), no per-appointment charge, the one monthly
-- bill (prorated add, one charge on the bill day, turning off at the bill day), an agency owner's team fee on the same
-- bill, our team's prices, the cost-before-confirm quotes, admin totals, and anon locked out.
--
-- RUN: `npm run test:sql -- supabase/tests/p1157_weekly_one_bill.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(49);
-- P1011 (333): Servicing is closed by default; these checks buy it, so open it.
insert into public.app_settings (id) select 1 where not exists (select 1 from public.app_settings);
update public.app_settings set servicing_open = true;

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1157000-0000-4000-8000-00000000000a'::uuid, 'p1157_pub@example.invalid', 'Pat Public'),
               ('a1157000-0000-4000-8000-00000000000b'::uuid, 'p1157_lead@example.invalid', 'Lee Leads'),
               ('a1157000-0000-4000-8000-00000000000c'::uuid, 'p1157_owner@example.invalid', 'Olga Owner'),
               ('a1157000-0000-4000-8000-00000000000e'::uuid, 'p1157_house@example.invalid', 'Hal House'),
               ('a1157000-0000-4000-8000-00000000000f'::uuid, 'p1157_houselead@example.invalid', 'Hana Lead'),
               ('a1157000-0000-4000-8000-00000000000d'::uuid, 'p1157_admin@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'active'
 where id::text like 'a1157000-%' and id <> 'a1157000-0000-4000-8000-00000000000d';
update public.profiles set stripe_customer_id = 'cus_' || right(id::text, 1) where id::text like 'a1157000-%';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1157000-0000-4000-8000-00000000000d';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.day(d text) returns void language sql as $$ select set_config('ohvara.today', d, true); $$;
create function pg_temp.pay(k text) returns void language sql as $$
  select public.lead_spend_charge_result(id, 'paid', 'pi_' || left(md5(id::text), 8), null) from public.lead_spend_charges where id = (
    select id from public.lead_spend_charges where key like k and status = 'due' order by created_at desc limit 1)
$$;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon;

select pg_temp.as_owner();
set local session_replication_role = replica;   -- v4 (P1116) in effect on the test days (the book is append-only)
update public.billing_price_book set effective_from = '2026-11-01' where version = 4;
set local session_replication_role = origin;
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agency_settings (id) values (true) on conflict do nothing;
update public.dialer_settings set public_cents = 14900, team_cents = 10900, included_minutes = 1500, overage_cents_per_hour = 500,
       texts_included = 2000, text_block = 1000, text_block_cents = 1000 where id;
update public.agency_settings set dialer_cents = 12900, plan_cents = 29900, leads_monthly_cents = 59900, servicing_cents = 42900,
       setup_fee_cents = 14900, servicing_step_cents = 24900 where id;
update public.agent_team_settings set servicing_cents = 39900, leads_monthly_cents = 49900, setup_fee_cents = 0, servicing_step_cents = 0 where id;
insert into public.agent_billing_plans (agent_id, card_on_file_at, card_label)
select id, now(), 'Visa ending 4242' from public.profiles where id::text like 'a1157000-%' and role = 'agent'
on conflict (agent_id) do update set card_on_file_at = excluded.card_on_file_at;
-- Our team (house), Hana leads it, Hal is on it.
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active)
values ('b1157000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1157000-0000-4000-8000-00000000000f', 'a1157000-0000-4000-8000-00000000000f', 'house', 'active', true);
select public.agent_team_put('a1157000-0000-4000-8000-00000000000f', 'b1157000-0000-4000-8000-000000000001', 'leader', 'a1157000-0000-4000-8000-00000000000f');
select public.agent_team_put('a1157000-0000-4000-8000-00000000000e', 'b1157000-0000-4000-8000-000000000001', 'admin', 'a1157000-0000-4000-8000-00000000000f');

-- ── a. Prices per tier ─────────────────────────────────────────────────────────────────────────────────────────────
select is((public.dialer_price_for('a1157000-0000-4000-8000-00000000000a') ->> 'cents')::int, 14900, 'a1 public weekly plan is $149');
select is((public.dialer_price_for('a1157000-0000-4000-8000-00000000000e') ->> 'cents')::int, 10900, 'a2 our team pays $109');
select is((public.dialer_price_for('a1157000-0000-4000-8000-00000000000a') ->> 'texts_included')::int, 2000, 'a3 2,000 texts a week');
select is((public.dialer_price_for('a1157000-0000-4000-8000-00000000000a') ->> 'included_minutes')::int, 1500, 'a4 25 hours a week');
select is((public.billing_book_for('a1157000-0000-4000-8000-00000000000e') ->> 'servicing_only_cents')::int, 39900, 'a5 our team: Servicing $399');
select is(public.billing_extra_clients_cents(public.billing_book_for('a1157000-0000-4000-8000-00000000000e'), 250), 0, 'a6 our team: $399 flat, no extra-100 blocks');
select is((public.billing_book_for('a1157000-0000-4000-8000-00000000000e') -> 'setup' ->> 'fee_cents')::int, 0, 'a7 our team: setup waived');

-- ── b. Weekly plan: start, quote words, usage, extra on the next charge, reset ─────────────────────────────────────
select pg_temp.day('2026-12-15');   -- a Tuesday
select pg_temp.as_user('a1157000-0000-4000-8000-00000000000a');
insert into r select 'dq', public.dialer_quote();
insert into r select 'sub', public.dialer_subscribe();
select pg_temp.as_owner();
select is((select v ->> 'today_cents' from r where k = 'dq')::int, 14900, 'b1 quote: today $149');
select is((select v ->> 'weekday' from r where k = 'dq'), 'Tuesday', 'b2 quote: then every Tuesday');
select is((select period_end from public.dialer_subscriptions where agent_id = 'a1157000-0000-4000-8000-00000000000a'), '2026-12-22'::date, 'b3 a week, Tuesday to Tuesday');
select is((select amount_cents from public.lead_spend_charges where agent_id = 'a1157000-0000-4000-8000-00000000000a' and kind = 'dialer_month'), 14900, 'b4 $149 charged now');
select ok((select note like 'Dialer + Text campaign, Dec 15 to Dec 22 · 25 hours + 2,000 texts' from public.lead_spend_charges
            where agent_id = 'a1157000-0000-4000-8000-00000000000a' and kind = 'dialer_month'), 'b5 the charge says what it is');
select pg_temp.pay('dialer_month:a1157000-0000-4000-8000-00000000000a:%');
-- 26 hours on the Dialer and 2,400 texts this week.
insert into public.dialer_sessions (agent_id, via, status, live_at, ended_at, end_reason)
values ('a1157000-0000-4000-8000-00000000000a', 'desktop', 'ended', '2026-12-16 08:00 America/Chicago', '2026-12-17 10:00 America/Chicago', 'test');
insert into public.sms_outbox (to_phone, state, agent_id, priority, purpose, body, status, sent_at)
select '+1512' || (2000000 + g)::text, 'TX', 'a1157000-0000-4000-8000-00000000000a', 3, 'rx_d0', 'hi', 'sent', '2026-12-18 10:00 America/Chicago'
  from generate_series(1, 2400) g;
select pg_temp.day('2026-12-21');
select public.dialer_tick();
select ok((select count(*) from public.notifications where profile_id = 'a1157000-0000-4000-8000-00000000000a' and type = 'dialer_usage') >= 2,
          'b6 told about hours and about texts');
select pg_temp.as_user('a1157000-0000-4000-8000-00000000000a');
insert into r select 'bills', public.my_bills();
select pg_temp.as_owner();
select is((select (v -> 'weekly' ->> 'extra_cents')::int from r where k = 'bills'), 1500, 'b7 Billing shows the extra so far: 60 min $5 + 400 texts $10');
select pg_temp.day('2026-12-22');
select public.dialer_tick();
select is((select amount_cents from public.lead_spend_charges where key = 'dialer_month:a1157000-0000-4000-8000-00000000000a:2026-12-22'), 16400,
          'b8 bill day: $149 + $5 (26 h) + $10 (2,400 texts) in one charge');
select is((select period_start from public.dialer_subscriptions where agent_id = 'a1157000-0000-4000-8000-00000000000a'), '2026-12-22'::date, 'b9 hours and texts reset on the bill day');
select is(public.dialer_texts_used('a1157000-0000-4000-8000-00000000000a', '2026-12-22', '2026-12-29'), 0, 'b10 the new week starts at 0 texts');
-- A decline on the weekly charge: past due, told.
select public.lead_spend_charge_result((select id from public.lead_spend_charges where key = 'dialer_month:a1157000-0000-4000-8000-00000000000a:2026-12-22'), 'failed', 'pi_x', 'card_declined');
select is((select status from public.dialer_subscriptions where agent_id = 'a1157000-0000-4000-8000-00000000000a'), 'past_due', 'b11 a declined week is past due');
select ok((select count(*) from public.notifications where profile_id = 'a1157000-0000-4000-8000-00000000000a' and type = 'billing_charge_failed') = 1,
          'b12 and the agent is told');
select public.lead_spend_charge_result((select id from public.lead_spend_charges where key = 'dialer_month:a1157000-0000-4000-8000-00000000000a:2026-12-22'), 'paid', 'pi_y', null);
select is((select status from public.dialer_subscriptions where agent_id = 'a1157000-0000-4000-8000-00000000000a'), 'active', 'b13 paid on retry: back on');
-- Our team member's week.
select pg_temp.as_user('a1157000-0000-4000-8000-00000000000e');
select public.dialer_subscribe();
select pg_temp.as_owner();
select is((select amount_cents from public.lead_spend_charges where agent_id = 'a1157000-0000-4000-8000-00000000000e' and kind = 'dialer_month'), 10900, 'b14 our team: $109 a week');

-- ── c. Texts and campaigns need the weekly plan ───────────────────────────────────────────────────────────────────
select is(public.dialer_plan_on('a1157000-0000-4000-8000-00000000000a'), true, 'c1 plan on');
select is(public.dialer_plan_on('a1157000-0000-4000-8000-00000000000b'), false, 'c2 no plan, no texts');
select is((public.reactivation_limits('a1157000-0000-4000-8000-00000000000a') ->> 'is_new')::boolean, false, 'c3 no new-agent ramp on the plan');

-- ── d. One monthly bill: Fresh leads on the 1st, Servicing added on the 16th ─────────────────────────────────────
update public.agent_billing_plans set plan = 'paid', setup_paid_at = now(), signed_up_at = now(), leads_setup_at = now(), paid_start = '2026-12-01',
       picked = '{leads}', tier_key = 'leads'
 where agent_id = 'a1157000-0000-4000-8000-00000000000b';
select pg_temp.day('2026-12-16');
select pg_temp.as_user('a1157000-0000-4000-8000-00000000000b');
insert into r select 'q', public.billing_product_quote('servicing');
select pg_temp.as_owner();
select is((select v ->> 'total_cents' from r where k = 'q')::int, 25755, 'd1 today: $257.55 for the 16 days left of December');
select is((select v ->> 'then_cents' from r where k = 'q')::int, 119800, 'd2 then $1,198 every month');
select is((select v ->> 'bill_to' from r where k = 'q'), '2027-01-01', 'd3 on the 1st');
select pg_temp.as_owner();   -- lead-spend adds it (service role)
insert into r select 'add', public.billing_product_add('servicing', null, null, 'a1157000-0000-4000-8000-00000000000b');
select pg_temp.pay('product_add:a1157000-0000-4000-8000-00000000000b:%');
select is((select paid_start from public.agent_billing_plans where agent_id = 'a1157000-0000-4000-8000-00000000000b'), '2026-12-01'::date, 'd4 the bill day stays the 1st');
select ok((select 'servicing' = any(picked) from public.agent_billing_plans where agent_id = 'a1157000-0000-4000-8000-00000000000b'), 'd5 Servicing is on');
select pg_temp.day('2027-01-01');
select public.billing_plan_month_run();
select is((select amount_cents from public.lead_spend_charges where key = 'plan_month:a1157000-0000-4000-8000-00000000000b:2027-01-01'), 119800,
          'd6 Jan 1: one bill, Fresh leads + Servicing $1,198');
-- Turn Servicing off: stays until Feb 1, then drops; no refund.
update public.agent_billing_plans set picked_next = '{leads}', picked_next_from = '2027-02-01' where agent_id = 'a1157000-0000-4000-8000-00000000000b';
select is(public.billing_month_total('a1157000-0000-4000-8000-00000000000b'), 69900, 'd7 next bill shows without Servicing');
select ok((select 'servicing' = any(picked) from public.agent_billing_plans where agent_id = 'a1157000-0000-4000-8000-00000000000b'), 'd8 Servicing still on until the bill day');
select pg_temp.day('2027-02-01');
select public.billing_daily_sweep();
select is((select amount_cents from public.lead_spend_charges where key = 'plan_month:a1157000-0000-4000-8000-00000000000b:2027-02-01'), 69900,
          'd9 Feb 1: Servicing dropped, $699');
select is((select count(*)::int from public.lead_spend_charges where agent_id = 'a1157000-0000-4000-8000-00000000000b' and amount_cents < 0), 0, 'd10 no refunds or credits');

-- ── e. Agency owner: team fee + agency prices on one bill ─────────────────────────────────────────────────────────
update public.agent_billing_plans set plan = 'paid', setup_paid_at = now(), signed_up_at = now(), leads_setup_at = now(), paid_start = '2026-12-01',
       picked = '{leads}', tier_key = 'leads'
 where agent_id = 'a1157000-0000-4000-8000-00000000000c';
select pg_temp.day('2026-12-16');
select pg_temp.as_user('a1157000-0000-4000-8000-00000000000c');
insert into r select 'aq', public.agency_quote();
insert into r select 'ag', public.agency_start('Olga Agency', '7654321', '6-15', true, 'p1132-v1');
select pg_temp.as_owner();
select is((select v ->> 'today_cents' from r where k = 'aq')::int, 15432, 'e1 team fee today: 16 of 31 days of $299');
select is((select amount_cents from public.lead_spend_charges where kind = 'agency_month' and agent_id = 'a1157000-0000-4000-8000-00000000000c'), 15432, 'e2 charged prorated');
select pg_temp.pay('agency_month:%');
select is((select period_end from public.agent_teams where leader_id = 'a1157000-0000-4000-8000-00000000000c' and kind = 'agency'), '2027-01-01'::date,
          'e3 the team bills on the owner''s day');
select pg_temp.day('2027-01-01');
select public.agency_tick();
select is((select count(*)::int from public.lead_spend_charges where kind = 'agency_month' and agent_id = 'a1157000-0000-4000-8000-00000000000c'), 1,
          'e4 no separate team bill on the shared day');
select public.billing_plan_month_run();
select is((select amount_cents from public.lead_spend_charges where key = 'plan_month:a1157000-0000-4000-8000-00000000000c:2027-01-01'), 89800,
          'e5 one bill: agency Fresh leads $599 + team fee $299');
select is((select team_fee_cents from public.lead_spend_charges where key = 'plan_month:a1157000-0000-4000-8000-00000000000c:2027-01-01'), 29900, 'e6 the team fee is a line on it');
select is((select period_end from public.agent_teams where leader_id = 'a1157000-0000-4000-8000-00000000000c' and kind = 'agency'), '2027-02-01'::date, 'e7 the team rolls with it');
select public.agency_tick();
select is((select count(*)::int from public.lead_spend_charges where agent_id = 'a1157000-0000-4000-8000-00000000000c' and created_at is not null and kind in ('agency_month', 'plan_month')), 2,
          'e8 still nothing extra after the tick');
select public.lead_spend_charge_result((select id from public.lead_spend_charges where key = 'plan_month:a1157000-0000-4000-8000-00000000000c:2027-01-01'), 'failed', 'pi_z', 'card_declined');
select is((select status from public.agent_teams where leader_id = 'a1157000-0000-4000-8000-00000000000c' and kind = 'agency'), 'past_due', 'e9 a declined bill puts the team past due (grace)');
-- Our team leader: no team fee, ever.
select is(public.billing_month_total('a1157000-0000-4000-8000-00000000000f'), 0, 'e10 our team leader: no team fee');

-- ── f. No per-appointment charge ────────────────────────────────────────────────────────────────────────────────
select is((select count(*)::int from public.lead_spend_charges where kind = 'reactivation_delivery' and status in ('due', 'failed')), 0, 'f1 nothing owed per appointment');
select ok(position('lead_spend_charges' in pg_get_functiondef('public.reactivation_bill(uuid)'::regprocedure)) = 0, 'f2 a delivery never makes a charge');

-- ── g. Admin totals; anon locked out ──────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1157000-0000-4000-8000-00000000000d');
select is((select (x ->> 'weekly_cents')::int from jsonb_array_elements(public.admin_agent_bills()) x where x ->> 'agent_id' = 'a1157000-0000-4000-8000-00000000000a'),
          14900, 'g1 Admin › Agents: weekly total');
select pg_temp.as_user('a1157000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.admin_agent_bills() $$, '42501', null, 'g2 agents can''t read the admin totals');
select pg_temp.as_anon();
select throws_ok($$ select public.my_bills() $$, '42501', null, 'g3 anon can''t call my_bills');

select * from finish();
rollback;
