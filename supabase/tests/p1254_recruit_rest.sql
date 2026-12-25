-- p1254_recruit_rest — pgTAP checks for 384: the last-agency questions, a file from the leader, and a recruit deleting their account.
-- RUN: `npm run test:sql -- supabase/tests/p1254_recruit_rest.sql` (PGlite, in memory). Never against live.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
grant usage on schema extensions to recruit;
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1254000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.s(k text) returns uuid language sql immutable as $$ select ('51254000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.p(k text) returns uuid language sql immutable as $$ select ('b1254000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.t(n int) returns uuid language sql immutable as $$ select ('c1254000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.be(k text, r text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', r, 'session_id', pg_temp.s(k))::text, true), set_config('role', r, true); $$;
create function pg_temp.bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('role', 'service_role', true); $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create temp table r (k text primary key, v jsonb);
grant all on r to authenticated, anon, service_role, recruit;

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', 'p1254_' || k || '@example.com', jsonb_build_object('provider', 'email', 'role', 'agent'), jsonb_build_object('full_name', nm), now(), now()
  from (values ('a', 'Casey Rivers'), ('b', 'Ben Agent'), ('c', 'Olga Other')) x(k, nm);
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values
  (pg_temp.t(1), 'Saint Test', pg_temp.u('a'), pg_temp.u('a'), 'house', 'active', true), (pg_temp.t(2), 'Other Team', pg_temp.u('c'), pg_temp.u('c'), 'house', 'active', true);
select public.agent_team_put(pg_temp.u('a'), pg_temp.t(1), 'leader', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('b'), pg_temp.t(1), 'admin', pg_temp.u('a'));
select public.agent_team_put(pg_temp.u('c'), pg_temp.t(2), 'leader', pg_temp.u('c'));
insert into public.team_tracker_settings (team_id, paths_on) values (pg_temp.t(1), true), (pg_temp.t(2), true) on conflict (team_id) do update set paths_on = true;
insert into public.team_people (id, team_id, name, step, npn, phone, handler) values (pg_temp.p('1'), pg_temp.t(1), 'Dana Ortiz', 'contracting', '20010044', '+15125550144', pg_temp.u('a')), (pg_temp.p('2'), pg_temp.t(1), 'Priya Nolan', 'studying', null, null, null), (pg_temp.p('3'), pg_temp.t(2), 'Sam West', 'studying', null, null, null);
select pg_temp.be('a');
insert into r select 'm', public.recruit_link(pg_temp.p('1'), 'p1254_m@example.com');
insert into r select 'q', public.recruit_link(pg_temp.p('2'), 'p1254_q@example.com');
select pg_temp.bot();
insert into public.pending_signups (email, role) values ('p1254_m@example.com', 'recruit'), ('p1254_q@example.com', 'recruit');
select pg_temp.owner();
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'recruit', 'p1254_' || k2 || '@example.com', '{}', '{}', now(), now() from (values ('d', 'm'), ('e', 'q')) x(k, k2);
insert into auth.sessions (id, user_id) select pg_temp.s(k), pg_temp.u(k) from (values ('a'), ('b'), ('c'), ('d'), ('e')) x(k);
select public.recruit_account(pg_temp.p('1'), pg_temp.u('d')); select public.recruit_account(pg_temp.p('2'), pg_temp.u('e'));

-- ── a. the last agency ──
select pg_temp.be('d', 'recruit');
insert into r select 'home', public.recruit_home();
select is((select v #>> '{me,path}' from r where k = 'home'), 'licensed', 'a1 an NPN and no course: already licensed');
select is((select v #> '{me,before}' from r where k = 'home'), 'null'::jsonb, 'a2 not asked yet');
select throws_ok(format('select public.recruit_save(%L)', x), 'P0001', w, 'a3 refused: ' || w) from (values
  ('{"before":{}}', 'Were you with another agency?'), ('{"before":{"had":"yes"}}', 'Were you with another agency?'), ('{"before":{"had":true,"release":"no"}}', 'Add your last agency''s name'),
  ('{"before":{"had":true,"agency":"Old Co"}}', 'Can you get a release? Pick one'), ('{"before":{"had":true,"agency":"Old Co","release":"maybe"}}', 'Can you get a release? Pick one'),
  ('{"before":{"had":true,"agency":"Old Co","release":"no","ssn":"1"}}', 'We don''t keep that here'), ('{"before":{"had":true,"agency":"Old Co","release":"no","carriers":[{"name":"Americo","number":"1","last":"2026-10","bank":"9"}]}}', 'We don''t keep that here'),
  ('{"before":{"had":true,"agency":"Old Co","release":"no","carriers":[{"name":"Americo","number":"123-45-6789","last":"2026-10"}]}}', 'Don''t put your Social Security number here'),
  ('{"before":{"had":true,"agency":"Old Co","release":"no","carriers":[{"name":"","last":"2026-10"}]}}', 'Add the carrier''s name'),
  ('{"before":{"had":true,"agency":"Old Co","release":"no","carriers":[{"name":"Americo","last":"last week"}]}}', 'Pick when you last sent Americo business'),
  ('{"before":{"had":true,"agency":"Old Co","release":"no","carriers":{"name":"x"}}}', 'That''s too many carriers')) y(x, w);
select is((public.recruit_save('{"before":{"had":false,"agency":"kept by mistake"}}') #> '{me,before}') - 'at', '{"had":false}'::jsonb, 'a4 no keeps nothing else');
select is(public.recruit_home() #> '{me,past_carriers}', 'false'::jsonb, 'a5 and no old contracts to end');
insert into r select 'four', public.recruit_save('{"before":{"had":true,"agency":" Bright  Path ","release":"no","carriers":[{"name":"Americo","number":"AM4418","last":"2026-11"},{"name":"Transamerica","number":"","last":"older"},{"name":"Foresters","last":"never"},{"name":"Aetna","number":"9","last":"unsure"}]}}');
select is((select jsonb_array_length(v #> '{me,before,carriers}') from r where k = 'four'), 4, 'a6 four carriers');
select is((select v #>> '{me,before,agency}' from r where k = 'four'), 'Bright Path', 'a7 cleaned up');
select is((select v #> '{me,past_carriers}' from r where k = 'four'), 'true'::jsonb, 'a8 no release: old contracts to end');
select ok((select v #> '{me,done}' ? 'before' from r where k = 'four'), 'a9 the step is done');
select is(public.recruit_save('{"before":{"had":true,"agency":"Bright Path","release":"yes","carriers":[{"name":"Americo","last":"2026-11"}]}}') #> '{me,past_carriers}', 'false'::jsonb, 'a10 a release: nothing to end');
select public.recruit_save('{"before":{"had":true,"agency":"Bright Path","release":"unsure","carriers":[{"name":"Americo","number":"AM4418","last":"2026-11"}]}}');
select pg_temp.be('a');
select is(public.recruit_open(pg_temp.p('1')) #> '{me,before}', '{"covered":true}'::jsonb, 'a11 a leader sees only that it''s answered until they share');
select ok(not (public.team_tracker() -> 'paths' -> pg_temp.p('1')::text -> 'before') @> '{"had":true}', 'a12 nor on the list');
select throws_ok(format('select public.recruit_fill(%L, %L)', pg_temp.p('1'), '{"before":{"had":false}}'), 'P0001', null, 'a13 and can''t write over it');
select pg_temp.be('d', 'recruit');
select public.recruit_save('{"info":{"email":"dana.vtr@example.com","state":"Texas"}}'); select public.recruit_save('{"agree":true,"words":"yes"}');
select pg_temp.be('a');
select is(public.recruit_open(pg_temp.p('1')) #>> '{me,before,carriers,0,number}', 'AM4418', 'a14 shared: they see it');
select is(public.team_tracker() -> 'paths' -> pg_temp.p('1')::text #>> '{before,agency}', 'Bright Path', 'a15 on their page too');
select is(public.recruit_fill(pg_temp.p('2'), '{"before":{"had":false}}') #>> '{me,before,by}', 'Casey', 'a16 a leader can fill it in, and it says so');
select pg_temp.owner();
select is((select count(*)::int from public.team_people_log where person_id = pg_temp.p('1') and text = 'Answered the questions about their last agency'), 1, 'a17 History says it once');

-- ── b. a file from the leader ──
select pg_temp.be('a');
insert into r select 'f', public.recruit_lead_file_new(pg_temp.p('1'), 'License receipt', 'receipt.pdf', 'pdf');
select throws_ok(format('select public.recruit_lead_file_done(%L)', (select v ->> 'id' from r where k = 'f')), 'P0001', 'That file didn''t upload. Try again.', 'b1 not before it''s really there');
select throws_ok(format('select public.recruit_lead_file_new(%L, %L, %L, %L)', pg_temp.p('1'), 'Passport', 'x', 'pdf'), 'P0001', 'Pick what the file is', 'b2 only the kinds on the list');
select throws_ok(format('select public.recruit_lead_file_new(%L, null, %L, %L)', pg_temp.p('1'), 'x', 'pdf'), 'P0001', 'Pick what the file is', 'b2b and never without one');
select throws_ok(format('select public.recruit_lead_file_new(%L, %L, %L, %L)', pg_temp.p('1'), 'Other', 'x', 'exe'), 'P0001', 'Use a photo or a PDF', 'b3 only a photo or a PDF');
select throws_ok(format('select public.recruit_lead_file_new(%L, %L, %L, %L)', pg_temp.p('3'), 'Other', 'x', 'pdf'), 'P0001', null, 'b4 not another team''s');
select pg_temp.owner(); insert into storage.objects (bucket_id, name) select 'recruit-files', v ->> 'path' from r where k = 'f';
select pg_temp.be('a');
select is(public.recruit_lead_file_done((select (v ->> 'id')::uuid from r where k = 'f')), pg_temp.p('1'), 'b5 there: it counts');
select pg_temp.be('d', 'recruit');
select is(public.recruit_home() #>> '{me,files,0,by}', 'Casey Rivers', 'b6 they see who added it');
insert into r select 'own', public.recruit_file_new('Other', 'photo', 'png');
select ok((select v ? 'path' from r where k = 'own'), 'b7 and can add something else themselves (it was refused before)');
select throws_ok(format('select public.recruit_lead_file_new(%L, %L, %L, %L)', pg_temp.p('1'), 'Other', 'x', 'pdf'), '42501', null, 'b8 a recruit can''t use the leader''s');
select pg_temp.be('b');
select throws_ok(format('select public.recruit_lead_file_new(%L, %L, %L, %L)', pg_temp.p('1'), 'Other', 'x', 'pdf'), '42501', null, 'b9 nor can an agent');
select throws_ok(format('select public.recruit_lead_file_done(%L)', (select v ->> 'id' from r where k = 'own')), '42501', null, 'b10 or finish one');
select throws_ok(format('select public.recruit_delete(%L)', pg_temp.u('d')), '42501', null, 'b11 or delete anyone');
select pg_temp.be('a');
select throws_ok(format('select public.recruit_lead_file_done(%L)', (select v ->> 'id' from r where k = 'own')), 'P0001', null, 'b12 a leader can''t finish the recruit''s own upload');
select throws_ok(format('select public.recruit_delete(%L)', pg_temp.u('d')), '42501', null, 'b13 a leader can''t delete them either');
select is(jsonb_array_length(public.team_tracker() -> 'paths' -> pg_temp.p('1')::text -> 'files'), 1, 'b14 on their page');
select public.team_tracker_change(pg_temp.p('1'), '{"note":"Great on the phone"}');

-- ── c. deleting their own account ──
select pg_temp.be('d', 'recruit');
select throws_ok(format('select public.recruit_delete(%L)', pg_temp.u('d')), '42501', null, 'c1 not straight from the browser, only after the typed DELETE');
select pg_temp.bot();
select is(cardinality(public.recruit_delete_files(pg_temp.u('d'))), 2, 'c2 every file to remove, finished or not');
select is(public.recruit_delete_files(pg_temp.u('b')), '{}'::text[], 'c3 nothing for an agent');
select throws_ok(format('select public.recruit_delete(%L)', pg_temp.u('b')), '42501', null, 'c4 never an agent''s account');
select is(public.recruit_delete(pg_temp.u('d')) ->> 'ok', 'true', 'c5 gone');
select is(public.recruit_delete(pg_temp.u('d')) ->> 'already', 'true', 'c6 twice is fine');
select pg_temp.owner();
select is((select count(*)::int from public.team_path where person_id = pg_temp.p('1')) + (select count(*)::int from public.team_path_files where person_id = pg_temp.p('1')) + (select count(*)::int from public.recruit_links where person_id = pg_temp.p('1')) + (select count(*)::int from auth.sessions where user_id = pg_temp.u('d')), 0, 'c7 no page, files, links or sign-ins left');
select is((select coalesce(phone, '') || coalesce(email, '') || coalesce(npn, '') || dates::text || done::text || name || out from public.team_people where id = pg_temp.p('1')), '{}{}Dana Ortizleft', 'c8 only the name stays, off the list');
select is((select string_agg(text, '|' order by id) from public.team_people_log where person_id = pg_temp.p('1') and (by_name like '%page)' or text in ('Great on the phone', 'Deleted their account'))), 'Great on the phone|Deleted their account', 'c9 the leader''s own note stays, what they told us goes');
select ok((select full_name = 'Deleted user' and not is_active and deleted_at is not null and email like 'deleted-%' from public.profiles where id = pg_temp.u('d')), 'c10 the account is anonymous and off');
select is((select count(*)::int from public.notifications where dedupe_key = 'recruit_deleted:' || pg_temp.u('d') and profile_id = pg_temp.u('a')), 1, 'c11 their leader is told once');
select is((select count(*)::int from public.team_path where person_id = pg_temp.p('2')), 1, 'c12 nobody else is touched');
-- invited again
update auth.users set email = 'gone' where id = pg_temp.u('d');
select pg_temp.be('a');
select is(public.team_tracker_add('Dana Ortiz', null, 'contracting') ->> 'back', 'true', 'c13 added again');
insert into r select 'again', public.recruit_link(pg_temp.p('1'), 'p1254_m@example.com');
select ok((select v ? 'link' and v -> 'user_id' = 'null'::jsonb from r where k = 'again'), 'c14 the same email gets a new portal, with a new account');
select is(public.recruit_open(pg_temp.p('1')) #> '{me,before}', 'null'::jsonb, 'c15 starting clean');
select pg_temp.owner();
select * from finish();
rollback;
