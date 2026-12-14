-- p1175_campaign_days — pgTAP checks for 336_p1175_campaign_days.sql: my_campaign_days returns the running week Mon-Sun in
-- the agent's own time zone, the days so far with the agent's real counts, the days ahead at 0 (flagged ahead), never
-- another agent's rows, an unknown zone falls back to Central, and nothing signed out.
--
-- RUN: `npm run test:sql -- supabase/tests/p1175_campaign_days.sql` (PGlite, in memory). Never against live.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1175000-0000-4000-8000-00000000000a'::uuid, 'p1175_me@example.invalid', 'Mia Me'),
               ('a1175000-0000-4000-8000-00000000000b'::uuid, 'p1175_other@example.invalid', 'Otto Other')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false where id::text like 'a1175000-%';
update public.profiles set timezone = 'America/New_York' where id = 'a1175000-0000-4000-8000-00000000000a';
update public.profiles set timezone = 'Not/AZone' where id = 'a1175000-0000-4000-8000-00000000000b';
create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
-- A moment on today (+d days), New York time: 1 minute past midnight so it is never later than now for d = 0.
create function pg_temp.at(d int) returns timestamptz language sql as $$
  select (((now() at time zone 'America/New_York')::date + d)::timestamp + interval '1 minute') at time zone 'America/New_York'
$$;
set local session_replication_role = replica;
-- Texts: 2 campaign texts today, 1 tomorrow (ahead, or next week on a Sunday: never counted), 1 not a campaign text,
-- 1 now for the other agent (Central: their today).
insert into public.sms_outbox (to_phone, state, agent_id, priority, purpose, body, status, sent_at)
values ('+15125550101', 'TX', 'a1175000-0000-4000-8000-00000000000a', 4, 'rx_first', 'hi', 'sent', pg_temp.at(0)),
       ('+15125550101', 'TX', 'a1175000-0000-4000-8000-00000000000a', 4, 'rx_follow', 'hi', 'sent', pg_temp.at(0)),
       ('+15125550101', 'TX', 'a1175000-0000-4000-8000-00000000000a', 4, 'rx_first', 'hi', 'sent', pg_temp.at(1)),
       ('+15125550101', 'TX', 'a1175000-0000-4000-8000-00000000000a', 2, 'appointment', 'hi', 'sent', pg_temp.at(0)),
       ('+15125550103', 'TX', 'a1175000-0000-4000-8000-00000000000b', 4, 'rx_first', 'hi', 'sent', now());
set local session_replication_role = origin;

create temp table r (k text, v jsonb);
grant all on r to authenticated, anon;
select pg_temp.as_user('a1175000-0000-4000-8000-00000000000a');
insert into r select 'me', public.my_campaign_days();
reset role;
select pg_temp.as_user('a1175000-0000-4000-8000-00000000000b');
insert into r select 'other', public.my_campaign_days();
reset role;

create function pg_temp.today_idx() returns int language sql as $$
  select (extract(isodow from (now() at time zone 'America/New_York')::date)::int - 1)
$$;
select is(jsonb_array_length((select v from r where k = 'me')), 7, 'c1 seven days');
select is((select v -> 0 ->> 'day' from r where k = 'me'), to_char(date_trunc('week', now() at time zone 'America/New_York'), 'YYYY-MM-DD'), 'c2 Monday first, in the agent''s zone');
select is((select v -> pg_temp.today_idx() ->> 'day' from r where k = 'me'), to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD'), 'c3 today in the agent''s zone');
select is((select (v -> pg_temp.today_idx() ->> 'texts')::int from r where k = 'me'), 2, 'c4 today: 2 campaign texts (not the appointment text)');
select is((select (v -> pg_temp.today_idx() ->> 'ahead')::boolean from r where k = 'me'), false, 'c5 today is not ahead');
select is((select count(*)::int from r, jsonb_array_elements(r.v) e where r.k = 'me' and (e ->> 'ahead')::boolean), 6 - pg_temp.today_idx(), 'c6 every later day is ahead');
select is((select sum((e ->> 'texts')::int)::int from r, jsonb_array_elements(r.v) e where r.k = 'me'), 2, 'c7 days ahead are 0 (tomorrow''s text not counted)');
select is((select sum((e ->> 'texts')::int)::int from r, jsonb_array_elements(r.v) e where r.k = 'other'), 1, 'c8 the other agent sees only their own text');
select is((select v -> 0 ->> 'day' from r where k = 'other'), to_char(date_trunc('week', now() at time zone 'America/Chicago'), 'YYYY-MM-DD'), 'c9 an unknown zone falls back to Central');
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
select set_config('role', 'anon', true);
select throws_ok('select public.my_campaign_days()', '42501', null, 'c10 anon can''t call it');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok('select public.my_campaign_days()', '42501', 'Sign in first', 'c11 signed out: refused');
select * from finish();
rollback;
