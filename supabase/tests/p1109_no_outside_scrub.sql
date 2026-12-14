-- p1109_no_outside_scrub — pgTAP checks for 291_p1109_no_outside_scrub.sql. Brayden, 2026-11-30: aged-lead texts run
-- without an outside DNC / litigator scrub (risk accepted). A started list goes straight to working; our own internal
-- DNC still keeps people off (at upload, at start, at every send); nothing texts while the live switches are off; the
-- scrub stays dormant behind scrub_required (CC-only) and comes back when it is switched on.
--
-- RUN: `npm run test:sql -- supabase/tests/p1109_no_outside_scrub.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1109000-0000-4000-8000-00000000000a'::uuid, 'p1109_a@example.invalid', 'Ana Agent'),
               ('a1109000-0000-4000-8000-00000000000d'::uuid, 'p1109_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago' where id = 'a1109000-0000-4000-8000-00000000000a';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1109000-0000-4000-8000-00000000000d';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.rows(pfx text) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('first', 'P' || chr(64 + g), 'last', 'Q', 'phone', pfx || g, 'state', 'TX')) from generate_series(1, 6) g
$$;

select pg_temp.as_owner();
insert into public.recovery_config (id) values (true) on conflict do nothing;
update public.recovery_config set reactivation_live = false, sms_live = false;
insert into public.state_call_rules (state, tz, call_start, call_end) values ('TX', array['America/Chicago'], '08:00', '21:00')
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = null, sun_end = null;
insert into public.agent_lead_settings (agent_id, states, licensed_states, licensed_at)
values ('a1109000-0000-4000-8000-00000000000a', '{TX}', '{TX}', now())
on conflict (agent_id) do update set states = excluded.states, licensed_states = excluded.licensed_states;
insert into public.agent_working_hours (agent_id, weekday, start_time, end_time)
select 'a1109000-0000-4000-8000-00000000000a', d, '00:00', '23:59:59' from generate_series(1, 7) d on conflict do nothing;
insert into public.agent_duty (agent_id, on_duty) values ('a1109000-0000-4000-8000-00000000000a', true)
on conflict (agent_id) do update set on_duty = true;
select public.reactivation_card_record('a1109000-0000-4000-8000-00000000000a', 'pm_a', 'fp_p1109', 'credit', 'visa', '4242', 'ok');
-- already on our internal DNC before the upload (texted STOP on an earlier list)
insert into public.dnc_numbers (phone, internal, source, note) values ('+15127200001', true, 'sms_stop', 'Texted STOP');

-- ── a. the setting ──────────────────────────────────────────────────────────────────────────────────────────────
select is((select scrub_required from public.reactivation_settings where id), false, 'a1 no outside scrub by default (Brayden, 2026-11-30)');
select pg_temp.as_user('a1109000-0000-4000-8000-00000000000d');
select throws_ok($$ update public.reactivation_settings set scrub_required = true $$, '42501', null, 'a2 a signed-in admin cannot switch the scrub back on');
select is((public.admin_reactivation_view() -> 'settings' ->> 'scrub_required'), 'false', 'a3 the admin view says the outside scrub is off');
select pg_temp.as_user('a1109000-0000-4000-8000-00000000000a');
select is((public.reactivation_terms() ->> 'scrub_required'), 'false', 'a4 the agent''s terms say no outside scrub');

-- ── b. upload → start: straight to working, our own DNC still applies ───────────────────────────────────────────
create temp table p1109_l as select public.reactivation_create('Aged pack', pg_temp.rows('512720000'), true) as r;
select pg_temp.as_owner();
select is((select (r ->> 'callable')::int from p1109_l), 5, 'b1 cleaning still runs: 6 uploaded, the one on our DNC is taken off');
select is((select r -> 'removed' ->> 'dnc' from p1109_l), '1', 'b2 counted as our do-not-contact list');
-- someone texted STOP between the upload and the start
select public.sms_set_opt('+15127200002', true, 'STOP');
insert into public.dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at) values ('a1109000-0000-4000-8000-00000000000a', 'active', 0, 1500, 500, public.billing_today(), public.billing_today() + 7, now()) on conflict (agent_id) do nothing;  -- P1157: campaigns run on the weekly plan
select is((public.reactivation_start_list((select (r ->> 'list_id')::uuid from p1109_l), 'a1109000-0000-4000-8000-00000000000a') ->> 'status'),
          'working', 'b3 started → working at once, no waiting for a scrub');
select is((select status from public.reactivation_lists where id = (select (r ->> 'list_id')::uuid from p1109_l)), 'working', 'b4 the list is working');
select isnt((select started_at from public.reactivation_lists where id = (select (r ->> 'list_id')::uuid from p1109_l)), null, 'b5 and has a start time');
select is((select count(*)::int from public.reactivation_contacts where status = 'waiting_scrub'), 0, 'b6 nobody waits for a scrub');
select is((select status || ':' || removed_reason from public.reactivation_contacts where phone = '+15127200002'), 'removed:dnc',
          'b7 the person who opted out since the upload comes off at the start');
select is((select count(*)::int from public.reactivation_contacts where list_id = (select (r ->> 'list_id')::uuid from p1109_l) and status = 'queued'), 4,
          'b8 the other 4 are queued for the text campaign');
select is((select callable from public.reactivation_lists where id = (select (r ->> 'list_id')::uuid from p1109_l)), 4, 'b9 callable counts them');
select throws_ok($$ select public.reactivation_start_list((select (r ->> 'list_id')::uuid from p1109_l), 'a1109000-0000-4000-8000-00000000000a') $$,
                 'P0001', 'This list has already started', 'b10 never starts twice');

-- ── c. the scrub stays dormant ───────────────────────────────────────────────────────────────────────────────────
update public.reactivation_settings set scrub_provider = 'stub';
select is((select count(*)::int from public.reactivation_scrub_claim()), 0, 'c1 even with a provider set, nothing is claimed while scrub_required is off');
select is(public.reactivation_scrub_kick(), false, 'c2 the 5-minute scrub cron does nothing');

-- ── d. still nothing texts while the live switches are off ───────────────────────────────────────────────────────
select is((public.reactivation_tick() ->> 'off'), 'true', 'd1 reactivation_live off: the tick does nothing');
select is((select count(*)::int from public.sms_outbox), 0, 'd2 no text queued');
update public.recovery_config set reactivation_live = true;
update public.reactivation_contacts set txt_next_at = now() - interval '1 minute' where status = 'queued' and txt_step = 0 and txt_started_at is null;  -- P1168: Day 0 goes the next morning; it's that morning now
select is((public.reactivation_tick() -> 'text' ->> 'queued')::int, 4, 'd3 with reactivation on, the 4 get their first text queued');
select is((select count(*)::int from public.sms_outbox where to_phone in ('+15127200001', '+15127200002')), 0, 'd4 never the two on our DNC');
select is((select count(*)::int from public.sms_outbox_claim(30)), 0, 'd5 sms_live off: nothing is handed to Twilio');
update public.recovery_config set reactivation_live = false;

-- ── e. scrub_required on (CC, with Brayden's yes): P952's path comes back without a rebuild ──────────────────────
update public.reactivation_settings set scrub_required = true;
select pg_temp.as_user('a1109000-0000-4000-8000-00000000000a');
create temp table p1109_l2 as select public.reactivation_create('Second pack', pg_temp.rows('512730000'), true) as r;
select pg_temp.as_owner();
select is((public.reactivation_start_list((select (r ->> 'list_id')::uuid from p1109_l2), 'a1109000-0000-4000-8000-00000000000a') ->> 'status'),
          'waiting_scrub', 'e1 the list waits for the scrub');
select is((select count(*)::int from public.reactivation_scrub_claim()), 1, 'e2 and the scrub claims it');
select is((public.reactivation_scrub_done((select (r ->> 'list_id')::uuid from p1109_l2), '[{"phone":"+15127300001","reason":"litigator"}]'::jsonb, 'stub') ->> 'removed')::int,
          1, 'e3 a flagged person comes off; the list starts');

select * from finish();
rollback;
