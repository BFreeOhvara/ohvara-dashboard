-- p1190_call_bridge — pgTAP checks for 354_p1190_call_bridge.sql: every way a bridged Call ends closes the row once;
-- the lead not answering is an automatic No answer that runs the lead's No answer flow (a hot lead gets P1186's
-- "Is now a bad time?" text), a talked call records its length and waits for the pop-up's result, a call that never
-- reached the lead marks nothing; Undo, the pending pop-up, Activity, and only the call's agent can touch it.
--
-- RUN: `npm run test:sql -- supabase/tests/p1190_call_bridge.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1190000-0000-4000-8000-00000000000a'::uuid, 'p1190_a@example.invalid', 'Ana Agent'),
               ('a1190000-0000-4000-8000-00000000000b'::uuid, 'p1190_b@example.invalid', 'Bo Other')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false where id::text like 'a1190000-%';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
-- A call row of Ana's about lead l, at status st (connected_at when live).
create function pg_temp.call(k int, l uuid, st text) returns uuid language plpgsql as $$
declare id_ uuid := ('a1190000-0000-4000-8000-0000000000d' || k)::uuid;
begin
  insert into public.deedstone_calls (id, agent_id, lead_id, from_number, agent_phone, client_phone, client_name, state, status, connected_at, created_at)
  values (id_, 'a1190000-0000-4000-8000-00000000000a', l, '+14695550100', '+14695550199', '+1214555720' || k, 'Sam Hot', 'TX', st,
          case when st = 'live' then now() - interval '185 seconds' end, now() - interval '4 minutes');
  return id_;
end $$;

select pg_temp.as_owner();
update public.sms_engine_settings set daily_cap = 1000, send_start = '00:00', send_end = '23:59:59';
insert into public.state_call_rules (state, tz, call_start, call_end) values ('TX', array['America/Chicago'], '00:00', '23:59:59')
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = null, sun_end = null;
insert into public.reactivation_lists (id, agent_id, name, price_cents_each, attest_text, attest_version, attested_at, status) values
  ('a1190000-0000-4000-8000-0000000000e1', 'a1190000-0000-4000-8000-00000000000a', 'Ana list', 100, 'ok to text', 'v1', now(), 'working');
-- Lead f1: a hot lead (replied to the texts). Lead f2: a plain lead of Ana's.
insert into public.reactivation_contacts (id, list_id, agent_id, phone, state, first_name, status, txt_state, txt_step, txt_started_at,
                                          hot_at, replied_at, link_due_at)
values ('a1190000-0000-4000-8000-0000000000c1', 'a1190000-0000-4000-8000-0000000000e1', 'a1190000-0000-4000-8000-00000000000a',
        '+12145557201', 'TX', 'Sam', 'hot', 'replied', 2, now() - interval '3 days', now() - interval '5 minutes', now() - interval '5 minutes',
        now() + interval '10 minutes');
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id, created_at, reactivation_id, reactivated_at) values
  ('a1190000-0000-4000-8000-0000000000f1', 'Sam Hot', 'Sam Hot', '+12145557201', 'TX', 'mortgage_protection', 'google',
   'a1190000-0000-4000-8000-00000000000a', now(), 'a1190000-0000-4000-8000-0000000000c1', now());
update public.reactivation_contacts set lead_id = 'a1190000-0000-4000-8000-0000000000f1' where id = 'a1190000-0000-4000-8000-0000000000c1';
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id, created_at) values
  ('a1190000-0000-4000-8000-0000000000f2', 'Pat Plain', 'Pat Plain', '+12145557202', 'TX', 'mortgage_protection', 'google',
   'a1190000-0000-4000-8000-00000000000a', now());

select pg_temp.call(1, 'a1190000-0000-4000-8000-0000000000f1', 'calling_client');   -- hot, rings out
select pg_temp.call(2, 'a1190000-0000-4000-8000-0000000000f2', 'calling_client');   -- plain, busy
select pg_temp.call(3, 'a1190000-0000-4000-8000-0000000000f2', 'live');             -- talked ~3 min
select pg_temp.call(4, 'a1190000-0000-4000-8000-0000000000f2', 'agent_on');         -- didn't press 1
select pg_temp.call(5, 'a1190000-0000-4000-8000-0000000000f2', 'calling_client');   -- agent hung up while it rang

-- ── a. the lead didn't answer: No answer, automatically ────────────────────────────────────────────────────────────
create temp table f1 as select public.deedstone_call_finish('a1190000-0000-4000-8000-0000000000d1', 'client_no_answer') j;
select is((select j ->> 'outcome' from f1), 'no_answer', 'a1 a hot lead that rang out is No answer');
select is((select j ->> 'flow' from f1), 'hot', 'a2 its No answer flow is P1186''s');
select is((select outcome || '/' || outcome_auto || '/' || outcome_flow || '/' || status from public.deedstone_calls where id = 'a1190000-0000-4000-8000-0000000000d1'),
  'no_answer/true/hot/ended', 'a3 the call row: no_answer, automatic, hot, ended');
select is((select count(*)::int from public.sms_outbox where contact_id = 'a1190000-0000-4000-8000-0000000000c1' and purpose = 'rx_missed'), 1,
  'a4 one "Is now a bad time?" text queued');
select ok((select texted from public.deedstone_calls where id = 'a1190000-0000-4000-8000-0000000000d1'), 'a5 the call says texted them');
select isnt((select status from public.reactivation_contacts where id = 'a1190000-0000-4000-8000-0000000000c1'), 'hot', 'a6 the lead leaves Hot leads');
select is((select label from public.inbound_events where lead_id = 'a1190000-0000-4000-8000-0000000000f1' and kind = 'agent_call'),
  'Called · no answer · texted them', 'a7 on the lead''s timeline');
select is(current_setting('request.jwt.claims', true), '', 'a8 the caller''s claims are put back');

create temp table f2 as select public.deedstone_call_finish('a1190000-0000-4000-8000-0000000000d2', 'client_busy') j;
select is((select (j ->> 'outcome') || '/' || (j ->> 'flow') from f2), 'no_answer/logged', 'a9 a busy plain lead: No answer, logged');
select is((select count(*)::int from public.inbound_events where lead_id = 'a1190000-0000-4000-8000-0000000000f2' and kind = 'agent_call' and label = 'Called · no answer'), 1,
  'a10 logged on the timeline, no text');
select is((select (public.deedstone_call_finish('a1190000-0000-4000-8000-0000000000d2', 'client_no_answer') ->> 'already')), 'true', 'a11 a second ending changes nothing');

-- ── b. a talked call: its length, and the pop-up gives the result ──────────────────────────────────────────────────
create temp table f3 as select public.deedstone_call_finish('a1190000-0000-4000-8000-0000000000d3', 'done') j;
select ok((select (j ->> 'connected')::boolean from f3), 'b1 connected');
select ok((select talk_secs between 180 and 200 from public.deedstone_calls where id = 'a1190000-0000-4000-8000-0000000000d3'), 'b2 talk_secs ~3 min');
select is((select outcome from public.deedstone_calls where id = 'a1190000-0000-4000-8000-0000000000d3'), null, 'b3 nothing marked yet');
select is((select label from public.inbound_events where lead_id = 'a1190000-0000-4000-8000-0000000000f2' and kind = 'agent_call' and detail ->> 'call_id' = 'a1190000-0000-4000-8000-0000000000d3'),
  'Called · 3 min', 'b4 "Called · 3 min" on the timeline');

-- ── c. never reached the lead: nothing marked ──────────────────────────────────────────────────────────────────────
select public.deedstone_call_finish('a1190000-0000-4000-8000-0000000000d4', 'agent_cancelled');
select is((select coalesce(outcome, '-') || '/' || end_reason from public.deedstone_calls where id = 'a1190000-0000-4000-8000-0000000000d4'),
  '-/agent_cancelled', 'c1 didn''t press 1: ended, nothing marked');
select public.deedstone_call_finish('a1190000-0000-4000-8000-0000000000d5', 'done');
select is((select coalesce(outcome, '-') || '/' || end_reason from public.deedstone_calls where id = 'a1190000-0000-4000-8000-0000000000d5'),
  '-/agent_hung_up', 'c2 hung up while it rang: ended, nothing marked');

-- ── d. the agent's side ────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1190000-0000-4000-8000-00000000000a');
select is((public.my_pending_call() ->> 'call_id'), 'a1190000-0000-4000-8000-0000000000d3', 'd1 the talked call is pending a result');
select is((public.my_call_outcome('a1190000-0000-4000-8000-0000000000d3', 'follow_up') ->> 'outcome'), 'follow_up', 'd2 the pop-up''s result is saved');
select is(public.my_pending_call(), null, 'd3 nothing pending after');
select throws_ok($$ select public.my_call_outcome('a1190000-0000-4000-8000-0000000000d3', 'maybe') $$, '22023', null, 'd4 only known results');
select ok((public.my_call_undo('a1190000-0000-4000-8000-0000000000d1') ->> 'ok')::boolean, 'd5 Undo the automatic No answer');
select pg_temp.as_owner();
select is((select status from public.reactivation_contacts where id = 'a1190000-0000-4000-8000-0000000000c1'), 'hot', 'd6 the lead is back in Hot leads');
select is((select coalesce(outcome, '-') from public.deedstone_calls where id = 'a1190000-0000-4000-8000-0000000000d1'), '-', 'd7 the call has no result again');
select is((select count(*)::int from public.sms_outbox where contact_id = 'a1190000-0000-4000-8000-0000000000c1' and purpose = 'rx_missed' and status = 'queued'), 0,
  'd8 the text that hadn''t gone is cancelled');

-- ── e. Activity ────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1190000-0000-4000-8000-00000000000a');
select is((select count(*)::int from public.agent_activity_feed(now() - interval '1 day', now() + interval '1 minute', 'a1190000-0000-4000-8000-00000000000a'::uuid, 300)
            where kind = 'agent_call'), 2, 'e1 the talked call and the busy one are in Activity (not the ones never dialed)');

-- ── f. locked doors ────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1190000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.my_call_outcome('a1190000-0000-4000-8000-0000000000d2', 'sold') $$, '42501', null, 'f1 another agent can''t mark Ana''s call');
select throws_ok($$ select public.deedstone_call_finish('a1190000-0000-4000-8000-0000000000d2', 'done') $$, '42501', null, 'f2 agents can''t run finish');
select pg_temp.as_owner();
select ok(not has_function_privilege('anon', 'public.my_pending_call()', 'execute')
          and not has_function_privilege('anon', 'public.deedstone_call_no_answer(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.deedstone_call_no_answer(uuid)', 'execute'), 'f3 signed-out callers and agents can''t run the server-only functions');

select * from finish();
rollback;
