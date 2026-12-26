-- p1246_make_agent — pgTAP checks for 381_p1246_make_agent.sql: a recruit becomes an agent and back, $0 unless the leader pays for the
-- team's Dialer and says yes to that exact price. Saint Imperial's kind of team (house) and an outside agency.
-- RUN: `npm run test:sql -- supabase/tests/p1246_make_agent.sql` (PGlite, in memory). Never against live.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
grant usage on schema extensions to recruit;
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1379000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.s(k text) returns uuid language sql immutable as $$ select ('51379000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.p(k text) returns uuid language sql immutable as $$ select ('b1379000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.t(n int) returns uuid language sql immutable as $$ select ('c1379000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.be(k text, r text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', r, 'session_id', pg_temp.s(k))::text, true), set_config('role', r, true); $$;
create function pg_temp.bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('role', 'service_role', true); $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create temp table r (k text primary key, v jsonb);
grant all on r to authenticated, anon, service_role, recruit;
-- every place money could show up
create function pg_temp.money() returns text language sql as $$ select concat_ws('/', (select count(*) from public.lead_spend_charges), (select count(*) from public.dialer_subscriptions), (select count(*) from public.agent_billing_plans),
  (select count(*) from public.lead_spend_ledger), (select count(*) from public.agent_billing_events)) $$;

-- a = the leader who pays, b = a co-leader, c = the agency's owner, x = an admin; d, e, f = recruits
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', 'p1379_' || k || '@example.com', jsonb_build_object('provider', 'email', 'role', 'agent'), jsonb_build_object('full_name', nm), now(), now()
  from (values ('a', 'Casey Rivers'), ('b', 'Ben Agent'), ('c', 'Olga Other')) x(k, nm);
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values
  (pg_temp.t(1), 'Saint Test', pg_temp.u('a'), pg_temp.u('a'), 'house', 'active', true), (pg_temp.t(2), 'Outside Co', pg_temp.u('c'), pg_temp.u('c'), 'agency', 'active', true);
select public.agent_team_put(pg_temp.u('a'), pg_temp.t(1), 'leader', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('b'), pg_temp.t(1), 'admin', pg_temp.u('a'));
update public.agent_team_members set role = 'leader' where agent_id = pg_temp.u('b');
select public.agent_team_put(pg_temp.u('c'), pg_temp.t(2), 'leader', pg_temp.u('c'));
insert into public.team_tracker_settings (team_id, paths_on) values (pg_temp.t(1), true), (pg_temp.t(2), true) on conflict (team_id) do update set paths_on = true;
insert into public.team_people (id, team_id, name, step, phone, states) values (pg_temp.p('1'), pg_temp.t(1), 'Marcus Dunn', 'contracting', '+12145550101', '{TX,GA}'), (pg_temp.p('2'), pg_temp.t(1), 'Priya Nolan', 'contracting', null, '{}'), (pg_temp.p('3'), pg_temp.t(2), 'Sam West', 'contracting', null, '{}');
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', null, 'p1379_' || k || '@example.com', '{"provider":"email","role":"recruit"}', '{}', now(), now() from (values ('d'), ('e'), ('f')) x(k);
insert into public.team_path (person_id, team_id, email, made_by, user_id, sent_at, info, token)
select pg_temp.p(n), pg_temp.t(t), 'p1379_' || k || '@example.com', pg_temp.u(l), pg_temp.u(k), now(), i::jsonb, repeat(k, 64) from (values ('1', 1, 'd', 'a', '{"npn":"20010046","state":"TX"}'), ('2', 1, 'e', 'a', '{"npn":"20010047"}'), ('3', 2, 'f', 'c', '{"npn":"20010048"}')) x(n, t, k, l, i);
-- the sign-in server gives every new account a random password nobody knows
update auth.users set encrypted_password = 'random-' || email where id in (pg_temp.u('d'), pg_temp.u('e'), pg_temp.u('f'));
update public.team_path w set first_pass = md5(u.encrypted_password) from auth.users u where u.id = w.user_id;
create function pg_temp.look(raw text) returns text language sql as $$ select public.recruit_link_look(raw) ->> 'state' $$;
insert into auth.sessions (id, user_id) select pg_temp.s(k), pg_temp.u(k) from (values ('a'), ('b'), ('c'), ('d'), ('e'), ('f')) x(k);
insert into public.recruit_links (hash, person_id, how) values (public.recruit_hash(repeat('b', 64)), pg_temp.p('1'), 'mail');
insert into public.team_path_files (id, person_id, kind, name, path, ready) values (pg_temp.u('9'), pg_temp.p('1'), 'Certificate', 'Certificate.pdf', 'x/y/z.pdf', true);

-- ── a. who can ──
select ok(not has_function_privilege('authenticated', 'public.recruit_to_agent(uuid,uuid,int)', 'execute') and not has_function_privilege('recruit', 'public.recruit_to_agent(uuid,uuid,int)', 'execute') and not has_function_privilege('authenticated', 'public.recruit_from_agent(uuid,uuid)', 'execute'), 'a1 nobody calls the switch directly, only our server');
select pg_temp.be('d', 'recruit');
select throws_ok($$ select public.recruit_agent_look(pg_temp.p('1')) $$, '42501', null, 'a2 a recruit can''t even ask');
select pg_temp.be('c');
select throws_ok($$ select public.recruit_agent_look(pg_temp.p('1')) $$, null, null, 'a3 another team''s owner can''t ask');
select pg_temp.bot();
select throws_ok($$ select public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('c')) $$, '42501', 'Team Leaders only', 'a4 nor do it');
select throws_ok($$ select public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('d')) $$, '42501', 'Team Leaders only', 'a5 nor can he do it himself');
select throws_ok($$ select public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a')) $$, 'P0001', 'Clear them for calls first', 'a6 not cleared for calls: no');
select pg_temp.owner(); update public.team_people set done = done || '{"upline":{"at":"2026-12-22T10:00:00Z","by":"Casey Rivers"}}' where id = pg_temp.p('1'); select pg_temp.bot();
select throws_ok($$ select public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a')) $$, 'P0001', 'Clear them for calls first', 'a6b P1276: the form at Eterna isn''t the clearing');
select pg_temp.owner();
update public.team_people set done = done || '{"upline":{"at":"2026-12-23T10:00:00Z","by":"Casey Rivers"},"cleared":{"at":"2026-12-23T10:00:00Z","by":"Casey Rivers"}}' where id in (pg_temp.p('1'), pg_temp.p('2'), pg_temp.p('3'));
update public.team_path set info = info - 'npn' where person_id = pg_temp.p('1');
select pg_temp.bot();
select throws_ok($$ select public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a')) $$, 'P0001', 'Add their NPN first', 'a7 no NPN: no');
select pg_temp.owner(); update public.team_path set info = info || '{"npn":"20010046"}' where person_id = pg_temp.p('1');

-- ── b. $0 when nobody pays for the Dialer ──
create temp table m as select pg_temp.money() v;
select pg_temp.be('a');
insert into r select 'look', public.recruit_agent_look(pg_temp.p('1'));
select is((select v -> 'dialer' from r where k = 'look'), 'null'::jsonb, 'b1 no price to show');
select pg_temp.bot();
select throws_ok($$ select public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a'), 10900) $$, 'P0001', 'The Dialer price changed. Look again.', 'b2 a yes to a price that isn''t there is refused');
insert into r select 'on', public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a'));
select pg_temp.owner();
select is(pg_temp.money(), (select v from m), 'b3 not one charge, plan or Dialer: $0');
select is((select role::text || '/' || full_name || '/' || npn || '/' || signup_source from public.profiles where id = pg_temp.u('d')), 'agent/Marcus Dunn/20010046/invite', 'b4 same account: an agent, name and NPN with him, no terms page');
select is((select role from auth.users where id = pg_temp.u('d')), 'authenticated', 'b5 the next refresh of his sign-in is an agent''s');
select is((select string_agg(state, ',' order by state) from public.agent_licenses where profile_id = pg_temp.u('d') and not verified), 'GA,TX', 'b6 his states, not checked yet');
select is((select team_id || '/' || role || '/' || how from public.agent_team_members where agent_id = pg_temp.u('d')), pg_temp.t(1) || '/member/leader', 'b7 on the team');
select is((select agent_id from public.team_people where id = pg_temp.p('1')), pg_temp.u('d'), 'b8 the same person on the leader''s list');
select is((select count(*)::int from public.team_people where team_id = pg_temp.t(1) and name = 'Marcus Dunn'), 1, 'b9 once');
select is((select count(*) || '/' || max(how) || '/' || (max(expires_at) <= now() + interval '7 days') from public.recruit_links where person_id = pg_temp.p('1') and used_at is null), '1/agent/true', 'b10 every emailed link is spent; one new one, his, for 7 days');
select is(pg_temp.look(repeat('b', 64)), 'old', 'b10a an old email opens nothing');
select is(public.recruit_link_use(repeat('b', 64)), null, 'b10b not even straight at the server');
select is((select v ->> 'email' from r where k = 'on') || '/' || (select v ->> 'pass' from r where k = 'on') || '/' || (select v ->> 'leader' from r where k = 'on'), 'p1379_d@example.com/false/Casey', 'b10c the email goes to his own address and asks for a password');
select is((select public.recruit_link_look(v ->> 'link') from r where k = 'on'), '{"state":"good","agent":true,"ask":true,"first":"Marcus","team":"Saint Test"}'::jsonb, 'b10d his link looks right and is not spent by looking');
select ok(not has_function_privilege('authenticated', 'public.recruit_agent_link(uuid,uuid)', 'execute') and not has_function_privilege('authenticated', 'public.recruit_agent_mail(uuid,uuid)', 'execute') and not has_function_privilege('recruit', 'public.recruit_agent_mail(uuid,uuid)', 'execute') and not has_function_privilege('anon', 'public.recruit_has_pass(uuid)', 'execute'), 'b10e no leader or stranger can make or see one');
insert into r select 'again', public.recruit_link_again(repeat('b', 64));
select is((select v ->> 'agent' from r where k = 'again') || pg_temp.look((select v ->> 'link' from r where k = 'again')), 'truegood', 'b10f an old email can ask for the right link');
insert into r select 'more', public.recruit_agent_mail(pg_temp.p('1'), pg_temp.u('b'));
select throws_ok($$ select public.recruit_agent_mail(pg_temp.p('1'), pg_temp.u('c')) $$, '42501', 'Team Leaders only', 'b10g Email it again: his own leaders only');
insert into r select 'use', public.recruit_link_use((select v ->> 'link' from r where k = 'on'));
select is((select v from r where k = 'use'), jsonb_build_object('person_id', pg_temp.p('1'), 'user_id', pg_temp.u('d'), 'agent', true, 'email', 'p1379_d@example.com'), 'b10h it signs in him and nobody else');
select is(public.recruit_link_use((select v ->> 'link' from r where k = 'on')), null, 'b10i once');
select is(pg_temp.look((select v ->> 'link' from r where k = 'more')) || pg_temp.look((select v ->> 'link' from r where k = 'again')), 'oldold', 'b10j and any other copy of it stops there');
select is(public.team_paths_json(pg_temp.t(1)) -> pg_temp.p('1')::text ->> 'agent_pass', 'false', 'b10k the leader sees he has no password yet');
update auth.users set encrypted_password = 'his own' where id = pg_temp.u('d');
select is(pg_temp.look((select v ->> 'link' from r where k = 'on')), 'signin', 'b10l with a password, a spent link says sign in');
select is(public.recruit_link_again((select v ->> 'link' from r where k = 'on')), null, 'b10m and makes no more links');
select throws_ok($$ select public.recruit_agent_mail(pg_temp.p('1'), pg_temp.u('a')) $$, 'P0001', 'They picked a password already, so they can sign in', 'b10n nor can a leader');
select is(public.team_paths_json(pg_temp.t(1)) -> pg_temp.p('1')::text ->> 'agent_pass', 'true', 'b10o the leader sees it');
select ok(exists (select 1 from public.team_people_log where person_id = pg_temp.p('1') and text = 'Made an agent' and by_name = 'Casey Rivers'), 'b11 History says who did it');
select is((select count(*)::int from jsonb_array_elements(public.my_path_mail_list(date_trunc('day', now()) + interval '18 hours')) x where x ->> 'person_id' = pg_temp.p('1')::text), 0, 'b12 no recruit emails');
select pg_temp.bot();
select throws_ok($$ select public.recruit_link_new(pg_temp.p('1'), 'mail', null) $$, 'P0001', 'They already sign in to Ohvara as an agent', 'b13 no new link can be made for an agent');
select is(public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a')) ->> 'already', 'true', 'b14 tapped twice: once');
select pg_temp.owner();
select public.team_people_sync(pg_temp.t(1));
select is((select count(*)::int from public.team_people where team_id = pg_temp.t(1) and agent_id = pg_temp.u('d')), 1, 'b15 the list''s own tidy-up leaves him alone');

select is((public.team_paths_json(pg_temp.t(1)) -> pg_temp.p('1')::text ->> 'agent_now') || coalesce(public.team_paths_json(pg_temp.t(1)) -> pg_temp.p('2')::text ->> 'agent_now', '/no'), 'true/no', 'b16 her list marks him, and only him');

-- ── c. what he sees after ──
select pg_temp.be('d');
select lives_ok('select public.session_guard()', 'c1 the sign-in check lets the agent in');
select is(public.recruit_back() -> 'me' ->> 'name', 'Marcus Dunn', 'c2 his seven steps, to look at');
select is(public.recruit_back_file(pg_temp.u('9')), 'x/y/z.pdf', 'c3 and his files');
select is(public.recruit_back() ->> 'ask', 'false', 'c3a he has a password, so nothing asks for one');
select throws_ok($$ select public.recruit_save('{"said":"still"}') $$, '42501', null, 'c4 nothing there saves anymore');
select pg_temp.be('b');
select is(public.recruit_back(), null, 'c5 an agent who never was a recruit gets nothing');
select is(public.recruit_back_file(pg_temp.u('9')), null, 'c6 and not his file');
select pg_temp.be('d', 'recruit');
select throws_ok('select public.recruit_home()', '42501', 'Sign in again', 'c7 his open page asks for a fresh sign-in');

-- ── d. back ──
select pg_temp.owner();
insert into public.recruit_links (hash, person_id, how) values (public.recruit_hash(repeat('9', 64)), pg_temp.p('1'), 'agent');
select pg_temp.bot();
select throws_ok($$ select public.recruit_from_agent(pg_temp.p('1'), pg_temp.u('c')) $$, '42501', 'Team Leaders only', 'd1 not another team');
select is(public.recruit_from_agent(pg_temp.p('1'), pg_temp.u('b')) ->> 'ok', 'true', 'd2 a mistake, undone');
select is(pg_temp.look(repeat('9', 64)), 'old', 'd2a his agent link opens nothing now');
select is(public.recruit_from_agent(pg_temp.p('1'), pg_temp.u('b')) ->> 'already', 'true', 'd3 twice is fine');
select pg_temp.owner();
select is((select p.role::text || '/' || u.role from public.profiles p join auth.users u using (id) where p.id = pg_temp.u('d')), 'recruit/recruit', 'd4 a recruit again, both places');
select ok((select agent_id is null and npn = '20010046' and done ? 'cleared' from public.team_people where id = pg_temp.p('1')) and not exists (select 1 from public.agent_team_members where agent_id = pg_temp.u('d')), 'd5 off the team, every step kept');
select is(pg_temp.money(), (select v from m), 'd6 still $0');
select pg_temp.be('d');
select throws_ok('select public.session_guard()', 'PT401', 'sign_in_again', 'd7 a sign-in left over from being an agent opens nothing');
select pg_temp.owner();
select is((select count(*)::int from auth.sessions where user_id = pg_temp.u('d')), 0, 'd8 he is signed out everywhere');
insert into auth.sessions (id, user_id) values (pg_temp.s('d'), pg_temp.u('d'));
select pg_temp.be('d', 'recruit');
select is(public.recruit_home() -> 'me' ->> 'name', 'Marcus Dunn', 'd9 and signed in again, his portal is back');

-- ── e. the leader pays for the team's Dialer ──
select pg_temp.owner();
insert into public.agency_sponsorships (team_id, product, agent_id, created_by) values (pg_temp.t(1), 'dialer', null, pg_temp.u('a')), (pg_temp.t(2), 'dialer', null, pg_temp.u('c'));
select pg_temp.be('a');
insert into r select 'pay', public.recruit_agent_look(pg_temp.p('1')); insert into r select 'pay2', public.recruit_agent_look(pg_temp.p('2'));
select pg_temp.owner();
select is((select (v #>> '{dialer,cents}')::int from r where k = 'pay'), (select team_cents from public.dialer_settings where id), 'e1 our team''s price, from settings');
select is((select v #>> '{dialer,mine}' from r where k = 'pay'), 'true', 'e2 and it''s this leader''s to say yes to');
select pg_temp.be('b');
select is(public.recruit_agent_look(pg_temp.p('1')) #>> '{dialer,mine}', 'false', 'e3 a co-leader is told who pays');
select pg_temp.bot();
select throws_ok($$ select public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a')) $$, 'P0001', 'Check the Dialer price first', 'e4 no yes: nothing happens');
select throws_ok($$ select public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a'), 1) $$, 'P0001', 'Check the Dialer price first', 'e5 a yes to another price: nothing happens');
select throws_ok(format($$ select public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('b'), %s) $$, (select v #>> '{dialer,cents}' from r where k = 'pay')), 'P0001', 'Casey pays for the team''s Dialer, so Casey has to do this one', 'e6 someone else can''t say yes for the one who pays');
select pg_temp.owner();
select is(pg_temp.money() || (select role::text from public.profiles where id = pg_temp.u('d')), (select v from m) || 'recruit', 'e7 after all those no''s: $0 and still a recruit');
select pg_temp.bot();
select is(public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a'), (select (v #>> '{dialer,cents}')::int from r where k = 'pay')) ->> 'dialer', 'true', 'e8 with the yes it goes through');
select pg_temp.owner();
select is((select count(*) || '/' || sum(amount_cents) from public.lead_spend_charges where agent_id = pg_temp.u('d')), '1/' || (select team_cents from public.dialer_settings where id), 'e9 one week, exactly the price shown');
select ok(exists (select 1 from public.team_people_log where person_id = pg_temp.p('1') and text ~ 'Said yes to the Dialer at \$[0-9.]+ a week' and by_name = 'Casey Rivers'), 'e10 History keeps the yes');
select pg_temp.bot(); select public.recruit_from_agent(pg_temp.p('1'), pg_temp.u('a')); select pg_temp.owner();
select is((select status from public.dialer_subscriptions where agent_id = pg_temp.u('d')), 'canceling', 'e11 back to a recruit: the Dialer stops at the end of its week');
select pg_temp.be('a');
select isnt(public.recruit_agent_look(pg_temp.p('1')) #>> '{dialer,paid_to}', null, 'e12 that week is already paid, and the page says so');
select pg_temp.bot(); select public.recruit_to_agent(pg_temp.p('1'), pg_temp.u('a'), (select (v #>> '{dialer,cents}')::int from r where k = 'pay')); select pg_temp.owner();
select is((select count(*)::int from public.lead_spend_charges where agent_id = pg_temp.u('d')), 1, 'e13 never charged twice for the same week');
select is((public.recruit_dialer_cost(pg_temp.t(2), pg_temp.u('f')) ->> 'cents')::int, (select dialer_cents from public.agency_settings where id), 'e14 an outside agency sees the agency price');
select pg_temp.bot();
select throws_ok($$ select public.recruit_to_agent(pg_temp.p('3'), pg_temp.u('c')) $$, 'P0001', 'Check the Dialer price first', 'e15 and has to say yes too');
select pg_temp.owner(); delete from public.agency_sponsorships where team_id = pg_temp.t(2); create temp table m2 as select pg_temp.money() v;
select pg_temp.bot(); select public.recruit_to_agent(pg_temp.p('3'), pg_temp.u('c')); select pg_temp.owner();
select is(pg_temp.money(), (select v from m2), 'e16 an outside agency that doesn''t pay for Dialers: $0');

-- ── g. someone who only got a copied link gets the reminders ──
update public.team_path set sent_at = null, mail_at = null, tz = 'America/Chicago', tz_known = true, reminders = true where person_id = pg_temp.p('2');
create function pg_temp.due() returns int language sql as $$ select count(*)::int from jsonb_array_elements(public.my_path_mail_list(((now() at time zone 'America/Chicago')::date + interval '1 day 19 hours 5 minutes') at time zone 'America/Chicago')) x where x ->> 'person_id' = pg_temp.p('2')::text $$;
delete from public.recruit_links where person_id = pg_temp.p('2');
select is(pg_temp.due(), 0, 'g1 no email went out and no link was copied: nothing');
insert into public.recruit_links (hash, person_id, how) values (public.recruit_hash(repeat('7', 64)), pg_temp.p('2'), 'copy');
select is(pg_temp.due(), 1, 'g2 copied: on the list the next day');
select is(public.team_paths_json(pg_temp.t(1)) -> pg_temp.p('2')::text #>> '{path_link,copied}', 'true', 'g3 and the leader''s card knows it was copied');
update public.recruit_links set made_at = now() + interval '1 day' where person_id = pg_temp.p('2');
select is(pg_temp.due(), 0, 'g4 not on the day it was copied');
update public.recruit_links set made_at = now() where person_id = pg_temp.p('2'); update public.team_path set reminders = false where person_id = pg_temp.p('2');
select is(pg_temp.due(), 0, 'g5 reminders off stays off');

-- ── f. once they've worked, they stay an agent ──
insert into public.agent_billing_plans (agent_id, picked, setup_paid_at) values (pg_temp.u('d'), '{leads}', now()) on conflict (agent_id) do update set setup_paid_at = now();
select pg_temp.bot();
select throws_ok($$ select public.recruit_from_agent(pg_temp.p('1'), pg_temp.u('a')) $$, 'P0001', 'They already have sales, leads or a plan here, so they stay an agent', 'f1 no going back after that');
select pg_temp.owner();
select throws_ok($$ update public.profiles set role = 'agent' where id = pg_temp.u('e') $$, '42501', 'A recruit becomes an agent from the Agents page', 'f3 no other way in, not even for us by accident');
select * from finish();
rollback;
