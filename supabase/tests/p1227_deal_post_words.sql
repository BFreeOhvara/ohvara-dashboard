begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

-- (same people/teams as p1199_boards_names.sql) Lee leads Saint Imperial (house); Ben is an agent on it.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1227000-0000-4000-8000-00000000000a'::uuid, 'p1227_lee@example.invalid', 'Lee Leader'),
               ('a1227000-0000-4000-8000-00000000000b'::uuid, 'p1227_ben@example.invalid', 'Ben Agent')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null where id::text like 'a1227000-%';
create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true); $$;
create function pg_temp.as_bot() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true); $$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon, service_role;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1227000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1227000-0000-4000-8000-00000000000a', 'a1227000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '9 years');
select public.agent_team_put('a1227000-0000-4000-8000-00000000000a', 'b1227000-0000-4000-8000-000000000001', 'leader', 'a1227000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1227000-0000-4000-8000-00000000000b', 'b1227000-0000-4000-8000-000000000001', 'admin', 'a1227000-0000-4000-8000-00000000000a');
insert into public.deedstone_agent_lines (agent_id, call_phone, call_phone_at) values ('a1227000-0000-4000-8000-00000000000b', '+15125550111', now())
on conflict (agent_id) do update set call_phone = excluded.call_phone;

-- words: saved, edited, forgotten
select pg_temp.as_bot();
select public.team_post_save(null, 'm1', '+15125554321', 'Leooo', now() - interval '1 day', '$1190 insta WL', false);
select public.team_win_sync(null, 'm1', '+15125554321', 'Leooo', now() - interval '1 day', '[{"ap":1190,"draft":"2027-01-01"}]');
select is(public.team_post_get(null, 'm1')->>'body', '$1190 insta WL', 'w1 the words come back');
select is((public.team_post_get(null, 'm1')->>'edited')::boolean, false, 'w2 not edited');
select public.team_post_save(null, 'm1', '+15125554321', null, now(), '$1192 insta WL', true);
select is(public.team_post_get(null, 'm1')->>'body', '$1192 insta WL', 'w3 an edit replaces them');
select is((public.team_post_get(null, 'm1')->>'edited')::boolean, true, 'w4 marked edited');
select ok((public.team_post_get(null, 'm1')->>'posted_at')::timestamptz < now() - interval '23 hours', 'w5 still the day it was posted');
select is(jsonb_array_length(public.team_post_get(null, 'm1')->'wins'), 1, 'w6 with its live deal');
select is((public.team_post_get(null, 'm1')->'wins'->0->>'n')::int, 1, 'w7 numbered');
select is(public.team_post_get(null, 'nope'), null, 'w8 unknown post: null');
select is(public.team_posts_blank(null), '["m1"]'::jsonb, 'b1 a deal with no carrier is listed');
select public.team_win_sync(null, 'm1', '+15125554321', null, now(), '[{"ap":1192,"carrier":"Instabrain","draft":"2027-01-01"}]');
select is(public.team_posts_blank(null), '[]'::jsonb, 'b2 not once it has one');
select ok((public.team_post_get(null, 'm1')->'wins'->0->>'posted_at')::timestamptz < now() - interval '23 hours', 'b3 an edited deal keeps its day');
select public.team_bot_state_put('confirm:m2', '{"open": true}');
select public.team_bot_state_put('confirm:m3', '{"open": false}');
select is(public.team_posts_blank(null), '["m2"]'::jsonb, 'b4 an open question is listed, a closed one isn''t');
-- a number moved to a new one (347): the post answers with the new number
select pg_temp.as_owner();
insert into public.team_wa_senders (team_id, sender_key, wa_name) values ('b1227000-0000-4000-8000-000000000001', '+15125557777', 'Leo');
update public.team_wins set sender_key = '+15125557777' where source_msg_id = 'm1#1';
select pg_temp.as_bot();
select is(public.team_post_get(null, 'm1')->>'sender', '+15125557777', 'w9 the number the deal is under now');
-- purge: over 60 days, and posts whose deals are all gone; a post still waiting for its date is kept
select public.team_post_save(null, 'old', '+15125554321', null, now() - interval '60 days 1 hour', 'old words', false);
select public.team_post_save(null, 'young', '+15125554321', null, now() - interval '59 days', 'young words', false);
select is(public.team_post_get(null, 'old'), null, 'p1 past 60 days they''re not given out even before the purge');
insert into r select 'purge', public.team_posts_purge();
select is((select v from r where k = 'purge'), '["old"]'::jsonb, 'p2 only the old ones go');
select public.team_win_revoke('m1');
select is(public.team_posts_purge(), '["m1"]'::jsonb, 'p3 a post whose deals are all gone goes');
select public.team_post_save(null, 'young', null, null, null, null, true);
select is(public.team_post_get(null, 'young'), null, 'p4 saved with no words = forgotten');
select throws_ok($$ select public.team_post_save(null, 'x', '+1', null, now(), repeat('a', 5), null), 1/0 $$, '22012', null, 'p5 (control) errors are seen');

-- boards: one fingerprint per Central day
select public.team_win_sync(null, 'd1', '+15125554321', null, '2026-12-18 23:59-06', '[{"ap":100,"carrier":"Ethos","draft":"2026-12-18"}]');
select public.team_win_sync(null, 'd2', '+15125554321', null, '2026-12-19 00:00-06', '[{"ap":200,"carrier":"Ethos","draft":"2026-12-19"}]');
insert into r select 'd', public.team_board_days(null, '2026-12-01');
select is((select array_agg(d.day order by d.day) from r, jsonb_object_keys(r.v) d(day) where r.k = 'd'), array['2026-12-18', '2026-12-19'], 'f1 split at Central midnight');
select public.team_win_sync(null, 'd1', '+15125554321', null, now(), '[{"ap":150,"carrier":"Ethos","draft":"2026-12-18"}]');
select isnt(public.team_board_days(null, '2026-12-01')->>'2026-12-18', (select v->>'2026-12-18' from r where k = 'd'), 'f2 an amount changes its day');
select is(public.team_board_days(null, '2026-12-01')->>'2026-12-19', (select v->>'2026-12-19' from r where k = 'd'), 'f3 and no other');
insert into r select 'd2', public.team_board_days(null, '2026-12-01');
select public.team_wa_leader_name(null, '+15125554321', 'Leo Torres', 'Nate');
select isnt(public.team_board_days(null, '2026-12-01')->>'2026-12-19', (select v->>'2026-12-19' from r where k = 'd2'), 'f4 a new name changes the days it sold on');
select public.team_win_revoke('d2');
select is(public.team_board_days(null, '2026-12-01') ? '2026-12-19', false, 'f5 a deleted deal takes its day away');

-- a sale in both places is dated by the WhatsApp post
select pg_temp.as_owner();
insert into public.leads (id, assigned_rep_id, outcome, outcome_at, lead_type, sale_ap, business_name)
values ('c1227000-0000-4000-8000-000000000001', 'a1227000-0000-4000-8000-00000000000b', 'sold', '2026-12-19 09:00-06', 'final_expense', 1440, 'x');
select pg_temp.as_bot();
select public.team_win_sync(null, 'b1', '+15125550111', 'Ben', '2026-12-18 20:00-06', '[{"ap":1440,"carrier":"Ethos","draft":"2026-12-18"}]');
select is((public.team_board_range(null, '2026-12-18 00:00-06', '2026-12-19 00:00-06', 25)->'total'->>'ap')::numeric, 1590::numeric, 's1 on the day it was posted');
select is((public.team_board_range(null, '2026-12-19 00:00-06', '2026-12-20 00:00-06', 25)->'total'->>'deals')::int, 0, 's2 not the day it was logged');

-- who may call / read
select pg_temp.as_user('a1227000-0000-4000-8000-00000000000a');
select throws_ok($$ select * from public.team_win_posts $$, '42501', null, 'g1 a signed-in leader can''t read the table');
select throws_ok($$ select public.team_post_get(null, 'd1') $$, '42501', null, 'g2 nor call the bot''s functions');
select throws_ok($$ select public.team_board_days(null, now()) $$, '42501', null, 'g3');
select throws_ok($$ select public.team_posts_purge(1) $$, '42501', null, 'g4');
select pg_temp.as_anon();
select throws_ok($$ select * from public.team_win_posts $$, '42501', null, 'g5 nor anon');
select throws_ok($$ select public.team_post_save(null, 'x', '+1', null, now(), 'x', false) $$, '42501', null, 'g6');
select pg_temp.as_owner();
select is((select relrowsecurity from pg_class where oid = 'public.team_win_posts'::regclass), true, 'g7 RLS on');

select * from finish();
rollback;
