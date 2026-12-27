-- p1275_va_training — pgTAP checks for 401_p1275_va_training.sql: a VA's training is kept with their account, only ever grows, and only they and
-- an admin can read it. RUN: `npm run test:sql -- supabase/tests/p1275_va_training.sql` (PGlite, in memory). Never against live.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1275000-0000-4000-8000-00000000000' || k)::uuid $$;
create function pg_temp.be(k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', 'p1275_' || k || '@example.com', '{"provider":"email","role":"agent"}', jsonb_build_object('full_name', nm), now(), now()
  from (values ('1', 'Val One'), ('2', 'Vic Two'), ('3', 'Ada Boss'), ('4', 'Ann Agent')) x(k, nm);
update public.profiles set role = 'fulfillment' where id in (pg_temp.u('1'), pg_temp.u('2'));
update public.profiles set role = 'admin' where id = pg_temp.u('3');
update public.profiles set role = 'agent' where id = pg_temp.u('4');

select pg_temp.be('1');
select lives_ok($$ select public.save_va_training('{"results":{"desk":{"pass":true,"correct":3,"total":3,"at":"2026-12-01"},"queue":{"pass":false,"at":"2026-12-01"}},"practised":{"desk":"2026-12-01"}}') $$, 'a VA saves what the computer knows');
select lives_ok($$ select public.save_va_training('{"results":{"desk":{"pass":false,"at":"2026-12-09"},"queue":{"pass":true,"at":"2026-12-09"},"notes":{"pass":true,"at":"2026-12-09"}},"practised":{"queue":"2026-12-09"}}') $$, 'then what the phone knows');
select is((select va_lessons #>> '{results,desk,pass}' from public.training_progress where rep_id = pg_temp.u('1')), 'true', 'a pass is never taken back by a later fail');
select is((select va_lessons #>> '{results,queue,pass}' from public.training_progress where rep_id = pg_temp.u('1')), 'true', 'a pass replaces a fail');
select is((select va_lessons -> 'practised' from public.training_progress where rep_id = pg_temp.u('1')), '{"desk":"2026-12-01","queue":"2026-12-09"}'::jsonb, 'practice from both is there');
select is((select count(*)::int from jsonb_object_keys((public.save_va_training('{}')) -> 'results')), 3, 'an empty browser changes nothing, and gets all three back');
select throws_ok($$ select public.save_va_training('[]') $$, '22023', null, 'not a record: refused');
select throws_ok($$ select public.save_va_training('{"results":{"desk":true}}') $$, '22023', null, 'a lesson that is not a lesson: refused');
select throws_ok($$ select public.save_va_training(jsonb_build_object('results', jsonb_build_object('desk', jsonb_build_object('x', repeat('a', 50000))))) $$, '22023', null, 'too big: refused');

select pg_temp.be('2');
select is((select count(*)::int from public.training_progress), 0, 'another VA sees nothing of it');
update public.training_progress set va_lessons = '{}' where rep_id = pg_temp.u('1');
select pg_temp.be('4');
select is((select count(*)::int from public.training_progress), 0, 'an agent sees nothing of it');
select pg_temp.be('3');
select is((select va_lessons #>> '{results,desk,pass}' from public.training_progress where rep_id = pg_temp.u('1')), 'true', 'an admin reads it, and the other VA could not empty it');
select pg_temp.owner();
select is(has_function_privilege('anon', 'public.save_va_training(jsonb)', 'execute'), false, 'nobody signed out can save');
select * from finish();
rollback;
