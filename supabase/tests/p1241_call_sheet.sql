-- p1241_call_sheet — pgTAP checks for 376_p1241_call_sheet.sql: the switch, saving, what's never stored, who opens health,
-- Sold / Not sold / Wrong number, nobody contacted because of a sheet, the deal bot counting once, how long it's kept.
--
-- RUN: `npm run test:sql -- supabase/tests/p1241_call_sheet.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('a1241000-0000-4000-8000-00000000000' || u.k)::uuid, 'authenticated', 'authenticated', 'p1241_' || u.k || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a', 'Lee Leader'), ('b', 'Ben Agent'), ('c', 'Cara Other'), ('d', 'Dee Admin'), ('e', 'Eli Off'), ('f', 'Fay Selfsignup')) u(k, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null, has_servicing = false where id::text like 'a1241000-%';
update public.profiles set role = 'admin' where id = 'a1241000-0000-4000-8000-00000000000d';
update public.profiles set signup_source = 'self' where id = 'a1241000-0000-4000-8000-00000000000f';
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1241000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.s(n int) returns uuid language sql immutable as $$ select ('51241000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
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
  ('b1241000-0000-4000-8000-000000000001', 'Saint Imperial', pg_temp.u('a'), pg_temp.u('a'), 'house', 'active', true, now() - interval '9 years');
select public.agent_team_put(pg_temp.u('a'), 'b1241000-0000-4000-8000-000000000001', 'leader', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('b'), 'b1241000-0000-4000-8000-000000000001', 'admin', pg_temp.u('a'));
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values
  ('b1241000-0000-4000-8000-000000000002', 'Test', pg_temp.u('c'), pg_temp.u('c'), 'house', 'active', true);
select public.agent_team_put(pg_temp.u('c'), 'b1241000-0000-4000-8000-000000000002', 'leader', pg_temp.u('c'));
select public.agent_team_put(pg_temp.u('f'), 'b1241000-0000-4000-8000-000000000002', 'admin', pg_temp.u('c'));
insert into public.deedstone_agent_lines (agent_id, call_phone, call_phone_at) values (pg_temp.u('b'), '+15125550111', now())
on conflict (agent_id) do update set call_phone = excluded.call_phone;

-- ── a. the switch ──
select pg_temp.be('b');
select is(public.my_call_sheets(), '{"on": false, "sheets": []}'::jsonb, 'a1 off until the team is on');
select throws_ok($$ select public.call_sheet_save(pg_temp.s(1), '{}') $$, '42501', 'Call sheets aren''t on for you yet', 'a2 and nothing can be saved');
select pg_temp.as_owner();
update public.agent_teams set call_sheets_on = true where id::text like 'b1241000-%';
select pg_temp.be('b');
select is((public.my_call_sheets()->>'on')::boolean, true, 'a3 on for the team');
select pg_temp.be('e');
select is((public.my_call_sheets()->>'on')::boolean, false, 'a4 not for an agent on no team');
select pg_temp.as_anon();
select throws_ok($$ select public.my_call_sheets() $$, '42501', null, 'a5 nor signed out');

-- ── b. numbers that never belong here ──
select pg_temp.as_owner();
select is(public.call_sheet_private(t.x), t.want, 'b ' || coalesce(t.want, 'fine') || ': ' || t.x) from (values
  ('123-45-6789', 'ssn'), ('her social is 123 45 6789', 'ssn'), ('123.45.6789', 'ssn'), ('ssn 6789', 'ssn'),
  ('SSN: 123456789', 'ssn'), ('social security number 1234', 'ssn'), ('social security 123456789', 'ssn'), ('123 456 789', 'ssn'),
  ('call back 123456789', 'ssn'), ('routing 071000013', 'bank'), ('routing number is 071000013', 'bank'), ('acct 123456', 'bank'),
  ('account # 0012 3456 78', 'bank'), ('checking 000123456789', 'bank'), ('bank acct 5551234567', 'bank'), ('4111 1111 1111 1111', 'bank'),
  ('4111-1111-1111-1111', 'bank'), ('card 4111111111111111', 'bank'), ('00012345678', 'bank'), ('driver''s license 12345678', 'license'),
  ('DL S12345678', 'license'), ('license no. 1234-5678', 'license'), ('S530-460-59-123-0', 'license'), ('D1234567', 'license'),
  ('Diabetes, no insulin. A1C 6.5', null), ('Social security is $1,450 a month', null), ('gets social security, 1,450 a month', null), ('on social security since 2019', null),
  ('social security 1450 a month', null), ('Call (312) 555-0142 after 5', null), ('312-555-0142', null), ('3125550142', null),
  ('+1 312 555 0142', null), ('Bank of America, call 312-555-0142', null), ('ZIP 60601-1234', null), ('60601', null),
  ('1204 Maple St Apt 12', null), ('BP 130/85, metformin 500 mg twice a day', null), ('savings of 250,000', null), ('mortgage 248500 left', null),
  ('heart attack in 03/2019', null), ('born 03/04/1961', null), ('wants 25000 for burial', null), ('has a license to drive trucks for 20 years', null),
  ('Dr. Patel, 5 years', null), ('lisinopril 10mg, atorvastatin 40mg', null), ('', null)
) t(x, want);

-- ── c. saving as they type ──
-- the router, listening only (rolled back with the rest)
create table public.zz_routed (lead uuid);
create or replace function public.ai_route_lead(p_lead uuid, p_purpose text default 'first', p_due timestamptz default null) returns text
language sql volatile security definer set search_path = public as $$ insert into zz_routed values (p_lead); select 'test' $$;
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id, inbound_stage)
select l.id::uuid, 'Lead', l.n, l.ph, 'TX', 'final_expense', 'meta', pg_temp.u(l.a), l.st from (values
  ('c1241000-0000-4000-8000-000000000001', 'Martha Hill', '+15125552001', 'b', 'met'), ('c1241000-0000-4000-8000-000000000002', 'Omar Diaz', '(512) 555-2002', 'b', 'met'),
  ('c1241000-0000-4000-8000-000000000003', 'Not Yours', '+15125552003', 'c', 'met'), ('c1241000-0000-4000-8000-000000000004', 'Early Bird', '+15125552004', 'b', 'contacting')) l(id, n, ph, a, st);
delete from public.activity_log; delete from public.notifications;
create temp table n0 as select (select count(*) from public.sms_outbox) sms, (select count(*) from public.leads) leads;
grant all on n0 to authenticated, service_role;
select pg_temp.be('b');
insert into r select 'c1', public.call_sheet_save(pg_temp.s(1), jsonb_build_object('lead_id', 'c1241000-0000-4000-8000-000000000001', 'came', 'lead', 'call', now(),
  'info', '{"name": " Martha Hill ", "phone": "(512) 555-2001", "dob": "1955-02-30", "state": "tx", "junk": "x", "source": "facebook"}'::jsonb,
  'health', '{"conditions": "Diabetes, no insulin", "notes": "ssn 123-45-6789", "why": "Burial costs", "tobacco": "no"}'::jsonb));
select is((select v->'info' from r where k = 'c1'), '{"name": "Martha Hill", "phone": "(512) 555-2001", "state": "TX", "source": "facebook"}'::jsonb, 'c1 saved, trimmed, unknown keys dropped');
select is((select v->'refused' from r where k = 'c1'), '{"dob": "bad", "notes": "ssn"}'::jsonb, 'c2 a bad date and a Social Security number are refused, the rest is kept');
select is(public.call_sheet_get(pg_temp.s(1))->'health', '{"conditions": "Diabetes, no insulin", "why": "Burial costs", "tobacco": "no"}'::jsonb, 'c3 health is there for the writing agent');
select ok(not (public.my_call_sheets()::text ~* 'diabetes|burial|tobacco'), 'c4 and never in the list');
select ok(not ((select v::text from r where k = 'c1') ~* 'diabetes|burial|tobacco'), 'c5 nor in the save''s answer');
select is(public.call_sheet_save(pg_temp.s(1), '{"info": {"city": "Austin", "source": ""}}')->'info', '{"name": "Martha Hill", "phone": "(512) 555-2001", "state": "TX", "city": "Austin"}'::jsonb, 'c6 only the keys sent change, empty clears');
select is(jsonb_array_length(public.call_sheet_save(pg_temp.s(1), jsonb_build_object('call', now()))->'calls'), 1, 'c7 the same call isn''t logged twice');
select is(public.call_sheet_save(pg_temp.s(2), '{"lead_id": "c1241000-0000-4000-8000-000000000001", "info": {"job": "Nurse"}}')->>'id', pg_temp.s(1)::text, 'c8 the same lead opened on another device is the same sheet');
select is(public.call_sheet_get(null, 'c1241000-0000-4000-8000-000000000001')->'info'->>'job', 'Nurse', 'c9 found from the lead');
select throws_ok($$ select public.call_sheet_save(pg_temp.s(3), '{"lead_id": "c1241000-0000-4000-8000-000000000003"}') $$, '42501', 'That lead isn''t yours', 'c10 not on another agent''s lead');
select throws_ok($$ select * from public.call_sheet_health $$, '42501', null, 'c11 the table itself is closed');
select throws_ok($$ select * from public.call_sheets $$, '42501', null, 'c12 both are');
select throws_ok($$ select public.add_inbound_note('c1241000-0000-4000-8000-000000000001', 'social is 123-45-6789') $$, '22023', 'That looks like a Social Security number. Ask for it inside the carrier''s app, not here', 'c13 a lead note refuses it too');
select lives_ok($$ select public.add_inbound_note('c1241000-0000-4000-8000-000000000001', 'Call 512-555-2001 after 5') $$, 'c14 a normal note is fine');
select is(public.call_sheet_save(pg_temp.s(4), '{"info": {"phone": "5125552002"}}')->'known'->>'name', 'Omar Diaz', 'c15 someone already in Ohvara is recognised by phone');
select is(public.call_sheet_save(pg_temp.s(5), '{"info": {"phone": "5125552003"}}')->'known', 'null'::jsonb, 'c16 but never another agent''s lead');

-- ── d. who opens it ──
select pg_temp.be('c');
select is(public.call_sheet_get(pg_temp.s(1)), null, 'd1 another agent can''t');
select throws_ok($$ select public.call_sheet_save(pg_temp.s(1), '{"info": {"job": "x"}}') $$, '42501', null, 'd2 nor write');
select pg_temp.be('a');
select is(public.call_sheet_get(pg_temp.s(1)), null, 'd3 the leader can''t either');
select pg_temp.be('d');
select throws_ok($$ select public.call_sheet_get(pg_temp.s(1)) $$, '42501', null, 'd4 an admin can''t');
select pg_temp.as_owner();
select set_config('ohvara.call_sheet', 'on', true);
update public.leads set assigned_rep_id = pg_temp.u('a') where id = 'c1241000-0000-4000-8000-000000000001';
select pg_temp.be('a');
select is(public.call_sheet_get(pg_temp.s(1))->'health'->>'conditions', 'Diabetes, no insulin', 'd5 a leader the lead was handed to can');
select is((public.call_sheet_get(pg_temp.s(1))->>'mine')::boolean, false, 'd6 to read only');
select pg_temp.as_owner();
update public.leads set assigned_rep_id = pg_temp.u('b') where id = 'c1241000-0000-4000-8000-000000000001';
select set_config('ohvara.call_sheet', '', true);

-- ── e. not sold ──
select pg_temp.be('b');
select throws_ok($$ select public.call_sheet_not_sold(pg_temp.s(1), 'cancer', now() + interval '1 day') $$, '22023', 'Pick a reason', 'e1 a reason from the list only');
insert into r select 'e', public.call_sheet_not_sold(pg_temp.s(1), 'think', now() + interval '2 days');
select is((select array[outcome, inbound_stage] from public.leads where id = 'c1241000-0000-4000-8000-000000000001'), array['follow_up', 'follow_up'], 'e2 a normal follow up lead');
select is(public.call_sheet_get(null, 'c1241000-0000-4000-8000-000000000001')->'info'->>'job', 'Nurse', 'e3 with everything still filled in');
select lives_ok($$ select public.call_sheet_not_sold(pg_temp.s(1), 'price', now() + interval '5 days') $$, 'e4 talked again: a new day');
select ok((select follow_up_at > now() + interval '4 days' from public.leads where id = 'c1241000-0000-4000-8000-000000000001'), 'e5 on the lead');
select public.call_sheet_save(pg_temp.s(6), '{"info": {"name": "New Person", "phone": "512 555 2099", "lead_type": "iul", "source": "bought"}, "health": {"conditions": "Asthma"}}');
insert into r select 'e6', public.call_sheet_not_sold(pg_temp.s(6), 'busy', now() + interval '1 day');
select is((select array[contact_name, phone, lead_type, inbound_stage, from_sheet::text] from public.leads where id = (select (v->>'lead_id')::uuid from r where k = 'e6')),
  array['New Person', '+15125552099', 'iul', 'follow_up', 'true'], 'e6 a new caller becomes a follow up lead');
select public.call_sheet_save(pg_temp.s(7), '{"info": {"name": "No Thanks", "phone": "5125552098"}}');
select is(public.call_sheet_not_sold(pg_temp.s(7), 'covered')->>'lead_id', null, 'e7 not interested and no lead: no lead is made');
select public.call_sheet_save(pg_temp.s(8), '{"lead_id": "c1241000-0000-4000-8000-000000000004", "info": {"name": "Early Bird", "phone": "5125552004"}}');
select throws_ok($$ select public.call_sheet_not_sold(pg_temp.s(8), 'think', now() + interval '1 day') $$, '55000', 'Our team is still working this lead', 'e8 the result locks still hold');
select is(public.call_sheet_get(pg_temp.s(8))->>'status', 'open', 'e9 and the sheet stays');

-- ── f. sold ──
select throws_ok($$ select public.call_sheet_sold(pg_temp.s(4), '{"ap": 0, "carrier": "Transamerica"}') $$, '22023', 'Add the annual premium (AP)', 'f1 AP is required');
select throws_ok($$ select public.call_sheet_sold(pg_temp.s(4), '{"ap": 1176}') $$, '22023', 'Pick the carrier', 'f2 so is the carrier');
select throws_ok($$ select public.call_sheet_sold(pg_temp.s(4), '{"ap": 1176, "carrier": "Transamerica", "approved": true}') $$, '22023', 'Add the draft date', 'f3 approved needs its draft date');
select throws_ok($$ select public.call_sheet_sold(pg_temp.s(4), '{"ap": 1176, "carrier": "Transamerica"}') $$, '22023', 'Add their name first', 'f4 and a name');
select public.call_sheet_save(pg_temp.s(4), '{"info": {"name": "Omar Luis Diaz", "state": "TX"}}');
insert into r select 'f', public.call_sheet_sold(pg_temp.s(4), '{"ap": 1176, "carrier": "Transamerica", "product": "Whole life", "policy_number": "TA123456789", "draft": "2027-01-03", "approved": true}');
select is((select array[outcome, sale_ap::text, sale_carrier] from public.leads where id = 'c1241000-0000-4000-8000-000000000002'), array['sold', '1176.00', 'Transamerica'], 'f5 his lead (found by phone) is Sold with its AP');
select is((select jsonb_build_array(client_first_name, client_last_name, policy_number, draft_day, source, fulfillment_assigned, sale_ap) from public.policies where id = (select (v->>'policy_id')::uuid from r where k = 'f')),
  '["Omar", "Luis Diaz", "TA123456789", 3, "call_sheet", false, null]'::jsonb, 'f6 the client is made, the AP is on the lead only');
select is((select v->>'discord' from r where k = 'f'), 'on', 'f7 the Discord card is on its way');
select is((public.call_sheet_sold(pg_temp.s(4), '{"ap": 5, "carrier": "x"}')->'sale'->>'ap')::numeric, 1176::numeric, 'f8 pressing it twice changes nothing');
select pg_temp.as_owner();
select is((select count(*)::int from public.team_sales_all('b1241000-0000-4000-8000-000000000001')), 1, 'f9 on the leaderboard once');
select pg_temp.as_bot();
select is((select jsonb_agg(jsonb_build_array(x->>'name', x->>'ap', x->>'carrier', x->>'draft', x->>'named')) from jsonb_array_elements(public.team_bot_todo(null)->'post') x), '[["Ben A.", "1176.00", "Transamerica", "2027-01-03", "true"]]'::jsonb, 'f10 the bot is asked to post it');

-- ── g. the same deal in WhatsApp ──
select public.team_post_save(null, 'm1', '+15125550111', 'Ben', now(), '$1,176 AP Transamerica drafts 1/3', false);
insert into r select 'g1', public.team_win_sync(null, 'm1', '+15125550111', 'Ben', now(), '[{"ap": 1176, "carrier": "Transamerica", "draft": "2027-01-03"}]');
select is((select v->0->>'state' from r where k = 'g1'), 'same', 'g1 shared to WhatsApp: the bot is told it knows it');
select is(jsonb_array_length(public.team_bot_todo(null)->'post'), 1, 'g2 one card, not two');
select is((public.team_board_range(null, now() - interval '1 day', now() + interval '1 day', 25)->'total'->>'ap')::numeric, 1176::numeric, 'g3 counted once');
select is(public.team_win_sync(null, 'm1', '+15125550111', 'Ben', now(), '[{"ap": 1178, "carrier": "Transamerica", "draft": "2027-01-03"}]')->0->>'state', 'changed', 'g4 edited to another amount with no Ref: its own deal again');
select is((public.team_board_range(null, now() - interval '1 day', now() + interval '1 day', 25)->'total'->>'deals')::int, 2, 'g5 so it counts');
select public.team_post_save(null, 'm1', '+15125550111', 'Ben', now(), (select E'$1,178 AP Transamerica drafts 1/3\nRef ' || (v->>'ref') from r where k = 'f'), true);
select public.team_win_sync(null, 'm1', '+15125550111', 'Ben', now(), '[{"ap": 1179, "carrier": "Transamerica", "draft": "2027-01-03"}]');
select is((public.team_board_range(null, now() - interval '1 day', now() + interval '1 day', 25)->'total'->>'deals')::int, 1, 'g6 the Ref line ties it back, whatever the amount');
-- a number nobody knows, days later, with the Ref
select pg_temp.be('b');
select public.call_sheet_save(pg_temp.s(9), '{"info": {"name": "Wanda Wait", "phone": "5125552010"}}');
insert into r select 'g7', public.call_sheet_sold(pg_temp.s(9), '{"ap": 900, "carrier": "Americo"}');
select is((select v->>'discord' from r where k = 'g7'), 'waiting', 'g7 still with the carrier: no card yet');
select pg_temp.as_owner();
update public.team_wins set posted_at = now() - interval '6 days' where id = (select win_id from public.call_sheets where id = pg_temp.s(9));
select pg_temp.as_bot();
select is((select count(*)::int from jsonb_array_elements(public.team_bot_todo(null)->'post') x where x->>'ap' = '900.00'), 0, 'g8 and the bot isn''t asked');
select public.team_post_save(null, 'm2', '+15125559999', 'Benny', now(), (select E'$900 AP Americo drafts 1/9\nRef ' || (v->>'ref') from r where k = 'g7'), false);
select is(public.team_win_sync(null, 'm2', '+15125559999', 'Benny', now(), '[{"ap": 900, "carrier": "Americo", "draft": "2027-01-09"}]')->0->>'state', 'same', 'g9 posted 6 days later from an unknown number: known by its Ref');
select is((select x->>'name' from jsonb_array_elements(public.team_bot_todo(null)->'post') x where x->>'ap' = '900.00'), 'Ben A.', 'g10 now it''s approved, one card in Ben''s name');
select pg_temp.be('b');
select is(public.call_sheet_get(pg_temp.s(9))->'sale'->>'approved', 'true', 'g11 and the sheet says approved');
-- WhatsApp first, then the sheet
select pg_temp.as_bot();
insert into r select 'g12', public.team_win_sync(null, 'm3', '+15125550111', 'Ben', now(), '[{"ap": 640, "carrier": "Ethos", "draft": "2027-01-12"}]');
select public.team_win_discord((select (v->0->>'id')::uuid from r where k = 'g12'), '123456789', 'posted', 'Ben A.');
select pg_temp.be('b');
select public.call_sheet_save(pg_temp.s(10), '{"info": {"name": "First Post", "phone": "5125552011"}}');
select public.call_sheet_sold(pg_temp.s(10), '{"ap": 640, "carrier": "Ethos", "draft": "2027-01-12", "approved": true}');
select pg_temp.as_bot();
select is((select count(*)::int from jsonb_array_elements(public.team_bot_todo(null)->'post') x where x->>'ap' = '640.00'), 0, 'g13 posted in WhatsApp first: no second card');
select is((public.team_board_range(null, now() - interval '1 day', now() + interval '1 day', 25)->'total'->>'ap')::numeric, 2716::numeric, 'g14 1,176 + 900 + 640, each once');
-- approved later, and an AP fixed later
select pg_temp.be('b');
select public.call_sheet_save(pg_temp.s(11), '{"info": {"name": "Later On", "phone": "5125552012"}}');
insert into r select 'g15', public.call_sheet_sold(pg_temp.s(11), '{"ap": 500, "carrier": "Aetna"}');
select is(public.call_sheet_approved(pg_temp.s(11), '2027-02-01')->>'discord', 'on', 'g15 It''s approved: the card goes out');
select pg_temp.as_owner();
update public.team_wins set discord_state = 'posted', discord_message_id = '99999999', discord_name = 'Ben A.' where id = (select win_id from public.call_sheets where id = pg_temp.s(11));
select pg_temp.be('b');
select public.lead_sale_set((select (v->>'lead_id')::uuid from r where k = 'g15'), 550, 'Aetna', null);
select pg_temp.as_bot();
select is((select x->>'ap' from jsonb_array_elements(public.team_bot_todo(null)->'rename') x where x->>'discord_message_id' = '99999999'), '550.00', 'g16 a corrected AP edits the card');

-- ── h. a couple, and a client who buys again ──
select pg_temp.be('b');
select public.call_sheet_save(pg_temp.s(12), jsonb_build_object('with_sheet', pg_temp.s(4), 'info', '{"name": "Rosa Diaz", "phone": "5125552002"}'::jsonb));
insert into r select 'h', public.call_sheet_sold(pg_temp.s(12), '{"ap": 800, "carrier": "Transamerica"}');
select is((select contact_name from public.leads where id = (select (v->>'lead_id')::uuid from r where k = 'h')), 'Rosa Diaz', 'h1 the spouse gets their own lead, same phone');
select is((select sale_ap from public.leads where id = 'c1241000-0000-4000-8000-000000000002'), 1176::numeric, 'h2 the first sale isn''t touched');
select public.call_sheet_save(pg_temp.s(13), '{"info": {"name": "Omar Diaz", "phone": "5125552002"}}');
insert into r select 'h3', public.call_sheet_sold(pg_temp.s(13), '{"ap": 300, "carrier": "Ethos"}');
select is((select v->>'lead_id' from r where k = 'h3'), null, 'h3 a client buying again: no second lead');
select is((select sale_ap from public.policies where id = (select (v->>'policy_id')::uuid from r where k = 'h3')), 300::numeric, 'h4 the new policy carries the AP');
select pg_temp.as_owner();
select is((select count(*)::int from public.team_sales_all('b1241000-0000-4000-8000-000000000001')), 4, 'h5 six sales, four counted: two still wait on the carrier (P1282)');

-- ── i. wrong number, and no servicing on a self sign-up ──
select pg_temp.be('b');
select public.call_sheet_save(pg_temp.s(14), '{"info": {"name": "Wrong Guy", "phone": "5125552013"}, "health": {"notes": "hung up"}}');
select public.call_sheet_wrong(pg_temp.s(14));
select is(public.call_sheet_get(pg_temp.s(14)), null, 'i1 a wrong number is gone');
select throws_ok($$ select public.call_sheet_save(pg_temp.s(14), '{"info": {"name": "x"}}') $$, '55000', null, 'i2 and stays gone');
select is(public.call_sheet_wrong(pg_temp.s(99)), '{"ok": true}'::jsonb, 'i3 closing one that was never saved is fine');
select pg_temp.as_owner();
select is((select array[(info = '{}')::text, (phone is null)::text, (select count(*) from public.call_sheet_health where sheet_id = s.id)::text] from public.call_sheets s where id = pg_temp.s(14)), array['true', 'true', '0'], 'i4 nothing personal is left');
create function pg_temp.fay() returns jsonb language plpgsql as $$ begin
  perform public.call_sheet_save(pg_temp.s(15), '{"info": {"name": "Self Client", "phone": "5125552014"}}');
  return public.call_sheet_sold(pg_temp.s(15), '{"ap": 700, "carrier": "Aetna", "draft": "2027-01-05", "approved": true}'); end $$;
select pg_temp.be('f');
select throws_ok($$ select pg_temp.fay() $$, '42501', 'Turn on Leads or Servicing in Billing to use this.', 'i5 a locked self sign-up still can''t');

select pg_temp.as_owner();
update public.profiles set leads_status = 'active' where id = pg_temp.u('f');
select pg_temp.be('f');
select isnt(pg_temp.fay()->>'policy_id', null, 'i6 with Leads only, a sale still makes the client');
select throws_ok($$ insert into public.policies (agent_id, status, source, client_first_name, fulfillment_assigned) values (pg_temp.u('f'), 'Submitted', 'call_sheet', 'x', false) $$, '42501', null, 'i7 but not by going around the sheet');

-- ── j. nobody is contacted, nothing leaks ──
select pg_temp.as_owner();
select is((select count(*) from public.sms_outbox), (select sms from n0), 'j1 no text was queued');
select is((select count(*)::int from public.leads where from_sheet), 6, 'j2 (control) 6 leads came from sheets');
select is((select count(*)::int from public.leads l where l.from_sheet and (l.va_outcome is not null or l.text_flow is not null or l.first_call_at is not null)), 0, 'j3 none was handed to our callers');
select is((select count(*)::int from public.inbound_events e join public.leads l on l.id = e.lead_id where l.from_sheet and (e.kind <> 'outcome' or e.state = 'scheduled')), 0, 'j4 nothing is scheduled on them');
select is((select count(*)::int from public.zz_routed z join public.leads l on l.id = z.lead where l.from_sheet), 0, 'j5 the AI caller never hears of them');
select is((select count(*)::int from public.zz_routed z join public.leads l on l.id = z.lead where not l.from_sheet), 4, 'j5b (control) our own new leads are routed');
select ok(not exists (select 1 from public.activity_log a where (a.who || ' ' || a.what || ' ' || a.meta::text) ~* 'diabet|asthma|burial|tobacco'), 'j6 no health in Activity');
select ok(not exists (select 1 from public.notifications a where to_jsonb(a)::text ~* 'diabet|asthma|burial|tobacco'), 'j7 nor in the bell');
select ok(not exists (select 1 from public.leads l where to_jsonb(l)::text ~* 'diabet|asthma|burial|tobacco') and not exists (select 1 from public.inbound_events l where to_jsonb(l)::text ~* 'diabet|asthma|burial|tobacco')
      and not exists (select 1 from public.policies l where to_jsonb(l)::text ~* 'diabet|asthma|burial|tobacco'), 'j8 nor on the lead or the client');
select is((select count(*)::int from public.activity_log a join public.leads l on l.id = a.lead_id where a.what = 'New lead' and l.from_sheet), 0, 'j9 Activity doesn''t call them new leads');
select is((select count(*)::int from public.activity_log where kind = 'deal' and what like '%1,176%'), 0, 'j10 nor says the same sale twice');

-- ── k. what's working ──
select pg_temp.be('b');
insert into r select 'k', public.call_sheet_stats(90);
select is((select sum((x->>'sales')::int)::int from r, jsonb_array_elements(v->'rows') x where k = 'k'), 6, 'k1 every sale');
select is((select x->>'talked' from r, jsonb_array_elements(v->'rows') x where k = 'k' and x->>'lead_type' = 'iul' and x->>'source' = 'bought'), '1', 'k2 by type and source');
select is((select (x->>'sales') || '/' || (x->>'ap') from r, jsonb_array_elements(v->'rows') x where k = 'k' and x->>'lead_type' = 'final_expense'), '1/1176.00', 'k3 a lead''s own type and source');
select pg_temp.be('c');
select is(public.call_sheet_stats(90)->'rows', '[]'::jsonb, 'k4 only your own');

-- ── l. how long it's kept ──
select pg_temp.as_owner();
update public.call_sheets set done_at = now() - interval '31 days' where id = pg_temp.s(7);
update public.call_sheets set done_at = now() - interval '91 days', updated_at = now() - interval '91 days' where id = pg_temp.s(4);
update public.call_sheets set updated_at = now() - interval '89 days' where id = pg_temp.s(8);
update public.call_sheets set updated_at = now() - interval '91 days', next_at = now() - interval '80 days' where id = pg_temp.s(1);
insert into r select 'l', to_jsonb(public.call_sheet_purge());
select is((select v from r where k = 'l'), '2'::jsonb, 'l1 only the ones past their time');
select is((select jsonb_build_array(info ? 'name', phone, sale->>'ap', erased_at is not null) from public.call_sheets where id = pg_temp.s(4)), '[false, null, "1176.00", true]'::jsonb, 'l2 erased, the result stays');
select is((select count(*)::int from public.call_sheet_health where sheet_id = pg_temp.s(1)), 1, 'l3 a follow up is kept from its date');
select is((select outcome from public.leads where id = 'c1241000-0000-4000-8000-000000000002'), 'sold', 'l4 the lead and client are untouched');
select pg_temp.be('b');
select public.call_sheet_health_delete(pg_temp.s(1));
select is(public.call_sheet_get(pg_temp.s(1))->'health', '{}'::jsonb, 'l5 the agent can delete health answers any time');
select is(public.call_sheet_get(pg_temp.s(4)), null, 'l6 an erased sheet isn''t opened again');
select pg_temp.as_owner();
update public.profiles set deleted_at = now() where id = pg_temp.u('b');
select is((select count(*)::int from public.call_sheets where agent_id = pg_temp.u('b')), 0, 'l7 a deleted account takes its sheets with it');

-- ── m. Athena, while talking ──
select ok(pg_get_functiondef('public.athena_call_as(uuid,text,jsonb)'::regprocedure) like '%when ''call_sheet_save'' then call_sheet_save((p_args ->> ''p_id'')::uuid, (p_args -> ''p_patch'') - ''health'')%', 'm1 she can fill the sheet while talking, never its health answers');
select ok(pg_get_functiondef('public.athena_call_as(uuid,text,jsonb)'::regprocedure) not like '%call_sheet_get%', 'm2 she can''t read health answers');

select * from finish();
rollback;
