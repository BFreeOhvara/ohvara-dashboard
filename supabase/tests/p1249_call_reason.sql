-- p1249_call_reason: pgTAP checks for 383: the reason, the old policy, the quick log. RUN: npm run test:sql -- supabase/tests/p1249_call_reason.sql
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('a1249000-0000-4000-8000-00000000000' || u.k)::uuid, 'authenticated', 'authenticated', 'p1249_' || u.k || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a', 'Lee Leader'), ('b', 'Ben Agent'), ('c', 'Cara Other'), ('d', 'Dee Admin'), ('e', 'Eli Off'), ('f', 'Fay Selfsignup')) u(k, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null, has_servicing = false where id::text like 'a1249000-%';
update public.profiles set role = 'admin' where id = 'a1249000-0000-4000-8000-00000000000d';
update public.profiles set signup_source = 'self' where id = 'a1249000-0000-4000-8000-00000000000f';
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1249000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.s(n int) returns uuid language sql immutable as $$ select ('51249000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.be(k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true); $$;
create function pg_temp.as_bot() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true); $$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
create temp table r (k text primary key, v jsonb);
grant all on r to authenticated, anon, service_role;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1249000-0000-4000-8000-000000000001', 'Saint Imperial', pg_temp.u('a'), pg_temp.u('a'), 'house', 'active', true, now() - interval '9 years');
select public.agent_team_put(pg_temp.u('a'), 'b1249000-0000-4000-8000-000000000001', 'leader', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('b'), 'b1249000-0000-4000-8000-000000000001', 'admin', pg_temp.u('a'));
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values
  ('b1249000-0000-4000-8000-000000000002', 'Test', pg_temp.u('c'), pg_temp.u('c'), 'house', 'active', true);
select public.agent_team_put(pg_temp.u('c'), 'b1249000-0000-4000-8000-000000000002', 'leader', pg_temp.u('c'));
select public.agent_team_put(pg_temp.u('f'), 'b1249000-0000-4000-8000-000000000002', 'admin', pg_temp.u('c'));
insert into public.deedstone_agent_lines (agent_id, call_phone, call_phone_at) values (pg_temp.u('b'), '+15125550111', now())
on conflict (agent_id) do update set call_phone = excluded.call_phone;


update public.agent_teams set call_sheets_on = true where id::text like 'b1249000-%';
create or replace function public.ai_route_lead(p_lead uuid, p_purpose text default 'first', p_due timestamptz default null) returns text
language sql volatile security definer set search_path = public as $$ select 'test' $$;
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id, inbound_stage)
select l.id::uuid, 'Lead', l.n, l.ph, 'TX', 'final_expense', 'meta', pg_temp.u(l.a), l.st from (values
  ('c1249000-0000-4000-8000-000000000001', 'Martha Hill', '+15125552001', 'b', 'met'), ('c1249000-0000-4000-8000-000000000002', 'Omar Diaz', '(512) 555-2002', 'b', 'met'),
  ('c1249000-0000-4000-8000-000000000004', 'Early Bird', '+15125552004', 'b', 'contacting')) l(id, n, ph, a, st);
create function pg_temp.q(n int, nm text, ph text, f text, r text, back timestamptz default null, k text default null) returns jsonb language sql as $$
  select public.call_sheet_save(pg_temp.s(n), jsonb_build_object('call', now(), 'info', jsonb_strip_nulls(jsonb_build_object('name', nm, 'phone', ph, 'call_for', f)), 'end', jsonb_strip_nulls(jsonb_build_object('reason', r, 'back', back, 'k', coalesce(k, 'k' || n))))) $$;

-- ── a. the new answers ──
select pg_temp.be('b');
insert into r select 'a', public.call_sheet_save(pg_temp.s(1), '{"info": {"name": "Rosa Lane", "phone": "5125553001", "call_for": "cash_out", "replacing": "yes", "old_carrier": "Americo", "old_number": "123456789", "old_plan": "cancel", "effective": "2027-02-01"}}');
select is((select (v->'info') - 'name' - 'phone' from r where k = 'a'), '{"call_for": "cash_out", "replacing": "yes", "old_carrier": "Americo", "old_number": "123456789", "old_plan": "cancel", "effective": "2027-02-01"}'::jsonb, 'a1 all kept, a 9-digit policy number too');
select is(public.call_sheet_save(pg_temp.s(1), jsonb_build_object('info', x.i))->'refused', x.want, 'a2 ' || x.i::text) from (values
  ('{"call_for": "diabetes"}'::jsonb, '{"call_for": "bad"}'::jsonb), ('{"replacing": "maybe"}', '{"replacing": "bad"}'), ('{"old_plan": "burn"}', '{"old_plan": "bad"}'), ('{"effective": "2027-02-30"}', '{"effective": "bad"}'),
  ('{"old_number": "123-45-6789"}', '{"old_number": "ssn"}'), ('{"old_number": "ssn 123456789"}', '{"old_number": "ssn"}'), ('{"old_number": "acct 00123456"}', '{"old_number": "bank"}'), ('{"old_carrier": "routing 021000021"}', '{"old_carrier": "bank"}'),
  ('{"old_number": "TA-44821"}', '{}'), ('{"old_number": "U1234567"}', '{}')) x(i, want);
select is(public.call_sheet_get(pg_temp.s(1))->'info'->>'call_for', 'cash_out', 'a3 a refused answer changes nothing');
select ok(not (public.call_sheet_get(pg_temp.s(1))->'health' ? 'call_for'), 'a4 the reason isn''t in the private part');

-- ── b. the quick log ──
insert into r select 'b1', pg_temp.q(10, 'Gus Reed', '(512) 555-3010', 'questions', 'no');
select is((select array[v->>'status', v->>'reason', v->'info'->>'call_for', v->>'lead_id', v->>'joined'] from r where k = 'b1'), array['not_sold', 'Not interested', 'questions', null, 'false'], 'b1 logged in one trip, no lead made');
select is((select jsonb_array_length(v->'log') from r where k = 'b1'), 1, 'b2 one call in the log');
select is(jsonb_array_length(pg_temp.q(10, 'Gus Reed', '(512) 555-3010', 'questions', 'no')->'log'), 1, 'b3 sent twice, logged once');
insert into r select 'b4', pg_temp.q(11, 'gus', '512-555-3010', 'new_quote', 'think', now() + interval '3 days');
select is((select array[v->>'id', v->>'joined', v->'info'->>'name', v->'info'->>'call_for', jsonb_array_length(v->'log')::text] from r where k = 'b4'), array[pg_temp.s(10)::text, 'true', 'Gus Reed', 'new_quote', '2'], 'b4 the same person again is the same record, the fuller name stays');
select is((select count(*)::int from public.leads where id = (select (v->>'lead_id')::uuid from r where k = 'b4') and outcome = 'follow_up'), 1, 'b5 a call back makes a follow up lead');
select is(jsonb_array_length(pg_temp.q(11, 'gus', '512-555-3010', 'new_quote', 'think', now() + interval '3 days')->'log'), 2, 'b6 that one sent twice too');
select isnt(pg_temp.q(12, 'Helen Reed', '5125553010', 'beneficiary', 'helped')->>'id', pg_temp.s(10)::text, 'b7 a wife on the same phone is her own record');
select throws_ok($$ select pg_temp.q(13, 'No Phone', null, 'other', 'busy', now() + interval '1 day') $$, '22023', null, 'b8 a call back needs a number');
select is((select count(*)::int from public.leads where contact_name = 'No Phone'), 0, 'b9 and nothing half saved');
select is(pg_temp.q(14, 'No Phone', null, 'other', 'no')->>'status', 'not_sold', 'b10 with no call back, a name is enough');
select ok((pg_temp.q(15, 'Late Larry', '5125553015', 'payment', 'busy', now() - interval '2 hours')->>'next_at')::timestamptz > now(), 'b11 a call back time that passed while offline is still in the future');
select throws_ok($$ select pg_temp.q(16, 'X', '5125553016', 'payment', 'burned') $$, '22023', 'Pick a reason', 'b12 an ending from the list only');

-- ── c. someone who's already a lead ──
select is(pg_temp.q(20, 'Martha', '5125552001', 'questions', 'helped')->>'status', 'not_sold', 'c1 a question answered');
select is((select array[outcome, inbound_stage] from public.leads where id = 'c1249000-0000-4000-8000-000000000001'), array[null, 'met'], 'c2 leaves the lead alone');
select is(pg_temp.q(21, 'Martha', '5125552001', 'new_quote', 'price', now() + interval '1 day')->>'lead_id', 'c1249000-0000-4000-8000-000000000001', 'c3 a call back lands on the lead they already are');
select ok((pg_temp.q(22, 'Martha', '5125552001', 'questions', 'helped')->>'next_at')::timestamptz > now(), 'c4 another question keeps the follow up already set');
insert into r select 'c5', pg_temp.q(23, 'Early Bird', '5125552004', 'questions', 'no');
select is((select v->>'status' from r where k = 'c5'), 'not_sold', 'c5 a lead the team is still calling: the call is logged either way');

-- ── d. it grows into a sale ──
select pg_temp.q(30, 'Lou Park', '5125553030', 'surrender', 'compare');
insert into r select 'd1', public.call_sheet_save(pg_temp.s(30), '{"info": {"replacing": "yes", "old_carrier": "Foresters", "old_plan": "cancel", "effective": "2027-01-05"}}');
insert into r select 'd2', public.call_sheet_sold(pg_temp.s(30), '{"ap": 1200, "carrier": "Transamerica", "draft": "2027-01-03", "approved": true}');
select is((select array[v->>'status', v->'info'->>'old_carrier', v->'info'->>'call_for', v->'info'->>'name'] from r where k = 'd2'), array['sold', 'Foresters', 'surrender', 'Lou Park'], 'd1 the same record, nothing typed twice');
insert into r select 'd3', pg_temp.q(31, 'Lou', '5125553030', 'payment', 'busy', now() + interval '1 day');
select is((select array[v->>'status', v->'info'->>'call_for', v->'log'->1->>'for', v->'log'->1->>'end'] from r where k = 'd3'), array['sold', 'surrender', 'payment', 'Bad time to talk'], 'd2 a client calling about a payment is in the log, the sale keeps its own reason');
select ok((select v->>'said' from r where k = 'd3') ~ 'already marked Sold', 'd3 and they''re told no call back was set');

-- ── e. what's working, and who sees it ──
insert into r select 'e', public.call_sheet_stats(90);
select is((select array[sum((x->>'talked')::int), sum((x->>'sales')::int)]::int[] from r, jsonb_array_elements(v->'rows') x where k = 'e' and x->>'call_for' = 'surrender'), array[1, 1], 'e1 split by reason');
select ok((select count(*) = count(distinct (x->>'lead_type', x->>'source', x->>'call_for')) from r, jsonb_array_elements(v->'rows') x where k = 'e'), 'e2 one row each');
select ok(not (public.my_call_sheets()::text ~* '"health"'), 'e3 no private answers in the list');
select pg_temp.be('a');
select is(public.call_sheet_get(pg_temp.s(30)), null, 'e4 the leader still can''t open it');
select pg_temp.be('e');
select throws_ok($$ select pg_temp.q(90, 'A', '5125553090', 'other', 'no') $$, '42501', null, 'e5 nor can anyone log where sheets are off');
select throws_ok($$ select public.call_sheet_reason('no') $$, '42501', null, 'e6 the helpers are closed');

-- ── f. how long it's kept ──
select pg_temp.as_owner();
update public.call_sheets set done_at = now() - interval '91 days', updated_at = now() - interval '91 days', next_at = null where agent_id = pg_temp.u('b');
select public.call_sheet_purge();
select is((select count(*)::int from public.call_sheets where agent_id = pg_temp.u('b') and (erased_at is null or log <> '[]' or info ?| array['name', 'old_carrier', 'old_number', 'old_plan', 'replacing', 'effective'])), 0, 'f1 all of it is erased on the same days as before');
select is((select info from public.call_sheets where id = pg_temp.s(30)), '{"call_for": "surrender"}'::jsonb, 'f2 the reason stays, for What''s working');

select * from finish();
rollback;
