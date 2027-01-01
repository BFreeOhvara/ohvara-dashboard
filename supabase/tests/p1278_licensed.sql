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
create function pg_temp.amr(k text, how text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'recruit', 'session_id', pg_temp.u(k), 'amr', json_build_array(json_build_object('method', how, 'timestamp', 1)))::text, true), set_config('role', 'recruit', true); $$;
create function pg_temp.bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('role', 'service_role', true); $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.auth(k text, em text, meta text, usermeta text default '{}', pass text default null) returns void language sql security definer as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', em, coalesce(pass, 'their-own-' || k), now(), meta::jsonb, usermeta::jsonb, now(), now());
  insert into auth.identities (provider_id, user_id, identity_data, provider) select k || em, pg_temp.u(k), jsonb_build_object('email', em), meta::jsonb ->> 'provider' where meta::jsonb ->> 'provider' in ('google', 'apple') $$;
create function pg_temp.in_(k text) returns void language sql security definer as $$ insert into auth.sessions (id, user_id) values (pg_temp.u(k), pg_temp.u(k)) on conflict do nothing $$;
-- a form sign-up the way the server makes it: the answer waits in pending_signups, then the account. pending = nobody has shown the inbox is theirs (a texted invite, a team link, no invite).
create function pg_temp.join_(k text, nm text, said boolean, team text default null, by_ text default null, inv text default null, link text default null, em text default null, ph text default null, pending boolean default false, src text default 'invite') returns void language plpgsql security definer as $$
declare e text := coalesce(em, 'p1278_' || k || '@example.com');
begin
  insert into public.pending_signups (email, role, source, asked, licensed, team_id, invited_by, invite_id, link_id, proven) values (e, 'agent', src, true, said, pg_temp.t(team), pg_temp.u(by_), pg_temp.i(inv), pg_temp.i(link), not pending)
    on conflict (email) do update set asked = true, licensed = excluded.licensed, team_id = excluded.team_id, invited_by = excluded.invited_by, invite_id = excluded.invite_id, link_id = excluded.link_id, proven = excluded.proven;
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
create function pg_temp.pass(k text) returns text language sql security definer as $$ select case when encrypted_password = 'their-own-' || k then 'their password' else 'a new one' end || ', ' || (select count(*) from auth.sessions where user_id = pg_temp.u(k)) || ' signed in' from auth.users where id = pg_temp.u(k) $$;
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
select is(pg_temp.role('c1') || ' ' || pg_temp.ans('c1') || (select ' ' || coalesce(team_id::text, '-') || coalesce(invite_id::text, '-') || ' ' || proven from public.licensed_answers where user_id = pg_temp.u('c1')), 'recruit/recruit not asked - -- true', 'from an invite: no portal until they answer. Which invite comes with the invite itself, and Google shows the inbox is theirs');
select is(pg_temp.try($$insert into public.invite_oauth_holds (invite_id, expires_at) values (pg_temp.i('04'), now() + interval '15 minutes')$$), 'ok');
insert into public.invite_oauth_holds (link_id, expires_at) values (pg_temp.i('11'), now() + interval '15 minutes');
select pg_temp.auth('c2', 'p1278_c2@example.com', '{"provider":"apple"}', '{}', '');
select is(pg_temp.role('c2') || ' ' || pg_temp.ans('c2') || (select ' ' || coalesce(team_id::text, '-') || coalesce(invite_id::text, '-') || coalesce(link_id::text, '-') from public.licensed_answers where user_id = pg_temp.u('c2')), 'recruit/recruit not asked - ---', 'a spot somebody left behind says nothing about whose team this one is for');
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
insert into public.invite_oauth_holds (invite_id, expires_at) values (pg_temp.i('05'), now() + interval '15 minutes'), (pg_temp.i('05'), now() + interval '15 minutes'), (pg_temp.i('06'), now() + interval '15 minutes');
select pg_temp.auth('e1', 'p1278_e1@example.com', '{"provider":"google"}', '{"full_name":"Early Bird"}', ''), pg_temp.auth('e2', 'p1278_e2@example.com', '{"provider":"google"}', '{"full_name":"Late Comer"}', ''), pg_temp.auth('e3', 'p1278_e3@example.com', '{"provider":"google"}', '{"full_name":"Taken Back"}', '');
create function pg_temp.claim(k text, said boolean, inv text, ph text, terms text default '2026-10-30', here text default null, team text default '1', by_ text default 'a1') returns text language plpgsql security definer as $$
begin return public.licensed_claim(pg_temp.u(k), said, pg_temp.t(team), pg_temp.u(by_), pg_temp.i(inv), null, null, ph, terms, pg_temp.u(here)) ->> 'role'; exception when others then return sqlerrm; end $$;
select is(pg_temp.claim('e1', null, '05', '2145550141') || ' ~ ' || pg_temp.claim('e1', false, '05', '555') || ' ~ ' || pg_temp.claim('e1', false, '05', '2145550141', null), 'Tell us if you’re licensed ~ Add a 10-digit US cell number ~ Agree to the terms first', 'an answer, a real cell and the terms');
select is((select count(*) from public.rep_invites where id = pg_temp.i('05') and used_at is null and used_by is null) || pg_temp.ans('e1') || (select coalesce(team_id::text, ' no team') from public.licensed_answers where user_id = pg_temp.u('e1')), '1not asked - no team', 'a try that fails leaves nothing behind: not the invite, not the team');
select is(pg_temp.claim('e1', false, '05', '2145550141') || ' ' || pg_temp.place('e1'), 'recruit placed', 'the first one is on the team');
select ok((select used_by = pg_temp.u('e1') and used_at is not null from public.rep_invites where id = pg_temp.i('05')), 'and the invite is used, by them');
select is(pg_temp.claim('e2', false, '05', '2145550142') || ' ' || pg_temp.ans('e2'), 'This invite link is invalid, expired, or already used. not asked -', 'nobody else gets in with it');
select is(public.licensed_answer(pg_temp.u('e2'), false, 'page', null, '2145550142', '2026-10-30') ->> 'role', 'recruit'); select is(pg_temp.place('e2'), 'alone', 'they can still come on their own');
delete from public.rep_invites where id = pg_temp.i('06');
select is(pg_temp.claim('e3', true, '06', '2145550143'), 'This invite link is invalid, expired, or already used.', 'an invite the leader took back meanwhile opens no team'); select ok(public.agent_team_of(pg_temp.u('e3')) is null);
delete from public.invite_oauth_holds;

-- ── f. "Not yet" on a leader's invite: the recruit portal, with that leader ──────────────────────
select pg_temp.join_('f1', 'Freda New', false, '1', 'a2', '01');
select is(pg_temp.place('f1'), 'placed', 'their portal is there');
select is((select p.step || ' ' || (p.handler = pg_temp.u('a2')) || ' ' || p.email || ' ' || (p.agent_id is null) || ' ' || p.confirmed_by || ' ' || (w.user_id = pg_temp.u('f1')) || ' ' || (w.made_by = pg_temp.u('a2')) || ' ' || (w.first_pass is null) from pg_temp.row_('f1') p join public.team_path w on w.person_id = p.id),
          'studying true p1278_f1@example.com true Freda (their page) true true true', 'Studying, with the leader who invited them, on their own sign-in');
select is(pg_temp.said((pg_temp.row_('f1')).id), 'Freda (their page): Joined from an invite. Not licensed yet.', 'the history says it once');
select ok(not exists (select 1 from public.agent_team_members where agent_id = pg_temp.u('f1')) and not exists (select 1 from public.agency_sponsorships where agent_id = pg_temp.u('f1')) and not exists (select 1 from public.dialer_subscriptions where agent_id = pg_temp.u('f1')), 'not on the team yet, so nobody pays for them');
select is(pg_temp.bells('a1', 'Freda'), 'team_new: Freda New joined your team | Not licensed yet. They have their page, at Studying. Nothing for you to do yet.', 'one quiet line for the owner');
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
select ok(pg_temp.home('g7') ->> 'wait' = 'true', 'somebody tapped the link in the email, somewhere: that alone opens nothing');
select is(public.licensed_confirm(pg_temp.u('g7'), pg_temp.u('g7')), '{}'::jsonb, 'tapped in the browser they signed up in');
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
select is(pg_temp.home('b2') - 'leader' - 'team' - 'state' - 'invited' - 'book' - 'call' - 'again' - 'phone', '{"none":true,"short":true,"first":"Not","email":"p1278_b2@example.com","confirm":false,"wait":false,"mailed":false,"told":false,"need_last":false}'::jsonb, 'the short page');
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
select is(pg_temp.bells('a1', 'Nico'), 'team_new: Nico New joined your team | They said they’re licensed. They have their page. Nothing for you to do yet.', 'one quiet line');
select pg_temp.be('a1');
select ok((select (x -> 'licensed' ->> 'said')::boolean from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = 'Nico New'), 'the leader''s list carries it');
select ok((select not (x -> 'licensed' ->> 'said')::boolean from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = 'Mia Email'), 'and "not yet" too');
select ok((select x -> 'licensed' = '{}'::jsonb from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = 'Dora Daughter'), 'nothing for somebody who never answered');
select pg_temp.owner();
select pg_temp.join_('i3', 'Tim Teamlink', true, '1', 'a1', null, '11'); select public.team_link_joined(pg_temp.u('i3'), pg_temp.t()), public.licensed_joined(pg_temp.u('i3'));
select is(pg_temp.bells('a1', 'Tim'), 'team_link_joined: New agent joined Crew: Tim Teamlink | Tim Teamlink made their account from your team sign-up link. They said they’re licensed. They have their page. Nothing for you to do yet.', 'a team link says it in the bell it always had, and not twice');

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
select is(pg_temp.home('j2') ->> 'confirm', 'true', 'and the page says that first'); select public.licensed_confirm(pg_temp.u('j2'), pg_temp.u('j2')); select ok(public.licensed_book(pg_temp.u('j2'), 'TX') ? 'book'); select ok((select application_id = pg_temp.i('31') from public.licensed_answers where user_id = pg_temp.u('j2')), 'then it''s the same one');
-- the link in a mail app opens in another browser: from then on they can pick a time for the call they asked for on the site. That's all it opens.
select pg_temp.applied('51', 'Maud', 'Mailapp', 'maud@example.com', '+12145550351', 'new'); select pg_temp.join_('j7', 'Maud Mailapp', false, em => 'maud@example.com', ph => '+12145550351', pending => true); select public.team_people_sync(pg_temp.t());
create function pg_temp.tapped(k text) returns jsonb language plpgsql security definer as $$ declare r jsonb := public.licensed_confirm(pg_temp.u(k), null); begin update public.profiles set email_confirm_pending = false where id = pg_temp.u(k); return r; end $$;
select is(pg_temp.tapped('j7'), '{}'::jsonb, 'no portal waits, so nothing opens'); select is(pg_temp.pass('j7'), 'their password, 1 signed in', 'and they stay signed in where they are');
select is(pg_temp.home('j7') ->> 'confirm', 'false', 'their page doesn''t ask for it again'); select ok(length(public.licensed_book(pg_temp.u('j7'), 'TX') ->> 'book') > 20); select is(pg_temp.home('j7') ->> 'book', (select book_token from public.team_applications where id = pg_temp.i('51')), 'they can pick a time, for that same call');
select ok(public.licensed_unproven(pg_temp.u('j7'), (select id from public.team_people where application_id = pg_temp.i('51'))), 'their line on the list still opens only for whoever has the inbox and the password');
savepoint maud; select pg_temp.be('a1'); create temp table maud as select public.recruit_link(public.recruit_of_app(pg_temp.i('51')), 'maud@example.com', 'email', false) r; select pg_temp.owner(); select public.recruit_account((select (r ->> 'person_id')::uuid from maud), pg_temp.u('j7'));
select is(coalesce((pg_temp.row_('j7')).id::text, 'no portal'), 'no portal', 'a leader''s yes goes to that inbox, not to whoever is signed in'); rollback to savepoint maud; select is(public.recruit_delete(pg_temp.u('j7')) ->> 'ok', 'true'); select is((select first_name || ' ' || last_name || ' ' || status from public.team_applications where id = pg_temp.i('51')) || ' ' || pg_temp.rows('Maud Mailapp'), 'Maud Mailapp pending 1', 'deleting that account leaves what was sent on the site'); rollback to savepoint maud;
select public.licensed_answer(pg_temp.u('j7'), false, 'page'); update public.licensed_answers set proven = true where user_id = pg_temp.u('j7'); select is(public.recruit_delete(pg_temp.u('j7')) ->> 'ok', 'true'); select is((select count(*) from public.team_applications where last_name = 'Mailapp') + pg_temp.rows('Maud Mailapp'), 0::bigint, 'once the inbox is theirs it all goes with them');
-- and with a portal their leader made for that email: it opens there, and they pick a password
select pg_temp.add('52', 'Wanda Waiting', '+12145550352', 'wanda@example.com', 'exam'); insert into public.team_path (person_id, team_id, token, email, made_by) values (pg_temp.p('52'), pg_temp.t(), repeat('8', 64), 'wanda@example.com', pg_temp.u('a1'));
select pg_temp.join_('j8', 'Wanda Waiting', false, em => 'wanda@example.com', ph => '+12145550888', pending => true);
select is((pg_temp.home('j8') ->> 'short') || ' ' || (pg_temp.home('j8') ->> 'confirm') || ' ' || (pg_temp.home('j8') ->> 'wait') || ' ' || coalesce(pg_temp.home('j8') ->> 'try', '-'), 'true true false -', 'came on their own: the page says to confirm the email, and not that a portal is there');
select ok(pg_temp.tapped('j8') ? 'open', 'tapped in a mail app: a one-time link to it'); select is(((pg_temp.row_('j8')).id = pg_temp.p('52')) || ' ' || pg_temp.pass('j8'), 'true a new one, 0 signed in', 'their line, once, and the first password is dead');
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
select ok((select user_id is null from public.team_path where person_id = pg_temp.p('09')) and pg_temp.home('j3') - 'wait' = pg_temp.home('j3') - 'wait' and pg_temp.home('j3') ->> 'wait' = 'false', 'her leader sending it opens nothing for whoever made that account, and they hear nothing of it');
select public.licensed_account(pg_temp.p('09'), pg_temp.u('j3'), (select r ->> 'link' from sent2));
select ok((select encrypted_password <> 'their-own-j3' from auth.users where id = pg_temp.u('j3')) and not exists (select 1 from auth.sessions where user_id = pg_temp.u('j3')) and not public.recruit_has_pass(pg_temp.p('09')) and (pg_temp.row_('j3')).id = pg_temp.p('09'), 'she opens it from her inbox: it''s hers, whoever made the account is signed out, and their password is dead');
-- the emailed link proves the inbox
select pg_temp.join_('j4', 'Ivy Inbox', false, em => 'ivy@example.com', pending => true); select pg_temp.add('10', 'Ivy Inbox', null, 'ivy@example.com');
select pg_temp.be('a1'); create temp table sent3 as select public.recruit_link(pg_temp.p('10'), 'ivy@example.com', 'email', false) r; create temp table used3 as select null::jsonb u; select pg_temp.owner();
update used3 set u = public.recruit_link_use((select r ->> 'link' from sent3)); select public.licensed_account(pg_temp.p('10'), pg_temp.u('j4'), (select r ->> 'link' from sent3), pg_temp.u('j4'));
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
select is(pg_temp.bells('a2', 'Nico New isn'), 'team_new: Nico New isn’t licensed yet | Not licensed yet. They have their page, at Studying. Nothing for you to do yet.', 'their leader knows');
select ok(pg_temp.said((pg_temp.row_('i2')).id) like '%Said they aren’t licensed yet, from their settings.', 'and it''s in the history');
select is(pg_temp.home('i2') ->> 'name', 'Nico New', 'it opens');
select pg_temp.agent('d1', 'Wes Worked', '1', 'a1'), pg_temp.agent('d2', 'Lena Late', '1', 'a1'), pg_temp.agent('d3', 'Bill Billed', '1', 'a1'), pg_temp.agent('d4', 'Ned Noteam'), pg_temp.agent('d5', 'Ada Asked', '1', 'a1'), pg_temp.agent('d6', 'Nel Never', '1', 'a1'), pg_temp.agent('d7', 'Sam Sale', '1', 'a1');
insert into public.leads (business_name, assigned_closer_id) values ('A lead', pg_temp.u('d1'));
update public.profiles set created_at = now() - interval '8 days' where id = pg_temp.u('d2');
insert into public.agent_billing_plans (agent_id, card_on_file_at) values (pg_temp.u('d3'), now()) on conflict (agent_id) do update set card_on_file_at = now();
update public.profiles set phone = '+12145550197' where id = pg_temp.u('d7'); insert into public.team_wa_senders (team_id, sender_key, wa_name, first_at, last_at) values (pg_temp.t(), '+12145550197', 'Sam', now(), now()); insert into public.team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(), 'whatsapp', 'p1278', '+12145550197', 'Sam', 'Americo', 1000, now());
select is((select string_agg(k || ' ' || coalesce(public.licensed_can(pg_temp.u(k)), 'can'), ', ' order by k) from unnest(array['d1', 'd2', 'd3', 'd4', 'd5', 'd7', 'a1', 'a6', 'f1']) k), 'a1 leader, a6 can, d1 worked, d2 late, d3 worked, d4 can, d5 can, d7 worked, f1 no', 'only with no leads, sales, deals or plan, and never a leader');
select is(pg_temp.try(format('select public.licensed_not_yet(%L)', pg_temp.u('d1'))), 'You already have leads, sales or a plan here. Ask your leader.', 'the server says it too');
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

-- ── q. typing somebody's name, email or cell opens nothing of theirs ─────────────────────────────
-- Vera's leader wrote down a lot about her. Whoever types her name, email and cell sees none of it, whichever way they try.
create function pg_temp.vera(k text, nm text, ph text, em text) returns uuid language plpgsql security definer as $$ declare v uuid := pg_temp.add(k, nm, ph, em, 'exam');
begin update public.team_people set npn = '12345678', dates = '{"exam_at":"2027-01-10"}', states = '{TX}' where id = v; return v; end $$;
create function pg_temp.has(k text) returns text language sql security definer as $$ select coalesce((select p.npn || ' ' || (p.dates ->> 'exam_at') from pg_temp.row_(k) p), 'nothing') $$;
create function pg_temp.same(x uuid, y uuid, yes boolean default true) returns text language plpgsql as $$ declare r jsonb; begin perform pg_temp.be('a1'); r := public.team_people_same(x, y, yes); perform pg_temp.owner(); return case when r ? 'waits' then 'waits for ' || (r ->> 'email') when yes then 'joined' else 'apart' end; exception when others then perform pg_temp.owner(); return sqlerrm; end $$;
create function pg_temp.opened(raw text) returns boolean language sql security definer as $$ select public.recruit_link_use(raw) is not null $$;
select pg_temp.vera('40', 'Vera Listed', '+12145550301', 'vera@example.com');
select pg_temp.join_('q1', 'Vera Listed', true, '1', 'a1', null, '11', em => 'vera@example.com', ph => '+12145550999', pending => true); select public.team_link_joined(pg_temp.u('q1'), pg_temp.t()), public.licensed_joined(pg_temp.u('q1'));
savepoint q1;
select is(public.licensed_not_yet(pg_temp.u('q1')) ->> 'at' || ' ' || (pg_temp.home('q1') ->> 'wait') || ' ' || pg_temp.has('q1'), 'confirm true nothing', '"yes", then "not licensed yet" in Settings: it waits for the email too');
select is(pg_temp.try(format('select public.licensed_answer(%L, true, ''page'')', pg_temp.u('q1'))) || ' ' || pg_temp.role('q1') || ' ' || (select (agent_id is null)::text from public.team_people where id = pg_temp.p('40')), 'Confirm your email first. We sent you a link. recruit/recruit true', 'and no "I''m licensed" while it waits: that would make them the agent on her row');
rollback to savepoint q1;
select is(public.recruit_from_agent(pg_temp.p('40'), pg_temp.u('a1')) ->> 'waits', 'true', 'the leader''s own button: a recruit now, and the portal waits');
select ok(pg_temp.role('q1') = 'recruit/recruit' and pg_temp.home('q1') ->> 'wait' = 'true' and not pg_temp.home('q1')::text ~ '12345678|0301|2027' and pg_temp.has('q1') = 'nothing', 'they see nothing of the row');
select pg_temp.be('a1'); select is((select x -> 'licensed' ->> 'wait' from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'id' = pg_temp.p('40')::text), 'true', 'and the list says what it waits for'); select pg_temp.owner();
-- the link in the email, tapped somewhere else: whoever has the inbox picks their own password, and whoever made the account is out
create temp table q1 as select public.licensed_confirm(pg_temp.u('q1')) r;
select ok((select r ? 'open' from q1) and (pg_temp.row_('q1')).id = pg_temp.p('40') and pg_temp.pass('q1') = 'a new one, 0 signed in' and not public.recruit_has_pass(pg_temp.p('40')), 'tapped on another device: her portal is there, and the old password and sign-in are dead');
select ok(public.licensed_confirm(pg_temp.u('q1'), null, true) ? 'open', 'her mail program opened it first: the same link still works');
select ok(pg_temp.opened((select r ->> 'open' from q1)), 'the link it gives opens the portal');
select is(pg_temp.home('q1') ->> 'new_pass' || (public.recruit_view(pg_temp.p('40'), true) -> 'me' ->> 'new_pass') || (pg_temp.home('f4') ->> 'new_pass'), 'truefalsefalse', 'and it asks her for a password, once she''s in. Not her leader, and nobody whose own one works');
update auth.users set encrypted_password = 'hers now' where id = pg_temp.u('q1'); select is(pg_temp.home('q1') ->> 'new_pass', 'false', 'she picked one'); select is(public.licensed_confirm(pg_temp.u('q1'), null, true), '{}'::jsonb, 'once she picked a password it opens nothing anymore');
-- her name and cell, with an inbox of their own
select pg_temp.vera('41', 'Paula Phone', '+12145550302', null);
select pg_temp.join_('q2', 'Paula Phone', false, '1', 'a1', null, '11', ph => '+12145550302'); select is(pg_temp.place('q2') || ' ' || pg_temp.has('q2') || ' ' || pg_temp.rows('Paula Phone') || coalesce((select email from public.team_people where id = pg_temp.p('41')), ' none'), 'placed nothing 2 none', 'name and cell: a row of their own, and hers is as it was');
select public.recruit_delete(pg_temp.u('q2')); select is((select npn || ' ' || phone || coalesce(out, ' in') from public.team_people where id = pg_temp.p('41')), '12345678 +12145550302 in', 'deleting that account takes nothing of hers');
select pg_temp.vera('42', 'Quinn Name', null, null); update public.team_people set npn = null where id = pg_temp.p('42');
select pg_temp.join_('q3', 'Quinn Name', false, '1', 'a1', null, '11'); select is(pg_temp.place('q3') || ' ' || ((pg_temp.row_('q3')).id = pg_temp.p('42')), 'placed false', 'nor does only the name, when there''s an exam date on it');
select pg_temp.add('43', 'Cal Celly', '+12145550303'); select pg_temp.join_('q4', 'Cal Celly', false, '1', 'a1', null, '11', ph => '+12145550303', pending => true); select is(pg_temp.place('q4') || ' ' || pg_temp.rows('Cal Celly'), 'placed 1', 'a row that says only what they typed is just theirs');
-- their leader's own invite went to them: the old rule
insert into public.rep_invites (id, token, role, created_by, invited_email, invited_phone, channel, team_id, expires_at) values (pg_temp.i('41'), 'p1278-q41', 'agent', pg_temp.u('a2'), 'uma@example.com', null, 'email', pg_temp.t(), now() + interval '7 days'),
  (pg_temp.i('42'), 'p1278-q42', 'agent', pg_temp.u('a2'), null, '+12145550305', 'sms', pg_temp.t(), now() + interval '7 days');
select pg_temp.vera('44', 'Uma Invited', '+12145550304', null), pg_temp.vera('45', 'Ty Texted', '+12145550305', null);
select pg_temp.join_('q5', 'Uma Invited', false, '1', 'a2', '41', em => 'uma@example.com', ph => '+12145550304'), pg_temp.join_('q6', 'Ty Texted', false, '1', 'a2', '42', ph => '+12145550305', pending => true);
select is(pg_temp.place('q5') || ' ' || pg_temp.has('q5') || ', ' || pg_temp.place('q6') || ' ' || pg_temp.has('q6'), 'placed 12345678 2027-01-10, placed 12345678 2027-01-10', 'invited by email, or by text to the phone on the row: one person, one row');
-- the stranger was first
select pg_temp.join_('q7', 'Nina Later', false, '1', 'a1', null, '11', em => 'nina@example.com', ph => '+12145550666', pending => true); select is(pg_temp.place('q7'), 'placed');
select pg_temp.vera('46', 'Nina Later', '+12145550306', 'nina@example.com'); select pg_temp.applied('46', 'Nina', 'Later', 'nina@example.com', '+12145550306'); select public.team_people_sync(pg_temp.t());
select is(pg_temp.has('q7') || ' ' || pg_temp.rows('Nina Later') || ' ' || (select (application_id = pg_temp.i('46'))::text from public.team_people where id = pg_temp.p('46')), 'nothing 2 true', 'she''s added, and applies: nothing of it goes to the account that was here first');
select is(pg_temp.same((pg_temp.row_('q7')).id, pg_temp.p('46')) || ' ' || pg_temp.has('q7') || ' ' || pg_temp.rows('Nina Later'), 'waits for nina@example.com nothing 2', 'a leader says it''s one person: that waits for the inbox too');
select pg_temp.be('a1'); create temp table q7 as select public.recruit_link(p.id, null, 'email', false) r from pg_temp.row_('q7') p; select pg_temp.owner();
select ok(pg_temp.opened((select r ->> 'link' from q7))); select public.licensed_account((pg_temp.row_('q7')).id, pg_temp.u('q7'), (select r ->> 'link' from q7)); select is(pg_temp.pass('q7'), 'a new one, 0 signed in', 'she opens the link in her inbox: the account is hers');
select public.team_people_sync(pg_temp.t()); select is(pg_temp.rows('Nina Later') || ' ' || pg_temp.has('q7'), '1 12345678 2027-01-10', 'and the two are one, by themselves');
-- a call asked for in somebody's name
select pg_temp.vera('47', 'Jo Called', '+12145550307', 'jo@example.com'); select pg_temp.join_('q8', 'Jo Called', false, em => 'jo@example.com', ph => '+12145550888', pending => true); select public.licensed_book(pg_temp.u('q8'), 'TX'); select public.team_people_sync(pg_temp.t());
select is((select (application_id is not null) || ' ' || array_to_string(brought, ',') from public.team_people where id = pg_temp.p('47')), 'true app', 'the application is on her row, and we know it came from a form');
select pg_temp.be('a1'); create temp table q8 as select public.recruit_link(pg_temp.p('47'), null, 'email', false) r; select pg_temp.owner(); select public.recruit_account(pg_temp.p('47'), pg_temp.u('q8'));
select ok(pg_temp.has('q8') = 'nothing' and pg_temp.home('q8') ->> 'wait' = 'true' and pg_temp.home('q8') ->> 'mailed' = 'true', 'her leader''s yes: it opens from the email, and the page says that');
-- signed in with Google on an account somebody made with a password
insert into auth.identities (provider_id, user_id, identity_data, provider) values ('g-q8', pg_temp.u('q8'), '{"email":"someone-else@example.com"}', 'google'); insert into auth.sessions (id, user_id) values (pg_temp.i('88'), pg_temp.u('q8'));
select pg_temp.amr('q8', 'oauth'); select public.recruit_home(); select pg_temp.owner(); select is(pg_temp.has('q8') || ', ' || pg_temp.pass('q8'), 'nothing, their password, 2 signed in', 'a Google account with another email shows nothing');
insert into auth.identities (provider_id, user_id, identity_data, provider) values ('g-q8b', pg_temp.u('q8'), '{"email":"Jo@Example.com"}', 'google'); select pg_temp.amr('q8', 'password'); select public.recruit_home(); select pg_temp.owner(); select is(pg_temp.pass('q8'), 'their password, 2 signed in', 'nor does the password');
select pg_temp.amr('q8', 'oauth'); select public.recruit_home(); select pg_temp.owner(); select is(pg_temp.has('q8') || ', ' || pg_temp.pass('q8'), '12345678 2027-01-10, a new one, 1 signed in', 'with that email it''s them: it opens, and everyone else is out');
-- confirmed where they signed up: any other browser is signed out
select pg_temp.vera('48', 'Bo Browser', '+12145550308', 'bo@example.com'); select pg_temp.join_('q9', 'Bo Browser', false, '1', 'a1', null, '11', em => 'bo@example.com', ph => '+12145550308', pending => true); select is(pg_temp.place('q9'), 'confirm');
insert into auth.sessions (id, user_id) values (pg_temp.i('89'), pg_temp.u('q9')); select ok(public.licensed_confirm(pg_temp.u('q9'), pg_temp.i('88')) ? 'open', 'a sign-in that isn''t this account''s counts as another device'); select is(pg_temp.pass('q9'), 'a new one, 0 signed in', 'so both of theirs are out, and only the link in the email opens it');
rollback to savepoint q1;
select pg_temp.vera('48', 'Bo Browser', '+12145550308', 'bo@example.com'); select pg_temp.join_('q9', 'Bo Browser', false, '1', 'a1', null, '11', em => 'bo@example.com', ph => '+12145550308', pending => true); select is(pg_temp.place('q9'), 'confirm');
insert into auth.sessions (id, user_id) values (pg_temp.i('89'), pg_temp.u('q9')); select public.licensed_confirm(pg_temp.u('q9'), pg_temp.u('q9')); select is(pg_temp.has('q9') || ', ' || pg_temp.pass('q9'), '12345678 2027-01-10, their password, 1 signed in', 'theirs is: it opens, they keep their password, and only this browser stays signed in');
-- a leader corrects the email on it: the old inbox and the old password open nothing
insert into public.email_confirm_tokens (token_hash, user_id, expires_at, used_at) values ('p1278-q9', pg_temp.u('q9'), now() + interval '1 day', now()); select pg_temp.be('a1'); select public.recruit_link(pg_temp.p('48'), 'bo.right@example.com', 'email', false); select pg_temp.owner(); update auth.users set email = 'bo.right@example.com' where id = pg_temp.u('q9');
select ok(pg_temp.pass('q9') = 'a new one, 0 signed in' and not exists (select 1 from public.email_confirm_tokens where user_id = pg_temp.u('q9')) and public.licensed_confirm(pg_temp.u('q9'), null, true) = '{}'::jsonb and not (select proven from public.licensed_answers where user_id = pg_temp.u('q9')), 'a new address: the old one''s password, sign-ins and links are dead');
-- what a form puts on a row that was here says nothing about whose it is, and leaves with the account
select pg_temp.vera('49', 'Lee Lets', '+12145550309', null); select pg_temp.join_('p1', 'Lee Lets', true, '1', 'a1', null, '11', ph => '+12145550309'); select public.team_link_joined(pg_temp.u('p1'), pg_temp.t()), public.licensed_joined(pg_temp.u('p1'));
select is((select array_to_string(brought, ',') || ' ' || phone || ' ' || (agent_id = pg_temp.u('p1')) from public.team_people where id = pg_temp.p('49')), 'email +12145550309 true', 'an agent with her name and her cell: their email is marked');
select is(public.licensed_not_yet(pg_temp.u('p1')) ->> 'at', 'placed'); select is(pg_temp.has('p1') || (select coalesce(phone, ' no phone') || coalesce(email, ' no email') || ' ' || npn || ' ' || cardinality(brought) from public.team_people where id = pg_temp.p('49')), 'nothing+12145550309 no email 12345678 0', 'not licensed yet: a row of their own, and hers is clean again');
-- P1289: her name alone never makes it her row
select pg_temp.vera('5a', 'Lou Lone', null, null); select pg_temp.join_('p0', 'Lou Lone', true, '1', 'a1', null, '11', ph => '+12145550319'); select public.team_link_joined(pg_temp.u('p0'), pg_temp.t()), public.licensed_joined(pg_temp.u('p0'));
select is(pg_temp.rows('Lou Lone') || ' ' || (select (agent_id is null)::text || cardinality(brought) || coalesce(phone, ' no phone') from public.team_people where id = pg_temp.p('5a')) || ', ' || pg_temp.has('p0'), '2 true0 no phone, nothing', 'an agent with only her name: a row of their own, and hers is as it was');
select pg_temp.add('50', 'Mo Mistake', '+12145550310'); select pg_temp.join_('p2', 'Mo Mistake', true, '1', 'a1', null, '11', ph => '+12145550310', pending => true); insert into public.agency_sponsorships (team_id, product, agent_id, status, created_by) values (pg_temp.t(), 'dialer', null, 'active', pg_temp.u('a1'));
select public.team_link_joined(pg_temp.u('p2'), pg_temp.t()), public.licensed_joined(pg_temp.u('p2'));
select is((select status || ' ' || (payer_id = pg_temp.u('a1')) from public.lead_spend_charges where agent_id = pg_temp.u('p2')), 'due true', 'the team pays for everyone''s Dialer, and they said yes by mistake'); savepoint p2;
select is(public.licensed_not_yet(pg_temp.u('p2')) ->> 'at', 'placed', 'taken back the same day, without waiting for an email'); select is((select c.status || ' ' || s.status from public.lead_spend_charges c join public.dialer_subscriptions s using (agent_id) where c.agent_id = pg_temp.u('p2')), 'cancelled ended', 'and nobody pays that week');
rollback to savepoint p2;
select public.recruit_from_agent((select id from public.team_people where agent_id = pg_temp.u('p2')), pg_temp.u('a1')); select is((select c.status || ' ' || s.status from public.lead_spend_charges c join public.dialer_subscriptions s using (agent_id) where c.agent_id = pg_temp.u('p2')) || ' ' || pg_temp.role('p2') || ' ' || ((pg_temp.row_('p2')).id = pg_temp.p('50')), 'cancelled ended recruit/recruit true', 'the leader''s button does the same');
delete from public.agency_sponsorships where team_id = pg_temp.t();
-- the leader's button and Settings have the same limits
create function pg_temp.limits(k text) returns text language plpgsql security definer as $$ begin return coalesce(public.licensed_can(pg_temp.u(k)), 'can') || ' ' || pg_temp.try(format('select public.recruit_from_agent(%L, %L)', (select id from public.team_people where agent_id = pg_temp.u(k)), pg_temp.u('a1'))); end $$;
select pg_temp.join_('p3', 'Dana Dialer', true, '1', 'a1', null, '11'), pg_temp.join_('p4', 'Una Uploads', true, '1', 'a1', null, '11'), pg_temp.join_('p5', 'Cy Card', true, '1', 'a1', null, '11'), pg_temp.join_('p6', 'Wim Win', true, '1', 'a1', null, '11', ph => '+12145550311');
select public.team_link_joined(pg_temp.u(k), pg_temp.t()), public.licensed_joined(pg_temp.u(k)) from unnest(array['p3', 'p4', 'p5', 'p6']) k;
select public.dialer_begin(pg_temp.u('p3')); insert into public.reactivation_lists (agent_id, name, price_cents_each, attest_text, attest_version, attested_at) values (pg_temp.u('p4'), 'Mine', 1, 'ok', 'v1', now());
insert into public.agent_billing_plans (agent_id, card_on_file_at) values (pg_temp.u('p5'), now()) on conflict (agent_id) do update set card_on_file_at = now();
insert into public.team_wa_senders (team_id, sender_key, wa_name, first_at, last_at) values (pg_temp.t(), '+12145550311', 'Wim', now(), now()); insert into public.team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(), 'whatsapp', 'p1278-w', '+12145550311', 'Wim', 'Americo', 1000, now());
select is((select string_agg(distinct pg_temp.limits(k), ' / ') from unnest(array['p3', 'p4', 'p5', 'p6']) k), 'worked They already have sales, leads or a plan here, so they stay an agent', 'their own Dialer, their own leads, a card or a sale: they stay an agent, from both sides');
-- off for a team: nobody sees or does any of it
update public.app_settings set licensed_ask = 'test'; select pg_temp.be('f1', 'recruit'); select is(pg_temp.try('select public.recruit_save(''{"licensed":true}'')'), 'This isn’t on for your team yet', 'while it''s on for the test team, nobody else has "I already have my license"'); select pg_temp.owner();
select is(pg_temp.home('f1') ->> 'can_say' || (pg_temp.home('f4') ->> 'can_say'), 'falsetrue', 'and their page doesn''t offer it');
select pg_temp.be('a1'); select ok((select bool_and(x -> 'licensed' = 'null'::jsonb) from jsonb_array_elements(public.team_tracker() -> 'people') x), 'nor does the leader''s list'); select pg_temp.owner(); update public.app_settings set licensed_ask = 'all';

-- ── r. the ways around that: the account changes, rows are joined, somebody deletes ───────────────
savepoint r;
create function pg_temp.sync() returns void language sql security definer as $$ select public.team_people_sync(pg_temp.t()) $$;
create function pg_temp.vr(k text, nm text, ph text, em text) returns uuid language plpgsql security definer as $$ declare v uuid := pg_temp.vera(k, nm, ph, em); begin update public.team_people set npn = '123456' || k where id = v; return v; end $$;
create function pg_temp.lk(pid uuid, em text default null, how text default 'email') returns jsonb language plpgsql as $$ declare r jsonb; begin perform pg_temp.be('a1'); r := public.recruit_link(pid, em, how, false); perform pg_temp.owner(); return r; exception when others then perform pg_temp.owner(); return jsonb_build_object('no', sqlerrm); end $$;
create function pg_temp.google(k text, em text) returns void language plpgsql as $$ begin insert into auth.identities (provider_id, user_id, identity_data, provider) values ('g-' || k, pg_temp.u(k), jsonb_build_object('email', em), 'google'); perform pg_temp.amr(k, 'oauth'); perform public.recruit_home(); perform pg_temp.owner(); end $$;
create function pg_temp.line(nm text) returns text language sql security definer as $$ select string_agg(concat_ws(' ', coalesce(npn, '-'), coalesce(phone, '-'), coalesce(email, '-'), coalesce(out, 'in')), ', ' order by npn nulls last, created_at) from public.team_people where team_id = pg_temp.t() and name = nm $$;
create function pg_temp.agent_(k text, cents int default null) returns text language plpgsql security definer as $$ declare p uuid := (pg_temp.row_(k)).id; begin update public.team_people set npn = coalesce(npn, '7654321'), step = 'contracting', done = coalesce(done, '{}') || '{"cleared":true}', dates = coalesce(dates, '{}') || jsonb_build_object('cleared_at', current_date) where id = p; return public.recruit_to_agent(p, pg_temp.u('a1'), cents) ->> 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.of_app(k text) returns uuid language sql security definer as $$ select p.id from public.team_people p join public.licensed_answers l on l.application_id = p.application_id where l.user_id = pg_temp.u(k) $$;
-- an application sent on the site stays hers
select pg_temp.applied('61', 'Jane', 'Applied', 'janea@example.com', '+12145550401'); select pg_temp.sync(); select pg_temp.join_('r1', 'Jane Applied', false, em => 'janea@example.com', ph => '+12145550999', pending => true, src => 'self');
select is(pg_temp.tapped('r1'), '{}'::jsonb); select ok((select application_id = pg_temp.i('61') from public.licensed_answers where user_id = pg_temp.u('r1')), 'she taps the link on her phone: a time can be picked for the call she asked for');
select is(public.licensed_answer(pg_temp.u('r1'), true, 'page', null, null, '2026-10-30') ->> 'role', 'agent'); select is((select concat_ws(' ', status, licensed, path, agent_id) from public.team_applications where id = pg_temp.i('61')), 'pending f getting_licensed', '"I''m licensed", said by whoever made the account: her application is still hers');
-- somebody else's inbox being theirs shows nothing about her row
select pg_temp.vr('62', 'Vera Google', '+12145550402', 'verag@example.com'); select pg_temp.join_('r2', 'Vera Google', false, '1', 'a1', null, '11', em => 'stranger2@example.com', ph => '+12145550402', pending => true); select pg_temp.place('r2'), pg_temp.google('r2', 'stranger2@example.com');
select is((select concat_ws(' ', own, proven, by_self) from public.licensed_answers where user_id = pg_temp.u('r2')), 'f t t', 'their own Google account, with her name and cell'); select pg_temp.sync(); select is(pg_temp.rows('Vera Google') || ' ' || pg_temp.has('r2'), '2 nothing', 'the list doesn''t join them by itself');
-- her leader corrects the address on that one: no password and no Google sign-in from before opens it
create temp table r2 as select encrypted_password e from auth.users where id = pg_temp.u('r2'); select ok(pg_temp.lk((pg_temp.row_('r2')).id, 'verag.right@example.com') ? 'link');
select ok((select encrypted_password <> (select e from r2) from auth.users where id = pg_temp.u('r2')) and not exists (select 1 from auth.identities where user_id = pg_temp.u('r2') and provider = 'google') and not exists (select 1 from auth.sessions where user_id = pg_temp.u('r2')) and not public.recruit_has_pass((pg_temp.row_('r2')).id), 'the address is corrected: whoever had the old one is out, their Google too');
-- a call booked in her name, and her leader writes her down after that
select pg_temp.join_('r3', 'Vera Booked', false, em => 'verab@example.com', ph => '+12145550403', pending => true, src => 'self'); select public.licensed_book(pg_temp.u('r3'), 'TX'); select pg_temp.sync();
select pg_temp.vr('63', 'Vera Booked', '+12145550403', null); update public.team_people set created_at = now() where id = pg_temp.p('63'); select pg_temp.sync(); select is(pg_temp.line('Vera Booked'), '12345663 +12145550403 verab@example.com in', 'one row');
select is(public.recruit_delete(pg_temp.u('r3')) ->> 'ok', 'true'); select is(pg_temp.line('Vera Booked'), '12345663 +12145550403 - in', 'that account is deleted: what only it typed goes, and what her leader wrote stays');
select pg_temp.join_('r4', 'Vera Said', false, em => 'veras@example.com', ph => '+12145550998', pending => true, src => 'self'); select public.licensed_book(pg_temp.u('r4'), 'TX'); select pg_temp.sync(); select pg_temp.vr('64', 'Vera Said', '+12145550404', null); select pg_temp.sync();
select is(pg_temp.same(pg_temp.p('64'), pg_temp.of_app('r4')), 'joined', 'her leader says it''s one person'); select is(pg_temp.line('Vera Said'), '12345664 +12145550998 veras@example.com in', 'one row, the one with the application');
select is(public.recruit_delete(pg_temp.u('r4')) ->> 'ok', 'true'); select is(pg_temp.line('Vera Said'), '12345664 - - in', 'the same');
select pg_temp.join_('s4', 'Nobody Else', false, em => 'nobodye@example.com', pending => true, src => 'self'); select public.licensed_book(pg_temp.u('s4'), 'TX'); select pg_temp.sync(); update public.team_people set npn = '87654321' where name = 'Nobody Else'; savepoint s4;
select public.recruit_delete(pg_temp.u('s4')); select is(pg_temp.line('Nobody Else'), '87654321 - - in', 'a row their own call made, and a leader wrote on: with an email nobody confirmed, what the leader wrote stays'); rollback to savepoint s4;
update public.licensed_answers set proven = true where user_id = pg_temp.u('s4'); select public.recruit_delete(pg_temp.u('s4')); select is(coalesce(pg_temp.line('Nobody Else'), 'gone'), 'gone', 'with their own email it all goes');
-- it waits for her inbox, and the account gets another email
select pg_temp.vr('65', 'Vera Moves', '+12145550405', 'veram@example.com'); select pg_temp.join_('r5', 'Vera Moves', false, '1', 'a1', null, '11', em => 'veram@example.com', ph => '+12145550997', pending => true); select is(pg_temp.place('r5'), 'confirm');
update auth.users set email = 'his.own@example.com' where id = pg_temp.u('r5'); select public.licensed_confirm(pg_temp.u('r5'), pg_temp.u('r5')); select is(pg_temp.place('r5') || ' ' || pg_temp.has('r5') || ' ' || pg_temp.rows('Vera Moves'), 'placed nothing 2', 'another email, and that one confirmed: nothing waits for it, so a row of their own');
-- "yes" with her email, while her portal is out
select pg_temp.vr('66', 'Vera Portal', '+12145550406', 'verap@example.com'); create temp table r6 as select pg_temp.lk(pg_temp.p('66')) r; select pg_temp.join_('r6', 'Vera Portal', true, '1', 'a1', null, '11', em => 'verap@example.com', ph => '+12145550996', pending => true); select public.team_link_joined(pg_temp.u('r6'), pg_temp.t()), public.licensed_joined(pg_temp.u('r6'));
select is(pg_temp.rows('Vera Portal') || ' ' || (select (agent_id is null)::text from public.team_people where id = pg_temp.p('66')) || ' ' || (public.recruit_link_look((select r ->> 'link' from r6)) ->> 'state'), '2 true good', 'an agent on a row of their own, and her link still opens hers');
select public.licensed_confirm(pg_temp.u('r6'), pg_temp.u('r6')); select pg_temp.sync(); select is(pg_temp.rows('Vera Portal') || ' ' || (select (agent_id = pg_temp.u('r6'))::text || ' ' || npn from public.team_people where name = 'Vera Portal'), '1 true 12345666', 'it was her: once the email is confirmed it''s one row');
-- what came from a form is still that after a leader joins two rows
select pg_temp.vr('67', 'Vera Marks', '+12145550407', null); select pg_temp.join_('r7', 'Vera Marks', true, '1', 'a1', null, '11', ph => '+12145550407'); select public.team_link_joined(pg_temp.u('r7'), pg_temp.t()), public.licensed_joined(pg_temp.u('r7')); select pg_temp.add('68', 'V Marks', '+12145550408');
select is(pg_temp.same(pg_temp.p('68'), pg_temp.p('67')), 'joined'); select is((select array_to_string(brought, ',') from public.team_people where id = pg_temp.p('67')), 'row,email,phone+', 'and it still shows nothing about whose row it is');
-- the bell says who it is
select pg_temp.add('69', 'Cal Bell', '+12145550409'); select pg_temp.join_('r8', 'Cal Bell', false, '1', 'a1', null, '11', em => 'calb@example.com', ph => '+12145550409', pending => true); select is(pg_temp.place('r8'), 'placed'); select matches(pg_temp.bells('a1', 'Cal Bell'), 'have their recruit portal now\. They signed up with calb@example\.com\.$', 'a row that had no email: their leader reads which one they used');
update public.licensed_answers set by_self = false, own = false where user_id = pg_temp.u('r8'); update public.team_path set first_pass = (select md5(encrypted_password) from auth.users where id = pg_temp.u('r8')) where user_id = pg_temp.u('r8'); select is(pg_temp.home('r8') ->> 'new_pass', 'false', 'a portal a leader''s link made never had a password: nothing changed, so nobody says it did');
-- on the list by hand, no email there; the team link; the confirm link tapped in a mail app. Their leader says it's one person: that waits for the inbox, and nobody has to come back for it
select pg_temp.vr('70', 'Vera Handmade', '+12145550410', null); select pg_temp.join_('r9', 'Vera Handmade', false, '1', 'a1', null, '11', em => 'verah@example.com', ph => '+12145550410', pending => true); select is(pg_temp.place('r9') || ' ' || pg_temp.tapped('r9'), 'placed {}');
select is(pg_temp.lk(pg_temp.p('70'), 'verah@example.com') ->> 'no', 'Vera Handmade already signs in with that email, on another row of your list. If that’s the same person, tap Same person on one of the two.', 'her portal sent from the old row: it says what to do');
select is(pg_temp.same((pg_temp.row_('r9')).id, pg_temp.p('70')) || ' ' || pg_temp.has('r9'), 'waits for verah@example.com nothing', 'nothing is shown before that');
select pg_temp.be('a1'); create temp table r9 as select x ->> 'id' id, x -> 'licensed' l from jsonb_array_elements(public.team_tracker() -> 'people') x where x ->> 'name' = 'Vera Handmade'; select pg_temp.owner();
select is((select l from r9 where id = (pg_temp.row_('r9')).id::text) - 'at' - 'how', jsonb_build_object('said', false, 'wait', false, 'join', pg_temp.p('70'), 'email', 'verah@example.com', 'sure', false), 'the list says which two'); select is((select l from r9 where id = pg_temp.p('70')::text), '{}'::jsonb, 'and nothing on the other one'); savepoint r9;
create temp table l9 as select pg_temp.lk((pg_temp.row_('r9')).id) r; select ok(pg_temp.opened((select r ->> 'link' from l9))); select public.licensed_account((pg_temp.row_('r9')).id, pg_temp.u('r9'), (select r ->> 'link' from l9)); select is(pg_temp.home('r9') ->> 'npn', '12345670', 'she opens the link we email: her page has all of it');
select is(pg_temp.rows('Vera Handmade') || ' ' || pg_temp.has('r9') || ' ' || ((pg_temp.row_('r9')).id = pg_temp.p('70')) || ' ' || (select concat_ws(' ', wait, person_id) from public.licensed_answers where user_id = pg_temp.u('r9')), '1 12345670 2027-01-10 true f', 'and the two are one, on the row that was there'); select ok(exists (select 1 from public.team_people_log where person_id = pg_temp.p('70') and text like 'Same person as Vera Handmade. Their email is confirmed%'), 'the history says so');
rollback to savepoint r9;
select ok(public.licensed_confirm(pg_temp.u('r9')) ? 'open'); select is(pg_temp.rows('Vera Handmade') || ' ' || pg_temp.has('r9') || ' ' || pg_temp.pass('r9'), '1 12345670 2027-01-10 a new one, 0 signed in', 'the confirm link does it too, tapped anywhere'); rollback to savepoint r9;
select is(public.licensed_confirm(pg_temp.u('r9'), pg_temp.u('r9')), '{}'::jsonb); select is(pg_temp.rows('Vera Handmade') || ' ' || pg_temp.has('r9') || ' ' || pg_temp.pass('r9'), '1 12345670 2027-01-10 their password, 1 signed in', 'where they signed up nothing changes for them'); rollback to savepoint r9;
select is(pg_temp.same((pg_temp.row_('r9')).id, pg_temp.p('70'), false), 'apart'); select public.licensed_confirm(pg_temp.u('r9'), pg_temp.u('r9')); select pg_temp.home('r9'); select is(pg_temp.rows('Vera Handmade') || ' ' || pg_temp.has('r9'), '2 nothing', '"Two people" after all: it doesn''t wait anymore'); rollback to savepoint r9;
select pg_temp.join_('s3', 'Somebody Third', false, em => 'third@example.com'); insert into public.team_path (person_id, team_id, token, email, made_by, user_id) values (pg_temp.p('70'), pg_temp.t(), repeat('7', 64), 'third@example.com', pg_temp.u('a1'), pg_temp.u('s3'));
select public.licensed_confirm(pg_temp.u('r9'), pg_temp.u('r9')); select is(pg_temp.rows('Vera Handmade') || ' ' || pg_temp.has('r9') || ' ' || pg_temp.has('s3'), '2 nothing 12345670 2027-01-10', 'somebody else signs in on that row by now: their leader is asked again'); rollback to savepoint r9;
select is(pg_temp.agent_('r9'), 'true'); select is((select wait::text from public.licensed_answers where user_id = pg_temp.u('r9')) || ' ' || pg_temp.role('r9'), 'false agent/authenticated', 'made an agent first: nothing waits'); rollback to savepoint r9;
-- their leader says it's one person, then corrects the address: what they said still holds, for whoever has that inbox
create temp table m9 as select pg_temp.lk((pg_temp.row_('r9')).id, 'verah.right@example.com') r; update auth.users set email = 'verah.right@example.com' where id = pg_temp.u('r9');
select is((select concat_ws(' ', wait, person_id = pg_temp.p('70'), proven) from public.licensed_answers where user_id = pg_temp.u('r9')) || ' ' || pg_temp.has('r9'), 't t f nothing', 'their leader corrects the address: it waits for that one');
select ok(pg_temp.opened((select r ->> 'link' from m9))); select public.licensed_account((pg_temp.row_('r9')).id, pg_temp.u('r9'), (select r ->> 'link' from m9)); select pg_temp.home('r9'); select is(pg_temp.rows('Vera Handmade') || ' ' || pg_temp.has('r9'), '1 12345670 2027-01-10', 'opened there: one row'); rollback to savepoint r9;
select pg_temp.join_('s8', 'Vera Handmade', false, em => 'verah.right@example.com', pending => true, src => 'self'); create temp table n9 as select pg_temp.lk((pg_temp.row_('r9')).id, 'verah.right@example.com') r;
select is((select string_agg(concat_ws(' ', wait, person_id is not null), ', ' order by user_id = pg_temp.u('s8')) from public.licensed_answers where user_id in (pg_temp.u('r9'), pg_temp.u('s8'))), 'f f, t t', 'an account with that address has the portal now, and what their leader said goes along');
select is(public.licensed_confirm(pg_temp.u('r9')), '{}'::jsonb); select is(pg_temp.has('r9') || ' ' || pg_temp.place('r9') || ' ' || pg_temp.rows('Vera Handmade'), 'nothing no 2', 'whoever had the wrong address gets nothing of hers');
select ok(pg_temp.opened((select r ->> 'link' from n9))); select public.licensed_account((pg_temp.row_('s8')).id, pg_temp.u('s8'), (select r ->> 'link' from n9)); select pg_temp.home('s8'); select is(pg_temp.rows('Vera Handmade') || ' ' || pg_temp.has('s8'), '1 12345670 2027-01-10', 'and she has all of it'); rollback to savepoint r9;
-- what happened to one of the two rows after that
update public.team_people set out = 'left', out_at = now() + interval '1 minute' where id = (pg_temp.row_('r9')).id; select public.licensed_confirm(pg_temp.u('r9'), pg_temp.u('r9')); select pg_temp.home('r9'); select is(pg_temp.rows('Vera Handmade') || ' ' || coalesce((pg_temp.row_('r9')).npn, 'nothing'), '2 nothing', 'taken off the list while it waited: it stays two rows'); rollback to savepoint r9;
select pg_temp.join_('s9', 'Vera Handmade', true, '1', 'a1', null, '11', em => 'verah.agent@example.com', ph => '+12145550410'); select public.team_link_joined(pg_temp.u('s9'), pg_temp.t()), public.licensed_joined(pg_temp.u('s9')); update public.agent_team_members set joined_at = now() + interval '1 minute' where agent_id = pg_temp.u('s9');
delete from public.team_people where agent_id = pg_temp.u('s9'); update public.team_people set agent_id = pg_temp.u('s9') where id = pg_temp.p('70'); select public.licensed_confirm(pg_temp.u('r9'), pg_temp.u('r9')); select pg_temp.home('r9'); select is(pg_temp.rows('Vera Handmade') || ' ' || pg_temp.has('r9'), '2 nothing', 'an agent on that row by now: the same'); rollback to savepoint r9;
select pg_temp.join_('s8', 'Vera Handmade', false, '1', 'a1', null, '11', em => 'verah2@example.com', ph => '+12145550410'); select is(pg_temp.place('s8'), 'placed'); select is(pg_temp.same((pg_temp.row_('r9')).id, (pg_temp.row_('s8')).id), 'joined', 'their leader joins it with another portal, a confirmed one');
select is((select concat_ws(' ', wait, person_id is not null) from public.licensed_answers where user_id = pg_temp.u('r9')), 'f f', 'the account that lost its portal waits for nothing'); select is(public.licensed_confirm(pg_temp.u('r9'), pg_temp.u('r9')), '{}'::jsonb); select is(pg_temp.has('r9') || ' ' || pg_temp.place('r9'), 'nothing no'); rollback to savepoint r9;
-- their leader took them off the list: nothing they send brings them back, not as an agent either. A new invite does
delete from public.team_people where id = (pg_temp.row_('r9')).id; select is(pg_temp.place('r9') || ' ' || pg_temp.try(format('select public.licensed_answer(%L, true, ''page'')', pg_temp.u('r9'))) || ' ' || pg_temp.role('r9') || ' ' || pg_temp.rows('Vera Handmade'), 'no Your portal isn’t on this sign-in anymore. Ask your leader for a new invite. recruit/recruit 1', 'taken off the list: no request of their own brings them back');
select is(pg_temp.try(format('select public.licensed_answer(%L, false, ''page'')', pg_temp.u('r9'))) || ' ' || pg_temp.place('r9'), 'Your portal isn’t on this sign-in anymore. Ask your leader for a new invite. no'); select is(public.licensed_claim(pg_temp.u('r9'), false, pg_temp.t(), pg_temp.u('a1'), null, pg_temp.i('11'), null, null, '2026-10-30') ->> 'role', 'recruit'); select is(pg_temp.place('r9') || ' ' || pg_temp.rows('Vera Handmade'), 'placed 2', 'a new invite does'); rollback to savepoint r9;
-- a mistake in the email, and once more with the right one: two portals
select pg_temp.join_('s1', 'Tia Typo', false, '1', 'a1', null, '11', em => 'tia@exmaple.com', ph => '+12145550411', pending => true); select pg_temp.place('s1'); select pg_temp.join_('s2', 'Tia Typo', false, '1', 'a1', null, '11', em => 'tia@example.com', ph => '+12145550411', pending => true); select is(pg_temp.place('s2') || ' ' || pg_temp.rows('Tia Typo'), 'placed 2');
select is(pg_temp.same((pg_temp.row_('s1')).id, (pg_temp.row_('s2')).id), 'Neither of them has confirmed their email yet. Send the portal again to the right one. Once they open it, join the two here.', 'which one is hers? The inbox says it');
update public.team_path set opened_at = now() + interval '1 hour' where user_id = pg_temp.u('s1'); select public.licensed_confirm(pg_temp.u('s2'), pg_temp.u('s2')); select is(pg_temp.same((pg_temp.row_('s2')).id, (pg_temp.row_('s1')).id), 'joined', 'one inbox is theirs: now they can be joined');
select is(pg_temp.rows('Tia Typo') || ' ' || ((pg_temp.row_('s2')).id is not null) || ' ' || ((pg_temp.row_('s1')).id is null) || ' ' || (pg_temp.home('s1') ->> 'none'), '1 true true true', 'and the confirmed sign-in stays, also when the other was used later');
-- a half-made account with the address a leader types: it gets the portal, with a password nobody knows
select pg_temp.add('71', 'Peg Half', null, 'peg.old@example.com'); select pg_temp.join_('s5', 'Peg Half', false, em => 'peg.old@example.com', pending => true, src => 'self'); create temp table s5 as select pg_temp.lk(pg_temp.p('71')) r; select public.licensed_account(pg_temp.p('71'), pg_temp.u('s5'), (select r ->> 'link' from s5));
select pg_temp.join_('s6', 'Peg Half', false, em => 'peg.new@example.com', pending => true, src => 'self'); select is(pg_temp.lk(pg_temp.p('71'), 'peg.new@example.com') ->> 'user_id', pg_temp.u('s6')::text, 'not "somebody has that email"'); select is(pg_temp.pass('s6') || ' ' || public.recruit_has_pass(pg_temp.p('71')) || ' ' || ((pg_temp.row_('s5')).id is null), 'a new one, 0 signed in false true', 'only the emailed link opens it');
-- small ones: her application came later; the same day again; links the system makes
insert into public.team_applications (id, team_id, first_name, last_name, email, phone, state, licensed, status, stage, path, years, agent_id, source) values (pg_temp.i('71'), pg_temp.t(), 'Vera', 'Marks', 'p1278_r7@example.com', '+12145550407', 'TX', true, 'pending', 'new', 'licensed', 'new', pg_temp.u('r7'), 'Ohvara account'); select public.join_track(pg_temp.i('71')); select ok((select 'app' = any (brought) from public.team_people where application_id = pg_temp.i('71')), 'an agent asks to join us: that application came onto a row that was here');
insert into public.agency_sponsorships (team_id, product, agent_id, status, created_by) values (pg_temp.t(), 'dialer', null, 'active', pg_temp.u('a1')); select pg_temp.join_('s7', 'Sam Sameday', true, '1', 'a1', null, '11'); select public.team_link_joined(pg_temp.u('s7'), pg_temp.t()), public.licensed_joined(pg_temp.u('s7')); select public.licensed_not_yet(pg_temp.u('s7')); select is(pg_temp.agent_('s7', (select amount_cents from public.lead_spend_charges where agent_id = pg_temp.u('s7'))), 'true');
select is((select string_agg(c.status, ' ' order by c.status) from public.lead_spend_charges c where c.agent_id = pg_temp.u('s7')) || ' ' || (select status from public.dialer_subscriptions where agent_id = pg_temp.u('s7')), 'cancelled due active', 'an agent again the same day: that week is charged, the first one isn''t');
select count(public.recruit_link_new(pg_temp.p('71'), 'mail', null)) from generate_series(1, 12); select ok(pg_temp.lk(pg_temp.p('71')) ? 'link', 'links the system made don''t use up the leader''s'); select is(pg_temp.try(format('select public.recruit_link_new(%L, ''mail'', null)', pg_temp.p('71'))), 'That''s a lot of links for one day. Try again tomorrow.', 'and have their own limit');
rollback to savepoint r;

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
