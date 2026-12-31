-- p1272_after_delete — pgTAP checks for 407: nobody is charged after they delete, and a client between two policies stays protected and gets an agent.
-- RUN: `npm run test:sql -- supabase/tests/p1272_after_delete.sql` (PGlite, in memory). Never against live.
begin;
update public.app_settings set same_for_all = false, delete_stops_charges = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();
alter default privileges grant select on tables to authenticated, service_role;     -- for the scratch tables below
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1272000-0000-4000-8000-0000000000' || k)::uuid $$;
create function pg_temp.t(n int) returns uuid language sql immutable as $$ select ('c1272000-0000-4000-8000-00000000000' || n)::uuid $$;   -- 1 = the test team (house), the rest are real teams
create function pg_temp.d() returns date language sql stable security definer as $$ select public.billing_today() $$;
create function pg_temp.op(num text) returns uuid language sql stable security definer as $$ select id from public.old_policies where old_num = num $$;
create function pg_temp.pol(k text) returns uuid language sql immutable as $$ select ('b1272000-0000-4000-8000-0000000000' || k)::uuid $$;
create function pg_temp.bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('role', 'service_role', true); $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create function pg_temp.be(k text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated', 'session_id', pg_temp.u(k))::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.mk(k text, nm text, team int default null, job text default 'agent') returns void language plpgsql as $$
begin
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', 'p1272_' || k || '@example.com', now(), jsonb_build_object('provider', 'email', 'role', job), jsonb_build_object('full_name', nm), now(), now());
  update profiles set full_name = nm, stripe_customer_id = 'cus_' || k where id = pg_temp.u(k);
  if team is not null then perform agent_team_put(pg_temp.u(k), pg_temp.t(team), 'admin', null); end if;
end; $$;
create function pg_temp.gone(k text) returns text language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.bot(); v := account_delete(pg_temp.u(k)); perform pg_temp.owner();
  return case when v ->> 'deleted' = 'true' then 'ok' else v::text end;
exception when others then perform pg_temp.owner(); return sqlerrm; end; $$;
create function pg_temp.dials(k text, st text default 'active', ends int default 5) returns void language sql as $$
  insert into dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, cancel_at) values (pg_temp.u(k), st, 14900, 1200, 500, pg_temp.d() + ends - 7, pg_temp.d() + ends, case when st = 'canceling' then pg_temp.d() + ends end)
  on conflict (agent_id) do update set status = excluded.status, period_start = excluded.period_start, period_end = excluded.period_end, cancel_at = excluded.cancel_at, ended_at = null $$;
create function pg_temp.owes(k text, kind_ text, st text default 'due', team int default null, payer text default null, fee int default null, note_ text default null) returns uuid language sql as $$
  insert into lead_spend_charges (agent_id, payer_id, team_id, week_start, kind, amount_cents, key, status, note, bill_from, bill_to, plan_cents, extra_cents, products, tier_to, team_fee_cents)
  values (pg_temp.u(k), pg_temp.u(payer), pg_temp.t(team), billing_week_of(pg_temp.d()), kind_, 14900, 't:' || gen_random_uuid(), st, note_, pg_temp.d() - 5, pg_temp.d() + 25, case when kind_ = 'plan_month' then 14900 - coalesce(fee, 0) end, case when kind_ = 'plan_month' then 0 end,
          case when kind_ = 'plan_month' then array['servicing'] end, case when kind_ = 'plan_month' then 'servicing' end, fee) returning id $$;
create function pg_temp.st(c uuid) returns text language sql as $$ select status from lead_spend_charges where id = c $$;
create function pg_temp.team(n int, k text, st text default 'active', ends int default 10) returns void language sql as $$
  insert into agent_teams (id, name, leader_id, created_by, kind, status, active, period_start, period_end, plan_cents) values (pg_temp.t(n), 'Crew ' || n, pg_temp.u(k), pg_temp.u(k), 'agency', st, st <> 'pending', pg_temp.d() + ends - 30, pg_temp.d() + ends, 29900);
  select agent_team_put(pg_temp.u(k), pg_temp.t(n), 'admin', null); $$;
create function pg_temp.pays(n int, what text, k text default null) returns void language sql as $$ insert into agency_sponsorships (team_id, product, agent_id) values (pg_temp.t(n), what, pg_temp.u(k)) $$;
-- The next bill comes round for one person and whoever they lead: everything that ends or renews does it today. Says what got written, and what the card charger was handed.
create function pg_temp.next_bill(k text) returns text language plpgsql as $$
declare t0 timestamptz := clock_timestamp(); made text; handed text; seen uuid[] := array(select id from lead_spend_charges);
begin
  update dialer_subscriptions set period_start = pg_temp.d() - 7, period_end = pg_temp.d(), cancel_at = case when cancel_at is not null then pg_temp.d() end where agent_id = pg_temp.u(k) and status <> 'ended';
  update agent_teams set period_start = pg_temp.d() - 30, period_end = pg_temp.d() where leader_id = pg_temp.u(k) and kind = 'agency' and status <> 'ended';
  perform pg_temp.bot();
  perform dialer_tick(); perform agency_tick(); perform billing_plan_month_run(); perform lead_pause_daily(); perform lead_spend_nightly((pg_temp.d() - 1)::date);
  perform pg_temp.owner();
  select string_agg(kind || ' ' || status, ', ' order by kind) into made from lead_spend_charges where not id = any (seen) and coalesce(payer_id, agent_id) = pg_temp.u(k);
  perform pg_temp.bot();
  select string_agg((x ->> 'kind') || case when x ->> 'gone' = 'true' then ' gone' else '' end, ', ' order by x ->> 'kind') into handed from lead_spend_claim_charges(100, pg_temp.u(k)) x;
  perform pg_temp.owner();
  return coalesce('made: ' || made, 'nothing') || coalesce(' | handed over: ' || handed, '');
end; $$;
create function pg_temp.bells(k text, like_ text default '%') returns text language sql as $$ select string_agg(title || ' // ' || detail, ' ## ' order by created_at, title) from notifications where profile_id = pg_temp.u(k) and (title like like_ or detail like like_) $$;
create function pg_temp.err(q text) returns text language plpgsql as $$ begin execute q; return 'fine'; exception when others then return sqlerrm; end; $$;

select pg_temp.mk('a1', 'Adria Minford', null, 'admin'); select pg_temp.mk('a2', 'Boris Seconde', null, 'admin'); select pg_temp.mk('b1', 'Olive Keeperson');
insert into agent_team_settings (id) values (true) on conflict do nothing; insert into agency_settings (id) values (true) on conflict do nothing; insert into dialer_settings (id) values (true) on conflict do nothing;
insert into app_settings (id) select 1 where not exists (select 1 from app_settings);
update app_settings set delete_clears_all = true where id = 1;                            -- as on live since Dec 26
select pg_temp.be('a1'); select admin_servicing_open(true); select pg_temp.owner();       -- so a team can pay for Servicing
insert into agent_teams (id, name, leader_id, created_by, kind, status, active, is_test, call_sheets_on) values (pg_temp.t(1), 'Test Crew', pg_temp.u('b1'), pg_temp.u('b1'), 'house', 'active', true, true, true);
select agent_team_put(pg_temp.u('b1'), pg_temp.t(1), 'admin', null);

-- ── a. the switch is off: the test team has it, everyone else is exactly as before ──
select is((select delete_stops_charges from app_settings where id = 1), false, 'a1 off to begin with');
select pg_temp.mk('10', 'Before Bea'); select pg_temp.dials('10'); select pg_temp.mk('11', 'Testy Tess', 1); select pg_temp.dials('11'); select pg_temp.mk('12', 'Before Ben'); select pg_temp.team(2, '12'); select pg_temp.owes('12', 'agency_month', 'failed', 2) is not null;
select is(pg_temp.gone(k), 'ok', 'a2 ' || k || ' deletes') from (values ('10'), ('11'), ('12')) x(k);
select is((select string_agg(status, ',' order by agent_id) from dialer_subscriptions where agent_id in (pg_temp.u('10'), pg_temp.u('11'))), 'active,ended', 'a3 only the test team''s Dialer ends');
select is(pg_temp.next_bill('10'), 'made: dialer_month due | handed over: dialer_month', 'a4 a real person is still charged, as before');
select is(pg_temp.next_bill('11'), 'nothing', 'a5 someone on the test team isn''t');
select is((select status from agent_teams where id = pg_temp.t(2)), 'active', 'a6 and a real team goes on, as before');
select is(pg_temp.err($$ select pg_temp.be('a1'); update app_settings set delete_stops_charges = true where id = 1 $$), 'The live switches are not changed in the portal. Ohvara turns them on with Brayden''s yes.', 'a7 an admin can''t turn it on in the portal'); select pg_temp.owner();
select pg_temp.be('10'); select is(my_delete_stops(), null, 'a8 the delete window keeps its old words'); select pg_temp.owner();

-- ── b. the switch goes on: whoever deleted earlier is caught up with, first thing ──
update app_settings set delete_stops_charges = true where id = 1;
select pg_temp.bot(); select dialer_tick(); select pg_temp.owner();
select is((select status from dialer_subscriptions where agent_id = pg_temp.u('10')), 'ended', 'b1 the Dialer of someone who deleted before');
select is((select string_agg(status, ',') from lead_spend_charges where agent_id = pg_temp.u('10')), 'processing', 'b2 a charge already at Stripe waits for its answer');
select is((select row(status, end_reason)::text || ' / ' || (select string_agg(status, ',') from lead_spend_charges where agent_id = pg_temp.u('12')) from agent_teams where id = pg_temp.t(2)), '(ended,canceled) / cancelled', 'b3 the team that hadn''t paid ends, and what it owed is dropped');
select is(pg_temp.next_bill('12'), 'nothing', 'b4 nothing comes after');

-- ── c. no plan, and a Dialer of their own ──
select pg_temp.mk('20', 'Nina Noplan'); select is(pg_temp.gone('20'), 'ok', 'c1 no plan: deletes');
select is((select count(*) from agent_billing_events where agent_id = pg_temp.u('20') and kind = 'account_stopped'), 0::bigint, 'c2 and nothing is written about money'); select is(pg_temp.next_bill('20'), 'nothing', 'c3 nor charged');
select pg_temp.mk('21', 'Dora Dialer'); select pg_temp.dials('21'); insert into dialer_sessions (agent_id, via, status) values (pg_temp.u('21'), 'browser', 'live');
create temp table c21 as select pg_temp.owes('21', 'dialer_month') due, pg_temp.owes('21', 'dialer_overage', 'failed') bad, pg_temp.owes('21', 'dialer_month', 'awaiting') win, pg_temp.owes('21', 'dialer_month', 'paid') paid, pg_temp.owes('21', 'nightly', 'due', null, null, null, rpad('x', 300, 'x')) long where false;
insert into c21 (due, bad, win, paid) select pg_temp.owes('21', 'dialer_month'), pg_temp.owes('21', 'dialer_overage', 'failed'), pg_temp.owes('21', 'dialer_month', 'awaiting'), pg_temp.owes('21', 'dialer_month', 'paid', null, null, null, rpad('x', 300, 'x'));
select pg_temp.be('21'); select is(my_delete_stops() - 'card', '{"dialer": true, "team": null, "ends": null, "agents": 0, "pays": false}'::jsonb, 'c4 the window says what stops'); select pg_temp.owner();
select is(pg_temp.gone('21'), 'ok', 'c5 deletes');
select is((select row(d.status, d.ended_at is not null, (select status || ' ' || end_reason from dialer_sessions where agent_id = d.agent_id))::text from dialer_subscriptions d where agent_id = pg_temp.u('21')), '(ended,t,"ended dialer_ended")', 'c6 the Dialer and the call session end');
select is((select row(pg_temp.st(due), pg_temp.st(bad), pg_temp.st(win), pg_temp.st(paid))::text from c21), '(cancelled,cancelled,cancelled,paid)', 'c7 what waited, what was declined and the open payment window are cancelled; what was paid stays');
select is(pg_temp.next_bill('21'), 'nothing', 'c8 nothing is written or handed to the card charger');
update lead_spend_charges set status = 'due' where id in (select bad from c21); select is(pg_temp.st((select bad from c21)), 'cancelled', 'c9 the morning retry can''t bring one back');
select is((select count(*) from lead_spend_charges where agent_id = pg_temp.u('21')), 4::bigint, 'c10 four lines, before and after');
select pg_temp.owes('21', 'reactivation_delivery') is null; select is((select count(*) from lead_spend_charges where agent_id = pg_temp.u('21')), 4::bigint, 'c11 a new one can''t be written');
select is((select after::text from agent_billing_events where agent_id = pg_temp.u('21') and kind = 'account_stopped'), '{"teams": 0, "dialer": true, "charges": 3}', 'c12 one line says what stopped');
select pg_temp.bot(); select dialer_tick(), dialer_tick(); select pg_temp.owner(); select is((select count(*) from agent_billing_events where agent_id = pg_temp.u('21') and kind = 'account_stopped'), 1::bigint, 'c13 and it stays one');

-- ── d. each plan: Servicing, fresh leads with a pause that ends ──
select pg_temp.mk('30', 'Serena Servicing'); update profiles set billing_status = 'active', has_servicing = true where id = pg_temp.u('30');
insert into agent_billing_plans (agent_id, plan, products, picked, setup_paid_at, paid_start, card_on_file_at, card_label) values (pg_temp.u('30'), 'paid', 'servicing', '{servicing}', now() - interval '40 days', (pg_temp.d() - interval '1 month')::date, now(), 'Visa 4242') on conflict (agent_id) do update set plan = 'paid', products = 'servicing', picked = '{servicing}', setup_paid_at = excluded.setup_paid_at, paid_start = excluded.paid_start, card_on_file_at = excluded.card_on_file_at;
create temp table c30 as select pg_temp.owes('30', 'plan_month', 'failed') id;
select pg_temp.be('30'); select is(my_delete_stops() ->> 'card', 'true', 'd1 the window knows there''s a card'); select pg_temp.owner();
select is(pg_temp.gone('30'), 'ok', 'd2 deletes'); select is(pg_temp.st((select id from c30)), 'cancelled', 'd3 a declined plan month is dropped'); select is(pg_temp.next_bill('30'), 'nothing', 'd4 no plan month comes');
select pg_temp.mk('31', 'Lena Leads'); update profiles set billing_status = 'active' where id = pg_temp.u('31');
insert into agent_billing_plans (agent_id, plan, products, picked, setup_paid_at, paid_start) values (pg_temp.u('31'), 'paid', 'leads', '{leads}', now() - interval '40 days', pg_temp.d() - 12) on conflict (agent_id) do update set plan = 'paid', products = 'leads', picked = '{leads}', setup_paid_at = excluded.setup_paid_at, paid_start = excluded.paid_start;
insert into agent_lead_settings (agent_id) values (pg_temp.u('31')) on conflict do nothing;
insert into agent_lead_pause (agent_id, active, paused_at, resume_on, was_active) values (pg_temp.u('31'), true, now() - interval '3 days', pg_temp.d(), true);
select is(pg_temp.gone('31'), 'ok', 'd5 fresh leads, paused until today: deletes'); select is(pg_temp.next_bill('31'), 'nothing', 'd6 the pause doesn''t end by itself, and nothing is charged');
select is((select row(z.active, z.resume_on, s.active)::text from agent_lead_pause z join agent_lead_settings s using (agent_id) where z.agent_id = pg_temp.u('31')), '(t,,f)', 'd7 their ads stay off');

-- ── e. a team owner with agents. This month is paid: the team runs to that day, and nobody pays for it again ──
select pg_temp.mk('40', 'Olga Owner'); select pg_temp.team(3, '40'); select pg_temp.mk('41', 'Mia Member', 3); select pg_temp.mk('42', 'Moe Member', 3); select pg_temp.dials('41', 'active', 4); select pg_temp.dials('40');
select pg_temp.pays(3, 'servicing'); select pg_temp.pays(3, 'dialer', '41'); select pg_temp.pays(3, 'leads_spend', '42');
create temp table c40 as select pg_temp.owes('41', 'dialer_month', 'due', 3, '40') a, pg_temp.owes('42', 'nightly', 'processing', 3, '40') b where false;
insert into c40 (a) select pg_temp.owes('41', 'dialer_month', 'due', 3, '40');
delete from notifications;
select pg_temp.be('40'); select is(my_delete_stops() - 'card', jsonb_build_object('dialer', true, 'team', 'Crew 3', 'ends', pg_temp.d() + 10, 'agents', 2, 'pays', true), 'e1 the window says when the team ends and who is told'); select pg_temp.owner();
select is(pg_temp.gone('40'), 'ok', 'e2 deletes');
select is((select row(status, active, period_end - pg_temp.d(), leader_id = pg_temp.u('40'))::text from agent_teams where id = pg_temp.t(3)), '(canceling,t,10,t)', 'e3 the team stays on to the day it''s paid to');
select is((select count(*) from agency_sponsorships where team_id = pg_temp.t(3) and status <> 'ended'), 0::bigint, 'e4 nothing of their agents'' is on the owner''s card any more');
select is(pg_temp.st((select a from c40)), 'cancelled', 'e5 nor what was waiting for it');
select is((select status || ' ' || (cancel_at - pg_temp.d()) from dialer_subscriptions where agent_id = pg_temp.u('41')), 'canceling 4', 'e6 an agent''s Dialer runs to the day it''s paid to');
select is(pg_temp.bells('42'), 'Crew 3 ends ' || to_char(pg_temp.d() + 10, 'Mon FMDD') || ' // Your team owner closed their account. After that you pay public prices at your next bill. They paid for Fresh leads daily spend and Servicing for you. From now on that''s on your own bill. Keep it, or turn it off in Billing.', 'e7 an agent is told once, with all of it');
select is((select count(*) from notifications where profile_id = pg_temp.u('41')), 2::bigint, 'e8 the one with a Dialer gets its own date for that too');
select ok(pg_temp.bells('41') like '%Crew 3 stops paying for your Dialer // Your Dialer runs to ' || to_char(pg_temp.d() + 4, 'Mon FMDD') || '%', 'e9 and it says so');
select is(pg_temp.next_bill('40'), 'nothing', 'e10 the day comes: no charge');
select is((select row(status, active, end_reason, (select count(*) from agent_team_members where team_id = t.id))::text from agent_teams t where id = pg_temp.t(3)), '(ended,f,canceled,3)', 'e11 the team ends, and nobody is taken off it');
select is(agency_covers(pg_temp.u('42'), 'servicing'), null, 'e12 the agents are on their own bill');
select pg_temp.bot(); select agency_turn_on(pg_temp.t(3), pg_temp.d(), pg_temp.d() + 30); select pg_temp.owner(); select is((select status from agent_teams where id = pg_temp.t(3)), 'ended', 'e13 nothing turns it back on');
update agent_teams set status = 'paused' where id = pg_temp.t(3); select pg_temp.be('a1');
select is(pg_temp.err($$ select admin_agency_set(pg_temp.t(3), 'resume') $$), 'The owner deleted their account, so this team can''t be turned back on', 'e14 not an admin either, and it says why'); select pg_temp.owner();

-- ── f. an owner whose month isn't paid, three ways, and one who never finished paying ──
select pg_temp.mk('50', 'Declan Due'); select pg_temp.team(4, '50'); select pg_temp.mk('51', 'Ada Agent', 4); create temp table c50 as select pg_temp.owes('50', 'agency_month', 'due', 4) id;
select pg_temp.mk('52', 'Pam Plan'); select pg_temp.team(5, '52', 'past_due'); create temp table c52 as select pg_temp.owes('52', 'plan_month', 'failed', null, null, 10000) id;
select pg_temp.mk('53', 'Wilma Window'); select pg_temp.team(6, '53', 'pending'); create temp table c53 as select pg_temp.owes('53', 'agency_month', 'awaiting', 6) id;
select pg_temp.mk('54', 'Cass Cancelled'); select pg_temp.team(7, '54', 'canceling'); update agent_teams set grace_until = now() + interval '1 day' where id = pg_temp.t(7); select pg_temp.owes('54', 'agency_month', 'failed', 7) is not null;
select pg_temp.be('50'); select is(my_delete_stops() -> 'ends', 'null'::jsonb, 'f1 not paid: the window gives no date'); select pg_temp.owner();
select is(pg_temp.gone(k), 'ok', 'f2 ' || k || ' deletes') from (values ('50'), ('52'), ('53'), ('54')) x(k);
select is((select string_agg(status || ' ' || end_reason, ', ' order by id) from agent_teams where id in (pg_temp.t(4), pg_temp.t(5), pg_temp.t(6), pg_temp.t(7))), 'ended canceled, ended canceled, ended canceled, ended canceled', 'f3 those teams end now');
select is((select string_agg(status, ',') from lead_spend_charges where agent_id in (pg_temp.u('50'), pg_temp.u('52'), pg_temp.u('53'), pg_temp.u('54'))), 'cancelled,cancelled,cancelled,cancelled', 'f4 and nothing is owed');
select is((select count(*) from notifications where profile_id = pg_temp.u('51') and title = 'Crew 4 ended'), 1::bigint, 'f5 their agent is told once');
-- the payment window was still open in another tab and went through
select pg_temp.bot(); select is(lead_spend_charge_result((select id from c53), 'paid', 'pi_late') ->> 'duplicate', 'true', 'f6 an answer for a cancelled one changes nothing'); select pg_temp.owner(); select is((select status from agent_teams where id = pg_temp.t(6)), 'ended', 'f7 and the team stays off');

-- ── g. our own team: a Team Leader who paid for things ──
insert into agent_teams (id, name, leader_id, created_by, kind, status, active) select pg_temp.t(8), 'House Eight', pg_temp.u('60'), pg_temp.u('60'), 'house', 'active', true from (select pg_temp.mk('60', 'Hank House')) x; select agent_team_put(pg_temp.u('60'), pg_temp.t(8), 'admin', null); select pg_temp.mk('61', 'Hal Helper', 8); select pg_temp.pays(8, 'servicing');
delete from notifications; select is(pg_temp.gone('60'), 'ok', 'g1 deletes'); select is((select row(status, active)::text from agent_teams where id = pg_temp.t(8)), '(active,t)', 'g2 the team goes on');
select is(pg_temp.bells('61'), 'House Eight stops paying for Servicing // Your Team Leader closed their account. From now on it''s on your own bill. Keep it, or turn it off in Billing.', 'g3 his agent is told what changes');

-- ── h. the other way round: an owner pays, and one of their agents deletes ──
select pg_temp.mk('70', 'Lea Leader'); select pg_temp.team(9, '70'); select pg_temp.mk('71', 'Gone Gus', 9); select pg_temp.mk('72', 'Here Hera', 9); select pg_temp.dials('71'); select pg_temp.dials('72'); select pg_temp.pays(9, 'dialer'); select pg_temp.pays(9, 'servicing', '71');
create temp table c70 as select pg_temp.owes('71', 'dialer_month', 'due', 9, '70') mon, pg_temp.owes('71', 'reactivation_delivery', 'due', 9, '70') used, pg_temp.owes('72', 'dialer_month', 'due', 9, '70') other;
delete from notifications;
select is(pg_temp.gone('71'), 'ok', 'h1 deletes');
select is((select row(pg_temp.st(mon), pg_temp.st(used), pg_temp.st(other))::text from c70), '(cancelled,due,due)', 'h2 the owner doesn''t pay for a Dialer month that just stopped. What was used, and the others, stay');
select is((select string_agg(product || ' ' || status, ', ' order by product) from agency_sponsorships where team_id = pg_temp.t(9)), 'dialer active, servicing ended', 'h3 what was only for them ends; the team''s goes on');
select is(pg_temp.bells('70'), null, 'h4 the owner hears nothing they have to do');
select is((select string_agg(status, ',' order by agent_id) from dialer_subscriptions where agent_id in (pg_temp.u('71'), pg_temp.u('72'))), 'ended,active', 'h5 only theirs ends');
select pg_temp.be('70'); select agency_sponsor_set('dialer', pg_temp.u('71'), true); select pg_temp.owner();
select is((select status from dialer_subscriptions where agent_id = pg_temp.u('71')) || ' ' || (select count(*) from lead_spend_charges where agent_id = pg_temp.u('71')), 'ended 2', 'h6 and paying for them again starts nothing');

-- ── i. a payment that was already on its way when they deleted ──
select pg_temp.mk('80', 'Penny Pending'); select pg_temp.dials('80'); create temp table c80 as select pg_temp.owes('80', 'dialer_month', 'processing') id; update lead_spend_charges set updated_at = now() - interval '5 minutes', stripe_pi = 'pi_80' where id in (select id from c80);
select pg_temp.mk('81', 'Paula Paid'); select pg_temp.dials('81', 'past_due'); create temp table c81 as select pg_temp.owes('81', 'dialer_month', 'processing') id;
select pg_temp.mk('82', 'Tim Team'); select pg_temp.team(0, '82'); create temp table c82 as select pg_temp.owes('82', 'agency_month', 'processing', 0) id; select pg_temp.mk('83', 'Una Under', 0);
delete from notifications;
select is(pg_temp.gone(k), 'ok', 'i1 ' || k || ' deletes') from (values ('80'), ('81'), ('82')) x(k);
select is((select row(x ->> 'gone', x ->> 'stripe_pi')::text from (select pg_temp.bot()) b, lead_spend_claim_charges(50, pg_temp.u('80')) x), '(true,pi_80)', 'i2 the charger is told they''re gone, with the payment to ask about'); select pg_temp.owner();
delete from notifications;
select pg_temp.bot(); select is(lead_spend_charge_result((select id from c80), 'failed', 'pi_80', 'Your card was declined.') ->> 'status', 'cancelled', 'i3 it didn''t go through: that''s the end of it'); select pg_temp.owner();
select is((select count(*) from notifications), 0::bigint, 'i4 nobody gets a "your card was declined"');
select pg_temp.bot(); select is(lead_spend_charge_result((select id from c81), 'paid', 'pi_81') ->> 'status', 'paid', 'i5 it went through: written down as paid'); select pg_temp.owner();
select is((select status from dialer_subscriptions where agent_id = pg_temp.u('81')), 'ended', 'i6 without the Dialer coming back');
select is(pg_temp.bells('a1'), 'A payment went through after a delete // $149.00 · id ' || left(pg_temp.u('81')::text, 8) || '. It was already at Stripe when they deleted. See if it should go back.', 'i7 and an admin is asked to look at it');
select is((select status from agent_teams where id = pg_temp.t(0)), 'canceling', 'i8 a team whose month is still on its way isn''t ended yet');
select pg_temp.bot(); select lead_spend_charge_result((select id from c82), 'failed', 'pi_82', 'declined'); select pg_temp.owner();
select is((select status from agent_teams where id = pg_temp.t(0)), 'ended', 'i9 it is once that didn''t go through'); select is((select count(*) from notifications where profile_id = pg_temp.u('83') and title = 'Crew 0 ended'), 1::bigint, 'i10 and its agent is told');

-- ── j. somebody else, while all this is on ──
select pg_temp.mk('90', 'Still Stella'); select pg_temp.dials('90'); create temp table c90 as select pg_temp.owes('90', 'dialer_month', 'failed') id;
select is(pg_temp.next_bill('90'), 'made: dialer_month due | handed over: dialer_month', 'j1 is charged as always'); update lead_spend_charges set status = 'due' where id in (select id from c90); select is(pg_temp.st((select id from c90)), 'due', 'j2 and a retry is a retry');
select pg_temp.bot(); select is(lead_spend_charge_result((select id from c90), 'failed', null, 'no') ->> 'status', 'failed', 'j3 declined is declined'); select pg_temp.owner();
select is((select count(*) from (select account_charges_stop(pg_temp.u('90')) v) x where v is not null), 0::bigint, 'j4 and nothing can be stopped for someone who''s still here');

-- ══ a client between two policies ══
select pg_temp.mk('f1', 'Vera Va', null, 'fulfillment');
create function pg_temp.client(k text, who text, nm text, ours boolean default false) returns void language sql as $$
  insert into policies (id, agent_id, client_first_name, client_last_name, client_phone, replaced_old_policy, new_issued_on, fulfillment_assigned) values (pg_temp.pol(k), pg_temp.u(who), split_part(nm, ' ', 1), split_part(nm, ' ', 2), '+121455501' || k, true, pg_temp.d() - 3, false);
  insert into old_policies (agent_id, policy_id, main, first, last, phone, car, old_car, old_num, issued_on) values (pg_temp.u(who), pg_temp.pol(k), true, split_part(nm, ' ', 1), split_part(nm, ' ', 2), '+121455501' || k, 'Americo', 'Old Carrier', 'OLD-' || k, pg_temp.d() - 3) $$;
create function pg_temp.alone() returns jsonb language plpgsql as $$ declare v jsonb; begin perform pg_temp.be('a1'); v := admin_clients_alone(); perform pg_temp.owner(); return v; end; $$;
create function pg_temp.names() returns text language sql as $$ select string_agg((x ->> 'first') || ' ' || (x ->> 'state') || case when (x ->> 'ours')::boolean then ' ours' else '' end, ', ' order by o) from jsonb_array_elements(pg_temp.alone() -> 'items') with ordinality y(x, o) $$;
select pg_temp.mk('c1', 'Agnes Holdings', 1); select pg_temp.mk('c2', 'Nora Newagent', 1); select pg_temp.mk('c3', 'Outside Otto'); select pg_temp.mk('c4', 'Servy Servicing', 1); update profiles set has_servicing = true, billing_exempt = true where id = pg_temp.u('c4');
select pg_temp.client('31', 'c1', 'Clara Client'); select pg_temp.client('32', 'c1', 'Kept Kurt'); update old_policies set kept_at = now() where policy_id = pg_temp.pol('32');
select pg_temp.client('33', 'c1', 'Donna Done'); update old_policies set done_on = pg_temp.d(), done_by = 'agent' where policy_id = pg_temp.pol('33');
select pg_temp.client('34', 'c1', 'Finn Finished'); update old_policies set done_on = pg_temp.d(), done_by = 'vas' where policy_id = pg_temp.pol('34');
select pg_temp.client('35', 'c1', 'Archie Archived'); update policies set archived_at = now() where id = pg_temp.pol('35');
insert into old_policies (agent_id, main, first, last, phone, car, old_car, old_num) values (pg_temp.u('c1'), true, 'Sheet', 'Only', '+12145559999', 'Americo', 'Old Carrier', 'SHEET-1');
insert into old_policies (agent_id, policy_id, main, first, last, phone, car, old_car, old_num, issued_on) values (pg_temp.u('c1'), pg_temp.pol('31'), false, 'Clara', 'Client', '+12145550131', 'Americo', 'Second Old', 'OLD-31B', pg_temp.d() - 3);
select is(jsonb_array_length(pg_temp.alone() -> 'items'), 0, 'k1 nobody on the admin''s list while she''s here');
create temp table held as select k, replacement_gate_closed(p) was from (values ('31'), ('32'), ('33')) x(k) join policies p on p.id = pg_temp.pol(k);
delete from notifications; select is(pg_temp.gone('c1'), 'ok', 'k2 their agent deletes');
select is((select string_agg(k || ' ' || was || ' ' || replacement_gate_closed(p), ', ' order by k) from held h join policies p on p.id = pg_temp.pol(h.k)), '31 true true, 32 true true, 33 true true', 'k3 our team is held back like before: not paid yet, keeping it, cancelled by the agent already');
select is((select string_agg(old_num, ',' order by old_num) from old_policies where agent_id = pg_temp.u('c1')), 'OLD-31,OLD-31B,OLD-32,OLD-33,OLD-35', 'k4 what was only on her call sheet goes, and what our team finished');
select is(pg_temp.names(), 'Clara wait', 'k5 the one between two policies is on the admin''s list, once');
select is((select row(x ->> 'phone', x ->> 'old_car', x ->> 'old_num', x ->> 'n', x ->> 'team', x ->> 'test', (x ->> 'gone')::date = pg_temp.d())::text from jsonb_array_elements(pg_temp.alone() -> 'items') x), '(+12145550131,"Old Carrier",OLD-31,2,"Test Crew",true,t)', 'k6 with what an admin needs to place them');
select is(pg_temp.bells('a1', '%needs an agent%'), 'Clara C. needs an agent // Between two policies, and their agent deleted their account. Our team won''t cancel the old one until the new one is paid. Test team.', 'k7 every admin gets one bell'); select is((select string_agg(profile_id::text, ',' order by profile_id) from notifications where type = 'client_alone' and profile_id in (pg_temp.u('a1'), pg_temp.u('a2'))), pg_temp.u('a1') || ',' || pg_temp.u('a2'), 'k8 one each');
select is((select string_agg(x ->> 'name', ', ') from jsonb_array_elements(pg_temp.alone() -> 'agents') x where x ->> 'id' <> pg_temp.u('b1')::text and x ->> 'id' <> pg_temp.u('c4')::text), 'Nora Newagent', 'k9 they can go to an agent on the test team, not to one without old policies');
update app_settings set call_sheets_all = true; update profiles set is_demo = true where id in (pg_temp.u('c2'), pg_temp.u('c3'));
select is((select string_agg(x.id, ',' order by x.id) from jsonb_to_recordset(pg_temp.alone() -> 'agents') x(id text) where x.id in (pg_temp.u('c2')::text, pg_temp.u('c3')::text)), pg_temp.u('c2')::text, 'k9b the test team''s sample agents too, but no other sample account');
update app_settings set call_sheets_all = false; update profiles set is_demo = false where id in (pg_temp.u('c2'), pg_temp.u('c3'));
select is(pg_temp.err($$ select pg_temp.be('c2'); select admin_clients_alone() $$), 'Admins only', 'k10 only admins see it'); select is(pg_temp.err($$ select pg_temp.be('c2'); select admin_give_old_policy(pg_temp.pol('31'), pg_temp.u('c2')) $$), 'Admins only', 'k11 and only admins give'); select pg_temp.owner();
-- it goes wrong, then gets paid, with nobody to call
select pg_temp.owner(); delete from notifications; select old_policy_heard(pg_temp.pol('31'), 'team', jsonb_build_object('bad', 'declined'));
select ok(pg_temp.bells('a1') like '%Don''t cancel Clara C.''s old policy // The new one was declined. They still need the old one. Their agent is gone, so give them to another one. Test team.%', 'k12 the new one is declined: admins hear it'); select is(pg_temp.names(), 'Clara bad', 'k13 and the list says so');
select old_policy_daily(); select is((select count(*) from notifications where profile_id = pg_temp.u('c1')), 0::bigint, 'k14 nothing is sent to someone who''s gone');

-- ── l. giving that job to an agent ──
delete from notifications; select pg_temp.be('a1');
select is(pg_temp.err($$ select admin_give_old_policy(pg_temp.pol('31'), pg_temp.u('c3')) $$), 'Pick an agent from the list', 'l1 not to an agent off the list'); select is(pg_temp.err($$ select admin_give_old_policy(pg_temp.pol('35'), pg_temp.u('c2')) $$), 'That client has an agent', 'l2 not a closed client');
select is(jsonb_array_length(admin_give_old_policy(pg_temp.pol('31'), pg_temp.u('c2')) -> 'items'), 0, 'l3 given: off the list');
select is(pg_temp.err($$ select admin_give_old_policy(pg_temp.pol('31'), pg_temp.u('b1')) $$), 'Somebody gave them an agent already', 'l4 a second admin can''t give them away again'); select pg_temp.owner();
select is(pg_temp.bells('c2'), 'Clara C. needs you // Their agent left. The new policy fell through, so they still need the old one.', 'l5 the agent is told, once for both old policies');
select is((select row(agent_id = pg_temp.u('c1'), sale_ap)::text from policies where id = pg_temp.pol('31')), '(t,)', 'l6 the client''s record and the sale stay where they were');
select pg_temp.be('c2'); select is((select string_agg(concat_ws(' ', x ->> 'first', x ->> 'state', x ->> 'given', x ->> 'phone', x ->> 'old_num'), ', ' order by x ->> 'old_num') from jsonb_array_elements(my_old_policies() -> 'items') x), 'Clara bad true +12145550131 OLD-31, Clara bad true +12145550131 OLD-31B', 'l7 she sees them, with the phone');
select is((select count(*) from policies where id = pg_temp.pol('31')), 0::bigint, 'l8 but not the client''s whole record');
select old_policy_act(pg_temp.op('OLD-31'), 'dates', jsonb_build_object('issued', pg_temp.d() - 2)) is not null; select pg_temp.owner();
select is((select row(new_issued_on = pg_temp.d() - 2, first_payment_cleared_on)::text from policies where id = pg_temp.pol('31')), '(t,)', 'l9 the day she adds is on the client''s record, for our team'); select is(replacement_gate_closed(p), true, 'l10 still held: not paid') from policies p where id = pg_temp.pol('31');
select pg_temp.be('c2'); select old_policy_act(pg_temp.op('OLD-31'), 'dates', jsonb_build_object('issued', pg_temp.d() - 2, 'paid', pg_temp.d())) is not null; select pg_temp.owner();
select is(replacement_gate_closed(p), false, 'l11 paid: the hold is off') from policies p where id = pg_temp.pol('31');
select pg_temp.be('a1'); select is((select string_agg(x ->> 'first', ',') from jsonb_array_elements(admin_give_old_policy(pg_temp.pol('31'), null) -> 'items') x), 'Clara', 'l12 taken back: on the list again'); select admin_give_old_policy(pg_temp.pol('31'), pg_temp.u('c2')) is not null; select pg_temp.owner();
select is((select string_agg(action || ' ' || coalesce(actor_name, ''), ', ' order by at, action) from admin_audit_log where via = 'admin_give_old_policy'), 'give_old_policy Adria Minford, give_old_policy Adria Minford, take_back_old_policy Adria Minford', 'l13 each one is on the admin history');
select is(pg_temp.gone('c2'), 'ok', 'l14 the new agent deletes too'); select is(pg_temp.names(), 'Clara ok', 'l15 and the client is back on the list');
select pg_temp.mk('c5', 'Whole Wendy', 1); update policies set agent_id = pg_temp.u('c5') where id = pg_temp.pol('31'); select is(pg_temp.names(), null, 'l16 a client who gets a new agent for good takes the job along'); select is((select count(*) from old_policies where agent_id = pg_temp.u('c5')), 2::bigint, 'l17 both old policies');

-- ── m. our team makes the call for that agent's clients: that goes on without her ──
select pg_temp.client('41', 'c4', 'Olive Ours'); select pg_temp.client('42', 'c4', 'Oscar Ours'); select is(pg_temp.gone('c4'), 'ok', 'm1 deletes'); select is(pg_temp.names(), 'Olive wait ours, Oscar wait ours', 'm2 on the list, and it says our team calls');
delete from notifications; select pg_temp.be('f1'); select replacement_mark(pg_temp.pol('41'), 'first_payment', pg_temp.d()) is not null; select pg_temp.owner();
select is((select row(replacement_gate_closed(p), (select row(t.kind, t.status, t.agent_id = pg_temp.u('c4'))::text from servicing_tasks t where t.policy_id = p.id))::text from policies p where id = pg_temp.pol('41')), '(f,"(carrier_call,requested,t)")', 'm3 the new one is paid: the hold lifts and our team gets the call');
select is((select count(*) from notifications where type = 'client_alone'), 0::bigint, 'm4 no admin has to do anything for it');
select pg_temp.be('a1'); select admin_give_old_policy(pg_temp.pol('42'), pg_temp.u('c5')) is not null; select pg_temp.owner(); delete from notifications where type = 'task_due';
select pg_temp.be('f1'); select replacement_mark(pg_temp.pol('42'), 'first_payment', pg_temp.d()) is not null; select pg_temp.owner();
select is((select row(t.kind, t.agent_id = pg_temp.u('c4'))::text from servicing_tasks t where t.policy_id = pg_temp.pol('42')), '(carrier_call,t)', 'm5 given to an agent: our team still calls, on the client''s own record'); select ok(pg_temp.bells('c5', 'OK to cancel%') like '%Our team makes the call.', 'm6 and the agent reads that we do');
update servicing_tasks set status = 'cancelled' where policy_id = pg_temp.pol('41');
select is(pg_temp.names(), 'Olive ok', 'm7 we couldn''t: it''s somebody''s to do again'); select ok(pg_temp.bells('a1', 'Our team couldn''t%') like '%give them to another one. Test team.', 'm8 and admins are told');

-- ── n. the whole table of who's gone stays quiet afterwards ──
select pg_temp.bot(); select is(account_stop_sweep(), 0, 'n1 nothing left to stop'); select pg_temp.owner();
select is((select count(*) from lead_spend_charges c join profiles p on p.id = coalesce(c.payer_id, c.agent_id) and p.deleted_at is not null where c.status in ('due', 'awaiting', 'failed')), 0::bigint, 'n2 nobody who''s gone has anything waiting to be charged');
select * from finish();
rollback;
