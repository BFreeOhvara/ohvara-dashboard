-- p1246_recruit — pgTAP checks for 378_p1246_recruit_portal.sql: a signed-in recruit tries every table and every function; only their
-- own five calls work, and those show only their own. Links, the leader's side, what a leader can't do, the account's role.
--
-- RUN: `npm run test:sql -- supabase/tests/p1246_recruit.sql` (PGlite, in memory). Never against live.
begin;
update public.app_settings set same_for_all = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();
grant usage on schema extensions to recruit;   -- the test tool lives there; in this test only

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1246000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.s(k text) returns uuid language sql immutable as $$ select ('51246000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.p(k text) returns uuid language sql immutable as $$ select ('b1246000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.t(n int) returns uuid language sql immutable as $$ select ('c1246000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.be(k text, r text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', r, 'session_id', pg_temp.s(k))::text, true), set_config('role', r, true); $$;
create function pg_temp.bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('role', 'service_role', true); $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create temp table r (k text primary key, v jsonb);
grant all on r to authenticated, anon, service_role, recruit;

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', 'p1246_' || k || '@example.com', jsonb_build_object('provider', 'email', 'role', 'agent'), jsonb_build_object('full_name', nm), now(), now()
  from (values ('a', 'Casey Rivers'), ('b', 'Ben Agent'), ('c', 'Olga Other')) x(k, nm);
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values
  (pg_temp.t(1), 'Saint Test', pg_temp.u('a'), pg_temp.u('a'), 'house', 'active', true), (pg_temp.t(2), 'Other Team', pg_temp.u('c'), pg_temp.u('c'), 'house', 'active', true);
select public.agent_team_put(pg_temp.u('a'), pg_temp.t(1), 'leader', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('b'), pg_temp.t(1), 'admin', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('c'), pg_temp.t(2), 'leader', pg_temp.u('c'));
insert into public.team_tracker_settings (team_id, paths_on) values (pg_temp.t(1), true), (pg_temp.t(2), true) on conflict (team_id) do update set paths_on = true;
insert into public.team_people (id, team_id, name, step) values (pg_temp.p('1'), pg_temp.t(1), 'Marcus Dunn', 'studying'), (pg_temp.p('2'), pg_temp.t(1), 'Priya Nolan', 'studying'), (pg_temp.p('3'), pg_temp.t(2), 'Sam West', 'studying');

-- ── a. a leader sends it; the account is made ──
select pg_temp.be('a');
insert into r select 'm', public.recruit_link(pg_temp.p('1'), 'p1246_m@example.com');
insert into r select 'q', public.recruit_link(pg_temp.p('2'), 'p1246_q@example.com');
select is((select v ->> 'leader' from r where k = 'm'), 'Casey', 'a1 the email is from the leader');
select ok(not (select v ? 'token' from r where k = 'm'), 'a2 the engine''s own key never leaves the database');
select throws_ok($$ select public.recruit_link(pg_temp.p('3'), 'x@example.com') $$, null, null, 'a3 another team''s person: no');
select throws_ok($$ select public.recruit_link(pg_temp.p('2'), 'p1246_b@example.com') $$, 'P0001', 'Someone already has an account with that email', 'a4 an agent''s email is refused');
select pg_temp.owner();
select is((select count(*)::int from public.team_people_log where person_id = pg_temp.p('1') and text ~ 'Sent'), 0, 'a5 History doesn''t say sent before it went');
select ok(not exists (select 1 from public.recruit_links where hash = (select v ->> 'link' from r where k = 'm')), 'a6 the link itself is never stored');
select pg_temp.bot();
select public.team_path_sent(pg_temp.p('1')); select public.recruit_mail_failed(pg_temp.p('2'));
select pg_temp.owner();
-- the real sign-in server: no role on the row when the check runs, so only pending_signups can let them in (380)
select throws_ok($$ insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'recruit', 'p1246_x@example.com', '{}', '{}', now(), now()) $$, '42501', 'Accounts are made from an invite only', 'a7b asking for the recruit role isn''t enough');
select pg_temp.bot();
insert into public.pending_signups (email, role) values ('p1246_m@example.com', 'recruit'), ('p1246_q@example.com', 'recruit');
select pg_temp.owner();
select throws_ok($$ insert into public.pending_signups (email, role) values ('p1246_z@example.com', 'owner') $$, '23514', null, 'a7c no other role is let in');
update public.team_path set opened_at = now() - interval '19 days' where person_id = pg_temp.p('1');   -- a look at the old page, before the portal
select is((select string_agg(text, '|') from public.team_people_log where person_id in (pg_temp.p('1'), pg_temp.p('2')) and text ~ 'Sent|Email'), 'Sent their page|Email didn''t go out', 'a7 sent and didn''t go out each say so');
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'recruit', 'p1246_' || k2 || '@example.com', '{}', '{}', now(), now() from (values ('d', 'm'), ('e', 'q')) x(k, k2);
update auth.users set role = 'authenticated' where id in (pg_temp.u('d'), pg_temp.u('e'));   -- what the auth server does right after
select is((select string_agg(distinct role, ',') from auth.users where id in (pg_temp.u('d'), pg_temp.u('e'))), 'recruit', 'a8 their sign-in says recruit whatever the auth server asks');
select is((select string_agg(distinct role::text, ',') from public.profiles where id in (pg_temp.u('d'), pg_temp.u('e'))), 'recruit', 'a9 and so does the profile');
insert into auth.sessions (id, user_id) select pg_temp.s(k), pg_temp.u(k) from (values ('a'), ('b'), ('c'), ('d'), ('e')) x(k);

-- ── b. links ──
select pg_temp.bot();
select is(public.recruit_link_look((select v ->> 'link' from r where k = 'm')) - 'leader', '{"state":"good","first":"Marcus","team":"Saint Test","hello":true,"licensed":false}'::jsonb, 'b1 looking says hi');
select is(public.recruit_link_look(repeat('a', 64)), '{"state":"bad"}'::jsonb, 'b2 a made-up link says nothing');
insert into r select 'use', public.recruit_link_use((select v ->> 'link' from r where k = 'm'));
select is((select v ->> 'person_id' from r where k = 'use'), pg_temp.p('1')::text, 'b3 it opens his');
select is(public.recruit_link_use((select v ->> 'link' from r where k = 'm')), null::jsonb, 'b4 forwarded: the second person gets nothing');
select is(public.recruit_link_look((select v ->> 'link' from r where k = 'm')), '{"state":"old"}'::jsonb, 'b5 a used link says only that');
select is(public.recruit_link_again((select v ->> 'link' from r where k = 'm')) ->> 'email', 'p1246_m@example.com', 'b6 a new one goes to the address on file');
select is(public.recruit_link_again(repeat('b', 64)), null::jsonb, 'b7 a made-up link can''t ask');
select public.recruit_link_again((select v ->> 'link' from r where k = 'm')); select public.recruit_link_again((select v ->> 'link' from r where k = 'm'));
select is(public.recruit_link_again((select v ->> 'link' from r where k = 'm')), null::jsonb, 'b8 three an hour at most');
select public.recruit_account(pg_temp.p('1'), pg_temp.u('d')); select public.recruit_account(pg_temp.p('2'), pg_temp.u('e'));
select throws_ok($$ select public.recruit_account(pg_temp.p('1'), pg_temp.u('b')) $$, '42501', null, 'b9 never tied to an agent''s account');
select pg_temp.owner();
select is((select opened_at from public.team_path where person_id = pg_temp.p('1')), null, 'b9b the portal starts unopened, whatever they looked at before');
select is((select count(*)::int from public.pending_signups where email like 'p1246_%'), 0, 'b9c nothing left waiting');
update public.team_people set dates = dates || jsonb_build_object('course_start', to_char(now() - interval '19 days', 'YYYY-MM-DD')) where id = pg_temp.p('1');
update public.team_path set course = jsonb_build_object('at', now() - interval '10 days', 'list', '[]'::jsonb) where person_id = pg_temp.p('1');
create function pg_temp.noon() returns timestamptz language sql as $$ select ((now() at time zone 'America/Chicago')::date + 12.5 * interval '1 hour') at time zone 'America/Chicago' $$;
select is(public.my_path_quiet(pg_temp.noon()), 0, 'b9d no bell about someone who has never been in');
insert into public.team_ai (team_id, is_on, cfg) values (pg_temp.t(1), true, '{"tracker_notes":true}') on conflict (team_id) do update set is_on = true, cfg = team_ai.cfg || excluded.cfg;
update public.team_path set opened_at = pg_temp.noon() - interval '60 hours' where person_id = pg_temp.p('1');
select is(public.my_path_quiet(pg_temp.noon()), 1, 'b9e in, then quiet for two days: the leader is told');
select ok((select count(*) = 1 and bool_and(detail ~ 'No check-in for 2 days') from public.notifications where dedupe_key like 'path_quiet:' || pg_temp.p('1') || '%'), 'b9f counted from the day they got in');
update public.team_path set mail_at = null where person_id = pg_temp.p('1');
select ok((select bool_and(x -> 'me' ? 'opened_at') from jsonb_array_elements(public.my_path_mail_list(pg_temp.noon())) x), 'b9g the evening email knows it too');
update public.team_path set opened_at = null, course = null where person_id = pg_temp.p('1');
update public.team_people set dates = dates - 'course_start' where id = pg_temp.p('1');
update public.recruit_links set expires_at = now() - interval '1 second' where person_id = pg_temp.p('2');
select pg_temp.bot();
select is(public.recruit_link_use((select v ->> 'link' from r where k = 'q')), null::jsonb, 'b10 too old: no');
select pg_temp.owner();

-- ── c. THE WALL: every table, every function, tried for real as a signed-in recruit ──
create table public.p1246_later (secret text); insert into public.p1246_later values ('x');   -- something a later file adds
create function public.p1246_later_fn() returns text language sql security definer as $$ select 'x' $$;
create temp table tried (what text, got text); grant all on tried to recruit;
create table public.p1246_open (secret text); grant select on public.p1246_open to recruit;   -- a leak on purpose: the check has to find it
create temp table names as select c.oid::regclass::text n, c.relkind in ('v', 'm') is_view from pg_class c join pg_namespace s on s.oid = c.relnamespace where c.relkind in ('r', 'p', 'v', 'm') and s.nspname in ('public', 'auth', 'storage', 'vault', 'cron', 'net');
create temp table funs as select p.oid, p.oid::regprocedure::text n, format('select %s(%s)', p.oid::regproc, (select string_agg('null::' || format_type(a, null), ',' order by o) from unnest(p.proargtypes) with ordinality x(a, o))) q
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
   and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
grant select on names, funs to recruit;
select pg_temp.be('d', 'recruit');
do $$ declare x record; v text; begin
  for x in select * from names loop
    foreach v in array case when x.is_view then array['select 1 from %s limit 1'] else array['select 1 from %s limit 1', 'delete from %s'] end loop
      begin execute format(v, x.n); insert into tried values (x.n, 'open'); exception when insufficient_privilege then null; when others then insert into tried values (x.n, sqlstate); end;
    end loop;
  end loop;
end $$;
select is((select string_agg(distinct what || ' ' || got, ', ') from tried), 'p1246_open open', 'c1 no table, view or list opens, to read or to change; only the leak made on purpose is found');
delete from tried;
do $$ declare x record; begin
  for x in select n, q from funs loop
    begin execute x.q; insert into tried values (x.n, 'ran'); exception when insufficient_privilege then
        if sqlerrm not like 'permission denied for %' then insert into tried values (x.n, sqlerrm); end if;
      when others then insert into tried values (x.n, sqlstate); end;
  end loop;
end $$;
select is((select string_agg(distinct split_part(what, '(', 1), ', ' order by split_part(what, '(', 1)) from tried),
  'p1246_later_fn, recruit_file, recruit_file_done, recruit_file_new, recruit_home, recruit_save, session_guard', 'c2 only their own five calls and the door check run (and a later mistake, which the door stops next)');
select ok((select count(*) from names) > 200 and (select count(*) from funs) > 500, 'c3 that was all of them: ' || (select count(*) from names) || ' tables, ' || (select count(*) from funs) || ' functions');
select set_config('request.path', '/rpc/p1246_later_fn', true);
select throws_ok('select public.session_guard()', '42501', 'Not yours to open', 'c4 the door stops the later mistake');
select set_config('request.path', '/leads', true);
select throws_ok('select public.session_guard()', '42501', 'Not yours to open', 'c5 and any table');
select set_config('request.path', '', true);
select throws_ok('select public.session_guard()', '42501', 'Not yours to open', 'c6 and when it can''t tell');
select set_config('request.path', '/rpc/recruit_home', true);
select lives_ok('select public.session_guard()', 'c7 their own page opens');
select pg_temp.be('d'); 
select throws_ok('select public.session_guard()', 'PT401', 'sign_in_again', 'c8 a full sign-in on a recruit''s account is refused');
select pg_temp.be('b');
select lives_ok('select public.session_guard()', 'c9 an agent is let in as before');
select pg_temp.owner(); drop table public.p1246_later, public.p1246_open; drop function public.p1246_later_fn();

-- ── d. their own, and only their own ──
select pg_temp.be('d', 'recruit');
insert into r select 'home', public.recruit_home('America/New_York');
select is((select v #>> '{me,name}' from r where k = 'home'), 'Marcus Dunn', 'd1 his page');
select ok((select v::text !~ 'Priya Nolan|p1246_q|Sam West|Ben Agent' from r where k = 'home'), 'd2 nobody else''s name or email in it');
select is((select v #> '{me,hello}' from r where k = 'home'), 'true'::jsonb, 'd3 the first time says welcome');
select is(public.recruit_save('{"hello":true}') #> '{me,hello}', 'false'::jsonb, 'd4 and only once');
select is(public.recruit_save('{"info":{"street":"418 Pecan St","city":"Austin","zip":"78702"}}') #>> '{me,info,city}', 'Austin', 'd5 saves a few answers at a time');
select throws_ok($$ select public.recruit_save('{"info":{"ssn":"123"}}') $$, 'P0001', 'We don''t keep that here', 'd6 no box for a Social Security number');
select throws_ok($$ select public.recruit_save('{"info":{"past":"mine is 123-45-6789"}}') $$, 'P0001', null, 'd7 not even typed somewhere else');
select throws_ok($$ select public.recruit_save('{"agree":true}') $$, 'P0001', null, 'd8 can''t agree before we know how to reach them');
select throws_ok($$ select public.recruit_save('{"done":"cleared"}') $$, 'P0001', 'Your leader marks that one', 'd9 can''t clear themselves for calls');
select throws_ok($$ select public.recruit_save('{"done":"upline"}') $$, 'P0001', 'Your leader marks that one', 'd9a nor say their leader''s form is in');
select is(public.recruit_save('{"done":"course_start"}') #>> '{me,dates,course_start}', to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD'), 'd10 started the course');
select is(public.recruit_save('{"said":"finished","chapters":1}') #>> '{me,checkins,0,said}', 'finished', 'd11 checked in');
select is(jsonb_array_length(public.recruit_save('{"said":"still"}') #> '{me,checkins}'), 1, 'd12 one a day, the last tap counts');
select throws_ok($$ select public.recruit_save('{"chapters":40}') $$, 'P0001', 'Pick a chapter', 'd13 twelve chapters');
select is(public.recruit_save('{"stuck":"No test dates near me"}') #>> '{me,name}', 'Marcus Dunn', 'd14 asks for help');
select pg_temp.be('e', 'recruit');
select is(public.recruit_home() #>> '{group,0,name}', 'Marcus D.', 'd15 the group: first name, last initial');
select is((select jsonb_object_keys(public.recruit_home() #> '{group,0}') limit 1) is not null and (public.recruit_home() #> '{group,0}') - 'id' - 'name' - 'done' = '{}'::jsonb, true, 'd16 and chapters, nothing else');
select pg_temp.owner();
insert into public.team_path_files (id, person_id, kind, name, path, ready) values ('f1246000-0000-4000-8000-000000000001', pg_temp.p('1'), 'Certificate', 'c', 'x/1', true);
select pg_temp.be('e', 'recruit');
select throws_ok($$ select public.recruit_file('f1246000-0000-4000-8000-000000000001') $$, 'P0001', null, 'd17 another recruit''s file: no');
select pg_temp.be('d', 'recruit');
select is(public.recruit_file('f1246000-0000-4000-8000-000000000001'), 'x/1', 'd18 his own: yes');

-- ── e. the leader's side ──
select pg_temp.be('a');
insert into r select 'open', public.recruit_open(pg_temp.p('1'));
select is((select v #>> '{me,name}' from r where k = 'open'), 'Marcus Dunn', 'e1 opens his portal');
select ok((select v::text !~ '418 Pecan|78702' and v #> '{me,covered}' ? 'street' from r where k = 'open'), 'e2 what he typed stays covered until he shares it');
select is(public.recruit_fill(pg_temp.p('1'), '{"info":{"state":"Texas","email":"marcus.vtr@example.com","phone":"5125550142"}}') #>> '{me,info_by,state}', 'Casey', 'e3 "Casey filled this in"');
select throws_ok(format('select public.recruit_fill(%L, %L)', pg_temp.p('1'), x), '42501', 'Only Marcus can do that', 'e4 a leader can''t ' || x) from unnest(array['{"agree":true}', '{"done":"contracts"}', '{"done":"expectations"}', '{"done":"old_contracts"}', '{"reminders":false}']) x;
select public.recruit_fill(pg_temp.p('1'), '{"chapters":2}');
select throws_ok(format('select public.recruit_open(%L)', pg_temp.p('3')), 'P0001', null, 'e5 not another team''s');
select public.recruit_pace(pg_temp.p('1'), true);
select is(public.recruit_open(pg_temp.p('1')) #>> '{me,pace}', 'fast', 'e6 the 7-day plan');
select pg_temp.be('b');
select throws_ok(format('select public.recruit_open(%L)', pg_temp.p('1')), '42501', null, 'e7 an agent isn''t a leader');
select throws_ok(format('select public.recruit_fill(%L, %L)', pg_temp.p('1'), '{"chapters":3}'), '42501', null, 'e8 and can''t fill anything in');
select throws_ok('select public.recruit_home()', '42501', null, 'e9 or open a recruit''s call');
select pg_temp.owner();
select is((select by_name from public.team_people_log where person_id = pg_temp.p('1') and text = 'Finished chapter 2'), 'Casey Rivers', 'e10 History says who did it');
select pg_temp.be('d', 'recruit');
select is((public.recruit_save('{"agree":true,"words":"Who gets this"}') #>> '{me,agreed_at}') is not null, true, 'e11 only he agrees');
select pg_temp.be('a');
select is(public.recruit_open(pg_temp.p('1')) #>> '{me,info,street}', '418 Pecan St', 'e12 then his leader sees it');
select is(public.recruit_fill(pg_temp.p('1'), '{"done":"npn_issued","info":{"npn":"20010046"}}') #>> '{me,npn}', '20010046', 'e13 the NPN lands on the Tracker');

-- ── f. the account ──
select pg_temp.owner();
select throws_ok(format('update public.profiles set role = %L where id = %L', 'agent', pg_temp.u('d')), '42501', 'A recruit becomes an agent from the Agents page', 'f1 no way to become an agent yet');
select throws_ok(format('update public.profiles set role = %L where id = %L', 'recruit', pg_temp.u('b')), '42501', null, 'f2 or the other way');
select is((select count(*)::int from public.agent_team_members where agent_id in (pg_temp.u('d'), pg_temp.u('e'))), 0, 'f4 no seat, no team member row, so no charge');
select is((select stripe_customer_id from public.profiles where id = pg_temp.u('d')), null::text, 'f5 no card account');
-- the leader fixes a wrong email: whoever was in is out
select pg_temp.be('a');
select is(public.recruit_link(pg_temp.p('1'), 'p1246_right@example.com') -> 'moved', 'true'::jsonb, 'f6 a new address');
select pg_temp.be('d', 'recruit');
select throws_ok('select public.recruit_home()', '42501', 'Sign in again', 'f7 the old sign-in stops at once');
select pg_temp.owner();
insert into auth.sessions (id, user_id) values (pg_temp.s('d'), pg_temp.u('d'));
update public.team_people set out = 'left' where id = pg_temp.p('1');
select pg_temp.be('d', 'recruit');
select is(public.recruit_home() -> 'me' ->> 'out', 'true', 'f8 not in anymore: only that');
select throws_ok($$ select public.recruit_save('{"said":"still"}') $$, 'P0001', 'This page is closed', 'f9 and nothing saves');
select pg_temp.owner();
update public.team_people set out = null where id = pg_temp.p('1'); update public.team_tracker_settings set paths_on = false where team_id = pg_temp.t(1);
select pg_temp.be('d', 'recruit');
select throws_ok('select public.recruit_home()', '42501', 'Sign in again', 'f10 team switched off: closed');
select pg_temp.owner();
select * from finish();
rollback;
