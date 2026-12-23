begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1232: Join our team from an Ohvara account. Nate owns Saint Imperial (house), Roos co-leads, Ben is a member. Oscar owns
-- Rivera Agency. Ada is an admin. Dana, Eli, Fay, Gus, Hal, Ivy, Jo are agents on their own. Demi is a sample account.
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('a1232000-0000-4000-8000-0000000000' || u.k)::uuid, 'authenticated', 'authenticated', 'p1232_' || u.e || '@example.invalid',
       case when u.e <> 'jo' then now() end,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('0a', 'nate', 'Nate Hester'), ('0c', 'roos', 'Roos Sainval'), ('0b', 'ben', 'Ben Agent'), ('0e', 'oscar', 'Oscar Owner'), ('ad', 'ada', 'Ada Admin'),
               ('d1', 'dana', 'Dana Whitfield'), ('e1', 'eli', 'Eli Stone'), ('f1', 'fay', 'Fay Lin'), ('61', 'gus', 'Gus Park'), ('62', 'hal', 'Hal Moss'),
               ('63', 'ivy', 'Ivy Cole'), ('64', 'jo', 'Jo Vance'), ('65', 'demi', 'Demi Sample')) u(k, e, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, is_test = false, timezone = 'America/Chicago', billing_status = 'none', phone = null where id::text like 'a1232000-%';
update public.profiles set role = 'admin' where id = 'a1232000-0000-4000-8000-0000000000ad';
update public.profiles set is_demo = true where id = 'a1232000-0000-4000-8000-000000000065';
update public.profiles set phone = '+15125551232', npn = '19283746', billing_status = 'past_due' where id = 'a1232000-0000-4000-8000-0000000000d1';
create function pg_temp.uid(k text) returns uuid language sql immutable as $$ select ('a1232000-0000-4000-8000-0000000000' || k)::uuid $$;
create function pg_temp.act(k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(k), 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.as_anon() returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true); $$;
create function pg_temp.as_site() returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true); $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_licenses (profile_id, state) values (pg_temp.uid('d1'), 'TX'), (pg_temp.uid('d1'), 'FL');
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1232000-0000-4000-8000-000000000001', 'Saint Imperial', pg_temp.uid('0a'), pg_temp.uid('0a'), 'house', 'active', true, now() - interval '2 years'),
  ('b1232000-0000-4000-8000-000000000002', 'Rivera Agency', pg_temp.uid('0e'), pg_temp.uid('0e'), 'agency', 'active', true, now());
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1232000-0000-4000-8000-000000000001';
select public.agent_team_put(pg_temp.uid('0a'), 'b1232000-0000-4000-8000-000000000001', 'leader', pg_temp.uid('0a'));
select public.agent_team_put(pg_temp.uid('0c'), 'b1232000-0000-4000-8000-000000000001', 'admin', pg_temp.uid('0a'));
select public.agent_team_put(pg_temp.uid('0b'), 'b1232000-0000-4000-8000-000000000001', 'admin', pg_temp.uid('0a'));
select public.agent_team_put(pg_temp.uid('0e'), 'b1232000-0000-4000-8000-000000000002', 'leader', pg_temp.uid('0e'));
select pg_temp.act('0a');
select public.team_leader_set(pg_temp.uid('0c'), true);
select public.recruit_hours_save('{"Mon":{"on":true,"start":"8:00 AM","end":"9:00 PM"},"Tue":{"on":true,"start":"8:00 AM","end":"9:00 PM"},"Wed":{"on":true,"start":"8:00 AM","end":"9:00 PM"},"Thu":{"on":true,"start":"8:00 AM","end":"9:00 PM"},"Fri":{"on":true,"start":"8:00 AM","end":"9:00 PM"},"Sat":{"on":true,"start":"8:00 AM","end":"9:00 PM"},"Sun":{"on":true,"start":"8:00 AM","end":"9:00 PM"}}'::jsonb);
select pg_temp.as_owner();
create function pg_temp.app(k text) returns public.team_applications language sql security definer as $$ select a from public.team_applications a where agent_id = pg_temp.uid(k) order by created_at desc, (status = 'pending') desc limit 1 $$;
create function pg_temp.told(k text, w text) returns int language sql security definer as $$ select count(*)::int from public.notifications where profile_id = pg_temp.uid(k) and title like w $$;
create function pg_temp.people(k text) returns int language sql security definer as $$ select count(*)::int from public.team_people where agent_id = pg_temp.uid(k) or email = (select email from auth.users where id = pg_temp.uid(k)) $$;
create function pg_temp.bill(k text) returns text language sql security definer as $$ select billing_status || (select count(*) from public.agent_team_members where agent_id = p.id) from public.profiles p where id = pg_temp.uid(k) $$;
create function pg_temp.body(e text, o jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('first', initcap(e), 'last', 'Tester', 'email', 'p1232_' || e || '@example.invalid', 'phone', '+1512555' || lpad((abs(hashtext(e)) % 10000)::text, 4, '0'),
    'states', '["TX","GA"]'::jsonb, 'npn', '555123', 'licensed', true, 'years', '3-5', 'contracted', false, 'why', 'Training') || o $$;
create function pg_temp.row(e text) returns jsonb language sql as $$ select x from jsonb_array_elements(public.team_recruits() -> 'apps') x where x ->> 'email' = 'p1232_' || e || '@example.invalid' limit 1 $$;

-- ── a. who can get in ──
create temp table calls (n text, q text);
insert into calls values ('view', 'select public.join_team_view()'), ('apply', $q$select public.join_team_apply('{}')$q$), ('withdraw', 'select public.join_team_withdraw()'),
  ('accept', 'select public.join_team_accept()'), ('offer', 'select public.team_recruit_offer(gen_random_uuid())');
create temp table inner_calls (n text, q text);
insert into inner_calls values ('mine', 'select public.join_mine(gen_random_uuid())'), ('token', 'select public.join_book_token(gen_random_uuid())'), ('convert', 'select public.join_requests_convert()'),
  ('tell', 'select public.join_tell_leaders(gen_random_uuid())'), ('track', 'select public.join_track(gen_random_uuid())'), ('account', $q$select public.team_application_account(null, 'a@b.co')$q$),
  ('table', 'select * from public.team_applications');
grant all on calls, inner_calls to anon, authenticated;
select pg_temp.as_anon();
select throws_ok(q, '42501', null, 'signed out: ' || n) from (select * from calls union all select * from inner_calls) z;
select pg_temp.act('ad');
select throws_ok(q, '42501', null, 'admin isn''t an agent: ' || n) from calls where n in ('view', 'apply', 'withdraw', 'accept');
select pg_temp.act('d1');
select throws_ok(q, '42501', null, 'agent, inner: ' || n) from inner_calls;
select throws_ok(q, '42501', null, 'an agent can''t let anyone in') from calls where n = 'offer';
select pg_temp.act('0e');
select throws_ok(q, '42501', null, 'an agency owner can''t let anyone into ours') from calls where n = 'offer';
select pg_temp.act('0b');
select throws_ok($$ select public.join_team_apply(pg_temp.body('ben')) $$, 'P0001', 'You''re already on a team', 'a member can''t apply');
select pg_temp.act('65');
select is(public.join_team_view() ->> 'team', null, 'a sample account has no team to join');
select throws_ok($$ select public.join_team_apply(pg_temp.body('demi')) $$, 'P0001', null, 'and can''t apply');
select pg_temp.act('0e');
select is(public.join_team_view() -> 'owner' ->> 'name', 'Rivera Agency', 'an owner is told to close theirs first');
select throws_ok($$ select public.join_team_apply(pg_temp.body('oscar')) $$, 'P0001', null, 'an owner can''t apply');

-- ── b. prefill + the form's rules (Dana's account is unpaid) ──
select pg_temp.act('d1');
select is(public.join_team_view() -> 'me', '{"first":"Dana","last":"Whitfield","email":"p1232_dana@example.invalid","phone":"+15125551232","states":["FL","TX"],"npn":"19283746"}'::jsonb, 'filled in from the account');
select is(public.join_team_view() -> 'app', 'null'::jsonb, 'no application yet');
select throws_ok(format('select public.join_team_apply(pg_temp.body(''dana'', %L))', o), 'P0001', w, 'refused: ' || w) from (values
  ('{"first":" "}', 'Add your first and last name'), ('{"email":"nope"}', 'That email doesn''t look right'), ('{"phone":"12"}', 'Add a 10-digit US cell number'), ('{"states":[]}', 'Pick at least one state'),
  ('{"states":["Texas"]}', 'Pick at least one state'), ('{"licensed":"yes"}', 'Answer every question'), ('{"contracted":null}', 'Answer every question'), ('{"years":"9"}', 'Pick your years in insurance'), ('{"npn":"abc"}', 'An NPN is 4 to 10 digits')) v(o, w);
select is((public.join_team_apply(pg_temp.body('dana', '{"contracted":true,"contracted_with":"Old Shop","phone":"(512) 555-1232"}')) ->> 'ok')::boolean, true, 'Dana applies');
select is(public.join_team_apply(pg_temp.body('dana')) ->> 'again', 'true', 'a second tap is the same application');
select is((select source || '|' || stage || '|' || path || '|' || state || '|' || phone || '|' || contracted_with from pg_temp.app('d1')), 'Ohvara account|new|licensed|GA|+15125551232|Old Shop', 'saved with source Ohvara account');
select is(pg_temp.told('0a', 'New applicant: Dana%') + pg_temp.told('0c', 'New applicant: Dana%') + pg_temp.told('ad', 'New applicant: Dana%'), 3, 'both leaders and the admin are told, once each');
select is(pg_temp.told('0b', 'New applicant%'), 0, 'members aren''t');
select is(pg_temp.people('d1'), 1, 'one Tracker record');
select ok(jsonb_array_length(public.join_team_view() -> 'slots') > 20, 'times to pick from');
select is(length(public.join_team_view() -> 'app' ->> 'token'), 64, 'with the private link the booking uses');
select is(pg_temp.bill('d1'), 'past_due0', 'applying changes nothing about the plan or bill');

-- ── c. the call (recruit-call's own functions) ──
create temp table tok (t text, s timestamptz); grant all on tok to authenticated, service_role;
insert into tok select v -> 'app' ->> 'token', (v -> 'slots' ->> 5)::timestamptz from public.join_team_view() v;
select pg_temp.as_site();
select is(public.recruit_call_book((select t from tok), (select s from tok), 'America/New_York') ->> 'moved', 'false', 'books');
select pg_temp.act('d1');
select is((public.join_team_view() -> 'app' -> 'call' ->> 'at')::timestamptz, (select s from tok), 'the card has the call');
select pg_temp.act('0a');
select is(pg_temp.row('dana') ->> 'stage', 'booked', 'Recruiting shows it booked');
select is(pg_temp.row('dana') ->> 'account', 'true', 'marked as an Ohvara account');
select ok(pg_temp.row('dana') -> 'log' @> '[{"by":"Dana","kind":"call"}]', 'logged as Dana, not "on the site"');
select lives_ok($$ select public.recruit_call_claim((public.recruit_calls() -> 'calls' -> 0 ->> 'id')::uuid) $$, 'Nate accepts the call first');
select pg_temp.act('0c');
select throws_ok($$ select public.recruit_call_claim((public.recruit_calls() -> 'calls' -> 0 ->> 'id')::uuid) $$, 'P0001', null, 'Roos is too late');

-- ── d. let them in → their yes ──
select pg_temp.act('d1');
select throws_ok($$ select public.join_team_accept() $$, 'P0001', null, 'nothing to accept yet');
select pg_temp.act('0a');
select is((public.team_recruit_offer((pg_temp.row('dana') ->> 'id')::uuid) ->> 'ok')::boolean, true, 'Nate lets Dana in');
select is(public.team_recruit_offer((pg_temp.row('dana') ->> 'id')::uuid) ->> 'already', 'true', 'twice is once');
select is((pg_temp.row('dana') ->> 'offered') || (pg_temp.row('dana') ->> 'stage'), 'truejoined', 'shown as let in');
select throws_ok($$ select public.team_recruit_update((pg_temp.row('dana') ->> 'id')::uuid, 'contacted') $$, 'P0001', null, 'can''t slide back while the offer is open');
select is(pg_temp.told('d1', 'You''re in'), 1, 'Dana hears it');
select pg_temp.as_owner();
select is(public.agent_team_of(pg_temp.uid('d1')), null, 'but isn''t on the team until Dana says yes');
select pg_temp.act('d1');
select is(public.join_team_view() -> 'app' ->> 'offered', 'true', 'the card says You''re in');
select is(public.join_team_accept() ->> 'team', 'Saint Imperial', 'Dana joins');
select throws_ok($$ select public.join_team_accept() $$, 'P0001', null, 'once');
select pg_temp.as_owner();
select is(public.agent_team_of(pg_temp.uid('d1')), 'b1232000-0000-4000-8000-000000000001'::uuid, 'on the team');
select is((select status from pg_temp.app('d1')), 'invited', 'the application is closed as joined');
select is(pg_temp.told('0c', 'Dana Tester joined%'), 1, 'the leaders hear it');
select is((select detail from public.notifications where profile_id = pg_temp.uid('d1') and title like 'You''re on %'), 'Team prices start with your next bill.', 'prices said right');
select pg_temp.act('0a');
select lives_ok('select public.team_tracker()', 'the Tracker opens');
select is(pg_temp.people('d1'), 1, 'still one Tracker record');
select pg_temp.as_owner();
select is((select count(*)::int from public.team_people where agent_id = pg_temp.uid('d1') and application_id = (pg_temp.app('d1')).id), 1, 'tied to the account and the application');

-- ── e. applied on the site first: same application, not a second one ──
select pg_temp.as_site();
select lives_ok($$ select public.team_application_add('Eli', 'Stone', 'p1232_eli@example.invalid', '+15125550001', 'TX', true, '1-2', null, '/') $$, 'Eli applies on the site');
select lives_ok($$ select public.team_application_add('Jo', 'Vance', 'p1232_jo@example.invalid', '+15125550002', 'TX', true, '1-2', null, '/') $$, 'someone uses Jo''s email, which Jo never confirmed');
select pg_temp.act('e1');
select is(public.join_team_view() -> 'app' ->> 'status', 'pending', 'Eli''s card shows it');
select is(length(public.join_team_view() -> 'app' ->> 'token'), 64, 'and can book');
select is(public.join_team_apply(pg_temp.body('eli')) ->> 'again', 'true', 'applying again adds nothing');
select pg_temp.act('64');
select is(public.join_team_view() -> 'app', 'null'::jsonb, 'an unconfirmed email never picks up someone''s application');
select throws_ok($$ select public.join_team_apply(pg_temp.body('jo')) $$, 'P0001', null, 'and can''t double it');
select pg_temp.act('f1');
select throws_ok($$ select public.join_team_apply(pg_temp.body('eli')) $$, 'P0001', null, 'nobody can use another applicant''s email');
select pg_temp.act('0a');
select is(pg_temp.row('jo') ->> 'account', 'false', 'Jo''s has no account to let in');
select throws_ok($$ select public.team_recruit_offer((pg_temp.row('jo') ->> 'id')::uuid) $$, 'P0001', null, 'so it needs the invite');

-- ── f. withdraw, not right now, apply again ──
select pg_temp.act('f1');
select lives_ok($$ select public.join_team_apply(pg_temp.body('fay')) $$, 'Fay applies');
delete from tok; insert into tok select v -> 'app' ->> 'token', (v -> 'slots' ->> 9)::timestamptz from public.join_team_view() v;
select pg_temp.as_site();
select lives_ok($$ select public.recruit_call_book((select t from tok), (select s from tok), null) $$, 'and books');
select pg_temp.act('f1');
select lives_ok('select public.join_team_withdraw()', 'Fay withdraws');
select is(public.join_team_withdraw() ->> 'none', 'true', 'twice is fine');
select is(public.join_team_view() -> 'app', 'null'::jsonb, 'back to Apply');
select pg_temp.as_owner();
select is((select count(*)::int from public.recruit_calls c join public.team_applications a on a.id = c.application_id where a.agent_id = pg_temp.uid('f1') and c.status = 'booked'), 0, 'the call is canceled');
update public.team_applications set created_at = now() - interval '1 hour' where agent_id = pg_temp.uid('f1');  -- one transaction = one clock
select is(pg_temp.told('0a', '%withdrew%') + pg_temp.told('0c', '%withdrew%'), 2, 'the leaders are told');
select pg_temp.act('0a');
select throws_ok($$ select public.team_recruit_update((pg_temp.row('fay') ->> 'id')::uuid, 'contacted') $$, 'P0001', null, 'a withdrawn one can''t be reopened by a leader');
select pg_temp.act('f1');
select lives_ok($$ select public.join_team_apply(pg_temp.body('fay')) $$, 'Fay can apply again right away');
select is(pg_temp.people('f1'), 1, 'same Tracker record');
select pg_temp.act('0c');
select lives_ok($$ select public.team_recruit_offer(((pg_temp.app('f1')).id)) $$, 'Roos lets Fay in');
select lives_ok($$ select public.team_recruit_update(((pg_temp.app('f1')).id), 'not_fit') $$, 'then takes it back');
select is(pg_temp.told('f1', 'Not right now'), 1, 'Fay hears Not right now');
select pg_temp.act('f1');
select is(public.join_team_view() -> 'app' ->> 'offered', 'false', 'no offer left');
select is((public.join_team_view() -> 'app' ->> 'again_on')::date, (now() at time zone 'America/Chicago')::date + 30, 'can apply again in 30 days');
select throws_ok($$ select public.join_team_accept() $$, 'P0001', null, 'a taken-back offer can''t be accepted');
select throws_ok($$ select public.join_team_apply(pg_temp.body('fay')) $$, 'P0001', null, 'not before that');
select pg_temp.as_owner();
update public.team_applications set decided_at = now() - interval '31 days', created_at = now() - interval '40 days' where agent_id = pg_temp.uid('f1');
select pg_temp.act('f1');
select lives_ok($$ select public.join_team_apply(pg_temp.body('fay')) $$, 'after 30 days, yes');

-- ── g. an unpaid team of their own doesn't trap them; a live one does ──
select pg_temp.act('61');
select lives_ok($$ select public.join_team_apply(pg_temp.body('gus')) $$, 'Gus applies');
select pg_temp.act('ad');
select lives_ok($$ select public.team_recruit_offer(((pg_temp.app('61')).id)) $$, 'an admin lets Gus in');
select pg_temp.as_owner();
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values ('b1232000-0000-4000-8000-000000000003', 'Gus Group', pg_temp.uid('61'), pg_temp.uid('61'), 'agency', 'canceling', true);
select pg_temp.act('61');
select throws_ok($$ select public.join_team_accept() $$, 'P0001', null, 'a live team has to be closed first');
select pg_temp.as_owner();
select is((select status from public.agent_teams where id = 'b1232000-0000-4000-8000-000000000003'), 'canceling', 'we never close it for them');
update public.agent_teams set status = 'pending', active = false where id = 'b1232000-0000-4000-8000-000000000003';
select pg_temp.act('61');
select lives_ok($$ select public.join_team_accept() $$, 'one they never paid for doesn''t stop them');
select pg_temp.as_owner();
select is((select status from public.agent_teams where id = 'b1232000-0000-4000-8000-000000000003'), 'ended', 'and is closed');

-- ── h. old one-tap requests ──
update public.profiles set phone = '(512) 555-0444', npn = '777888' where id = pg_temp.uid('62');
insert into public.agent_licenses (profile_id, state) values (pg_temp.uid('62'), 'OH');
insert into public.agent_team_requests (agent_id, team_id) values (pg_temp.uid('62'), 'b1232000-0000-4000-8000-000000000001'), (pg_temp.uid('63'), 'b1232000-0000-4000-8000-000000000001');
select is(public.join_requests_convert(), 2, 'both old requests handled');
select is((select status || '|' || coalesce(years, 'not asked') || '|' || state from pg_temp.app('62')), 'pending|not asked|OH', 'Hal''s is an application');
select is(pg_temp.told('62', 'Pick a time%') + pg_temp.told('63', 'One more step%'), 2, 'Hal picks a time; Ivy, with nothing on file, is asked to apply');
select is((select count(*)::int from public.agent_team_requests where status = 'pending'), 0, 'none left open');
select is(public.join_requests_convert(), 0, 'running again does nothing');
select pg_temp.act('63');
select throws_ok('select public.team_request_join()', 'P0001', null, 'an old app is told to refresh');

-- ── i. the admin's list ──
select pg_temp.act('ad');
select ok(exists (select 1 from jsonb_array_elements(public.team_applications_open()) x where x ->> 'account' = 'true' and x ->> 'source' = 'Ohvara account'), 'admins see the source and the account');

select * from finish();
rollback;
