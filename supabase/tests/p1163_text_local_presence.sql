-- p1163_text_local_presence — pgTAP checks for 326_p1163_text_local_presence.sql: a text goes from the lead's local
-- bank number (area code → state → home), only numbers in the texting pool can text, the first text sticks the number so
-- the Dialer calls from the same one (and a number the lead already answered is what they get texted from), a bank with
-- nothing that can text falls back to the campaign number without sticking it, two agents' leads in different states
-- get different local numbers, a reply to a bank number lands on the agent who texted from it, no per-number cap (the
-- volume warning only alerts admins), and anon / agents are locked out.
--
-- RUN: `npm run test:sql -- supabase/tests/p1163_text_local_presence.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1163000-0000-4000-8000-00000000000a'::uuid, 'p1163_a@example.invalid', 'Ana Texas', 'agent'),
               ('a1163000-0000-4000-8000-00000000000b'::uuid, 'p1163_b@example.invalid', 'Bo Florida', 'agent'),
               ('a1163000-0000-4000-8000-00000000000d'::uuid, 'p1163_d@example.invalid', 'Dee Admin', 'admin')) u(id, email, name, role);
update public.profiles set role = 'agent', is_active = true, is_demo = false
 where id in ('a1163000-0000-4000-8000-00000000000a', 'a1163000-0000-4000-8000-00000000000b');
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1163000-0000-4000-8000-00000000000d';
update public.profiles set is_active = false where role::text = 'admin' and id::text not like 'a1163000-%';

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
create function pg_temp.tpick(a uuid, ph text, st text) returns text language sql as $$ select (public.sms_from_pick(a, ph, st)).phone $$;
create function pg_temp.dpick(a uuid, ph text, st text) returns text language sql as $$ select (public.bank_pick(a, ph, st)).phone $$;
-- Queue one text and run the outbox once; returns the number it went from.
create function pg_temp.send1(a uuid, ph text, st text, k text) returns text language plpgsql as $$
declare j jsonb; f text;
begin
  perform public.sms_enqueue(ph, st, a, null, 4, 'test_first', 'Hi from Kinward. Reply STOP to opt out.', now(), 'p1163:' || k);
  for j in select * from public.sms_outbox_claim(30) loop
    perform public.sms_outbox_sent((j ->> 'id')::uuid, true, 'SM' || k, null);
    if j ->> 'to' = ph then f := j ->> 'from'; end if;
  end loop;
  return f;
end $$;

select pg_temp.as_owner();
insert into public.recovery_config (id) values (true) on conflict do nothing;
update public.recovery_config set sms_live = true, reactivation_live = true;
update public.sms_engine_settings set daily_cap = 1000, send_start = '00:00', send_end = '23:59:59';
insert into public.state_call_rules (state, tz, call_start, call_end) values
  ('TX', array['America/Chicago'], '00:00', '23:59:59'), ('FL', array['America/New_York'], '00:00', '23:59:59')
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = null, sun_end = null;
update public.deedstone_numbers set active = false where phone not like '+1%5550%';

-- The campaign number (in Ohvara Texts), the main line (can't text), and a bank: Dallas 214 ×2, Austin 512, Miami 305,
-- and a Houston 713 that is NOT in the texting pool yet.
insert into public.deedstone_numbers (phone, label, pool, sms_pool) values ('+18725556126', 'Campaign texts', 'reactivation', true);
insert into public.deedstone_numbers (phone, label) values ('+14695558416', 'Kinward main');
insert into public.deedstone_numbers (phone, pool, state, twilio_sid, sms_pool, created_at) values
  ('+12145550001', 'bank', 'TX', 'PN' || repeat('1', 32), true, now() - interval '5 minutes'),
  ('+12145550002', 'bank', 'TX', 'PN' || repeat('2', 32), true, now() - interval '4 minutes'),
  ('+15125550003', 'bank', 'TX', 'PN' || repeat('3', 32), true, now() - interval '3 minutes'),
  ('+13055550004', 'bank', 'FL', 'PN' || repeat('4', 32), true, now() - interval '2 minutes'),
  ('+17135550005', 'bank', 'TX', 'PN' || repeat('5', 32), false, now() - interval '1 minutes');

-- ── a. settings + the campaign number ──────────────────────────────────────────────────────────────────────────────
select is((select sms_warn_per_day from public.number_bank_settings where id), 250, 'a1 the volume warning starts at 250 texts a day per number');
select ok((select sms_pool from public.deedstone_numbers where phone = '+18725556126'), 'a2 the campaign number can text');
select ok(not (select sms_pool from public.deedstone_numbers where phone = '+14695558416'), 'a3 the main line is not a texting number');

-- ── b. picking the number ──────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.tpick('a1163000-0000-4000-8000-00000000000a', '+12145557001', 'TX'), '+12145550001', 'b1 a Dallas lead: a Dallas number');
select is(pg_temp.tpick('a1163000-0000-4000-8000-00000000000a', '+15125557002', 'TX'), '+15125550003', 'b2 an Austin lead: the Austin number');
select ok(pg_temp.tpick('a1163000-0000-4000-8000-00000000000a', '+17135557003', 'TX') in ('+12145550001', '+12145550002', '+15125550003'),
  'b3 a Houston lead: the 713 can''t text yet, so another Texas number (same state)');
select is(pg_temp.tpick('a1163000-0000-4000-8000-00000000000b', '+13055557004', 'FL'), '+13055550004', 'b4 a Miami lead of another agent: the Miami number');
select is(pg_temp.tpick(null, '+12145557001', 'TX'), null, 'b5 no agent: no bank pick (the campaign number is the fallback)');

-- ── c. the outbox sends from it, and the first text sticks it for calls too ────────────────────────────────────────
select is(pg_temp.send1('a1163000-0000-4000-8000-00000000000a', '+12145557001', 'TX', 'c1'), '+12145550001', 'c1 the text goes from the Dallas number');
select is((select number_id from public.lead_numbers where agent_id = 'a1163000-0000-4000-8000-00000000000a' and phone = '+12145557001'),
  pg_temp.num('+12145550001'), 'c2 that number is now on the lead''s record');
select is(pg_temp.dpick('a1163000-0000-4000-8000-00000000000a', '+12145557001', 'TX'), '+12145550001', 'c3 the Dialer then calls from the same number');
-- 40 texts today from …0001: a new Dallas lead goes to the other Dallas number (load), the first lead keeps its own.
insert into public.sms_outbox (to_phone, state, agent_id, priority, purpose, body, status, claimed_at, sent_at, from_number)
select '+1214555' || lpad((8000 + g)::text, 4, '0'), 'TX', null, 4, 'filler', 'x', 'sent', now(), now(), '+12145550001' from generate_series(1, 40) g;
select is(pg_temp.send1('a1163000-0000-4000-8000-00000000000a', '+12145557009', 'TX', 'c4'), '+12145550002', 'c4 a new Dallas lead: the Dallas number with fewer texts today');
select is(pg_temp.send1('a1163000-0000-4000-8000-00000000000a', '+12145557001', 'TX', 'c5'), '+12145550001', 'c5 the first lead keeps its number (no rotation)');
select is(pg_temp.send1('a1163000-0000-4000-8000-00000000000b', '+13055557004', 'FL', 'c6'), '+13055550004', 'c6 the Florida agent''s lead: the Miami number');
-- A lead who answered a Dialer call from the Austin number gets texted from it.
select public.bank_stick('a1163000-0000-4000-8000-00000000000a', '+15125557010', '+15125550003');
select is(pg_temp.send1('a1163000-0000-4000-8000-00000000000a', '+15125557010', 'TX', 'c7'), '+15125550003', 'c7 answered a call from Austin: texted from Austin');
-- A lead stuck to the main line (it answered a call from it) can't be texted from it: a local texting number, record unchanged.
select public.bank_stick('a1163000-0000-4000-8000-00000000000a', '+12145557011', '+14695558416');
select is(pg_temp.send1('a1163000-0000-4000-8000-00000000000a', '+12145557011', 'TX', 'c8'), '+12145550002', 'c8 stuck to the main line: texted from a local texting number');
select is((select number_id from public.lead_numbers where agent_id = 'a1163000-0000-4000-8000-00000000000a' and phone = '+12145557011'),
  pg_temp.num('+14695558416'), 'c9 the first number on the record stays (calls keep the main line)');

-- ── d. nothing local can text → the campaign number, not stuck ─────────────────────────────────────────────────────
update public.deedstone_numbers set sms_pool = false where pool = 'bank';
select is(pg_temp.send1('a1163000-0000-4000-8000-00000000000a', '+12145557020', 'TX', 'd1'), '+18725556126', 'd1 no bank number can text: the campaign number');
select is((select count(*)::int from public.lead_numbers where phone = '+12145557020'), 0, 'd2 the campaign number is not stuck to the lead');
select is(pg_temp.send1('a1163000-0000-4000-8000-00000000000a', '+12145557001', 'TX', 'd3'), '+18725556126',
  'd3 a lead whose number left the texting pool is texted from the campaign number');
update public.deedstone_numbers set sms_pool = true where pool = 'bank' and phone <> '+17135550005';
update public.deedstone_numbers set status = 'retired', active = false where phone = '+13055550004';
select isnt(pg_temp.tpick('a1163000-0000-4000-8000-00000000000b', '+13055557004', 'FL'), '+13055550004', 'd4 a retired number never texts, even to a lead stuck to it (like the Dialer: any bank number)');
update public.deedstone_numbers set status = 'active', active = true where phone = '+13055550004';

-- ── e. replies reach the agent who texted from that number ─────────────────────────────────────────────────────────
-- The same person is on both agents' lists; Ana texted them from Dallas, Bo from Miami.
insert into public.reactivation_lists (id, agent_id, name, price_cents_each, attest_text, attest_version, attested_at) values
  ('a1163000-0000-4000-8000-0000000000e1', 'a1163000-0000-4000-8000-00000000000a', 'Ana list', 100, 'ok to text', 'v1', now()),
  ('a1163000-0000-4000-8000-0000000000e2', 'a1163000-0000-4000-8000-00000000000b', 'Bo list', 100, 'ok to text', 'v1', now());
insert into public.reactivation_contacts (id, list_id, agent_id, phone, state, status, txt_step, txt_started_at) values
  ('a1163000-0000-4000-8000-0000000000c1', 'a1163000-0000-4000-8000-0000000000e1', 'a1163000-0000-4000-8000-00000000000a', '+12145557030', 'TX', 'queued', 1, now() - interval '2 hours'),
  ('a1163000-0000-4000-8000-0000000000c2', 'a1163000-0000-4000-8000-0000000000e2', 'a1163000-0000-4000-8000-00000000000b', '+12145557030', 'TX', 'queued', 1, now() - interval '1 hour');
select is(pg_temp.send1('a1163000-0000-4000-8000-00000000000a', '+12145557030', 'TX', 'e0'), '+12145550002', 'e0 Ana texts them from Dallas (the quieter 214)');
select is(public.sms_reply_agent('+12145550002', '+12145557030'), 'a1163000-0000-4000-8000-00000000000a'::uuid, 'e1 a reply to the Dallas number is Ana''s');
select is((public.reactivation_reply_target('+12145557030', '+12145550002') ->> 'contact_id'), 'a1163000-0000-4000-8000-0000000000c1',
  'e2 it lands on Ana''s contact, though Bo''s is newer');
select is((public.reactivation_reply_target('+12145557030') ->> 'contact_id'), 'a1163000-0000-4000-8000-0000000000c2', 'e3 no To: newest contact, as before');
select is((public.reactivation_text_reply('+12145557030', 'SMe4', 'yes call me', 'interested', null, 'keyword', null, '+12145550002') ->> 'contact_id'),
  'a1163000-0000-4000-8000-0000000000c1', 'e4 the reply is handled on Ana''s contact');
-- A dialer-only lead (Bo called from Miami, they answered) texts the Miami number back: Bo's lead.
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id, created_at) values
  ('a1163000-0000-4000-8000-0000000000f1', 'Pat Two', 'Pat Two', '+13055557040', 'FL', 'mortgage_protection', 'google', 'a1163000-0000-4000-8000-00000000000b', now() - interval '1 day'),
  ('a1163000-0000-4000-8000-0000000000f2', 'Pat Two', 'Pat Two', '+13055557040', 'FL', 'mortgage_protection', 'google', 'a1163000-0000-4000-8000-00000000000a', now());
select public.bank_stick('a1163000-0000-4000-8000-00000000000b', '+13055557040', '+13055550004');
select is(public.lead_sms_match_to('+13055557040', '+13055550004'), 'a1163000-0000-4000-8000-0000000000f1'::uuid, 'e5 a reply to Bo''s number lands on Bo''s lead');

-- ── f. no cap: the volume warning only tells admins ────────────────────────────────────────────────────────────────
update public.number_bank_settings set sms_warn_per_day = 50;
select ok(public.sms_volume_check('+12145550001'), 'f1 at 80% of the warning level the admins are told');
select is((select count(*)::int from public.notifications where type = 'bank_text_volume' and profile_id = 'a1163000-0000-4000-8000-00000000000d'), 1,
  'f2 the admin gets one alert');

-- ── g. who may run what ────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_anon();
select throws_ok($$ select public.sms_from_pick('a1163000-0000-4000-8000-00000000000a', '+12145557001', 'TX') $$, '42501', null, 'g1 anon can''t pick numbers');
select pg_temp.as_user('a1163000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.reactivation_reply_target('+12145557030', '+12145550001') $$, '42501', null, 'g2 an agent can''t read reply targets');
select pg_temp.as_owner();

select * from finish();
rollback;
