-- p1260_two_portals_joined.sql — PROOF ONLY, for a throwaway database. Never live. Found by P1260 (Dec 25), not fixed: it needs its own prompt.
-- Two recruits with a portal each share a phone (a couple, brothers) and a first name. The list's own ten-minute sync joins them into one line
-- (team_people_sync, P1244), and team_people_merge keeps one portal: the other recruit's portal is deleted with the old line. Check-ins go the same way.
-- What it should print once it's fixed: before: 2 portals, 1 check-in / after: 2 portals, 1 check-in.
begin;
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', 'a1260000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'lead@example.com', '{"provider":"email","role":"agent"}', '{"full_name":"Olive Keeperson"}', now(), now());
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, is_test) values ('c1260000-0000-4000-8000-0000000000c1', 'Crew', 'a1260000-0000-4000-8000-0000000000c1', 'a1260000-0000-4000-8000-0000000000c1', 'house', 'active', true, true);
insert into public.team_people (id, team_id, name, phone, email, step, created_at) values ('d1260000-0000-4000-8000-0000000000c1', 'c1260000-0000-4000-8000-0000000000c1', 'Jordan Lopez', '+12145550100', 'jordan1@example.com', 'studying', now() - interval '2 days'), ('d1260000-0000-4000-8000-0000000000c2', 'c1260000-0000-4000-8000-0000000000c1', 'Jordan Quill', '+12145550100', 'jordan2@example.com', 'exam', now() - interval '1 day');
insert into public.team_path (person_id, team_id, token, email) select id, team_id, encode(extensions.gen_random_bytes(32), 'hex'), email from public.team_people where team_id = 'c1260000-0000-4000-8000-0000000000c1';
insert into public.recruit_checkins (person_id, on_day, said) values ('d1260000-0000-4000-8000-0000000000c2', current_date, 'finished');
select 'before: ' || (select count(*) from public.team_path) || ' portals, ' || (select count(*) from public.recruit_checkins) || ' check-in';
select public.team_people_sync('c1260000-0000-4000-8000-0000000000c1');
select 'after: ' || (select count(*) from public.team_path) || ' portals, ' || (select count(*) from public.recruit_checkins) || ' check-in. On the list: ' || (select string_agg(name || coalesce(' (also ' || nullif(array_to_string(aliases, ', '), '') || ')', ''), '; ') from public.team_people where team_id = 'c1260000-0000-4000-8000-0000000000c1');
rollback;
