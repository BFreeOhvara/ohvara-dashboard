begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

-- (same people/teams as p1188_team_wins.sql)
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

-- ── 348: who named it, unnamed label, windowed boards ──────────────────────────────────────────────────────────────
select pg_temp.as_bot();
-- Ben (agent via verified cell 1111) posts 2 deals; an unknown number 4321 posts 1; another unknown 9999 posts 1 old deal
select public.team_win_sync(null, 'm1', '+15125550111', 'Benny', '2026-12-10 15:00-06', '[{"carrier":"Moo","ap":1200,"draft":"2026-12-10"}]');
select public.team_win_sync(null, 'm2', '+15125550111', 'Benny', '2026-12-11 15:00-06', '[{"carrier":"Moo","ap":600,"draft":"2026-12-11"}]');
select public.team_win_sync(null, 'm3', '+15125554321', 'Kay 💰', '2026-12-10 20:59-06', '[{"carrier":"Aetna","ap":2400,"draft":"2026-12-10"}]');
select public.team_win_sync(null, 'm4', '+15125559999', null, '2026-11-30 23:59-06', '[{"carrier":"Aetna","ap":500,"draft":"2026-11-30"}]');

insert into r select 'w3', public.team_win_json(w) from public.team_wins w where w.source_msg_id like 'm3%';
select is((select v->>'sender' from r where k = 'w3'), '+15125554321', 'j1 win json carries the sender key');
select is((select (v->>'named')::boolean from r where k = 'w3'), false, 'j2 not named yet');
select is((select v->>'ends' from r where k = 'w3'), '4321', 'j3 last 4');
select is((select (v->>'matched')::boolean from r where k = 'w3'), false, 'j4 not an agent');

-- board windows: Dec 10 (CT day) = Kay 2400 + Ben 1200
insert into r select 'b1', public.team_board_range(null, '2026-12-10 00:00-06', '2026-12-11 00:00-06', 10);
select is((select v->'rows'->0->>'name' from r where k = 'b1'), 'Unnamed (•••-4321)', 'b1 an unnamed number shows as Unnamed (last 4)');
select is((select (v->'rows'->0->>'unnamed')::boolean from r where k = 'b1'), true, 'b2 and is flagged unnamed');
select is((select (v->'rows'->1->>'ap')::numeric from r where k = 'b1'), 1200::numeric, 'b3 Ben second with his day''s AP');
select is((select (v->'total'->>'ap')::numeric from r where k = 'b1'), 3600::numeric, 'b4 team total AP for the day');
select is((select (v->'total'->>'deals')::int from r where k = 'b1'), 2, 'b5 team total deals');
insert into r select 'b2', public.team_board_range(null, '2026-12-07 00:00-06', '2026-12-14 00:00-06', 10);
select is((select v->'rows'->1->>'name' from r where k = 'b2'), 'Ben A.', 'b6 the week: an agent shows by his short name');
select is((select (v->'rows'->1->>'deals')::int from r where k = 'b2'), 2, 'b7 with both deals');
select is((select (v->'total'->>'ap')::numeric from r where k = 'b2'), 4200::numeric, 'b8 week total');
insert into r select 'b3', public.team_board_range(null, '2026-12-01 00:00-06', '2027-01-01 00:00-06', 10);
select is((select (v->'total'->>'deals')::int from r where k = 'b3'), 3, 'b9 Nov 30 11:59 PM CT is not in December');
insert into r select 'b4', public.team_board_range(null, '2026-11-01 00:00-06', '2026-12-01 00:00-06', 10);
select is((select (v->'total'->>'ap')::numeric from r where k = 'b4'), 500::numeric, 'b10 but is in November (end is exclusive)');
insert into r select 'b5', public.team_board_range(null, '2026-12-12 00:00-06', '2026-12-13 00:00-06', 10);
select is((select jsonb_array_length(v->'rows') from r where k = 'b5'), 0, 'b11 a day with no deals has no rows');
select is((select (v->'total'->>'ap')::numeric from r where k = 'b5'), 0::numeric, 'b12 and a zero total');
insert into r select 'b6', public.team_board_range(null, '2026-12-01 00:00-06', '2027-01-01 00:00-06', 1);
select is((select jsonb_array_length(v->'rows') from r where k = 'b6'), 1, 'b13 limit trims the rows');
select is((select (v->'total'->>'people')::int from r where k = 'b6'), 2, 'b14 but not the total');

-- who named it
select public.team_wa_leader_name(null, '+15125554321', 'Kayla Moore', 'Lee (Discord)');
select is((select named_via from public.team_wa_senders where sender_key = '+15125554321'), 'leader', 'n1 a Discord leader name is marked leader');
select is((select named_by_name from public.team_wa_senders where sender_key = '+15125554321'), 'Lee (Discord)', 'n2 with the leader''s name');
insert into r select 'b7', public.team_board_range(null, '2026-12-10 00:00-06', '2026-12-11 00:00-06', 10);
select is((select v->'rows'->0->>'name' from r where k = 'b7'), 'Kayla M.', 'n3 the board shows the new name');
select is((select (public.team_win_json(w)->>'named')::boolean from public.team_wins w where w.source_msg_id like 'm3%'), true, 'n4 win json says named');
select public.team_wa_leader_name(null, '+15125554321', 'clear me', 'Lee');
select public.team_wa_leader_name(null, '+15125554321', null, 'Lee');
select is((select named_via from public.team_wa_senders where sender_key = '+15125554321'), null, 'n5 clearing clears who named it');
insert into r select 's1', public.team_wa_self_name(null, '+15125554321', null, 'Kayla Moore');
select is((select named_via from public.team_wa_senders where sender_key = '+15125554321'), 'self', 'n6 naming yourself is self');
select is((select named_by_name from public.team_wa_senders where sender_key = '+15125554321'), null, 'n7 with no leader name');
select is((select current_setting('ohvara.named_via', true)), '', 'n8 the leader marker does not stay set');

-- roster fields
insert into r select 'p1', (select x from jsonb_array_elements(public.team_wa_people(null)) x where x->>'sender_key' = '+15125554321');
select is((select v->>'named_via' from r where k = 'p1'), 'self', 'p1 roster says who named them');
select ok((select (v ? 'deals_month') and (v ? 'ap_month') from r where k = 'p1'), 'p2 roster has this month''s deals and AP');

-- posted wins (for the logo re-post)
select pg_temp.as_owner();
update public.team_wins set discord_state = 'posted', discord_message_id = '123456789012' where source_msg_id like 'm1%';
update public.team_wins set posted_at = now() - interval '1 day' where source_msg_id like 'm1%';
select pg_temp.as_bot();
select is(jsonb_array_length(public.team_bot_posted_wins(null, 60)), 1, 'w1 only wins on Discord are listed');
select is(public.team_bot_posted_wins(null, 60)->0->>'discord_message_id', '123456789012', 'w2 with their message id');

-- who may call
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.team_board_range(null, now() - interval '1 day', now(), 10) $$, '42501', null, 'g1 a signed-in leader can''t call team_board_range directly');
select pg_temp.as_anon();
select throws_ok($$ select public.team_board_range(null, now() - interval '1 day', now(), 10) $$, '42501', null, 'g2 nor anon');
select pg_temp.as_owner();

select * from finish();
rollback;
