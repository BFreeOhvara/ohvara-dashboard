-- p1300_start — pgTAP checks for the P1300 migration: the start works by itself. Every link opens a page, somebody licensed has the way to the first sale,
-- a leader hears when it's their turn (once), contracts tick themselves from what Eterna says, and nobody who was here before gets anything.
-- RUN: `npm run test:sql -- supabase/tests/p1300_start.sql` (PGlite, in memory). Never against live.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
grant usage on schema extensions to recruit;
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1300000-0000-4000-8000-00000000' || to_hex(ascii(left(k, 1))) || to_hex(ascii(right(k, 1))))::uuid $$;
create function pg_temp.p(k text) returns uuid language sql immutable as $$ select ('d1300000-0000-4000-8000-00000000' || to_hex(ascii(left(k, 1))) || to_hex(ascii(right(k, 1))))::uuid $$;
create function pg_temp.i(k text) returns uuid language sql immutable as $$ select ('e1300000-0000-4000-8000-00000000' || to_hex(ascii(left(k, 1))) || to_hex(ascii(right(k, 1))))::uuid $$;
create function pg_temp.t(k text default '1') returns uuid language sql immutable as $$ select ('c1300000-0000-4000-8000-0000000000' || lpad(k, 2, '0'))::uuid $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create function pg_temp.be(k text, r text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', r, 'session_id', pg_temp.u(k))::text, true), set_config('role', r, true); $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.as_(k text, q text) returns text language plpgsql as $$ declare r text; begin perform pg_temp.be(k); r := pg_temp.try(q); perform pg_temp.owner(); return r; end $$;
create function pg_temp.auth(k text, em text, meta text, usermeta text default '{}', pass text default null) returns void language sql security definer as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', em, coalesce(pass, 'their-own-' || k), now(), meta::jsonb, usermeta::jsonb, now(), now()) $$;
create function pg_temp.in_(k text) returns void language sql security definer as $$ insert into auth.sessions (id, user_id) values (pg_temp.u(k), pg_temp.u(k)) on conflict do nothing $$;
create function pg_temp.join_(k text, nm text, said boolean, team text default null, by_ text default null, link text default null, em text default null, ph text default null, pending boolean default false) returns void language plpgsql security definer as $$
declare e text := coalesce(em, 'p1300_' || k || '@example.com');
begin
  insert into public.pending_signups (email, role, source, asked, licensed, team_id, invited_by, link_id, proven) values (e, 'agent', 'invite', true, said, pg_temp.t(team), pg_temp.u(by_), pg_temp.i(link), not pending);
  perform pg_temp.auth(k, e, '{"provider":"email"}', json_build_object('full_name', nm)::text);
  update public.profiles set phone = coalesce(ph, '+1214555' || lpad((ascii(left(k, 1)) * 7 + ascii(right(k, 1)) * 131)::text, 4, '0')), email_confirm_pending = pending where id = pg_temp.u(k);
  perform pg_temp.in_(k);
  if said then perform public.agent_team_put(pg_temp.u(k), pg_temp.t(team), case when link is null then 'invite' else 'link' end, pg_temp.u(by_)); perform public.licensed_joined(pg_temp.u(k)); else perform public.licensed_place(pg_temp.u(k)); end if;
end $$;
create function pg_temp.agent(k text, nm text, team text default null, by_ text default null) returns void language plpgsql security definer as $$
begin
  insert into public.pending_signups (email, role) values ('p1300_' || k || '@example.com', 'agent');
  perform pg_temp.auth(k, 'p1300_' || k || '@example.com', '{"provider":"email"}', json_build_object('full_name', nm)::text); perform pg_temp.in_(k);
  if team is not null then perform public.agent_team_put(pg_temp.u(k), pg_temp.t(team), 'invite', pg_temp.u(by_)); end if;
end $$;
create function pg_temp.add(k text, nm text, ph text default null, em text default null, st text default 'studying', team text default '1') returns uuid language sql security definer as $$
  with x as (insert into public.team_people (id, team_id, name, phone, email, step, step_at, created_at) values (pg_temp.p(k), pg_temp.t(team), nm, ph, em, st, now() - interval '9 days', now() - interval '20 days') returning id) select id from x $$;
-- the website form, the way the server sends it
create function pg_temp.site(slug text, f text, l text, em text, ph text, lic boolean, scr boolean default true, pth text default null) returns jsonb language sql security definer as $$
  select public.leader_link_start(jsonb_build_object('slug', slug, 'first', f, 'last', l, 'email', lower(em), 'phone', '+1' || ph, 'state', 'TX', 'licensed', lic, 'years', 'new', 'path', coalesce(pth, case when lic then 'licensed' else 'getting_licensed' end)), scr) $$;
-- tapping a link, the way the server does it (recruit-path, enter)
create function pg_temp.open_(raw text, k text, terms text default null, here boolean default false) returns jsonb language plpgsql security definer as $$
declare x jsonb; id uuid; r jsonb;
begin
  x := public.recruit_link_use(raw); if x is null then return '{"state":"old"}'::jsonb; end if;
  id := coalesce((x ->> 'user_id')::uuid, public.recruit_unclaimed((x ->> 'person_id')::uuid));
  if id is null then
    id := pg_temp.u(k);
    insert into public.pending_signups (email, role) values (x ->> 'email', 'recruit') on conflict (email) do update set role = 'recruit';
    perform pg_temp.auth(k, x ->> 'email', '{"provider":"email"}', '{}', '');
  end if;
  perform public.licensed_account((x ->> 'person_id')::uuid, id, raw, case when here then id end);
  r := public.link_opened((x ->> 'person_id')::uuid, id, raw, terms);
  insert into auth.sessions (id, user_id) values (id, id) on conflict do nothing;
  return r;
end $$;
create function pg_temp.who(em text) returns uuid language sql security definer as $$ select person_id from public.team_path where email = em order by made_at desc limit 1 $$;
create function pg_temp.path_(pid uuid) returns public.team_path language sql security definer as $$ select * from public.team_path where person_id = pid $$;
create function pg_temp.row_(pid uuid) returns public.team_people language sql security definer as $$ select * from public.team_people where id = pid $$;
create function pg_temp.role(k text) returns text language sql security definer as $$ select p.role::text || '/' || u.role from public.profiles p join auth.users u on u.id = p.id where p.id = pg_temp.u(k) $$;
create function pg_temp.bells(k text, about text, ty text default '%') returns text language sql security definer as $$
  select coalesce(string_agg(n.type || ': ' || n.title || ' | ' || coalesce(n.detail, ''), ' // ' order by n.created_at, n.title), '') from public.notifications n where n.profile_id = pg_temp.u(k) and n.type like ty and concat_ws(' ', n.title, n.detail) like '%' || about || '%' $$;
create function pg_temp.said(pid uuid) returns text language sql security definer as $$ select string_agg(coalesce(by_name, '') || ': ' || text, ' // ' order by at, id) from public.team_people_log where person_id = pid $$;
create function pg_temp.turns(pid uuid) returns text language sql security definer as $$ select coalesce(string_agg(key || coalesce('=' || note, ''), ', ' order by public.path_turn_rank(key), key), '') from public.path_turns where person_id = pid and seen_at is null $$;
create function pg_temp.due() returns text language sql security definer as $$ select coalesce(string_agg((select name from public.team_people where id = (x ->> 'person_id')::uuid) || ' ' || (x ->> 'kind'), ', ' order by 1), '') from jsonb_array_elements(public.path_due_list()) x $$;
-- a recruit's own save, an agent's own save, a leader's change
create function pg_temp.rec(k text, c jsonb) returns jsonb language plpgsql as $$ declare r jsonb; begin perform pg_temp.in_(k); perform pg_temp.be(k, 'recruit'); r := public.recruit_save(c, 'America/Chicago'); perform pg_temp.owner(); return r; end $$;
create function pg_temp.home(k text) returns jsonb language plpgsql as $$ declare r jsonb; begin perform pg_temp.in_(k); perform pg_temp.be(k, 'recruit'); r := public.recruit_home('America/Chicago'); perform pg_temp.owner(); return r; end $$;
create function pg_temp.way(k text, c jsonb default null) returns jsonb language plpgsql as $$ declare r jsonb; begin perform pg_temp.be(k); r := case when c is null then public.my_way() else public.my_way_save(c, 'America/Chicago') end; perform pg_temp.owner(); return r; end $$;
create function pg_temp.lead(k text, pid uuid, c jsonb) returns void language plpgsql as $$ begin perform pg_temp.be(k); perform public.team_tracker_change(pid, c); perform pg_temp.owner(); end $$;
create function pg_temp.my(k text) returns jsonb language plpgsql as $$ declare r jsonb; begin perform pg_temp.be(k); r := public.my_turns(); perform pg_temp.owner(); return r; end $$;
create function pg_temp.carriers(pid uuid, c jsonb) returns void language sql security definer as $$ update public.team_people set carriers = (select jsonb_agg(jsonb_build_object('name', k, 'status', split_part(v, ' @', 1), 'at', nullif(split_part(v, ' @', 2), ''), 'src', 'eterna')) from jsonb_each_text(c) e(k, v)), eterna_seen = jsonb_build_object('contracting', now()) where id = pid $$;

set constraints all immediate;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.app_settings (id) values (1) on conflict do nothing;
update public.app_settings set self_signup_open = true, licensed_ask = 'all', delete_clears_all = true, start_at = now() - interval '1 day' where id = 1;
update public.agent_teams set active = false, is_test = false;
select pg_temp.agent('o1', 'Olive Keeperson'), pg_temp.agent('m1', 'Marcus Second'), pg_temp.agent('l1', 'Pia Plain'), pg_temp.agent('x1', 'Xena Stranger');
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, is_test) values
  (pg_temp.t('1'), 'Crew', pg_temp.u('o1'), pg_temp.u('o1'), 'house', 'active', true, false), (pg_temp.t('2'), 'Plain', pg_temp.u('l1'), pg_temp.u('l1'), 'house', 'active', true, false);
select public.agent_team_put(pg_temp.u('o1'), pg_temp.t('1'), 'leader', pg_temp.u('o1')), public.agent_team_put(pg_temp.u('m1'), pg_temp.t('1'), 'leader', pg_temp.u('o1')), public.agent_team_put(pg_temp.u('l1'), pg_temp.t('2'), 'leader', pg_temp.u('l1'));
update public.agent_team_members set role = 'leader' where agent_id in (pg_temp.u('o1'), pg_temp.u('m1'), pg_temp.u('l1'));
update public.profiles set phone = '+12145559001' where id = pg_temp.u('m1');
insert into public.door_teams (team_id, is_on) values (pg_temp.t('1'), true) on conflict (team_id) do update set is_on = true;
insert into public.team_tracker_settings (team_id, paths_on, own_updates) values (pg_temp.t('1'), true, true), (pg_temp.t('2'), true, true) on conflict (team_id) do update set paths_on = true, own_updates = true;
insert into public.leader_links (slug, team_id, leader_id, is_on) values ('marcus', pg_temp.t('1'), pg_temp.u('m1'), true), ('pia', pg_temp.t('2'), pg_temp.u('l1'), true);
insert into public.team_join_links (id, team_id, code, active, made_by) values (pg_temp.i('11'), pg_temp.t('1'), 'p1300-crew', true, pg_temp.u('o1'));

-- ── a. who may call what ─────────────────────────────────────────────────────────────────────────
select is((select string_agg(p.proname, ' ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
    and p.proname in ('my_way', 'my_way_save', 'my_turns', 'turn_seen', 'turn_answer', 'turn_who', 'team_need_rules', 'way_open', 'link_opened', 'link_own', 'link_page', 'leader_link_start', 'path_due_take', 'path_due_list', 'path_due_done', 'path_mail_ok', 'path_say', 'path_turns_sync', 'path_turns_now',
      'path_turns_tick', 'way_start', 'way_make', 'way_back', 'path_move', 'path_rules', 'path_confirm_words', 'way_person', 'path_turns_open', 'path_leader')),
  'my_turns my_way my_way_save team_need_rules turn_answer turn_seen turn_who', 'signed in: seven calls of these, each about themselves or a team they lead');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('my_way', 'my_way_save', 'my_turns', 'turn_seen', 'turn_answer', 'turn_who', 'team_need_rules', 'link_opened', 'leader_link_start', 'path_mail_ok') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('recruit', p.oid, 'execute'))), 'signed out, or a recruit: none of them');
select ok(has_function_privilege('recruit', 'public.recruit_home(text)', 'execute') and not has_function_privilege('authenticated', 'public.recruit_home(text)', 'execute'), 'only a recruit opens the recruit''s page, like before');
select ok(not has_table_privilege('authenticated', 'public.path_turns', 'select') and not has_table_privilege('anon', 'public.path_turns', 'select') and (select relrowsecurity from pg_class where oid = 'public.path_turns'::regclass), 'the open turns are read through the functions only');

-- ── b. every word Eterna has for a contract ──────────────────────────────────────────────────────
create function pg_temp.state(c jsonb, rl jsonb default '{}') returns text language sql as $$
  select public.contract_state((select jsonb_agg(jsonb_build_object('name', k, 'status', split_part(v, ' +', 1), 'signed', case when v like '% +%' then to_char(current_date - split_part(v, ' +', 2)::int, 'YYYY-MM-DD') end)) from jsonb_each_text(c) e(k, v)), rl, current_date) $$;
select is(public.contract_state('[]', '{}', current_date) || ' ' || pg_temp.state('{"Americo":"N/A"}') || ' ' || pg_temp.state('{"Americo":"Discarded"}'), 'hand hand hand', 'nothing read, or nothing that counts: a tick by hand is all there is');
select is(pg_temp.state('{"Americo":"Not Started"}'), 'soon', 'Not Started: Eterna has to send it first');
select is(pg_temp.state('{"Americo":"Sent to Producer","Ethos":"Completed"}'), 'sign', 'Sent to Producer: it waits for them');
select is(pg_temp.state('{"Americo":"Sent to Producer +2"}') || ' ' || pg_temp.state('{"Americo":"Sent to Producer +7"}'), 'signed sign', 'they said they signed it: believed for a week, until Eterna shows it');
select is(pg_temp.state('{"Americo":"Sent to Carrier"}') || ' ' || pg_temp.state('{"Americo":"Rejected"}') || ' ' || pg_temp.state('{"Americo":"Partial"}') || ' ' || pg_temp.state('{"Americo":"Completed","Ethos":"Not Started"}'), 'signed signed signed signed', 'with the carrier, a no, half or done: nothing left for them to sign');
select is(pg_temp.state('{"Americo":"Completed","Mutual of Omaha":"Partial","Ethos":"Completed","TransAmerica":"Sent to Producer"}'), 'met', 'enough carriers to sell: met, whatever else still waits');
select is(pg_temp.state('{"Americo":"Completed","Ethos":"Completed","TransAmerica":"Sent to Producer"}', '{"carriers_total":2}'), 'met', 'the leader''s own number counts');
select ok(public.contract_ready('[]', '{}') and public.contract_ready('[{"name":"Americo","status":"Completed"}]', '{}') and public.contract_ready('[{"name":"Mutual of Omaha","status":"Partial"}]', '{}') and not public.contract_ready('[{"name":"Americo","status":"Partial"}]', '{}')
   and not public.contract_ready('[{"name":"Americo","status":"Sent to Carrier"}]', '{}'), 'a carrier said yes: Partial only for Mutual of Omaha, and nothing read never holds anybody up');

-- ── c. a leader's link on the website ────────────────────────────────────────────────────────────
create temp table got (k text primary key, v jsonb); grant all on got to authenticated, recruit, service_role;
insert into got select 'c1', pg_temp.site('marcus', 'Nora', 'Newcomer', 'Nora.N@example.com', '2145550101', false);
select is((select v - 'raw' from got where k = 'c1'), '{"ok":true,"link":true,"first":"Marcus","page":"screen"}'::jsonb, 'not licensed: their page opens right there');
select is((select (w.email, w.way, w.unproven, w.page_due is not null, w.sent_at is null, w.auto_at is not null, w.made_by = pg_temp.u('m1'))::text from pg_temp.path_(pg_temp.who('nora.n@example.com')) w), '(nora.n@example.com,,t,t,t,t,t)', 'and it goes out by email too, by itself');
select is(pg_temp.bells('m1', 'Nora'), 'team_application: Nora Newcomer signed up with your link | TX, getting licensed. Now at Studying. They have their page. Nothing for you to do yet.', 'their leader hears it in one line, and that there''s nothing to do');
select is(pg_temp.bells('o1', 'Nora'), '', 'nobody else does');
insert into got select 'c2', pg_temp.site('marcus', 'Lena', 'Licensed', 'lena@example.com', '2145550102', true);
select is((select v ->> 'page' from got where k = 'c2') || ' ' || (select (w.way, w.licensed_at is not null, w.hello_at is not null)::text from pg_temp.path_(pg_temp.who('lena@example.com')) w), 'screen (new,t,t)', 'licensed: the same, and it''s the way to the first sale');
select is((select step from pg_temp.row_(pg_temp.who('lena@example.com'))) || '/' || (select step from pg_temp.row_(pg_temp.who('nora.n@example.com'))), 'contracting/studying', 'each starts where they stand');
insert into got select 'c3', pg_temp.site('marcus', 'Tim', 'Talker', 'tim@example.com', '2145550103', false, true, 'team');
select is((select v -> 'page' from got where k = 'c3'), null, 'somebody who leads a team talks first: no page by itself');
-- "Want to talk first?" on a leader's link: an application and a call, like today, and still that leader's
update public.agent_teams set name = 'Saint Imperial' where id = pg_temp.t('1');
select public.team_application_add('Tia', 'Talks', 'tia@example.com', '+12145550193', 'TX', false, 'new', null, '/join/marcus?utm=x', 'getting_licensed', '{"source":"facebook"}'), public.team_application_add('Tod', 'Talks', 'tod@example.com', '+12145550194', 'TX', false, 'new', null, '/join/nobody-here', 'getting_licensed', '{"source":"facebook"}');
select is((select string_agg(a.first_name || ' ' || (a.assigned_to is not distinct from pg_temp.u('m1')) || ' ' || (a.utm ->> 'source'), ', ' order by a.first_name) from public.team_applications a where a.last_name = 'Talks'), 'Tia true Marcus''s link, Tod false facebook', 'from Marcus''s link she''s his, from a link that isn''t one nobody''s');
select is((select distinct n.detail from public.notifications n where n.title = 'New applicant: Tia Talks' and n.profile_id = pg_temp.u('m1')), 'Tia Talks (TX, getting licensed) applied to join Saint Imperial with Marcus''s link. They want to talk first.', 'and it says so');
update public.agent_teams set name = 'Crew' where id = pg_temp.t('1'); delete from public.team_applications where last_name = 'Talks';
insert into got select 'c4', pg_temp.site('marcus', 'Mia', 'Many', 'mia@example.com', '2145550104', false, false);
select is((select v - 'ok' - 'link' - 'first' from got where k = 'c4'), '{"page":"mail"}'::jsonb, 'too many from one place: only by email');
-- somebody Marcus has on his list already, whom he knows more about than the form says
select pg_temp.add('p1', 'Kai Known', '+12145550105', null, 'contracting'), pg_temp.add('p2', 'Kim Listed', '+12145550106', 'kim@example.com', 'contracting');
update public.team_people set npn = '76543' || right(phone, 2) where id in (pg_temp.p('p1'), pg_temp.p('p2'));
insert into got select 'c5', pg_temp.site('marcus', 'Kai', 'Known', 'other@example.com', '2145550105', true);
select is((select v -> 'page' from got where k = 'c5')::text || (select count(*) from public.team_path where person_id = pg_temp.p('p1')), '"check"0', 'somebody on the list, with an email we don''t know: no page, their leader looks first');
select ok(pg_temp.bells('m1', 'Kai') like '%They typed an email we don’t have for them. Check that it’s them, then send their page.%', 'and the leader reads why');
insert into got select 'c6', pg_temp.site('marcus', 'Kim', 'Listed', 'kim@example.com', '2145550106', true);
select is((select v - 'ok' - 'link' - 'first' from got where k = 'c6'), '{"page":"mail"}'::jsonb, 'with the email we know: it goes there, and never opens on the screen');
insert into got select 'c7', pg_temp.site('marcus', 'Olive', 'Keeperson', 'p1300_o1@example.com', '2145550107', true);
select is((select v - 'ok' - 'link' - 'first' from got where k = 'c7'), '{"page":"account"}'::jsonb, 'an address that has an account here: they sign in');
insert into got select 'c8', pg_temp.site('marcus', 'Nora', 'Newcomer', 'nora.n@example.com', '2145550101', false);
select is((select v ->> 'page' from got where k = 'c8') || ' ' || (select count(*) from public.team_people where team_id = pg_temp.t() and name = 'Nora Newcomer') || ' ' || (select count(*) from public.team_path where email = 'nora.n@example.com'), 'mail 1 1', 'the form sent twice: still one person, one page, and the second time it only comes by email');
insert into got select 'c9', pg_temp.site('pia', 'Pat', 'Plainfield', 'pat@example.com', '2145550109', false);
select is((select v ->> 'page' from got where k = 'c9'), 'screen', 'a team without Eterna: the same');
select is(public.leader_link_apply('marcus', 'Old', 'Caller', 'oldcaller@example.com', '+12145550110', 'TX', false, 'new', null, 'getting_licensed', null) - 'ok' - 'link' - 'first', '{}'::jsonb, 'called the old way (until the new server function is there): an application, like before');
select is((select count(*) from public.team_path where email = 'oldcaller@example.com'), 0::bigint);

-- ── d. opening it ────────────────────────────────────────────────────────────────────────────────
select is(public.recruit_link_look((select v ->> 'raw' from got where k = 'c1')) ->> 'state', 'good', 'the link from the screen works');
select ok(public.recruit_link_look((select v ->> 'raw' from got where k = 'c2')) @> '{"state":"good","agent":true,"ask":true,"terms":true,"first":"Lena","team":"Crew"}', 'licensed: they pick a password and see the terms before the agent portal opens');
select is(pg_temp.open_((select v ->> 'raw' from got where k = 'c1'), 'n1'), '{}'::jsonb, 'Nora opens it');
select is(pg_temp.role('n1') || ' ' || (select email_confirm_pending::text from public.profiles where id = pg_temp.u('n1')) || ' ' || (select (licensed, how, own, proven)::text from public.licensed_answers where user_id = pg_temp.u('n1')), 'recruit/recruit true (f,link,t,f)', 'a recruit, whose email nobody has confirmed yet');
select ok(public.recruit_link_use((select v ->> 'raw' from got where k = 'c1')) is null, 'that link worked once');
select pg_temp.be('m1'); select public.team_need_rules('{"discord":"https://discord.gg/abc123","whatsapp":"https://chat.whatsapp.com/abc","course_login":"Marcus texts it to you"}'); select pg_temp.owner();
select is(pg_temp.home('n1') -> 'rules' -> 'need', '{"course_login":"Marcus texts it to you"}'::jsonb, 'until they confirm it, the private links aren''t sent');
select is(pg_temp.home('n1') -> 'rules' -> 'held', '["discord","whatsapp"]'::jsonb, 'it only says they''re there');
select is((select string_agg(k || '=' || left(v::text, 60), ' ') from jsonb_each(pg_temp.home('n1') -> 'me') e(k, v) where k like 'leader%'), 'leader="Marcus Second" leader_phone=null', 'nor their leader''s number, only the name');
select is(pg_temp.try($$select pg_temp.rec('n1', '{"ask":"discord"}')$$), 'It''s here already. Confirm your email and it shows.', 'asking for one of them says so, and nobody rings');
select pg_temp.owner();
-- what Eterna's readings may use to know somebody: a number, an email or a phone typed on a public page isn't proof
create function pg_temp.known(k uuid) returns text language sql security definer as $$ select concat_ws(' ', z ->> 'npn', case when (z ->> 'typed')::boolean then 'typed' else 'sure' end, coalesce(z ->> 'email', 'no email'), coalesce(z ->> 'phone', 'no phone')) from jsonb_array_elements(public.door_ctx(pg_temp.t(), 'contracting', '2026-12-31') -> 'people') z where z ->> 'id' = k::text $$;
update public.team_people set npn = '21119999' where id = pg_temp.who('nora.n@example.com');
select is(pg_temp.known(pg_temp.who('nora.n@example.com')), '21119999 typed no email no phone', 'she typed another agent''s number: nothing of theirs can land on her page');
-- the mail with their page: tapping it shows the address is theirs
select is(pg_temp.due() ~ 'Nora Newcomer page', true, 'the page is still due by email');
create temp table mail (k text primary key, v jsonb); grant all on mail to authenticated, recruit, service_role;
insert into mail select 'nora', public.path_due_take(pg_temp.who('nora.n@example.com'), 'page');
select ok((select v @> '{"mail":"page","email":"nora.n@example.com","name":"Nora Newcomer"}' and v -> 'me' @> '{"auto":true,"team":"Crew","leader":"Marcus","sign_in":"nora.n@example.com"}' and length(v ->> 'link') = 64 from mail where k = 'nora'), 'what the email needs: the team, the leader, the link and the address they sign in with');
select ok(public.path_due_take(pg_temp.who('nora.n@example.com'), 'page') is null, 'only once');
select public.path_due_done(pg_temp.who('nora.n@example.com'), 'page', true);
select ok((select sent_at is not null and mail_at is not null and mails ? 'page' and page_due is null from pg_temp.path_(pg_temp.who('nora.n@example.com'))), 'sent, and it counts as that day''s email');
select is(public.link_own((select v ->> 'link' from mail where k = 'nora'), pg_temp.u('n1')), 'prove', 'she''s signed in already: the link still has to be tapped once');
select is(public.link_own((select v ->> 'link' from mail where k = 'nora'), pg_temp.u('x1')), null, 'for anybody else it''s somebody else''s');
select is(pg_temp.open_((select v ->> 'link' from mail where k = 'nora'), 'n1'), '{}'::jsonb, 'tapped');
select is((select email_confirm_pending::text from public.profiles where id = pg_temp.u('n1')) || ' ' || (select unproven::text from pg_temp.path_(pg_temp.who('nora.n@example.com'))) || ' ' || (select proven::text from public.licensed_answers where user_id = pg_temp.u('n1')), 'false false true', 'the address is hers');
select is(pg_temp.home('n1') -> 'rules' -> 'need', '{"course_login":"Marcus texts it to you","discord":"https://discord.gg/abc123","whatsapp":"https://chat.whatsapp.com/abc"}'::jsonb, 'and everything shows');
select is(pg_temp.home('n1') -> 'me' ->> 'leader_phone', '+12145559001', 'the leader''s number too');
select is(pg_temp.known(pg_temp.who('nora.n@example.com')), '21119999 sure nora.n@example.com +12145550101', 'and Eterna''s readings know her by it');
update public.team_people set done = done || '{"npn_issued":{"at":"2026-12-31T10:00:00Z","by":"Nora (their page)"}}' where id = pg_temp.who('nora.n@example.com');
select is(pg_temp.known(pg_temp.who('nora.n@example.com')), '21119999 typed nora.n@example.com +12145550101', 'a number she typed herself stays only typed, with an email she did confirm');
select is((select string_agg(x ->> 'typed', ' ') from public.team_people p, lateral (select jsonb_build_object('typed', public.path_typed(p)) x) z where p.id = pg_temp.who('nora.n@example.com')), 'npn', 'and nothing else about her is in doubt');
update public.team_people set done = jsonb_set(done, '{npn_issued,by}', '"Marcus Second"') where id = pg_temp.who('nora.n@example.com');
select is(pg_temp.known(pg_temp.who('nora.n@example.com')), '21119999 sure nora.n@example.com +12145550101', 'her leader says it''s true: then it is hers');
update public.team_people set npn = null, done = done - 'npn_issued' where id = pg_temp.who('nora.n@example.com');
select is(public.link_own((select v ->> 'link' from mail where k = 'nora'), pg_temp.u('n1')), 'in', 'the used link just goes to her page');
-- licensed, from the screen
select is(pg_temp.open_((select v ->> 'raw' from got where k = 'c2'), 'n2', '2026-10-30'), '{"agent":true,"ask":true}'::jsonb, 'Lena opens hers, and still picks a password');
select is(pg_temp.role('n2') || ' ' || (select (terms_version, terms_accepted_at is not null, email_confirm_pending, full_name, phone)::text from public.profiles where id = pg_temp.u('n2')), 'agent/authenticated (2026-10-30,t,t,"Lena Licensed",+12145550102)', 'an agent, with the terms, and the email still to confirm');
select is((select (role, how, added_by = pg_temp.u('m1'))::text from public.agent_team_members where agent_id = pg_temp.u('n2') and team_id = pg_temp.t()), '(member,link,t)', 'on the team');
select is((select count(*) from public.team_people where team_id = pg_temp.t() and name = 'Lena Licensed'), 1::bigint, 'one line');
select is(pg_temp.bells('m1', 'Lena'), 'team_application: Lena Licensed signed up with your link | TX, licensed. Now at Contracting. They have their page. Nothing for you to do yet.', 'and her leader heard one thing about her, not three');
select is(pg_temp.turns(pg_temp.who('lena@example.com')), '', 'nothing waits for the leader yet: she has to give her info first');
select is((select v ->> 'mail' || ' ' || (v -> 'me' ->> 'pass') || ' ' || (v -> 'me' ->> 'team') from (select public.path_due_take(pg_temp.who('lena@example.com'), 'page') v) x), 'agent false Crew', 'her page email opens her account');
-- Kim, whom Marcus knew already: only by email, and then everything she had is there
insert into mail select 'kim', public.path_due_take(pg_temp.p('p2'), 'page');
select is((select v ->> 'mail' from mail where k = 'kim') || ' ' || pg_temp.open_((select v ->> 'link' from mail where k = 'kim'), 'n3', '2026-10-30')::text, 'agent {"ask": true, "agent": true}', 'Kim opens the mailed one');
select is((select (p.agent_id = pg_temp.u('n3'), p.npn)::text from pg_temp.row_(pg_temp.p('p2')) p) || ' ' || (select email_confirm_pending::text from public.profiles where id = pg_temp.u('n3')), '(t,7654306) false', 'she''s on the line he had, with its license number, and the email is shown to be hers');
select is(pg_temp.try($$select public.way_open(pg_temp.p('p1'), pg_temp.u('n3'))$$), 'ok', 'no page there: nothing happens');
select is((select agent_id from pg_temp.row_(pg_temp.p('p1'))), null);

-- ── e. an invite, and the team's own link ────────────────────────────────────────────────────────
select pg_temp.join_('e1', 'Ivy Invited', true, '1', 'm1');
select ok((select w.way = 'new' and w.user_id = pg_temp.u('e1') and w.page_due is not null and w.auto_at is not null and not w.unproven from pg_temp.path_((select person_id from public.team_path where user_id = pg_temp.u('e1'))) w), 'an emailed invite, licensed: the way is made when they join, and the page goes out');
select is(pg_temp.bells('m1', 'Ivy', 'team_%'), 'team_new: Ivy Invited joined your team | They said they’re licensed. They have their page. Nothing for you to do yet.', 'the leader hears one line');
select pg_temp.join_('e2', 'Noah Notyet', false, '1', 'm1');
select ok((select w.way is null and w.page_due is not null and w.auto_at is not null from public.team_path w where w.user_id = pg_temp.u('e2')), 'not yet licensed: the recruit''s page, and it goes out too');
select ok(pg_temp.bells('m1', 'Noah') like '%Not licensed yet. They have their page, at Studying. Nothing for you to do yet.', 'the same one line: ' || pg_temp.bells('m1', 'Noah'));
select pg_temp.join_('e3', 'Tia Teamlink', true, '1', 'o1', '11', pending => true);
select ok((select w.way = 'new' and w.page_due is null and w.auto_at is not null from public.team_path w where w.user_id = pg_temp.u('e3')), 'the team''s own link: nobody has shown the email is theirs, so only Confirm your email goes out');
-- her page asks her to, with a button that sends it again
select is((select concat_ws(' ', v -> 'me' ->> 'held', v -> 'me' ->> 'sign_in') from (select pg_temp.way('e3') v) x), 'true p1300_e3@example.com', 'it says so, and where the link went');
select is((select v -> 'me' ->> 'held' from (select pg_temp.way('e1') v) x), 'false', 'not to somebody who confirmed it');
select is(public.path_confirm_words(pg_temp.u('e3')), '{"page":true,"team":"Crew","licensed":true}'::jsonb, 'and that one says where the page is');
select pg_temp.join_('e4', 'Nia Notproven', false, '1', 'o1', '11', pending => true);
select is(public.path_confirm_words(pg_temp.u('e4')), '{"page":true,"team":"Crew","licensed":false}'::jsonb);
select is(public.path_confirm_words(pg_temp.u('x1')), null, 'nobody with a page: the words it had');
select pg_temp.join_('e5', 'Pru Plain', true, '2', 'l1');
select ok((select w.way = 'new' from public.team_path w where w.user_id = pg_temp.u('e5')), 'a team without Eterna: the same');

-- ── f. somebody licensed: their way, on their Overview ───────────────────────────────────────────
-- Ivy, by invite. Nothing she told us already is asked again, and looking at it never writes
create temp table before_ as select (select md5(string_agg(x::text, '' order by person_id)) from public.team_path x) a, (select md5(string_agg(x::text, '' order by id)) from public.team_people x) b;
select ok(pg_temp.way('e1') @> '{"on":true,"start":true,"me":{"way":"new","path":"licensed","leader":"Marcus Second","sign_in":"p1300_e1@example.com"}}', 'Ivy''s Overview has her steps');
select ok(not pg_temp.way('e1') ? 'group' and not pg_temp.way('e1') ? 'news', 'without the recruits'' board and news');
select is((select (a = (select md5(string_agg(x::text, '' order by person_id)) from public.team_path x), b = (select md5(string_agg(x::text, '' order by id)) from public.team_people x))::text from before_), '(t,t)', 'looking changes nothing');
select ok(not pg_temp.way('e1', '{"start":true}') ? 'start', 'opened');
select ok((select w.opened_at is not null and w.tz = 'America/Chicago' and w.tz_known from public.team_path w where w.user_id = pg_temp.u('e1')), 'and it knows her clock');
create function pg_temp.pid(k text) returns uuid language sql security definer as $$ select person_id from public.team_path where user_id = pg_temp.u(k) $$;
select is(pg_temp.turns(pg_temp.pid('e1')), '', 'her info isn''t in yet, so nothing waits for Marcus');
select pg_temp.way('e1', '{"info":{"npn":"12345678"}}');
select is((select (p.npn, p.step)::text from pg_temp.row_(pg_temp.pid('e1')) p) || ' ' || (select npn from public.profiles where id = pg_temp.u('e1')), '(12345678,contracting) 12345678', 'her license number: here and on her account');
select pg_temp.way('e1', '{"states":["TX","OK"]}');
select is((select array_to_string(states, ',') from pg_temp.row_(pg_temp.pid('e1'))) || ' ' || (select string_agg(state, ',' order by state) from public.agent_licenses where profile_id = pg_temp.u('e1')), 'OK,TX OK,TX', 'her states, in both places');
select is(pg_temp.try($$select pg_temp.way('e1', '{"states":["Texas"]}')$$), 'Pick your states'); select pg_temp.owner();
select pg_temp.way('e1', '{"before":{"had":false}}');
select is(pg_temp.try($$select pg_temp.way('e1', '{"licensed":false}')$$), 'Change that in Settings, or ask your leader'); select pg_temp.owner();
select is(pg_temp.try($$select pg_temp.way('e1', '{}')$$), 'Nothing to change'); select pg_temp.owner();
select is(pg_temp.try($$select pg_temp.way('e1', '{"agree":true}')$$), 'Add your email first', 'her info can''t be shared with a hole in it, and it names the first one'); select pg_temp.owner();
select pg_temp.way('e1', '{"info":{"state":"Texas","email":"ivy.insurance@example.com","phone":"2145559999"},"agree":true,"words":"I agree"}');
select ok((select w.agreed_at is not null and w.mail_ask ->> 'email' = 'ivy.insurance@example.com' and w.mail_ask ? 'due' and w.mail_ok is null from public.team_path w where w.user_id = pg_temp.u('e1')), 'shared. Her insurance email isn''t the one she signs in with, so it gets a link to confirm it');
-- now it's Marcus's turn, and he hears it once
select is(pg_temp.turns(pg_temp.pid('e1')), 'vtr', 'her info and number are in: VTR''s form is his');
select is(pg_temp.bells('m1', 'Ivy', 'leader_turn'), 'leader_turn: Fill out VTR’s form for Ivy | It’s your turn. VTR needs it 7 days before training.', 'he hears it at once');
select is(pg_temp.bells('o1', 'Ivy', 'leader_turn'), '', 'only the leader who invited her');
select pg_temp.way('e1', '{"info":{"street":"1 Main St","city":"Dallas","zip":"75201"}}');
select is((select count(*) from public.notifications where profile_id = pg_temp.u('m1') and type = 'leader_turn' and title like '%Ivy%'), 1::bigint, 'saving something else doesn''t ring again');
select pg_temp.way('e1', '{"done":"eo"}');
select is(pg_temp.turns(pg_temp.pid('e1')), 'vtr', 'her contracts wait until what comes first is done');
select pg_temp.way('e1', '{"done":"aml"}');
select is(pg_temp.turns(pg_temp.pid('e1')), 'eterna, vtr', 'then they''re his too, whether she joined Discord yet or not: carriers take weeks');
select pg_temp.way('e1', '{"done":"groups"}');
select is(pg_temp.turns(pg_temp.pid('e1')), 'eterna, vtr', 'joining changes nothing for him');
select is((select string_agg(title || ' | ' || coalesce(detail, ''), ' // ' order by title) from public.notifications where profile_id = pg_temp.u('m1') and type = 'leader_turn' and title like '%Ivy%'), 'Fill out VTR’s form for Ivy | It’s your turn. VTR needs it 7 days before training. // Start Ivy’s carrier contracts | It’s your turn. They can’t go on without it.', 'one alert for each, each once');
select ok(pg_temp.way('e1') -> 'me' -> 'turns' ?& array['eterna', 'vtr'] and pg_temp.way('e1') -> 'me' ->> 'turn_who' = 'Marcus' and (pg_temp.way('e1') -> 'me' -> 'turns' -> 'eterna' ->> 'since') is not null, 'she sees who has it, and since when');
select is(pg_temp.try($$select pg_temp.way('e1', '{"remind":"eterna"}')$$), 'Give them two days first', 'no reminder on the first day'); select pg_temp.owner();
update public.path_turns set since = now() - interval '3 days' where person_id = pg_temp.pid('e1');
select pg_temp.way('e1', '{"remind":"eterna"}');
select ok(pg_temp.bells('m1', 'Ivy reminded you', 'leader_turn') like 'leader_turn: Start Ivy’s carrier contracts | Ivy reminded you. It’s been waiting since %', 'after two days, one tap: ' || pg_temp.bells('m1', 'Ivy reminded you', 'leader_turn'));
select is(pg_temp.try($$select pg_temp.way('e1', '{"remind":"eterna"}')$$), 'Give them two days first', 'and not again the same day'); select pg_temp.owner();
select is(pg_temp.try($$select pg_temp.way('e1', '{"remind":"cleared"}')$$), 'That one is done already'); select pg_temp.owner();
-- an answer nobody filled in yet
select pg_temp.way('e1', '{"ask":"training_time"}');
select ok(pg_temp.turns(pg_temp.pid('e1')) like 'need:training_time, %' and pg_temp.bells('m1', 'asks for', 'leader_turn') = 'leader_turn: Ivy asks for the training time | ', '"Ask Marcus" asks him: ' || pg_temp.bells('m1', 'asks for', 'leader_turn'));
select pg_temp.way('e1', '{"ask":"training_time"}');
select is((select count(*) from public.notifications where profile_id = pg_temp.u('m1') and title like 'Ivy asks for%'), 1::bigint, 'twice: still one alert');
select is(pg_temp.try($$select pg_temp.way('e1', '{"ask":"nonsense"}')$$), 'That isn''t on the list'); select pg_temp.owner();
select pg_temp.way('e1', '{"ask":["training_time","training_link"]}');
select is((select string_agg(x.key, ' ' order by x.key) from public.path_turns x where x.person_id = pg_temp.pid('e1') and x.key like 'need:%'), 'need:training_link need:training_time', 'one tap asks for both of a step''s links');
select is((select count(*) from public.notifications where profile_id = pg_temp.u('m1') and type = 'leader_turn' and title like '%training%'), 2::bigint, 'and rings once for the new one');
delete from public.path_turns where person_id = pg_temp.pid('e1') and key = 'need:training_link';
select pg_temp.be('o1'); select public.team_need_rules('{"training_time":"9 AM Eastern"}'); select pg_temp.owner();
select is(pg_temp.turns(pg_temp.pid('e1')), 'eterna, vtr', 'filled in, by either leader: the question is gone');
select is(pg_temp.way('e1') -> 'rules' -> 'need' ->> 'training_time', '9 AM Eastern', 'and the answer is on her step');
-- "I'm stuck"
select pg_temp.way('e1', '{"stuck":"I can''t find the email from Eterna"}');
select is(pg_temp.bells('m1', 'is stuck', 'leader_turn'), 'leader_turn: Ivy is stuck: I can''t find the email from Eterna | They’re waiting on your answer.', 'right away, with what it''s about');
select is((select count(*) from public.notifications where profile_id in (pg_temp.u('m1'), pg_temp.u('o1')) and type = 'tracker_stuck'), 0::bigint, 'and not a second time as something else');
select is(pg_temp.way('e1') -> 'me' -> 'turns' -> 'stuck' ->> 'note', 'I can''t find the email from Eterna', 'her own page still shows what she asked');
-- she taps "I'm stuck" and says why a minute later: the same thing, with more words
create function pg_temp.back(pid uuid, i interval) returns void language sql security definer as $$ update public.team_people set blocker = blocker || jsonb_build_object('at', (blocker ->> 'at')::timestamptz - i) where id = pid; $$;
select pg_temp.back(pg_temp.pid('e1'), '10 minutes');
create temp table rung as select count(*) n from public.notifications where profile_id = pg_temp.u('m1') and title like 'Ivy is stuck%';
select pg_temp.way('e1', '{"stuck":"I can''t find the email from Eterna. I looked in spam"}');
select is((select count(*) from public.notifications where profile_id = pg_temp.u('m1') and title like 'Ivy is stuck%') - (select n from rung), 0::bigint, 'more words a few minutes later don''t ring again');
select is(pg_temp.way('e1') -> 'me' -> 'turns' -> 'stuck' ->> 'note', 'I can''t find the email from Eterna. I looked in spam', 'but he reads the newest');
select pg_temp.back(pg_temp.pid('e1'), '2 hours'); update public.notifications set dedupe_key = null where title like 'Ivy is stuck%'; update rung set n = (select count(*) from public.notifications where profile_id = pg_temp.u('m1') and title like 'Ivy is stuck%');
select pg_temp.way('e1', '{"stuck":"I can''t find the email from Eterna"}');
select is((select count(*) from public.notifications where profile_id = pg_temp.u('m1') and title like 'Ivy is stuck%') - (select n from rung), 1::bigint, 'hours later it does');
select pg_temp.be('m1');
select is(pg_temp.try($$select public.turn_answer(pg_temp.pid('e1'), 'stuck', 'The password is hunter2')$$), 'Don’t put a password here. Call or text it to them.');
select ok((select r -> 'turns' -> 0 from jsonb_array_elements(public.my_turns() -> 'rows') r where r ->> 'name' = 'Ivy Invited') @> '{"key":"stuck","note":"I can''t find the email from Eterna"}', 'it''s on top of Marcus''s list');
select public.turn_answer(pg_temp.pid('e1'), 'stuck', 'Look in spam for Eterna, I just sent it again');
select pg_temp.owner();
select ok(pg_temp.way('e1') -> 'me' -> 'answer' @> '{"text":"Look in spam for Eterna, I just sent it again","by":"Marcus","about":"stuck"}' and (select blocker is null from pg_temp.row_(pg_temp.pid('e1'))), 'his answer is on her page, and nothing''s in the way anymore');
select is(pg_temp.bells('e1', 'answered you'), 'my_step: Marcus answered you | Look in spam for Eterna, I just sent it again', 'she hears it');
select pg_temp.way('e1', '{"answer":"seen"}');
select is(pg_temp.way('e1') -> 'me' -> 'answer', 'null'::jsonb, 'gone when she taps Got it');
-- the insurance email
insert into mail select 'ivy', public.path_due_take(pg_temp.pid('e1'), 'mail');
select ok((select v @> '{"mail":"confirm","email":"ivy.insurance@example.com"}' and v -> 'me' @> '{"sign_in":"p1300_e1@example.com","eterna":true}' from mail where k = 'ivy'), 'the link goes to the address she typed');
select is(public.path_mail_ok('nonsense'), '{"ok":false}'::jsonb); select is(public.path_mail_ok((select v ->> 'link' from mail where k = 'ivy')), '{"ok":true,"email":"ivy.insurance@example.com"}'::jsonb, 'tapped: it''s hers');
select is(public.path_mail_ok((select v ->> 'link' from mail where k = 'ivy')), '{"ok":true,"email":"ivy.insurance@example.com"}'::jsonb, 'twice is fine');
select is((select x -> 'mails' from jsonb_array_elements(public.door_ctx(pg_temp.t(), 'contracting', 'run-1') -> 'people') x where x ->> 'id' = pg_temp.pid('e1')::text), '["ivy.insurance@example.com"]'::jsonb, 'and a row from Eterna with that email finds her');
select ok('ivy.insurance@example.com' = any (public.team_people_emails(pg_temp.row_(pg_temp.pid('e1')))), 'Eterna''s list finds her by it now');
select ok(pg_temp.way('e1') -> 'me' @> '{"mail_ok":"ivy.insurance@example.com","mail_wait":null,"sign_in":"p1300_e1@example.com"}', 'she signs in the way she did');
select is(pg_temp.try($$select pg_temp.way('e1', '{"mail_again":true}')$$), 'That email is confirmed already'); select pg_temp.owner();

-- ── g. the leader's side ─────────────────────────────────────────────────────────────────────────
create function pg_temp.mine(k text) returns text language sql as $$ select coalesce(string_agg((r ->> 'name') || ':' || (select string_agg(t ->> 'key', '+') from jsonb_array_elements(r -> 'turns') t) || case when (r ->> 'mine')::boolean then '' else ' (' || (r ->> 'who') || ')' end, ', ' order by r ->> 'name'), '') from jsonb_array_elements(pg_temp.my(k) -> 'rows') r $$;
select is(pg_temp.mine('m1'), 'Ivy Invited:eterna+vtr', 'Marcus sees what waits for him, one line for one person');
select is(pg_temp.mine('o1'), 'Ivy Invited:eterna+vtr (Marcus)', 'the other leader sees it too, and who has it');
select is(pg_temp.mine('l1'), '', 'another team''s leader doesn''t');
select is(pg_temp.my('e1'), '{"on":false}'::jsonb, 'somebody who leads nobody has no such list');
select is(pg_temp.as_('e1', $$select public.turn_answer(pg_temp.pid('e1'), 'stuck', 'hi')$$) || ' | ' || pg_temp.as_('e1', $$select public.turn_seen(pg_temp.pid('e1'), 'vtr')$$) || ' | ' || pg_temp.as_('e1', $$select public.team_need_rules('{"discord":"https://evil.example"}')$$) || ' | ' || pg_temp.as_('e1', $$select public.turn_who(pg_temp.pid('e1'), true)$$),
  'Team Leaders only | Team Leaders only | Team Leaders only | Team Leaders only', 'nor can they answer for a leader');
select is(pg_temp.as_('l1', $$select public.turn_answer(pg_temp.pid('e1'), 'vtr', 'hi')$$), 'That person is gone', 'another team''s leader can''t either');
select is(pg_temp.as_('m1', $$select public.team_need_rules('{"discord":"http://plain.example/abc"}')$$) || ' | ' || pg_temp.as_('m1', $$select public.team_need_rules('{"course_login":"The password is abc"}')$$) || ' | ' || pg_temp.as_('m1', $$select public.team_need_rules('{"whatever":"x"}')$$), 'A link starts with https:// | Only who gives them the login. Never the login itself. | ok', 'the boxes: a link is https, and nobody types a login into them');
select pg_temp.lead('m1', pg_temp.pid('e1'), '{"done":"eterna"}');
select is(pg_temp.turns(pg_temp.pid('e1')), 'vtr', 'he taps Done: one less');
select pg_temp.lead('m1', pg_temp.pid('e1'), '{"done":"vtr"}');
select is(pg_temp.mine('m1'), '', 'and the line is gone');
select ok(not pg_temp.way('e1') -> 'me' -> 'turns' ?| array['eterna', 'vtr'], 'her page knows');
-- what Eterna says: she signs, a carrier says no
select pg_temp.carriers(pg_temp.pid('e1'), '{"Americo":"Sent to Producer @2026-12-30","Mutual of Omaha":"Not Started","Ethos":"Sent to Carrier @2026-12-30"}');
select ok(pg_temp.way('e1') -> 'me' -> 'carriers' @> '[{"name":"Americo","status":"Sent to Producer","at":"2026-12-30"}]' and (pg_temp.way('e1') -> 'me' ->> 'read_at') is not null, 'her contracts, in Eterna''s words, and when they were read');
select is(pg_temp.way('e1') -> 'me' -> 'has_carriers', 'true'::jsonb);
select is((select step from pg_temp.row_(pg_temp.pid('e1'))), 'contracting', 'one waits for her: she''s at Contracting');
select is(pg_temp.try($$select pg_temp.way('e1', '{"signed":{"name":"Ethos","on":true}}')$$), 'That contract isn''t waiting for you'); select pg_temp.owner();
select pg_temp.way('e1', '{"signed":{"name":"Americo","on":true}}');
select ok((select p.carriers @> jsonb_build_array(jsonb_build_object('name', 'Americo', 'status', 'Sent to Producer', 'signed', to_char(now() at time zone 'America/Chicago', 'YYYY-MM-DD'), 'src', 'eterna')) from pg_temp.row_(pg_temp.pid('e1')) p), '"I signed it" stands next to Eterna''s word, not in its place');
select is((select step from pg_temp.row_(pg_temp.pid('e1'))), 'academy', 'nothing left to sign: the list moves her to the Academy by itself');
select ok(pg_temp.said(pg_temp.pid('e1')) like '%Ohvara: %Contracting → Academy%Moved by itself: nothing is left for them to sign%', 'and the history says why: ' || right(pg_temp.said(pg_temp.pid('e1')), 220));
select pg_temp.way('e1', '{"signed":{"name":"Americo","on":false}}');
select ok((select p.step = 'academy' and not p.carriers @> '[{"name":"Americo","status":"Sent to Producer"}]' or exists (select 1 from jsonb_array_elements(p.carriers) x where x ->> 'name' = 'Americo' and not x ? 'signed') from pg_temp.row_(pg_temp.pid('e1')) p), 'taken back: it waits for her again. The list only goes forward by itself');
-- an admin takes back what Eterna sent: so does the step up it brought
select public.path_unmove(pg_temp.pid('e1'), now() + interval '1 minute');
select is((select step from pg_temp.row_(pg_temp.pid('e1'))), 'academy', 'what moved before that update stays');
select public.path_unmove(pg_temp.pid('e1'), now() - interval '1 minute');
select is((select step || ' ' || (step_dates ? 'academy')::text from pg_temp.row_(pg_temp.pid('e1'))), 'contracting false', 'back at Contracting, as if it never happened');
select pg_temp.way('e1', '{"signed":{"name":"Americo","on":true}}'); select public.path_unmove(pg_temp.pid('e1'), now() - interval '1 minute');
select is((select step from pg_temp.row_(pg_temp.pid('e1'))), 'academy', 'the next time it''s true she moves again, and while it''s true she stays');
select pg_temp.way('e1', '{"signed":{"name":"Americo","on":false}}');
select pg_temp.carriers(pg_temp.pid('e1'), '{"Americo":"Rejected @2026-12-31","Mutual of Omaha":"Completed @2026-12-31","Ethos":"Sent to Carrier @2026-12-30"}');
select is(pg_temp.turns(pg_temp.pid('e1')), 'no:Americo', 'a carrier''s no is the leader''s');
select is(pg_temp.bells('m1', 'Americo said no'), 'leader_turn: Americo said no to Ivy | Decide what’s next for them.', 'who hears it at once');
select ok(not pg_temp.way('e1') -> 'me' -> 'turns' ? 'no:Americo', 'her own page says it on the carrier''s line, not as something she waits for');
select pg_temp.be('m1'); select public.turn_seen(pg_temp.pid('e1'), 'no:Americo'); select pg_temp.owner();
select is(pg_temp.mine('m1'), '', 'Got it');
update public.team_people set updated_at = now() where id = pg_temp.pid('e1');
select is(pg_temp.mine('m1') || (select count(*) from public.notifications where profile_id = pg_temp.u('m1') and title like 'Americo said no%'), '1', 'and the next reading doesn''t bring it back');
-- nobody leads her anymore
select is(public.path_leader(pg_temp.pid('e1')), pg_temp.u('m1'), 'Marcus has her');
update public.agent_team_members set role = 'member' where agent_id = pg_temp.u('m1');
select is(public.path_leader(pg_temp.pid('e1')), pg_temp.u('o1'), 'he doesn''t lead anymore: the team''s own leader has her');
select ok(pg_temp.way('e1') -> 'me' ->> 'leader' = 'Olive Keeperson' and pg_temp.way('e1') -> 'me' ->> 'turn_who' = 'Olive', 'and her page says who');
update public.profiles set is_active = false where id = pg_temp.u('o1');
insert into public.pending_signups (email, role) values ('p1300_z1@example.com', 'agent'); select pg_temp.auth('z1', 'p1300_z1@example.com', '{"provider":"email"}', '{"full_name":"Bea Owner"}'); update public.profiles set role = 'admin', created_at = '2020-01-01' where id = pg_temp.u('z1');
select is(public.path_leader(pg_temp.pid('e1')), pg_temp.u('z1'), 'nobody leads the team: the owner gets it');
update public.agent_team_members set role = 'leader' where agent_id = pg_temp.u('m1'); update public.profiles set is_active = true where id = pg_temp.u('o1');

-- ── h. the list moves by itself, and a leader's word stays ───────────────────────────────────────
-- (everything here happens in one moment, so what was ticked before is put an hour back)
update public.team_people set done = (select jsonb_object_agg(k, v || jsonb_build_object('at', now() - interval '1 hour')) from jsonb_each(done) e(k, v)), step_dates = (select jsonb_object_agg(k, now() - interval '1 hour') from jsonb_each(step_dates) e(k, v)), step_at = now() - interval '1 hour' where id = pg_temp.pid('e1');
select pg_temp.lead('m1', pg_temp.pid('e1'), '{"step":"contracting"}');
select is((select step from pg_temp.row_(pg_temp.pid('e1'))), 'contracting', 'Marcus puts her back');
select pg_temp.way('e1', '{"info":{"zip":"75202"}}');
update public.team_people set updated_at = now() where id = pg_temp.pid('e1');
select is((select step from pg_temp.row_(pg_temp.pid('e1'))), 'contracting', 'and she stays there: nothing new happened since');
select pg_temp.carriers(pg_temp.pid('e1'), jsonb_build_object('Mutual of Omaha', 'Completed @2026-12-31', 'Ethos', 'Completed @' || to_char((now() at time zone 'America/Chicago')::date + 1, 'YYYY-MM-DD')));
select is((select step from pg_temp.row_(pg_temp.pid('e1'))), 'academy', 'a later day brings something new: on she goes');
-- a recruit, from the license number to contracting
select pg_temp.rec('n1', '{"info":{"npn":"87654321"}}');
select is((select step from pg_temp.row_(pg_temp.pid('n1'))), 'studying', 'still studying: a number alone doesn''t skip the test');
select pg_temp.lead('m1', pg_temp.pid('n1'), '{"step":"passed"}');
select is((select step from pg_temp.row_(pg_temp.pid('n1'))), 'contracting', 'passed, with the number in: on to contracting');

-- ── i. a contract waits for their signature ──────────────────────────────────────────────────────
-- Lena opened from the screen and hasn't confirmed her email: nothing private, and no emails, until she does
select ok((select count(*) from jsonb_array_elements(public.my_path_mail_list(now() + interval '3 days')) x where x ->> 'person_id' = pg_temp.pid('n2')::text) = 0, 'an address nobody confirmed gets no reminders');
update public.profiles set email_confirm_pending = false where id = pg_temp.u('n2'); update public.team_path set page_due = null, sent_at = now(), mail_at = now() - interval '1 day' where user_id = pg_temp.u('n2');
select pg_temp.way('n2', '{"start":true}');
select ok((select not unproven from public.team_path where user_id = pg_temp.u('n2')), 'confirmed the usual way: the address is hers here too');
select pg_temp.carriers(pg_temp.pid('n2'), '{"Americo":"Sent to Producer @2026-12-20","TransAmerica":"Sent to Producer @2026-12-22","Ethos":"Not Started"}');
update public.team_path set auto_at = now() - interval '1 day' where user_id = pg_temp.u('n2');
select is(pg_temp.turns(pg_temp.pid('n2')), '', 'she hears it first, by email: her leader not yet');
select is((select (x -> pg_temp.pid('n2')::text) - 'past_carriers' from (select public.team_own_data(w.team_id) -> 'extra' x from public.team_path w where w.user_id = pg_temp.u('n2')) z), '{"flow":true,"way":"new","path":"licensed"}'::jsonb, 'the questions know she''s new here: no third word about a contract');
create function pg_temp.mailme(k text, at_ timestamptz default now()) returns jsonb language sql security definer as $$ select x from jsonb_array_elements(public.my_path_mail_list(at_)) x where x ->> 'person_id' = pg_temp.pid(k)::text $$;
-- 10 AM her time, whatever time this test runs
create function pg_temp.ten() returns timestamptz language sql as $$ select ((now() at time zone 'America/Chicago')::date + time '10:00') at time zone 'America/Chicago' $$;
select ok(pg_temp.mailme('n2', pg_temp.ten()) -> 'me' @> '{"agent":true,"flow":true,"way":null}' or pg_temp.mailme('n2', pg_temp.ten()) -> 'me' @> '{"agent":true,"flow":true}', 'she''s on the list for that day''s one email, as an agent');
select ok(pg_temp.mailme('n2', pg_temp.ten()) -> 'me' -> 'carriers' @> '[{"name":"Americo","status":"Sent to Producer","at":"2026-12-20"}]', 'with her contracts in it');
update public.team_path set mails = mails || jsonb_build_object('sign:2026-12-24', now() - interval '6 days', 'sign:2026-12-27', now() - interval '3 days') where user_id = pg_temp.u('n2');
select is(pg_temp.turns(pg_temp.pid('n2')), 'sign=Americo and TransAmerica', 'two emails didn''t help: now it''s her leader''s, all of them in one line');
select is(pg_temp.bells('m1', 'Lena still', 'leader_turn'), 'leader_turn: Lena still hasn’t signed Americo and TransAmerica | Bring them to Eterna’s contracting call.', 'who hears it once');
select pg_temp.way('n2', '{"signed":{"name":"Americo","on":true}}');
select is(pg_temp.turns(pg_temp.pid('n2')) || (select count(*) from public.notifications where profile_id = pg_temp.u('m1') and title like 'Lena still%'), 'sign=TransAmerica1', 'she signed one: the line gets shorter, and nobody rings again');
select pg_temp.way('n2', '{"signed":{"name":"TransAmerica","on":true}}');
select is(pg_temp.turns(pg_temp.pid('n2')), '', 'both: done');
-- the leader's one email a day
select is(public.path_turns_tick(pg_temp.ten() + interval '1 day'), 0, 'nothing open: no email to a leader');
select pg_temp.rec('e2', '{"stuck":"My course login doesn''t work"}');
select pg_temp.way('n2', '{"ask":"practice"}');
select is(pg_temp.mine('m1'), 'Lena Licensed:need:practice, Noah Notyet:stuck', 'two people wait for Marcus');
select is(public.path_turns_tick(now() + interval '1 hour'), 0, 'he heard it an hour ago: no email yet');
select is(public.path_turns_tick((pg_temp.ten() - interval '3 hours') + interval '1 day'), 0, 'nor at 7 in the morning');
select is(public.path_turns_tick(pg_temp.ten() + interval '1 day'), 1, 'still open the next morning: one email about both');
select is((select string_agg(e.subject || ' | ' || replace(e.body, E'\n', ' / ') || ' | ' || e.link, ' ## ') from public.notification_emails e where e.type = 'leader_turn'),
  '2 people are waiting for you | Noah is stuck: My course login doesn''t work. / Lena asks for how to book practice calls. / From Ohvara, because they’re on your team. | /agent/team?tab=agents', 'to him only, with the most urgent on top');
select is(public.path_turns_tick(pg_temp.ten() + interval '1 day 2 hours') + public.path_turns_tick(pg_temp.ten() + interval '2 days'), 0, 'and never about the same thing again');
update public.profiles set notification_prefs = '{"email":{"leader_turn":false}}' where id = pg_temp.u('m1');
select pg_temp.way('n2', '{"stuck":"One more thing"}');
select is(public.path_turns_tick(pg_temp.ten() + interval '3 days'), 0, 'switched off in his Settings: none');
update public.profiles set notification_prefs = '{}' where id = pg_temp.u('m1');
select pg_temp.be('m1'); select public.turn_answer(pg_temp.pid('n2'), 'stuck'), public.turn_answer(pg_temp.pid('n2'), 'need:practice', 'Text me two times that work'), public.turn_answer(pg_temp.pid('e2'), 'stuck', 'Nora''s right, I''ll call you tonight'); select pg_temp.owner();
select is(pg_temp.mine('m1'), '', 'all answered');
select is(pg_temp.home('e2') -> 'me' -> 'answer' ->> 'text', 'Nora''s right, I''ll call you tonight', 'a recruit sees the answer too');
select ok(pg_temp.said(pg_temp.pid('n2')) like '%Marcus Second: Sorted it out: Lena is stuck: One more thing%', 'sorted out without words: that''s in the history');

-- ── j. people from before hear nothing ───────────────────────────────────────────────────────────
select pg_temp.add('j1', 'Gus Before', '+12145550201', 'gus@example.com', 'contracting'), pg_temp.add('j2', 'Hal Before', '+12145550202', 'hal@example.com', 'studying');
insert into public.team_path (person_id, team_id, token, email, made_by, sent_at, opened_at, user_id, done, info, agreed_at, tz_known) select pg_temp.p('j1'), pg_temp.t(), repeat('b', 64), 'gus@example.com', pg_temp.u('m1'), now() - interval '20 days', now() - interval '19 days', null,
  '{"eo":{"at":"2026-12-01"},"aml":{"at":"2026-12-01"},"groups":{"at":"2026-12-01"},"info":{"at":"2026-12-01"},"new_email":{"at":"2026-12-01"},"profile":{"at":"2026-12-01"}}', '{"npn":"5551234"}', now() - interval '18 days', true;
update public.team_people set npn = '5551234', carriers = '[{"name":"Americo","status":"Sent to Producer","at":"2026-11-02","src":"eterna"},{"name":"Ethos","status":"Rejected","at":"2026-11-02","src":"eterna"}]' where id = pg_temp.p('j1');
select is(pg_temp.bells('m1', 'Gus') || pg_temp.bells('o1', 'Gus'), '', 'what waited before this went live rings at nobody');
select is(pg_temp.due() ~ 'Gus|Hal', false, 'and nothing goes to them');
select is(coalesce(pg_temp.turns(pg_temp.p('j1')), ''), '', 'their contracts are Eterna''s, and an old no isn''t news');
update public.team_people set carriers = jsonb_build_array(jsonb_build_object('name', 'Ethos', 'status', 'Rejected', 'at', to_char((now() at time zone 'America/Chicago')::date, 'YYYY-MM-DD'), 'src', 'eterna')) where id = pg_temp.p('j1');
select is(pg_temp.bells('m1', 'Gus'), 'leader_turn: Ethos said no to Gus | Decide what’s next for them.', 'a no that comes in from now on is');
select is((select (auto_at is null, page_due is null)::text from pg_temp.path_(pg_temp.p('j1'))), '(t,t)', 'none of that puts him in the new emails');
select is(pg_temp.mailme('n2', pg_temp.ten()) is not null, true); select is((select count(*) from jsonb_array_elements(public.my_path_mail_list(pg_temp.ten())) x where x ->> 'person_id' = pg_temp.p('j1')::text and (x -> 'me' ->> 'flow')::boolean), 0::bigint, 'his reminders are the ones he had');
-- their leader sends the page: from then on they're in
select pg_temp.be('m1'); select public.team_path_make(pg_temp.p('j2'), 'hal@example.com', false); select pg_temp.owner();
select ok((select auto_at is not null from pg_temp.path_(pg_temp.p('j2'))), 'a page their leader makes now is a new one');
-- put at Contracting by hand, no number yet: they came with a license, so nobody tells them about the course
select pg_temp.add('j3', 'Ida Byhand', '+12145550203', 'ida@example.com', 'contracting');
select pg_temp.be('m1'); select public.team_path_make(pg_temp.p('j3'), 'ida@example.com', false); select pg_temp.owner();
select is(public.my_path_me(pg_temp.p('j3')) ->> 'path' || coalesce(public.my_path_me(pg_temp.p('j2')) ->> 'path', ', none'), 'licensed, none', 'at Contracting = licensed, on their page and in the email');
select is((select string_agg(coalesce(public.team_paths_json(pg_temp.t('1')) -> pg_temp.p(k)::text ->> 'path', 'none'), ', ' order by k) from unnest(array['j2', 'j3']) k), 'none, licensed', 'and on the leader''s');
update public.team_people set dates = '{"course_start":"2026-11-01"}' where id = pg_temp.p('j3'); select is(public.my_path_me(pg_temp.p('j3')) ->> 'path', null, 'somebody who took the course here keeps that page');

-- ── l. a team without Eterna ─────────────────────────────────────────────────────────────────────
select pg_temp.way('e5', '{"start":true}');
select is(pg_temp.way('e5') -> 'rules' -> 'eterna', 'false'::jsonb, 'Pru''s page knows her team has no Eterna');
select ok(not pg_temp.way('e1') -> 'rules' ? 'eterna', 'Ivy''s says nothing: hers has');
select is((select string_agg(r.k, ' ' order by r.i) from public.team_steps_rows(pg_temp.row_(pg_temp.pid('e5'))) r), 'info new_email npn_issued eo aml profile before groups eterna contracts states mocks', 'her steps: no VTR form');
select is((select string_agg(r.k, ' ' order by r.i) from public.team_steps_rows((select x from public.team_people x where id = pg_temp.pid('e5'))) r where r.k in ('vtr', 'prework', 'expectations', 'carrier_proof', 'academy_exam', 'crm', 'upline', 'orientation', 'state_proof', 'recordings', 'sign_off')), null, 'nothing that only exists with Eterna');
select pg_temp.way('e5', '{"info":{"npn":"5550001","state":"Texas","email":"pru@example.com","phone":"2145550001","street":"1 Elm","city":"Waco","zip":"76701"},"agree":true,"words":"ok"}');
select is(public.path_due_take(pg_temp.pid('e5'), 'mail') -> 'me' -> 'eterna', 'false'::jsonb, 'the link for her insurance email doesn''t say Eterna either');
select pg_temp.way('e5', '{"before":{"had":false}}'), pg_temp.way('e5', '{"done":"eo"}'), pg_temp.way('e5', '{"done":"aml"}'), pg_temp.way('e5', '{"done":"groups"}');
select is(pg_temp.turns(pg_temp.pid('e5')), 'eterna', 'her contracts are still her leader''s to start');
select pg_temp.lead('l1', pg_temp.pid('e5'), '{"done":"eterna"}');
update public.team_people set carriers = '[{"name":"Americo","status":"Sent to Producer","at":"2026-12-30","src":"leader"}]' where id = pg_temp.pid('e5');
select pg_temp.way('e5', '{"signed":{"name":"Americo","on":true}}');
select ok((select p.carriers @> '[{"name":"Americo","status":"Sent to Carrier","src":"self"}]' and p.carriers -> 0 ? 'was' from pg_temp.row_(pg_temp.pid('e5')) p), 'nobody else would ever say it: what she taps is the word');
select pg_temp.way('e5', '{"signed":{"name":"Americo","on":false}}');
select ok((select p.carriers @> '[{"name":"Americo","status":"Sent to Producer","src":"leader"}]' and not p.carriers -> 0 ? 'was' from pg_temp.row_(pg_temp.pid('e5')) p), 'and back');
-- somebody on that team without a page: the leader's own list, without them too. Pausing the bot takes nobody's steps away.
select pg_temp.add('l2', 'Una Plain', null, null, 'contracting', '2');
select is((select string_agg(r.words, ' | ' order by r.i) from public.team_steps_rows(pg_temp.row_(pg_temp.p('l2'))) r), 'Start their carrier contracts | Roleplay: 3 to 5 short a day, 2 recordings reviewed | Get your states | Pass 8 mock calls (80+ on 1 to 7, 70+ on 8) | Final sign-off', 'nothing they''d need Eterna for');
update public.door_teams set is_on = false, last = '{"contracting":"2026-12-30T12:00:00Z"}' where team_id = pg_temp.t('1'); select ok(public.path_eterna(pg_temp.t('1')) and not public.path_eterna(pg_temp.t('2')), 'the bot is paused: the team still has Eterna');
update public.door_teams set is_on = true, last = '{}' where team_id = pg_temp.t('1');

-- ── m. somebody who only looks ───────────────────────────────────────────────────────────────────
select is((select string_agg(x, ' | ') from (values (pg_temp.try($$select public.ghost_guard()$$))) v(x)), 'ok', 'a normal account saves');

-- ── n. "Is this them?" ───────────────────────────────────────────────────────────────────────────
-- Ray is on Marcus's list with a license number and contracts. Somebody signs up with the team's link, with his name and cell, and another email
select pg_temp.add('r1', 'Ray Rowe', '+12145550301', 'ray@example.com', 'contracting');
update public.team_people set npn = '9990001', handler = pg_temp.u('m1'), email = null where id = pg_temp.p('r1'); select pg_temp.carriers(pg_temp.p('r1'), '{"Americo":"Sent to Carrier @2026-12-01"}');
select pg_temp.join_('r1', 'Ray Rowe', true, '1', 'o1', '11', em => 'notray@example.com', ph => '+12145550301', pending => true);
select is((select agent_id from pg_temp.row_(pg_temp.p('r1'))), pg_temp.u('r1'), 'the list puts him on that line (same name, same cell)');
select is(pg_temp.way('r1'), '{"on":true,"confirm":"mail","email":"notray@example.com","who":"Marcus"}'::jsonb, 'but it knows more than he typed: first his email');
select is(pg_temp.turns(pg_temp.p('r1')), '', 'nobody is asked before that');
update public.profiles set email_confirm_pending = false where id = pg_temp.u('r1'); update public.licensed_answers set proven = true where user_id = pg_temp.u('r1');
select is(pg_temp.way('r1'), '{"on":true,"confirm":"leader","email":"notray@example.com","who":"Marcus"}'::jsonb, 'his email is his, and it''s not the one on that line: then his leader''s word');
select is(pg_temp.bells('m1', 'Ray?', 'leader_turn'), 'leader_turn: Is this Ray? They signed up with notray@example.com | They’re on your list, with another email or none. Their steps open once you say it’s them.', 'who gets asked');
select is(pg_temp.try($$select pg_temp.way('r1', '{"info":{"city":"Dallas"}}')$$), 'Open this page again', 'nothing can be saved on it meanwhile'); select pg_temp.owner();
select pg_temp.be('m1'); select public.turn_who(pg_temp.p('r1'), true); select pg_temp.owner();
select ok(pg_temp.way('r1') @> '{"on":true,"start":true,"me":{"way":"new","npn":"9990001"}}', 'Yes: his steps open, with everything that was there');
select is(pg_temp.bells('r1', 'Your steps are open'), 'my_step: Your steps are open | Marcus said it’s you. See what’s next.', 'and he hears it');
select is(pg_temp.as_('m1', $$select public.turn_who(pg_temp.p('r1'), false)$$), 'That one is answered already');
-- somebody else with that name and cell
select pg_temp.add('r2', 'Roy Rest', '+12145550302', null, 'contracting'); update public.team_people set npn = '9990002', handler = pg_temp.u('m1') where id = pg_temp.p('r2');
select pg_temp.join_('r2', 'Roy Rest', true, '1', 'o1', '11', em => 'notroy@example.com', ph => '+12145550302', pending => true);
update public.profiles set email_confirm_pending = false where id = pg_temp.u('r2'); update public.licensed_answers set proven = true where user_id = pg_temp.u('r2');
select is(pg_temp.turns(pg_temp.p('r2')), 'who=notroy@example.com');
select pg_temp.be('m1'); select public.turn_who(pg_temp.p('r2'), false); select pg_temp.owner();
select is((select agent_id from pg_temp.row_(pg_temp.p('r2'))), null, 'No: the line is free again');
select is((select count(*) from public.team_people where agent_id = pg_temp.u('r2') and id <> pg_temp.p('r2') and npn is null), 1::bigint, 'and the account has one of its own, with nothing of Roy''s');
select ok(pg_temp.way('r2') @> '{"on":true,"make":true}', 'whose steps can open');
select is((select string_agg(person_id::text, ',') from public.path_turns where person_id = pg_temp.p('r2')), null, 'nobody is asked again');

-- ── o. the first sale ────────────────────────────────────────────────────────────────────────────
select ok(not public.path_sold(pg_temp.pid('r1')), 'Ray hasn''t sold');
insert into public.deals (id, agent_id, status, first, last, ap, carrier, created_at) values (gen_random_uuid(), pg_temp.u('r1'), 'waiting', 'Otto', 'Oakley', 900, 'Americo', now());
select ok(public.path_sold(pg_temp.p('r1')), 'his first deal is in');
select is(pg_temp.way('r1'), '{"on":false}'::jsonb, 'his steps are gone from Overview by themselves');
select is(pg_temp.try($$select pg_temp.way('r1', '{"info":{"city":"Dallas"}}')$$), 'This is closed now. Open the page again.'); select pg_temp.owner();
select is(public.way_make(pg_temp.u('r1')), false); select is(pg_temp.way('r1'), '{"on":false}'::jsonb, 'and they never come back');
-- somebody who leads the team, or whom we know nothing about, never sees them
select is(pg_temp.way('m1'), '{"on":false}'::jsonb, 'a leader doesn''t');
select pg_temp.agent('s1', 'Sam Silent', '1', 'm1'); select public.team_people_sync(pg_temp.t('1'));
select is(pg_temp.way('s1'), '{"on":false}'::jsonb, 'an agent we know nothing about doesn''t');
update public.profiles set npn = '4440001' where id = pg_temp.u('s1');
select is(pg_temp.way('s1'), '{"on":true,"make":true}'::jsonb, 'with a license number on the account: they can');
select is(pg_temp.way('s1', '{"start":true}') -> 'me' ->> 'npn', '4440001', 'and it isn''t asked again');
select is(pg_temp.way('x1'), '{"on":false}'::jsonb, 'somebody on no team doesn''t');

-- ── p. a recruit who becomes an agent, and back ──────────────────────────────────────────────────
update public.team_people set npn = '3330001', step = 'signoff', done = done || '{"cleared":{"at":"2026-12-30"},"eterna":{"at":"2026-12-30"}}' where id = pg_temp.pid('e2');
select is(pg_temp.turns(pg_temp.pid('e2')), 'agent', 'cleared for calls: making him an agent is what''s next, and it''s the leader''s');
select is(pg_temp.bells('m1', 'Make Noah'), 'leader_turn: Make Noah an agent | It’s your turn. They can’t go on without it.');
select ok(public.recruit_to_agent(pg_temp.pid('e2'), pg_temp.u('m1')) @> '{"ok":true}', 'Marcus does');
select is((select way from public.team_path where user_id = pg_temp.u('e2')) || ' ' || pg_temp.role('e2'), 'after agent/authenticated', 'his steps come along, to the first sale');
select is(pg_temp.turns(pg_temp.pid('e2')) ~ 'agent|cleared', false, 'and nothing about it waits anymore: ' || pg_temp.turns(pg_temp.pid('e2')));
select ok(pg_temp.way('e2') @> '{"on":true,"me":{"way":"after"}}', 'they''re on his Overview');
select ok(public.recruit_from_agent(pg_temp.pid('e2'), pg_temp.u('m1')) @> '{"ok":true}', 'a mistake, undone');
select is(coalesce((select way from public.team_path where user_id = pg_temp.u('e2')), '-') || ' ' || pg_temp.role('e2'), '- recruit/recruit', 'his own page again');
select is(pg_temp.home('e2') -> 'me' ->> 'step', 'signoff', 'where he was');
-- somebody who said she's licensed, and isn't: in her Settings, in the first days
select pg_temp.join_('q1', 'Quinn Quick', true, '1', 'm1');
select is((select w.way || ' ' || p.step from public.team_path w join public.team_people p on p.id = w.person_id where w.user_id = pg_temp.u('q1')), 'new contracting');
select ok(public.licensed_not_yet(pg_temp.u('q1')) @> '{"at":"placed"}', 'Not licensed yet');
select is((select coalesce(w.way, '-') || ' ' || p.step || ' ' || (w.licensed_at is null)::text from public.team_path w join public.team_people p on p.id = w.person_id where w.user_id = pg_temp.u('q1')) || ' ' || pg_temp.role('q1'), '- studying true recruit/recruit', 'the same line and page, now with the course');
select is((select count(*) from public.team_people where team_id = pg_temp.t() and name = 'Quinn Quick'), 1::bigint);
select ok(pg_temp.bells('m1', 'Quinn Quick isn’t licensed yet') like '%They have their page, at Studying. Nothing for you to do yet.', 'and her leader knows');
-- a leader makes somebody licensed a recruit
select pg_temp.join_('q2', 'Quade Quiet', true, '1', 'm1');
select ok(public.recruit_from_agent(pg_temp.pid('q2'), pg_temp.u('m1')) @> '{"ok":true}', 'Marcus says he isn''t licensed');
select is((select coalesce(w.way, '-') || ' ' || p.step || ' ' || (w.licensed_at is null)::text from public.team_path w join public.team_people p on p.id = w.person_id where w.user_id = pg_temp.u('q2')) || ' ' || pg_temp.role('q2'), '- studying true recruit/recruit', 'the recruit''s page, with the course');

-- ── q. two lines become one, and somebody leaves ─────────────────────────────────────────────────
select pg_temp.add('v1', 'Vic Twice', '+12145550401', null, 'contracting');
select pg_temp.join_('v1', 'Victor Twice', true, '1', 'm1', ph => '+12145550402');
select pg_temp.way('v1', '{"start":true}'); select pg_temp.way('v1', '{"stuck":"Help me"}');
select isnt(pg_temp.pid('v1'), pg_temp.p('v1'), 'two lines');
select public.team_people_merge(pg_temp.pid('v1'), pg_temp.p('v1'), true);
select is((select count(*) from public.path_turns t where t.key = 'stuck' and t.person_id = pg_temp.pid('v1')), 1::bigint, 'one line, and what waited still waits, once');
select is((select count(*) from public.notifications where profile_id = pg_temp.u('m1') and title like 'Vic% is stuck%'), 1::bigint, 'nobody rings twice for it');
select pg_temp.way('v1', '{"unstuck":true}');
select ok((select blocker is null from pg_temp.row_(pg_temp.pid('v1'))) and not exists (select 1 from public.path_turns t where t.key = 'stuck' and t.person_id = pg_temp.pid('v1') and t.seen_at is null), 'solved it alone: gone on both pages');
update public.team_people set blocker = '{"at":"2026-12-30","by":"Marcus Second","note":"Waiting on his old agency"}' where id = pg_temp.pid('v1'); select pg_temp.way('v1', '{"unstuck":true}');
select is((select blocker ->> 'note' from pg_temp.row_(pg_temp.pid('v1'))), 'Waiting on his old agency', 'what a leader wrote down stays the leader''s');
update public.team_people set out = 'left', out_at = now() where id = pg_temp.pid('v1');
select is((select count(*) from public.path_turns t where t.person_id = pg_temp.pid('v1')), 0::bigint, 'off the list: nothing waits');
select is(pg_temp.way('v1'), '{"on":false}'::jsonb);

-- ── r. when a page can't go out, and who may stop it ─────────────────────────────────────────────
select pg_temp.join_('w1', 'Wes Waiting', false, '1', 'm1');
select public.path_due_take(pg_temp.pid('w1'), 'page'); select public.path_due_done(pg_temp.pid('w1'), 'page', false);
select ok((select page_due between now() + interval '14 minutes' and now() + interval '16 minutes' and sent_at is null from public.team_path where user_id = pg_temp.u('w1')), 'it didn''t go out: again in a quarter of an hour');
update public.team_path set page_due = now(), auto_at = now() - interval '2 days' where user_id = pg_temp.u('w1');
select public.path_due_take(pg_temp.pid('w1'), 'page'); select public.path_due_done(pg_temp.pid('w1'), 'page', false);
select ok((select page_due is null from public.team_path where user_id = pg_temp.u('w1')), 'for a day. After that their leader sees it was never sent');
update public.team_path set page_due = now(), reminders = false where user_id = pg_temp.u('w1');
select is(public.path_due_take(pg_temp.pid('w1'), 'page'), null, 'somebody who stopped the emails gets none');
-- an admin sees every turn on our team's page, but it's not theirs unless nobody leads
update public.agent_teams set is_test = false where id = pg_temp.t('1');
select ok((select bool_and(not (r ->> 'mine')::boolean) from jsonb_array_elements(pg_temp.my('z1') -> 'rows') r) is not false, 'the owner looks along, and nothing rings there');
-- ── s. small things on both sides ────────────────────────────────────────────────────────────────
select is(pg_temp.my('m1') -> 'eterna', 'true'::jsonb, 'the leader''s list knows whether Eterna is there');
select is(pg_temp.my('l1') -> 'eterna', 'false'::jsonb, 'and that it isn''t: no button leads there');
-- what somebody said themselves when they signed up isn't asked of their leader again
select pg_temp.join_('u7', 'Sena Sure', true, '1', 'm1');
create function pg_temp.on_list(team text, pid uuid) returns jsonb language sql security definer as $$ select x from jsonb_array_elements(public.team_people_json(pg_temp.t(team))) x where x ->> 'id' = pid::text $$;
select is(pg_temp.on_list('1', pg_temp.pid('u7')) -> 'guess', 'false'::jsonb, 'nobody has to confirm where Sena is');
select is((select auto_at is not null from pg_temp.path_(pg_temp.pid('u7'))), true);
update public.team_path set auto_at = null where person_id = pg_temp.pid('u7');
select is(pg_temp.on_list('1', pg_temp.pid('u7')) -> 'guess', 'true'::jsonb, 'somebody from before is asked about, like today');
update public.team_path set auto_at = now() where person_id = pg_temp.pid('u7');
-- a page that was sent and never opened counts from that day; an agent who never had one of their own doesn't
update public.team_path set sent_at = now() - interval '4 days', opened_at = null where person_id = pg_temp.pid('u7');
select ok((public.team_own_reach(pg_temp.row_(pg_temp.pid('u7'))) ->> 'sent_at')::timestamptz = now() - interval '4 days', 'their leader hears it from the day it went out');
update public.team_path set way = null where person_id = pg_temp.pid('u7');
select is(public.team_own_reach(pg_temp.row_(pg_temp.pid('u7'))) -> 'sent_at', 'null'::jsonb, 'an agent without the way has the whole portal: nothing to open');
update public.team_path set way = 'new', opened_at = now() where person_id = pg_temp.pid('u7');
-- the forms bot signed them up for orientation: one message with the day and the time
select public.path_oriented(pg_temp.pid('u7'), '2027-01-04T14:00');
select is(pg_temp.way('u7') -> 'me' -> 'answer' ->> 'text', 'It starts Monday, Jan 4 at 2:00 PM, your time. Come all four days, Monday to Thursday.', 'on top of her page');
select is(pg_temp.bells('u7', 'orientation'), 'my_step: You’re signed up for orientation | It starts Monday, Jan 4 at 2:00 PM, your time. Come all four days, Monday to Thursday.', 'and once in her bell');
select pg_temp.way('u7', '{"answer":"seen"}');
update public.team_path set answer = '{"text":"Use the blue button","by":"Marcus","about":"stuck"}' where person_id = pg_temp.pid('u7');
select public.path_oriented(pg_temp.pid('u7'), '2027-01-11T14:00'), public.path_oriented(pg_temp.pid('u7'), 'soon'), public.path_oriented(pg_temp.pid('u7'), null);
select is(pg_temp.way('u7') -> 'me' -> 'answer' ->> 'text', 'Use the blue button', 'what Marcus wrote stays until she read it');
-- and through the bot's own answer
insert into public.form_jobs (id, team_id, person_id, form, v, answers, hash, status, practice) values ('f1300000-0000-4000-8000-000000000001', pg_temp.t(), pg_temp.pid('u7'), 'orientation', 1, '{}', 'x', 'sending', false);
update public.team_path set answer = null where person_id = pg_temp.pid('u7');
select public.forms_done('f1300000-0000-4000-8000-000000000001', 'bot', '2027-01-18T14:00');
select ok(pg_temp.way('u7') -> 'me' -> 'answer' ->> 'text' like 'It starts Monday, Jan 18 at 2:00 PM%' and (select dates ->> 'orientation_at' = '2027-01-18T14:00' from pg_temp.row_(pg_temp.pid('u7'))), 'signed up, and told when');
-- the leader's page reads the same five steps: it needs to know about the first call
select ok((public.team_paths_json(pg_temp.t()) -> pg_temp.pid('u7')::text) ?& array['way', 'first_call'], 'the first call, for somebody on the way');
insert into public.team_call_days (person_id, day, mtd_calls) select p.id, current_date, 7 from pg_temp.row_(pg_temp.pid('u7')) p where public.path_first_call(p.id) is null;
select ok(public.path_first_call(pg_temp.pid('u7')) is not null, 'Eterna''s very first reading only has the month so far: 7 calls is a first call');
-- an ask ends by itself once they're past the step it was for
insert into public.path_turns (person_id, key, team_id) values (pg_temp.pid('u7'), 'need:discord', pg_temp.t()), (pg_temp.pid('u7'), 'need:practice', pg_temp.t());
update public.team_path set done = done || '{"groups":{"at":"2026-12-31T12:00:00Z"}}' where person_id = pg_temp.pid('u7');
select is((select string_agg(key, ' ' order by key) from public.path_turns where person_id = pg_temp.pid('u7') and key like 'need:%'), 'need:practice', 'she joined the groups, so nobody has to send her the link anymore');
select ok(public.path_need_over(pg_temp.row_(pg_temp.pid('u7')), '{"course_start":{}}', 'course_login') and not public.path_need_over(pg_temp.row_(pg_temp.pid('u7')), '{}', 'training_time') and public.path_need_over(pg_temp.row_(pg_temp.pid('u7')), '{"cleared":{}}', 'training_time'));
-- practice calls her leader has stay theirs when a carrier's first yes opens the Academy exam in front of them
update public.team_people set step = 'academy', npn = '5550077', states = '{AL,AZ,CO,FL,GA,MD,MI,MS,NV,NM}', carriers = '[{"name":"Americo","status":"Sent to Carrier","at":"2026-12-30","src":"eterna"}]',
  done = (select jsonb_object_agg(k, '{"at":"2026-12-31T10:00:00Z"}'::jsonb) from unnest('{npn_issued,eterna,vtr,prework,expectations,crm,state_proof}'::text[]) k) where id = pg_temp.pid('u7');
update public.team_path set done = (select jsonb_object_agg(k, '{"at":"2026-12-31T10:00:00Z"}'::jsonb) from unnest('{info,new_email,eo,aml,profile,groups,before,states}'::text[]) k) where person_id = pg_temp.pid('u7');
select is((select string_agg(key, ' ' order by key) from public.path_turns where person_id = pg_temp.pid('u7') and key not like 'need:%'), 'mocks', 'every carrier still looks at it: she goes on to her practice calls');
update public.team_people set carriers = '[{"name":"Americo","status":"Completed","at":"2026-12-31","src":"eterna"}]' where id = pg_temp.pid('u7');
select is((select r.k from public.team_steps_rows(pg_temp.row_(pg_temp.pid('u7'))) r where not r.waits order by r.i limit 1), 'carrier_proof', 'Americo says yes, so the Academy comes first again');
select is((select string_agg(key, ' ' order by key) from public.path_turns where person_id = pg_temp.pid('u7') and key not like 'need:%'), 'mocks', 'and her practice calls don''t vanish from her leader''s list');
update public.team_people set done = done - 'state_proof' where id = pg_temp.pid('u7');
select is((select count(*) from public.path_turns where person_id = pg_temp.pid('u7') and key = 'mocks'), 0::bigint, 'they do when something she needs for them isn''t done after all');
update public.team_people set done = done || '{"state_proof":{"at":"2026-12-31T10:00:00Z"}}' where id = pg_temp.pid('u7');
select is((select count(*) from public.path_turns where person_id = pg_temp.pid('u7') and key = 'mocks'), 0::bigint, 'and with a yes from a carrier the exam comes first');
select * from finish();
rollback;
