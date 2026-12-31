-- p1281_old_policy_call — pgTAP checks for 418: the question at the sale, the call that books itself, moving it, taking it off.
-- RUN: `npm run test:sql -- supabase/tests/p1281_old_policy_call.sql` (PGlite, in memory). Never against live.
begin;
update public.app_settings set same_for_all = false where id = 1;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('a1281000-0000-4000-8000-00000000000' || u.k)::uuid, 'authenticated', 'authenticated', 'p1281_' || u.k || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a', 'Lee Leader'), ('b', 'Ben Agent'), ('c', 'Cara Off'), ('d', 'Dee Hours'), ('e', 'Eve Served')) u(k, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null, has_servicing = false where id::text like 'a1281000-%';
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1281000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.d(n int) returns uuid language sql immutable as $$ select ('d1281000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.be(k text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.own() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.own();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1281000-0000-4000-8000-000000000001', 'On', pg_temp.u('a'), pg_temp.u('a'), 'house', 'active', true, now() - interval '9 years'), ('b1281000-0000-4000-8000-000000000002', 'Off', pg_temp.u('c'), pg_temp.u('c'), 'house', 'active', true, now());
select public.agent_team_put(pg_temp.u('a'), 'b1281000-0000-4000-8000-000000000001', 'leader', pg_temp.u('a')); select public.agent_team_put(pg_temp.u('b'), 'b1281000-0000-4000-8000-000000000001', 'admin', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('d'), 'b1281000-0000-4000-8000-000000000001', 'admin', pg_temp.u('a')); select public.agent_team_put(pg_temp.u('e'), 'b1281000-0000-4000-8000-000000000001', 'admin', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('c'), 'b1281000-0000-4000-8000-000000000002', 'leader', pg_temp.u('c'));
insert into public.deal_teams (team_id, form_on, form_at) values ('b1281000-0000-4000-8000-000000000001', true, now()), ('b1281000-0000-4000-8000-000000000002', true, now());
insert into public.state_call_rules (state, tz) values ('NY', '{America/New_York}'), ('IL', '{America/Chicago}'), ('CA', '{America/Los_Angeles}') on conflict (state) do nothing;
create function pg_temp.lead(n int, who text, nm text, ph text, st_ text default 'IL', best text default null) returns uuid language plpgsql as $$
declare i uuid := ('1ead1281-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
begin insert into public.leads (id, business_name, contact_name, phone, lead_type, assigned_rep_id, inbound_stage, from_sheet, state, qualifier_answers) values (i, 'x', nm, ph, 'general_life', pg_temp.u(who), 'met', true, st_, jsonb_strip_nulls(jsonb_build_object('best_time', best))); return i; end; $$;
create function pg_temp.draft() returns date language sql as $$ select current_date + 9 $$;
create function pg_temp.f(nm text, x jsonb default '{}', old_ jsonb default '{"yes": true, "carrier": "Zorro Mutual"}') returns jsonb language sql as $$
  select jsonb_build_object('first', split_part(nm, ' ', 1), 'last', split_part(nm, ' ', 2), 'ap', '1176', 'carrier', 'Transamerica', 'approved', true, 'draft', pg_temp.draft(), 'old', old_) || x $$;
create function pg_temp.call(k text, f text) returns jsonb language sql security definer as $$   -- the live call of somebody, on their agent's calendar
  select to_jsonb(c) || jsonb_build_object('n', count(*) over ()) from public.agent_calendar_calls c join public.old_policies o on o.id = c.old_id where o.agent_id = pg_temp.u(k) and o.first = f and c.cancelled_at is null and c.done_at is null limit 1 $$;
create function pg_temp.row_(k text, f text) returns public.old_policies language sql security definer as $$ select * from public.old_policies where agent_id = pg_temp.u(k) and first = f order by main desc, created_at limit 1 $$;
create function pg_temp.item(f text) returns jsonb language sql as $$ select x from jsonb_array_elements(public.my_old_policies() -> 'items') x where x ->> 'first' = f order by (x ->> 'main') desc limit 1 $$;
create function pg_temp.wd(d date, n int) returns date language sql security definer as $$ select public.old_call_days(d, n) $$;
create function pg_temp.at_(d date, t text, z text default 'America/Chicago') returns timestamptz language sql as $$ select (d + t::time) at time zone z $$;
create function pg_temp.bells(k text, w text) returns int language sql security definer as $$ select count(*)::int from public.notifications where profile_id = pg_temp.u(k) and title ~ w $$;
grant execute on all functions in schema pg_temp to public;

-- ── a. the switch ──
select pg_temp.be('b');
select is(public.my_deals() ->> 'old_on', 'false', 'a1 off to start');
select is(public.my_old_policies(), null, 'a2 and no card without call sheets');
select public.deal_submit(pg_temp.d(90), pg_temp.f('Early Bird'));
select pg_temp.own();
select is((select count(*)::int from public.old_policies), 0, 'a3 off: the answer is left alone and the deal still saves');
insert into public.old_call_teams (team_id, is_on) values ('b1281000-0000-4000-8000-000000000001', true);
select pg_temp.be('b');
select is(public.my_deals() ->> 'old_on', 'true', 'a4 on for the team');
select isnt(public.my_old_policies(), null, 'a5 and P1250''s card with it');
select pg_temp.be('c');
select is(public.my_old_policies(), null, 'a6 not for the other team');
select throws_ok($$ select public.old_call_preview('{}') $$, '42501', 'That isn''t on for you yet', 'a7');
select throws_ok($$ select public.old_call_fit(gen_random_uuid()) $$, '42501', null, 'a8 the inside functions stay inside');
select throws_ok($$ select * from public.old_call_teams $$, '42501', null, 'a9');

-- ── b. a sold lead: not a client yet, books on the client's clock, 3 working days after the first payment ──
select pg_temp.own();
select pg_temp.lead(1, 'b', 'Rosa Marin', '+15125550101', 'NY', 'Mornings');
select pg_temp.be('b');
select is(public.old_call_preview(jsonb_build_object('lead_id', '1ead1281-0000-4000-8000-000000000001', 'draft', pg_temp.draft(), 'carrier', 'Zorro Mutual')) ->> 'tz', 'America/New_York', 'b2 her clock, from her state');
create temp table seen as select (public.old_call_preview(jsonb_build_object('lead_id', '1ead1281-0000-4000-8000-000000000001', 'draft', pg_temp.draft(), 'carrier', 'Zorro Mutual')) ->> 'at')::timestamptz as at;
grant all on seen to public;
select is(public.deal_submit(pg_temp.d(1), pg_temp.f('Rosa Marin', '{"lead_id": "1ead1281-0000-4000-8000-000000000001"}')) -> 'old_card' -> 'call' ->> 'moved', 'false', 'b3 the deal comes back with its call');
select is(public.deal_submit(pg_temp.d(1), pg_temp.f('Rosa Marin', '{"lead_id": "1ead1281-0000-4000-8000-000000000001"}')) ->> 'again', 'true', 'b4 a double tap');
select pg_temp.own();
select is((select at from seen), pg_temp.at_(public.old_call_days(pg_temp.draft(), 3), '08:00', 'America/New_York'), 'b5 the time that showed: 8 AM her time, 3 working days after');
select is((pg_temp.call('b', 'Rosa') ->> 'at')::timestamptz, (select at from seen), 'b6 is the time that was booked');
select is(pg_temp.call('b', 'Rosa') ->> 'n', '1', 'b7 one call');
select is(pg_temp.call('b', 'Rosa') ->> 'label', 'Cancel Rosa''s old policy', 'b8 its name');
select is(pg_temp.call('b', 'Rosa') ->> 'who', 'Rosa Marin', 'b9 whose');
select is((pg_temp.row_('b', 'Rosa')).lead_id::text, '1ead1281-0000-4000-8000-000000000001', 'b10 linked to the lead');
select is((pg_temp.row_('b', 'Rosa')).old_num, null, 'b11 the old policy number is never asked for');
select is(pg_temp.bells('b', 'Rosa'), 0, 'b12 they did it themselves, so no bell');
select pg_temp.be('b');
select throws_ok(format($$ select public.agent_book_client_call(%L, %L) $$, (public.my_deals() -> 'deals' -> 0 ->> 'policy_id'), (select at + interval '10 minutes' from seen)), '22023', null, 'b13 nothing else goes on that time');

-- ── c. no lead, a second sale at the same time of day: the next open slot; the answer No ──
select is(public.deal_submit(pg_temp.d(2), pg_temp.f('Carl Null', '{"phone": "5125550102"}', '{"yes": true, "carrier": "Zorro Mutual", "best": "evening"}')) ->> 'old', 'yes', 'c1');
select is(public.deal_submit(pg_temp.d(3), pg_temp.f('Nora Nope', '{"phone": "5125550103"}', '{"yes": false}')) ->> 'old', 'no', 'c2 No is kept');
select throws_ok($$ select public.deal_submit(pg_temp.d(4), pg_temp.f('No Carrier', '{}', '{"yes": true}')) $$, '22023', 'Pick the old carrier', 'c3 Yes needs the old carrier');
select pg_temp.own();
select is((pg_temp.call('b', 'Carl') ->> 'at')::timestamptz, pg_temp.at_(public.old_call_days(pg_temp.draft(), 3), '17:00'), 'c4 evening, the agent''s clock when we don''t know theirs');
select is(pg_temp.call('b', 'Nora'), null, 'c5 No books nothing');
select is((select count(*)::int from public.deals where id = pg_temp.d(4)), 0, 'c6 and a refusal saves nothing');
select pg_temp.be('b');
select public.deal_submit(pg_temp.d(5), pg_temp.f('Eva Evening', '{"phone": "5125550105"}', '{"yes": true, "carrier": "Zorro Mutual", "best": "evening"}'));
select pg_temp.own();
select is((pg_temp.call('b', 'Eva') ->> 'at')::timestamptz, pg_temp.at_(public.old_call_days(pg_temp.draft(), 3), '18:00'), 'c7 an hour clear of the one before');

-- ── d. waiting on the carrier: saved, then booked when it's approved; the date moves; taken back ──
select pg_temp.be('b');
select public.deal_submit(pg_temp.d(6), pg_temp.f('Will Wait', '{"phone": "5125550106", "approved": false, "draft": null}'));
select is(pg_temp.item('Will') ->> 'want', 'true', 'd1 saved');
select is(pg_temp.item('Will') -> 'call', 'null'::jsonb, 'd2 no call without a date');
select public.deal_approved(pg_temp.d(6), pg_temp.draft());
select isnt(pg_temp.item('Will') -> 'call' ->> 'at', null, 'd3 approved: it''s booked');
select public.deal_change(pg_temp.d(6), pg_temp.f('Will Wait', jsonb_build_object('phone', '5125550106', 'draft', pg_temp.draft() + 14)) - 'old');
select pg_temp.own();
select is(((pg_temp.call('b', 'Will') ->> 'at')::timestamptz at time zone 'America/Chicago')::date, public.old_call_days(pg_temp.draft() + 14, 3), 'd4 a later first payment moves it');
select pg_temp.be('b');
select public.deal_take_back(pg_temp.d(6));
select pg_temp.own();
select is(pg_temp.call('b', 'Will'), null, 'd5 taken back: the call is gone');
select is((select count(*)::int from public.old_policies where first = 'Will'), 0, 'd6 and the old policy with it');
-- typed in WhatsApp: nobody tapped, so they get a bell
select pg_temp.be('b');
select public.deal_submit(pg_temp.d(7), pg_temp.f('Tess Typed', '{"phone": "5125550107", "approved": false, "draft": null}'));
select pg_temp.own();
update public.deals set status = 'approved', at = now(), draft_date = pg_temp.draft() where id = pg_temp.d(7);
select isnt(pg_temp.call('b', 'Tess'), null, 'd7 approved by a typed post');
select is(pg_temp.bells('b', 'call to cancel Tess T.''s old policy is booked'), 1, 'd8 and they hear about it');

-- ── e. Not yet, three times, then they pick ──
select pg_temp.be('b');
create temp table m (n int, at timestamptz); grant all on m to public;
insert into m select 0, (pg_temp.item('Tess') -> 'call' ->> 'at')::timestamptz;
select public.old_policy_act((pg_temp.item('Tess') ->> 'id')::uuid, 'not_yet', jsonb_build_object('at', (select at from m where n = 0)));
select public.old_policy_act((pg_temp.item('Tess') ->> 'id')::uuid, 'not_yet', jsonb_build_object('at', (select at from m where n = 0)));
insert into m select 1, (pg_temp.item('Tess') -> 'call' ->> 'at')::timestamptz;
select is(pg_temp.item('Tess') ->> 'moves', '1', 'e1 a double tap moves it once');
select is(pg_temp.item('Tess') -> 'call' ->> 'moved', 'true', 'e2 it says moved');
select public.old_policy_act((pg_temp.item('Tess') ->> 'id')::uuid, 'not_yet', '{}'); select public.old_policy_act((pg_temp.item('Tess') ->> 'id')::uuid, 'not_yet', '{}');
select is(pg_temp.item('Tess') ->> 'moves', '3', 'e3 three moves');
select isnt(pg_temp.item('Tess') -> 'call' ->> 'at', null, 'e4 still booked');
select public.old_policy_act((pg_temp.item('Tess') ->> 'id')::uuid, 'not_yet', '{}');
select is(pg_temp.item('Tess') ->> 'pick', 'unpaid', 'e5 then they pick the day');
select is(pg_temp.item('Tess') -> 'call', 'null'::jsonb, 'e6 and nothing is booked');
select throws_ok(format($$ select public.old_policy_act(%L, 'pick', '{"at": "%s"}') $$, pg_temp.item('Tess') ->> 'id', now() - interval '1 day'), '22023', 'Pick a time at least 15 minutes ahead', 'e7');
select throws_ok(format($$ select public.old_policy_act(%L, 'pick', '{"at": "%s"}') $$, pg_temp.item('Tess') ->> 'id', pg_temp.at_(current_date + 3, '03:00')), '22023', 'That time is outside your hours or on a blocked day', 'e8');
select throws_ok(format($$ select public.old_policy_act(%L, 'pick', '{"at": "%s"}') $$, pg_temp.item('Tess') ->> 'id', pg_temp.call('b', 'Eva') ->> 'at'), '22023', 'That time is within 30 minutes of another call. Pick another time.', 'e9');
select lives_ok(format($$ select public.old_policy_act(%L, 'pick', '{"at": "%s"}') $$, pg_temp.item('Tess') ->> 'id', pg_temp.at_(current_date + 30, '15:00')), 'e10 they pick');
select is((pg_temp.item('Tess') -> 'call' ->> 'at')::timestamptz, pg_temp.at_(current_date + 30, '15:00'), 'e11 that day');
select is(pg_temp.item('Tess') ->> 'pick', null, 'e12');
select pg_temp.own();
select is(((select at from m where n = 1) at time zone 'America/Chicago')::date, public.old_call_days(((select at from m where n = 0) at time zone 'America/Chicago')::date, 3), 'e13 3 working days on');

-- ── f. paid early, Didn't answer, cancelled, keeping it, undone ──
select pg_temp.be('b');
select public.old_policy_act((pg_temp.item('Rosa') ->> 'id')::uuid, 'dates', jsonb_build_object('issued', current_date - 2, 'paid', current_date - 1));
select is(pg_temp.item('Rosa') ->> 'state', 'ok', 'f1 paid early');
select is((pg_temp.item('Rosa') -> 'call' ->> 'at')::timestamptz, (select at from seen), 'f2 the booked time stays');
select public.old_policy_act((pg_temp.item('Rosa') ->> 'id')::uuid, 'no_answer', '{}');
select is(pg_temp.item('Rosa') ->> 'misses', '1', 'f3 didn''t answer');
select pg_temp.own();
select is(((pg_temp.call('b', 'Rosa') ->> 'at')::timestamptz at time zone 'America/New_York')::date, public.old_call_days(((select at from seen) at time zone 'America/New_York')::date, 1), 'f4 the next working day');
select pg_temp.be('b');
select public.old_policy_act((pg_temp.item('Rosa') ->> 'id')::uuid, 'told', '{"kind": "booked"}');
select is(pg_temp.item('Rosa') ->> 'told', 'true', 'f5 they opened a text about this time');
select public.old_policy_act((pg_temp.item('Rosa') ->> 'id')::uuid, 'no_answer', '{}');
select is(pg_temp.item('Rosa') ->> 'told', 'false', 'f6 a new time hasn''t been told');
select is(pg_temp.item('Rosa') ->> 'told_other', 'true', 'f7 but the one before was: the words say moved');
select public.old_policy_act((pg_temp.item('Rosa') ->> 'id')::uuid, 'no_answer', '{}'); select public.old_policy_act((pg_temp.item('Rosa') ->> 'id')::uuid, 'no_answer', '{}');
select is(pg_temp.item('Rosa') ->> 'pick', 'noanswer', 'f8 the 4th time they pick');
select public.old_policy_act((pg_temp.item('Rosa') ->> 'id')::uuid, 'pick', jsonb_build_object('at', pg_temp.at_(current_date + 31, '15:00')));
select public.old_policy_act((pg_temp.item('Rosa') ->> 'id')::uuid, 'keep', '{}');
select pg_temp.own(); select is(pg_temp.call('b', 'Rosa'), null, 'f9 keeping the old one: the call is off');
select pg_temp.be('b'); select public.old_policy_act((pg_temp.item('Rosa') ->> 'id')::uuid, 'cancel', '{}');
select pg_temp.own(); select isnt(pg_temp.call('b', 'Rosa'), null, 'f10 cancel it after all: booked again');
select pg_temp.be('b'); select public.old_policy_act((pg_temp.item('Rosa') ->> 'id')::uuid, 'done', jsonb_build_object('on', current_date - 1));
select pg_temp.own(); select is(pg_temp.call('b', 'Rosa'), null, 'f11 it''s cancelled: the call is off');

-- ── g. two old policies are one call ──
select pg_temp.be('b');
select public.old_policy_act((pg_temp.item('Carl') ->> 'id')::uuid, 'add', '{"carrier": "Second Mutual"}');
select pg_temp.own();
select is((select count(*)::int from public.agent_calendar_calls c join public.old_policies o on o.id = c.old_id where o.first = 'Carl' and c.cancelled_at is null), 1, 'g1 one call for both');
select pg_temp.be('b'); select public.old_policy_act((pg_temp.row_('b', 'Carl')).id, 'done', jsonb_build_object('on', current_date - 1, 'early', 'true'));
select pg_temp.own();
select is((select o.main from public.agent_calendar_calls c join public.old_policies o on o.id = c.old_id where o.first = 'Carl' and c.cancelled_at is null), false, 'g2 the first is cancelled: the call is still there for the second');
update public.old_policies set kept_at = now() where first = 'Carl' and not main;
select is((select count(*)::int from public.agent_calendar_calls c join public.old_policies o on o.id = c.old_id where o.first = 'Carl' and c.cancelled_at is null), 0, 'g3 none left: it''s off');

-- ── h. declined by Eterna or the carrier: off, and told why; paid after all: booked again ──
select public.old_policy_heard((pg_temp.row_('b', 'Eva')).policy_id, 'eterna', '{"bad": "declined"}');
select is(pg_temp.call('b', 'Eva'), null, 'h1 declined: the call is off');
select is((select count(*)::int from public.notifications where profile_id = pg_temp.u('b') and title ~ 'Don''t cancel Eva' and detail ~ 'was declined.*off your calendar'), 1, 'h2 and they''re told why');
select public.old_policy_heard((pg_temp.row_('b', 'Eva')).policy_id, 'eterna', '{"good": true}');
select isnt(pg_temp.call('b', 'Eva'), null, 'h3 it came back: so does the call');

-- ── i. the day before ──
create function pg_temp.near_(f text) returns void language sql security definer as $$ update public.agent_calendar_calls set moved_at = now(), at = pg_temp.at_(public.old_call_days(current_date, 1), '14:00') where old_id = (pg_temp.row_('b', f)).id and cancelled_at is null $$;
select pg_temp.near_('Eva');
select public.old_policy_daily(); select public.old_policy_daily();
select is(pg_temp.bells('b', 'Did Eva E.''s first payment go through'), 1, 'i1 asked once, the working day before');
select is(pg_temp.bells('b', 'new policy paid yet'), 0, 'i2 and not P1250''s question too');
select pg_temp.be('b'); select is(pg_temp.item('Eva') ->> 'ask', 'true', 'i3 the card asks as well');
select pg_temp.own();
select public.old_policy_heard((pg_temp.row_('b', 'Eva')).policy_id, 'eterna', jsonb_build_object('issued', current_date - 6, 'paid', current_date - 5));
update public.old_policies set ok_at = now() - interval '9 days' where first = 'Eva';
select public.old_policy_daily();
select is(pg_temp.bells('b', 'Eva E. may be paying for two'), 0, 'i4 quiet while a call is booked');
select pg_temp.be('b'); select is(pg_temp.item('Eva') ->> 'ask', 'false', 'i5 paid: nothing to ask');
select pg_temp.own();
update public.agent_calendar_calls set at = now() - interval '3 days' where old_id = (pg_temp.row_('b', 'Eva')).id and cancelled_at is null;
select public.old_policy_daily();
select is(pg_temp.bells('b', 'Eva E. may be paying for two'), 1, 'i6 the call has been and gone: now it says so');

-- ── j. hours: their own, the old carrier's when verified, a full week ──
insert into public.agent_working_hours (agent_id, weekday, start_time, end_time) select pg_temp.u('d'), w, '09:00', '12:00' from generate_series(1, 5) w;
insert into public.carriers (name, hours, hours_tz, hours_status, service_phone) values ('Verified Life', '{"mon":{"open":"10:00","close":"11:00"},"tue":{"open":"10:00","close":"11:00"},"wed":{"open":"10:00","close":"11:00"},"thu":{"open":"10:00","close":"11:00"},"fri":{"open":"10:00","close":"11:00"}}', 'America/Chicago', 'verified', '8005550100'),
  ('Guessed Life', '{"mon":{"open":"10:00","close":"11:00"}}', 'America/Chicago', 'ai', '8005550101') on conflict do nothing;
select is(public.old_call_slot(pg_temp.u('d'), pg_temp.draft(), 'evening', 'America/Chicago', 'IL', null), pg_temp.at_(public.old_call_days(pg_temp.draft() - 1, 1), '09:00'), 'j1 evening is outside their hours: the first time inside them');
select is(public.old_call_slot(pg_temp.u('d'), pg_temp.draft(), 'evening', 'America/Chicago', 'IL', 'Verified Life'), pg_temp.at_(public.old_call_days(pg_temp.draft() - 1, 1), '10:00'), 'j2 the old carrier''s checked hours win');
select is(public.old_call_slot(pg_temp.u('d'), pg_temp.draft(), 'evening', 'America/Chicago', 'IL', 'Guessed Life'), pg_temp.at_(public.old_call_days(pg_temp.draft() - 1, 1), '09:00'), 'j3 hours nobody checked don''t count');
select is(public.old_call_slot(pg_temp.u('d'), pg_temp.draft(), 'morning', 'America/Los_Angeles', 'CA', null), pg_temp.at_(public.old_call_days(pg_temp.draft() - 1, 1), '08:00', 'America/Los_Angeles'), 'j4 never before 8 AM on the client''s clock');
insert into public.agent_blocked_days (agent_id, day) select pg_temp.u('d'), current_date + g from generate_series(0, 40) g;
select is(public.old_call_slot(pg_temp.u('d'), pg_temp.draft(), 'morning', 'America/Chicago', 'IL', null), null, 'j5 nothing open in 7 days');
select pg_temp.be('d');
select is(public.old_call_preview(jsonb_build_object('draft', pg_temp.draft(), 'state', 'IL')) ->> 'full', 'true', 'j6 it says so before saving');
select is(public.deal_submit(pg_temp.d(20), pg_temp.f('Full Week', '{"phone": "5125550120"}')) -> 'old_card' ->> 'pick', 'full', 'j7 the deal saves, and they pick');
select pg_temp.own();
select is(public.old_call_days('2027-01-08', 1), '2027-01-11'::date, 'j8 Friday to Monday'); select is(public.old_call_days('2027-01-11', -1), '2027-01-08'::date, 'j9 and back');
select is(public.old_call_days('2027-01-09', 3), '2027-01-13'::date, 'j10 from a Saturday');

-- ── k. Servicing: our team makes the call ──
update public.profiles set has_servicing = true, billing_exempt = true where id = pg_temp.u('e');
select is(public.save_serves(pg_temp.u('e')), true, 'k0');
select pg_temp.be('e');
select is(public.old_call_preview(jsonb_build_object('draft', pg_temp.draft())) ->> 'ours', 'true', 'k1 it says our team');
select public.deal_submit(pg_temp.d(30), pg_temp.f('Sue Served', '{"phone": "5125550130"}'));
select pg_temp.own();
select isnt((pg_temp.row_('e', 'Sue')).id, null, 'k2 saved'); select is(pg_temp.call('e', 'Sue'), null, 'k3 no call for the agent');

-- ── l. on its own (Athena), and somebody else's ──
select pg_temp.lead(40, 'b', 'Lou Later', '+15125550140', 'IL', 'Afternoon'); update public.leads set outcome = 'sold', outcome_at = now(), inbound_stage = 'sold', sale_carrier = 'Americo' where id = '1ead1281-0000-4000-8000-000000000040';
select pg_temp.be('d');
select throws_ok($$ select public.old_call_answer('{"lead_id": "1ead1281-0000-4000-8000-000000000040", "old": {"yes": true, "carrier": "Zorro Mutual"}}') $$, '42501', null, 'l1 not somebody else''s lead');
select pg_temp.be('b');
select lives_ok(format($$ select public.old_call_answer('{"lead_id": "1ead1281-0000-4000-8000-000000000040", "draft": "%s", "old": {"yes": true, "carrier": "Zorro Mutual"}}') $$, pg_temp.draft()), 'l2');
select lives_ok(format($$ select public.old_call_answer('{"lead_id": "1ead1281-0000-4000-8000-000000000040", "draft": "%s", "old": {"yes": true, "carrier": "Zorro Mutual"}}') $$, pg_temp.draft()), 'l3 twice');
select pg_temp.own();
select is(pg_temp.call('b', 'Lou') ->> 'n', '1', 'l4 one call'); select is((select count(*)::int from public.old_policies where first = 'Lou'), 1, 'l5 one old policy');
-- taken off by hand, and put back
select pg_temp.be('b');
select public.old_policy_act((pg_temp.row_('b', 'Lou')).id, 'off');
select is(pg_temp.item('Lou') ->> 'call', null, 'l7 off the calendar'); select is(pg_temp.item('Lou') ->> 'can', 'true', 'l8 and it can go back on');
select pg_temp.own(); select public.old_policy_daily(); select pg_temp.be('b');
select is(pg_temp.item('Lou') ->> 'call', null, 'l9 the morning job leaves it off');
select public.old_policy_act((pg_temp.row_('b', 'Lou')).id, 'pick', jsonb_build_object('at', pg_temp.at_(pg_temp.wd(pg_temp.draft(), 4), '09:00')));
select isnt(pg_temp.item('Lou') ->> 'call', null, 'l10 booked again');
select is(public.old_call_preview('{"state": "IL"}') ->> 'at', null, 'l11 no first draft date: no time, and an answer');
select is(pg_temp.wd(null, 3), null, 'l12 no day: no loop');
select pg_temp.be('d');
select throws_ok(format($$ select public.old_policy_act(%L, 'not_yet', '{}') $$, (pg_temp.row_('b', 'Lou')).id), '42501', null, 'l6 nobody moves another agent''s call');

-- ── m. new teams, and the account deleted ──
select pg_temp.own();
update public.app_settings set same_for_all = true where id = 1;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values ('b1281000-0000-4000-8000-000000000003', 'New', pg_temp.u('d'), pg_temp.u('d'), 'agency', 'active', true);
select is((select is_on from public.old_call_teams where team_id = 'b1281000-0000-4000-8000-000000000003'), true, 'm1 a new team starts with it');
update public.profiles set deleted_at = now(), is_active = false where id = pg_temp.u('b');
select is(public.old_call_on(pg_temp.u('b')), false, 'm2 deleted: off');
select public.old_policy_daily();
select is((select count(*)::int from public.agent_calendar_calls where agent_id = pg_temp.u('b') and old_id is not null and cancelled_at is null and done_at is null), 0, 'm3 no cancel call is left');
select * from finish();
rollback;
