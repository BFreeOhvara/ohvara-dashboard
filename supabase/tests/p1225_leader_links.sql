begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1225: a Team Leader's own sign-up link. Nate owns Saint Imperial (house), Roos co-leads, Ben is a member. Oscar owns
-- Rivera Agency. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1225000-0000-4000-8000-00000000000a'::uuid, 'p1225_nate@example.invalid', 'Nate Hester'),
               ('a1225000-0000-4000-8000-00000000000c'::uuid, 'p1225_roos@example.invalid', 'Roos Sainval'),
               ('a1225000-0000-4000-8000-00000000000b'::uuid, 'p1225_ben@example.invalid', 'Ben Agent'),
               ('a1225000-0000-4000-8000-00000000000e'::uuid, 'p1225_oscar@example.invalid', 'Oscar Owner'),
               ('a1225000-0000-4000-8000-0000000000ad'::uuid, 'p1225_ada@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null where id::text like 'a1225000-%';
update public.profiles set role = 'admin' where id = 'a1225000-0000-4000-8000-0000000000ad';
update public.profiles set phone = '+15125550777' where id = 'a1225000-0000-4000-8000-00000000000b';
create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.nate() returns void language sql as $$ select pg_temp.as_user('a1225000-0000-4000-8000-00000000000a') $$;
create function pg_temp.roos() returns void language sql as $$ select pg_temp.as_user('a1225000-0000-4000-8000-00000000000c') $$;
create function pg_temp.ada() returns void language sql as $$ select pg_temp.as_user('a1225000-0000-4000-8000-0000000000ad') $$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true); $$;
create function pg_temp.as_site() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true); $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1225000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1225000-0000-4000-8000-00000000000a', 'a1225000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '2 years'),
  ('b1225000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1225000-0000-4000-8000-00000000000e', 'a1225000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1225000-0000-4000-8000-000000000001';
select public.agent_team_put('a1225000-0000-4000-8000-00000000000a', 'b1225000-0000-4000-8000-000000000001', 'leader', 'a1225000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1225000-0000-4000-8000-00000000000c', 'b1225000-0000-4000-8000-000000000001', 'admin', 'a1225000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1225000-0000-4000-8000-00000000000b', 'b1225000-0000-4000-8000-000000000001', 'admin', 'a1225000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1225000-0000-4000-8000-00000000000e', 'b1225000-0000-4000-8000-000000000002', 'leader', 'a1225000-0000-4000-8000-00000000000e');
select pg_temp.nate();
select public.team_leader_set('a1225000-0000-4000-8000-00000000000c', true);
select pg_temp.as_owner();
create function pg_temp.app(e text) returns public.team_applications language sql security definer as $$ select a from public.team_applications a where email = e order by created_at desc limit 1 $$;
create function pg_temp.person(e text) returns public.team_people language sql security definer as $$ select p from public.team_people p where p.email = e limit 1 $$;
create function pg_temp.seen(e text) returns jsonb language sql as $$ select x from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'email' = e $$;
create function pg_temp.n_people() returns int language sql security definer as $$ select count(*)::int from public.team_people where team_id = 'b1225000-0000-4000-8000-000000000001' $$;
create function pg_temp.bells(u text) returns int language sql security definer as $$ select count(*)::int from public.notifications where profile_id = ('a1225000-0000-4000-8000-0000000000' || u)::uuid $$;
create function pg_temp.told(u text, w text) returns boolean language sql security definer as $$ select exists (select 1 from public.notifications n where profile_id = ('a1225000-0000-4000-8000-0000000000' || u)::uuid and to_jsonb(n)::text like w) $$;
create function pg_temp.sign(slug text, f text, l text, e text, ph text, lic boolean, crs date default null, pth text default null) returns jsonb language sql as $$
  select public.leader_link_apply(slug, f, l, e, ph, 'TX', lic, 'new', null, coalesce(pth, case when lic then 'licensed' else 'getting_licensed' end), crs) $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'America/Chicago')::date $$;

-- ── a. who can get in ──
create temp table calls (n text, q text);
insert into calls values ('leader_link', 'select public.leader_link()'), ('leader_link_set', 'select public.leader_link_set(true, false)'),
  ('leader_link_call', 'select public.leader_link_call(gen_random_uuid(), true)');
create temp table site_calls (n text, q text);
insert into site_calls values ('view', $q$select public.leader_link_view('nate')$q$),
  ('apply', $q$select public.leader_link_apply('nate', 'A', 'B', 'a@b.co', '+15125550000', 'TX', true, 'new')$q$),
  ('ensure', $q$select public.leader_link_ensure(gen_random_uuid(), gen_random_uuid())$q$), ('cancels', 'select public.recruit_call_mail_cancels()'),
  ('mark', $q$select public.recruit_call_mail_mark(gen_random_uuid(), 'met', true)$q$), ('table', 'select * from public.leader_links');
grant all on calls, site_calls to anon, authenticated;
select pg_temp.as_anon();
select throws_ok(q, '42501', null, 'signed out: ' || n) from (select * from calls union all select * from site_calls) z;
select pg_temp.as_user('a1225000-0000-4000-8000-00000000000b');
select throws_ok(q, '42501', null, 'team agent: ' || n) from (select * from calls union all select * from site_calls) z;
select pg_temp.as_user('a1225000-0000-4000-8000-00000000000e');
select throws_ok(q, '42501', null, 'another agency''s owner: ' || n) from (select * from calls union all select * from site_calls) z;
select pg_temp.nate();
select throws_ok(q, '42501', null, 'a leader can''t call the site''s side: ' || n) from site_calls;
select pg_temp.ada();
select is(public.leader_link() ->> 'leader', 'false', 'an admin has no link of their own');
select is(public.leader_link() ->> 'slug', null, 'and gets no address');
select throws_ok('select public.leader_link_set(false)', '42501', null, 'an admin can''t switch one');

-- ── b. the link ──
select pg_temp.nate();
select is(public.leader_link() ->> 'slug', 'nate', 'Nate gets /join/nate');
select is(public.leader_link() ->> 'on', 'true', 'it starts on');
select is(public.leader_link() ->> 'slug', 'nate', 'asking again doesn''t make another');
select pg_temp.roos();
select is(public.leader_link() ->> 'slug', 'roos', 'Roos gets /join/roos');
select pg_temp.as_site();
select is(public.leader_link_view(' NATE '), '{"ok": true, "name": "Nate Hester", "first": "Nate", "team": "Saint Imperial"}'::jsonb, 'the site gets the name, nothing else');
select is(public.leader_link_view('nobody'), '{"ok": false}'::jsonb, 'a made-up link is not a link');
select is(public.leader_link_view(null), '{"ok": false}'::jsonb, 'no link at all');

-- ── c. someone new, not licensed, course starts next week ──
create temp table b4 as select pg_temp.bells('0a') nate, pg_temp.bells('0c') roos, pg_temp.bells('ad') ada;
grant all on b4 to service_role, authenticated;
select is(pg_temp.sign('nate', 'marcus', 'hill', 'marcus@example.com', '+15125550101', false, pg_temp.today() + 7), '{"ok": true, "link": true, "first": "Nate"}'::jsonb, 'signed up');
select is((pg_temp.app('marcus@example.com')).stage, 'studying', 'past Call booked: Studying');
select is((pg_temp.app('marcus@example.com')).assigned_to, 'a1225000-0000-4000-8000-00000000000a'::uuid, 'Nate has them');
select is((pg_temp.app('marcus@example.com')).utm ->> 'source', 'Nate''s link', 'source: Nate''s link');
select is((pg_temp.app('marcus@example.com')).book_token, null, 'no booking link, so no "pick your call time" email');
select is((select count(*)::int from public.recruit_calls c where c.application_id = (pg_temp.app('marcus@example.com')).id), 0, 'no recruitment call');
select is(pg_temp.bells('0a') - nate, 1, 'Nate gets one ping') from b4;
select is(pg_temp.bells('0c') - roos, 0, 'Roos gets none') from b4;
select is(pg_temp.bells('ad') - ada, 0, 'the admin gets none') from b4;
select ok(pg_temp.told('0a', '%Marcus Hill signed up with your link%Course starts%') or pg_temp.told('0a', '%Course starts%Marcus Hill signed up with your link%'), 'the ping says who and when the course starts');
select is(public.team_bot_recruits_take(), '[]'::jsonb, 'the bot has nothing to post in leaders-chat');
select pg_temp.nate();
select is(pg_temp.seen('marcus@example.com') ->> 'step', 'studying', 'on the Tracker at Studying');
select is(pg_temp.seen('marcus@example.com') ->> 'handler_name', 'Nate Hester', 'under Nate');
select is(pg_temp.seen('marcus@example.com') -> 'dates' ->> 'course_start', (pg_temp.today() + 7)::text, 'with the course date');
select ok(pg_temp.seen('marcus@example.com') -> 'log' @> '[{"text": "Signed up with Nate''s link"}]', 'the history says how');
select is(public.leader_link() -> 'sources' ->> (pg_temp.seen('marcus@example.com') ->> 'id'), 'Nate''s link', 'the Tracker can show the source');
select is(public.leader_link() ->> 'uses', '1', 'one sign-up counted');
select is((select count(*)::int from jsonb_array_elements(public.team_recruits() -> 'apps') x where x ->> 'email' = 'marcus@example.com'), 1, 'and in Recruiting once');

-- pressing the button again
select pg_temp.as_site();
create temp table n1 as select pg_temp.n_people() n; grant all on n1 to service_role, authenticated;
select is(pg_temp.sign('nate', 'Marcus', 'Hill', 'marcus@example.com', '+15125550101', false, pg_temp.today() + 7) ->> 'ok', 'true', 'again: still fine');
select is(pg_temp.n_people(), n, 'no second person') from n1;
select is((select count(*)::int from public.team_applications where email = 'marcus@example.com'), 1, 'no second application');
select is(pg_temp.bells('0a') - nate, 1, 'no second ping') from b4;

-- licensed, and a team builder
select is(pg_temp.sign('roos', 'Lena', 'Ortiz', 'lena@example.com', '+15125550102', true, pg_temp.today()) ->> 'first', 'Roos', 'Roos''s link');
select is((pg_temp.app('lena@example.com')).stage, 'contracting', 'licensed goes to Contracting');
select is((pg_temp.person('lena@example.com')).dates ? 'course_start', false, 'no course date for someone licensed');
select is((pg_temp.person('lena@example.com')).handler, 'a1225000-0000-4000-8000-00000000000c'::uuid, 'under Roos');
select pg_temp.sign('nate', 'Tia', 'Boss', 'tia@example.com', '+15125550103', true, null, 'team');
select is((pg_temp.app('tia@example.com')).path, 'team', 'leads a team is kept');
select pg_temp.sign('nate', 'Old', 'Date', 'olddate@example.com', '+15125550104', false, '2001-01-01');
select is((pg_temp.person('olddate@example.com')).dates ? 'course_start', false, 'a silly course date is dropped, the person is kept');

-- ── d. already in the system ──
-- applied on the site and booked a call; then met Nate, typed another email, same phone
select public.team_application_add('Dre', 'Cole', 'dre@example.com', '+15125550110', 'FL', false, 'new', null, '/', 'getting_licensed', '{"source":"fb"}');
select public.recruit_book_token('dre@example.com');
select public.recruit_call_book((pg_temp.app('dre@example.com')).book_token, (select s from public.recruit_open_slots('b1225000-0000-4000-8000-000000000001') s offset 200 limit 1), 'America/Chicago');
create temp table dre as select c.id from public.recruit_calls c where c.application_id = (pg_temp.app('dre@example.com')).id; grant all on dre to authenticated, service_role;
truncate n1; insert into n1 select pg_temp.n_people();
select pg_temp.sign('nate', 'Dre', 'Cole-Banks', 'andre.new@example.com', '+15125550110', false, pg_temp.today());   -- P1264: with another first name it would be somebody else (p1264_one_phone.sql, h)
select is((select count(*)::int from public.team_applications where phone = '+15125550110'), 1, 'same phone: one application');
select is((pg_temp.app('dre@example.com')).stage, 'studying', 'moved past Call booked');
select is((pg_temp.app('dre@example.com')).assigned_to, 'a1225000-0000-4000-8000-00000000000a'::uuid, 'nobody had them: Nate does');
select is((pg_temp.app('dre@example.com')).utm ->> 'source', 'fb', 'where they first came from is kept');
select is((pg_temp.person('dre@example.com')).name, 'Dre Cole', 'the form can''t rename someone');
select ok(exists (select 1 from public.team_application_log g where g.application_id = (pg_temp.app('dre@example.com')).id and g.note like '%Typed the name Dre Cole-Banks%andre.new@example.com%'), 'what they typed is written down');
select is((select status from public.recruit_calls where id = (select id from dre)), 'booked', 'their call is not touched');
select ok(pg_temp.told('0a', '%still have a call booked%Cancel it?%'), 'the ping asks about the call');
select pg_temp.roos();
select is(jsonb_array_length(public.leader_link() -> 'asks'), 0, 'Roos isn''t asked');
select throws_ok('select public.leader_link_call((select id from dre), true)', '42501', null, 'and can''t answer');
select public.recruit_call_claim((select id from dre));
select pg_temp.nate();
select is(public.leader_link() -> 'asks' -> 0 ->> 'name', 'Dre Cole', 'Nate is asked');
select throws_ok('select public.leader_link_call((select id from dre), null)', 'P0001', null, 'no answer is not a yes');
create temp table b5 as select pg_temp.bells('0c') roos; grant all on b5 to authenticated;
select is(jsonb_array_length(public.leader_link_call((select id from dre), true) -> 'asks'), 0, 'Nate cancels it');
select is(pg_temp.bells('0c') - roos, 1, 'Roos, who had taken the call, is told') from b5;
select throws_ok('select public.leader_link_call((select id from dre), true)', 'P0001', null, 'once');
select pg_temp.as_site();
select is((select status || ' ' || canceled_by from public.recruit_calls where id = (select id from dre)), 'canceled leader', 'canceled');
select is((select x ->> 'leader' from jsonb_array_elements(public.recruit_call_mail_cancels()) x), 'Nate', 'one email to say so');
select is(public.recruit_call_mail_cancels(), '[]'::jsonb, 'taken once');
select public.recruit_call_mail_mark((select id from dre), 'met', false);
select is(jsonb_array_length(public.recruit_call_mail_cancels()), 1, 'given back when sending fails');
select is((pg_temp.app('dre@example.com')).stage, 'studying', 'still at Studying after the cancel');

-- keeping the call
select public.team_application_add('Kay', 'Keep', 'kay@example.com', '+15125550111', 'FL', true, '1-2', null, '/', 'licensed');
select public.recruit_book_token('kay@example.com');
select public.recruit_call_book((pg_temp.app('kay@example.com')).book_token, (select s from public.recruit_open_slots('b1225000-0000-4000-8000-000000000001') s offset 200 limit 1), 'America/Chicago');
select pg_temp.sign('nate', 'Kay', 'Keep', 'kay@example.com', '+15125550111', true);
select pg_temp.nate();
select is(jsonb_array_length(public.leader_link_call(((public.leader_link() -> 'asks' -> 0) ->> 'id')::uuid, false) -> 'asks'), 0, 'Keep it: not asked again');
select pg_temp.as_owner();
select is((select status from public.recruit_calls where application_id = (pg_temp.app('kay@example.com')).id), 'booked', 'and the call stays');

-- Roos already has them, further along: nothing goes backwards, nobody is taken from Roos
select pg_temp.roos();
select public.team_tracker_add('Paula Pass', '5125550120', 'passed');
select pg_temp.as_site();
select pg_temp.sign('nate', 'Paula', 'Pass', 'paula@example.com', '+15125550120', false, pg_temp.today());
select is((select count(*)::int from public.team_people where name = 'Paula Pass'), 1, 'same phone on the Tracker: one person');
select is((pg_temp.person('paula@example.com')).step, 'passed', 'she stays at Passed');
select is((pg_temp.person('paula@example.com')).handler, 'a1225000-0000-4000-8000-00000000000c'::uuid, 'and with Roos');
select ok(pg_temp.told('0a', '%Roos is handling them%'), 'Nate is told Roos has her');
select pg_temp.roos();
select is(pg_temp.seen('paula@example.com') ->> 'step', 'passed', 'still Passed after the page reloads');
select is(pg_temp.seen('paula@example.com') ->> 'handler_name', 'Roos Sainval', 'still Roos after the page reloads');

-- a name typed in with no number
select public.team_tracker_add('Nora Noname', null, 'studying');
select pg_temp.as_site();
select pg_temp.sign('nate', 'nora', 'noname', 'nora@example.com', '+15125550121', false);
select is((select count(*)::int from public.team_people where name = 'Nora Noname'), 1, 'the exact name with no number: the same person');

-- someone with an Ohvara account already
truncate n1; insert into n1 select pg_temp.n_people();
select is(pg_temp.sign('nate', 'Ben', 'Agent', 'other@example.com', '+15125550777', true) ->> 'ok', 'true', 'an agent on the team uses the link');
select is(pg_temp.n_people(), n, 'no second Ben') from n1;
select is((select count(*)::int from public.team_applications where phone = '+15125550777'), 0, 'and no application for someone who has an account');

-- not a fit before, or left: back on the same record
select pg_temp.nate();
select public.team_recruit_update((pg_temp.app('tia@example.com')).id, 'not_fit');
select public.team_tracker_change((pg_temp.person('olddate@example.com')).id, '{"out": "left"}');
select pg_temp.as_site();
select pg_temp.sign('nate', 'Tia', 'Boss', 'tia@example.com', '+15125550103', true);
select is((select count(*)::int from public.team_people where email = 'tia@example.com'), 1, 'declined before: still one person');
select is((select a.status from public.team_applications a join public.team_people p on p.application_id = a.id where p.email = 'tia@example.com'), 'pending', 'with an open application again');
select pg_temp.sign('nate', 'Old', 'Date', 'olddate@example.com', '+15125550104', false);
select is((pg_temp.person('olddate@example.com')).out, null, 'left before: back on the Tracker');

-- ── e. off, reset, no longer a leader ──
select pg_temp.nate();
select is(public.leader_link_set(false) ->> 'on', 'false', 'off');
select pg_temp.as_site();
select is(public.leader_link_view('nate'), '{"ok": false}'::jsonb, 'off: not a link');
select is(pg_temp.sign('nate', 'Late', 'Comer', 'late@example.com', '+15125550130', true), '{"ok": false, "link": false}'::jsonb, 'off: nothing saved, the site uses the normal form');
select is((select count(*)::int from public.team_applications where email = 'late@example.com'), 0, 'really nothing');
select pg_temp.nate();
select is(public.leader_link_set(true) ->> 'slug', 'nate', 'on again, same address');
create temp table fresh as select public.leader_link_set(null, true) ->> 'slug' s; grant all on fresh to service_role, authenticated;
select matches(s, '^nate-[0-9a-f]{6}$', 'reset: a new address') from fresh;
select is(public.leader_link() ->> 'on', 'true', 'the new one is on');
select pg_temp.as_site();
select is(public.leader_link_view('nate') ->> 'ok', 'false', 'the old one is dead');
select is(public.leader_link_view(s) ->> 'first', 'Nate', 'the new one works') from fresh;
select is(public.leader_link_view('roos') ->> 'ok', 'true', 'Roos''s is untouched');
select pg_temp.nate();
select public.team_leader_set('a1225000-0000-4000-8000-00000000000c', false);
select pg_temp.as_site();
select is(public.leader_link_view('roos') ->> 'ok', 'false', 'no longer a leader: the link stops');

-- ── f. the public form is as it was ──
truncate b4; insert into b4 select pg_temp.bells('0a'), pg_temp.bells('0c'), pg_temp.bells('ad');
select is(public.team_application_add('Pat', 'Public', 'pat@example.com', '+15125550140', 'TX', true, 'new', null, '/', 'licensed') ->> 'ok', 'true', 'public form');
select is((pg_temp.app('pat@example.com')).stage, 'new', 'New, needs a time');
select ok(public.recruit_book_token('pat@example.com') ->> 'token' is not null, 'and gets the booking link');
select ok(pg_temp.bells('ad') - ada = 1 and pg_temp.bells('0a') - nate = 1, 'leaders and admins are told as before') from b4;
select * from finish();
rollback;
