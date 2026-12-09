-- p1119_states_buffer — pgTAP checks for 302_p1119_states_buffer.sql: exactly 5 states (or every licensed state when
-- fewer), two days of lead spend paid at the start (tomorrow + the day after) + 10%, one more day each night, and a
-- declined charge for a day still to come never stops a paid day (with the new push + email words).
-- ROLLBACK-ONLY: its own test users (p1119b_*@example.invalid).
-- RUN: `npm run test:sql -- supabase/tests/p1119_states_buffer.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', 'p1119b_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'),
       jsonb_build_object('full_name', u.full_name), now(), now()
  from (values
    ('b1190000-0000-4000-8000-00000000000a'::uuid, 'ann', 'Ann Ahead'),
    ('b1190000-0000-4000-8000-00000000000b'::uuid, 'ben', 'Ben Declined'),
    ('b1190000-0000-4000-8000-00000000000c'::uuid, 'cal', 'Cal States')
  ) as u(id, n, full_name);
update public.profiles set role = 'agent', is_active = true, billing_status = 'active' where id::text like 'b1190000-%';
update public.profiles set is_active = false where role = 'agent' and id::text not like 'b1190000-%';

create function pg_temp.e(n int) returns date language sql as $$
  select effective_from + n from public.billing_price_book where version = 4
$$;
create function pg_temp.day(n int) returns void language sql as $$ select set_config('ohvara.today', pg_temp.e(n)::text, true) $$;
create function pg_temp.runs(a uuid, k text) returns text language sql as $$ select public.billing_runs(a)->>k $$;
create function pg_temp.ch(a uuid, d int) returns public.lead_spend_charges language sql as $$
  select * from public.lead_spend_charges where agent_id = a and kind = 'nightly' and for_day = pg_temp.e(d)
$$;
create function pg_temp.pay(a uuid, d int, s text) returns jsonb language plpgsql as $$
declare c public.lead_spend_charges := pg_temp.ch(a, d);
begin
  update public.lead_spend_charges set status = 'processing', attempts = attempts + 1, updated_at = now() where id = c.id and status = 'due';
  return public.lead_spend_charge_result(c.id, s, 'pi_' || substr(c.id::text, 1, 8) || '_' || c.attempts, case when s = 'failed' then 'Card declined' end);
end; $$;
create function pg_temp.states(a uuid, st text[], lic text[], al boolean) returns void language sql as $$
  insert into public.agent_lead_settings (agent_id, states, licensed_at, licensed_states, licensed_all) values (a, st, now(), lic, al)
  on conflict (agent_id) do update set states = excluded.states, licensed_at = now(), licensed_states = excluded.licensed_states, licensed_all = excluded.licensed_all
$$;
create function pg_temp.st_missing(a uuid) returns boolean language sql as $$ select 'states' = any (public.signup_details_missing(a)) $$;

select pg_temp.day(0);

-- ── a. two days paid ahead, by default ─────────────────────────────────────────────────────────────────────────────
-- P1135 (311) made it 4 and dated the start from the day the money lands; this file keeps testing P1119's 2-day rules.
select is(public.lead_spend_days_ahead(), 4, 'a1 days_ahead is 4 (P1135)');
update public.billing_settings set days_ahead = 2 where id;
select is((select days_ahead from public.billing_settings where id), 2, 'a2 pinned to 2 for this file');

-- ── b. the first charge: setup + month + tomorrow and the day after + 10% ─────────────────────────────────────────
create temp table q on commit drop as select public.billing_signup_quote_p933('leads', 10000, 'b1190000-0000-4000-8000-00000000000a') as v;
select is(jsonb_array_length((select v from q) -> 'days'), 2, 'b1 two days of lead spend');
select is((select v from q) -> 'days' -> 0 ->> 'day', public.fresh_live_on_for(pg_temp.e(0))::text, 'b2 the first is the first live day (P1135: after the money lands)');
select is((select v from q) -> 'days' -> 1 ->> 'day', (public.fresh_live_on_for(pg_temp.e(0)) + 1)::text, 'b3 the second is the day after');
select is(((select v from q) ->> 'spend_cents')::int, 20000, 'b4 $100 a day x 2 = $200 of lead spend');
select is(((select v from q) ->> 'fee_cents')::int, 2000, 'b5 + 10% booking desk = $20');
select is(((select v from q) ->> 'total_cents')::int, 29900 + 69900 + 20000 + 2000, 'b6 charged today: $299 + $699 + $200 + $20 = $1,218');

-- ── c. nightly: the start pays two days, then one more day each night ─────────────────────────────────────────────
select public.billing_card_saved(id, 'Visa ending 4242') from public.profiles where id::text in ('b1190000-0000-4000-8000-00000000000a', 'b1190000-0000-4000-8000-00000000000b');
select public.lead_spend_set(10000, 0, id) from public.profiles where id::text in ('b1190000-0000-4000-8000-00000000000a', 'b1190000-0000-4000-8000-00000000000b');
select is(public.lead_spend_nightly(), 4, 'c1 the start: tomorrow and the day after, for each of the two agents');
select pg_temp.pay(a, d, 'paid') from (values ('b1190000-0000-4000-8000-00000000000a'::uuid), ('b1190000-0000-4000-8000-00000000000b'::uuid)) x(a), (values (1), (2)) y(d);
select pg_temp.day(1);
select is(public.lead_spend_next_charge('b1190000-0000-4000-8000-00000000000a') ->> 'for_day', pg_temp.e(3)::text, 'c2 tonight''s charge is for the day after tomorrow');
select is(public.lead_spend_nightly(), 2, 'c3 one charge each tonight');
select is((pg_temp.ch('b1190000-0000-4000-8000-00000000000a', 3)).amount_cents, 11000, 'c4 for day 3: $100 + 10% = $110');
select is((select count(*)::int from public.lead_spend_charges where agent_id = 'b1190000-0000-4000-8000-00000000000a' and kind = 'nightly'), 3, 'c5 days 1, 2, 3, nothing else');

-- ── d. a declined charge for a day still to come never stops a paid day ───────────────────────────────────────────
select pg_temp.pay('b1190000-0000-4000-8000-00000000000a', 3, 'paid');
select is((pg_temp.pay('b1190000-0000-4000-8000-00000000000b', 3, 'failed')) ->> 'status', 'failed', 'd1 Ben''s card is declined for day 3');
select is(public.lead_spend_charge_failed('b1190000-0000-4000-8000-00000000000b'), false, 'd2 a future day''s decline isn''t a stop');
select is(pg_temp.runs('b1190000-0000-4000-8000-00000000000b', 'ads'), 'true', 'd3 today (paid) keeps running');
select is((select coalesce(detail, '') from public.notifications where profile_id = 'b1190000-0000-4000-8000-00000000000b' and type = 'billing_charge_failed' order by created_at desc limit 1),
          'Your card was declined. Your leads keep running through ' || to_char(pg_temp.e(2), 'Dy, Mon FMDD') || '. Update your card before then to keep them going.',
          'd4 the notice names the last paid day (push + email type)');
select is((select push and email_default and email_via is not null from public.notification_types where type = 'billing_charge_failed'), true, 'd5 billing_charge_failed goes by push and email');
select pg_temp.day(2);
select public.lead_spend_refresh_control('b1190000-0000-4000-8000-00000000000b');
select is(pg_temp.runs('b1190000-0000-4000-8000-00000000000b', 'ads'), 'true', 'd6 day 2 (paid) still runs');
select is((select bool_or(run) from public.agent_campaign_control where agent_id = 'b1190000-0000-4000-8000-00000000000b'), true, 'd7 and the campaign is on');
select pg_temp.day(3);
select public.lead_spend_refresh_control('b1190000-0000-4000-8000-00000000000b');
select is(pg_temp.runs('b1190000-0000-4000-8000-00000000000b', 'lead_spend'), 'stopped_payment', 'd8 at midnight the unpaid day starts: leads stop');
select is((select bool_or(run) from public.agent_campaign_control where agent_id = 'b1190000-0000-4000-8000-00000000000b'), false, 'd9 and the campaign is off');
select is(pg_temp.runs('b1190000-0000-4000-8000-00000000000a', 'ads'), 'true', 'd10 Ann (paid) runs on day 3');

-- ── e. states: exactly 5, or every licensed state when fewer ──────────────────────────────────────────────────────
select is(public.fresh_states_needed('b1190000-0000-4000-8000-00000000000c'), 5, 'e1 no settings yet: 5 needed');
select pg_temp.states('b1190000-0000-4000-8000-00000000000c', '{AZ,FL,GA,TX}', '{AZ,FL,GA,TX}', false);
select is(pg_temp.st_missing('b1190000-0000-4000-8000-00000000000c'), true, 'e2 4 states: missing');
select pg_temp.states('b1190000-0000-4000-8000-00000000000c', '{AZ,FL,GA,OK,TX}', '{AZ,FL,GA,OK,TX}', false);
select is(pg_temp.st_missing('b1190000-0000-4000-8000-00000000000c'), false, 'e3 5 states: fine');
select pg_temp.states('b1190000-0000-4000-8000-00000000000c', '{AZ,FL,GA,OK,TX,NC}', '{AZ,FL,GA,OK,TX,NC}', false);
select is(pg_temp.st_missing('b1190000-0000-4000-8000-00000000000c'), true, 'e4 6 states: missing');
select pg_temp.states('b1190000-0000-4000-8000-00000000000c', '{LA,OK,TX}', '{LA,OK,TX}', true);
select is(public.fresh_states_needed('b1190000-0000-4000-8000-00000000000c'), 3, 'e5 licensed in only 3: 3 needed');
select is(pg_temp.st_missing('b1190000-0000-4000-8000-00000000000c'), false, 'e6 and all 3 is fine');
select is((public.agent_launch_facts('b1190000-0000-4000-8000-00000000000c') ->> 'statesNeeded')::int, 3, 'e7 the Setup ticket facts carry it');
select pg_temp.states('b1190000-0000-4000-8000-00000000000c', '{OK,TX}', '{LA,OK,TX}', true);
select is(pg_temp.st_missing('b1190000-0000-4000-8000-00000000000c'), true, 'e8 licensed in 3 but running 2: missing');

-- save_signup_details, as the agent.
select set_config('request.jwt.claims', '{"sub":"b1190000-0000-4000-8000-00000000000c","role":"authenticated"}', true),
       set_config('role', 'authenticated', true);
create temp table good on commit drop as select jsonb_build_object(
  'states', jsonb_build_array('AZ', 'FL', 'GA', 'OK', 'TX'), 'licensed', true, 'timezone', 'America/Chicago',
  'working_hours', jsonb_build_array(jsonb_build_object('weekday', 1, 'start', '09:00', 'end', '17:00')),
  'live_transfers', false) as p;
select throws_ok($$ select public.save_signup_details((select p from good) || '{"states": ["AZ", "FL", "GA", "TX"]}') $$, '22023',
                 'Pick 5 states, or tick the box if these are all the states you''re licensed in', 'e9 4 states without the tick refused');
select throws_ok($$ select public.save_signup_details((select p from good) || '{"states": ["AZ", "FL", "GA", "OK", "TX", "NC"]}') $$, '22023', 'Pick 5 states', 'e10 6 states refused');
select lives_ok($$ select public.save_signup_details((select p from good) || '{"states": ["LA", "OK", "TX"], "licensed_all": true}') $$, 'e11 3 states with the tick saves');
select is(public.my_signup_details() ->> 'statesNeeded', '3', 'e12 and the form reads 3 needed');
reset role;

select * from finish();
rollback;
