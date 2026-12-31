begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1289: everybody Eterna has is on the Agents page, quietly. Lee owns Saint Imperial (house), Ross co-leads, Ben is a member. Oscar owns Rivera Agency. Ada is
-- the admin who owns the Eterna sign-in. The whole way from Eterna's pages to the page is scripts/p1289-door.mjs; this is who may do what, and who's who.
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, now(),
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1289000-0000-4000-8000-00000000000a'::uuid, 'p1289_lee@example.invalid', 'Lee Leader'), ('a1289000-0000-4000-8000-00000000000c'::uuid, 'p1289_ross@example.invalid', 'Ross Colead'),
               ('a1289000-0000-4000-8000-00000000000b'::uuid, 'p1289_ben@example.invalid', 'Ben Agent'), ('a1289000-0000-4000-8000-00000000000e'::uuid, 'p1289_oscar@example.invalid', 'Oscar Owner'),
               ('a1289000-0000-4000-8000-0000000000ad'::uuid, 'p1289_ada@example.invalid', 'Ada Admin'), ('a1289000-0000-4000-8000-000000000011'::uuid, 'p1289_mail@example.invalid', 'Quinn Married'), ('a1289000-0000-4000-8000-000000000014'::uuid, 'p1289_both@example.invalid', 'Somebody Else'),
               ('a1289000-0000-4000-8000-000000000012'::uuid, 'p1289_num@example.invalid', 'Nell Number'), ('a1289000-0000-4000-8000-000000000013'::uuid, 'p1289_name@example.invalid', 'Nora Name')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none' where id::text like 'a1289000-%';
update public.profiles set is_owner = false where is_owner;
update public.profiles set role = 'admin', is_owner = true, npn = '20019000' where id = 'a1289000-0000-4000-8000-0000000000ad';
create function pg_temp.as_user(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', 'a1289000-0000-4000-8000-0000000000' || p, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.as_owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1289000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1289000-0000-4000-8000-00000000000a', 'a1289000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '2 years'),
  ('b1289000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1289000-0000-4000-8000-00000000000e', 'a1289000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
update public.agent_teams set created_at = now(), active = false where kind = 'house' and id <> 'b1289000-0000-4000-8000-000000000001';
select public.agent_team_put('a1289000-0000-4000-8000-00000000000a', 'b1289000-0000-4000-8000-000000000001', 'leader', 'a1289000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1289000-0000-4000-8000-00000000000c', 'b1289000-0000-4000-8000-000000000001', 'admin', 'a1289000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1289000-0000-4000-8000-00000000000b', 'b1289000-0000-4000-8000-000000000001', 'admin', 'a1289000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1289000-0000-4000-8000-00000000000e', 'b1289000-0000-4000-8000-000000000002', 'leader', 'a1289000-0000-4000-8000-00000000000e');
select pg_temp.as_user('0a');
select public.team_leader_set('a1289000-0000-4000-8000-00000000000c', true);
select pg_temp.as_owner();
insert into public.door_teams (team_id, is_on, oks) values ('b1289000-0000-4000-8000-000000000001', true, '{"contracting":3,"onboarding":3,"calls":3,"policies":3}');
insert into public.save_teams (team_id, is_on) values ('b1289000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set is_on = true;
select public.team_people_sync('b1289000-0000-4000-8000-000000000001');   -- the members have their rows already
create function pg_temp.row_of(p text) returns public.team_people language sql security definer as $$ select * from public.team_people where team_id = 'b1289000-0000-4000-8000-000000000001' and name = p order by created_at limit 1 $$;
create function pg_temp.of_acc(a uuid) returns uuid language sql security definer as $$ select id from public.team_people where agent_id = a $$;
create function pg_temp.opens() returns int language sql security definer as $$ select count(*)::int from public.save_policies s join public.save_teams t using (team_id) where public.save_open(s, t) $$;
create function pg_temp.untold() returns int language sql security definer as $$ select count(*)::int from public.save_policies where team_id = 'b1289000-0000-4000-8000-000000000001' and told_at is null $$;
create function pg_temp.came(p jsonb, k text default 'contracting', n uuid[] default '{}', x uuid[] default '{}') returns uuid language sql security definer as $$ select public.eterna_add('b1289000-0000-4000-8000-000000000001', jsonb_build_object('id', gen_random_uuid()) || p, k, now(), case k when 'policies' then 'selling' else 'contracting' end, n, x) $$;

-- a. who may run what
select is((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('door_owner', 'eterna_may_be', 'eterna_on', 'eterna_turned', 'eterna_add', 'door_new', 'door_which', 'door_someone', 'eterna_tags', 'eterna_subs', 'eterna_people_json', 'eterna_person', 'eterna_set', 'eterna_line_seen')
   and has_function_privilege('authenticated', p.oid, 'execute')), 'eterna_line_seen, eterna_person, eterna_set', 'a1 signed in: only the three the page uses');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'eterna\_%' or p.proname in ('door_owner', 'door_new', 'door_which', 'door_someone')) and has_function_privilege('anon', p.oid, 'execute')), 0, 'a2 signed out: none'); select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'eterna\_%' or p.proname in ('door_owner', 'door_new', 'door_which', 'door_someone')) and coalesce(p.proconfig::text, '') !~ 'search_path'), 0, 'a3 each with a fixed search path');

-- b. one row each: by number, by email, by the name Eterna itself writes. Never by a name somebody has in Ohvara
select isnt(pg_temp.came('{"name":"Quinn Quiet","npn":"20019001","email":"P1289_Mail@example.invalid","as":["quinn quiet"]}'), null, 'b1 somebody new');
select is((pg_temp.row_of('Quinn Quiet')).out, 'eterna', 'b2 quietly');
select is(pg_temp.came('{"name":"Quinn Q. Quiet","npn":"20019001","as":["quinn q quiet"]}', 'onboarding'), (pg_temp.row_of('Quinn Quiet')).id, 'b3 the same license number is the same person');
select is(pg_temp.came('{"name":"Quinn Quiet","as":["quinn quiet"]}', 'policies'), (pg_temp.row_of('Quinn Quiet')).id, 'b4 so is the name Eterna writes for them');
select isnt(pg_temp.came('{"name":"Quinn Quiet","npn":"20019002","as":["quinn quiet"]}'), (pg_temp.row_of('Quinn Quiet')).id, 'b5 the same name with another number is somebody else');
select isnt(pg_temp.came('{"name":"Ben Agent","npn":"20019003","as":["ben agent"]}'), (select id from public.team_people where agent_id = 'a1289000-0000-4000-8000-00000000000b'), 'b6 a name somebody has in Ohvara proves nothing');
select is((select count(*)::int from public.team_people where team_id = 'b1289000-0000-4000-8000-000000000001' and name = 'Ben Agent'), 2, 'b7 so there are two, and the page asks');
select is(pg_temp.came('{"name":"  "}'), null, 'b8 nobody without a name'); select is(pg_temp.came('{"name":"Kim Couple","npn":"20019006","email":"p1289_both@example.invalid","as":["kim couple"]}'), (pg_temp.row_of('Kim Couple')).id, 'b8b Kim shares an email with somebody');
select is(pg_temp.came('{"name":"Nell Number","npn":"20019004","as":["nell number"]}'), (pg_temp.row_of('Nell Number')).id, 'b9 Nell, by her number'); select is(pg_temp.came('{"name":"Nora Name","npn":"20019005","as":["nora name"]}'), (pg_temp.row_of('Nora Name')).id, 'b10 Nora');
insert into public.save_policies (team_id, key, person_id, first, last1, carrier, product, word, cls, cls_on, sold_on, ap, open_on)
  select 'b1289000-0000-4000-8000-000000000001', 'P1289-' || i, (pg_temp.row_of('Quinn Quiet')).id, 'Client', 'A', 'Americo', 'Eagle Premier', 'EFF MISSED', 'missed', public.door_today(), public.door_today() - (i * 40), 1000, public.door_today() from generate_series(0, 2) i;

-- c. the page: they're apart from the team, and only its leaders see them
select pg_temp.as_user('0a');
create temp table page as select public.team_tracker() j;
select is(jsonb_path_exists((select j from page), '$.people[*] ? (@.name == "Quinn Quiet")'), false, 'c1 not in the team’s list');
select is((select jsonb_array_length(j #> '{eterna,people}') from page), 6, 'c2 all six are in Eterna’s own list');
select is((select j #> '{eterna,sums,all}' from page), '[3, 3000]'::jsonb, 'c3 what they submitted counts for the team');
select is((select j #> '{eterna,sums,month}' ->> 0 from page), '1', 'c4 this month is this month’s');
select is(jsonb_array_length(public.eterna_person((pg_temp.row_of('Quinn Quiet')).id) -> 'policies'), 3, 'c5 one person’s policies');
select is(public.eterna_person((pg_temp.row_of('Quinn Quiet')).id) #>> '{policies,0,product}', 'Eagle Premier', 'c6 with the product');
select is(pg_temp.opens(), 0, 'c7 none of it needs saving, for anybody');
-- the numbers mean what they say: only a contract that's out counts as waiting, and a policy Eterna gave another number is one policy
select pg_temp.as_owner(); savepoint nums;
update public.team_people set carriers = '[{"name":"Americo","status":"Completed"},{"name":"Foresters","status":"Sent to Producer"},{"name":"Aetna","status":"Sent to Carrier"},{"name":"Ethos","status":"Rejected"},{"name":"Corebridge","status":"Not Started"},{"name":"TransAmerica","status":"Discarded"},{"name":"North American","status":"N/A"},{"name":"Mutual of Omaha","status":"Partial"}]' where id = (pg_temp.row_of('Quinn Quiet')).id;
insert into public.save_policies (team_id, key, person_id, first, last1, carrier, product, word, cls, cls_on, sold_on, ap, open_on, gone_on) select team_id, 'P1289-old', person_id, first, last1, carrier, product, word, cls, cls_on, sold_on, ap, open_on, public.door_today() from public.save_policies where key = 'P1289-1';
select pg_temp.as_user('0a'); create temp table page2 as select x from jsonb_array_elements(public.team_tracker() #> '{eterna,people}') x where x ->> 'id' = (pg_temp.row_of('Quinn Quiet')).id::text;
select is((select x ->> 'done' from page2), '1', 'c7b done is Completed'); select is((select x ->> 'sent' from page2), '2', 'c7c waiting is only what was sent: never Rejected, Not Started, Discarded or N/A'); select is((select x -> 'part' from page2), '["Mutual of Omaha"]'::jsonb, 'c7d Partial is told apart, the team’s own rule says what it counts as');
select is(public.team_tracker() #> '{eterna,sums,all}', '[3, 3000]'::jsonb, 'c7e a policy with a new number still counts once'); select is(jsonb_array_length(public.eterna_person((pg_temp.row_of('Quinn Quiet')).id) -> 'policies'), 3, 'c7f and shows once');
select pg_temp.as_owner(); update public.save_policies set first = 'Other' where key = 'P1289-old'; select pg_temp.as_user('0a'); select is(public.team_tracker() #> '{eterna,sums,all}', '[4, 4000]'::jsonb, 'c7g another client’s policy that’s gone still counts: they submitted it');
select pg_temp.as_owner(); rollback to nums;
select pg_temp.as_user('0b'); create temp table q as select (pg_temp.row_of('Quinn Quiet')).id;
select throws_ok('select public.team_tracker()', null, null, 'c8 a member can’t open the list'); select throws_ok('select public.eterna_person((select id from q))', null, null, 'c9 nor one of them'); select throws_ok('select public.eterna_set((select id from q), ''follow'')', null, null, 'c10 nor follow them');
select pg_temp.as_user('0e'); select throws_ok('select public.eterna_person((select id from q))', null, null, 'c11 another team’s owner can’t'); select throws_ok('select public.eterna_set((select id from q), ''off'')', null, null, 'c12 nor take them off'); select throws_ok('select public.eterna_line_seen()', null, null, 'c13 nor close the line');

-- d. Follow them, its undo, and off the list
select pg_temp.as_user('0c');
select is(public.eterna_set((select id from q), 'follow') ->> 'ok', 'true', 'd1 a co-leader follows them'); select is((pg_temp.row_of('Quinn Quiet')).out, null, 'd2 on the list');
select is(public.team_tracker() #> '{eterna,fresh}', jsonb_build_array((select id from q)), 'd3 the page can still undo it'); select is(public.eterna_set((select id from q), 'follow') ->> 'ok', 'true', 'd4 twice is the same as once');
select is(pg_temp.opens(), 3, 'd5 now their policies need saving'); select is(pg_temp.untold(), 0, 'd6 and tomorrow’s morning notice skips what was open already');
select is(public.eterna_set((select id from q), 'quiet') ->> 'ok', 'true', 'd7 undo'); select is((pg_temp.row_of('Quinn Quiet')).out, 'eterna', 'd8 quiet again');
select is(public.eterna_set((select id from q), 'off') ->> 'ok', 'true', 'd9 off the list'); select is((pg_temp.row_of('Quinn Quiet')).out, 'left', 'd10 off'); select throws_ok('select public.eterna_set((select id from q), ''follow'')', null, null, 'd11 somebody who’s off isn’t followed by a late tap');
select is(public.eterna_set((select id from q), 'quiet') ->> 'ok', 'true', 'd12 that can be undone too'); select throws_ok('select public.eterna_set((select id from q), ''delete'')', null, null, 'd13 nothing else is an answer');
select pg_temp.as_owner(); update public.team_people set out = null, followed_at = now() - interval '2 days' where id = (select id from q); select pg_temp.as_user('0c');
select throws_ok('select public.eterna_set((select id from q), ''quiet'')', null, null, 'd14 two days later it can’t'); select pg_temp.as_owner(); update public.team_people set out = 'eterna', followed_at = null where id = (select id from q);

-- e. signing up later: by their email in Eterna or their license number. Never the name alone (P1284)
select public.agent_team_put('a1289000-0000-4000-8000-000000000011', 'b1289000-0000-4000-8000-000000000001', 'admin', 'a1289000-0000-4000-8000-00000000000a'); select public.team_people_sync('b1289000-0000-4000-8000-000000000001');
select is((select id from public.team_people where agent_id = 'a1289000-0000-4000-8000-000000000011'), (select id from q), 'e1 the email Eterna has and their first name: their own row, with a new last name too'); select is((select out from public.team_people where id = (select id from q)), null, 'e2 and it isn’t quiet any more');
select is((select count(*)::int from public.save_policies where person_id = (select id from q)), 3, 'e3 with everything on it');
select public.agent_team_put('a1289000-0000-4000-8000-000000000014', 'b1289000-0000-4000-8000-000000000001', 'admin', 'a1289000-0000-4000-8000-00000000000a'); select public.team_people_sync('b1289000-0000-4000-8000-000000000001');
select is((pg_temp.row_of('Kim Couple')).out, 'eterna', 'e3b two people can share an email: another first name is asked, not joined'); select is((pg_temp.row_of('Somebody Else')).out, null, 'e3c and whoever signed up has a row of their own');
update public.profiles set npn = '20019004' where id = 'a1289000-0000-4000-8000-000000000012'; select public.agent_team_put('a1289000-0000-4000-8000-000000000012', 'b1289000-0000-4000-8000-000000000001', 'admin', 'a1289000-0000-4000-8000-00000000000a'); select public.team_people_sync('b1289000-0000-4000-8000-000000000001');
select is((select string_agg(coalesce(out, 'in'), ',' order by out nulls first) from public.team_people where team_id = 'b1289000-0000-4000-8000-000000000001' and name = 'Nell Number'), 'in,eterna', 'e4 a license number somebody typed is public: two rows, and it’s asked');
update public.profiles set npn_status = 'verified' where id = 'a1289000-0000-4000-8000-000000000012'; select public.team_people_sync('b1289000-0000-4000-8000-000000000001');
select is((select string_agg(coalesce(out, 'in') || npn, ',') from public.team_people where team_id = 'b1289000-0000-4000-8000-000000000001' and name = 'Nell Number'), 'in20019004', 'e4b the registry has checked it: one row, by itself');
select public.agent_team_put('a1289000-0000-4000-8000-000000000013', 'b1289000-0000-4000-8000-000000000001', 'admin', 'a1289000-0000-4000-8000-00000000000a'); select public.team_people_sync('b1289000-0000-4000-8000-000000000001');
select is((select string_agg(coalesce(out, 'in'), ',' order by out nulls first) from public.team_people where team_id = 'b1289000-0000-4000-8000-000000000001' and name = 'Nora Name'), 'in,eterna', 'e5 only the name: two rows, never joined by itself');
select pg_temp.as_user('0a'); select is(public.team_people_same((pg_temp.row_of('Nora Name')).id, pg_temp.of_acc('a1289000-0000-4000-8000-000000000013'), true) is not null, true, 'e6 a leader says it’s one person'); select pg_temp.as_owner();
select is((select string_agg(coalesce(out, 'in') || coalesce(npn, ''), ',') from public.team_people where team_id = 'b1289000-0000-4000-8000-000000000001' and name = 'Nora Name'), 'in20019005', 'e7 one row, with the number');

-- f. gone from Eterna, and back
select public.eterna_tags('b1289000-0000-4000-8000-000000000001', 'contracting', '{"full":true}'); select is((select count(*)::int from public.team_people where eterna_gone is not null and team_id = 'b1289000-0000-4000-8000-000000000001'), 0, 'f1 one page without them proves nothing');
update public.team_people set eterna_seen = '{"contracting":"2026-01-01T00:00:00Z"}' where name = 'Ben Agent' and out = 'eterna'; select public.eterna_tags('b1289000-0000-4000-8000-000000000001', 'onboarding', '{"full":true}');
select is((select eterna_gone from public.team_people where name = 'Ben Agent' and out = 'eterna'), public.door_today(), 'f2 neither page has them: gone, and still there'); select public.eterna_tags('b1289000-0000-4000-8000-000000000001', 'contracting', jsonb_build_object('full', true, 'tags', jsonb_build_object((select id from public.team_people where name = 'Ben Agent' and out = 'eterna'), '{"as":["ben agent"],"npn":"20019003"}'::jsonb)));
select is((select eterna_gone from public.team_people where name = 'Ben Agent' and out = 'eterna'), null, 'f3 back the day Eterna has them again');

-- g. the owner of the sign-in is nobody's teammate; the line is read once each; nobody was told anything
select is(public.door_owner('b1289000-0000-4000-8000-000000000001') ->> 'npn', '20019000', 'g1 the owner is known'); select is(public.door_owner('b1289000-0000-4000-8000-000000000002'), null, 'g2 not for another team');
update public.door_teams set came = jsonb_build_object('at', now(), 'seen', '[]'::jsonb) where team_id = 'b1289000-0000-4000-8000-000000000001'; select pg_temp.as_user('0a'); select ok((public.team_tracker() #>> '{eterna,came}')::int >= 4, 'g3 the line has how many came in'); select public.eterna_line_seen(); select is(public.team_tracker() #>> '{eterna,came}', null, 'g4 closed: gone for them');
select pg_temp.as_user('0c'); select ok((public.team_tracker() #>> '{eterna,came}')::int >= 4, 'g5 the other leader still has it'); select pg_temp.as_owner();
update public.save_policies set moved_at = now() - interval '9 days', told_at = null where team_id = 'b1289000-0000-4000-8000-000000000001'; update public.team_people set out = 'eterna' where id = (select id from q); select public.save_daily();
select is((select count(*)::int from public.notifications where concat(title, ' ', detail, ' ', message) ~ 'Quinn|Quiet|Kim Couple'), 0, 'g6 the morning run tells nobody about somebody quiet');

-- h. two people with one name, and what says only the name: a question of its own, never settled along with somebody's number
create temp table max1 as select pg_temp.came('{"name":"Max Twin","npn":"20019101","as":["max twin"]}') id;
insert into public.door_asks (id, team_id, key, npn, name, options, rows) values ('e1289000-0000-4000-8000-000000000001', 'b1289000-0000-4000-8000-000000000001', 'max twin', '20019102', 'Max Twin', array[(select id from max1)], '{"contracting":{"day":"2026-12-29","row":{"name":"Max Twin"}}}'),
  ('e1289000-0000-4000-8000-000000000002', 'b1289000-0000-4000-8000-000000000001', 'max twin', null, 'Max Twin', array[(select id from max1)], '{"policies":{"day":"2026-12-29","row":{}}}');
select pg_temp.as_user('0a'); select is(public.door_ask_answer('e1289000-0000-4000-8000-000000000001', null) ->> 'new', 'true', 'h1 the other number is somebody new'); select pg_temp.as_owner();
select is((select count(*)::int from public.team_people where team_id = 'b1289000-0000-4000-8000-000000000001' and name = 'Max Twin'), 2, 'h2 two people, one name');
select is((select status from public.door_asks where id = 'e1289000-0000-4000-8000-000000000002'), 'open', 'h3 the name alone is still open'); select is((select cardinality(options) from public.door_asks where id = 'e1289000-0000-4000-8000-000000000002'), 2, 'h4 and both of them are answers to it');
select pg_temp.as_user('0a'); select is(public.team_tracker() #>> '{door,asks,0,which}', 'true', 'h5 the page asks which one'); select is(public.door_ask_answer('e1289000-0000-4000-8000-000000000002', null) ->> 'new', 'false', 'h6 not sure: nobody new'); select pg_temp.as_owner();
select is((select unsure from public.door_asks where id = 'e1289000-0000-4000-8000-000000000002'), true, 'h7 kept as not sure, so somebody else with that name brings it back'); select is((select unsure from public.door_asks where id = 'e1289000-0000-4000-8000-000000000001'), false, 'h8 the other one was a real answer');

-- i. what an account only typed is no proof, a leader's answer brings the license number with it, and an open question about a name covers whoever comes in under it
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', 'a1289000-0000-4000-8000-000000000015', 'authenticated', 'authenticated', 'p1289_open@example.invalid', null, '{"provider":"email","role":"agent"}', '{"full_name":"Olga Open"}', now(), now());
update public.profiles set role = 'agent', is_active = true, is_demo = false, npn = '20019202', npn_status = 'unchecked' where id = 'a1289000-0000-4000-8000-000000000015';
select public.agent_team_put('a1289000-0000-4000-8000-000000000015', 'b1289000-0000-4000-8000-000000000001', 'admin', 'a1289000-0000-4000-8000-00000000000a'); select public.team_people_sync('b1289000-0000-4000-8000-000000000001');
select isnt(pg_temp.came('{"name":"Olga Open","email":"p1289_open@example.invalid","as":["olga open"]}', 'onboarding'), pg_temp.of_acc('a1289000-0000-4000-8000-000000000015'), 'i1 an email they haven’t confirmed puts nothing of Eterna’s on their row');
select isnt(pg_temp.came('{"name":"Olga Open","npn":"20019202","as":["olga open two"]}'), pg_temp.of_acc('a1289000-0000-4000-8000-000000000015'), 'i2 nor does a license number they typed');
select is((select eterna_as from public.team_people where agent_id = 'a1289000-0000-4000-8000-000000000015'), '{}', 'i3 their row has nothing of it');
insert into public.door_asks (id, team_id, key, npn, name, options, rows) values ('e1289000-0000-4000-8000-000000000005', 'b1289000-0000-4000-8000-000000000001', 'olga open', '20019202', 'Olga Open', array[pg_temp.of_acc('a1289000-0000-4000-8000-000000000015')], '{}');
select pg_temp.as_user('0a'); select is(jsonb_path_query_first(public.team_tracker() #> '{door,asks}', '$[*] ? (@.id == "e1289000-0000-4000-8000-000000000005").options[0].typed'), 'true'::jsonb, 'i3b and the question says they only typed it'); select pg_temp.as_owner(); delete from public.door_asks where id = 'e1289000-0000-4000-8000-000000000005';
insert into public.team_people (id, team_id, name, step) values ('e1289000-0000-4000-8000-000000000031', 'b1289000-0000-4000-8000-000000000001', 'Pat Paper', 'selling');
insert into public.door_asks (id, team_id, key, npn, name, options, rows) values ('e1289000-0000-4000-8000-000000000003', 'b1289000-0000-4000-8000-000000000001', 'pat paper', '20019301', 'Pat Paper', '{e1289000-0000-4000-8000-000000000031}', '{}'), ('e1289000-0000-4000-8000-000000000004', 'b1289000-0000-4000-8000-000000000001', 'sky alone', null, 'Sky Alone', '{e1289000-0000-4000-8000-000000000031}', '{}');
select pg_temp.as_user('0a'); select is(public.door_ask_answer('e1289000-0000-4000-8000-000000000003', 'e1289000-0000-4000-8000-000000000031') ->> 'ok', 'true', 'i4 a leader says it’s them'); select pg_temp.as_owner();
select is((select npn || (eterna_seen ? 'npn')::text from public.team_people where id = 'e1289000-0000-4000-8000-000000000031'), '20019301true', 'i5 their license number is on the row at once, and it’s Eterna’s own');
select isnt(pg_temp.came('{"name":"Pat Paper","npn":"20019302","as":["pat paper"]}'), 'e1289000-0000-4000-8000-000000000031', 'i6 so the other Pat with another number is somebody else');
create temp table sky as select pg_temp.came('{"name":"Sky Alone","npn":"20019401","as":["sky alone"]}') id; select is((select options from public.door_asks where id = 'e1289000-0000-4000-8000-000000000004'), array['e1289000-0000-4000-8000-000000000031'::uuid, (select id from sky)], 'i7 an open question about that name offers them too');
-- j. a leader wrote them down, they applied with another phone, then signed up: one person. By the phone and the email, never by the name alone
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, now(), '{"provider":"email","providers":["email"],"role":"agent"}', jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1289000-0000-4000-8000-000000000016'::uuid, 'p1289_line@example.invalid', 'Lena Lineson'), ('a1289000-0000-4000-8000-000000000017'::uuid, 'p1289_only@example.invalid', 'Nina Nameson')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, phone = case when full_name = 'Lena Lineson' then '+12145550161' else '+12145550171' end where id in ('a1289000-0000-4000-8000-000000000016', 'a1289000-0000-4000-8000-000000000017');
insert into public.team_people (team_id, name, phone, step) values ('b1289000-0000-4000-8000-000000000001', 'Lena Lineson', '+12145550161', 'exam'), ('b1289000-0000-4000-8000-000000000001', 'Nina Nameson', null, 'exam');
insert into public.team_applications (team_id, first_name, last_name, email, phone, state, licensed, status, stage) values
  ('b1289000-0000-4000-8000-000000000001', 'Lena', 'Lineson', 'p1289_line@example.invalid', '+12145550162', 'TX', false, 'pending', 'studying'), ('b1289000-0000-4000-8000-000000000001', 'Nina', 'Nameson', 'p1289_only@example.invalid', '+12145550172', 'TX', false, 'pending', 'studying');
select public.team_people_sync('b1289000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.team_people where name = 'Lena Lineson'), 2, 'j1 they applied: only the name is the same, so it’s a row of its own and the page asks');
select public.agent_team_put('a1289000-0000-4000-8000-000000000016', 'b1289000-0000-4000-8000-000000000001', 'admin', null), public.agent_team_put('a1289000-0000-4000-8000-000000000017', 'b1289000-0000-4000-8000-000000000001', 'admin', null);
select public.team_people_sync('b1289000-0000-4000-8000-000000000001');
select is((select jsonb_agg(jsonb_build_array(agent_id is not null, application_id is not null, step)) from public.team_people where name = 'Lena Lineson'), '[[true, true, "exam"]]', 'j2 they sign up with the email of one and the phone of the other: one row, as far as the furthest of them');
select is((select count(*)::int from public.team_people where name = 'Nina Nameson'), 2, 'j3 a line with nothing but the name still isn’t joined by itself');
-- k. two people with one name in Eterna, a leader said which, and that one deletes their account: it still isn't the other one
insert into public.team_people (id, team_id, name, step, out, eterna_as, npn) values ('e1289000-0000-4000-8000-000000000041', 'b1289000-0000-4000-8000-000000000001', 'Toni Twinson', 'selling', 'eterna', '{toni twinson}', '20019411'), ('e1289000-0000-4000-8000-000000000042', 'b1289000-0000-4000-8000-000000000001', 'Toni Twinson', 'selling', 'eterna', '{toni twinson}', '20019412'), ('e1289000-0000-4000-8000-000000000043', 'b1289000-0000-4000-8000-000000000001', 'Toni Other', 'selling', null, '{}', null);
insert into public.door_asks (id, team_id, key, npn, name, options, rows, status, person_id, answered_at) values
  ('e1289000-0000-4000-8000-000000000051', 'b1289000-0000-4000-8000-000000000001', 'toni twinson', null, 'Toni Twinson', '{e1289000-0000-4000-8000-000000000041,e1289000-0000-4000-8000-000000000042}', '{"policies":{"n":2}}', 'answered', 'e1289000-0000-4000-8000-000000000041', now()),
  ('e1289000-0000-4000-8000-000000000052', 'b1289000-0000-4000-8000-000000000001', 'toni twinson', '20019411', 'Toni Twinson', '{e1289000-0000-4000-8000-000000000041,e1289000-0000-4000-8000-000000000042}', '{}', 'answered', 'e1289000-0000-4000-8000-000000000041', now()),
  ('e1289000-0000-4000-8000-000000000053', 'b1289000-0000-4000-8000-000000000001', 't twinson', null, 'T Twinson', '{e1289000-0000-4000-8000-000000000041,e1289000-0000-4000-8000-000000000043}', '{}', 'answered', 'e1289000-0000-4000-8000-000000000041', now()),
  ('e1289000-0000-4000-8000-000000000054', 'b1289000-0000-4000-8000-000000000001', 'toni t', null, 'Toni T', '{e1289000-0000-4000-8000-000000000041,e1289000-0000-4000-8000-000000000042}', '{}', 'open', null, null);
select public.account_clear_person('e1289000-0000-4000-8000-000000000041', (select p from public.profiles p where id = 'a1289000-0000-4000-8000-000000000016'), true);
select is((select jsonb_agg(jsonb_build_array(name, npn, person_id, status, unsure, rows, options) order by id) from public.door_asks where id between 'e1289000-0000-4000-8000-000000000051' and 'e1289000-0000-4000-8000-000000000054'), '[["Toni Twinson", null, null, "answered", false, {}, ["e1289000-0000-4000-8000-000000000042"]]]', 'k1 the one question both names were in says “someone else” now, the others are gone');
select is((select jsonb_build_array(out, name, npn, eterna_as, eterna_seen) from public.team_people where id = 'e1289000-0000-4000-8000-000000000041'), '["left", "Deleted user", null, [], {}]', 'k2 and nothing Eterna said is left on the row of whoever deleted it');
select is((select jsonb_build_array(out, name, npn) from public.team_people where id = 'e1289000-0000-4000-8000-000000000042'), '["eterna", "Toni Twinson", "20019412"]', 'k3 the other one is as they were');
-- a leader said "someone else", and the read that brings them in says who it isn't: never put on that one by the name after all
insert into public.door_runs (id, team_id, kind, run, day, status, items) values
  ('e1289000-0000-4000-8000-000000000061', 'b1289000-0000-4000-8000-000000000001', 'policies', 'p1289-not', current_date, 'waiting', '[{"p":"e1289000-0000-4000-8000-000000000044","new":{"id":"e1289000-0000-4000-8000-000000000044","name":"Toni Twinson","as":["toni twinson"],"not":["e1289000-0000-4000-8000-000000000042"]}}]'),
  ('e1289000-0000-4000-8000-000000000062', 'b1289000-0000-4000-8000-000000000001', 'policies', 'p1289-any', current_date, 'waiting', '[{"p":"e1289000-0000-4000-8000-000000000045","new":{"id":"e1289000-0000-4000-8000-000000000045","name":"Sky Alone","as":["sky alone"]}}]');
select is(public.door_new('e1289000-0000-4000-8000-000000000061'), '[{"p":"e1289000-0000-4000-8000-000000000044","new":true}]', 'k4 “someone else” is a row of its own, also when somebody here has that very name');
select is(public.door_new('e1289000-0000-4000-8000-000000000062'), '[]', 'k5 without that answer the name Eterna has for them is enough'); select is((select items #>> '{0,p}' from public.door_runs where id = 'e1289000-0000-4000-8000-000000000062'), (select id::text from sky), 'k6 and the read is about the row they have');
-- l. "Follow them" and its undo ring nobody's bell. An account under another last name than Eterna writes: the row goes by the account's, and goes with it when it's deleted
insert into public.app_settings default values on conflict do nothing; update public.app_settings set delete_clears_all = true;
insert into public.team_ai (team_id, is_on, cfg) values ('b1289000-0000-4000-8000-000000000001', true, '{"tracker_notes": true}') on conflict (team_id) do update set is_on = true, cfg = excluded.cfg;
insert into public.team_people (id, team_id, name, step, out, eterna_as, eterna_new, eterna_seen, npn, email, program, carriers, created_at) values ('e1289000-0000-4000-8000-000000000071', 'b1289000-0000-4000-8000-000000000001', 'Ida Maiden', 'contracting', 'eterna', '{ida maiden}', now() - interval '30 days', '{"npn":true,"contracting":"2026-12-01T14:00:00Z"}', '20019471', 'p1289_ida@example.invalid', 'Limitless', '[{"name":"Americo","status":"Completed"}]', now() - interval '30 days');
insert into public.team_people (id, team_id, name, step) values ('e1289000-0000-4000-8000-000000000072', 'b1289000-0000-4000-8000-000000000001', 'Cole Onteam', 'studying');
select pg_temp.as_user('0a');
select public.eterna_set('e1289000-0000-4000-8000-000000000071', 'follow'); select public.eterna_set('e1289000-0000-4000-8000-000000000071', 'quiet');
select pg_temp.as_owner();
update public.team_people set step = 'contracting' where id = 'e1289000-0000-4000-8000-000000000072';
select is((select jsonb_agg(jsonb_build_array(right(person_id::text, 2), kind)) from public.team_tracker_news where person_id in ('e1289000-0000-4000-8000-000000000071', 'e1289000-0000-4000-8000-000000000072')), '[["72", "step"]]', 'l1 followed and undone: no leader hears that; somebody on the team who moves a step: they do');
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', 'a1289000-0000-4000-8000-000000000027', 'authenticated', 'authenticated', 'p1289_ida@example.invalid', now(), '{"provider":"email","providers":["email"],"role":"agent"}', '{"full_name":"Ida Newlast"}', now(), now());
update public.profiles set role = 'agent', is_active = true, is_demo = false where id = 'a1289000-0000-4000-8000-000000000027';
select public.agent_team_put('a1289000-0000-4000-8000-000000000027', 'b1289000-0000-4000-8000-000000000001', 'link', 'a1289000-0000-4000-8000-000000000027');
select public.team_people_sync('b1289000-0000-4000-8000-000000000001');
select is((select jsonb_agg(jsonb_build_array(right(id::text, 2), name, aliases, out, eterna_as, npn)) from public.team_people where agent_id = 'a1289000-0000-4000-8000-000000000027'), '[["71", "Ida Newlast", ["Ida Maiden"], null, ["ida maiden"], "20019471"]]', 'l2 signed up under another last name with the email Eterna has: that row, by their own name now');
select is((select count(*)::int from public.team_tracker_news where person_id = 'e1289000-0000-4000-8000-000000000071'), 0, 'l3 and nobody’s bell says they moved a step');
select public.account_delete('a1289000-0000-4000-8000-000000000027');
select is((select jsonb_build_array(name, aliases, out, npn, email, program, carriers, eterna_as, eterna_seen, eterna_new) from public.team_people where id = 'e1289000-0000-4000-8000-000000000071'), '["Deleted user", [], "left", null, null, null, [], [], {}, null]', 'l4 they delete their account: nothing of theirs is left on it');
-- m. a read that brought in the second person with a name is undone: the name alone isn't the first one's word any more
insert into public.team_people (id, team_id, name, step, out, eterna_as, eterna_seen, eterna_new, npn) values ('e1289000-0000-4000-8000-000000000081', 'b1289000-0000-4000-8000-000000000001', 'Joss Double', 'selling', null, '{joss double jr,joss d}', '{"npn":true,"contracting":"2026-12-30T14:00:00Z"}', null, '20019481'), ('e1289000-0000-4000-8000-000000000082', 'b1289000-0000-4000-8000-000000000001', 'Joss Double Jr', 'contracting', 'eterna', '{joss double jr}', '{"npn":true,"contracting":"2026-12-30T14:00:00Z"}', now(), '20019482');
insert into public.door_runs (id, team_id, kind, run, day, status, at, items, before) values ('e1289000-0000-4000-8000-000000000083', 'b1289000-0000-4000-8000-000000000001', 'contracting', 'p1289-two', current_date, 'saved', now() + interval '1 minute', '[]', '[{"p":"e1289000-0000-4000-8000-000000000082","new":true}]');
select pg_temp.as_user('ad'); select public.door_run_undo('e1289000-0000-4000-8000-000000000083'); select pg_temp.as_owner();
select is((select jsonb_agg(jsonb_build_array(right(id::text, 2), eterna_as)) from public.team_people where id in ('e1289000-0000-4000-8000-000000000081', 'e1289000-0000-4000-8000-000000000082')), '[["81", ["joss d"]]]', 'm1 who came in with it is gone, and that name doesn’t mean the other one by itself');
select is((select jsonb_agg(jsonb_build_array(key, npn, name)) from public.door_others where npn = '20019482'), '[["joss double jr", "20019482", "Joss Double Jr"]]', 'm2 they’re in Eterna and not here again, and that’s where it says so');
select * from finish();
rollback;
