-- p1282_submit_deal — pgTAP checks for 408_p1282_submit_deal.sql: who gets the form, one deal per tap, who it joins, waiting counts
-- nowhere, taking it back, typed and submitted being one deal, and the bot's WhatsApp list never sending twice.
--
-- RUN: `npm run test:sql -- supabase/tests/p1282_submit_deal.sql` (PGlite, in memory). Never against live.

begin;
update public.app_settings set same_for_all = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('a1282000-0000-4000-8000-00000000000' || u.k)::uuid, 'authenticated', 'authenticated', 'p1282_' || u.k || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a', 'Lee Leader'), ('b', 'Ben Q Agent'), ('c', 'Cara Other'), ('e', 'Eli Noteam'), ('f', 'Fay Selfsignup')) u(k, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null, has_servicing = false where id::text like 'a1282000-%';
update public.profiles set signup_source = 'self' where id = 'a1282000-0000-4000-8000-00000000000f';
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1282000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.d(n int) returns uuid language sql immutable as $$ select ('d1282000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.be(k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.as_bot() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true); $$;
create function pg_temp.own() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.own();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1282000-0000-4000-8000-000000000001', 'Saint Imperial', pg_temp.u('a'), pg_temp.u('a'), 'house', 'active', true, now() - interval '9 years'),
  ('b1282000-0000-4000-8000-000000000002', 'Test', pg_temp.u('c'), pg_temp.u('c'), 'house', 'active', true, now());
select public.agent_team_put(pg_temp.u('a'), 'b1282000-0000-4000-8000-000000000001', 'leader', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('b'), 'b1282000-0000-4000-8000-000000000001', 'admin', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('f'), 'b1282000-0000-4000-8000-000000000001', 'admin', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('c'), 'b1282000-0000-4000-8000-000000000002', 'leader', pg_temp.u('c'));
insert into public.deedstone_agent_lines (agent_id, call_phone, call_phone_at) values (pg_temp.u('b'), '+15125550111', now()) on conflict (agent_id) do update set call_phone = excluded.call_phone;
create function pg_temp.lead(n int, who text, nm text, ph text, stage text default 'met') returns uuid language plpgsql as $$
declare i uuid := ('1ead0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
begin insert into public.leads (id, business_name, contact_name, phone, lead_type, assigned_rep_id, inbound_stage, from_sheet) values (i, 'x', nm, ph, 'general_life', pg_temp.u(who), stage, true); return i; end; $$;
create function pg_temp.ap(team int, k text) returns text language sql as $$
  select coalesce(sum(s.ap), 0)::numeric::text || ' in ' || count(*) from public.team_sales_all(('b1282000-0000-4000-8000-00000000000' || team)::uuid) s where s.agent = pg_temp.u(k) $$;
create function pg_temp.f(x jsonb) returns jsonb language sql as $$
  select '{"first": "Ana", "last": "Reed", "ap": "1176", "carrier": "Transamerica", "approved": true}'::jsonb || jsonb_build_object('draft', current_date + 5) || x $$;
grant execute on all functions in schema pg_temp to public;

-- ── a. who gets it ──
select pg_temp.be('b');
select is(public.my_deals() ->> 'on', 'false', 'a1 off to start');
select throws_ok($$ select public.deal_submit(pg_temp.d(1), pg_temp.f('{}')) $$, '42501', 'Submit a deal isn''t on for you yet', 'a2 and nothing saves');
select pg_temp.own();
insert into public.deal_teams (team_id, form_on, form_at) values ('b1282000-0000-4000-8000-000000000001', true, now() - interval '30 days'), ('b1282000-0000-4000-8000-000000000002', true, now());
select throws_ok($$ update public.deal_teams set wa_on = true $$, '23514', null, 'a3 posting can''t go on without the group''s id');
update public.deal_teams set wa_on = true, wa_group = '120363410668725819@g.us' where team_id = 'b1282000-0000-4000-8000-000000000001';
select pg_temp.be('e');
select is(public.my_deals() ->> 'on', 'false', 'a4 not for an agent on no team');
select throws_ok($$ select * from public.deals $$, '42501', null, 'a5 nobody reads the table');
select throws_ok($$ select public.deal_wa_next('x', 'y', 'z') $$, '42501', null, 'a6 nor the bot''s list');

-- ── b. what it refuses ──
select pg_temp.be('b');
select throws_ok(format($$ select public.deal_submit(pg_temp.d(1), pg_temp.f(%L)) $$, t.p), '22023', t.said, 'b ' || t.p) from (values
  ('{"first": ""}', 'Add their first name'), ('{"last": " "}', 'Add their last name'), ('{"phone": "555"}', 'That phone number needs 10 digits'), ('{"ap": "0"}', 'Add the annual premium (AP)'),
  ('{"ap": "abc"}', 'Add the annual premium (AP)'), ('{"carrier": ""}', 'Pick the carrier'), ('{"draft": ""}', 'Add the first draft date'), ('{"policy_number": "123-45-6789"}', 'That looks like a Social Security number. It never goes in Ohvara'),
  ('{"last": "123 45 6789"}', 'That looks like a Social Security number. It never goes in Ohvara'), ('{"product": "x 123.45.6789"}', 'That looks like a Social Security number. It never goes in Ohvara')) t(p, said);
select is(public.deal_get(pg_temp.d(1)), null, 'b nothing was saved');

-- ── c. a stranger, tapped twice ──
create temp table r (k text primary key, v jsonb); grant all on r to authenticated, service_role;
insert into r select 'c', public.deal_submit(pg_temp.d(1), pg_temp.f('{"policy_number": "123456789"}'));
select is((select v ->> 'status' from r where k = 'c'), 'approved', 'c1 approved; a plain 9-digit policy number is fine');
select is((select v ->> 'discord' || '/' || (v ->> 'whatsapp') from r where k = 'c'), 'posting/later', 'c2 on its way, WhatsApp when the bot is up');
select is((select v ->> 'whatsapp_text' from r where k = 'c'), U&'\+01F389 New deal' || E'\nBen Q Agent\n$1,176 AP\nDrafts ' || to_char(current_date + 5, 'FMMon FMDD') || E'\nTransamerica\nSubmitted in Ohvara', 'c3 the exact words, never the client');
select is(public.deal_submit(pg_temp.d(1), pg_temp.f('{}')) ->> 'again', 'true', 'c4 the second tap is the same deal');
select pg_temp.own();
select is((select count(*)::int from public.deals), 1, 'c5 one deal');
select is((select count(*)::int from public.policies where agent_id = pg_temp.u('b')), 1, 'c6 one client');
select is((select count(*)::int from public.leads where assigned_rep_id = pg_temp.u('b')), 0, 'c7 and no lead made');
select is(pg_temp.ap(1, 'b'), '1176.00 in 1', 'c8 counted once');
select is((select count(*)::int from public.deal_wa), 1, 'c9 one post');

-- ── d. a lead they know ──
select pg_temp.lead(1, 'b', 'Maria Lopez', '+15125550201'); select pg_temp.lead(2, 'b', 'Maria Lopez', '+15125550202'); select pg_temp.lead(3, 'c', 'Not Yours', '+15125550203');
select pg_temp.be('b');
insert into r select 'd', public.deal_submit(pg_temp.d(2), pg_temp.f('{"first": "Maria", "last": "Lopez", "ap": "500", "lead_id": "1ead0000-0000-4000-8000-000000000001"}'));
select throws_ok($$ select public.deal_submit(pg_temp.d(3), pg_temp.f('{"lead_id": "1ead0000-0000-4000-8000-000000000003"}')) $$, '22023', null, 'd1 never somebody else''s lead');
select pg_temp.own();
select is((select outcome || '/' || sale_ap || '/' || (client_policy_id is not null) from public.leads where id::text like '1ead%1'), 'sold/500.00/true', 'd2 the lead is Sold and has its client');
select is((select sale_ap from public.policies where client_first_name = 'Maria'), null, 'd3 the AP is on the lead only');
select is(pg_temp.ap(1, 'b'), '1676.00 in 2', 'd4 counted once');
select pg_temp.be('b');
select is(public.deal_submit(pg_temp.d(4), pg_temp.f('{"first": "Maria", "last": "Lopez", "ap": "700"}')) ->> 'lead_id', null, 'd5 same name, nobody tapped, no phone: a new client');
select is(public.deal_submit(pg_temp.d(5), pg_temp.f('{"first": "Maria", "last": "Lopez", "ap": "800", "phone": "(512) 555-0202"}')) ->> 'lead_id', '1ead0000-0000-4000-8000-000000000002', 'd6 same phone and first name is the same person');
select is(public.deal_submit(pg_temp.d(6), pg_temp.f('{"first": "Maria", "last": "Lopez", "ap": "900", "lead_id": "1ead0000-0000-4000-8000-000000000001"}')) ->> 'lead_id', null, 'd7 a second policy for a Sold lead sits on its own client');
select pg_temp.own();
select is(pg_temp.ap(1, 'b'), '4076.00 in 5', 'd8 each counted once');
-- marked Sold on the lead first, then the form: one sale
select pg_temp.lead(4, 'b', 'Plain Sold', '+15125550204');
select pg_temp.be('b');
select public.lead_mark_sold('1ead0000-0000-4000-8000-000000000004', 333, 'Aetna');
select public.deal_submit(pg_temp.d(7), pg_temp.f('{"first": "Plain", "last": "Sold", "ap": "333", "lead_id": "1ead0000-0000-4000-8000-000000000004"}'));
select pg_temp.own();
select is(pg_temp.ap(1, 'b'), '4409.00 in 6', 'd9 a lead already marked Sold for it isn''t counted again');

-- ── e. waiting, then approved ──
select pg_temp.lead(5, 'c', 'Wendy Wait', '+15125550205', 'met'), pg_temp.lead(6, 'c', 'Old Sold', '+15125550206');
select pg_temp.be('c');
select public.lead_mark_sold('1ead0000-0000-4000-8000-000000000006', 100);
insert into r select 'e', public.deal_submit(pg_temp.d(20), pg_temp.f('{"first": "Wendy", "last": "Wait", "ap": "2000", "approved": false, "draft": null, "lead_id": "1ead0000-0000-4000-8000-000000000005"}'));
insert into r select 'e2', public.deal_submit(pg_temp.d(21), pg_temp.f('{"first": "Walt", "last": "Wait", "ap": "3000", "approved": false, "draft": null}'));
select is((select v ->> 'discord' || '/' || (v ->> 'whatsapp') from r where k = 'e'), 'off/off', 'e1 the test team has neither');
select is(jsonb_array_length(public.my_sales()), 1, 'e2 not in their own sales');
select pg_temp.own();
select is(pg_temp.ap(2, 'c'), '100.00 in 1', 'e3 nor the leaderboard; a plain Sold stays');
update public.leads set outcome_at = now() - interval '9 days' where id::text like '1ead%5';
update public.deals set created_at = now() - interval '9 days' where id = pg_temp.d(20);
select pg_temp.be('c');
select throws_ok($$ select public.deal_approved(pg_temp.d(20), null) $$, '22023', 'Add the first draft date', 'e4 needs its draft date');
select is(public.deal_approved(pg_temp.d(20), current_date + 3) ->> 'status', 'approved', 'e5 approved');
select public.deal_approved(pg_temp.d(20), current_date + 9);
select is(jsonb_array_length(public.my_sales()), 2, 'e6 now it''s theirs');
select pg_temp.own();
select is((select at > now() - interval '1 minute' from public.team_sales_all('b1282000-0000-4000-8000-000000000002') where ap = 2000), true, 'e7 dated the day it was approved');
select is((select draft_date from public.deals where id = pg_temp.d(20)), current_date + 3, 'e8 the second tap changed nothing');
select pg_temp.be('b');
select is(public.deal_submit(pg_temp.d(8), pg_temp.f('{"first": "Will", "last": "B", "ap": "60", "approved": false}')) ->> 'whatsapp', 'waiting', 'e9 on the bot''s team it says it posts once approved');
select pg_temp.own();
select is((select count(*)::int from public.deal_wa where deal_id = pg_temp.d(8)), 0, 'e10 and nothing is in the list');
select is((select jsonb_array_length(public.team_bot_todo(null) -> 'post')), 6, 'e11 Discord has the six approved ones, not the waiting one');
select pg_temp.be('b');
select is(public.deal_approved(pg_temp.d(8), current_date) ->> 'discord', 'posting', 'e12 approved: on its way');

-- ── f. changed and taken back ──
select public.deal_change(pg_temp.d(2), pg_temp.f('{"first": "Maria", "last": "Lopez", "ap": "550", "carrier": "Aetna"}'));
select pg_temp.own();
select is((select sale_ap || sale_carrier from public.leads where id::text like '1ead%0001'), '550.00Aetna', 'f1 the lead follows');
select is((select w.ap || w.carrier || coalesce(w.discord_name, '-') from public.team_wins w join public.deals d on d.win_id = w.id where d.id = pg_temp.d(2)), '550.00Aetna-', 'f2 and the card');
select pg_temp.be('b');
select public.lead_sale_set('1ead0000-0000-4000-8000-000000000001', 560, 'Aetna');
select is((public.deal_get(pg_temp.d(2)) ->> 'ap')::numeric, 560::numeric, 'f3 an AP edited on the lead changes the deal');
select throws_ok($$ select public.deal_take_back(pg_temp.d(20)) $$, 'P0002', null, 'f4 only their own');
select is(public.deal_take_back(pg_temp.d(2)) ->> 'status', 'taken_back', 'f5 taken back');
select public.deal_take_back(pg_temp.d(1));
select pg_temp.own();
select is((select coalesce(outcome, '-') || '/' || inbound_stage || '/' || coalesce(sale_ap::text, '-') || '/' || coalesce(client_policy_id::text, '-') from public.leads where id::text like '1ead%0001'), '-/met/-/-', 'f6 the lead is as it was');
select is((select count(*)::int from public.policies where agent_id = pg_temp.u('b') and archived_at is not null), 2, 'f7 the clients it made are archived, not erased');
select is(pg_temp.ap(1, 'b'), '2793.00 in 5', 'f8 and neither counts');
select is((select string_agg(state || '/' || why, ',') from public.deal_wa where deal_id in (pg_temp.d(1), pg_temp.d(2))), 'skipped/taken_back,skipped/taken_back', 'f9 nothing goes to WhatsApp');

-- ── g. typed and submitted is one deal ──
select pg_temp.as_bot();
select public.team_win_sync(null, 'TYPED1', '+15125550111', 'Ben', now(), '[{"ap": 4321, "carrier": "Americo", "draft": "2027-01-03"}]');
select pg_temp.be('b');
insert into r select 'g', public.deal_submit(pg_temp.d(9), pg_temp.f('{"first": "Gus", "last": "T", "ap": "4321", "carrier": "Americo"}'));
select is((select v ->> 'discord' || '/' || (v ->> 'whatsapp') from r where k = 'g'), 'typed/typed', 'g1 typed first: that post stands, no second one');
select public.deal_submit(pg_temp.d(10), pg_temp.f('{"first": "Two", "last": "T", "ap": "4321", "carrier": "Americo"}'));
select pg_temp.own();
select is(pg_temp.ap(1, 'b'), '11435.00 in 7', 'g2 the typed one pairs with one; the same AP again is a second deal');
select pg_temp.as_bot();
select public.team_win_sync(null, 'TYPED2', '+15125550111', 'Ben', now(), '[{"ap": 4321, "carrier": "Americo", "draft": "2027-01-03"}]');
select pg_temp.own();
select is(pg_temp.ap(1, 'b'), '11435.00 in 7', 'g3 submitted, then typed: still two');
select is((select state || '/' || why from public.deal_wa where deal_id = pg_temp.d(10)), 'skipped/typed', 'g4 and the bot stays quiet');
select pg_temp.be('b');
select public.deal_submit(pg_temp.d(11), pg_temp.f('{"first": "Later", "last": "T", "ap": "77", "approved": false, "draft": null}'));
select pg_temp.as_bot();
select public.team_win_sync(null, 'TYPED3', '+15125550111', 'Ben', now(), '[{"ap": 77, "carrier": "Aetna", "draft": "2027-01-03"}]');
select pg_temp.be('b');
select is(public.deal_get(pg_temp.d(11)) ->> 'status', 'approved', 'g5 a waiting deal they then type is approved');
select public.deal_take_back(pg_temp.d(11));
select pg_temp.as_bot();
select public.team_win_sync(null, 'TYPED3', '+15125550111', 'Ben', now(), '[{"ap": 78, "carrier": "Aetna", "draft": "2027-01-03"}]');
select pg_temp.own();
select is(pg_temp.ap(1, 'b'), '11435.00 in 7', 'g6 taken back: an edit of the typed post doesn''t bring it back');

-- ── h. the bot's list ──
select pg_temp.own();
delete from public.deal_wa where state <> 'waiting'; update public.deal_wa set queued_at = now() - interval '1 hour';
select is((select count(*)::int from public.deal_wa), 5, 'h0 five to post');
select pg_temp.as_bot();
select is(public.deal_wa_next('run1', '120363415155336241@g.us', 'M1') ->> 'group', 'false', 'h1 reading another group: nothing is posted');
insert into r select 'h', public.deal_wa_next('run1', '120363410668725819@g.us', 'M1');
select is((select v ->> 'do' || '/' || (v ->> 'jid') || '/' || (v ->> 'wa_id') from r where k = 'h'), 'post/120363410668725819@g.us/M1', 'h2 one post, for the saved group');
select is(public.deal_wa_next('run1', '120363410668725819@g.us', 'M2') ->> 'wait', 'true', 'h3 the next waits 20 seconds');
select public.deal_wa_done((select (v ->> 'deal')::uuid from r where k = 'h'), 'post', 'ok');
select pg_temp.own(); update public.deal_wa set claimed_at = now() - interval '25 seconds' where claimed_at is not null; select pg_temp.as_bot();
insert into r select 'h2', public.deal_wa_next('run1', '120363410668725819@g.us', 'M2');
select isnt((select v ->> 'deal' from r where k = 'h2'), (select v ->> 'deal' from r where k = 'h'), 'h4 then the next one');
select pg_temp.own(); update public.deal_wa set claimed_at = now() - interval '25 seconds' where claimed_at is not null; select pg_temp.as_bot();
insert into r select 'h3', public.deal_wa_next('run2', '120363410668725819@g.us', 'M3');
select matches((select v -> 'tell' ->> 0 from r where k = 'h3'), 'can''t tell if Ben Q Agent''s', 'h5 restarted halfway: the admins hear it');
select isnt((select v ->> 'deal' from r where k = 'h3'), (select v ->> 'deal' from r where k = 'h2'), 'h6 and it''s never sent again');
select public.deal_wa_done((select (v ->> 'deal')::uuid from r where k = 'h3'), 'post', 'no');
select public.deal_wa_done((select (v ->> 'deal')::uuid from r where k = 'h2'), 'post', 'ok');
select pg_temp.own();
select is((select string_agg(state, ',' order by state) from public.deal_wa), 'sent,sent,waiting,waiting,waiting', 'h7 never left: waits again. Arrived after all: sent');
-- edit and delete
select pg_temp.be('b');
select public.deal_change((select (v ->> 'deal')::uuid from r where k = 'h'), pg_temp.f('{"ap": "1200.50"}'));
select pg_temp.as_bot();
insert into r select 'h4', public.deal_wa_next('run2', '120363410668725819@g.us', 'M4');
select is((select v ->> 'do' || '/' || (v ->> 'wa_id') from r where k = 'h4'), 'edit/M1', 'h8 changed: the same message is edited');
select matches((select v ->> 'text' from r where k = 'h4'), '\$1,200\.50 AP', 'h9 with the new AP');
select public.deal_wa_done((select (v ->> 'deal')::uuid from r where k = 'h4'), 'edit', 'ok', (select v ->> 'text' from r where k = 'h4'));
select pg_temp.be('b'); select public.deal_take_back((select (v ->> 'deal')::uuid from r where k = 'h'));
select pg_temp.own(); update public.deal_wa set claimed_at = now() - interval '25 seconds' where claimed_at is not null; select pg_temp.as_bot();
insert into r select 'h5', public.deal_wa_next('run2', '120363410668725819@g.us', 'M5');
select is((select v ->> 'do' || '/' || (v ->> 'wa_id') from r where k = 'h5'), 'delete/M1', 'h10 taken back: deleted');
select public.deal_wa_done((select (v ->> 'deal')::uuid from r where k = 'h5'), 'delete', 'ok');
-- 12 hours, and 60 a day
select pg_temp.own();
update public.deal_wa set claimed_at = null where state = 'waiting'; update public.deal_wa set claimed_at = now() - interval '25 seconds' where claimed_at is not null;
update public.deal_wa set queued_at = now() - interval '13 hours' where deal_id = (select deal_id from public.deal_wa where state = 'waiting' order by deal_id limit 1);
insert into public.deals (id, agent_id, status, ap, carrier, draft_date, at) select ('d1282000-0000-4000-8000-1' || lpad(g::text, 11, '0'))::uuid, pg_temp.u('b'), 'approved', 1, 'x', current_date, now() from generate_series(1, 60) g;
insert into public.deal_wa (deal_id, team_id, state, sent_at, said) select id, 'b1282000-0000-4000-8000-000000000001', 'sent', now(), public.deal_wa_text(d) from public.deals d where d.carrier = 'x';
select pg_temp.as_bot();
insert into r select 'h6', public.deal_wa_next('run2', '120363410668725819@g.us', 'M6');
select is((select v ->> 'full' from r where k = 'h6'), 'true', 'h11 60 a day, then it waits');
select is((select jsonb_array_length(v -> 'tell') from r where k = 'h6'), 2, 'h12 and says so, and that one was too late');
select is(public.deal_wa_next('run2', '120363410668725819@g.us', 'M7') -> 'tell', null, 'h13 once');
select pg_temp.own();
select is((select why from public.deal_wa where state = 'skipped'), 'late', 'h14 late is skipped, not sent');

-- ── i. somebody who signed up alone, Servicing, reminders ──
select pg_temp.be('f');
select is(public.my_deals() ->> 'on', 'false', 'i1 not while their own portal is still locked');
select pg_temp.own(); update public.profiles set signup_source = 'invite' where id = pg_temp.u('f'); select pg_temp.be('f');
select is(public.deal_submit(pg_temp.d(30), pg_temp.f('{}')) ->> 'status', 'approved', 'i1b joined by a team link: works with nothing paid');
select pg_temp.own();
update public.app_settings set submit_live = true; update public.profiles set has_servicing = true where id = pg_temp.u('a');
select pg_temp.be('a');
insert into r select 'i', public.deal_submit(pg_temp.d(31), pg_temp.f('{"first": "Sal", "last": "Serv", "ap": "640"}'));
select is((select v ->> 'to_service' || (v ->> 'lead_id' is not null)::text from r where k = 'i'), 'truetrue', 'i2 with Servicing the client comes from the servicing details, held on a lead until then');
select pg_temp.own();
select is(pg_temp.ap(1, 'a'), '640.00 in 1', 'i3 counted once');
select pg_temp.be('a'); select public.deal_take_back(pg_temp.d(31)); select pg_temp.own();
select is(pg_temp.ap(1, 'a'), '0 in 0', 'i4 and gone when taken back');
select pg_temp.be('c');
select is(jsonb_array_length(public.my_deals() -> 'deals'), 2, 'i5 their own deals only');
select pg_temp.own();
update public.profiles set deleted_at = now() where id = pg_temp.u('f');
select is((select count(*)::int from public.deals where agent_id = pg_temp.u('f')), 0, 'i6 a deleted account leaves no deals');
select pg_temp.be('b');
select is((select (x ->> 'you') from jsonb_array_elements(public.my_team_place() -> 'agents') x where x ->> 'name' like 'Ben%'), 'true', 'i7 the card has the member page''s numbers');
select is(public.my_team_place() ? 'wins', false, 'i8 without the feed');
select pg_temp.be('e');
select is(public.my_team_place(), null, 'i9 no team, no card');
-- ── j. Add a phone; the form off again ──
select pg_temp.own();
update public.deals set created_at = created_at - interval '2 hours';   -- past the hour's limit
select pg_temp.be('b');
insert into r select 'j', public.deal_submit(pg_temp.d(40), pg_temp.f('{"first": "Nora", "last": "Nophone", "ap": "410"}'));
select pg_temp.own();
select is((select client_phone from public.policies where id = (select policy_id from public.deals where id = pg_temp.d(40))), null, 'j1 no phone is fine');
select pg_temp.be('b');
select matches(public.deal_change(pg_temp.d(40), pg_temp.f('{"first": "Nora", "last": "Nophone", "ap": "410", "phone": "(512) 555-0240"}')) ->> 'phone', '5125550240$', 'j2 the phone added later is on the deal');
select pg_temp.own();
select matches((select client_phone from public.policies where id = (select policy_id from public.deals where id = pg_temp.d(40))), '5125550240$', 'j3 and on the client');
select pg_temp.lead(8, 'b', 'Has Number', '+15125550208'), pg_temp.lead(9, 'b', 'No Number', null);
select pg_temp.be('b');
select public.deal_submit(pg_temp.d(41), pg_temp.f('{"first": "Has", "last": "Number", "ap": "420", "lead_id": "1ead0000-0000-4000-8000-000000000008"}'));
select public.deal_submit(pg_temp.d(42), pg_temp.f('{"first": "No", "last": "Number", "ap": "430", "lead_id": "1ead0000-0000-4000-8000-000000000009"}'));
select public.deal_change(pg_temp.d(41), pg_temp.f('{"first": "Has", "last": "Number", "ap": "420", "phone": "(512) 555-0299"}'));
select public.deal_change(pg_temp.d(42), pg_temp.f('{"first": "No", "last": "Number", "ap": "430", "phone": "(512) 555-0209"}'));
select pg_temp.own();
select is((select phone from public.leads where id::text like '1ead%8'), '+15125550208', 'j4 a number a lead already has is never changed from here');
select matches((select phone from public.leads where id::text like '1ead%9'), '5125550209$', 'j5 a lead without one gets it');
update public.deal_teams set form_on = false where team_id = 'b1282000-0000-4000-8000-000000000001';
select pg_temp.be('b');
select is(public.my_team_place(), null, 'j6 the leaderboard card goes off with the form');
select is((public.my_deals() ->> 'on'), 'false', 'j7 and so does the form');
select * from finish();
rollback;
