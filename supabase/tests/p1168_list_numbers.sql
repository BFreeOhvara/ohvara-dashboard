-- p1168_list_numbers — pgTAP checks for 330_p1168_list_numbers.sql (buying faked: rows stand in for what the number-bank
-- function does). A list across 3 states and 14 area codes plans <= 8 area codes covering ~80% of its leads, skips the
-- area code the bank already has, adds one number for the state with no number; buying off → 'off'; on → 'pending' and
-- the buyer is kicked; a claim is taken once; buys within the cap, the rest wait on the cap with an admin alert and don't
-- hold the list; low balance alerts and stays due; Day 0 is 9 AM tomorrow in each lead's zone (later zone of a two-zone
-- state); numbers not ready → one more morning, once; an upload added to a running list gets its own plan; the agent sees
-- starts_at / numbers_ready; Admin › Numbers has this month, list buys and the 60-day unused flag; anon / agents locked out.
--
-- RUN: `npm run test:sql -- supabase/tests/p1168_list_numbers.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1168000-0000-4000-8000-00000000000a'::uuid, 'p1168_a@example.invalid', 'Ana Agent', 'agent'),
               ('a1168000-0000-4000-8000-00000000000d'::uuid, 'p1168_d@example.invalid', 'Dee Admin', 'admin')) u(id, email, name, role);
update public.profiles set role = 'agent', is_active = true, is_demo = false where id = 'a1168000-0000-4000-8000-00000000000a';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1168000-0000-4000-8000-00000000000d';
update public.profiles set is_active = false where role::text = 'admin' and id::text not like 'a1168000-%';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.mklist(nm text) returns uuid language sql as $$
  insert into public.reactivation_lists (agent_id, name, price_cents_each, attest_text, attest_version, attested_at)
  values ('a1168000-0000-4000-8000-00000000000a', nm, 100, 'I attest', 'test', now()) returning id
$$;
create function pg_temp.add(l uuid, ac text, st text, n int, base int) returns void language sql as $$
  insert into public.reactivation_contacts (list_id, agent_id, first_name, phone, state)
  select l, 'a1168000-0000-4000-8000-00000000000a', 'Lead', '+1' || ac || '555' || lpad((base + g)::text, 4, '0'), st from generate_series(1, n) g
$$;
create function pg_temp.plan_of(l uuid) returns public.number_list_plans language sql as $$
  select * from public.number_list_plans where list_id = l order by created_at, id limit 1
$$;
create function pg_temp.item(l uuid, k text) returns jsonb language sql as $$
  select e from public.number_list_plans p, jsonb_array_elements(p.items) e where p.list_id = l and e ->> 'key' = k order by p.created_at limit 1
$$;

select pg_temp.as_owner();
insert into public.state_call_rules (state, tz, call_start, call_end) values
  ('TX', array['America/Chicago'], '08:00', '21:00'), ('GA', array['America/New_York'], '08:00', '21:00'),
  ('FL', array['America/New_York', 'America/Chicago'], '08:00', '21:00'), ('AZ', array['America/Phoenix'], '08:00', '21:00')
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = null, sun_end = null;
update public.sms_engine_settings set send_start = '08:00', send_end = '20:00';
update public.deedstone_numbers set active = false;
-- The bank today: Dallas 214 (covers that area code + TX), and an old Tulsa number nobody has used for 90 days.
insert into public.deedstone_numbers (phone, pool, state, twilio_sid, sms_pool, active) values
  ('+12145550001', 'bank', 'TX', 'PN' || repeat('1', 32), true, true);
insert into public.deedstone_numbers (phone, pool, state, twilio_sid, sms_pool, active, created_at) values
  ('+19185550002', 'bank', 'OK', 'PN' || repeat('2', 32), true, true, now() - interval '90 days');

-- ── a. settings ─────────────────────────────────────────────────────────────────────────────────────────────────
select is((select cap_cents from public.number_bank_settings where id), 5000, 'a1 the monthly cap starts at $50');
select is((select buy_live from public.number_bank_settings where id), false, 'a2 buying stays off');
select is((select first_text_at from public.sms_engine_settings where id), '09:00'::time, 'a3 Day 0 at 9 AM');

-- ── b. Day 0 time ───────────────────────────────────────────────────────────────────────────────────────────────
select is(public.rx_first_text_at('TX', '2026-12-14'), '2026-12-14 09:00 America/Chicago'::timestamptz, 'b1 Texas lead: 9 AM Central');
select is(public.rx_first_text_at('GA', '2026-12-14'), '2026-12-14 09:00 America/New_York'::timestamptz, 'b2 Georgia lead: 9 AM Eastern');
select is(public.rx_first_text_at('FL', '2026-12-14'), '2026-12-14 09:00 America/Chicago'::timestamptz, 'b3 two-zone Florida: 9 AM in both zones (the later)');

-- ── c. a list started with buying off ───────────────────────────────────────────────────────────────────────────
create temp table t (k text primary key, id uuid);
insert into t values ('off', pg_temp.mklist('Off list'));
select pg_temp.add((select id from t where k = 'off'), '615', 'TN', 3, 0);
update public.reactivation_lists set status = 'working' where id = (select id from t where k = 'off');
select is((pg_temp.plan_of((select id from t where k = 'off'))).status, 'off', 'c1 buying off: the plan is shown, nothing bought');
select is((select count(*)::int from net.http_request_queue where url like '%/number-bank'), 0, 'c2 buying off: the buyer is not called');

-- ── d. the 3-state, 14-area-code list with buying on ─────────────────────────────────────────────────────────────
update public.number_bank_settings set buy_live = true, cap_cents = 345 where id;   -- room for 3 numbers this month
insert into t values ('main', pg_temp.mklist('Big list'));
select pg_temp.add((select id from t where k = 'main'), x.ac, x.st, x.n, x.b)
  from (values ('214', 'TX', 10, 0), ('713', 'TX', 6, 0), ('305', 'FL', 6, 0), ('407', 'FL', 4, 0), ('512', 'TX', 2, 0), ('813', 'FL', 2, 0),
               ('404', 'GA', 1, 0), ('678', 'GA', 1, 0), ('770', 'GA', 1, 0), ('912', 'GA', 1, 0), ('361', 'TX', 1, 0), ('850', 'FL', 1, 0),
               ('239', 'FL', 1, 0), ('727', 'FL', 1, 0)) x(ac, st, n, b);
update public.reactivation_lists set status = 'working' where id = (select id from t where k = 'main');
update public.reactivation_contacts set status = 'queued' where list_id = (select id from t where k = 'main');
insert into t values ('plan', (pg_temp.plan_of((select id from t where k = 'main'))).id);

select is((select jsonb_array_length(items) from public.number_list_plans where id = (select id from t where k = 'plan')) - 1, 7,
          'd1 7 area codes picked (<= 8) + 1 state');
select is((select count(*)::int from public.number_list_plans p, jsonb_array_elements(p.items) e where p.id = (select id from t where k = 'plan') and e ->> 'kind' = 'area'), 7, 'd2 area codes <= 8');
select ok((select covered_pct from public.number_list_plans where id = (select id from t where k = 'plan')) >= 80, 'd3 the picked area codes hold >= 80% of the leads');
select is(pg_temp.item((select id from t where k = 'main'), 'ac:214') ->> 'status', 'covered', 'd4 214 is skipped: the bank already has it');
select is(pg_temp.item((select id from t where k = 'main'), 'st:GA') ->> 'status', 'buy', 'd5 Georgia (no number, no area-code buy) gets one state number');
select is(pg_temp.item((select id from t where k = 'main'), 'st:TX'), null, 'd6 no extra Texas state number (covered)');
select is((select count || '/' || monthly_cents || '/' || status from public.number_list_plans where id = (select id from t where k = 'plan')),
          '7/805/pending', 'd7 7 numbers, $8.05 a month, pending');
select is((select count(*)::int from net.http_request_queue where url like '%/number-bank' and body ->> 'plan_id' = (select id::text from t where k = 'plan')), 1,
          'd8 the buyer is kicked for that plan right away');
select is((select start_day from public.reactivation_lists where id = (select id from t where k = 'main')), public.rx_next_day(), 'd9 the list starts tomorrow');
select is((select count(*)::int from public.reactivation_contacts c where c.list_id = (select id from t where k = 'main')
             and c.txt_next_at = public.rx_first_text_at(c.state, public.rx_next_day())), 38, 'd10 every lead: first text 9 AM tomorrow in their zone');
select ok((select bool_and(txt_next_at > now()) from public.reactivation_contacts where list_id = (select id from t where k = 'main')), 'd11 nobody is texted now');

-- ── e. the agent's list card ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1168000-0000-4000-8000-00000000000a');
create temp table mine as select e from jsonb_array_elements(public.my_reactivation_lists()) e;
select pg_temp.as_owner();
select is((select (e ->> 'numbers_ready')::boolean from mine where e ->> 'name' = 'Big list'), false, 'e1 "Getting your local numbers ready"');
select is((select (e ->> 'starts_at')::timestamptz from mine where e ->> 'name' = 'Big list'),
          (select min(txt_next_at) from public.reactivation_contacts where list_id = (select id from t where k = 'main')), 'e2 starts_at = the first lead''s 9 AM');

-- ── f. numbers not ready by the morning → one more morning, once ────────────────────────────────────────────────
update public.reactivation_contacts set txt_next_at = now() - interval '1 minute' where list_id = (select id from t where k = 'main');
select is(public.reactivation_start_hold(), 1, 'f1 the list waits one more morning');
select ok((select start_held from public.reactivation_lists where id = (select id from t where k = 'main')), 'f2 marked held');
select ok((select bool_and(txt_next_at > now()) from public.reactivation_contacts where list_id = (select id from t where k = 'main')), 'f3 first texts moved to the next 9 AM');
update public.reactivation_contacts set txt_next_at = now() - interval '1 minute' where list_id = (select id from t where k = 'main');
select is(public.reactivation_start_hold(), 0, 'f4 the next morning it starts anyway');

-- ── g. the buyer's run (Twilio faked): claim, 3 buys within the cap, the rest wait on the cap ─────────────────────
select ok(public.bank_list_claim((select id from t where k = 'plan')) is not null, 'g1 the run takes the plan');
select is(public.bank_list_claim((select id from t where k = 'plan')), null, 'g2 a second run can''t take it at the same time');
do $$ declare key_ text; i int := 0; nid uuid; ph text; pid uuid := (select id from t where k = 'plan'); r jsonb; spend int; cap int; begin
  for key_ in select e ->> 'key' from public.number_list_plans p, jsonb_array_elements(p.items) with ordinality x(e, o)
            where p.id = pid and e ->> 'status' = 'buy' order by o loop
    select bank_month_spend(), (select cap_cents from number_bank_settings where id) into spend, cap;
    if spend + 115 > cap then perform public.bank_list_item(pid, key_, 'cap'); continue; end if;
    i := i + 1;
    ph := '+1' || case when key_ like 'ac:%' then substr(key_, 4) else '404' end || '5559' || lpad(i::text, 3, '0');
    r := public.bank_number_saved(ph, 'PN' || repeat(i::text, 32), null, 115, null, null);
    nid := (r ->> 'number_id')::uuid;
    perform public.bank_sms_pool_set(nid, true, null);
    perform public.bank_list_item(pid, key_, 'bought', nid, ph, null, 115);
  end loop;
end $$;
select is((public.bank_list_finish((select id from t where k = 'plan'))) ->> 'status', 'cap', 'g3 over the cap: the rest wait');
select is((select bought || '/' || spent_cents from public.number_list_plans where id = (select id from t where k = 'plan')), '3/345', 'g4 3 bought, $3.45 (cap $3.45)');
select is((select count(*)::int from public.number_bank_log where action = 'buy' and detail ->> 'plan_id' = (select id::text from t where k = 'plan')), 3, 'g5 each buy is logged with its list');
select is((select title from public.notifications where type = 'bank_cap_reached' and profile_id = 'a1168000-0000-4000-8000-00000000000d' limit 1),
          'Cap reached: 4 numbers waiting, $4.60/mo', 'g6 admins: "Cap reached: N numbers waiting, $X/mo"');
select ok(public.bank_list_numbers_ready((select id from t where k = 'main')), 'g7 waiting on the cap never holds the list');
select is((select count(*)::int from public.bank_lists_due() x where x = (select id from t where k = 'plan')), 0, 'g8 a cap plan isn''t retried while the month is full');
update public.number_bank_settings set cap_cents = 5000 where id;
select is((select count(*)::int from public.bank_lists_due() x where x = (select id from t where k = 'plan')), 1, 'g9 raise the cap → it buys the rest');

-- ── h. low Twilio balance ───────────────────────────────────────────────────────────────────────────────────────
insert into t values ('low', pg_temp.mklist('Low list'));
select pg_temp.add((select id from t where k = 'low'), '480', 'AZ', 4, 0);
update public.reactivation_lists set status = 'working' where id = (select id from t where k = 'low');
insert into t values ('lowplan', (pg_temp.plan_of((select id from t where k = 'low'))).id);
select ok(public.bank_list_claim((select id from t where k = 'lowplan')) is not null, 'h1 claimed');
select is((public.bank_list_finish((select id from t where k = 'lowplan'), 'low_balance', 1700)) ->> 'status', 'low_balance', 'h2 under $20: nothing bought');
select is((select count(*)::int from public.notifications where type = 'bank_low_balance' and profile_id = 'a1168000-0000-4000-8000-00000000000d'), 1, 'h3 admins told to top up');
select is((select count(*)::int from public.bank_lists_due() x where x = (select id from t where k = 'lowplan')), 1, 'h4 it stays due and buys once topped up');
select is(public.bank_list_numbers_ready((select id from t where k = 'low')), false, 'h5 its list waits (one morning) for the numbers');

-- ── i. an upload added to the running campaign gets its own plan ────────────────────────────────────────────────
insert into public.reactivation_contacts (list_id, agent_id, first_name, phone, state, status)
select (select id from t where k = 'main'), 'a1168000-0000-4000-8000-00000000000a', 'New', '+1602555' || lpad(g::text, 4, '0'), 'AZ', 'queued' from generate_series(1, 3) g;
select is((select string_agg(leads || '/' || count, ',') from public.number_list_plans where list_id = (select id from t where k = 'main')
             and id <> (select id from t where k = 'plan')), '3/1', 'i1 3 added leads → their own plan (602), the first plan untouched');

-- ── j. Admin › Numbers ──────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1168000-0000-4000-8000-00000000000d');
create temp table adm as select public.admin_number_bank() j;
select pg_temp.as_owner();
select is((select (j -> 'month' ->> 'spent_cents')::int || '/' || (j -> 'month' ->> 'bought') from adm), '345/3', 'j1 this month: 3 numbers, $3.45');
select ok((select jsonb_array_length(j -> 'list_buys') >= 3 from adm), 'j2 each list''s buy is listed');
select is((select (e ->> 'unused')::boolean from adm, jsonb_array_elements(j -> 'numbers') e where e ->> 'phone' = '+19185550002'), true, 'j3 90 days unused → flagged');
select is((select (e ->> 'unused')::boolean from adm, jsonb_array_elements(j -> 'numbers') e where e ->> 'phone' = '+12145550001'), false, 'j4 a new number isn''t flagged');

-- ── k. who may run what ─────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_anon();
select throws_ok($$select public.bank_list_plan('00000000-0000-0000-0000-000000000000')$$, '42501', null, 'k1 anon can''t plan');
select pg_temp.as_user('a1168000-0000-4000-8000-00000000000a');
select throws_ok($$select public.bank_list_claim('00000000-0000-0000-0000-000000000000')$$, '42501', null, 'k2 agents can''t run the buyer');
select throws_ok($$select public.admin_number_bank()$$, '42501', null, 'k3 agents can''t see the bank');
select pg_temp.as_owner();

select * from finish();
rollback;
