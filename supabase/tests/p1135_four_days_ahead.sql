-- p1135_four_days_ahead — pgTAP checks for 311_p1135_four_days_ahead.sql: the first Fresh leads payment covers 4 days,
-- the ads go live the day after the money lands in Stripe (2 business days; weekends and bank holidays skipped when
-- Stripe's date is missing), nightly billing starts the night the ads go live, and 4 days stay paid ahead over 3 weeks.
-- ROLLBACK-ONLY: its own test users (p1135_*@example.invalid).
-- RUN: `npm run test:sql -- supabase/tests/p1135_four_days_ahead.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(65);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', 'p1135_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'),
       jsonb_build_object('full_name', u.full_name), now(), now()
  from (values
    ('b1135000-0000-4000-8000-00000000000a'::uuid, 'tue', 'Tess Tuesday'),
    ('b1135000-0000-4000-8000-00000000000b'::uuid, 'fri', 'Fred Friday'),
    ('b1135000-0000-4000-8000-00000000000c'::uuid, 'svc', 'Sam Servicing')
  ) as u(id, n, full_name);
update public.profiles set role = 'agent', is_active = true, billing_status = 'none', signup_source = 'self' where id::text like 'b1135000-%';
update public.profiles set is_active = false where role = 'agent' and id::text not like 'b1135000-%';

create function pg_temp.t() returns uuid language sql as $$ select 'b1135000-0000-4000-8000-00000000000a'::uuid $$;
create function pg_temp.f() returns uuid language sql as $$ select 'b1135000-0000-4000-8000-00000000000b'::uuid $$;
create function pg_temp.day(d date) returns void language sql as $$ select set_config('ohvara.today', d::text, true) $$;
-- What the lead-spend function does: claim, (P1135) record when Stripe says the money lands, then report the answer.
create function pg_temp.run(x uuid, s text, lands date default null) returns int language plpgsql as $$
declare j jsonb; n int := 0;
begin
  for j in select * from public.lead_spend_claim_charges(25, x) loop
    if lands is not null then perform public.lead_spend_funds_landing((j->>'id')::uuid, lands); end if;
    perform public.lead_spend_charge_result((j->>'id')::uuid, s, 'pi_' || substr(j->>'id', 1, 8) || n, case when s = 'failed' then 'Card declined' end);
    n := n + 1;
  end loop;
  return n;
end; $$;
create function pg_temp.paid_days(x uuid) returns date[] language sql as $$
  select coalesce(array_agg(for_day order by for_day), '{}') from public.lead_spend_charges where agent_id = x and kind = 'nightly' and status = 'paid'
$$;
create function pg_temp.ls(x uuid) returns text language sql as $$ select public.billing_runs(x)->>'lead_spend' $$;

-- ── a. bank holidays ─────────────────────────────────────────────────────────────────────────────────────────────
select ok(public.us_bank_holiday('2026-12-25'), 'a1 Christmas (Fri Dec 25 2026)');
select ok(public.us_bank_holiday('2026-11-26'), 'a2 Thanksgiving (4th Thursday)');
select ok(public.us_bank_holiday('2027-07-05'), 'a3 July 4 on a Sunday moves to Monday');
select ok(not public.us_bank_holiday('2026-07-03'), 'a4 July 4 on a Saturday: the Friday is a normal day');
select ok(public.us_bank_holiday('2027-01-18') and public.us_bank_holiday('2027-02-15'), 'a5 MLK Day + Presidents'' Day (3rd Mondays)');
select ok(public.us_bank_holiday('2027-05-31') and public.us_bank_holiday('2027-09-06') and public.us_bank_holiday('2027-10-11'), 'a6 Memorial, Labor, Columbus Day');
select ok(public.us_bank_holiday('2027-06-18') = false and public.us_bank_holiday('2026-06-19'), 'a7 Juneteenth (Fri Jun 19 2026; Sat 2027 not moved)');
select ok(not public.us_bank_holiday('2026-12-08') and not public.us_bank_holiday('2026-12-26'), 'a8 a normal Tuesday; a Saturday is never a "holiday"');

-- ── b. when the money lands (estimate) and the first live day ───────────────────────────────────────────────────
select is(public.fresh_funds_land_estimate('2026-12-08'), date '2026-12-10', 'b1 pay Tue Dec 8 -> lands Thu Dec 10');
select is(public.fresh_live_on_for('2026-12-08'), date '2026-12-11', 'b2 -> ads go live Fri Dec 11 (Brayden''s example)');
select is(public.fresh_live_on_for('2026-12-11'), date '2026-12-16', 'b3 pay Fri -> lands Tue -> live Wed');
select is(public.fresh_live_on_for('2026-12-12'), date '2026-12-16', 'b4 pay Sat -> lands Tue -> live Wed');
select is(public.fresh_live_on_for('2026-12-13'), date '2026-12-16', 'b5 pay Sun -> lands Tue -> live Wed');
select is(public.fresh_live_on_for('2026-12-09'), date '2026-12-12', 'b6 pay Wed -> lands Fri -> live Sat');
select is(public.fresh_live_on_for('2026-12-10'), date '2026-12-15', 'b7 pay Thu -> lands Mon -> live Tue');
select is(public.fresh_live_on_for('2026-12-23'), date '2026-12-29', 'b8 pay Wed Dec 23 -> Christmas skipped -> lands Mon 28 -> live Tue 29');
select is(public.fresh_live_on_for('2026-11-25'), date '2026-12-01', 'b9 pay the day before Thanksgiving -> lands Mon Nov 30 -> live Tue');
select is(public.fresh_live_on_for('2026-12-31'), date '2027-01-06', 'b10 pay Dec 31 -> New Year skipped -> lands Tue Jan 5 -> live Wed');
select is(public.fresh_live_on_for('2026-12-08', '2026-12-14'), date '2026-12-15', 'b11 Stripe''s own date wins (lands Mon 14 -> live Tue 15)');
select is(public.fresh_live_on_for('2026-12-08', '2026-12-08'), date '2026-12-09', 'b12 money already there: still never before tomorrow');

-- ── c. 4 days ahead + the quote ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.day('2026-12-08');
select is(public.lead_spend_days_ahead(), 4, 'c1 days_ahead is 4');
create temp table q on commit drop as select public.billing_signup_quote_p933('leads', 10000, pg_temp.t()) as v;
select is(jsonb_array_length((select v from q) -> 'days'), 4, 'c2 four days of lead spend');
select is((select v from q) ->> 'live_on', '2026-12-11', 'c3 the quote names the (estimated) first live day');
select is((select v from q) -> 'days' -> 0 ->> 'day', '2026-12-11', 'c4 the first paid day is the first live day');
select is((select v from q) -> 'days' -> 3 ->> 'day', '2026-12-14', 'c5 the fourth is Mon Dec 14');
select is(((select v from q) ->> 'spend_cents')::int, 40000, 'c6 $100 a day x 4 = $400');
select is(((select v from q) ->> 'fee_cents')::int, 4000, 'c7 + 10% booking desk = $40');
select is(((select v from q) ->> 'total_cents')::int, ((select v from q) ->> 'setup_cents')::int + ((select v from q) ->> 'plan_cents')::int + 44000, 'c8 total = setup + month + $440');

-- ── d. Tess pays Tue Dec 8; Stripe says the money lands Thu Dec 10 ────────────────────────────────────────────────
select public.billing_card_saved(id, 'Visa ending 4242') from public.profiles where id::text like 'b1135000-%';
select lives_ok($$ select public.billing_signup_start('leads', 10000, pg_temp.t()) $$, 'd1 sign-up charge made');
select is(pg_temp.run(pg_temp.t(), 'paid', '2026-12-10'), 1, 'd2 the charge runs');
select is((select fresh_live_on from public.agent_billing_plans where agent_id = pg_temp.t()), date '2026-12-11', 'd3 ads go live Fri Dec 11');
select is((select funds_available_on from public.lead_spend_charges where agent_id = pg_temp.t() and kind = 'signup'), date '2026-12-10', 'd4 Stripe''s date is kept on the charge');
select is(pg_temp.paid_days(pg_temp.t()), array['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']::date[], 'd5 Dec 11-14 are paid (4 days)');
select ok(not exists (select 1 from public.notifications where profile_id = pg_temp.t() and (detail ilike '%midnight%' or detail ~ '\d (AM|PM)')), 'd6 no time and no "midnight" in anything the agent was sent');
select is((select reason from public.agent_billing_events where agent_id = pg_temp.t() and kind = 'fresh_live_on' order by at desc limit 1), 'Ads go live Fri, Dec 11', 'd7 the billing log records the day');
select is(pg_temp.ls(pg_temp.t()), 'starting', 'd8 Tue: leads are "starting" (no today-unpaid warning)');
select is(public.billing_runs(pg_temp.t())->>'ads', 'false', 'd9 no ads before the live day');
select is((public.agent_launch_facts(pg_temp.t()) ->> 'liveOn'), '2026-12-11', 'd10 the Setup ticket facts carry the start date');
select is(public.lead_spend_next_charge(pg_temp.t()) ->> 'for_day', '2026-12-15', 'd11 next charge is for Tue Dec 15 ...');
select is(public.lead_spend_next_charge(pg_temp.t()) ->> 'charge_on', '2026-12-11', 'd12 ... charged the night the ads go live');
select is(public.launch_check_words('paid'), 'Paid: setup + first 4 days', 'd13 Setup ticket words');

-- the Meta engine sets the campaign up early (paused), and it turns on at 12:00 AM on the live day
select public.lead_spend_refresh_control(pg_temp.t());
select is((select (x ->> 'prepare')::boolean from jsonb_array_elements(public.meta_pending_controls()) x where x ->> 'agent_id' = pg_temp.t()::text), true, 'd14 the engine is told to prepare the campaign');
select is((select x ->> 'live_on' from jsonb_array_elements(public.meta_pending_controls()) x where x ->> 'agent_id' = pg_temp.t()::text), '2026-12-11', 'd15 with the live day');

-- nights before the live day charge nothing
select pg_temp.day('2026-12-09');
select is(public.lead_spend_nightly(), 0, 'd16 Wed night: nothing charged');
select pg_temp.day('2026-12-10');
select is(public.lead_spend_nightly(), 0, 'd17 Thu night: nothing charged');
select is(pg_temp.ls(pg_temp.t()), 'starting', 'd18 still starting on Thu');
select pg_temp.day('2026-12-11');
select public.lead_spend_refresh_control(pg_temp.t());
select is(public.billing_runs(pg_temp.t())->>'ads', 'true', 'd19 Fri Dec 11: the ads run');
select is((select bool_or(run) from public.agent_campaign_control where agent_id = pg_temp.t()), true, 'd20 and the campaign is on');
select is(public.lead_spend_nightly(), 1, 'd21 Fri night: the first nightly charge ...');
select ok(exists (select 1 from public.lead_spend_charges where agent_id = pg_temp.t() and kind = 'nightly' and for_day = '2026-12-15' and status = 'due'), 'd22 ... is for Tue Dec 15 (4 days ahead)');

-- ── e. Fred pays on a Friday and Stripe's date is missing: the estimate is used ───────────────────────────────────
select pg_temp.day('2026-12-11');
select lives_ok($$ select public.billing_signup_start('leads', 10000, pg_temp.f()) $$, 'e1 Fred signs up Fri Dec 11');
select is(pg_temp.run(pg_temp.f(), 'paid'), 1, 'e2 paid (no Stripe date)');
select is((select fresh_live_on from public.agent_billing_plans where agent_id = pg_temp.f()), date '2026-12-16', 'e3 lands Tue -> live Wed Dec 16');
select is(pg_temp.paid_days(pg_temp.f()), array['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']::date[], 'e4 Dec 16-19 paid');

-- ── f. 3 weeks: every live day is paid, and 4 days are always paid ahead after the night's charge ────────────────
-- Both agents together, day by day: overnight the Meta engine reports yesterday's spend (the whole budget used), the
-- day must be paid, then the 8 PM charge runs and Stripe pays it; after that exactly 4 days ahead must be paid.
create temp table sim_bad (who uuid, d date, why text) on commit drop;
create function pg_temp.sim(d0 date, d1 date) returns void language plpgsql as $$
declare d date := d0; x uuid; live date;
begin
  while d <= d1 loop
    perform pg_temp.day(d);
    for x, live in select agent_id, fresh_live_on from public.agent_billing_plans where agent_id in (pg_temp.t(), pg_temp.f()) loop
      if d > live then perform public.lead_spend_record_delivered(x, 'appts', d - 1, 10000); end if;
      if d >= live and not public.lead_spend_day_paid(x, d) then insert into sim_bad values (x, d, 'live day not paid'); end if;
      if d >= live and (public.billing_runs(x) ->> 'ads') <> 'true' then insert into sim_bad values (x, d, 'ads off'); end if;
    end loop;
    perform public.lead_spend_nightly();
    perform pg_temp.run(pg_temp.t(), 'paid');
    perform pg_temp.run(pg_temp.f(), 'paid');
    for x, live in select agent_id, fresh_live_on from public.agent_billing_plans where agent_id in (pg_temp.t(), pg_temp.f()) loop
      -- paid ahead = a paid charge, or a day the credit already covered (unused prepaid spend, today's rule)
      if d >= live and (select count(*) from generate_series(d + 1, d + 4, interval '1 day') g where public.lead_spend_day_paid(x, g::date)) <> 4
        then insert into sim_bad values (x, d, 'not 4 ahead'); end if;
      if public.lead_spend_balance(x) < 0 then insert into sim_bad values (x, d, 'balance below 0'); end if;
    end loop;
    d := d + 1;
  end loop;
end $$;
select pg_temp.sim('2026-12-11', '2027-01-06');
select is((select count(*)::int from sim_bad where who = pg_temp.t()), 0, 'f1 Tess, Dec 11 - Jan 6: every live day paid and running, always 4 ahead, balance never below 0');
select is((select count(*)::int from sim_bad where who = pg_temp.f()), 0, 'f2 Fred, Dec 16 - Jan 6: the same');
select is((select count(*)::int from public.agent_billing_events e join public.lead_spend_charges c on c.agent_id = e.agent_id and c.kind = 'nightly'
             and c.for_day = (e.after->>'for_day')::date and c.status <> 'cancelled'
            where e.kind = 'nightly_covered' and e.agent_id in (pg_temp.t(), pg_temp.f())), 0, 'f4 a day the credit already covered is never charged as well');
select is((select count(*)::int from public.lead_spend_charges where agent_id = pg_temp.t() and kind = 'nightly' and status = 'paid' and for_day < '2026-12-11'), 0, 'f3 nothing ever charged for a day before the ads went live');

-- ── g. a declined night: the ads keep running on the 4 days already paid ─────────────────────────────────────────
select pg_temp.day('2027-01-07');
select public.lead_spend_record_delivered(pg_temp.t(), 'appts', '2027-01-06', 10000);
select public.lead_spend_nightly();
select pg_temp.run(pg_temp.t(), 'failed');
select is(public.lead_spend_charge_failed(pg_temp.t()), false, 'g1 a future day''s decline isn''t a stop');
select is(public.billing_runs(pg_temp.t())->>'ads', 'true', 'g2 today still runs');
select is((select coalesce(detail, '') from public.notifications where profile_id = pg_temp.t() and type = 'billing_charge_failed' order by created_at desc limit 1),
          'Your card was declined. Your leads keep running through Sun, Jan 10. Update your card before then to keep them going.',
          'g3 the notice names the last paid day (4 ahead)');

-- ── i. who can call the new functions ────────────────────────────────────────────────────────────────────────────
select ok(not has_function_privilege('authenticated', 'public.lead_spend_funds_landing(uuid, date)', 'execute')
      and not has_function_privilege('anon', 'public.lead_spend_funds_landing(uuid, date)', 'execute'), 'i1 only the server records when the money lands');
select ok(not has_function_privilege('authenticated', 'public.fresh_live_on_set(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.fresh_live_on_set(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.fresh_live_on_for(date, date)', 'execute'), 'i2 nobody signed in sets a live day; signed-out runs nothing');

-- ── h. Servicing-only agents are untouched ───────────────────────────────────────────────────────────────────────
select pg_temp.day('2026-12-08');
select is((public.billing_signup_quote_p933('servicing', null, 'b1135000-0000-4000-8000-00000000000c') ->> 'live_on'), null, 'h1 no live day on a Servicing quote');
select is(jsonb_array_length(public.billing_signup_quote_p933('servicing', null, 'b1135000-0000-4000-8000-00000000000c') -> 'days'), 0, 'h2 and no lead days');

select * from finish();
rollback;
