-- p1100_texting — pgTAP checks for 286_p1100_texting_engine.sql: Ohvara's own texting engine (daily cap, priority
-- queue, spread, quiet hours, STOP = internal DNC forever, links on our own domain, nothing sent while sms_live is off)
-- and reactivation by TEXT (campaign per lead type, no AI calls, reply routing: hot lead / one booking link / book a
-- named time / not now / no, STOP, wrong number; charged once per person; intro price; the agent's hot-lead actions;
-- the public booking link; the admin panel).
--
-- RUN: `npm run test:sql -- supabase/tests/p1100_texting.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(77);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1100000-0000-4000-8000-00000000000a'::uuid, 'p1100_a@example.invalid', 'Ana Agent'),
               ('a1100000-0000-4000-8000-00000000000d'::uuid, 'p1100_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago' where id = 'a1100000-0000-4000-8000-00000000000a';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1100000-0000-4000-8000-00000000000d';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.c(n int) returns public.reactivation_contacts language sql as $$
  select * from public.reactivation_contacts where phone = '+1512710000' || n
$$;
create temp table p1100_claims (n serial, priority int, purpose text);
create function pg_temp.claim_all() returns int language plpgsql as $$
declare j jsonb; k int := 0; i int;
begin
  for i in 1..12 loop
    for j in select * from public.sms_outbox_claim(30) loop
      insert into p1100_claims (priority, purpose) select priority, purpose from public.sms_outbox where id = (j ->> 'id')::uuid;
      perform public.sms_outbox_sent((j ->> 'id')::uuid, true, 'SM' || k, null);
      k := k + 1;
    end loop;
  end loop;
  return k;
end $$;

select pg_temp.as_owner();
insert into public.recovery_config (id) values (true) on conflict do nothing;
update public.recovery_config set reactivation_live = false, sms_live = false;
insert into public.state_call_rules (state, tz, call_start, call_end) values ('TX', array['America/Chicago'], '08:00', '21:00')
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = null, sun_end = null;

-- ── a. the engine's rules ──────────────────────────────────────────────────────────────────────────────────────────
select is((select daily_cap from public.sms_engine_settings where id), 1000, 'a1 the daily cap defaults to 1,000');
select ok(public.sms_link_ok('Pick a time: portal.ohvara.com/b/0123456789abcdef'), 'a2 a link on our own domain is fine');
select ok(not public.sms_link_ok('Pick a time: bit.ly/x1'), 'a3 a shortener is refused');
select throws_ok($$ insert into public.sms_outbox (to_phone, state, priority, purpose, body) values ('+15127100001', 'TX', 4, 't', 'see https://tinyurl.com/abc') $$,
                 '22023', null, 'a4 a text with a link off our domain can''t even be queued');
select is(public.sms_run_allowance(1000, 900, 30, 30), 2, 'a5 1,000 left over 900 minutes = 2 a minute (spread, no burst)');
select is(public.sms_run_allowance(1000, 1, 30, 30), 30, 'a6 never more than max_per_run in one run');
select is(public.sms_run_allowance(0, 600, 30, 30), 0, 'a7 nothing once the day''s cap is used');
select ok(not public.sms_window_ok('TX', '2026-12-01 13:00+00'), 'a8 7 AM in Texas: too early');
select ok(public.sms_window_ok('TX', '2026-12-01 15:00+00'), 'a9 9 AM in Texas: fine');
select ok(not public.sms_window_ok('TX', '2026-12-02 02:30+00'), 'a10 8:30 PM in Texas: too late (we stop at 8, the state allows 9)');
select is(public.sms_window_next('TX', '2026-12-01 13:00+00'), '2026-12-01 14:00+00'::timestamptz, 'a11 held until 8 AM their time');
update public.state_call_rules set call_start = '10:00' where state = 'TX';
select ok(not public.sms_window_ok('TX', '2026-12-01 15:00+00'), 'a12 a stricter state rule (10 AM) wins over our 8 AM');

-- ── b. nothing goes out while texts are off ────────────────────────────────────────────────────────────────────────
select isnt(public.sms_enqueue('+15127100091', 'TX', null, null, 4, 'test_first', 'Hi from Kinward. Reply STOP to opt out.', now(), 'b1'), null, 'b1 queued');
select is((select count(*)::int from public.sms_outbox_claim(30)), 0, 'b2 sms_live off: nothing is handed to Twilio');

-- ── c. the cap and the priority queue (texts on, every hour open, cap 5) ──────────────────────────────────────────
update public.recovery_config set sms_live = true;
update public.state_call_rules set call_start = '00:00', call_end = '23:59:59' where state = 'TX';
update public.sms_engine_settings set daily_cap = 5, send_start = '00:00', send_end = '23:59:59';
select is((select count(*)::int from public.sms_outbox_claim(30)), 0, 'c1 no number in the reactivation pool: everything waits (never a main number)');
insert into public.deedstone_numbers (phone, label, active, pool) values ('+15125550100', 'Reactivation 1', true, 'reactivation');
select public.sms_enqueue('+15127100092', 'TX', null, null, 4, 'test_first', 'First text', now(), 'c-4a');
select public.sms_enqueue('+15127100093', 'TX', null, null, 3, 'test_follow', 'Follow-up', now(), 'c-3');
select public.sms_enqueue('+15127100094', 'TX', null, null, 1, 'test_reply', 'Reply', now(), 'c-1');
select public.sms_enqueue('+15127100095', 'TX', null, null, 2, 'test_appt', 'Appointment', now(), 'c-2');
select public.sms_enqueue('+15127100096', 'TX', null, null, 4, 'test_first', 'Another first text', now(), 'c-4b');
select is(pg_temp.claim_all(), 5, 'c2 exactly the cap (5) goes out today');
select is((select string_agg(priority::text, ',' order by n) from p1100_claims), '1,2,3,4,4', 'c3 replies, then appointments, then follow-ups, then first texts');
select is((select count(*)::int from public.sms_outbox where status = 'queued' and held_since is not null), 1, 'c4 the 6th is held for tomorrow, not dropped');
select is(public.sms_sent_today(), 5, 'c5 5 counted against today');
select is(public.sms_enqueue('+15127100092', 'TX', null, null, 4, 'test_first', 'dupe', now(), 'c-4a'), null, 'c6 the same dedupe key is never queued twice');

-- ── d. STOP = our internal do-not-contact list, forever ───────────────────────────────────────────────────────────
update public.sms_engine_settings set daily_cap = 1000;
select public.sms_enqueue('+15127100097', 'TX', null, null, 3, 'test_follow', 'Follow-up', now(), 'd1');
select public.sms_set_opt('+15127100097', true, 'STOP');
select ok((select internal from public.dnc_numbers where phone = '+15127100097'), 'd1 STOP puts the number on our internal DNC');
select is((select status from public.sms_outbox where dedupe = 'd1'), 'cancelled', 'd2 what was queued to them is cancelled');
select public.sms_set_opt('+15127100097', false, 'START');
select is(public.sms_enqueue('+15127100097', 'TX', null, null, 4, 'test_first', 'Hi again', now(), 'd3'), null, 'd3 START later: still never texted again');

-- ── e. reactivation = a text campaign, no AI calls ─────────────────────────────────────────────────────────────────
insert into public.agent_lead_settings (agent_id, states, licensed_states, licensed_at)
values ('a1100000-0000-4000-8000-00000000000a', '{TX}', '{TX}', now())
on conflict (agent_id) do update set states = excluded.states, licensed_states = excluded.licensed_states;
insert into public.agent_working_hours (agent_id, weekday, start_time, end_time)
select 'a1100000-0000-4000-8000-00000000000a', d, '00:00', '23:59:59' from generate_series(1, 7) d on conflict do nothing;
insert into public.agent_duty (agent_id, on_duty) values ('a1100000-0000-4000-8000-00000000000a', true)
on conflict (agent_id) do update set on_duty = true;
select is((select channel from public.reactivation_settings where id), 'text', 'e1 reactivation runs as texts by default');

select pg_temp.as_user('a1100000-0000-4000-8000-00000000000a');
select is((public.reactivation_terms() ->> 'channel'), 'text', 'e2 the agent''s terms say texting');
create temp table p1100_l as select public.reactivation_create('FE pack',
  (select jsonb_agg(jsonb_build_object('first', 'P' || chr(64 + g), 'last', 'Q', 'phone', '512710000' || g, 'state', 'TX')) from generate_series(1, 6) g),
  true, 'p1100-draft', 'mortgage_protection') as r;
select pg_temp.as_owner();
grant select on p1100_l to authenticated;
select is((select lead_type from public.reactivation_lists where id = (select (r ->> 'list_id')::uuid from p1100_l)), 'mortgage_protection', 'e3 the list keeps its lead type');
select ok((select attest_text like '%text%' from public.reactivation_lists where id = (select (r ->> 'list_id')::uuid from p1100_l)), 'e4 the tick-box words cover texting');
select public.reactivation_card_record('a1100000-0000-4000-8000-00000000000a', 'pm_a', 'fp_p1100', 'credit', 'visa', '4242', 'ok');
insert into public.dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at) values ('a1100000-0000-4000-8000-00000000000a', 'active', 0, 1500, 500, public.billing_today(), public.billing_today() + 7, now()) on conflict (agent_id) do nothing;  -- P1157: campaigns run on the weekly plan
select public.reactivation_start_list((select (r ->> 'list_id')::uuid from p1100_l), 'a1100000-0000-4000-8000-00000000000a');
select is((public.reactivation_tick() ->> 'off'), 'true', 'e5 reactivation_live off: the tick does nothing');
-- P1109: no outside scrub, the list started working straight away (was: reactivation_scrub_done with the stub)
update public.recovery_config set reactivation_live = true;
update public.reactivation_contacts set txt_next_at = now() - interval '1 minute' where status = 'queued' and txt_step = 0 and txt_started_at is null;  -- P1168: Day 0 goes the next morning; it's that morning now
select is((public.reactivation_tick() -> 'text' ->> 'queued')::int, 6, 'e6 six first texts queued');
select is((select count(*)::int from public.ai_calls where reactivation_contact_id is not null), 0, 'e7 nobody is dialed');
-- 294_kinward_a2p_texts.sql: the first text now opens "Hi {first}, this is Kinward Protection." (the lead-facing name, no rep name).
select is((select count(*)::int from public.sms_outbox
            where purpose = 'rx_d0' and priority = 4 and body like 'Hi P_, this is Kinward Protection.%mortgage protection%Reply STOP to opt out.'),
          6, 'e8 each first text: priority 4, names Kinward and the lead type, says Reply STOP to opt out');
select is((select status || ':' || txt_step from pg_temp.c(1)), 'texting:1', 'e9 the person is in the campaign, step 1');
select is((public.reactivation_tick() -> 'text' ->> 'queued')::int, 0, 'e10 nothing more until the day-1 text is due');
update public.sms_outbox set status = 'sent', sent_at = now() where purpose = 'rx_d0';
update public.reactivation_contacts set txt_next_at = now() - interval '1 minute' where list_id = (select (r ->> 'list_id')::uuid from p1100_l);
select is((public.reactivation_tick() -> 'text' ->> 'queued')::int, 6, 'e11 day 1: the follow-ups go in');
select is((select count(*)::int from public.sms_outbox where purpose = 'rx_d1' and priority = 3), 6, 'e12 follow-ups are priority 3');

-- ── f. reply sorting ───────────────────────────────────────────────────────────────────────────────────────────────
-- P1: interested, the agent is on duty and in hours → hot lead, NO link, charged before they see who it is.
select is((public.reactivation_text_reply('+15127100001', 'SMf1', 'Yes call me', 'interested', null, 'keyword') ->> 'action'), 'hot_lead', 'f1 interested + agent can call now → hot lead');
select is((select count(*)::int from public.sms_outbox where contact_id = (pg_temp.c(1)).id and purpose in ('rx_link', 'rx_retext')), 0, 'f2 no booking link with a hot lead');
select is((select status from public.sms_outbox where contact_id = (pg_temp.c(1)).id and purpose = 'rx_d1'), 'cancelled', 'f3 any reply stops the campaign');
select is((select kind || ':' || status || ':' || amount_cents from public.reactivation_deliveries where contact_id = (pg_temp.c(1)).id), 'hot_lead:waived:0', 'f4 a hot lead is included in the weekly plan, no charge (P1157)');
select pg_temp.as_user('a1100000-0000-4000-8000-00000000000a');
select is(jsonb_array_length(public.my_hot_leads()), 1, 'f5 the agent sees it at once (P1157: nothing to pay first)');
select pg_temp.as_owner();
select is((select count(*)::int from public.notifications where type = 'reactivation_hot_lead' and profile_id = 'a1100000-0000-4000-8000-00000000000a'), 1, 'f6 "Hot lead, call now"');
select pg_temp.as_user('a1100000-0000-4000-8000-00000000000a');
select is((public.my_hot_leads() -> 0 ->> 'reply'), 'Yes call me', 'f7 the agent now sees the hot lead and what they said');
select pg_temp.as_owner();
update public.reactivation_contacts set link_due_at = now() - interval '1 minute' where id = (pg_temp.c(1)).id;
select public.reactivation_tick();
select is((select priority from public.sms_outbox where contact_id = (pg_temp.c(1)).id and purpose = 'rx_link'), 1::smallint, 'f8 not marked called in time → ONE booking-link text, priority 1');
select public.reactivation_tick();
select is((select count(*)::int from public.sms_outbox where contact_id = (pg_temp.c(1)).id and purpose = 'rx_link'), 1, 'f9 only one link, ever');
select ok((select body like '%portal.ohvara.com/b/' || (pg_temp.c(1)).book_token || '%' from public.sms_outbox where contact_id = (pg_temp.c(1)).id and purpose = 'rx_link'), 'f10 the link is their own, on our domain');

-- P2: interested, agent off duty → one link, no charge; then they name a time → booked and charged.
update public.agent_duty set on_duty = false where agent_id = 'a1100000-0000-4000-8000-00000000000a';
select is((public.reactivation_text_reply('+15127100002', 'SMf2', 'How much?', 'interested', null, 'keyword') ->> 'action'), 'link', 'f11 agent can''t call now → the booking link');
select is((select count(*)::int from public.reactivation_deliveries where contact_id = (pg_temp.c(2)).id), 0, 'f12 a link alone isn''t charged');
create temp table p1100_slot as select s from public.reactivation_text_slots((pg_temp.c(2)).id, 3, 1) s;
select is((public.reactivation_text_reply('+15127100002', 'SMf3', 'Tomorrow works', 'time', (select s from p1100_slot), 'ai') ->> 'action'), 'booked', 'f13 a time named → booked');
select is((select kind || ':' || status from public.reactivation_deliveries where contact_id = (pg_temp.c(2)).id), 'booked:waived', 'f14 a booking is included in the weekly plan (P1157)');
select is((select priority from public.sms_outbox where contact_id = (pg_temp.c(2)).id and purpose = 'rx_booked'), 2::smallint, 'f15 the confirmation is priority 2');
select is((select inbound_stage || ':' || (appointment_at = (select s from p1100_slot))::text || ':' || (reactivated_at is null)::text
             from public.leads where id = (pg_temp.c(2)).lead_id), 'booked:true:false', 'f16 the lead is booked at that time and shows at once (P1157)');

-- P1 again: already paid as a hot lead, now books → free. Charged once, ever.
select is((public.reactivation_text_reply('+15127100001', 'SMf4', 'ok 2pm', 'time', (select s from public.reactivation_text_slots((pg_temp.c(1)).id, 3, 3) s offset 2 limit 1), 'ai') ->> 'action'), 'booked', 'f18 the hot lead books');
select is((select string_agg(status || ':' || amount_cents, ',' order by created_at) from public.reactivation_deliveries where contact_id = (pg_temp.c(1)).id), 'waived:0,free_rebook:0', 'f19 the booking after a hot lead is a free rebook');
select is((select count(*)::int from public.lead_spend_charges c join public.reactivation_deliveries d on d.charge_id = c.id where d.contact_id = (pg_temp.c(1)).id), 0, 'f20 no charge rows (P1157)');

-- P3: not now → paused, one check-in after 30 days; then STOP.
select is((public.reactivation_text_reply('+15127100003', 'SMf5', 'not right now, maybe later', 'not_now', null, 'keyword') ->> 'action'), 'checkin_30d', 'f21 not now → check in after 30 days');
select ok((select checkin_at between now() + interval '29 days' and now() + interval '31 days' from pg_temp.c(3)), 'f22 check-in set for 30 days out');
update public.reactivation_contacts set checkin_at = now() - interval '1 minute' where id = (pg_temp.c(3)).id;
select public.reactivation_tick();
select is((select count(*)::int from public.sms_outbox where contact_id = (pg_temp.c(3)).id and purpose = 'rx_checkin'), 1, 'f23 one check-in text');
select public.sms_set_opt('+15127100003', true, 'STOP');
select is((public.reactivation_text_reply('+15127100003', 'SMf6', 'STOP', 'stop', null, 'keyword') ->> 'action'), 'dnc', 'f24 STOP → do not contact');
select is((select status || ':' || txt_state from pg_temp.c(3)), 'stop:dnc', 'f25 off the campaign for good');

-- P4: wrong number; P5: unclear question with the agent off duty → still a hot lead.
select is((public.reactivation_text_reply('+15127100004', 'SMf7', 'wrong number', 'wrong_number', null, 'keyword') ->> 'action'), 'dnc', 'f26 wrong number → do not contact');
select ok((select internal from public.dnc_numbers where phone = '+15127100004'), 'f27 on our internal DNC');
select is((public.reactivation_text_reply('+15127100005', 'SMf8', 'Is this the thing with the bank?', 'question', null, 'ai') ->> 'action'), 'hot_lead', 'f28 unclear question → the agent as a hot lead');
select is((public.reactivation_text_reply('+15127100005', 'SMf8', 'Is this the thing with the bank?', 'question', null, 'ai') ->> 'duplicate'), 'true', 'f29 a Twilio retry is logged once');
select is((public.reactivation_text_reply('+15127109999', 'SMf9', 'yes', 'interested', null, 'keyword') ->> 'handled'), 'false', 'f30 a number we never texted isn''t ours to sort');
select is((select count(*)::int from public.reactivation_replies where body <> ''), 8, 'f31 every decision logged with the reply text');

-- ── g. the agent's hot-lead buttons ────────────────────────────────────────────────────────────────────────────────
create temp table p1100_g as select (pg_temp.c(1)).lead_id as l1, (pg_temp.c(5)).lead_id as l5;
grant select on p1100_g to authenticated;
select pg_temp.as_user('a1100000-0000-4000-8000-00000000000a');
select is((public.reactivation_hot_called((select l5 from p1100_g)) ->> 'ok'), 'true', 'g1 Mark called');
select is((public.reactivation_hot_unreached((select l1 from p1100_g)) ->> 'ok'), 'true', 'g2 said yes then never answered → one free re-text');
select throws_ok('select public.reactivation_hot_unreached((select l1 from p1100_g))', 'P0001', 'We already sent them one free re-text.', 'g3 only once');
select pg_temp.as_owner();
update public.reactivation_contacts set link_due_at = now() - interval '1 minute' where id = (pg_temp.c(5)).id;
select public.reactivation_tick();
select is((select count(*)::int from public.sms_outbox where contact_id = (pg_temp.c(5)).id and purpose = 'rx_link'), 0, 'g4 marked called → no link');
select is((select count(*)::int from public.sms_outbox where contact_id = (pg_temp.c(1)).id and purpose = 'rx_retext' and priority = 1), 1, 'g5 the re-text is queued');

-- ── h. intro price, booking link, doors ────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1100000-0000-4000-8000-00000000000d');
select is((public.admin_sms_engine_save(null, true, 500, 100, null) -> 'reactivation' ->> 'intro_cents')::int, 500, 'h1 admin turns on an intro price');
select pg_temp.as_owner();
select public.reactivation_text_reply('+15127100006', 'SMh1', 'what is this about', 'question', null, 'ai');
select is((select amount_cents from public.reactivation_deliveries where contact_id = (pg_temp.c(6)).id), 0, 'h2 P1157: no per-delivery price at all, the intro price no longer applies');
create temp table p1100_h as select book_token as t from public.reactivation_contacts where phone = '+15127100002';
grant select on p1100_h to anon;
select pg_temp.as_anon();
select is((public.book_link_view((select t from p1100_h)) ->> 'ok'), 'true', 'h3 the booking link opens without signing in');
select is((public.book_link_pick('0000000000000000', now() + interval '1 day') ->> 'code'), 'closed', 'h4 a made-up link books nothing');
select throws_ok($$ select public.reactivation_text_reply('+15127100002', 'SMx', 'yes', 'interested') $$, '42501', null, 'h5 the public can''t sort replies');
select pg_temp.as_user('a1100000-0000-4000-8000-00000000000d');
select is((public.admin_sms_engine() -> 'today' ->> 'cap')::int, 1000, 'h6 admin panel: today''s cap');
select pg_temp.as_user('a1100000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.admin_sms_engine() $$, '42501', 'Admins only', 'h7 agents can''t open it');

select * from finish();
rollback;
