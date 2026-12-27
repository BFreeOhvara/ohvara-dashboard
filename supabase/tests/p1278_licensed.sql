-- p1278_licensed — pgTAP checks for the P1278 migration: "Are you licensed?" decides which portal opens, the server decides it, and one person stays one row.
-- RUN: `npm run test:sql -- supabase/tests/p1278_licensed.sql` (PGlite, in memory). Never against live.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
grant usage on schema extensions to recruit;
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1278000-0000-4000-8000-00000000' || to_hex(ascii(left(k, 1))) || to_hex(ascii(right(k, 1))))::uuid $$;
create function pg_temp.p(k text) returns uuid language sql immutable as $$ select ('d1278000-0000-4000-8000-00000000' || to_hex(ascii(left(k, 1))) || to_hex(ascii(right(k, 1))))::uuid $$;
create function pg_temp.i(k text) returns uuid language sql immutable as $$ select ('e1278000-0000-4000-8000-00000000' || to_hex(ascii(left(k, 1))) || to_hex(ascii(right(k, 1))))::uuid $$;
create function pg_temp.t(k text default '1') returns uuid language sql immutable as $$ select ('c1278000-0000-4000-8000-0000000000' || lpad(k, 2, '0'))::uuid $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create function pg_temp.be(k text, r text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', r, 'session_id', pg_temp.u(k))::text, true), set_config('role', r, true); $$;
create function pg_temp.bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('role', 'service_role', true); $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.auth(k text, em text, meta text, usermeta text default '{}', pass text default null) returns void language sql security definer as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', em, coalesce(pass, 'their-own-' || k), now(), meta::jsonb, usermeta::jsonb, now(), now()) $$;
create function pg_temp.in_(k text) returns void language sql security definer as $$ insert into auth.sessions (id, user_id) values (pg_temp.u(k), pg_temp.u(k)) on conflict do nothing $$;
-- a form sign-up the way the server makes it: the answer waits in pending_signups, then the account. Texted, or typed on a link = the email isn't confirmed yet.
create function pg_temp.join_(k text, nm text, said boolean, team text default null, by_ text default null, inv text default null, link text default null, em text default null, ph text default null, pending boolean default false, src text default 'invite') returns void language plpgsql security definer as $$
declare e text := coalesce(em, 'p1278_' || k || '@example.com');
begin
  insert into public.pending_signups (email, role, source, asked, licensed, team_id, invited_by, invite_id, link_id) values (e, 'agent', src, true, said, pg_temp.t(team), pg_temp.u(by_), pg_temp.i(inv), pg_temp.i(link))
    on conflict (email) do update set asked = true, licensed = excluded.licensed, team_id = excluded.team_id, invited_by = excluded.invited_by, invite_id = excluded.invite_id, link_id = excluded.link_id;
  perform pg_temp.auth(k, e, '{"provider":"email"}', json_build_object('full_name', nm)::text);
  update public.profiles set phone = coalesce(ph, '+1214555' || lpad((ascii(left(k, 1)) * 7 + ascii(right(k, 1)) * 131)::text, 4, '0')), email_confirm_pending = pending where id = pg_temp.u(k);
  perform pg_temp.in_(k);
end $$;
create function pg_temp.agent(k text, nm text, team text default null, by_ text default null) returns void language plpgsql security definer as $$
begin
  insert into public.pending_signups (email, role) values ('p1278_' || k || '@example.com', 'agent');
  perform pg_temp.auth(k, 'p1278_' || k || '@example.com', '{"provider":"email"}', json_build_object('full_name', nm)::text); perform pg_temp.in_(k);
  if team is not null then perform public.agent_team_put(pg_temp.u(k), pg_temp.t(team), 'invite', pg_temp.u(by_)); end if;
end $$;
create function pg_temp.add(k text, nm text, ph text default null, em text default null, st text default 'studying', team text default '1') returns uuid language sql security definer as $$
  with x as (insert into public.team_people (id, team_id, name, phone, email, step, created_at) values (pg_temp.p(k), pg_temp.t(team), nm, ph, em, st, now() - interval '20 days') returning id)
  insert into public.team_people_log (person_id, by_name, kind, text) select id, 'Olive Keeperson', 'step', 'Added at Studying' from x returning person_id $$;
create function pg_temp.applied(k text, f text, l text, em text, ph text, st text default 'studying', pth text default 'getting_licensed') returns uuid language sql security definer as $$
  insert into public.team_applications (id, team_id, first_name, last_name, email, phone, state, licensed, status, stage, path, years, created_at) values (pg_temp.i(k), pg_temp.t(), f, l, em, ph, 'TX', pth = 'licensed', 'pending', st, pth, 'new', now() - interval '9 days') returning id $$;
create function pg_temp.place(k text) returns text language sql security definer as $$ select public.licensed_place(pg_temp.u(k)) ->> 'at' $$;
create function pg_temp.home(k text) returns jsonb language plpgsql as $$ declare r jsonb; begin perform pg_temp.in_(k); perform pg_temp.be(k, 'recruit'); r := public.recruit_home() -> 'me'; perform pg_temp.owner(); return r; end $$;
create function pg_temp.role(k text) returns text language sql security definer as $$ select p.role::text || '/' || u.role from public.profiles p join auth.users u on u.id = p.id where p.id = pg_temp.u(k) $$;
create function pg_temp.ans(k text) returns text language sql security definer as $$ select coalesce(licensed::text, 'not asked') || ' ' || coalesce(how, '-') from public.licensed_answers where user_id = pg_temp.u(k) $$;
create function pg_temp.row_(k text) returns public.team_people language sql security definer as $$ select p.* from public.team_people p join public.team_path w on w.person_id = p.id where w.user_id = pg_temp.u(k) $$;
create function pg_temp.bells(k text, about text) returns text language sql security definer as $$ select coalesce(string_agg(n.type || ': ' || n.title || ' | ' || coalesce(n.detail, ''), ' // ' order by n.created_at, n.title), '') from public.notifications n where n.profile_id = pg_temp.u(k) and concat_ws(' ', n.title, n.detail) like '%' || about || '%' $$;
create function pg_temp.said(pid uuid) returns text language sql security definer as $$ select string_agg(coalesce(by_name, '') || ': ' || text, ' // ' order by at, id) from public.team_people_log where person_id = pid and kind = 'step' and text not like 'Added at%' $$;
create function pg_temp.rows(nm text) returns bigint language sql security definer as $$ select count(*) from public.team_people where team_id = pg_temp.t() and public.team_name_same(name, nm) $$;

insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.app_settings (id) values (1) on conflict do nothing;
update public.app_settings set self_signup_open = true, licensed_ask = 'off', delete_clears_all = true where id = 1;
update public.agent_teams set active = false, is_test = false;
select pg_temp.agent('a1', 'Olive Keeperson'), pg_temp.agent('a2', 'Paul Second'), pg_temp.agent('a3', 'Tess Tester'), pg_temp.agent('a4', 'Nora Noportal'), pg_temp.agent('a5', 'Andy Agency'), pg_temp.agent('a6', 'Oscar Ordinary');
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, is_test) values
  (pg_temp.t('1'), 'Crew', pg_temp.u('a1'), pg_temp.u('a1'), 'house', 'active', true, false), (pg_temp.t('2'), 'Test Crew', pg_temp.u('a3'), pg_temp.u('a3'), 'house', 'active', true, true),
  (pg_temp.t('3'), 'No Portal', pg_temp.u('a4'), pg_temp.u('a4'), 'house', 'active', true, false), (pg_temp.t('4'), 'Andy''s Agency', pg_temp.u('a5'), pg_temp.u('a5'), 'agency', 'active', true, false);
select public.agent_team_put(pg_temp.u('a1'), pg_temp.t('1'), 'leader', pg_temp.u('a1')), public.agent_team_put(pg_temp.u('a2'), pg_temp.t('1'), 'leader', pg_temp.u('a1')), public.agent_team_put(pg_temp.u('a3'), pg_temp.t('2'), 'leader', pg_temp.u('a3')),
       public.agent_team_put(pg_temp.u('a4'), pg_temp.t('3'), 'leader', pg_temp.u('a4')), public.agent_team_put(pg_temp.u('a5'), pg_temp.t('4'), 'leader', pg_temp.u('a5'));
update public.agent_team_members set role = 'leader' where agent_id in (pg_temp.u('a1'), pg_temp.u('a2'), pg_temp.u('a3'), pg_temp.u('a4'), pg_temp.u('a5'));
insert into public.team_tracker_settings (team_id, paths_on) values (pg_temp.t('1'), true), (pg_temp.t('2'), true), (pg_temp.t('3'), false) on conflict (team_id) do update set paths_on = excluded.paths_on;
insert into public.rep_invites (id, token, role, created_by, invited_email, invited_phone, channel, team_id, expires_at) values
  (pg_temp.i('01'), 'p1278-one', 'agent', pg_temp.u('a2'), null, null, 'email', pg_temp.t('1'), now() + interval '7 days'), (pg_temp.i('02'), 'p1278-two', 'agent', pg_temp.u('a2'), null, '+12145550122', 'sms', pg_temp.t('1'), now() + interval '7 days'),
  (pg_temp.i('03'), 'p1278-three', 'agent', pg_temp.u('a6'), 'kay@example.com', null, 'email', null, now() + interval '7 days'), (pg_temp.i('04'), 'p1278-four', 'agent', pg_temp.u('a4'), null, null, 'email', pg_temp.t('3'), now() + interval '7 days');
insert into public.team_join_links (id, team_id, code, active, made_by) values (pg_temp.i('11'), pg_temp.t('1'), 'p1278-crew', true, pg_temp.u('a1'));

-- ── a. the switch ────────────────────────────────────────────────────────────────────────────────
select ok(not public.licensed_ask_on(pg_temp.t('2'), pg_temp.u('a3')) and not public.licensed_ask_on(null, null), 'off: nobody is asked');
update public.app_settings set licensed_ask = 'test';
select ok(public.licensed_ask_on(pg_temp.t('2'), null) and public.licensed_ask_on(null, pg_temp.u('a3')), 'test: an invite from the test team is asked');
select ok(not public.licensed_ask_on(pg_temp.t('1'), pg_temp.u('a1')) and not public.licensed_ask_on(null, pg_temp.u('a6')) and not public.licensed_ask_on(null, null), 'test: nobody else is');
update public.app_settings set licensed_ask = 'all';
select ok(public.licensed_ask_on(pg_temp.t('1'), null) and public.licensed_ask_on(null, null), 'all: everyone is');

-- ── b. a new account ─────────────────────────────────────────────────────────────────────────────
select pg_temp.join_('b1', 'Yes Person', true, src => 'self'), pg_temp.join_('b2', 'Not Person', false, src => 'self'), pg_temp.join_('b3', 'Old Page', null, src => 'self');
select is(pg_temp.role('b1') || ' ' || pg_temp.ans('b1'), 'agent/authenticated true signup', 'yes = an agent, with the answer saved');
select is(pg_temp.role('b2') || ' ' || pg_temp.ans('b2'), 'recruit/recruit false signup', 'not yet = never an agent');
select is(pg_temp.role('b3') || ' ' || pg_temp.ans('b3'), 'recruit/recruit not asked -', 'an old page that didn''t ask: no portal until they answer');
select pg_temp.agent('b4', 'Plain Agent');
select is(pg_temp.role('b4') || coalesce(pg_temp.ans('b4'), ' none'), 'agent/authenticated none', 'an account made without the question is what it was before');
insert into public.pending_signups (email, role, asked, licensed) values ('p1278_b5@example.com', 'fulfillment', true, false), ('p1278_b6@example.com', 'recruit', true, false);
select pg_temp.auth('b5', 'p1278_b5@example.com', '{"provider":"email"}', '{"full_name":"Vera Va"}'), pg_temp.auth('b6', 'p1278_b6@example.com', '{"provider":"email"}');
select ok(pg_temp.role('b5') like 'fulfillment%' and pg_temp.role('b6') like 'recruit%' and pg_temp.ans('b5') is null and pg_temp.ans('b6') is null, 'a VA, and a recruit a leader sends, are never asked');
insert into public.pending_signups (email, role, asked, licensed, team_id, invited_by, invite_id, link_id) values ('p1278_b7@example.com', 'agent', true, false, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid());
select is(pg_temp.try($$select pg_temp.auth('b7', 'p1278_b7@example.com', '{"provider":"email"}', '{"full_name":"Gone Team"}')$$), 'ok', 'a team or invite that''s gone meanwhile never fails a sign-up');
select is(pg_temp.try($$select pg_temp.auth('b8', 'p1278_b8@example.com', '{"provider":"email"}', '{"full_name":"Sneaky","role":"agent"}')$$), 'Accounts are made from an invite only', 'a role in what the browser sends still opens nothing');

-- ── c. Google and Apple ──────────────────────────────────────────────────────────────────────────
insert into public.invite_oauth_holds (invite_id, email, expires_at) values (pg_temp.i('01'), 'p1278_c1@example.com', now() + interval '15 minutes');
select pg_temp.auth('c1', 'p1278_c1@example.com', '{"provider":"google"}', '{"full_name":"Gina Google"}', '');
select is(pg_temp.role('c1') || ' ' || pg_temp.ans('c1') || (select ' ' || (team_id = pg_temp.t('1')) || (invited_by = pg_temp.u('a2')) || (invite_id = pg_temp.i('01')) from public.licensed_answers where user_id = pg_temp.u('c1')), 'recruit/recruit not asked - truetruetrue', 'from an invite: no portal until they answer, and we know whose invite');
select is(pg_temp.try($$insert into public.invite_oauth_holds (invite_id, expires_at) values (pg_temp.i('04'), now() + interval '15 minutes')$$), 'ok');
insert into public.invite_oauth_holds (link_id, expires_at) values (pg_temp.i('11'), now() + interval '15 minutes');
select pg_temp.auth('c2', 'p1278_c2@example.com', '{"provider":"apple"}', '{}', '');
select is(pg_temp.role('c2') || ' ' || pg_temp.ans('c2') || (select ' ' || coalesce(team_id::text, '-') || coalesce(invite_id::text, '-') || coalesce(link_id::text, '-') from public.licensed_answers where user_id = pg_temp.u('c2')), 'recruit/recruit not asked - ---', 'two people at the same moment: never tied to the other one''s team');
delete from public.invite_oauth_holds;
select pg_temp.auth('c3', 'p1278_c3@example.com', '{"provider":"google"}', '{"name":"Sid Signin"}', '');
select is(pg_temp.role('c3') || ' ' || pg_temp.ans('c3') || (select ' ' || signup_source from public.profiles where id = pg_temp.u('c3')), 'recruit/recruit not asked - self', 'from the sign-in page: asked before anything opens');
update public.app_settings set licensed_ask = 'test';
select pg_temp.auth('c4', 'p1278_c4@example.com', '{"provider":"google"}', '{"name":"Tia Today"}', '');
select is(pg_temp.role('c4') || coalesce(pg_temp.ans('c4'), ' none'), 'agent/authenticated none', 'while it''s on for the test team only, everyone else signs up like today');
update public.app_settings set licensed_ask = 'all';

-- ── d. nobody without an answer has anything ─────────────────────────────────────────────────────
select is(pg_temp.home('c3') - 'team' - 'leader', '{"none":true,"ask":true,"first":"Sid","name":"Sid Signin","need_name":false,"need_phone":true,"need_terms":true}'::jsonb, 'their page asks, with what''s still missing');
select is(pg_temp.home('c2') ->> 'need_name', 'true', 'Apple can hide the name: it''s asked');
select pg_temp.be('c3', 'recruit');
select isnt(pg_temp.try('select public.recruit_save(''{"hello":true}'')'), 'ok', 'and nothing else answers them');
select isnt(pg_temp.try('select 1 from public.leads limit 1'), 'ok', 'no leads'); select isnt(pg_temp.try('select 1 from public.profiles limit 1'), 'ok', 'no list of people'); select isnt(pg_temp.try('select public.my_licensed()'), 'ok', 'not the agent''s Settings either');
select pg_temp.owner();
select is(pg_temp.home('b6') - 'leader', '{"none":true}'::jsonb, 'a recruit who was never asked hears what they heard before');

-- ── e. the answer ────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.try(format('select public.licensed_answer(%L, null, ''page'')', pg_temp.u('c3'))), 'Tell us if you’re licensed', 'no answer is no answer');
select is(pg_temp.try(format('select public.licensed_answer(%L, true, ''page'')', pg_temp.u('c2'))), 'Add your first and last name', 'the name first');
select is(pg_temp.try(format('select public.licensed_answer(%L, true, ''page'')', pg_temp.u('c3'))), 'Add a 10-digit US cell number', 'then the cell');
select is(pg_temp.try(format('select public.licensed_answer(%L, true, ''page'', null, ''(214) 555-0133'')', pg_temp.u('c3'))), 'Agree to the terms first', 'then the terms');
select is(pg_temp.role('c3') || ' ' || pg_temp.ans('c3'), 'recruit/recruit not asked -', 'none of those tries changed anything');
select is(public.licensed_answer(pg_temp.u('c3'), true, 'page', null, '(214) 555-0133', '2026-10-30'), '{"ok":true,"role":"agent"}'::jsonb, 'yes opens the agent portal');
select is(pg_temp.role('c3') || ' ' || pg_temp.ans('c3') || (select ' ' || phone || ' ' || terms_version || ' ' || (terms_accepted_at is not null) || ' ' || (agent_code is not null) from public.profiles where id = pg_temp.u('c3')), 'agent/authenticated true page +12145550133 2026-10-30 true true', 'with their cell, the terms and an agent''s code');
select is(public.licensed_answer(pg_temp.u('c3'), true, 'page') ->> 'already', 'true', 'tapped twice is fine');
select is(pg_temp.try(format('select public.licensed_answer(%L, false, ''page'')', pg_temp.u('c3'))), 'You already have your portal', 'an agent can''t be turned back from here');
select is(pg_temp.try(format('select public.licensed_answer(%L, true, ''page'')', pg_temp.u('b4'))), 'This isn’t open to you', 'an account we had before is never asked');
select is(pg_temp.try(format('select public.licensed_answer(%L, true, ''page'')', pg_temp.u('b6'))), 'This isn’t open to you', 'nor a recruit a leader sent');

-- one invite, one person: five can start with Google from the same one, and only the first to answer is on the team
insert into public.rep_invites (id, token, role, created_by, channel, team_id, expires_at) values (pg_temp.i('05'), 'p1278-five', 'agent', pg_temp.u('a1'), 'email', pg_temp.t('1'), now() + interval '7 days'), (pg_temp.i('06'), 'p1278-six', 'agent', pg_temp.u('a1'), 'email', pg_temp.t('1'), now() + interval '7 days');
insert into public.invite_oauth_holds (invite_id, expires_at) values (pg_temp.i('05'), now() + interval '15 minutes'), (pg_temp.i('05'), now() + interval '15 minutes');
select pg_temp.auth('e1', 'p1278_e1@example.com', '{"provider":"google"}', '{"full_name":"Early Bird"}', ''), pg_temp.auth('e2', 'p1278_e2@example.com', '{"provider":"google"}', '{"full_name":"Late Comer"}', '');
select is((select count(*) from public.licensed_answers where invite_id = pg_temp.i('05') and team_id = pg_temp.t('1')), 2::bigint, 'both came from it');
select is(public.licensed_answer(pg_temp.u('e1'), false, 'page', null, '2145550141') ->> 'role', 'recruit'); select is(pg_temp.place('e1'), 'placed', 'the first one is on the team');
select ok((select used_by = pg_temp.u('e1') and used_at is not null from public.rep_invites where id = pg_temp.i('05')), 'and the invite is used, by them');
select is(public.licensed_answer(pg_temp.u('e2'), false, 'page', null, '2145550142') ->> 'role', 'recruit'); select is(pg_temp.place('e2'), 'alone', 'the second one came on their own');
delete from public.invite_oauth_holds; insert into public.invite_oauth_holds (invite_id, expires_at) values (pg_temp.i('06'), now() + interval '15 minutes');
select pg_temp.auth('e3', 'p1278_e3@example.com', '{"provider":"google"}', '{"full_name":"Taken Back"}', ''); delete from public.rep_invites where id = pg_temp.i('06');
select is(public.licensed_answer(pg_temp.u('e3'), true, 'page', null, '2145550143') ->> 'role', 'agent'); select public.licensed_join(pg_temp.u('e3'));
select ok(public.agent_team_of(pg_temp.u('e3')) is null, 'an invite the leader took back meanwhile opens no team');
delete from public.invite_oauth_holds;

-- ── f. "Not yet" on a leader's invite: the recruit portal, with that leader ──────────────────────
select pg_temp.join_('f1', 'Freda New', false, '1', 'a2', '01');
select is(pg_temp.place('f1'), 'placed', 'their portal is there');
select is((select p.step || ' ' || (p.handler = pg_temp.u('a2')) || ' ' || p.email || ' ' || (p.agent_id is null) || ' ' || p.confirmed_by || ' ' || (w.user_id = pg_temp.u('f1')) || ' ' || (w.made_by = pg_temp.u('a2')) || ' ' || (w.first_pass is null) from pg_temp.row_('f1') p join public.team_path w on w.person_id = p.id),
          'studying true p1278_f1@example.com true Freda (their page) true true true', 'Studying, with the leader who invited them, on their own sign-in');
select is(pg_temp.said((pg_temp.row_('f1')).id), 'Freda (their page): Joined from an invite. Not licensed yet.', 'the history says it once');
select ok(not exists (select 1 from public.agent_team_members where agent_id = pg_temp.u('f1')) and not exists (select 1 from public.agency_sponsorships where agent_id = pg_temp.u('f1')) and not exists (select 1 from public.dialer_subscriptions where agent_id = pg_temp.u('f1')), 'not on the team yet, so nobody pays for them');
select is(pg_temp.bells('a1', 'Freda'), 'team_new: Freda New joined your team | Not licensed yet. They have their recruit portal, at Studying.', 'one quiet line for the owner');
select is(pg_temp.bells('a2', 'Freda'), pg_temp.bells('a1', 'Freda'), 'and for the leader who invited them');
select ok(not exists (select 1 from public.notification_pushes q join public.notifications n on n.id = q.notification_id where n.type = 'team_new'), 'no push');
select is(pg_temp.home('f1') -> 'name', '"Freda New"'::jsonb, 'it opens, first try');
select ok(coalesce((pg_temp.home('f1') ->> 'joined')::boolean and not (pg_temp.home('f1') ->> 'confirm')::boolean, false), 'and knows they joined by themselves');
select is(pg_temp.place('f1') || ' ' || pg_temp.rows('Freda New'), 'here 1', 'again changes nothing: one person, one row');
select is(public.recruit_has_pass((pg_temp.row_('f1')).id), true, 'they have a password already, so they aren''t asked for one');
select is(pg_temp.try(format('select public.licensed_answer(%L, true, ''page'')', pg_temp.u('f1'))), 'You already have your portal', 'with a portal, only the portal or a leader can change it');
-- from the team's own link
select pg_temp.join_('f2', 'Lou Link', false, '1', 'a1', null, '11', pending => true);
select is(pg_temp.place('f2') || ' ' || pg_temp.said((pg_temp.row_('f2')).id) || ' ' || ((pg_temp.row_('f2')).handler = pg_temp.u('a1')), 'placed Lou (their page): Joined from the team sign-up link. Not licensed yet. true', 'a team link: the team''s leader has them');
select is(pg_temp.home('f2') ->> 'confirm', 'true', 'their email still has to be confirmed, and the portal says so');
-- the leader who invited them has left meanwhile
select pg_temp.join_('f3', 'Lea Left', false, '1', 'a6', '03');
select ok(pg_temp.place('f3') = 'placed' and (pg_temp.row_('f3')).handler = pg_temp.u('a1'), 'an inviter who doesn''t lead the team: it''s the owner''s');
-- the test team
select pg_temp.join_('f4', 'Terry Test', false, '2', 'a3'); select is(pg_temp.place('f4'), 'placed');
select ok((select is_test and is_demo from public.profiles where id = pg_temp.u('f4')), 'on the test team they''re a test person');
-- just opening the page places them too (the tab closed halfway)
select pg_temp.join_('f5', 'Hal Halfway', false, '1', 'a1', '01');
select is(pg_temp.home('f5') ->> 'name', 'Hal Halfway', 'closed the tab halfway: their portal opens the next time');

-- ── g. one person, one row ───────────────────────────────────────────────────────────────────────
select pg_temp.add('01', 'Mia Email', null, 'mia@example.com', 'exam');
select pg_temp.join_('g1', 'Mia Email', false, '1', 'a2', '01', em => 'mia@example.com');
select is(pg_temp.place('g1') || ' ' || pg_temp.rows('Mia Email') || ' ' || (pg_temp.row_('g1')).step || ' ' || ((pg_temp.row_('g1')).id = pg_temp.p('01')), 'placed 1 exam true', 'the same email: her own row, and nobody goes back a step');
select matches(pg_temp.bells('a1', 'Mia'), 'They were on your list already, at Exam booked', 'and the leader reads that');
select pg_temp.add('02', 'Pete Phone', '(214) 555-0142', null, 'contracting');
select pg_temp.join_('g2', 'Pete Phone', false, '1', 'a2', '01', ph => '+12145550142');
select is(pg_temp.place('g2') || ' ' || pg_temp.rows('Pete Phone') || ' ' || (pg_temp.row_('g2')).step || ' ' || (pg_temp.row_('g2')).email, 'placed 1 studying p1278_g2@example.com', 'the same phone and name: his row. Contracting was a guess, so it''s Studying, and the email is filled in');
select pg_temp.add('03', 'Nell Nameonly');
select pg_temp.join_('g3', 'Nell Nameonly', false, '1', 'a2', '01');
select is(pg_temp.place('g3') || ' ' || pg_temp.rows('Nell Nameonly') || ' ' || ((pg_temp.row_('g3')).id = pg_temp.p('03')), 'placed 1 true', 'only a name on the list: that''s her');
select pg_temp.add('04', 'Dora Daughter', '+12145550144', 'dora@example.com');
select pg_temp.join_('g4', 'Dan Dad', false, '1', 'a2', '01', ph => '+12145550144');
select is(pg_temp.place('g4') || ' ' || ((pg_temp.row_('g4')).id = pg_temp.p('04')), 'placed false', 'two people with one phone stay two people');
-- applied on the site, said licensed, wasn't
select pg_temp.applied('21', 'Ann', 'Applied', 'ann@example.com', '+12145550151', 'joined', 'licensed');
select pg_temp.join_('g5', 'Ann Applied', false, '1', 'a2', '01', em => 'ann@example.com', ph => '+12145550151');
select is(pg_temp.place('g5') || ' ' || pg_temp.rows('Ann Applied'), 'placed 1');
select is((select a.stage || ' ' || a.path || ' ' || a.licensed || ' ' || (a.assigned_to = pg_temp.u('a2')) || ' ' || p.step from public.team_applications a join public.team_people p on p.application_id = a.id where a.id = pg_temp.i('21')), 'studying getting_licensed false true studying', 'her application follows: Recruiting and the list say the same');
select pg_temp.applied('22', 'Nick', 'Notfit', 'nick@example.com', '+12145550152', 'not_fit');
insert into public.team_people (id, team_id, application_id, name, phone, email, step, out, out_at) values (pg_temp.p('05'), pg_temp.t(), pg_temp.i('22'), 'Nick Notfit', '+12145550152', 'nick@example.com', 'call', 'left', now() - interval '3 days');
select pg_temp.join_('g6', 'Nick Notfit', false, '1', 'a2', '01', em => 'nick@example.com', ph => '+12145550152');
select is(pg_temp.place('g6') || ' ' || pg_temp.rows('Nick Notfit') || ' ' || (pg_temp.row_('g6')).step || ' ' || coalesce((pg_temp.row_('g6')).out, 'in') || ' ' || coalesce((pg_temp.row_('g6')).application_id::text, 'none') || ' ' || (select stage from public.team_applications where id = pg_temp.i('22')), 'placed 1 studying in none not_fit', 'turned down before and a leader invites him: he''s back, and the old application stays closed');
select matches(pg_temp.said(pg_temp.p('05')), 'They applied before, and that was closed', 'with a line about it');
-- somebody else's facts: an email that isn't shown to be theirs, and a phone that's different
select pg_temp.add('06', 'Vic Victim', '+12145550161', 'vic@example.com');
select pg_temp.join_('g7', 'Vic Victim', false, '1', 'a1', null, '11', em => 'vic@example.com', ph => '+12145550199', pending => true);
select is(pg_temp.place('g7') || ' ' || pg_temp.rows('Vic Victim'), 'confirm 1'); select is((select wait from public.licensed_answers where user_id = pg_temp.u('g7')), true, 'not tied until the email is confirmed, and no second row');
select ok(pg_temp.home('g7') ->> 'wait' = 'true' and not pg_temp.home('g7')::text like '%0161%', 'they''re told to confirm it, and see nothing of the row');
select is(pg_temp.bells('a1', 'Vic Victim'), 'team_new: Vic Victim made their account | They have to confirm their email, then their portal opens.', 'their leader knows');
update public.profiles set email_confirm_pending = false where id = pg_temp.u('g7');
select ok(pg_temp.home('g7') ->> 'name' = 'Vic Victim' and (pg_temp.row_('g7')).id = pg_temp.p('06') and (pg_temp.row_('g7')).phone = '+12145550161', 'confirmed: it opens by itself, on that row, and the phone on file stays');
select matches(pg_temp.said(pg_temp.p('06')), 'Typed the phone \+12145550199', 'the other phone is in the history');
-- the phone a text invite went to is shown to be theirs
select pg_temp.add('07', 'Tex Texted', '+12145550122', 'tex@example.com', 'exam');
insert into public.team_path (person_id, team_id, token, email, made_by) values (pg_temp.p('07'), pg_temp.t(), repeat('7', 64), 'old-tex@example.com', pg_temp.u('a1'));
insert into public.recruit_links (hash, person_id, how) values (repeat('7', 64), pg_temp.p('07'), 'email');
select pg_temp.join_('g8', 'Tex Texted', false, '1', 'a2', '02', em => 'tex@example.com', ph => '+12145550122', pending => true);
select is(pg_temp.place('g8') || ' ' || (pg_temp.row_('g8')).step, 'placed exam'); select is((select w.email || ' ' || (w.token <> repeat('7', 64)) || ' ' || (select count(*) from public.recruit_links where person_id = w.person_id) from public.team_path w where w.person_id = pg_temp.p('07')), 'tex@example.com true 0', 'a portal nobody had opened is theirs now, and the links in the old inbox stop');
-- already has a portal with a sign-in of its own
select pg_temp.join_('g9', 'Freda New', false, '1', 'a2', '01', em => 'freda-two@example.com', ph => '+12145550170');
select ok(pg_temp.place('g9') = 'placed' and (pg_temp.row_('g9')).id <> (pg_temp.row_('f1')).id, 'somebody else''s sign-in is never taken over: two rows, and the page asks if they''re the same person');

-- ── h. no team, and a team without the portal ────────────────────────────────────────────────────
select is(pg_temp.place('b2'), 'alone', 'no team: no portal');
select is(pg_temp.home('b2') - 'leader' - 'team' - 'state' - 'invited' - 'book' - 'call' - 'again' - 'phone', '{"none":true,"short":true,"first":"Not","email":"p1278_b2@example.com","confirm":false,"wait":false,"told":false,"need_last":false}'::jsonb, 'the short page');
select pg_temp.join_('h1', 'Hugo House', false, '3', 'a4', '04'), pg_temp.join_('h2', 'Agnes Agency', false, '4', 'a5');
select is(pg_temp.place('h1') || ' ' || pg_temp.place('h1') || ' ' || pg_temp.place('h2'), 'no_portal no_portal no_portal', 'a team that doesn''t have it');
select is(pg_temp.bells('a4', 'Hugo') || ' ~ ' || pg_temp.bells('a5', 'Agnes'), 'team_new: Hugo House isn’t licensed yet | They used your invite. They join your team as an agent once they say they’re licensed. ~ team_new: Agnes Agency isn’t licensed yet | They used your invite. They join your team as an agent once they say they’re licensed.', 'their leader is told, once');
select ok((pg_temp.home('h1') ->> 'told')::boolean and pg_temp.home('h1') ->> 'team' = 'No Portal' and pg_temp.rows('Hugo House') = 0, 'and they read that');
-- licensed after all, from the short page
select is(public.licensed_answer(pg_temp.u('h2'), true, 'page') ->> 'role', 'agent'); select public.licensed_join(pg_temp.u('h2')), public.licensed_join(pg_temp.u('h2'));
select is((select m.team_id = pg_temp.t('4') from public.agent_team_members m where m.agent_id = pg_temp.u('h2')), true, '"I''m licensed" there: on the team whose invite they used');
select matches(pg_temp.bells('a5', 'Agnes'), 'Agnes Agency joined your team \| They said they’re licensed\.', 'and the leader hears it');

-- ── i. "Yes, I'm licensed" on a team ─────────────────────────────────────────────────────────────
select pg_temp.add('08', 'Lia Licensed', '+12145550181', 'lia@example.com', 'exam');
select pg_temp.join_('i1', 'Lia Licensed', true, '1', 'a2', '01', em => 'lia@example.com'), pg_temp.join_('i2', 'Nico New', true, '1', 'a2', '01');
select public.agent_team_put(pg_temp.u('i1'), pg_temp.t(), 'invite', pg_temp.u('a2')), public.agent_team_put(pg_temp.u('i2'), pg_temp.t(), 'invite', pg_temp.u('a2')), public.licensed_joined(pg_temp.u('i1')), public.licensed_joined(pg_temp.u('i2'));
select is((select string_agg(p.name || ' ' || p.step || ' ' || (p.agent_id is not null), ', ' order by p.name) from public.team_people p where p.name in ('Lia Licensed', 'Nico New')), 'Lia Licensed contracting true, Nico New contracting true', 'they start at Contracting, on the row they had');
select matches(pg_temp.said(pg_temp.p('08')), 'Lia \(their page\): Joined from an invite\. Said they’re licensed\.$', 'the history says who said it');
select is(pg_temp.bells('a1', 'Nico'), 'team_new: Nico New joined your team | They said they’re licensed.', 'one quiet line');
select pg_temp.be('a1');
select ok((select (x -> 'licensed' ->> 'said')::boolean from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = 'Nico New'), 'the leader''s list carries it');
select ok((select not (x -> 'licensed' ->> 'said')::boolean from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = 'Mia Email'), 'and "not yet" too');
select ok((select coalesce(x -> 'licensed', 'null'::jsonb) = 'null'::jsonb from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = 'Dora Daughter'), 'nothing for somebody who never answered');
select pg_temp.owner();
select pg_temp.join_('i3', 'Tim Teamlink', true, '1', 'a1', null, '11'); select public.team_link_joined(pg_temp.u('i3'), pg_temp.t()), public.licensed_joined(pg_temp.u('i3'));
select is(pg_temp.bells('a1', 'Tim'), 'team_link_joined: New agent joined Crew: Tim Teamlink | Tim Teamlink made their account from your team sign-up link. They said they’re licensed.', 'a team link says it in the bell it always had, and not twice');

-- ── j. the call from the short page ──────────────────────────────────────────────────────────────
create or replace function public.agent_team_ours() returns uuid language sql stable security definer set search_path = public as $$ select 'c1278000-0000-4000-8000-000000000001'::uuid $$;
select is(pg_temp.try(format('select public.licensed_book(%L, null)', pg_temp.u('b2'))), 'Pick your state', 'their state first');
select ok(length(public.licensed_book(pg_temp.u('b2'), 'tx') ->> 'book') > 20, 'a private link to pick a time');
select is((select count(*) || ' ' || min(first_name || ' ' || last_name || ' ' || path || ' ' || licensed || ' ' || source || ' ' || stage) from public.team_applications where email = 'p1278_b2@example.com'), '1 Not Person getting_licensed false Ohvara account new', 'in Recruiting as getting licensed');
select is(public.licensed_book(pg_temp.u('b2'), 'TX') ->> 'book', pg_temp.home('b2') ->> 'book', 'again: the same one'); select is((select count(*) from public.team_applications where email = 'p1278_b2@example.com'), 1::bigint, 'once');
select is(pg_temp.try(format('select public.licensed_book(%L, ''TX'')', pg_temp.u('f4'))), 'This isn’t open to you', 'not with a portal');
select pg_temp.join_('j1', 'Tina Testperson', false, null, 'a3'); select is(pg_temp.try(format('select public.licensed_book(%L, ''TX'')', pg_temp.u('j1'))), 'Not on a sample account', 'never from the test team: real people would be pinged');
select pg_temp.applied('31', 'Sue', 'Site', 'sue@example.com', '+12145550191', 'new'); select pg_temp.join_('j2', 'Sue Site', false, em => 'sue@example.com', pending => true);
select is(pg_temp.try(format('select public.licensed_book(%L, ''TX'')', pg_temp.u('j2'))), 'Confirm your email first, then pick a time', 'an application this account didn''t send: only once the email is theirs');
update public.profiles set email_confirm_pending = false where id = pg_temp.u('j2'); select ok(public.licensed_book(pg_temp.u('j2'), 'TX') ? 'book'); select ok((select application_id = pg_temp.i('31') from public.licensed_answers where user_id = pg_temp.u('j2')), 'then it''s the same one');
-- a leader's yes: the portal opens on the sign-in they have, with the password they have
update public.profiles set email_confirm_pending = true where id = pg_temp.u('b2');
create function pg_temp.app(em text) returns uuid language sql security definer as $$ select id from public.team_applications where email = em $$;
select pg_temp.be('a1'); create temp table sent as select public.recruit_link(public.recruit_of_app(pg_temp.app('p1278_b2@example.com')), 'p1278_b2@example.com', 'email', false) r; select pg_temp.owner();
select is(public.recruit_unclaimed((select (r ->> 'person_id')::uuid from sent)), pg_temp.u('b2'), 'Send their portal finds the account they made');
select public.recruit_account((select (r ->> 'person_id')::uuid from sent), pg_temp.u('b2'));
select is((select encrypted_password from auth.users where id = pg_temp.u('b2')) || ' ' || (pg_temp.home('b2') ->> 'name') || ' ' || public.recruit_has_pass((pg_temp.row_('b2')).id), 'their-own-b2 Not Person true', 'it opens by itself, and their password stays');
-- a portal for an email somebody else signed up with
select pg_temp.join_('j3', 'Mallory Other', false, em => 'jane@example.com', pending => true); select pg_temp.add('09', 'Jane Real', '+12145550192', 'jane@example.com');
select pg_temp.be('a1'); create temp table sent2 as select public.recruit_link(pg_temp.p('09'), 'jane@example.com', 'email', false) r; select pg_temp.owner();
select public.recruit_account(pg_temp.p('09'), pg_temp.u('j3'));
select ok((select encrypted_password <> 'their-own-j3' from auth.users where id = pg_temp.u('j3')) and not exists (select 1 from auth.sessions where user_id = pg_temp.u('j3')) and not public.recruit_has_pass(pg_temp.p('09')), 'whoever made it is signed out and their password is dead: only the inbox opens it');
-- the emailed link proves the inbox
select pg_temp.join_('j4', 'Ivy Inbox', false, em => 'ivy@example.com', pending => true); select pg_temp.add('10', 'Ivy Inbox', null, 'ivy@example.com');
select pg_temp.be('a1'); create temp table sent3 as select public.recruit_link(pg_temp.p('10'), 'ivy@example.com', 'email', false) r; create temp table used3 as select null::jsonb u; select pg_temp.owner();
update used3 set u = public.recruit_link_use((select r ->> 'link' from sent3)); select public.licensed_account(pg_temp.p('10'), pg_temp.u('j4'), (select r ->> 'link' from sent3), true);
select ok((select not email_confirm_pending from public.profiles where id = pg_temp.u('j4')) and (select encrypted_password = 'their-own-j4' from auth.users where id = pg_temp.u('j4')) and exists (select 1 from auth.sessions where user_id = pg_temp.u('j4')), 'opened where they''re signed in: the email counts as confirmed, and nothing else changes');

-- ── k. "I already have my license", in the portal ────────────────────────────────────────────────
select pg_temp.be('f1', 'recruit'); select is(pg_temp.try('select public.recruit_save(''{"licensed":true}'')'), 'ok'); select pg_temp.owner();
select is((pg_temp.home('f1') ->> 'path') || ' ' || (pg_temp.row_('f1')).step || ' ' || pg_temp.ans('f1') || ' ' || pg_temp.role('f1'), 'licensed contracting true portal recruit/recruit', 'no course, straight to contracts. Still not an agent');
select matches(pg_temp.said((pg_temp.row_('f1')).id), 'Freda \(their page\): Already has their license\. No course$', 'the leader reads it');
select pg_temp.be('f1', 'recruit'); select is(pg_temp.try('select public.recruit_save(''{"licensed":false}'')'), 'ok'); select pg_temp.owner();
select is(coalesce(pg_temp.home('f1') ->> 'path', 'none') || ' ' || (pg_temp.row_('f1')).step || ' ' || pg_temp.ans('f1'), 'none studying false portal', 'and back, picked by mistake');
select pg_temp.be('g5', 'recruit'); select is(pg_temp.try('select public.recruit_save(''{"licensed":true}'')'), 'ok'); select pg_temp.owner();
select is((select stage || ' ' || path || ' ' || licensed from public.team_applications where id = pg_temp.i('21')), 'contracting licensed true', 'her application follows');
update public.team_people set npn = '1234567' where id = (pg_temp.row_('g5')).id; select pg_temp.be('g5', 'recruit');
select is(pg_temp.try('select public.recruit_save(''{"licensed":false}'')'), 'There’s a license number on file already', 'not back once there''s a license number'); select pg_temp.owner();
select pg_temp.be('a1'); select is(pg_temp.try(format('select public.recruit_fill(%L, ''{"licensed":true}'')', (pg_temp.row_('f2')).id)), 'ok', 'a leader can say it for them'); select pg_temp.owner();
select is((select w.licensed_by from public.team_path w where w.user_id = pg_temp.u('f2')) || ' ' || pg_temp.ans('f2') || ' ' || pg_temp.said((pg_temp.row_('f2')).id), 'Olive Keeperson true leader Lou (their page): Joined from the team sign-up link. Not licensed yet. // Olive Keeperson: Marked as already licensed. No course', 'and it says who did');

-- ── l. "Not licensed yet?", in an agent's Settings ───────────────────────────────────────────────
select pg_temp.be('i2'); select is(public.my_licensed(), '{"can":true}'::jsonb, 'the first week, with nothing started'); select pg_temp.owner();
create temp table l1 as select public.licensed_not_yet(pg_temp.u('i2')) r;
select is((select r ->> 'at' from l1) || ' ' || pg_temp.role('i2') || ' ' || pg_temp.ans('i2') || ' ' || (pg_temp.row_('i2')).step || ' ' || pg_temp.rows('Nico New'), 'placed recruit/recruit false settings studying 1', 'the recruit portal, on the same row');
select ok(not exists (select 1 from auth.sessions where user_id = pg_temp.u('i2')) and not exists (select 1 from public.agent_team_members where agent_id = pg_temp.u('i2')), 'signed out of the agent portal, and off the team');
select is(pg_temp.bells('i2', 'off the team'), '', 'nobody took them off, so they don''t hear that');
select is(pg_temp.bells('a2', 'Nico New isn'), 'team_new: Nico New isn’t licensed yet | Not licensed yet. They have their recruit portal, at Studying.', 'their leader knows');
select ok(pg_temp.said((pg_temp.row_('i2')).id) like '%Said they aren’t licensed yet, from their settings.', 'and it''s in the history');
select is(pg_temp.home('i2') ->> 'name', 'Nico New', 'it opens');
select pg_temp.agent('d1', 'Wes Worked', '1', 'a1'), pg_temp.agent('d2', 'Lena Late', '1', 'a1'), pg_temp.agent('d3', 'Bill Billed', '1', 'a1'), pg_temp.agent('d4', 'Ned Noteam'), pg_temp.agent('d5', 'Ada Asked', '1', 'a1'), pg_temp.agent('d6', 'Nel Never', '1', 'a1'), pg_temp.agent('d7', 'Sam Sale', '1', 'a1');
insert into public.leads (business_name, assigned_closer_id) values ('A lead', pg_temp.u('d1'));
update public.profiles set created_at = now() - interval '8 days' where id = pg_temp.u('d2');
insert into public.agent_billing_plans (agent_id, card_on_file_at) values (pg_temp.u('d3'), now()) on conflict (agent_id) do update set card_on_file_at = now();
update public.profiles set phone = '+12145550197' where id = pg_temp.u('d7'); insert into public.team_wa_senders (team_id, sender_key, wa_name, first_at, last_at) values (pg_temp.t(), '+12145550197', 'Sam', now(), now()); insert into public.team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(), 'whatsapp', 'p1278', '+12145550197', 'Sam', 'Americo', 1000, now());
select is((select string_agg(k || ' ' || coalesce(public.licensed_can(pg_temp.u(k)), 'can'), ', ' order by k) from unnest(array['d1', 'd2', 'd3', 'd4', 'd5', 'd7', 'a1', 'a6', 'f1']) k), 'a1 leader, a6 can, d1 worked, d2 late, d3 worked, d4 can, d5 can, d7 worked, f1 no', 'only with no leads, sales, deals or plan, and never a leader');
select is(pg_temp.try(format('select public.licensed_not_yet(%L)', pg_temp.u('d1'))), 'You already have leads, sales or a plan here, so only your leader can change this.', 'the server says it too');
select is(public.licensed_not_yet(pg_temp.u('d4')) ->> 'at', 'alone', 'no team: the short page');
select is(public.licensed_answer(pg_temp.u('d4'), true, 'page', null, '2145550195', '2026-10-30') ->> 'role', 'agent', 'and back from it');
update public.app_settings set licensed_ask = 'test'; select is(public.licensed_can(pg_temp.u('d5')), 'off', 'not while it''s on for the test team only'); update public.app_settings set licensed_ask = 'all';

-- ── m. a leader, from the person's page ──────────────────────────────────────────────────────────
select is(pg_temp.try(format('select public.recruit_from_agent(%L, %L)', (select id from public.team_people where agent_id = pg_temp.u('i3')), pg_temp.u('a6'))), 'Team Leaders only', 'leaders only');
select is(pg_temp.try(format('select public.recruit_from_agent(%L, %L)', (select id from public.team_people where agent_id = pg_temp.u('i3')), pg_temp.u('a2'))), 'ok', 'somebody who joined from an invite and isn''t licensed');
select is(pg_temp.role('i3') || ' ' || pg_temp.ans('i3') || ' ' || (pg_temp.row_('i3')).step || ' ' || (select (first_pass is null) || ' ' || email from public.team_path where user_id = pg_temp.u('i3')) || ' ' || pg_temp.rows('Tim Teamlink'), 'recruit/recruit false leader studying true p1278_i3@example.com 1', 'their portal is on their own sign-in');
select is(pg_temp.home('i3') ->> 'name', 'Tim Teamlink', 'and it opens');
select public.team_people_sync(pg_temp.t());
select is(pg_temp.try(format('select public.recruit_from_agent(%L, %L)', (select id from public.team_people where agent_id = pg_temp.u('d6')), pg_temp.u('a1'))), 'They didn''t start as a recruit here', 'somebody who was never asked: like before');
select public.licensed_set(pg_temp.u('d1'), true, 'invite');
select is(pg_temp.try(format('select public.recruit_from_agent(%L, %L)', (select id from public.team_people where agent_id = pg_temp.u('d1')), pg_temp.u('a1'))), 'They already have sales, leads or a plan here, so they stay an agent', 'the same limits'); select is((select count(*) from public.team_path where user_id = pg_temp.u('d1')), 0::bigint, 'and nothing half done');

-- ── n. off the list stays off ────────────────────────────────────────────────────────────────────
delete from public.team_people where id = (pg_temp.row_('f5')).id;
select is(pg_temp.home('f5') - 'leader', '{"none":true}'::jsonb, 'a leader took the row away: opening the page doesn''t put it back'); select is(pg_temp.rows('Hal Halfway'), 0::bigint);
select public.licensed_from(pg_temp.u('f5'), pg_temp.t(), pg_temp.u('a2'), pg_temp.i('01'), null);
select is(pg_temp.home('f5') ->> 'name' || ' ' || pg_temp.rows('Hal Halfway'), 'Hal Halfway 1', 'a new invite does');

-- ── o. deleting ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.join_('o1', 'Dee Deleter', false, em => 'dee@example.com'); select public.licensed_book(pg_temp.u('o1'), 'TX'); select public.team_people_sync(pg_temp.t());
select is(public.recruit_delete(pg_temp.u('o1')) ->> 'ok', 'true', 'the short page can delete the account');
select ok(not exists (select 1 from public.team_applications where last_name = 'Deleter' or email = 'dee@example.com') and pg_temp.rows('Dee Deleter') = 0 and not exists (select 1 from public.licensed_answers where user_id = pg_temp.u('o1')), 'and nothing of them is left: not the application, not the row, not the answer');
select is(public.recruit_delete(pg_temp.u('g3')) ->> 'ok', 'true'); select is((select name || ' ' || out from public.team_people where id = pg_temp.p('03')), 'Nell Nameonly left', 'with a portal it''s the old rule: their leader keeps the name, as somebody who left');
select ok(not exists (select 1 from public.licensed_answers where user_id = pg_temp.u('g3')), 'the answer goes');

-- ── p. who can call what ─────────────────────────────────────────────────────────────────────────
select ok(not has_table_privilege('authenticated', 'public.licensed_answers', 'select') and not has_table_privilege('recruit', 'public.licensed_answers', 'select') and not has_table_privilege('anon', 'public.licensed_answers', 'select'), 'nobody reads the answers directly');
select is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ 'licensed' and p.proname <> 'licensed_states' and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('recruit', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 'my_licensed', 'the browser can only ask if Settings should offer it');
select pg_temp.be('a6'); select is((select count(*) from public.profiles where role::text = 'recruit'), 0::bigint, 'an agent can''t read a recruit''s name, email or phone'); select ok((select count(*) from public.profiles where id = pg_temp.u('a6')) = 1, 'and still reads their own'); select pg_temp.owner();
select pg_temp.be('a6'); select isnt(pg_temp.try('update public.app_settings set licensed_ask = ''off'''), 'x'); select pg_temp.owner(); select is((select licensed_ask from public.app_settings where id = 1), 'all', 'and can''t switch the question off');
select * from finish();
rollback;
