-- p1166_campaign_weeks — pgTAP checks for 329_p1166_campaign_weeks.sql: my_campaign_weeks returns the signed-in agent's own
-- Dialer + Text numbers per Monday week (texts sent, replies, hot leads, dials, connects, booked, Dialer minutes), oldest
-- first with the running week last, never another agent's rows, and nothing signed out.
--
-- RUN: `npm run test:sql -- supabase/tests/p1166_campaign_weeks.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1166000-0000-4000-8000-00000000000a'::uuid, 'p1166_me@example.invalid', 'Mia Me'),
               ('a1166000-0000-4000-8000-00000000000b'::uuid, 'p1166_other@example.invalid', 'Otto Other')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false where id::text like 'a1166000-%';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
-- Noon on a day of the running week (0 = Monday) or of last week (-7 + d), Central time.
create function pg_temp.at(d int) returns timestamptz language sql as $$
  select ((date_trunc('week', now() at time zone 'America/Chicago')::date + d)::timestamp + interval '12 hours') at time zone 'America/Chicago'
$$;

-- Fixtures go in with triggers off (only the rows the function counts matter here).
set local session_replication_role = replica;
insert into public.reactivation_lists (id, agent_id, name, price_cents_each, attest_text, attest_version, attested_at)
values ('b1166000-0000-4000-8000-00000000000a', 'a1166000-0000-4000-8000-00000000000a', 'Mine', 1, 'x', 'v1', now()),
       ('b1166000-0000-4000-8000-00000000000b', 'a1166000-0000-4000-8000-00000000000b', 'Theirs', 1, 'x', 'v1', now());
insert into public.reactivation_contacts (id, list_id, agent_id, phone, state, status, hot_at)
values ('c1166000-0000-4000-8000-000000000001', 'b1166000-0000-4000-8000-00000000000a', 'a1166000-0000-4000-8000-00000000000a', '+15125550101', 'TX', 'booked', pg_temp.at(1)),
       ('c1166000-0000-4000-8000-000000000002', 'b1166000-0000-4000-8000-00000000000a', 'a1166000-0000-4000-8000-00000000000a', '+15125550102', 'TX', 'queued', pg_temp.at(-6)),
       ('c1166000-0000-4000-8000-000000000003', 'b1166000-0000-4000-8000-00000000000b', 'a1166000-0000-4000-8000-00000000000b', '+15125550103', 'TX', 'booked', pg_temp.at(1));
-- Texts: 3 campaign texts this week, 1 last week, 1 not a campaign text, 1 failed, 2 for the other agent.
insert into public.sms_outbox (to_phone, state, agent_id, contact_id, priority, purpose, body, status, sent_at)
values ('+15125550101', 'TX', 'a1166000-0000-4000-8000-00000000000a', 'c1166000-0000-4000-8000-000000000001', 4, 'rx_first', 'hi', 'sent', pg_temp.at(0)),
       ('+15125550101', 'TX', 'a1166000-0000-4000-8000-00000000000a', 'c1166000-0000-4000-8000-000000000001', 4, 'rx_follow', 'hi', 'sent', pg_temp.at(1)),
       ('+15125550102', 'TX', 'a1166000-0000-4000-8000-00000000000a', 'c1166000-0000-4000-8000-000000000002', 4, 'rx_first', 'hi', 'sent', pg_temp.at(2)),
       ('+15125550102', 'TX', 'a1166000-0000-4000-8000-00000000000a', 'c1166000-0000-4000-8000-000000000002', 4, 'rx_first', 'hi', 'sent', pg_temp.at(-5)),
       ('+15125550102', 'TX', 'a1166000-0000-4000-8000-00000000000a', null, 2, 'appointment', 'hi', 'sent', pg_temp.at(1)),
       ('+15125550102', 'TX', 'a1166000-0000-4000-8000-00000000000a', 'c1166000-0000-4000-8000-000000000002', 4, 'rx_first', 'hi', 'failed', pg_temp.at(1)),
       ('+15125550103', 'TX', 'a1166000-0000-4000-8000-00000000000b', 'c1166000-0000-4000-8000-000000000003', 4, 'rx_first', 'hi', 'sent', pg_temp.at(1)),
       ('+15125550103', 'TX', 'a1166000-0000-4000-8000-00000000000b', 'c1166000-0000-4000-8000-000000000003', 4, 'rx_first', 'hi', 'sent', pg_temp.at(2));
insert into public.reactivation_replies (contact_id, list_id, agent_id, twilio_sid, body, kind, method, created_at)
values ('c1166000-0000-4000-8000-000000000001', 'b1166000-0000-4000-8000-00000000000a', 'a1166000-0000-4000-8000-00000000000a', 'SMp1166a', 'yes', 'interested', 'keyword', pg_temp.at(1)),
       ('c1166000-0000-4000-8000-000000000002', 'b1166000-0000-4000-8000-00000000000a', 'a1166000-0000-4000-8000-00000000000a', 'SMp1166b', 'later', 'not_now', 'keyword', pg_temp.at(-6)),
       ('c1166000-0000-4000-8000-000000000003', 'b1166000-0000-4000-8000-00000000000b', 'a1166000-0000-4000-8000-00000000000b', 'SMp1166c', 'yes', 'interested', 'keyword', pg_temp.at(1));
-- Dialer: one session this week, 60 minutes live; 4 dials (2 picked up) this week, 1 dial last week, 3 for the other agent.
insert into public.dialer_sessions (id, agent_id, via, status, live_at, ended_at)
values ('d1166000-0000-4000-8000-00000000000a', 'a1166000-0000-4000-8000-00000000000a', 'desktop', 'ended', pg_temp.at(1), pg_temp.at(1) + interval '60 minutes'),
       ('d1166000-0000-4000-8000-00000000000b', 'a1166000-0000-4000-8000-00000000000b', 'desktop', 'ended', pg_temp.at(1), pg_temp.at(1) + interval '90 minutes');
insert into public.dialer_calls (session_id, agent_id, contact_id, list_id, phone, status, created_at, connected_at)
select s, a, c, l, '+15125550101', 'completed', t, case when picked then t end
  from (values ('d1166000-0000-4000-8000-00000000000a'::uuid, 'a1166000-0000-4000-8000-00000000000a'::uuid, 'c1166000-0000-4000-8000-000000000001'::uuid, 'b1166000-0000-4000-8000-00000000000a'::uuid, pg_temp.at(1), true),
               ('d1166000-0000-4000-8000-00000000000a', 'a1166000-0000-4000-8000-00000000000a', 'c1166000-0000-4000-8000-000000000001', 'b1166000-0000-4000-8000-00000000000a', pg_temp.at(1), true),
               ('d1166000-0000-4000-8000-00000000000a', 'a1166000-0000-4000-8000-00000000000a', 'c1166000-0000-4000-8000-000000000002', 'b1166000-0000-4000-8000-00000000000a', pg_temp.at(1), false),
               ('d1166000-0000-4000-8000-00000000000a', 'a1166000-0000-4000-8000-00000000000a', 'c1166000-0000-4000-8000-000000000002', 'b1166000-0000-4000-8000-00000000000a', pg_temp.at(1), false),
               ('d1166000-0000-4000-8000-00000000000a', 'a1166000-0000-4000-8000-00000000000a', 'c1166000-0000-4000-8000-000000000002', 'b1166000-0000-4000-8000-00000000000a', pg_temp.at(-4), true),
               ('d1166000-0000-4000-8000-00000000000b', 'a1166000-0000-4000-8000-00000000000b', 'c1166000-0000-4000-8000-000000000003', 'b1166000-0000-4000-8000-00000000000b', pg_temp.at(1), true),
               ('d1166000-0000-4000-8000-00000000000b', 'a1166000-0000-4000-8000-00000000000b', 'c1166000-0000-4000-8000-000000000003', 'b1166000-0000-4000-8000-00000000000b', pg_temp.at(1), true),
               ('d1166000-0000-4000-8000-00000000000b', 'a1166000-0000-4000-8000-00000000000b', 'c1166000-0000-4000-8000-000000000003', 'b1166000-0000-4000-8000-00000000000b', pg_temp.at(1), false)) v(s, a, c, l, t, picked);
-- Booked: my contact 1 delivered this week with an appointment; the other agent's contact too.
insert into public.leads (business_name, contact_name, phone, state, lead_type, reactivation_id, reactivated_at, appointment_at)
values ('Reactivation', 'Mine Booked', '+15125550101', 'TX', 'mortgage_protection', 'c1166000-0000-4000-8000-000000000001', pg_temp.at(2), pg_temp.at(3)),
       ('Reactivation', 'Theirs Booked', '+15125550103', 'TX', 'mortgage_protection', 'c1166000-0000-4000-8000-000000000003', pg_temp.at(2), pg_temp.at(3));
set local session_replication_role = origin;

create temp table r (k text, v jsonb);
grant all on r to authenticated, anon;

select pg_temp.as_user('a1166000-0000-4000-8000-00000000000a');
insert into r select 'me', public.my_campaign_weeks(4);
insert into r select 'many', public.my_campaign_weeks(999);
select pg_temp.as_owner();

select is(jsonb_array_length((select v from r where k = 'me')), 4, 'w1 four weeks asked, four weeks back');
select is((select v -> 3 ->> 'week' from r where k = 'me'), to_char(date_trunc('week', now() at time zone 'America/Chicago')::date, 'YYYY-MM-DD'), 'w2 the running week is last, starting Monday (Central)');
select ok((select v -> 0 ->> 'week' < v -> 3 ->> 'week' from r where k = 'me'), 'w3 oldest first');
select is(jsonb_array_length((select v from r where k = 'many')), 26, 'w4 never more than 26 weeks');

select is((select (v -> 3 ->> 'texts')::int from r where k = 'me'), 3, 't1 this week: only my sent campaign texts');
select is((select (v -> 2 ->> 'texts')::int from r where k = 'me'), 1, 't2 last week: 1 text');
select is((select (v -> 3 ->> 'replies')::int from r where k = 'me'), 1, 't3 this week: my reply only');
select is((select (v -> 3 ->> 'hot')::int from r where k = 'me'), 1, 't4 this week: 1 hot lead');
select is((select (v -> 2 ->> 'hot')::int from r where k = 'me'), 1, 't5 last week: 1 hot lead');
select is((select (v -> 3 ->> 'dials')::int from r where k = 'me'), 4, 'd1 this week: 4 dials, not the other agent''s');
select is((select (v -> 3 ->> 'connects')::int from r where k = 'me'), 2, 'd2 this week: 2 picked up');
select is((select (v -> 2 ->> 'dials')::int from r where k = 'me'), 1, 'd3 last week: 1 dial');
select is((select (v -> 3 ->> 'booked')::int from r where k = 'me'), 1, 'b1 this week: 1 booked from my campaigns');
select is((select (v -> 3 ->> 'minutes')::int from r where k = 'me'), 60, 'm1 this week: 60 Dialer minutes (mine only)');

select pg_temp.as_anon();
select throws_ok($$ select public.my_campaign_weeks(4) $$, '42501', null, 'x1 signed out: refused');
select pg_temp.as_owner();
select ok(not has_function_privilege('anon', 'public.my_campaign_weeks(int)', 'execute'), 'x2 anon has no execute');

select * from finish();
rollback;
