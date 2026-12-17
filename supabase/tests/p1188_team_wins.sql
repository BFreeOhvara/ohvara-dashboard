-- p1188_team_wins — pgTAP checks for 343_p1188_team_wins.sql: WhatsApp deals become team wins. Every sender is tracked by
-- number from their first deal and counts on the boards right away under the real name a leader sets (their WhatsApp
-- name until then). When an agent on the team verifies that number, every past deal is theirs, counted once next to a
-- portal Sold. Leaders can link by hand. Leader tools are leaders only; nobody reads the tables; the bot is service role.
--
-- RUN: `npm run test:sql -- supabase/tests/p1188_team_wins.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(75);

-- Lee leads Saint Imperial (house); Ben + Dee are on it. Oscar owns Rivera Agency. Rae signs up later.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1188000-0000-4000-8000-00000000000a'::uuid, 'p1188_lee@example.invalid', 'Lee Leader'),
               ('a1188000-0000-4000-8000-00000000000b'::uuid, 'p1188_ben@example.invalid', 'Ben Agent'),
               ('a1188000-0000-4000-8000-00000000000d'::uuid, 'p1188_dee@example.invalid', 'Dee Roos'),
               ('a1188000-0000-4000-8000-00000000000e'::uuid, 'p1188_oscar@example.invalid', 'Oscar Owner'),
               ('a1188000-0000-4000-8000-00000000000f'::uuid, 'p1188_rae@example.invalid', 'Rae Newcomb')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null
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
select throws_ok($$ select * from public.team_wa_senders $$, '42501', null, 'a2 nor team_wa_senders (numbers)');
select throws_ok($$ select * from public.team_bot_state $$, '42501', null, 'a3 nor team_bot_state');
select throws_ok($$ select public.team_win_sync(null, 'X1', '+15125550111', 'Ben', now(), '[]') $$, '42501', null, 'a4 a signed-in user can''t post a win');
select throws_ok($$ select public.team_board(null) $$, '42501', null, 'a5 nor read the bot board');
select throws_ok($$ select public.team_bot_alert('x', 'y') $$, '42501', null, 'a6 nor raise a bot alert');
select throws_ok($$ select * from public.team_sales_all('b1188000-0000-4000-8000-000000000001') $$, '42501', null, 'a7 the internal sales read is not callable');
select throws_ok($$ select * from public.team_sender_deals('b1188000-0000-4000-8000-000000000001') $$, '42501', null, 'a8 nor the senders'' deals');
select pg_temp.as_anon();
select throws_ok($$ select public.team_win_delete('c1188000-0000-4000-8000-000000000001') $$, '42501', null, 'a9 signed out: no delete');
select throws_ok($$ select public.team_wa_name('+15125550999', 'X') $$, '42501', null, 'a10 signed out: no naming');

-- ── b. the bot posts deals; senders are tracked from their first deal ──────────────────────────────────────────────
select pg_temp.as_bot();
-- Ben posts the same $1,440 deal in WhatsApp 1 hour later (matches his portal Sold) → one win, both sources.
insert into r select 'b1', public.team_win_sync(null, 'WAMSG1', '+15125550111', 'Benny 🔥', now() - interval '1 hour',
  '[{"carrier":"Mutual of Omaha","product":"Final expense","ap":1440}]');
select is((select v->0->>'state' from r where k = 'b1'), 'new', 'b1 a new post is new');
select is((select v->0->>'name' from r where k = 'b1'), 'Ben A.', 'b2 matched by verified cell: shown as "Ben A."');
insert into r select 'b3', public.team_win_sync(null, 'WAMSG1', '+15125550111', 'Benny 🔥', now() - interval '1 hour',
  '[{"carrier":"Mutual of Omaha","product":"Final expense","ap":1440}]');
select is((select v->0->>'state' from r where k = 'b3'), 'same', 'b3 the same post again changes nothing (no double post on restart)');
-- A number with no Ohvara account posts two deals in one message.
insert into r select 'b4', public.team_win_sync(null, 'WAMSG2', '+15125550999', 'Roos 💸', now() - interval '30 minutes',
  '[{"carrier":"Americo","product":"IUL","ap":2400},{"carrier":"Aetna","product":"Final expense","ap":900}]');
select is((select jsonb_array_length(v) from r where k = 'b4'), 2, 'b4 two deals in one post → two wins');
select is((select v->0->>'name' from r where k = 'b4'), 'Roos 💸', 'b5 a sender with no name set shows by WhatsApp name');
select is((select (v->0->>'matched')::boolean from r where k = 'b4'), false, 'b6 and is not an agent');
select pg_temp.as_owner();
select is((select count(*)::int from public.team_wa_senders where sender_key = '+15125550999'), 1, 'b7 the number is tracked from its first deal');
select pg_temp.as_bot();
-- Roos edits the post down to one deal at $1,000.
insert into r select 'b8', public.team_win_sync(null, 'WAMSG2', '+15125550999', 'Roos 💸', now() - interval '30 minutes',
  '[{"carrier":"Americo","product":"IUL","ap":1000}]');
select is((select v->0->>'state' from r where k = 'b8'), 'changed', 'b8 an edited AP is changed');
select is((select v->1->>'state' from r where k = 'b8'), 'gone', 'b9 the deal the edit dropped is gone');
select is(public.team_win_sync(null, 'WAMSG3', '+15125550111', 'Ben', now(), '[{"ap":"abc"}]')->0->>'ap', null, 'b10 a bad AP is stored as no AP');
select is((public.team_win_revoke('WAMSG3')->0->>'state'), 'gone', 'b11 the sender deleted the post → gone');
select throws_ok($$ select public.team_win_sync(null, 'WAMSG4', '+1512', 'x', now(), '[1,2,3,4,5,6,7,8,9,10,11]') $$, '22023', null, 'b12 at most 10 deals a post');
select pg_temp.as_owner();
select is((select count(*)::int from public.team_wa_senders where sender_key = '+15125550222'), 0, 'b13 chatter (no deal) tracks nobody');

-- ── c. counted once, and senders count right away ──────────────────────────────────────────────────────────────────
select is((select count(*)::int from public.team_sales_all('b1188000-0000-4000-8000-000000000001') where agent = 'a1188000-0000-4000-8000-00000000000b'),
          1, 'c1 Ben''s portal Sold + WhatsApp post of the same AP within 24h = one sale');
select is((select sources from public.team_sales_all('b1188000-0000-4000-8000-000000000001') where agent = 'a1188000-0000-4000-8000-00000000000b'),
          array['portal', 'whatsapp'], 'c2 that one sale shows both sources');
select is((select carrier from public.team_sales_all('b1188000-0000-4000-8000-000000000001') where agent = 'a1188000-0000-4000-8000-00000000000b'),
          'Mutual of Omaha', 'c3 carrier filled from WhatsApp when the portal sale had none');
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
select is((select (s->'today'->>'ap')::numeric from r, jsonb_array_elements(v->'senders') s where k = 'mp' and s->>'name' = 'Roos 💸'),
          1000::numeric, 'c7 member board: the sender with no account counts right away');
select is((select (s->'today'->>'rank')::int from r, jsonb_array_elements(v->'senders') s where k = 'mp'), 2,
          'c8 and ranks on the same board (Ben $1,440 #1, Roos $1,000 #2)');
select ok((select bool_and(not (s ? 'sender_key') and s->>'id' like 'wa:%') from r, jsonb_array_elements(v->'senders') s where k = 'mp'), 'c9 members never get the number');
select ok((select bool_and(not (w ? 'win_id') and not (w ? 'sender_key')) from r, jsonb_array_elements(v->'wins') w where k = 'mp'), 'c10 nor win ids');
select is((select count(*)::int from r, jsonb_array_elements(v->'wins') w where k = 'mp' and w->>'name' = 'Roos 💸'), 1, 'c11 member wins include the sender''s deal');

select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
insert into r select 'lp', public.team_page();
select is((select (a->'month'->>'sales')::int from r, jsonb_array_elements(v->'agents') a where k = 'lp' and a->>'agent_id' = 'a1188000-0000-4000-8000-00000000000b'),
          2, 'c12 leader page: Ben 2 sales this month, not 3');
select is((select jsonb_array_length(v->'senders') from r where k = 'lp'), 1, 'c13 leader sees one sender who isn''t an agent');
select is((select v->'senders'->0->>'ends' from r where k = 'lp'), '0999', 'c14 shown with the last 4 of its number');
select is((select (v->'senders'->0->'month'->>'sales')::int from r where k = 'lp'), 1, 'c15 with their deals per period');
select is((select v->'linked'->0->>'how' from r where k = 'lp'), 'cell', 'c16 Ben''s number shows as linked by verified cell');

-- ── d. the Discord board ───────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_bot();
insert into r select 'bd', public.team_board(null);
select is((select v->>'team' from r where k = 'bd'), 'Saint Imperial', 'd1 the board is our house team''s');
select is((select v->'today'->0->>'name' from r where k = 'bd'), 'Ben A.', 'd2 today #1 = Ben ($1,440 beats Roos $1,000)');
select is((select v->'today'->1->>'name' from r where k = 'bd'), 'Roos 💸', 'd3 a sender with no account counts on Discord right away');
select is((select (v->'today'->0->>'deals')::int from r where k = 'bd'), 1, 'd4 Ben''s portal + WhatsApp deal counts once');
select is((select v->>'tz' from r where k = 'bd'), 'America/Chicago', 'd5 days are Central time');

-- ── e. a leader sets the real name once ────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_wa_name('+15125550999', 'Rosalind Smith') $$, '42501', 'Team leaders only', 'e1 a member can''t name senders');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000e');
select throws_ok($$ select public.team_wa_name('+15125550999', 'Rosalind Smith') $$, 'P0001', null, 'e2 another team''s owner can''t either');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.team_wa_name('+15125550999', '💸') $$, 'P0001', null, 'e3 a name needs letters');
select is(public.team_wa_name('+15125550999', '  Rosalind   Smith ')->>'name', 'Rosalind Smith', 'e4 the leader names Roos "Rosalind Smith"');
insert into r select 'lp2', public.team_page();
select is((select v->'senders'->0->>'name' from r where k = 'lp2'), 'Rosalind Smith', 'e5 leader page shows the real name');
select is((select v->'senders'->0->>'wa_name' from r where k = 'lp2'), 'Roos 💸', 'e6 with their WhatsApp name beside it');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000d');
select is((select s->>'name' from jsonb_array_elements(public.team_member_page()->'senders') s), 'Rosalind S.', 'e7 members see "Rosalind S.", never the nickname');
select pg_temp.as_bot();
select is(public.team_board(null)->'today'->1->>'name', 'Rosalind S.', 'e8 Discord board too');
-- her #wins post was made under the nickname: the bot is told to re-word it
select public.team_win_discord((select (v->0->>'id')::uuid from r where k = 'b8'), '223456789012345678', 'posted', 'Roos 💸');
select is((public.team_bot_todo(null)->'rename'->0->>'name'), 'Rosalind S.', 'e9 the old #wins post is on the bot''s re-word list');
select public.team_win_discord((select (v->0->>'id')::uuid from r where k = 'b8'), null, 'posted', 'Rosalind S.');
select is(jsonb_array_length(public.team_bot_todo(null)->'rename'), 0, 'e10 once re-worded, it''s off the list');

-- ── f. she signs up and verifies the same cell: her past deals are hers, counted once ──────────────────────────────
-- Rae marked her own $1,000 sale Sold in the portal too (an hour ago) before her cell was verified.
select pg_temp.as_owner();
select public.agent_team_put('a1188000-0000-4000-8000-00000000000f', 'b1188000-0000-4000-8000-000000000001', 'link', 'a1188000-0000-4000-8000-00000000000a');
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id,
                          inbound_stage, outcome, outcome_at, sale_ap, created_at)
values ('c1188000-0000-4000-8000-000000000002', 'Lead', 'Tom Client', '+15125511882', 'TX', 'mortgage_protection', 'meta',
        'a1188000-0000-4000-8000-00000000000f', 'sold', 'sold', now() - interval '1 hour', 1000, now() - interval '3 days');
select is((select count(*)::int from public.team_sender_deals('b1188000-0000-4000-8000-000000000001')), 1, 'f1 before she verifies: still a sender');
insert into public.deedstone_agent_lines (agent_id, call_phone, call_phone_at) values ('a1188000-0000-4000-8000-00000000000f', '+15125550999', now())
on conflict (agent_id) do update set call_phone = excluded.call_phone;
select is((select count(*)::int from public.team_sender_deals('b1188000-0000-4000-8000-000000000001')), 0, 'f2 after she verifies: no sender left');
select is((select count(*)::int from public.team_sales_all('b1188000-0000-4000-8000-000000000001') where agent = 'a1188000-0000-4000-8000-00000000000f'),
          1, 'f3 her WhatsApp deal + her portal Sold of the same $1,000 = one sale');
select is((select sources from public.team_sales_all('b1188000-0000-4000-8000-000000000001') where agent = 'a1188000-0000-4000-8000-00000000000f'),
          array['portal', 'whatsapp'], 'f4 with both sources');
select pg_temp.as_bot();
insert into r select 'bd2', public.team_board(null);
select is((select (b->>'deals')::int from r, jsonb_array_elements(v->'today') b where k = 'bd2' and b->>'name' = 'Rae N.'), 1, 'f5 Discord: Rae once, 1 deal');
select is((select count(*)::int from r, jsonb_array_elements(v->'today') b where k = 'bd2' and b->>'name' like 'Rosalind%'), 0, 'f6 and no "Rosalind S." row any more');
select is((public.team_bot_todo(null)->'rename'->0->>'name'), 'Rae N.', 'f7 her old #wins post is re-worded to her agent name');
select is(public.team_win_sync(null, 'WAMSG7', '+15125550999', 'Roos 💸', now(), '[{"ap":300}]')->0->>'name', 'Rae N.', 'f8 her next post shows as Rae N.');

-- ── g. a leader links a number to an agent by hand, and can undo it ─────────────────────────────────────────────────
select public.team_win_sync(null, 'WAMSG8', '+15125550888', 'Kay', now() - interval '10 minutes', '[{"ap":500}]');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_wa_link('+15125550888', 'a1188000-0000-4000-8000-00000000000d') $$, '42501', 'Team leaders only', 'g1 a member can''t link numbers');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000e');
select throws_ok($$ select public.team_wa_link('+15125550888', 'a1188000-0000-4000-8000-00000000000d') $$, 'P0001', null, 'g2 nor another team''s owner');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.team_wa_link('+15125550888', 'a1188000-0000-4000-8000-00000000000e') $$, 'P0001', 'Pick an agent on your team', 'g3 only to an agent on the team');
select is((public.team_wa_link('+15125550888', 'a1188000-0000-4000-8000-00000000000d')->>'deals')::int, 1, 'g4 leader links Kay → Dee');
select is((select (a->'today'->>'ap')::numeric from jsonb_array_elements(public.team_page()->'agents') a where a->>'agent_id' = 'a1188000-0000-4000-8000-00000000000d'),
          500::numeric, 'g5 Dee now has Kay''s $500');
select is((select l->>'how' from jsonb_array_elements(public.team_page()->'linked') l where l->>'sender_key' = '+15125550888'), 'hand', 'g6 shown as linked by hand');
select public.team_wa_link('+15125550888', null);
select is((select jsonb_array_length(public.team_page()->'senders')), 1, 'g7 unlinking puts Kay back as a sender');

-- ── h. deleting ────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000b');
select throws_ok(format($$ select public.team_win_delete(%L) $$, (select (v->0->>'id') from r where k = 'b8')), '42501', 'Team leaders only', 'h1 a member can''t delete a win');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000e');
select throws_ok(format($$ select public.team_win_delete(%L) $$, (select (v->0->>'id') from r where k = 'b8')), '42501', 'Team leaders only', 'h2 another team''s owner can''t delete it');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
select is(public.team_win_delete((select (v->0->>'id')::uuid from r where k = 'b8'))->>'ok', 'true', 'h3 leader deletes a wrong win');
select pg_temp.as_bot();
select is((public.team_bot_todo(null)->'remove'->0->>'discord_message_id'), '223456789012345678', 'h4 a deleted, posted win is on the bot''s take-down list');
select is(public.team_win_sync(null, 'WAMSG2', '+15125550999', 'Roos', now() - interval '30 minutes', '[{"ap":1000}]')->0->>'state', 'deleted', 'h5 an edit never brings back a win a leader deleted');
select is((select count(*)::int from public.team_sales_all('b1188000-0000-4000-8000-000000000001') where agent = 'a1188000-0000-4000-8000-00000000000f' and 'whatsapp' = any(sources) and ap = 1000),
          0, 'h6 the deleted deal no longer counts');

select * from finish();
rollback;
