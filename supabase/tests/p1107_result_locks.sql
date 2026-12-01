-- p1107_result_locks — pgTAP checks for 290_p1107_result_locks.sql (Prompt 1107): the database refuses a lead
-- result from an agent unless it makes sense now. set_inbound_outcome and lead_mark_no_show raise 55000 for an
-- agent on a booked appointment whose time hasn't come, a final result (Sold / Not interested), an open no-show,
-- a lead our team is still calling, and Follow up -> Follow up. Admins are not limited.
-- RUN: node scripts/run-sql-tests.mjs supabase/tests/p1107_result_locks.sql
-- Local PGlite only; one transaction, rolled back. Never against live.
--
-- Cast: agent A (active), admin Z. Leads (last two characters of the id), all mortgage_protection and A's:
--   a1 booked, appointment tomorrow        b1 b2 booked, appointment started 5 / 45 minutes ago (the 30-minute gap)
--   c1 sold        c2 not interested       c3 an open no-show (no-show newer than the booking)
--   d1 d2 follow up                        e1 met (the call happened)      e2 new, no appointment

begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

-- ── seed (as the table owner) ───────────────────────────────────────────────
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated',
       'p1107_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'),
       jsonb_build_object('full_name', 'Test ' || u.n), now(), now()
  from (values
    ('f1107000-0000-4000-8000-00000000000a'::uuid, 'agent_a'),
    ('f1107000-0000-4000-8000-00000000000d'::uuid, 'admin_z')
  ) as u(id, n);
update public.profiles set is_active = true
 where id in ('f1107000-0000-4000-8000-00000000000a', 'f1107000-0000-4000-8000-00000000000d');
update public.profiles set role = 'admin' where id = 'f1107000-0000-4000-8000-00000000000d';

insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id,
                          inbound_stage, outcome, outcome_reason, follow_up_at, va_outcome, created_at)
select ('c1107000-0000-4000-8000-0000000000' || l.k)::uuid, 'Lead ' || l.k, 'Lead ' || l.k, l.phone, 'TX',
       'mortgage_protection', 'meta', 'f1107000-0000-4000-8000-00000000000a',
       l.stage, l.outcome, l.reason, l.fu, l.va, now() - interval '3 days'
  from (values
    ('a1', '+15125511071', 'booked',     null,             null,            null::timestamptz,            null),
    ('b1', '+15125511072', 'booked',     null,             null,            null,                         null),
    ('b2', '+15125511073', 'booked',     null,             null,            null,                         null),
    ('c1', '+15125511074', 'sold',       'sold',           null,            null,                         null),
    ('c2', '+15125511075', 'lost',       'not_interested', 'Has a policy',  null,                         null),
    ('c3', '+15125511076', 'contacting', null,             null,            null,                         'not_reached'),
    ('d1', '+15125511077', 'follow_up',  'follow_up',      null,            now() + interval '2 days',    null),
    ('d2', '+15125511078', 'follow_up',  'follow_up',      null,            now() + interval '2 days',    null),
    ('e1', '+15125511079', 'met',        null,             null,            null,                         null),
    ('e2', '+15125511080', 'new',        null,             null,            null,                         null)
  ) as l(k, phone, stage, outcome, reason, fu, va);

-- The bookings: a1 tomorrow, b1/b2 started 5 / 45 minutes ago (enforce_agent_booking_gap wants 30 minutes apart), c3 booked two days ago and missed (no-show a day later).
insert into public.inbound_events (lead_id, agent_id, kind, state, at, created_at, label, detail, actor_name, actor_role)
select ('c1107000-0000-4000-8000-0000000000' || e.k)::uuid, 'f1107000-0000-4000-8000-00000000000a', e.kind, 'done',
       e.created, e.created, e.label, e.detail, 'Ohvara', 'system'
  from (values
    ('a1', 'booked',  now() - interval '1 hour', 'Booked',  jsonb_build_object('at', now() + interval '1 day')),
    ('b1', 'booked',  now() - interval '1 hour', 'Booked',  jsonb_build_object('at', now() - interval '5 minutes')),
    ('b2', 'booked',  now() - interval '1 hour', 'Booked',  jsonb_build_object('at', now() - interval '45 minutes')),
    ('c3', 'booked',  now() - interval '2 days', 'Booked',  jsonb_build_object('at', now() - interval '2 days')),
    ('c3', 'no_show', now() - interval '1 day',  'No-show', jsonb_build_object('summary', 'They missed the appointment.'))
  ) as e(k, kind, created, label, detail);

-- ── a. The helpers are internal ─────────────────────────────────────────────
select ok(not has_function_privilege('authenticated', 'public.lead_appt_at(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.lead_appt_at(uuid)', 'execute'),
          'a1 lead_appt_at is closed to authenticated and anon');
select ok(not has_function_privilege('authenticated', 'public.lead_result_block(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.lead_result_block(uuid)', 'execute'),
          'a2 lead_result_block is closed to authenticated and anon');
select ok(not has_function_privilege('authenticated', 'public.lead_result_refusal(text)', 'execute')
          and not has_function_privilege('anon', 'public.lead_result_refusal(text)', 'execute'),
          'a3 lead_result_refusal is closed to authenticated and anon');
select is(public.lead_result_block('c1107000-0000-4000-8000-0000000000c3'), 'no_show', 'a4 the seeded no-show reads as open');

-- ── b. As agent A ───────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"f1107000-0000-4000-8000-00000000000a","role":"authenticated"}', true),
       set_config('role', 'authenticated', true);

-- Booked, appointment tomorrow: nothing yet.
select throws_ok($$ select public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000a1', 'sold') $$,
                 '55000', 'Results open at the appointment time', 'b1 Sold before the appointment is refused');
select throws_ok($$ select public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000a1', 'follow_up', null, now() + interval '3 days') $$,
                 '55000', 'Results open at the appointment time', 'b2 Follow up before the appointment is refused');
select throws_ok($$ select public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000a1', 'not_interested', null, null, 'No') $$,
                 '55000', 'Results open at the appointment time', 'b3 Not interested before the appointment is refused');
select throws_ok($$ select public.lead_mark_no_show('c1107000-0000-4000-8000-0000000000a1') $$,
                 '55000', 'Results open at the appointment time', 'b4 No show before the appointment is refused');

-- Booked, appointment started.
select is(public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000b1', 'sold'), 'sold', 'b5 Sold once the appointment started works');
select is(public.lead_mark_no_show('c1107000-0000-4000-8000-0000000000b2') ->> 'recorded', 'true', 'b6 No show once the appointment started is recorded');

-- Final results.
select throws_ok($$ select public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000c1', 'not_interested', null, null, 'Changed') $$,
                 '55000', 'This lead''s result is final. Sold and Not interested can''t be changed', 'b7 Sold -> Not interested is refused');
select throws_ok($$ select public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000c1', 'follow_up', null, now() + interval '3 days') $$,
                 '55000', null, 'b8 Sold -> Follow up is refused');
select throws_ok($$ select public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000c2', 'follow_up', null, now() + interval '3 days') $$,
                 '55000', 'This lead''s result is final. Sold and Not interested can''t be changed', 'b9 Not interested -> Follow up is refused');
select throws_ok($$ select public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000c2', 'sold') $$,
                 '55000', null, 'b10 Not interested -> Sold is refused');

-- An open no-show is Ohvara's to rebook.
select throws_ok($$ select public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000c3', 'sold') $$,
                 '55000', 'Ohvara is rebooking this no-show. It goes back to Booked when they pick a new time', 'b11 Sold on an open no-show is refused');
select throws_ok($$ select public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000c3', 'follow_up', null, now() + interval '3 days') $$,
                 '55000', null, 'b12 Follow up on an open no-show is refused');

-- Follow up changes only to Sold or Not interested.
select throws_ok($$ select public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000d1', 'follow_up', null, now() + interval '5 days') $$,
                 '55000', 'It''s already a follow up. Mark it Sold or Not interested', 'b13 Follow up -> Follow up is refused');
select is(public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000d1', 'sold'), 'sold', 'b14 Follow up -> Sold works');
select is(public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000d2', 'not_interested', null, null, 'Went elsewhere'), 'lost',
          'b15 Follow up -> Not interested works');

-- A taken call is open; a lead the team is still calling is not.
select is(public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000e1', 'follow_up', null, now() + interval '3 days'), 'follow_up',
          'b16 Follow up on a met lead works');
select throws_ok($$ select public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000e2', 'sold') $$,
                 '55000', 'Our team is still working this lead', 'b17 Sold on a new lead with no appointment is refused');

-- No way around it with a direct update.
select throws_ok($$ update public.leads set outcome = 'sold' where id = 'c1107000-0000-4000-8000-0000000000e2' $$,
                 '42501', 'Only the lead status can be changed', 'b18 a direct update of outcome is refused (leads_agent_status_only)');
reset role;

-- ── c. What the refusals left alone, and what went through ──────────────────
select is((select string_agg(right(id::text, 2) || ':' || coalesce(outcome, '-') || ':' || inbound_stage, ',' order by id)
             from public.leads where id::text like 'c1107000-%'),
          'a1:-:booked,b1:sold:sold,b2:-:contacting,c1:sold:sold,c2:not_interested:lost,c3:-:contacting,d1:sold:sold,d2:not_interested:lost,e1:follow_up:follow_up,e2:-:new',
          'c1 only the allowed calls changed a lead');
select is((select count(*) from public.inbound_events where kind = 'outcome'
             and lead_id in ('c1107000-0000-4000-8000-0000000000a1', 'c1107000-0000-4000-8000-0000000000c1',
                             'c1107000-0000-4000-8000-0000000000c2', 'c1107000-0000-4000-8000-0000000000c3',
                             'c1107000-0000-4000-8000-0000000000e2')), 0::bigint,
          'c2 and no refused call logged an outcome');
select is((select count(*) from public.inbound_events where kind = 'no_show' and lead_id = 'c1107000-0000-4000-8000-0000000000a1'), 0::bigint,
          'c3 the refused no-show wrote no row');

-- ── d. The admin is not limited ─────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"f1107000-0000-4000-8000-00000000000d","role":"authenticated"}', true),
       set_config('role', 'authenticated', true);
select is(public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000c1', 'not_interested', null, null, 'Admin correction'), 'lost',
          'd1 an admin changes a sold lead''s result');
select is(public.set_inbound_outcome('c1107000-0000-4000-8000-0000000000a1', 'follow_up', null, now() + interval '3 days'), 'follow_up',
          'd2 and sets one before the appointment');
reset role;
select is((select outcome || ':' || inbound_stage from public.leads where id = 'c1107000-0000-4000-8000-0000000000c1'), 'not_interested:lost',
          'd3 the admin''s correction landed');

select * from finish();
rollback;
