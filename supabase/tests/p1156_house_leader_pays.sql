-- p1156_house_leader_pays — pgTAP checks for 319_p1156_house_leader_pays.sql: an admin makes our Team Leader (Saint
-- Imperial, our own team, no team fee), he pays for things for his agents at our team prices on his own card, his team
-- page (my_agency) looks like an agency owner's with no plan line, his agents see what he pays for, a decline tells him
-- but never takes the team off, turning one off ends it today, he can take an agent off, taking him off as leader ends
-- everything he pays for, and agencies are unchanged.
--
-- RUN: `npm run test:sql -- supabase/tests/p1156_house_leader_pays.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(30);
-- P1011 (333): Servicing is closed by default; these checks buy it, so open it.
insert into public.app_settings (id) select 1 where not exists (select 1 from public.app_settings);
update public.app_settings set servicing_open = true;

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1156000-0000-4000-8000-00000000000a'::uuid, 'p1156_lead@example.invalid', 'Lee Leader'),
               ('a1156000-0000-4000-8000-00000000000b'::uuid, 'p1156_b@example.invalid', 'Ben Agent'),
               ('a1156000-0000-4000-8000-00000000000c'::uuid, 'p1156_c@example.invalid', 'Cara Agent'),
               ('a1156000-0000-4000-8000-00000000000d'::uuid, 'p1156_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none'
 where id in ('a1156000-0000-4000-8000-00000000000a', 'a1156000-0000-4000-8000-00000000000b', 'a1156000-0000-4000-8000-00000000000c');
update public.profiles set stripe_customer_id = 'cus_lead' where id = 'a1156000-0000-4000-8000-00000000000a';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1156000-0000-4000-8000-00000000000d';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.ours() returns public.agent_teams language sql as $$
  select * from public.agent_teams where leader_id = 'a1156000-0000-4000-8000-00000000000a' and kind = 'house'
$$;
create function pg_temp.notes(u uuid, t text) returns bigint language sql as $$
  select count(*) from public.notifications where profile_id = u and type = t
$$;

select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
update public.agent_team_settings set delivered_cents = 1000, leads_monthly_cents = 49900, setup_fee_cents = 0, servicing_cents = 39900,
       servicing_cap_clients = null where id;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon;

-- ── a. An admin makes our Team Leader (an unpaid agent): Saint Imperial, our own team ────────────────────────────────
select pg_temp.as_user('a1156000-0000-4000-8000-00000000000d');
select lives_ok($$ select public.admin_team_leader_set('a1156000-0000-4000-8000-00000000000a', true, 'Saint Imperial') $$, 'a1 admin makes an unpaid agent our Team Leader');
select pg_temp.as_owner();
select is((select name from pg_temp.ours()), 'Saint Imperial', 'a2 the team is named Saint Imperial');
select is((select active from pg_temp.ours()), true, 'a3 and on');
select is((select team_id from public.agent_team_members where agent_id = 'a1156000-0000-4000-8000-00000000000a'), (select id from pg_temp.ours()), 'a4 the leader is on it');
select is((select count(*) from public.lead_spend_charges where agent_id = 'a1156000-0000-4000-8000-00000000000a'), 0::bigint, 'a5 no team fee charged');
select pg_temp.as_user('a1156000-0000-4000-8000-00000000000d');
select public.admin_team_member_set('a1156000-0000-4000-8000-00000000000b', (select id from pg_temp.ours()));
select pg_temp.as_owner();

-- ── b. His team page: an agency owner's, no plan, our team prices ─────────────────────────────────────────────────────
select pg_temp.as_user('a1156000-0000-4000-8000-00000000000a');
insert into r select 'mine', public.my_agency();
select pg_temp.as_owner();
select is((select v #>> '{team,kind}' from r where k = 'mine'), 'house', 'b1 my_agency gives his own team');
select is((select v #>> '{team,name}' from r where k = 'mine'), 'Saint Imperial', 'b2 by name');
select is((select (v #>> '{team,plan_cents}')::int from r where k = 'mine'), 0, 'b3 no team fee');
select is((select (v #>> '{prices,dialer_cents}')::int from r where k = 'mine'), 10900, 'b4 Dialer + Text campaign at our team price ($109 a week, P1157)');
select is((select (v #>> '{prices,leads_monthly_cents}')::int from r where k = 'mine'), 49900, 'b5 Fresh leads at our team price');
select is((select jsonb_array_length(v -> 'roster') from r where k = 'mine'), 2, 'b6 roster: him and his agent');

-- ── c. Paying for the team Dialer: needs a card, then on his card at $79 ──────────────────────────────────────────────
select pg_temp.as_user('a1156000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.agency_sponsor_set('dialer', null, true) $$, 'P0001', 'Pay with your card first', 'c1 no card: his card is asked for in the payment window (P1160)');
select pg_temp.as_owner();
insert into public.agent_billing_plans (agent_id, card_on_file_at, card_label) values ('a1156000-0000-4000-8000-00000000000a', now(), 'Visa ending 4242')
on conflict (agent_id) do update set card_on_file_at = excluded.card_on_file_at, card_label = excluded.card_label;
select pg_temp.as_user('a1156000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.agency_sponsor_set('dialer', null, true) $$, 'c2 with a card he pays for the team Dialer');
select pg_temp.as_owner();
select is((select status from public.dialer_subscriptions where agent_id = 'a1156000-0000-4000-8000-00000000000b'), 'active', 'c3 his agent''s Dialer is on');
select is((select amount_cents from public.lead_spend_charges where kind = 'dialer_month' and agent_id = 'a1156000-0000-4000-8000-00000000000b'), 10900, 'c4 at $109 (P1157 weekly)');
select is((select payer_id from public.lead_spend_charges where kind = 'dialer_month' and agent_id = 'a1156000-0000-4000-8000-00000000000b'),
  'a1156000-0000-4000-8000-00000000000a'::uuid, 'c5 on the Team Leader''s card');
select is((select count(*) from public.dialer_subscriptions where agent_id = 'a1156000-0000-4000-8000-00000000000a'), 0::bigint, 'c6 not his own Dialer');
select pg_temp.as_user('a1156000-0000-4000-8000-00000000000a');
insert into r select 'mine2', public.my_agency();
select pg_temp.as_user('a1156000-0000-4000-8000-00000000000b');
insert into r select 'pays', public.my_team_pays();
select pg_temp.as_owner();
select is((select (v #>> '{bill,lines,0,monthly_cents}')::int || ':' || (v #>> '{bill,monthly_cents}') from r where k = 'mine2'), '10900:0', 'c7 his bill: 1 agent x $109 a week, nothing on the monthly total (P1157)');
select is((select v ->> 'team' from r where k = 'pays'), 'Saint Imperial', 'c8 the agent sees Saint Imperial pays');
select is((select v #>> '{items,0,product}' from r where k = 'pays'), 'dialer', 'c9 for the Dialer');

-- A new agent joins later: covered at once.
select pg_temp.as_user('a1156000-0000-4000-8000-00000000000d');
select public.admin_team_member_set('a1156000-0000-4000-8000-00000000000c', (select id from pg_temp.ours()));
select pg_temp.as_owner();
select is((select payer_id from public.lead_spend_charges where kind = 'dialer_month' and agent_id = 'a1156000-0000-4000-8000-00000000000c'),
  'a1156000-0000-4000-8000-00000000000a'::uuid, 'c10 an agent who joins later gets the Dialer on his card');

-- ── d. A decline: he's told, the agent gets a heads-up, the team stays on ─────────────────────────────────────────────
select lives_ok($$ select public.lead_spend_charge_result((select id from public.lead_spend_charges where kind = 'dialer_month'
  and agent_id = 'a1156000-0000-4000-8000-00000000000b'), 'failed', 'pi_x', 'card_declined') $$, 'd1 a decline is handled');
select is((select status from pg_temp.ours()), 'active', 'd2 our team is never past due');
select is(pg_temp.notes('a1156000-0000-4000-8000-00000000000a', 'billing_charge_failed'), 1::bigint, 'd3 the Team Leader is told');
select ok((select detail from public.notifications where profile_id = 'a1156000-0000-4000-8000-00000000000b' and title like 'Heads-up%') like 'Your Team Leader%',
  'd4 the agent''s heads-up names the Team Leader');

-- ── e. Off, remove, leader off ────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1156000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.team_remove_member('a1156000-0000-4000-8000-00000000000c') $$, 'e1 he can take an agent off');
select pg_temp.as_owner();
select is((select status from public.dialer_subscriptions where agent_id = 'a1156000-0000-4000-8000-00000000000c'), 'canceling', 'e2 their team Dialer runs to month end');
select pg_temp.as_user('a1156000-0000-4000-8000-00000000000a');
select public.agency_sponsor_set('servicing', null, true);
select public.agency_sponsor_set('servicing', null, false);
select pg_temp.as_owner();
select is((select ends_on from public.agency_sponsorships where product = 'servicing'), public.billing_today(), 'e3 off ends today on our team');
select pg_temp.as_user('a1156000-0000-4000-8000-00000000000d');
select public.admin_team_leader_set('a1156000-0000-4000-8000-00000000000a', false);
select pg_temp.as_owner();
select is((select count(*) from public.agency_sponsorships where team_id = (select id from pg_temp.ours()) and status <> 'ended'), 0::bigint,
  'e4 taking him off as Team Leader ends everything he paid for');

-- ── f. Locked out ─────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_anon();
select throws_ok($$ select public.agency_sponsor_set('dialer', null, true) $$, '42501', null, 'f1 anon can''t pay for things');

select * from finish();
rollback;
