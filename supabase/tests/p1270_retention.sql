begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1270: Retention. Lee owns Saint Imperial (house), Ross co-leads and also sells, Ben sells, Nia is new. Oscar owns Rivera Agency. Ada is an admin.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1270000-0000-4000-8000-00000000000a'::uuid, 'p1270_lee@example.invalid', 'Lee Leader'), ('a1270000-0000-4000-8000-00000000000c'::uuid, 'p1270_ross@example.invalid', 'Ross Colead'),
               ('a1270000-0000-4000-8000-00000000000b'::uuid, 'p1270_ben@example.invalid', 'Ben Agent'), ('a1270000-0000-4000-8000-00000000000e'::uuid, 'p1270_oscar@example.invalid', 'Oscar Owner'),
               ('a1270000-0000-4000-8000-0000000000ad'::uuid, 'p1270_ada@example.invalid', 'Ada Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none' where id::text like 'a1270000-%';
update public.profiles set role = 'admin' where id = 'a1270000-0000-4000-8000-0000000000ad';
create function pg_temp.as_user(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', 'a1270000-0000-4000-8000-0000000000' || p, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1270000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1270000-0000-4000-8000-00000000000a', 'a1270000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '2 years'),
  ('b1270000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1270000-0000-4000-8000-00000000000e', 'a1270000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1270000-0000-4000-8000-000000000001';
select public.agent_team_put('a1270000-0000-4000-8000-00000000000a', 'b1270000-0000-4000-8000-000000000001', 'leader', 'a1270000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1270000-0000-4000-8000-00000000000c', 'b1270000-0000-4000-8000-000000000001', 'admin', 'a1270000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1270000-0000-4000-8000-00000000000b', 'b1270000-0000-4000-8000-000000000001', 'admin', 'a1270000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1270000-0000-4000-8000-00000000000e', 'b1270000-0000-4000-8000-000000000002', 'leader', 'a1270000-0000-4000-8000-00000000000e');
select pg_temp.as_user('0a');
select public.team_leader_set('a1270000-0000-4000-8000-00000000000c', true);
select pg_temp.as_owner();
insert into public.team_people (id, team_id, agent_id, name, step, stats) values
  ('c1270000-0000-4000-8000-000000000001', 'b1270000-0000-4000-8000-000000000001', 'a1270000-0000-4000-8000-00000000000b', 'Ben Agent', 'selling', '{"close":10,"m3":85}'),
  ('c1270000-0000-4000-8000-000000000002', 'b1270000-0000-4000-8000-000000000001', 'a1270000-0000-4000-8000-00000000000c', 'Ross Colead', 'selling', '{}'),
  ('c1270000-0000-4000-8000-000000000003', 'b1270000-0000-4000-8000-000000000001', null, 'Nia New', 'studying', '{}');
create temp table v (k text primary key, j jsonb);
grant all on v to public;
create function pg_temp.today() returns date language sql security definer as $$ select public.door_today() $$;
create function pg_temp.d(n int) returns text language sql as $$ select to_char(public.door_today() - n, 'YYYY-MM-DD') $$;
create function pg_temp.pp(k text, n text) returns jsonb language sql as $$ select x from v, jsonb_array_elements(v.j -> 'people') x where v.k = $1 and x ->> 'name' = $2 $$;
create function pg_temp.it(k text, id text) returns jsonb language sql as $$ select x from v, jsonb_array_elements(v.j -> 'items') x where v.k = $1 and x ->> 'first' = $2 $$;

-- a. who has it, and who may touch it
select is((select count(*) from public.retention_teams r join public.agent_teams t on t.id = r.team_id where r.is_on and not t.is_test), 0::bigint, 'a1 off for every team but the test team');
select is(has_table_privilege('authenticated', 'public.retention_teams', 'select'), false, 'a2 nobody reads the table straight');
select is(has_function_privilege('authenticated', 'public.retention_json(uuid, date, uuid)', 'execute'), false, 'a3 nobody asks for another team');
select is(has_function_privilege('anon', 'public.retention_team(date)', 'execute'), false, 'a4 not without signing in');
select pg_temp.as_user('0a');
select is(public.retention_team(), null, 'a5 off = nothing');
select throws_ok($q$select public.retention_goals_set(90, 80, 10)$q$, 'P0001', 'Retention isn’t on for this team', 'a6 no goals while it’s off');
select throws_ok($q$select public.retention_set('b1270000-0000-4000-8000-000000000001', true)$q$, '42501', 'Admins only', 'a7 only an admin turns it on');
select pg_temp.as_user('ad');
select is((select x -> 'retention' from jsonb_array_elements(public.retention_set('b1270000-0000-4000-8000-000000000001', true)) x where x ->> 'team' = 'b1270000-0000-4000-8000-000000000001'), 'true'::jsonb, 'a8 an admin turns it on');
select throws_ok($q$select public.retention_set('b1270000-0000-4000-8000-000000000002', true)$q$, 'P0001', 'Not a team that has Eterna', 'a9 not an agency without Eterna');

-- b. empty team
select pg_temp.as_user('0a');
insert into v select 'empty', public.retention_team();
select is((select j -> 'goals' from v where k = 'empty'), '{"d30":null,"m3":null,"rcb":null}'::jsonb, 'b1 a team turned on later starts with no goals');
select is((select j -> 'read' from v where k = 'empty'), '{"policies":null,"calls":null,"list":false}'::jsonb, 'b2 never read');
select is((select jsonb_array_length(j -> 'items') from v where k = 'empty'), 0, 'b3 no policies');
select is(pg_temp.pp('empty', 'Nia New'), null, 'b4 someone still studying isn’t on it');
select is(pg_temp.pp('empty', 'Ben Agent') ->> 'd30', null, 'b5 no number, not 0');

-- c. Eterna's three numbers come in at the door
select pg_temp.as_owner();
insert into public.door_teams (team_id, is_on) values ('b1270000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set is_on = true;
insert into public.save_teams (team_id, is_on) values ('b1270000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set is_on = true;
insert into public.door_runs (id, team_id, kind, run, day, got, items, status) values
  ('d1270000-0000-4000-8000-000000000001', 'b1270000-0000-4000-8000-000000000001', 'calls', 'calls-1', public.door_today() - 1, 1, '[{"p":"c1270000-0000-4000-8000-000000000001","row":{"calls":{"calls":40,"close":12,"m3":81,"d30":93,"rcb":4.5,"commission":9}}}]', 'waiting');
select public.door_save('d1270000-0000-4000-8000-000000000001');
select is((select stats from public.team_people where id = 'c1270000-0000-4000-8000-000000000001'), '{"close":12,"calls":40,"m3":81,"d30":93,"rcb":4.5}'::jsonb, 'c1 30-day and chargebacks are kept, pay isn’t');
insert into public.door_runs (id, team_id, kind, run, day, got, items, status) values
  ('d1270000-0000-4000-8000-000000000002', 'b1270000-0000-4000-8000-000000000001', 'calls', 'calls-2', public.door_today(), 1, '[{"p":"c1270000-0000-4000-8000-000000000001","row":{"calls":{"calls":41,"close":12,"d30":101}}}]', 'waiting');
select public.door_save('d1270000-0000-4000-8000-000000000002');
select is((select stats from public.team_people where id = 'c1270000-0000-4000-8000-000000000001'), '{"close":12,"calls":41}'::jsonb, 'c2 an empty or impossible cell clears the old number');
select pg_temp.as_user('ad');
select lives_ok($q$select public.door_run_undo('d1270000-0000-4000-8000-000000000002')$q$, 'c3 undo');
select pg_temp.as_owner();
select is((select x.d30 from public.team_call_days x where person_id = 'c1270000-0000-4000-8000-000000000001' and day = public.door_today()), null, 'c4 that day is gone');
select pg_temp.as_owner();
select is((select stats -> 'd30' from public.team_people where id = 'c1270000-0000-4000-8000-000000000001'), '93'::jsonb, 'c5 the number is back');
select pg_temp.as_user('ad');
select public.team_tracker_import('agent360', '[{"id":"c1270000-0000-4000-8000-000000000001","name":"Ben Agent","patch":{"stats":{"close":13,"calls":44,"m3":82}}}]');
select pg_temp.as_owner();
select is((select stats from public.team_people where id = 'c1270000-0000-4000-8000-000000000001'), '{"close":13,"calls":44,"m3":82,"d30":93,"rcb":4.5}'::jsonb, 'c6 a file without the two keeps them');
select pg_temp.as_user('ad');
select public.team_tracker_import('agent360', '[{"id":"c1270000-0000-4000-8000-000000000001","name":"Ben Agent","patch":{"stats":{"close":13,"calls":44,"m3":82,"d30":91,"rcb":3}}}]');
select pg_temp.as_owner();
select is((select stats -> 'd30' from public.team_people where id = 'c1270000-0000-4000-8000-000000000001'), '91'::jsonb, 'c7 a file with them updates them');

-- d. policies: first read, then a later one
create function pg_temp.row(k text, nm text, cls text, word text, ap int, sold int, at_ int default null, car text default 'Americo') returns jsonb language sql as $$
  select jsonb_build_object('key', k, 'num', k, 'first', nm, 'last1', 'Q', 'cls', cls, 'word', word, 'ap', ap, 'car', car, 'st', 'TX', 'rep', pg_temp.d(sold), 'at', case when at_ is not null then pg_temp.d(at_) end) $$;
create function pg_temp.run(id text, day_ago int, items jsonb) returns void language plpgsql as $$
begin
  insert into public.door_runs (id, team_id, kind, run, day, got, items, status, at) values (id::uuid, 'b1270000-0000-4000-8000-000000000001', 'policies', id, public.door_today() - day_ago, 1, items, 'waiting', now() - make_interval(days => day_ago));
  perform public.door_save(id::uuid);
end $$;
create function pg_temp.i(p int, r jsonb) returns jsonb language sql as $$ select jsonb_build_object('p', 'c1270000-0000-4000-8000-00000000000' || p, 'row', r) $$;
select pg_temp.run('d1270000-0000-4000-8000-000000000011', 1, jsonb_build_array(
  pg_temp.i(1, pg_temp.row('A1', 'Paid', 'ok', 'EFF PAID', 1000, 100)), pg_temp.i(1, pg_temp.row('A2', 'Later', 'ok', 'EFF PAID Chargeback', 1200, 40)), pg_temp.i(1, pg_temp.row('A3', 'Wait', 'underwriting', 'UW IN PROCESS', 500, 5)),
  pg_temp.i(1, pg_temp.row('A4', 'Act', 'underwriting', 'UW ACTION NEEDED', 700, 5)), pg_temp.i(1, pg_temp.row('A5', 'Old', 'lapsed', 'EFF CANCELLED', 900, 200)), pg_temp.i(1, pg_temp.row('A6', 'Dated', 'lapsed', 'EFF RCB', 300, 200, 0)),
  pg_temp.i(2, pg_temp.row('B1', 'Miss', 'missed', 'NSF', 800, 60)), pg_temp.i(1, pg_temp.row('A7', 'Nodate', 'pending', 'Pending', 10, 3))));
select pg_temp.run('d1270000-0000-4000-8000-000000000012', 0, jsonb_build_array(
  pg_temp.i(1, pg_temp.row('A2', 'Later', 'lapsed', 'Lapsed', 1200, 40)), pg_temp.i(1, pg_temp.row('A8', 'Fresh', 'declined', 'UW DECLINED', 600, 3)), pg_temp.i(1, pg_temp.row('A9', 'Stray', 'lapsed', 'Lapsed', 50, 300))));
select pg_temp.as_user('0a');
insert into v select 'now', public.retention_team();
select is(pg_temp.it('now', 'Miss') ->> 'state', 'risk', 'd1 a missed payment is about to fall off');
select is(pg_temp.it('now', 'Act') ->> 'state', 'risk', 'd2 so is Action needed');
select is(pg_temp.it('now', 'Wait'), null, 'd3 underwriting isn’t: it’s still going through');
select is(pg_temp.pp('now', 'Ben Agent') -> 'k' -> 'wait', '2'::jsonb, 'd4 but it’s counted as going through');
select is(pg_temp.it('now', 'Later') ->> 'state', 'off', 'd5 lapsed today = fell off');
select is(pg_temp.it('now', 'Later') -> 'paid', 'true'::jsonb, 'd6 after the first payment: it was paid once');
select is(pg_temp.it('now', 'Fresh') -> 'paid', 'false'::jsonb, 'd7 declined = before the first payment');
select is(pg_temp.it('now', 'Old'), null, 'd8 already off at the first read, sold long ago: not this month’s');
select is(pg_temp.it('now', 'Stray'), null, 'd9 nor one that turns up later without a date');
select is(pg_temp.pp('now', 'Ben Agent') -> 'k' -> 'old', '2'::jsonb, 'd10 both are counted apart');
select isnt(pg_temp.it('now', 'Dated'), null, 'd11 a date from Eterna is believed');
select is(pg_temp.it('now', 'Dated') -> 'paid', 'true'::jsonb, 'd12 a chargeback is after the first payment');
select is(pg_temp.pp('now', 'Ben Agent') -> 'k' -> 'n3', '3'::jsonb, 'd13 took effect and 90 days old');
select is(pg_temp.pp('now', 'Ben Agent') -> 'k' -> 'n30', '4'::jsonb, 'd14 took effect and 30 days old');
select is((select j -> 'me' from v where k = 'now'), '"a1270000-0000-4000-8000-00000000000a"'::jsonb, 'd15 knows who’s looking');
select ok((select j::text from v where k = 'now') !~* 'phone|commission|"num"|npn|email', 'd16 no phone, number or pay in it');
select is((select jsonb_array_length(public.retention_team('2020-01-01') -> 'items')), (select jsonb_array_length(public.retention_team(date_trunc('month', pg_temp.today() - 1)::date) -> 'items')), 'd17 no month before the first read');
select is(public.retention_team('2099-01-01') ->> 'month', to_char(pg_temp.today(), 'YYYY-MM'), 'd18 nor one that hasn’t come');

-- e. saved, and gone for good
select pg_temp.as_user('0c');
select lives_ok(format($q$select public.save_act(%L, 'working')$q$, pg_temp.it('now', 'Miss') ->> 'id'), 'e1 Ross works on it');
select pg_temp.as_owner();
select pg_temp.run('d1270000-0000-4000-8000-000000000013', 0, jsonb_build_array(pg_temp.i(2, pg_temp.row('B1', 'Miss', 'ok', 'EFF PAID', 800, 60))));
select pg_temp.as_user('0a');
select lives_ok(format($q$select public.save_choose(%L, 'gone')$q$, pg_temp.it('now', 'Act') ->> 'id'), 'e2 Lee says it’s gone for good');
insert into v select 'after', public.retention_team();
select is(pg_temp.pp('after', 'Ross Colead') -> 'saved', '{"n":1,"ap":800}'::jsonb, 'e3 saved counts for who saved it');
select is(pg_temp.it('after', 'Miss'), null, 'e4 and it’s off the list');
select is(pg_temp.it('after', 'Act') ->> 'state', 'off', 'e5 gone for good = fell off');
select is(pg_temp.it('after', 'Act') -> 'paid', 'false'::jsonb, 'e6 before the first payment');
select pg_temp.as_owner();
select pg_temp.run('d1270000-0000-4000-8000-000000000014', 0, jsonb_build_array(pg_temp.i(2, pg_temp.row('B7', 'Sameday', 'ok', 'EFF PAID', 750, 90))));
select pg_temp.run('d1270000-0000-4000-8000-000000000015', 0, jsonb_build_array(pg_temp.i(2, pg_temp.row('B7', 'Sameday', 'lapsed', 'EFF LAPSED', 750, 90)), pg_temp.i(1, pg_temp.row('A9', 'Stray', 'lapsed', 'EFF RCB', 50, 300))));
select pg_temp.as_user('0a');
insert into v select 'same', public.retention_team();
select is(pg_temp.it('same', 'Sameday') ->> 'state', 'off', 'e7 seen good in the morning, lapsed by noon: fell off today');
select is(pg_temp.it('same', 'Stray'), null, 'e8 one that was already off stays out, whatever it’s called next');

-- f. who sees what
select pg_temp.as_user('0c');
select is(jsonb_array_length(public.retention_team() -> 'people'), 2, 'f1 a co-leader sees the whole team');
select is((public.retention_mine() -> 'people' -> 0 ->> 'name'), 'Ross Colead', 'f2 and their own by itself');
select pg_temp.as_user('0b');
select throws_ok($q$select public.retention_team()$q$, '42501', 'Team Leaders only', 'f3 an agent can’t see the team');
insert into v select 'ben', public.retention_mine();
select is((select jsonb_array_length(j -> 'people') from v where k = 'ben'), 1, 'f4 only their own line');
select is((select count(*) from v, jsonb_array_elements(j -> 'items') x where k = 'ben' and x ->> 'person' <> 'c1270000-0000-4000-8000-000000000001'), 0::bigint, 'f5 only their own policies');
select is(public.retention_for_me() -> 'one', 'true'::jsonb, 'f6 Athena gets the same');
select is(public.retention_on(), 'own', 'f6b and the site knows it’s their own');
select throws_ok($q$select public.retention_goals_set(1, 1, 1)$q$, '42501', 'Team Leaders only', 'f7 an agent can’t change a goal');
select pg_temp.as_user('0e');
select throws_ok($q$select public.retention_team()$q$, '42501', 'Team Leaders only', 'f8 another agency’s owner can’t');
select is(public.retention_mine(), null, 'f9 and has nothing of their own');
select is(public.retention_for_me(), null, 'f10 Athena neither');
select is(public.retention_on(), null, 'f11 nothing shows');
select pg_temp.as_user('0a');
select is(public.retention_on(), 'team', 'f12 a leader has the tab');

-- g. goals
select pg_temp.as_user('0a');
select is(public.retention_goals_set(90, null, 10) -> 'goals', '{"d30":90,"m3":null,"rcb":10}'::jsonb, 'g1 a goal can be off');
select throws_ok($q$select public.retention_goals_set(0, 80, 10)$q$, 'P0001', 'A goal is a number from 1 to 100', 'g2 not zero');

select * from finish();
rollback;
