-- p1231_activity — pgTAP checks for 367_p1231_activity.sql: what gets recorded, in which words, and who may see it.
-- RUN: `npm run test:sql -- supabase/tests/p1231_activity.sql` (PGlite, in memory). Never against live.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1231000-0000-4000-8000-00000000000a'::uuid, 'p1231_a@example.invalid', 'Ana Agent'), ('a1231000-0000-4000-8000-00000000000b'::uuid, 'p1231_b@example.invalid', 'Lee Leader'),
               ('a1231000-0000-4000-8000-00000000000c'::uuid, 'p1231_c@example.invalid', 'Olly Other'), ('a1231000-0000-4000-8000-00000000000d'::uuid, 'p1231_d@example.invalid', 'Ada Admin'),
               ('a1231000-0000-4000-8000-00000000000e'::uuid, 'p1231_e@example.invalid', 'Vic Va'), ('a1231000-0000-4000-8000-00000000000f'::uuid, 'p1231_f@example.invalid', 'Una Upline')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, billing_exempt = true, timezone = 'America/Chicago' where id::text like 'a1231000-%';
update public.profiles set role = 'admin' where id::text like '%00d';
update public.profiles set role = 'fulfillment' where id::text like 'a1231000-%00e';
update public.profiles set upline_id = 'a1231000-0000-4000-8000-00000000000f' where id = 'a1231000-0000-4000-8000-00000000000a';
insert into public.agent_teams (id, name, leader_id, kind, active) values ('a1231000-0000-4000-8000-0000000000aa', 'P1231 team', 'a1231000-0000-4000-8000-00000000000b', 'house', true);
insert into public.agent_team_members (agent_id, team_id, how, joined_at) values
  ('a1231000-0000-4000-8000-00000000000a', 'a1231000-0000-4000-8000-0000000000aa', 'leader', now() - interval '90 days'),
  ('a1231000-0000-4000-8000-00000000000b', 'a1231000-0000-4000-8000-0000000000aa', 'leader', now() - interval '90 days') on conflict do nothing;

create function pg_temp.as_user(c text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', 'a1231000-0000-4000-8000-00000000000' || c, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create function pg_temp.words(p_group text default null) returns text language sql as $$
  select string_agg(r ->> 'who' || ': ' || (r ->> 'what'), ' | ' order by r ->> 'who', r ->> 'what') from jsonb_array_elements(public.activity_feed(p_group => p_group, p_limit => 100) -> 'rows') r $$;
create function pg_temp.kinds() returns text language sql as $$
  select string_agg(distinct r ->> 'kind', ',' order by r ->> 'kind') from jsonb_array_elements(public.activity_feed(p_limit => 100) -> 'rows') r $$;

select pg_temp.as_owner();
delete from public.activity_log;
-- ── an agent's own work ──
insert into public.leads (id, business_name, contact_name, phone, lead_type, assigned_rep_id) values
  ('a1231000-0000-4000-8000-0000000000b1', 'Dana Example', 'Dana Example', '+12145550101', 'mortgage_protection', 'a1231000-0000-4000-8000-00000000000a'),
  ('a1231000-0000-4000-8000-0000000000b2', 'Olly Lead', 'Olly Lead', '+12145550102', 'mortgage_protection', 'a1231000-0000-4000-8000-00000000000c');
delete from public.activity_log where kind <> 'lead_in';
insert into public.inbound_events (lead_id, agent_id, kind, state, at, label, detail, actor_id, actor_name, actor_role) values
  ('a1231000-0000-4000-8000-0000000000b1', 'a1231000-0000-4000-8000-00000000000a', 'outcome', 'done', now(), 'Sold', '{"outcome":"sold"}', 'a1231000-0000-4000-8000-00000000000a', 'Ana Agent', 'agent'),
  ('a1231000-0000-4000-8000-0000000000b1', 'a1231000-0000-4000-8000-00000000000a', 'note', 'done', now(), 'Note', '{"note":"SECRET WORDS"}', 'a1231000-0000-4000-8000-00000000000a', 'Ana Agent', 'agent'),
  ('a1231000-0000-4000-8000-0000000000b1', null, 'note', 'done', now(), 'Do not call: opted out of calls and texts', '{"do_not_call":true}', null, null, 'team'),
  ('a1231000-0000-4000-8000-0000000000b1', 'a1231000-0000-4000-8000-00000000000a', 'va_call', 'done', now(), 'Called', '{"result":"no_answer"}', null, 'Our team', 'team'),
  ('a1231000-0000-4000-8000-0000000000b1', 'a1231000-0000-4000-8000-00000000000a', 'text_sent', 'done', now(), 'Text', '{"step":"instant","twilio_sid":"SMx","body":"SECRET WORDS"}', null, 'Ohvara', 'system'),
  ('a1231000-0000-4000-8000-0000000000b1', 'a1231000-0000-4000-8000-00000000000a', 'text_sent', 'done', now(), 'Text', '{"step":"not_reached_1"}', null, 'Ohvara', 'system'),
  ('a1231000-0000-4000-8000-0000000000b1', 'a1231000-0000-4000-8000-00000000000a', 'follow_up', 'done', now(), 'VA calls again', '{}', null, 'Ohvara', 'system');
insert into public.deedstone_calls (id, agent_id, lead_id, from_number, agent_phone, client_phone, client_name, state, status, connected_at, ended_at, talk_secs, direction) values
  ('a1231000-0000-4000-8000-0000000000c1', 'a1231000-0000-4000-8000-00000000000a', 'a1231000-0000-4000-8000-0000000000b1', '+14695550100', '+14695550199', '+12145550101', 'Dana Example', 'TX', 'ended', now(), now(), 360, 'out');
update public.deedstone_calls set outcome = 'follow_up' where id = 'a1231000-0000-4000-8000-0000000000c1';
insert into public.dialer_sessions (id, agent_id, via, status, live_at, created_at) values
  ('a1231000-0000-4000-8000-0000000000d1', 'a1231000-0000-4000-8000-00000000000a', 'browser', 'live', now() - interval '72 minutes', now() - interval '73 minutes');
insert into public.dialer_sessions (id, agent_id, via, status, live_at, created_at, ended_at) values
  ('a1231000-0000-4000-8000-0000000000d2', 'a1231000-0000-4000-8000-00000000000a', 'browser', 'ended', now() - interval '2 minutes', now() - interval '3 minutes', now());
insert into public.reactivation_lists (id, agent_id, name, price_cents_each, attest_text, attest_version, attested_at, status, uploaded, callable, mode) values
  ('a1231000-0000-4000-8000-0000000000e1', 'a1231000-0000-4000-8000-00000000000a', 'Spring list', 100, 'ok', 'v1', now(), 'working', 431, 412, 'texts');
insert into public.reactivation_contacts (id, list_id, agent_id, first_name, last_name, phone, state) values
  ('a1231000-0000-4000-8000-0000000000f1', 'a1231000-0000-4000-8000-0000000000e1', 'a1231000-0000-4000-8000-00000000000a', 'Tom', 'Becker', '+12145550111', 'TX'),
  ('a1231000-0000-4000-8000-0000000000f2', 'a1231000-0000-4000-8000-0000000000e1', 'a1231000-0000-4000-8000-00000000000a', 'Tim', 'Burke', '+12145550112', 'TX');
insert into public.dialer_calls (session_id, agent_id, contact_id, list_id, phone, from_number, status, connected_at, answered_by) values
  ('a1231000-0000-4000-8000-0000000000d1', 'a1231000-0000-4000-8000-00000000000a', 'a1231000-0000-4000-8000-0000000000f1', 'a1231000-0000-4000-8000-0000000000e1', '+12145550111', '+14695550100', 'completed', now(), 'human'),
  ('a1231000-0000-4000-8000-0000000000d1', 'a1231000-0000-4000-8000-00000000000a', 'a1231000-0000-4000-8000-0000000000f2', 'a1231000-0000-4000-8000-0000000000e1', '+12145550112', '+14695550100', 'no_answer', null, null);
update public.dialer_sessions set status = 'ended', ended_at = now() where id = 'a1231000-0000-4000-8000-0000000000d1';
update public.reactivation_lists set started_at = now() where id = 'a1231000-0000-4000-8000-0000000000e1';
update public.reactivation_lists set status = 'paused' where id = 'a1231000-0000-4000-8000-0000000000e1';
update public.reactivation_lists set status = 'done', done_at = now() where id = 'a1231000-0000-4000-8000-0000000000e1';
insert into public.reactivation_replies (contact_id, list_id, agent_id, body, kind, twilio_sid, method) values ('a1231000-0000-4000-8000-0000000000f2', 'a1231000-0000-4000-8000-0000000000e1', 'a1231000-0000-4000-8000-00000000000a', 'SECRET WORDS', 'not_now', 'SMp1231', 'ai');
insert into public.agent_blocked_days (agent_id, day) values ('a1231000-0000-4000-8000-00000000000a', '2026-12-25');
delete from public.agent_blocked_days where agent_id = 'a1231000-0000-4000-8000-00000000000a';
insert into public.agent_billing_events (agent_id, kind, after) values
  ('a1231000-0000-4000-8000-00000000000a', 'charge_paid', '{"kind":"plan_month","cents":29900}'), ('a1231000-0000-4000-8000-00000000000a', 'charge_failed', '{"kind":"nightly","cents":5000,"failure":"card 4242 declined"}'),
  ('a1231000-0000-4000-8000-00000000000a', 'card', '{"label":"Visa 4242"}'), ('a1231000-0000-4000-8000-00000000000a', 'adjust', '{"cents":100}');

select is((select count(*) from public.activity_log where who || ' ' || what || ' ' || meta::text ~ 'SECRET WORDS|4242|29900|5000|Visa'), 0::bigint, 'no message words, card or amount is ever stored');

select pg_temp.as_user('a');
select is(pg_temp.words('calls'), 'Dana Example: Called · 6 min · Follow up | Dana Example: Our team called · No answer | Dialer: ', 'calls: the call with its result, the team''s call, one Dialer row (the empty session stays hidden)');
select is((select r -> 'meta' from jsonb_array_elements(public.activity_feed(p_group => 'calls') -> 'rows') r where r ->> 'kind' = 'dialer') - 'link',
  '{"calls":2,"connected":1,"sold":0,"follow":0,"booked":0,"secs":4320}'::jsonb, 'the Dialer row carries calls, connected, results and how long');
select is(pg_temp.words('leads'), 'Dana Example: Marked Do not call | Dana Example: New lead | Dana Example: Note added | Dana Example: Sold. Now a client | Fri, Dec 25: Blocked off | Fri, Dec 25: Opened again | Spring list: 431 leads uploaded, 19 removed', 'leads, in plain words, a note without its words');
select is(pg_temp.words('texts'), 'Dana Example: Welcome text sent | Spring list: Text campaign finished · 0 texted, 0 replied, 0 booked | Spring list: Text campaign paused | Spring list: Text campaign started · 412 leads | Tim Burke: Texted back. Not now', 'texts: only what really went out, the campaign start, pause and finish');
select is(pg_temp.words('billing'), 'Lead spend: Payment failed | Your plan: Renewed. Payment went through', 'billing: renewed and failed, never a card or a balance');
select is(public.activity_view() ->> 'scope', 'agent', 'an agent gets the agent view');
select is(public.activity_view() -> 'people', '[]'::jsonb, '... with nobody to pick');
select is(jsonb_array_length(public.activity_feed(p_who => 'a1231000-0000-4000-8000-00000000000c') -> 'rows'), 0, 'asking for somebody else gives nothing');
select throws_ok('select * from public.activity_log', '42501', null, 'the log itself can''t be read');
select throws_ok('select * from public.activity_mine(now() - interval ''1 day'', now())', '42501', null, 'nor the inner reader');
select throws_ok($$ select public.activity_add('sold', 'x', now(), 'a', 'b') $$, '42501', null, 'nor can the app write to it');

-- ── the team ──
select pg_temp.as_owner();
insert into public.agent_team_log (team_id, agent_id, what, by_id, detail) values
  ('a1231000-0000-4000-8000-0000000000aa', 'a1231000-0000-4000-8000-00000000000a', 'joined', null, '{}'), ('a1231000-0000-4000-8000-0000000000aa', 'a1231000-0000-4000-8000-00000000000a', 'left', 'a1231000-0000-4000-8000-00000000000b', '{}');
insert into public.team_wa_senders (team_id, sender_key, wa_name) values ('a1231000-0000-4000-8000-0000000000aa', 'wa1', 'Annie');
update public.team_wa_senders set agent_id = 'a1231000-0000-4000-8000-00000000000a', linked_by = 'a1231000-0000-4000-8000-00000000000b', linked_at = now() where sender_key = 'wa1';
insert into public.team_wins (id, team_id, source_msg_id, sender_key, sender_name, carrier, product, ap, posted_at) values ('a1231000-0000-4000-8000-000000000101', 'a1231000-0000-4000-8000-0000000000aa', 'm1#1', 'wa1', 'Annie', 'Americo', 'Term', 1284, now());
update public.team_wins set ap = 1300 where id = 'a1231000-0000-4000-8000-000000000101';
update public.team_wins set deleted_at = now(), deleted_by = 'a1231000-0000-4000-8000-00000000000b', deleted_why = 'leader' where id = 'a1231000-0000-4000-8000-000000000101';
insert into public.team_applications (id, team_id, first_name, last_name, email, phone, state, licensed, years) values ('a1231000-0000-4000-8000-000000000201', 'a1231000-0000-4000-8000-0000000000aa', 'Bianca', 'Flores', 'bf@example.invalid', '+12145550120', 'TX', false, 'new');
delete from public.activity_log where kind in ('tracker_added', 'tracker_step');
insert into public.team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage, note) values
  ('a1231000-0000-4000-8000-000000000201', null, 'Bianca', 'call', null, null, 'Booked a call for Wed, Dec 23 at 12:30 PM CT'),
  ('a1231000-0000-4000-8000-000000000201', null, 'Booked a call', 'stage', 'new', 'booked', null),
  ('a1231000-0000-4000-8000-000000000201', 'a1231000-0000-4000-8000-00000000000b', 'Lee Leader', 'call', null, null, 'Lee Leader took the call'),
  ('a1231000-0000-4000-8000-000000000201', 'a1231000-0000-4000-8000-00000000000b', 'Lee Leader', 'note', null, null, 'SECRET WORDS'),
  ('a1231000-0000-4000-8000-000000000201', 'a1231000-0000-4000-8000-00000000000b', 'Lee Leader', 'stage', 'new', 'not_fit', null),
  ('a1231000-0000-4000-8000-000000000201', 'a1231000-0000-4000-8000-00000000000b', 'Lee Leader', 'note', null, null, 'Withdrew their application');
insert into public.team_people (id, team_id, name, step) values ('a1231000-0000-4000-8000-000000000301', 'a1231000-0000-4000-8000-0000000000aa', 'Jasmine Whitmore', 'exam'), ('a1231000-0000-4000-8000-000000000302', 'a1231000-0000-4000-8000-0000000000aa', 'Curtis Yates', 'studying');
insert into public.team_people_log (person_id, by_id, by_name, kind, text, at) values
  ('a1231000-0000-4000-8000-000000000302', 'a1231000-0000-4000-8000-00000000000b', 'Lee Leader', 'step', 'Studying → Exam booked', now()),
  ('a1231000-0000-4000-8000-000000000302', 'a1231000-0000-4000-8000-00000000000b', 'Lee Leader', 'note', 'SECRET WORDS', now()),
  ('a1231000-0000-4000-8000-000000000302', 'a1231000-0000-4000-8000-00000000000b', 'Lee Leader', 'import', 'Updated from Eterna file', now() - interval '1 minute'),
  ('a1231000-0000-4000-8000-000000000301', 'a1231000-0000-4000-8000-00000000000b', 'Lee Leader', 'import', 'Updated from Eterna file', now() - interval '1 minute'),
  ('a1231000-0000-4000-8000-000000000301', 'a1231000-0000-4000-8000-00000000000b', 'Lee Leader (told Athena)', 'step', 'Exam booked → Passed', now()),
  ('a1231000-0000-4000-8000-000000000301', 'a1231000-0000-4000-8000-00000000000b', 'Lee Leader (told Athena)', 'note', 'SECRET WORDS', now());
insert into public.team_ai_asks (team_id, ask_key, for_id, person_id, ask, status, asked_on) values ('a1231000-0000-4000-8000-0000000000aa', 'k1', 'a1231000-0000-4000-8000-00000000000b', 'a1231000-0000-4000-8000-000000000301', '{}', 'open', current_date);
select is((select count(*) from public.activity_log where kind = 'athena'), 0::bigint, 'a question she asked is never logged');
insert into public.team_ai_actions (id, team_id, leader_id, ask_key, person_id, kind, status, payload, before, after) values
  ('a1231000-0000-4000-8000-000000000401', 'a1231000-0000-4000-8000-0000000000aa', 'a1231000-0000-4000-8000-00000000000b', 'k1', 'a1231000-0000-4000-8000-000000000301', 'change', 'done', '{}', '{}', public.team_ai_snap('a1231000-0000-4000-8000-000000000301')),
  ('a1231000-0000-4000-8000-000000000402', 'a1231000-0000-4000-8000-0000000000aa', 'a1231000-0000-4000-8000-00000000000b', null, 'a1231000-0000-4000-8000-000000000302', 'change', 'waiting', '{}', null, null);
update public.team_ai_asks set status = 'answered', said = 'She passed', said_by = 'a1231000-0000-4000-8000-00000000000b', said_at = now() where ask_key = 'k1';
insert into public.agent_billing_events (agent_id, kind, after) values ('a1231000-0000-4000-8000-00000000000b', 'plan_cancel', '{}');

select pg_temp.as_user('b');
select is(public.activity_view() ->> 'scope', 'leader', 'a Team Leader gets the leader view');
select is(public.activity_view() -> 'people' -> 0 ->> 'name', 'Ana Agent', '... with their team to pick from');
select is(pg_temp.words('team'), 'Ana Agent: Deal corrected on WhatsApp · now Americo, Term · $1,300 AP | Ana Agent: Deal posted on WhatsApp · Americo, Term · $1,284 AP | Ana Agent: Deal taken down · Americo, Term · $1,300 AP | Ana Agent: Joined the team | Ana Agent: Taken off the team | Ana Agent: WhatsApp name linked: Annie', 'team: deals posted, corrected, taken down, joined, left, linked');
select is(pg_temp.words('recruiting'), 'Bianca Flores: Applied | Bianca Flores: Booked a recruiting call for Wed, Dec 23 at 12:30 PM CT | Bianca Flores: Took the recruiting call | Bianca Flores: Withdrew | Curtis Yates: Studying → Exam booked | Eterna file: 2 updated', 'recruiting: no notes, nothing twice, one row for a file');
select is(pg_temp.words('athena'), 'Jasmine Whitmore: Exam booked → Passed, Note added', 'Athena: what she changed, never the words of a note');
select is((select r ->> 'said_name' || ' ' || (r -> 'meta' ->> 'said') || ' ' || (r ->> 'by_name') || ' ' || (r ? 'undo') from jsonb_array_elements(public.activity_feed(p_group => 'athena') -> 'rows') r), 'Lee Leader She passed Lee Leader true', '... for whom, what they answered, and Undo while nothing has changed since');
select is((select string_agg(distinct r ->> 'kind', ',' order by r ->> 'kind') from jsonb_array_elements(public.activity_feed(p_who => 'a1231000-0000-4000-8000-00000000000a') -> 'rows') r where r ->> 'by' = 'a1231000-0000-4000-8000-00000000000a'), 'dialer,sold', 'of a teammate''s work a leader sees Dialer sessions, bookings and sales only');
select is(pg_temp.words('billing'), 'Your plan: Canceled', 'a leader sees their own billing, never a teammate''s');
select is((select count(*) from jsonb_array_elements(public.activity_feed() -> 'rows') r where r ->> 'kind' = 'sold' and r ? 'lead'), 0::bigint, '... and gets no link into a teammate''s lead');

select pg_temp.as_owner();
update public.team_people set step = 'npn' where id = 'a1231000-0000-4000-8000-000000000301';
select pg_temp.as_user('b');
select is((select r ? 'undo' from jsonb_array_elements(public.activity_feed(p_group => 'athena') -> 'rows') r), false, 'Undo is gone once somebody changed them again');
select pg_temp.as_owner();
update public.team_ai_actions set status = 'undone', settled_at = now() where id = 'a1231000-0000-4000-8000-000000000401';
select is((select meta ->> 'undone' from public.activity_log where kind = 'athena'), 'true', 'an undone change says so, on the same row');
select public.activity_add('athena', 'ai:p1235', now(), 'Dana Example', 'Moved the appointment', p_agent => 'a1231000-0000-4000-8000-00000000000a', p_vis => 'agent');

select pg_temp.as_user('a');
select is(pg_temp.words('athena'), 'Dana Example: Moved the appointment', 'an agent sees what Athena did for them (P1235), not the Tracker''s');
select is(coalesce(pg_temp.words('team'), '') || coalesce(pg_temp.words('recruiting'), ''), '', 'an agent never sees team, recruiting or Tracker rows');
select pg_temp.as_user('b');
select is(pg_temp.words('athena'), 'Jasmine Whitmore: Exam booked → Passed, Note added', '... and their leader doesn''t see what she did for the agent');
select pg_temp.as_user('f');
select is(jsonb_array_length(public.activity_feed() -> 'rows'), 0, 'the person who brought them in sees nothing of theirs');
select is((select count(*) from public.agent_activity_feed(now() - interval '1 day', now() + interval '1 day')), 0::bigint, '... not in the older feed either');
select pg_temp.as_user('c');
select is(pg_temp.words(), 'Olly Lead: New lead', 'another agent sees only their own');
select pg_temp.as_user('e');
select is(jsonb_array_length(public.activity_feed() -> 'rows'), 0, 'a VA gets nothing');
select throws_ok('select public.activity_view()', '42501', null, '... and no page');
select pg_temp.as_user('d');
select is(public.activity_view() ->> 'scope', 'admin', 'an admin gets the admin view');
select ok(pg_temp.kinds() like '%admin%' or pg_temp.kinds() like '%applied%athena%deal%paid%pay_failed%sold%', 'an admin sees everyone, billing included');
select pg_temp.as_owner();
update public.profiles set is_test = true, billing_exempt = false where id = 'a1231000-0000-4000-8000-00000000000c';
select pg_temp.as_user('d');
select is((select count(*) from jsonb_array_elements(public.activity_feed(p_limit => 100) -> 'rows') r where r ->> 'who' = 'Olly Lead'), 0::bigint, 'hidden accounts stay hidden from the admin page');
select set_config('role', 'anon', true);
select throws_ok('select public.activity_feed()', '42501', null, 'signed out: nothing');

select pg_temp.as_owner();
select is((select string_agg(p.proname, ',') from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'activity\_%' or p.proname = 'agent_activity_feed')
  and (has_function_privilege('anon', p.oid, 'execute') or p.proconfig is null or (has_function_privilege('authenticated', p.oid, 'execute') and p.proname not in ('activity_feed', 'activity_roll', 'activity_day', 'activity_view', 'agent_activity_feed')))), null, 'locked doors: signed out runs none, signed in only the page''s four, every one with a fixed search path');

-- ── the action always goes through ──
select pg_temp.as_owner();
alter table public.activity_log rename to activity_log_x;
select lives_ok($$ insert into public.agent_blocked_days (agent_id, day) values ('a1231000-0000-4000-8000-00000000000a', '2026-12-26') $$, 'a broken Activity never stops the action it records');
alter table public.activity_log_x rename to activity_log;

-- ── history again: nothing twice ──
select is((select count(*) from public.activity_log where ref like 'inb:%'), (select count(*) from (select public.activity_backfill()) b, public.activity_log where ref like 'inb:%'), 'running the backfill again adds nothing twice');
select is((select (public.activity_backfill() ->> 'bad')::int), 0, 'every saved row can be read');

-- ── 10,000 rows: folds, pages with no gap or repeat, and quick ──
insert into public.activity_log (ref, at, kind, vis, agent_id, who, what)
select 'big:' || i, now() - (i || ' minutes')::interval * 6, case when i % 5 = 0 then 'booked' else 'text_auto' end, 'agent', 'a1231000-0000-4000-8000-00000000000a', 'Person ' || (i % 40), 'x' from generate_series(1, 10000) i;
analyze public.activity_log;
create temp table seen (id bigint, n int); grant all on seen to authenticated;
create temp table took (ms numeric); grant all on took to authenticated;
select pg_temp.as_user('a');
do $$
declare r jsonb; c jsonb; b timestamptz; bid bigint; t timestamptz; i int := 0;
begin
  loop
    t := clock_timestamp(); r := public.activity_feed(p_before => b, p_before_id => bid); insert into took values (extract(epoch from clock_timestamp() - t) * 1000);
    insert into seen select (x ->> 'id')::bigint, coalesce((x ->> 'n')::int, 1) from jsonb_array_elements(r -> 'rows') x;
    i := i + 1; exit when not (r ->> 'more')::boolean or i > 400;
    c := r -> 'rows' -> -1; b := (c ->> 'at')::timestamptz; bid := (c ->> 'id')::bigint;
  end loop;
end $$;
select is((select count(*) - count(distinct id) from seen), 0::bigint, 'scrolling to the end never repeats a row');
select is((select sum(n) from seen), (select sum(n::int) from (select jsonb_each_text(public.activity_day(d::date)) from generate_series((now() - interval '60 days')::date, (now() + interval '1 day')::date, '1 day') d) z(e), lateral (select (e).value) v(n)), '... and leaves none out: the folds add up to the day counts');
select ok((select max(ms) from took) < 1500, '10,000 rows: the slowest page is quick (' || (select round(max(ms)) || ' ms, middle ' || round(percentile_cont(0.5) within group (order by ms)::numeric) from took) || ' ms)');
select is((select jsonb_array_length(public.activity_roll((r ->> 'id')::bigint)) = least(200, (r ->> 'n')::int) from jsonb_array_elements(public.activity_feed(p_day => (now() - interval '10 days')::date) -> 'rows') r where r ? 'n' limit 1), true, 'a folded row opens to all of its rows');
select diag((select 'pages ' || count(*) || ', slowest ' || round(max(ms)) || ' ms, middle ' || round(percentile_cont(0.5) within group (order by ms)::numeric) || ' ms' from took));

select * from finish();
rollback;
