-- p1118_agent_actions — pgTAP checks for 297_p1118_agent_actions.sql (Prompt 1118): the agent buttons that said
-- "starts soon" on real data. Block a day (slots skip it, a clash moves), can't make it (the time frees, an apology
-- text step and a VA rebook call are planned, the AI booking stops counting), book a Follow-up lead and a client
-- call, undo a no-show (only while no text went out), call back, client note, profile, cancel and keep the plan.
-- RUN: node scripts/run-sql-tests.mjs supabase/tests/p1118_agent_actions.sql
-- Local PGlite only; one transaction, rolled back. Never against live.
--
-- Cast: agent A (Chicago, open every day 00:00-24:00), agent B, admin Z. A's leads (last two characters):
--   a1 booked tomorrow   a2 booked tomorrow by the AI caller (ai_calls.booked_for)   a3 booked in 3 days
--   b1 booked, started 5 min ago, marked no-show just now   b2 booked 2 days ago, no-show 1 day ago
--   d1 follow up   c1 sold.   B's lead: x1 booked tomorrow.   A's client policy P1.

begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', 'p1118_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'),
       jsonb_build_object('full_name', 'Test ' || u.n), now(), now()
  from (values ('f1118000-0000-4000-8000-00000000000a'::uuid, 'agent_a'),
               ('f1118000-0000-4000-8000-00000000000b'::uuid, 'agent_b'),
               ('f1118000-0000-4000-8000-00000000000d'::uuid, 'admin_z')) as u(id, n);
update public.profiles set is_active = true, timezone = 'America/Chicago'
 where id in ('f1118000-0000-4000-8000-00000000000a', 'f1118000-0000-4000-8000-00000000000b', 'f1118000-0000-4000-8000-00000000000d');
update public.profiles set role = 'admin' where id = 'f1118000-0000-4000-8000-00000000000d';
insert into public.agent_working_hours (agent_id, weekday, start_time, end_time)
select 'f1118000-0000-4000-8000-00000000000a', d, '00:00', '24:00' from generate_series(1, 7) d;

insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id, inbound_stage, outcome, va_outcome, follow_up_at, created_at)
select ('c1118000-0000-4000-8000-0000000000' || l.k)::uuid, 'Lead ' || l.k, 'Lead ' || l.k, l.phone, 'TX', 'mortgage_protection', 'meta',
       l.agent::uuid, l.stage, l.outcome, l.va, l.fu, now() - interval '3 days'
  from (values
    ('a1', '+15125511181', 'f1118000-0000-4000-8000-00000000000a', 'booked',    null,        'booked', null::timestamptz),
    ('a2', '+15125511182', 'f1118000-0000-4000-8000-00000000000a', 'booked',    null,        'booked', null),
    ('a3', '+15125511183', 'f1118000-0000-4000-8000-00000000000a', 'booked',    null,        'booked', null),
    ('b1', '+15125511184', 'f1118000-0000-4000-8000-00000000000a', 'booked',    null,        'booked', null),
    ('b2', '+15125511185', 'f1118000-0000-4000-8000-00000000000a', 'contacting', null,       'not_reached', null),
    ('d1', '+15125511186', 'f1118000-0000-4000-8000-00000000000a', 'follow_up', 'follow_up', null,     now() + interval '2 days'),
    ('c1', '+15125511187', 'f1118000-0000-4000-8000-00000000000a', 'sold',      'sold',      null,     null),
    ('e1', '+15125511188', 'f1118000-0000-4000-8000-00000000000b', 'booked',    null,        'booked', null)
  ) as l(k, phone, agent, stage, outcome, va, fu);

insert into public.inbound_events (lead_id, agent_id, kind, state, at, created_at, label, detail, actor_name, actor_role)
select ('c1118000-0000-4000-8000-0000000000' || e.k)::uuid, e.agent::uuid, e.kind, 'done', e.created, e.created, e.label, e.detail, 'Ohvara', 'system'
  from (values
    ('a1', 'f1118000-0000-4000-8000-00000000000a', 'booked', now() - interval '1 hour', 'Booked', jsonb_build_object('at', date_trunc('hour', now()) + interval '1 day')),
    ('a3', 'f1118000-0000-4000-8000-00000000000a', 'booked', now() - interval '1 hour', 'Booked', jsonb_build_object('at', date_trunc('hour', now()) + interval '3 days')),
    ('b1', 'f1118000-0000-4000-8000-00000000000a', 'booked', now() - interval '2 hours', 'Booked', jsonb_build_object('at', now() - interval '5 minutes')),
    ('b2', 'f1118000-0000-4000-8000-00000000000a', 'booked', now() - interval '2 days', 'Booked', jsonb_build_object('at', now() - interval '2 days')),
    ('b2', 'f1118000-0000-4000-8000-00000000000a', 'no_show', now() - interval '1 day', 'No-show', '{}'::jsonb),
    ('e1', 'f1118000-0000-4000-8000-00000000000b', 'booked', now() - interval '1 hour', 'Booked', jsonb_build_object('at', date_trunc('hour', now()) + interval '1 day'))
  ) as e(k, agent, kind, created, label, detail);
-- a2: booked by the AI caller (ai_caller_book writes both the call's booked_for and a booked row).
insert into public.ai_calls (lead_id, agent_id, status, booked_for, lead_in_at)
values ('c1118000-0000-4000-8000-0000000000a2', 'f1118000-0000-4000-8000-00000000000a', 'done', date_trunc('hour', now()) + interval '1 day 2 hours', now() - interval '1 hour');
insert into public.inbound_events (lead_id, agent_id, kind, state, at, label, detail, actor_name, actor_role)
values ('c1118000-0000-4000-8000-0000000000a2', 'f1118000-0000-4000-8000-00000000000a', 'booked', 'done', now(), 'Booked',
        jsonb_build_object('at', date_trunc('hour', now()) + interval '1 day 2 hours'), 'Our team', 'team');

insert into public.policies (id, agent_id, client_first_name, client_last_name, status, fulfillment_assigned, replaced_old_policy)
values ('e1118000-0000-4000-8000-0000000000f1'::uuid, 'f1118000-0000-4000-8000-00000000000a', 'Cora', 'Client', 'In Effect', false, false);

-- ── a. Doors ────────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'public.agent_cant_make_it(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.agent_cant_make_it(uuid)', 'execute'), 'a1 agent_cant_make_it: signed-in only');
select ok(not has_function_privilege('authenticated', 'public.p1118_free_appointment(uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.p1118_free_appointment(uuid, text)', 'execute'), 'a2 the free helper is internal');
select ok(not has_function_privilege('anon', 'public.billing_cancel_plan(text)', 'execute'), 'a3 billing_cancel_plan closed to anon');
select ok(not has_function_privilege('anon', 'public.save_my_profile(jsonb)', 'execute'), 'a4 save_my_profile closed to anon');
select ok((select relrowsecurity from pg_class where oid = 'public.agent_blocked_days'::regclass), 'a5 agent_blocked_days has RLS on');

-- ── b. As agent A ───────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"f1118000-0000-4000-8000-00000000000a","role":"authenticated"}', true),
       set_config('role', 'authenticated', true);

-- Can't make it.
select is(public.agent_cant_make_it('c1118000-0000-4000-8000-0000000000a1') ->> 'lead', 'c1118000-0000-4000-8000-0000000000a1', 'b1 can''t make it works on a booked lead');
reset role;
select is(public.lead_appt_at('c1118000-0000-4000-8000-0000000000a1'), null, 'b2 the appointment is gone');
select set_config('role', 'authenticated', true);
select is((select inbound_stage from public.leads where id = 'c1118000-0000-4000-8000-0000000000a1'), 'contacting', 'b3 the lead goes back to our team');
select is((select count(*)::int from public.inbound_events where lead_id = 'c1118000-0000-4000-8000-0000000000a1'
            and detail ->> 'step' = 'cant_make_it' and state = 'scheduled'), 1, 'b4 the apology text is planned');
select is((select count(*)::int from public.inbound_events where lead_id = 'c1118000-0000-4000-8000-0000000000a1'
            and detail ->> 'va_step' = 'rebook_freed' and state = 'scheduled'), 1, 'b5 a VA rebook call is planned');
select throws_ok($$ select public.agent_cant_make_it('c1118000-0000-4000-8000-0000000000a1') $$, '55000', null, 'b6 twice: nothing left to move');
select throws_ok($$ select public.agent_cant_make_it('c1118000-0000-4000-8000-0000000000e1') $$, '42501', null, 'b7 another agent''s lead is refused');
select throws_ok($$ select public.agent_cant_make_it('c1118000-0000-4000-8000-0000000000c1') $$, '55000', null, 'b8 a sold lead is refused');

-- The AI caller's booking frees too.
reset role;
select ok(exists (select 1 from public.agent_booked_times('f1118000-0000-4000-8000-00000000000a') t where t.lead_id = 'c1118000-0000-4000-8000-0000000000a2'), 'b9 the AI booking counts as busy');
select set_config('role', 'authenticated', true);
select lives_ok($$ select public.agent_cant_make_it('c1118000-0000-4000-8000-0000000000a2') $$, 'b10 can''t make it on the AI booking');
reset role;
select ok(not exists (select 1 from public.agent_booked_times('f1118000-0000-4000-8000-00000000000a') t where t.lead_id = 'c1118000-0000-4000-8000-0000000000a2'), 'b11 the AI booking no longer counts');
select set_config('role', 'authenticated', true);

-- Block a day: a3's day, moving a3.
select is((public.agent_block_day(((date_trunc('hour', now()) + interval '3 days') at time zone 'America/Chicago')::date,
                                  array['c1118000-0000-4000-8000-0000000000a3']::uuid[]) ->> 'moved')::int, 1, 'b12 block a day and move its appointment');
reset role;
select ok(not public.agent_in_working_hours('f1118000-0000-4000-8000-00000000000a', date_trunc('hour', now()) + interval '3 days'), 'b13 the blocked day is outside hours');
select set_config('role', 'authenticated', true);
reset role;
select ok(public.agent_in_working_hours('f1118000-0000-4000-8000-00000000000a', date_trunc('hour', now()) + interval '5 days'), 'b14 another day is inside hours');
select set_config('role', 'authenticated', true);
reset role;
select is((select count(*)::int from public.agents_slots_in_hours('f1118000-0000-4000-8000-00000000000a', array[date_trunc('hour', now()) + interval '3 days'])), 0, 'b15 slot finder skips the blocked day');
select set_config('role', 'authenticated', true);
select is((select count(*)::int from public.agent_blocked_days), 1, 'b16 the agent reads their blocked day');
select throws_ok($$ select public.agent_block_day(current_date - 2) $$, '22023', null, 'b17 a past day is refused');
select lives_ok($$ select public.agent_unblock_day(((date_trunc('hour', now()) + interval '3 days') at time zone 'America/Chicago')::date) $$, 'b18 unblock');
reset role;
select ok(public.agent_in_working_hours('f1118000-0000-4000-8000-00000000000a', date_trunc('hour', now()) + interval '3 days'), 'b19 the day is open again');
select set_config('role', 'authenticated', true);

-- Undo a no-show: b1 marked now, b2 a day ago.
select is(public.lead_mark_no_show('c1118000-0000-4000-8000-0000000000b1') ->> 'recorded', 'true', 'b20 no-show recorded');
select is(public.lead_undo_no_show('c1118000-0000-4000-8000-0000000000b1') ->> 'undone', 'true', 'b21 undo right after works');
select is((select inbound_stage from public.leads where id = 'c1118000-0000-4000-8000-0000000000b1'), 'booked', 'b22 the lead is booked again');
select is((select count(*)::int from public.inbound_events where lead_id = 'c1118000-0000-4000-8000-0000000000b1'
            and state = 'scheduled' and detail ->> 'va_step' = 'rebook'), 0, 'b23 the VA rebook call is cancelled');
select throws_ok($$ select public.lead_undo_no_show('c1118000-0000-4000-8000-0000000000b2') $$, '55000', null, 'b24 a day-old no-show can''t be undone');

-- Book a Follow-up lead; a non-follow-up is refused.
select is((public.agent_book_lead('c1118000-0000-4000-8000-0000000000d1', date_trunc('hour', now()) + interval '5 days') ->> 'lead'), 'c1118000-0000-4000-8000-0000000000d1', 'b25 book a Follow up lead');
select is((select inbound_stage from public.leads where id = 'c1118000-0000-4000-8000-0000000000d1'), 'booked', 'b26 it is booked');
select throws_ok($$ select public.agent_book_lead('c1118000-0000-4000-8000-0000000000c1', date_trunc('hour', now()) + interval '6 days') $$, '55000', null, 'b27 a sold lead isn''t booked here');

-- Client call, note; call back.
select lives_ok($$ select public.agent_book_client_call('e1118000-0000-4000-8000-0000000000f1'::uuid, date_trunc('hour', now()) + interval '6 days 3 hours') $$, 'b28 book a client check-in call');
select throws_ok($$ select public.agent_book_client_call('e1118000-0000-4000-8000-0000000000f1'::uuid, date_trunc('hour', now()) + interval '6 days 3 hours 10 minutes') $$, '22023', null, 'b29 within 30 minutes is refused');
select lives_ok($$ select public.agent_add_client_note('e1118000-0000-4000-8000-0000000000f1'::uuid, 'Prefers mornings') $$, 'b30 client note');
select is((public.lead_call_back('c1118000-0000-4000-8000-0000000000b1') ->> 'called'), 'true', 'b31 call back');

-- Profile.
select is((public.save_my_profile('{"full_name":"Ann Agent","phone":"(512) 555-0199","carriers":["Mutual of Omaha","Aflac","Aflac"]}') ->> 'phone'), '+15125550199', 'b32 profile saves, phone formatted');
select is(public.my_agent_settings() -> 'carriers', '["Aflac", "Mutual of Omaha"]'::jsonb, 'b33 carriers saved once each, read back in settings');
select throws_ok($$ select public.save_my_profile('{"role":"admin"}') $$, '22023', null, 'b34 other fields are refused');

-- ── c. Billing: cancel and keep (as the owner seed, then as agent A) ─────────
reset role;
insert into public.agent_billing_plans (agent_id, picked, signed_up_at) values ('f1118000-0000-4000-8000-00000000000a', array['leads', 'servicing'], now())
on conflict (agent_id) do update set picked = excluded.picked, signed_up_at = excluded.signed_up_at;
select set_config('request.jwt.claims', '{"sub":"f1118000-0000-4000-8000-00000000000a","role":"authenticated"}', true),
       set_config('role', 'authenticated', true);
select lives_ok($$ select public.billing_cancel_plan('It costs too much') $$, 'c1 cancel');
reset role;
select is((select picked_next from public.agent_billing_plans where agent_id = 'f1118000-0000-4000-8000-00000000000a'), array['reactivation'], 'c2 only Reactivation stays after the bill date');
select set_config('role', 'authenticated', true);
select lives_ok($$ select public.billing_keep_plan() $$, 'c3 keep');
reset role;
select is((select picked_next from public.agent_billing_plans where agent_id = 'f1118000-0000-4000-8000-00000000000a'), null, 'c4 nothing ends any more');

select * from finish();
rollback;
