begin;
create extension if not exists pgtap with schema extensions;
select plan(83);

-- P1211: applicants book a recruitment call; every leader sees it; claim, request, accept / deny; reminders.
-- Lee owns Saint Imperial (house); Ross is a co-leader; Ben is a member. Oscar owns Rivera Agency. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1211000-0000-4000-8000-00000000000a'::uuid, 'p1211_lee@example.invalid', 'Lee Leader'),
               ('a1211000-0000-4000-8000-00000000000c'::uuid, 'p1211_ross@example.invalid', 'Ross Colead'),
               ('a1211000-0000-4000-8000-00000000000b'::uuid, 'p1211_ben@example.invalid', 'Ben Agent'),
               ('a1211000-0000-4000-8000-00000000000e'::uuid, 'p1211_oscar@example.invalid', 'Oscar Owner'),
               ('a1211000-0000-4000-8000-0000000000ad'::uuid, 'p1211_ada@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null
 where id::text like 'a1211000-%';
update public.profiles set role = 'admin' where id = 'a1211000-0000-4000-8000-0000000000ad';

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
create function pg_temp.bells(u uuid, t text) returns int language sql as $$
  select count(*)::int from public.notifications where profile_id = u and type = t
$$;

select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon, service_role;
create function pg_temp.app(k text) returns uuid language sql as $$ select (v #>> '{}')::uuid from r where r.k = 'id:' || $1 $$;

insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1211000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1211000-0000-4000-8000-00000000000a', 'a1211000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '2 years'),
  ('b1211000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1211000-0000-4000-8000-00000000000e', 'a1211000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
-- the replayed database may already hold another house team; make ours the one everything picks
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1211000-0000-4000-8000-000000000001';
select public.agent_team_put('a1211000-0000-4000-8000-00000000000a', 'b1211000-0000-4000-8000-000000000001', 'leader', 'a1211000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1211000-0000-4000-8000-00000000000c', 'b1211000-0000-4000-8000-000000000001', 'admin', 'a1211000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1211000-0000-4000-8000-00000000000b', 'b1211000-0000-4000-8000-000000000001', 'admin', 'a1211000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1211000-0000-4000-8000-00000000000e', 'b1211000-0000-4000-8000-000000000002', 'leader', 'a1211000-0000-4000-8000-00000000000e');
-- Lee makes Ross a Team Leader (P1187).
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000a');
select public.team_leader_set('a1211000-0000-4000-8000-00000000000c', true);
select pg_temp.as_owner();
-- Three applicants (as team-apply would save them).
select pg_temp.as_bot();
select public.team_application_add('Maria', 'Lopez', 'maria@example.com', '+15125550101', 'TX', true, '1-2', null, '/', 'licensed');
select public.team_application_add('Sam', 'Ng', 'sam@example.com', '+15125550102', 'FL', false, 'new', null, '/', 'getting_licensed');
select public.team_application_add('Kim', 'Park', 'kim@example.com', '+15125550103', 'GA', true, '3-5', null, '/', 'team');
select pg_temp.as_owner();
insert into r select 'id:' || split_part(email, '@', 1), to_jsonb(id) from public.team_applications where email in ('maria@example.com', 'sam@example.com', 'kim@example.com');
delete from public.notifications where profile_id::text like 'a1211000-%';
create function pg_temp.tok(e text) returns text language sql security definer as $$ select book_token from public.team_applications where email = $1 $$;
create function pg_temp.call(e text) returns uuid language sql security definer as $$
  select c.id from public.recruit_calls c join public.team_applications a on a.id = c.application_id where a.email = $1 and c.status = 'booked' $$;

-- ── a. who can do what ─────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_anon();
select throws_ok($$ select public.recruit_calls() $$, '42501', null, 'a1 signed out: no calls');
select throws_ok($$ select public.recruit_call_view('x') $$, '42501', null, 'a2 signed out can''t read a booking page directly (recruit-call only)');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.recruit_calls() $$, '42501', null, 'a3 a member can''t see recruitment calls');
select throws_ok($$ select public.recruit_book_token('maria@example.com') $$, '42501', null, 'a4 nor make a booking link');
select throws_ok($$ select * from public.recruit_calls $$, '42501', null, 'a5 nobody reads the calls table directly');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000e');
select throws_ok($$ select public.recruit_calls() $$, '42501', null, 'a6 an agency owner can''t either');

-- ── b. the booking link and the open times ─────────────────────────────────────────────────────────────────────────
select pg_temp.as_bot();
insert into r select 'b1', public.recruit_book_token('Maria@Example.com');
select ok((select length(v->>'token') = 64 from r where k = 'b1'), 'b1 Maria gets a private link');
select is((select public.recruit_book_token('maria@example.com')->>'token'), (select v->>'token' from r where k = 'b1'), 'b2 the same link again (kept)');
select is((select public.recruit_book_token('nobody@example.com')->>'ok'), 'false', 'b3 no open application: no link');
select public.recruit_book_token('sam@example.com'); select public.recruit_book_token('kim@example.com');
select throws_ok($$ select public.recruit_call_view('short') $$, 'P0001', 'That link isn''t right', 'b4 a bad link is refused');
insert into r select 'b5', public.recruit_call_view(pg_temp.tok('maria@example.com'));
select is((select v->>'first' from r where k = 'b5'), 'Maria', 'b5 the page knows her first name');
select ok((select jsonb_array_length(v->'slots') > 100 from r where k = 'b5'), 'b6 open times listed');
select ok((select bool_and(s::text::timestamptz >= now() + interval '2 hours' and s::text::timestamptz <= now() + interval '14 days')
             from r, jsonb_array_elements_text(v->'slots') s where k = 'b5'), 'b7 all 2 h to 14 days out');
select ok((select bool_and(extract(dow from (s::timestamptz at time zone 'America/Chicago')) <> 0
                       and (s::timestamptz at time zone 'America/Chicago')::time >= '09:00' and (s::timestamptz at time zone 'America/Chicago')::time <= '18:45')
             from r, jsonb_array_elements_text(v->'slots') s where k = 'b5'), 'b8 default hours: Mon-Sat 9 AM-7 PM Central, no Sundays');
select ok((select bool_and(extract(minute from s::timestamptz)::int % 15 = 0) from r, jsonb_array_elements_text(v->'slots') s where k = 'b5'), 'b9 on the quarter hour');
insert into r select 'slot', v->'slots'->3 from r where k = 'b5';
insert into r select 'slot2', v->'slots'->10 from r where k = 'b5';

-- ── c. booking: every leader + admin told; Call booked; no more calls at once than free leaders ────────────────────
insert into r select 'c1', public.recruit_call_book(pg_temp.tok('maria@example.com'), (select (v #>> '{}')::timestamptz from r where k = 'slot'), 'America/New_York');
select is((select v->>'moved' from r where k = 'c1'), 'false', 'c1 booked');
select pg_temp.as_owner();
select is((select stage from public.team_applications where email = 'maria@example.com'), 'booked', 'c2 Recruiting: Call booked');
select is(pg_temp.bells('a1211000-0000-4000-8000-00000000000a', 'recruit_call'), 1, 'c3 the owner leader is told');
select is(pg_temp.bells('a1211000-0000-4000-8000-00000000000c', 'recruit_call'), 1, 'c4 the co-leader is told');
select is(pg_temp.bells('a1211000-0000-4000-8000-00000000000b', 'recruit_call'), 0, 'c5 a member is not');
select is(pg_temp.bells('a1211000-0000-4000-8000-0000000000ad', 'recruit_call_admin'), 1, 'c6 admins are told');
select ok((select link from public.notifications where profile_id = 'a1211000-0000-4000-8000-00000000000c' and type = 'recruit_call') like '/agent/calendar?recruit=%', 'c7 the alert opens the call on the Calendar');
select is((select count(*)::int from public.team_application_log where application_id = pg_temp.app('maria') and kind = 'call'), 1, 'c8 logged on her card');
select pg_temp.as_bot();
select lives_ok($$ select public.recruit_call_book(pg_temp.tok('sam@example.com'), (select (v #>> '{}')::timestamptz from r where k = 'slot'), null) $$, 'c9 two leaders: a second call at the same time is fine');
select throws_ok($$ select public.recruit_call_book(pg_temp.tok('kim@example.com'), (select (v #>> '{}')::timestamptz from r where k = 'slot'), null) $$,
                 'P0001', 'That time was just taken. Pick another.', 'c10 a third is not (no double booking)');
select ok((select not (public.recruit_call_view(pg_temp.tok('kim@example.com'))->'slots' @> (select v from r where k = 'slot'))), 'c11 and that time is gone from the list');
select throws_ok($$ select public.recruit_call_book(pg_temp.tok('kim@example.com'), now() + interval '30 minutes', null) $$,
                 'P0001', 'That time was just taken. Pick another.', 'c12 under 2 hours'' notice: refused');
select throws_ok($$ select public.recruit_call_book(pg_temp.tok('kim@example.com'), (select (v #>> '{}')::timestamptz from r where k = 'slot') + interval '7 minutes', null) $$,
                 'P0001', 'That time was just taken. Pick another.', 'c13 only the listed times');

-- ── d. Accept, Request to take it, Accept / Deny ───────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000c');
insert into r select 'd1', public.recruit_calls();
select is((select jsonb_array_length(v->'calls') from r where k = 'd1'), 2, 'd1 Ross sees both calls');
select ok((select c->'owner_id' = 'null'::jsonb from r, jsonb_array_elements(v->'calls') c where k = 'd1' and c->'app'->>'first' = 'Maria'), 'd2 unclaimed');
select is((select c->'app'->>'phone' from r, jsonb_array_elements(v->'calls') c where k = 'd1' and c->'app'->>'first' = 'Maria'), '+15125550101', 'd3 the card has her number');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.recruit_call_claim(pg_temp.call('maria@example.com')) $$, 'd4 Lee accepts Maria''s call');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000c');
select throws_ok($$ select public.recruit_call_claim(pg_temp.call('maria@example.com')) $$, 'P0001', 'Lee already took it. You can ask to take it.', 'd5 Ross can''t accept it now');
select is((select c->>'owner_name' from jsonb_array_elements(public.recruit_calls()->'calls') c where c->'app'->>'first' = 'Maria'), 'Lee Leader', 'd6 Ross sees it''s Lee''s');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.recruit_call_claim(pg_temp.call('sam@example.com')) $$, '42501', null, 'd7 a member can''t accept one');
select pg_temp.as_user('a1211000-0000-4000-8000-0000000000ad');
select throws_ok($$ select public.recruit_call_claim(pg_temp.call('sam@example.com')) $$, '42501', null, 'd8 nor an admin (leaders decide)');
select pg_temp.as_owner();
select is((select assigned_to from public.team_applications where email = 'maria@example.com'), 'a1211000-0000-4000-8000-00000000000a'::uuid, 'd9 Lee is handling Maria on Recruiting');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000c');
insert into r select 'd10', public.recruit_call_request(pg_temp.call('maria@example.com'));
select is((select v->>'ok' from r where k = 'd10'), 'true', 'd10 Ross asks to take it');
select is((select public.recruit_call_request(pg_temp.call('maria@example.com'))->>'already'), 'true', 'd11 asking twice: one ask');
select pg_temp.as_owner();
select is(pg_temp.bells('a1211000-0000-4000-8000-00000000000a', 'recruit_call_handoff'), 1, 'd12 Lee is asked (bell + push)');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000c');
select throws_ok(format($$ select public.recruit_call_answer(%L, true) $$, (select v->>'id' from r where k = 'd10')), '42501', null, 'd13 Ross can''t answer his own ask');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000a');
select lives_ok(format($$ select public.recruit_call_answer(%L, false) $$, (select v->>'id' from r where k = 'd10')), 'd14 Lee denies');
select pg_temp.as_owner();
select is((select owner_id from public.recruit_calls where id = pg_temp.call('maria@example.com')), 'a1211000-0000-4000-8000-00000000000a'::uuid, 'd15 still Lee''s');
select is((select title from public.notifications where profile_id = 'a1211000-0000-4000-8000-00000000000c' and type = 'recruit_call_handoff'), 'Lee Leader is keeping the call with Maria Lopez', 'd16 Ross is told');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000c');
insert into r select 'd17', public.recruit_call_request(pg_temp.call('maria@example.com'));
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000a');
select lives_ok(format($$ select public.recruit_call_answer(%L, true) $$, (select v->>'id' from r where k = 'd17')), 'd17 asked again: Lee accepts');
select pg_temp.as_owner();
select is((select owner_id from public.recruit_calls where id = pg_temp.call('maria@example.com')), 'a1211000-0000-4000-8000-00000000000c'::uuid, 'd18 it''s Ross''s now');
select is((select assigned_to from public.team_applications where email = 'maria@example.com'), 'a1211000-0000-4000-8000-00000000000c'::uuid, 'd19 and he''s handling Maria');
select is((select count(*)::int from public.team_application_log where application_id = pg_temp.app('maria') and kind = 'call'), 6, 'd20 every move logged (booked, took, asked, kept, asked, gave)');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000a');
select throws_ok(format($$ select public.recruit_call_answer(%L, true) $$, (select v->>'id' from r where k = 'd17')), 'P0001', 'That ask was already answered', 'd21 answered once');

-- ── e. the applicant moves or cancels with their link ─────────────────────────────────────────────────────────────
select pg_temp.as_bot();
insert into r select 'e1', public.recruit_call_book(pg_temp.tok('maria@example.com'), (select (v #>> '{}')::timestamptz from r where k = 'slot2'), null);
select is((select v->>'moved' from r where k = 'e1'), 'true', 'e1 Maria moves her call');
select pg_temp.as_owner();
select is((select owner_id from public.recruit_calls where id = pg_temp.call('maria@example.com')), 'a1211000-0000-4000-8000-00000000000c'::uuid, 'e2 still Ross''s');
select is((select count(*)::int from public.notifications where profile_id = 'a1211000-0000-4000-8000-00000000000c' and title = 'Maria Lopez moved your recruitment call'), 1, 'e3 Ross is told it moved');
select is((select tz from public.recruit_calls where id = pg_temp.call('maria@example.com')), 'America/New_York', 'e4 her zone kept');
select pg_temp.as_bot();
select lives_ok($$ select public.recruit_call_cancel(pg_temp.tok('sam@example.com')) $$, 'e5 Sam cancels');
select pg_temp.as_owner();
select is((select stage from public.team_applications where email = 'sam@example.com'), 'new', 'e6 Sam is back to New (needs a time)');
select is((select count(*)::int from public.recruit_calls c join public.team_applications a on a.id = c.application_id where a.email = 'sam@example.com' and c.status = 'canceled'), 1, 'e7 the call is canceled');
select pg_temp.as_bot();
select lives_ok($$ select public.recruit_call_book(pg_temp.tok('kim@example.com'), (select (v #>> '{}')::timestamptz from r where k = 'slot'), null) $$, 'e8 Sam''s time opened for Kim');

-- ── f. reminders: unclaimed 1 h before; the owner 15 min before; then "How did it go?" ─────────────────────────────
select pg_temp.as_owner();
delete from public.notifications where profile_id::text like 'a1211000-%';
update public.recruit_calls set starts_at = now() + interval '40 minutes' where id = pg_temp.call('kim@example.com');
update public.recruit_calls set starts_at = now() + interval '10 minutes' where id = pg_temp.call('maria@example.com');
insert into r select 'f1', public.recruit_call_tick();
select is((select (v->>'nudged')::int from r where k = 'f1'), 1, 'f1 Kim''s unclaimed call nudged');
select is(pg_temp.bells('a1211000-0000-4000-8000-00000000000a', 'recruit_call_soon'), 1, 'f2 Lee reminded (unclaimed)');
select is(pg_temp.bells('a1211000-0000-4000-8000-0000000000ad', 'recruit_call_admin'), 1, 'f3 admin warned: nobody claimed it');
select is(pg_temp.bells('a1211000-0000-4000-8000-00000000000c', 'recruit_call_soon'), 2, 'f4 Ross: the nudge + his own 15-minute reminder');
select is((select (v->>'nudged')::int + (v->>'owner')::int from public.recruit_call_tick() v), 0, 'f5 each reminder once');
update public.recruit_calls set starts_at = now() - interval '20 minutes' where id = pg_temp.call('maria@example.com');
select is((select (v->>'asked')::int from public.recruit_call_tick() v), 1, 'f6 after the call: How did it go?');
select is((select count(*)::int from public.notifications where profile_id = 'a1211000-0000-4000-8000-00000000000c' and title = 'How did it go with Maria Lopez?'), 1, 'f7 asked of Ross (the owner)');

-- ── g. How did it go ──────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.recruit_call_outcome(pg_temp.call('maria@example.com'), 'next') $$, '42501', null, 'g1 only the owner marks it');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000c');
select throws_ok($$ select public.recruit_call_outcome(pg_temp.call('kim@example.com'), 'next') $$, 'P0001', 'The call hasn''t started yet', 'g2 not before it starts');
select lives_ok($$ select public.recruit_call_outcome(pg_temp.call('maria@example.com'), 'next') $$, 'g3 Ross: next step');
select pg_temp.as_owner();
select is((select stage from public.team_applications where email = 'maria@example.com'), 'interview', 'g4 Maria → Interview');
update public.recruit_calls set starts_at = now() - interval '20 minutes' where id = pg_temp.call('kim@example.com');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000a');
select lives_ok($$ select public.recruit_call_outcome(pg_temp.call('kim@example.com'), 'no_show') $$, 'g5 unclaimed: any leader can mark a no show');
select pg_temp.as_owner();
select is((select stage from public.team_applications where email = 'kim@example.com'), 'new', 'g6 Kim → New (needs a time)');
select ok((select (public.recruit_call_view(pg_temp.tok('kim@example.com'))->'call') = 'null'::jsonb), 'g7 and her link can book again');

-- ── h. recruiting hours ───────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000a');
select is((select public.recruit_hours_mine()->>'saved'), 'false', 'h1 default hours until saved');
select throws_ok($$ select public.recruit_hours_save('{"Mon":{"on":true,"start":"5:00 PM","end":"9:00 AM"}}', 'America/Chicago') $$, 'P0001', 'Mon ends before it starts', 'h2 bad hours refused');
select lives_ok($$ select public.recruit_hours_save('{"Sun":{"on":true,"start":"10:00 AM","end":"12:00 PM"}}', 'America/Chicago') $$, 'h3 Lee: Sundays 10-12 only');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000c');
select lives_ok($$ select public.recruit_hours_save('{"Sun":{"on":true,"start":"10:00 AM","end":"12:00 PM"}}', 'America/Chicago') $$, 'h4 Ross the same');
select pg_temp.as_bot();
select ok((select bool_and(extract(dow from (s::timestamptz at time zone 'America/Chicago')) = 0
                       and (s::timestamptz at time zone 'America/Chicago')::time between '10:00' and '11:45')
             from jsonb_array_elements_text(public.recruit_call_view(pg_temp.tok('kim@example.com'))->'slots') s), 'h5 only Sunday 10-11:45 offered now');
select pg_temp.as_user('a1211000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.recruit_hours_save('{}', 'America/Chicago') $$, '42501', null, 'h6 a member has no recruiting hours');

-- ── i. emails due and the Discord queue ───────────────────────────────────────────────────────────────────────────
select pg_temp.as_owner();
update public.recruit_calls set created_at = now() - interval '5 minutes', moved_at = null, starts_at = now() + interval '1 day', discord_at = null, mail_confirm_at = null
 where id = pg_temp.call('maria@example.com');
select pg_temp.as_bot();
insert into r select 'i1', public.recruit_call_mail_take();
select is((select v->0->>'kind' from r where k = 'i1'), 'confirm', 'i1 an unsent confirmation is due');
select ok((select length(v->0->>'token') = 64 and v->0->>'email' = 'maria@example.com' from r where k = 'i1'), 'i2 with her link and email');
select is(jsonb_array_length(public.recruit_call_mail_take()), 0, 'i3 taken once');
insert into r select 'i4', public.team_bot_calls_take();
select is((select v->0->>'name' from r where k = 'i4'), 'Maria Lopez', 'i4 the bot posts the booking');
select ok((select not (v->0 ? 'phone') and not (v->0 ? 'email') from r where k = 'i4'), 'i5 no phone or email for Discord');
select is(jsonb_array_length(public.team_bot_calls_take()), 0, 'i6 posted once');

select * from finish();
rollback;
