begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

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

-- ── 345: names by message ───────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_bot();
-- n: a new number sends its name before any deal
insert into r select 'n1', public.team_wa_self_name(null, '+15125550777', 'Johnny 💰', 'John Smith');
select is((select v->>'state' from r where k = 'n1'), 'saved', 'n1 a new number''s name is saved');
select is((select v->>'name' from r where k = 'n1'), 'John Smith', 'n2 with the name it sent');
-- the same name again right away = a WhatsApp re-send: no second reply
insert into r select 'n3', public.team_wa_self_name(null, '+15125550777', 'Johnny 💰', 'john smith');
select is((select v->>'state' from r where k = 'n3'), 'same', 'n3 the same name again right away is a re-send');
-- a different name = locked
insert into r select 'n4', public.team_wa_self_name(null, '+15125550777', 'Johnny 💰', 'Jack Smithers');
select is((select v->>'state' from r where k = 'n4'), 'locked', 'n4 a second, different name is refused');
select is((select v->>'name' from r where k = 'n4'), 'John Smith', 'n5 and says the name already set');
select pg_temp.as_owner();
update public.team_wa_senders set named_at = now() - interval '1 hour' where sender_key = '+15125550777';
select pg_temp.as_bot();
insert into r select 'n6', public.team_wa_self_name(null, '+15125550777', 'Johnny 💰', 'John Smith');
select is((select v->>'state' from r where k = 'n6'), 'locked', 'n6 the same name an hour later is the locked reply');
-- just asking
insert into r select 'n7', public.team_wa_self_name(null, '+15125550777', null, null);
select is((select v->>'state' from r where k = 'n7'), 'named', 'n7 asking: a named number is named');
insert into r select 'n8', public.team_wa_self_name(null, '+15125550888', null, null);
select is((select v->>'state' from r where k = 'n8'), 'unnamed', 'n8 asking: a new number is unnamed');
select is((select count(*)::int from public.team_wa_senders where sender_key = '+15125550888'), 0, 'n9 asking adds no row');
insert into r select 'n10', public.team_wa_self_name(null, '+15125550111', null, null);
select is((select v->>'state' from r where k = 'n10'), 'named', 'n10 asking: an agent''s verified cell counts as named');
select is((select v->>'name' from r where k = 'n10'), 'Ben Agent', 'n11 with the agent''s name');
-- bad names
select throws_ok($$ select public.team_wa_self_name(null, '+15125550888', null, 'John') $$, '22023', null, 'n12 one word is refused');
select throws_ok($$ select public.team_wa_self_name(null, '+15125550888', null, 'John 5mith') $$, '22023', null, 'n13 digits are refused');
select throws_ok($$ select public.team_wa_self_name(null, '', null, 'John Smith') $$, '22023', null, 'n14 no sender is refused');

-- deal from that number → Discord name + board + Team page show the name
insert into r select 'w1', public.team_win_sync(null, 'NM1', '+15125550777', 'Johnny 💰', now(), '[{"carrier":"Ethos","ap":1200,"draft":"2027-01-03"}]');
select is((select v->0->>'name' from r where k = 'w1'), 'John S.', 'w1 the #wins post shows the real name');
select ok((select public.team_board(null)::text like '%John S.%'), 'w2 the leaderboard shows the real name');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
select ok((select public.team_page()::text like '%John Smith%'), 'w3 the leader''s Team page shows the real name');
select pg_temp.as_bot();

-- old deals re-word: an unknown number posts, then names itself
insert into r select 'o1', public.team_win_sync(null, 'NM2', '+15125550666', 'Kay 🔥', now() - interval '1 day', '[{"carrier":"Aetna","ap":900,"draft":"2027-01-02"}]');
select public.team_win_discord((select (v->0->>'id')::uuid from r where k = 'o1'), '1582946285793710299', 'posted', 'Kay 🔥');
select is((select jsonb_array_length(public.team_bot_todo(null)->'rename')), 0, 'o1 nothing to re-word yet');
insert into r select 'o2', public.team_wa_self_name(null, '+15125550666', 'Kay 🔥', 'Kayla Moore');
select is((select v->>'state' from r where k = 'o2'), 'saved', 'o2 a number with deals names itself');
select is((select public.team_bot_todo(null)->'rename'->0->>'name'), 'Kayla M.', 'o3 its old #wins post is queued to re-word');

-- unknown sender → counted under the number + in the needs-a-name list
insert into r select 'u1', public.team_win_sync(null, 'NM3', '+15125550555', 'Zed', now(), '[{"carrier":"Mutual of Omaha","ap":1500,"draft":"2027-01-04"}]');
select is((select v->0->>'name' from r where k = 'u1'), 'Zed', 'u1 an unknown number counts under its WhatsApp name');
select ok((select public.team_board(null)::text like '%Zed%'), 'u2 and is on the leaderboard');
insert into r select 'u3', public.team_wa_people(null);
select is((select count(*)::int from r, jsonb_array_elements(v) e where k = 'u3' and not (e->>'named')::boolean and e->>'agent' is null and (e->>'deals')::int > 0
            and e->>'sender_key' = '+15125550555'), 1, 'u3 it is on the needs-a-name list');
select is((select e->>'ends' from r, jsonb_array_elements(v) e where k = 'u3' and e->>'sender_key' = '+15125550555'), '0555', 'u4 with its last 4');
select is((select count(*)::int from r, jsonb_array_elements(v) e where k = 'u3' and e->>'sender_key' = '+15125550777' and (e->>'named')::boolean), 1, 'u5 a named number is not on it');

-- leader rename from Discord overrides the lock; clearing lets the agent set it again
insert into r select 'l1', public.team_wa_leader_name(null, '+15125550777', 'Jonathan Smith', 'Lee');
select is((select v->>'old' from r where k = 'l1'), 'John Smith', 'l1 a leader renames a locked number');
select is(public.team_win_label(null, '+15125550777'), 'Jonathan S.', 'l2 and Discord shows the new name');
insert into r select 'l3', public.team_wa_self_name(null, '+15125550777', null, 'John Smith');
select is((select v->>'state' from r where k = 'l3'), 'locked', 'l3 the agent still can''t change it');
select public.team_wa_leader_name(null, '+15125550555', 'Zed Zulu', 'Lee');
select is(public.team_win_label(null, '+15125550555'), 'Zed Z.', 'l4 a leader names an unknown number');
select public.team_wa_leader_name(null, '+15125550555', '', 'Lee');
insert into r select 'l5', public.team_wa_self_name(null, '+15125550555', 'Zed', 'Zedd Zulu');
select is((select v->>'state' from r where k = 'l5'), 'saved', 'l5 after a leader clears it, the agent can set it again');
select throws_ok($$ select public.team_wa_leader_name(null, '+19999999999', 'No One', 'Lee') $$, 'P0001', null, 'l6 a number the bot never saw is refused');

-- the Team page leader tool still works on a self-named number
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.team_wa_name('+15125550666', 'Kayla Moore-Jones') $$, 'l7 the Team page Set name still works');
select pg_temp.as_bot();
select is(public.team_win_label(null, '+15125550666'), 'Kayla M.', 'l8 and shows');

-- who may call
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.team_wa_self_name(null, '+15125550111', null, 'Ben Agent') $$, '42501', null, 'g1 a signed-in user can''t call team_wa_self_name');
select throws_ok($$ select public.team_wa_leader_name(null, '+15125550777', 'X Y', 'Ben') $$, '42501', null, 'g2 or team_wa_leader_name');
select throws_ok($$ select public.team_wa_people(null) $$, '42501', null, 'g3 or team_wa_people');
select pg_temp.as_anon();
select throws_ok($$ select public.team_wa_people(null) $$, '42501', null, 'g4 anon can''t either');
select pg_temp.as_owner();

select * from finish();
rollback;
