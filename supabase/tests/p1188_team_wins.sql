-- p1188_team_wins — pgTAP checks for 342_p1188_team_wins.sql: WhatsApp deals become team wins, counted once next to a
-- portal Sold, matched to the agent by verified cell (or a leader's link), deletable by leaders only, never readable
-- by anyone directly; the Discord board's periods are Central time; the bot's functions are service role only.
--
-- RUN: `npm run test:sql -- supabase/tests/p1188_team_wins.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

-- Lee leads Saint Imperial (house); Ben + Dee are on it. Oscar owns Rivera Agency. Ben's verified cell = +15125550111.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1188000-0000-4000-8000-00000000000a'::uuid, 'p1188_lee@example.invalid', 'Lee Leader'),
               ('a1188000-0000-4000-8000-00000000000b'::uuid, 'p1188_ben@example.invalid', 'Ben Agent'),
               ('a1188000-0000-4000-8000-00000000000d'::uuid, 'p1188_dee@example.invalid', 'Dee Roos'),
               ('a1188000-0000-4000-8000-00000000000e'::uuid, 'p1188_oscar@example.invalid', 'Oscar Owner')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none'
 where id::text like 'a1188000-%';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_bot() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;

select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon, service_role;

insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1188000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1188000-0000-4000-8000-00000000000a', 'a1188000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '1 year'),
  ('b1188000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1188000-0000-4000-8000-00000000000e', 'a1188000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
-- the replayed database may already hold another house team; make ours the one the bot picks
update public.agent_teams set created_at = now() where kind = 'house' and id <> 'b1188000-0000-4000-8000-000000000001';
select public.agent_team_put('a1188000-0000-4000-8000-00000000000a', 'b1188000-0000-4000-8000-000000000001', 'leader', 'a1188000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1188000-0000-4000-8000-00000000000b', 'b1188000-0000-4000-8000-000000000001', 'admin', 'a1188000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1188000-0000-4000-8000-00000000000d', 'b1188000-0000-4000-8000-000000000001', 'admin', 'a1188000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1188000-0000-4000-8000-00000000000e', 'b1188000-0000-4000-8000-000000000002', 'leader', 'a1188000-0000-4000-8000-00000000000e');
insert into public.deedstone_agent_lines (agent_id, call_phone, call_phone_at) values ('a1188000-0000-4000-8000-00000000000b', '+15125550111', now())
on conflict (agent_id) do update set call_phone = excluded.call_phone;

-- Ben marked a lead Sold in the portal 2 hours ago: $1,440 AP.
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id,
                          inbound_stage, outcome, outcome_at, sale_ap, sale_carrier, sale_product, created_at)
values ('c1188000-0000-4000-8000-000000000001', 'Lead', 'Mary Client', '+15125511881', 'TX', 'mortgage_protection', 'meta',
        'a1188000-0000-4000-8000-00000000000b', 'sold', 'sold', now() - interval '2 hours', 1440, null, null, now() - interval '3 days');

-- ── a. nobody reads or writes it directly; the bot's functions are service role only ───────────────────────────────
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
select throws_ok($$ select * from public.team_wins $$, '42501', null, 'a1 a leader can''t read team_wins directly');
select throws_ok($$ select * from public.team_wa_senders $$, '42501', null, 'a2 nor team_wa_senders');
select throws_ok($$ select * from public.team_bot_state $$, '42501', null, 'a3 nor team_bot_state');
select throws_ok($$ select public.team_win_sync(null, 'X1', '+15125550111', 'Ben', now(), '[]') $$, '42501', null, 'a4 a signed-in user can''t post a win');
select throws_ok($$ select public.team_board(null) $$, '42501', null, 'a5 nor read the bot board');
select throws_ok($$ select public.team_bot_alert('x', 'y') $$, '42501', null, 'a6 nor raise a bot alert');
select throws_ok($$ select * from public.team_sales_all('b1188000-0000-4000-8000-000000000001') $$, '42501', null, 'a7 the internal sales read is not callable');
select pg_temp.as_anon();
select throws_ok($$ select public.team_win_delete('c1188000-0000-4000-8000-000000000001') $$, '42501', null, 'a8 signed out: no delete');

-- ── b. the bot posts deals ─────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_bot();
-- Ben posts the same $1,440 deal in WhatsApp 1 hour later (matches his portal Sold) → one win, both sources.
insert into r select 'b1', public.team_win_sync(null, 'WAMSG1', '+15125550111', 'Benny 🔥', now() - interval '1 hour',
  '[{"carrier":"Mutual of Omaha","product":"Final expense","ap":1440}]');
select is((select v->0->>'state' from r where k = 'b1'), 'new', 'b1 a new post is new');
select is((select v->0->>'name' from r where k = 'b1'), 'Ben A.', 'b2 matched by verified cell: shown as "Ben A."');
insert into r select 'b3', public.team_win_sync(null, 'WAMSG1', '+15125550111', 'Benny 🔥', now() - interval '1 hour',
  '[{"carrier":"Mutual of Omaha","product":"Final expense","ap":1440}]');
select is((select v->0->>'state' from r where k = 'b3'), 'same', 'b3 the same post again changes nothing (no double post on restart)');
-- An unknown number posts two deals in one message.
insert into r select 'b4', public.team_win_sync(null, 'WAMSG2', '+15125550999', 'Roos', now() - interval '30 minutes',
  '[{"carrier":"Americo","product":"IUL","ap":2400},{"carrier":"Aetna","product":"Final expense","ap":900}]');
select is((select jsonb_array_length(v) from r where k = 'b4'), 2, 'b4 two deals in one post → two wins');
select is((select v->0->>'name' from r where k = 'b4'), 'Roos', 'b5 unmatched sender shows by WhatsApp name');
select is((select (v->0->>'matched')::boolean from r where k = 'b4'), false, 'b6 and is marked unmatched');
-- Roos edits the post down to one deal at $1,000.
insert into r select 'b7', public.team_win_sync(null, 'WAMSG2', '+15125550999', 'Roos', now() - interval '30 minutes',
  '[{"carrier":"Americo","product":"IUL","ap":1000}]');
select is((select v->0->>'state' from r where k = 'b7'), 'changed', 'b7 an edited AP is changed');
select is((select v->1->>'state' from r where k = 'b7'), 'gone', 'b8 the deal the edit dropped is gone');
select is(public.team_win_sync(null, 'WAMSG3', '+15125550111', 'Ben', now(), '[{"ap":"abc"}]')->0->>'ap', null, 'b9 a bad AP is stored as no AP');
select is((public.team_win_revoke('WAMSG3')->0->>'state'), 'gone', 'b10 the sender deleted the post → gone');
select throws_ok($$ select public.team_win_sync(null, 'WAMSG4', '+1512', 'x', now(), '[1,2,3,4,5,6,7,8,9,10,11]') $$, '22023', null, 'b11 at most 10 deals a post');

-- ── c. counted once, everywhere ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_owner();
select is((select count(*)::int from public.team_sales_all('b1188000-0000-4000-8000-000000000001') where agent = 'a1188000-0000-4000-8000-00000000000b'),
          1, 'c1 Ben''s portal Sold + WhatsApp post of the same AP within 24h = one sale');
select is((select sources from public.team_sales_all('b1188000-0000-4000-8000-000000000001') where agent = 'a1188000-0000-4000-8000-00000000000b'),
          array['portal', 'whatsapp'], 'c2 that one sale shows both sources');
select is((select carrier from public.team_sales_all('b1188000-0000-4000-8000-000000000001') where agent = 'a1188000-0000-4000-8000-00000000000b'),
          'Mutual of Omaha', 'c3 carrier filled from WhatsApp when the portal sale had none');
-- A WhatsApp deal 3 days from the portal sale is a different sale.
select pg_temp.as_bot();
select public.team_win_sync(null, 'WAMSG5', '+15125550111', 'Ben', now() - interval '3 days', '[{"carrier":"Aetna","ap":1440}]');
select pg_temp.as_owner();
select is((select count(*)::int from public.team_sales_all('b1188000-0000-4000-8000-000000000001') where agent = 'a1188000-0000-4000-8000-00000000000b'),
          2, 'c4 same AP but 3 days apart = two sales');

select pg_temp.as_user('a1188000-0000-4000-8000-00000000000d');
insert into r select 'mp', public.team_member_page();
select is((select (a->'month'->>'ap')::numeric from r, jsonb_array_elements(v->'agents') a where k = 'mp' and a->>'name' = 'Ben A.'),
          2880::numeric, 'c5 member page: Ben''s month AP = 1440 (once) + 1440 (the other deal)');
select is((select count(*)::int from r, jsonb_array_elements(v->'wins') w where k = 'mp' and w->>'name' = 'Ben A.'), 2, 'c6 member wins list Ben twice, not three times');
select ok((select bool_and(not (w ? 'win_id')) from r, jsonb_array_elements(v->'wins') w where k = 'mp'), 'c7 members never get win ids');
select ok((select bool_and(coalesce((w->>'unmatched')::boolean, false) = false) from r, jsonb_array_elements(v->'wins') w where k = 'mp'), 'c8 members never see unmatched WhatsApp names');

select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
insert into r select 'lp', public.team_page();
select is((select (a->'month'->>'sales')::int from r, jsonb_array_elements(v->'agents') a where k = 'lp' and a->>'agent_id' = 'a1188000-0000-4000-8000-00000000000b'),
          2, 'c9 leader page: Ben 2 sales this month, not 3');
select is((select jsonb_array_length(v->'unmatched') from r where k = 'lp'), 1, 'c10 leader sees one unmatched WhatsApp name');
select is((select v->'unmatched'->0->>'ends' from r where k = 'lp'), '0999', 'c11 shown with the last 4 of its number');
select ok((select bool_or(coalesce((w->>'unmatched')::boolean, false)) from r, jsonb_array_elements(v->'wins') w where k = 'lp'), 'c12 leader wins include the unmatched win');

-- ── d. the Discord board ───────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_bot();
insert into r select 'bd', public.team_board(null);
select is((select v->>'team' from r where k = 'bd'), 'Saint Imperial', 'd1 the board is our house team''s');
select is((select v->'today'->0->>'name' from r where k = 'bd'), 'Ben A.', 'd2 today #1 = Ben ($1,440 beats Roos $1,000)');
select is((select v->'today'->1->>'name' from r where k = 'bd'), 'Roos', 'd3 an unmatched WhatsApp name still counts on Discord');
select is((select (v->'today'->0->>'deals')::int from r where k = 'bd'), 1, 'd4 Ben''s portal + WhatsApp deal counts once');
select is((select v->>'tz' from r where k = 'bd'), 'America/Chicago', 'd5 days are Central time');

-- ── e. leader tools ────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_wa_link('+15125550999', 'a1188000-0000-4000-8000-00000000000d') $$, '42501', 'Team leaders only', 'e1 a member can''t link names');
select throws_ok(format($$ select public.team_win_delete(%L) $$, (select (v->0->>'id') from r where k = 'b7')), '42501', 'Team leaders only', 'e2 a member can''t delete a win');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000e');
select throws_ok(format($$ select public.team_win_delete(%L) $$, (select (v->0->>'id') from r where k = 'b7')), '42501', 'Team leaders only', 'e3 another team''s owner can''t delete it');
select throws_ok($$ select public.team_wa_link('+15125550999', 'a1188000-0000-4000-8000-00000000000d') $$, 'P0001', null, 'e4 nor link a name from our group');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
select is((public.team_wa_link('+15125550999', 'a1188000-0000-4000-8000-00000000000d')->>'deals')::int, 2, 'e5 leader links Roos → Dee: her 2 wins move to Dee');
select pg_temp.as_bot();
select is(public.team_win_sync(null, 'WAMSG6', '+15125550999', 'Roos', now(), '[{"ap":500}]')->0->>'name', 'Dee R.', 'e6 her next post matches Dee automatically');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
select is(public.team_win_delete((select (v->0->>'id')::uuid from r where k = 'b7'))->>'ok', 'true', 'e7 leader deletes a wrong win');
select pg_temp.as_bot();
select is((select jsonb_array_length(public.team_bot_todo(null)->'remove')), 0, 'e8 nothing to take off Discord yet (it was never posted)');
select public.team_win_discord((select (v->0->>'id')::uuid from r where k = 'b1'), '123456789012345678', 'posted');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
select public.team_win_delete((select (v->0->>'id')::uuid from r where k = 'b1'));
select pg_temp.as_bot();
select is((public.team_bot_todo(null)->'remove'->0->>'discord_message_id'), '123456789012345678', 'e9 a deleted, posted win is on the bot''s take-down list');
select is(public.team_win_sync(null, 'WAMSG1', '+15125550111', 'Ben', now() - interval '1 hour', '[{"ap":1440}]')->0->>'state', 'deleted', 'e10 an edit never brings back a win a leader deleted');

select * from finish();
rollback;
