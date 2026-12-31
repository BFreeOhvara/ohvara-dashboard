-- p1288_ghost — look-only test accounts: one reads what a leader of our own team reads, saves nothing, and is nowhere (414_p1288_ghost).
-- RUN: `npm run test:sql -- supabase/tests/p1288_ghost.sql` (PGlite, in memory). Never against live.
-- It reads the database as it is after every migration, so a new function that writes without the guard fails here (part e).
begin;
update public.app_settings set same_for_all = false where id = 1;   -- P1288: a new team starts with everything on; this file turns on its own
create extension if not exists pgtap with schema extensions;
select no_plan();

-- Lee owns Saint Imperial, Ross co-leads and has nothing of his own, Ben is on it, Cara only has a row on the list. Tess owns the test team.
-- Olly is Ohvara's owner (an admin), Ada another admin, Vera a VA. Gus is the look-only account.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, 'old-hash-' || u.name,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now() - interval '90 days', now()
  from (values ('a1288000-0000-4000-8000-00000000000a'::uuid, 'p1288_lee@example.invalid', 'Lee Leader'), ('a1288000-0000-4000-8000-00000000000c'::uuid, 'p1288_ross@example.invalid', 'Ross Colead'),
               ('a1288000-0000-4000-8000-00000000000b'::uuid, 'p1288_ben@example.invalid', 'Ben Agent'), ('a1288000-0000-4000-8000-00000000000f'::uuid, 'p1288_tess@example.invalid', 'Tess Tester'),
               ('a1288000-0000-4000-8000-0000000000ad'::uuid, 'p1288_olly@example.invalid', 'Olly Owner'), ('a1288000-0000-4000-8000-0000000000aa'::uuid, 'p1288_ada@example.invalid', 'Ada Admin'),
               ('a1288000-0000-4000-8000-0000000000fa'::uuid, 'p1288_vera@example.invalid', 'Vera Va'), ('a1288000-0000-4000-8000-0000000000ee'::uuid, 'p1288_gus@example.invalid', 'Gus Ghost')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/New_York', billing_status = 'none' where id::text like 'a1288000-%';
update public.profiles set role = 'admin', timezone = 'Pacific/Honolulu', also_writes_business = true, is_owner = true where id = 'a1288000-0000-4000-8000-0000000000ad';
update public.profiles set role = 'admin' where id = 'a1288000-0000-4000-8000-0000000000aa';
update public.profiles set role = 'fulfillment' where id = 'a1288000-0000-4000-8000-0000000000fa';
update public.profiles set timezone = 'America/Los_Angeles' where id = 'a1288000-0000-4000-8000-0000000000ee';   -- its own clock, not the team's
-- who asks: the last two characters of the id. A sign-in carries when it was made (iat)
create function pg_temp.be(p text, signed timestamptz default now() + interval '1 hour') returns void language sql as $$
  select set_config('request.jwt.claims', (jsonb_build_object('sub', 'a1288000-0000-4000-8000-0000000000' || p, 'role', 'authenticated') || case when signed is null then '{}'::jsonb else jsonb_build_object('iat', floor(extract(epoch from signed))::bigint) end)::text, true),
         set_config('role', 'authenticated', true) $$;
create function pg_temp.own() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
-- Ask something as somebody. What comes back, or why not. An answer that turned the request read-only stays inside it, like on the real thing
create function pg_temp.ask(p text, q text, signed timestamptz default now() + interval '1 hour') returns text language plpgsql as $$
declare r text; h text; m text; c text;
begin
  perform pg_temp.be(p, signed);
  begin perform public.session_guard(); execute q into r;
  exception when others then get stacked diagnostics h = pg_exception_hint, m = message_text, c = returned_sqlstate; r := 'NO ' || c || ' ' || m || case when coalesce(h, '') <> '' then ' [' || h || ']' else '' end; end;
  perform pg_temp.own(), set_config('ohvara.ghost_saves', '', true);   -- on the real thing every request starts fresh
  return r;
end $$;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('a1288000-0000-4000-8000-0000000000' || p)::uuid $$;
-- the same words, whoever asked: their own id and name read as "me"
create function pg_temp.same(p text, t text) returns text language sql as $$
  select replace(replace(replace(t, 'a1288000-0000-4000-8000-0000000000' || p, 'ME'), (select full_name from public.profiles where id = pg_temp.id(p)), 'MY NAME'), (select email from public.profiles where id = pg_temp.id(p)), 'MY EMAIL') $$;
-- rows written so far in this test, whatever the table
create function pg_temp.writes() returns bigint language sql as $$ select coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0)::bigint from pg_stat_xact_user_tables where schemaname in ('public', 'auth', 'storage') $$;

insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agency_settings (id) values (true) on conflict do nothing;
update public.agent_teams set active = false;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, is_test, created_at) values
  ('b1288000-0000-4000-8000-000000000001', 'Saint Imperial', pg_temp.id('0a'), pg_temp.id('0a'), 'house', 'active', true, false, now() - interval '1 year'),
  ('b1288000-0000-4000-8000-000000000002', 'CC Test Agency', pg_temp.id('0f'), pg_temp.id('0f'), 'house', 'active', true, true, now() - interval '2 years');
select public.agent_team_put(pg_temp.id('0a'), 'b1288000-0000-4000-8000-000000000001', 'leader', pg_temp.id('0a'));
select public.agent_team_put(pg_temp.id('0c'), 'b1288000-0000-4000-8000-000000000001', 'admin', pg_temp.id('0a'));
select public.agent_team_put(pg_temp.id('0b'), 'b1288000-0000-4000-8000-000000000001', 'admin', pg_temp.id('0a'));
select public.agent_team_put(pg_temp.id('0f'), 'b1288000-0000-4000-8000-000000000002', 'leader', pg_temp.id('0f'));
update public.agent_team_members set role = 'leader' where agent_id = pg_temp.id('0c');
-- everything the team can have is on
insert into public.team_ai (team_id, is_on, cfg) values ('b1288000-0000-4000-8000-000000000001', true, '{"tracker_notes": true}') on conflict (team_id) do update set is_on = true, cfg = excluded.cfg;
insert into public.team_tracker_settings (team_id, rules, imports, paths_on, own_updates) values ('b1288000-0000-4000-8000-000000000001', '{}', '{}', true, true) on conflict (team_id) do update set paths_on = true, own_updates = true;
insert into public.deal_teams (team_id, form_on) values ('b1288000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set form_on = true;
insert into public.team_news_settings (team_id, is_on) values ('b1288000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set is_on = true;
insert into public.handbook_teams (team_id, is_on, agency, ask_who) values ('b1288000-0000-4000-8000-000000000001', true, 'Eterna', 'Lee') on conflict (team_id) do update set is_on = true;
insert into public.idea_teams (team_id, is_on) values ('b1288000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set is_on = true;
insert into public.door_teams (team_id, is_on) values ('b1288000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set is_on = true;
insert into public.retention_teams (team_id, is_on) values ('b1288000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set is_on = true;
insert into public.save_teams (team_id, is_on) values ('b1288000-0000-4000-8000-000000000001', true) on conflict (team_id) do update set is_on = true;
insert into public.pay_teams (team_id, is_on, real_on) values ('b1288000-0000-4000-8000-000000000001', true, true) on conflict (team_id) do update set is_on = true, real_on = true;
insert into public.athena_people (agent_id, is_on) select pg_temp.id(x), true from unnest(array['0a', '0c', '0b', 'ee']) x on conflict (agent_id) do update set is_on = true;
insert into public.team_people (id, team_id, agent_id, name, step, handler) values
  ('c1288000-0000-4000-8000-000000000001', 'b1288000-0000-4000-8000-000000000001', pg_temp.id('0b'), 'Ben Agent', 'selling', pg_temp.id('0a')),
  ('c1288000-0000-4000-8000-000000000002', 'b1288000-0000-4000-8000-000000000001', null, 'Cara New', 'exam', pg_temp.id('0c')),
  ('c1288000-0000-4000-8000-000000000003', 'b1288000-0000-4000-8000-000000000002', null, 'Not Ours', 'exam', null);
insert into public.team_wa_senders (team_id, sender_key, wa_name) values ('b1288000-0000-4000-8000-000000000001', '+15125550401', 'benny'), ('b1288000-0000-4000-8000-000000000002', '+15125550402', 'other');
insert into public.team_wins (team_id, source_msg_id, sender_key, sender_name, ap, carrier, posted_at) values
  ('b1288000-0000-4000-8000-000000000001', 'p1288-w1', '+15125550401', 'benny', 1200, 'Aetna', now()),
  ('b1288000-0000-4000-8000-000000000002', 'p1288-w2', '+15125550402', 'other', 999, 'Aetna', now());
insert into public.team_news (team_id, title, body, by_id, by_name, count_from) values ('b1288000-0000-4000-8000-000000000001', 'Friday push', 'Two more each', pg_temp.id('0a'), 'Lee Leader', now());
insert into public.leads (id, business_name, contact_name, phone, lead_type, assigned_rep_id) values ('d1288000-0000-4000-8000-000000000001', 'x', 'Private Client', '+15125550499', 'general_life', pg_temp.id('0a'));
insert into public.pay_people (agent_id, levels) values (pg_temp.id('ad'), jsonb_build_array(jsonb_build_object('from', current_date - 60, 'level', 120, 'program', null)));
insert into public.team_applications (id, team_id, first_name, last_name, email, phone, state, licensed, years, assigned_to) values ('e1288000-0000-4000-8000-000000000001', 'b1288000-0000-4000-8000-000000000001', 'Rae', 'Recruit', 'p1288_rae@example.invalid', '+15125550410', 'TX', false, 'new', pg_temp.id('0c'));
insert into public.policies (id, agent_id, client_first_name, client_last_name, carrier_name, status, monthly_premium, created_at) values ('d1288000-0000-4000-8000-000000000002', pg_temp.id('0b'), 'Wanda', 'Client', 'Aetna', 'Submitted', 90, now());
-- what the look-only account leaves behind, so a list that would show it has something to show
insert into public.athena_messages (agent_id, role, text) values (pg_temp.id('ee'), 'you', 'how is the team doing');
insert into public.athena_usage (agent_id, model, micros) values (pg_temp.id('ee'), 'm', 4000);
insert into public.agent_presence (agent_id, seen_at) values (pg_temp.id('ee'), now()) on conflict do nothing;
insert into public.account_devices (user_id, session_id, kind, label) values (pg_temp.id('ee'), gen_random_uuid(), 'web', 'Chrome on Windows');
insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), pg_temp.id('ee'), now() - interval '9 days', now());
create temp table v (k text primary key, t text);
grant all on v to public;
create function pg_temp.keep(p text, x text) returns void language sql as $$ insert into v values ($1, $2) on conflict (k) do update set t = excluded.t $$;
create function pg_temp.g(p text) returns text language sql as $$ select t from v where k = $1 $$;
create function pg_temp.fails(q text) returns text language plpgsql as $$ begin execute q; return 'worked'; exception when others then return sqlerrm; end $$;

-- a. off until its password is new ------------------------------------------------------------------------------------------------
select is(pg_temp.fails($$select public.ghost_arm(pg_temp.id('0b'))$$), 'It is still on a team', 'a1 not somebody on a team');
select is(pg_temp.fails($$select public.ghost_arm(pg_temp.id('aa'))$$), 'Only an agent''s account can be the ghost', 'a2 never an admin');
select is(pg_temp.fails($$update public.profiles set ghost = true where id = pg_temp.id('0a')$$) like '%profiles_ghost_is_test%', true, 'a3 never without is_test, which is what keeps it out of every list');
select pg_temp.keep('hash', encrypted_password) from auth.users where id = pg_temp.id('ee');
select public.ghost_arm(pg_temp.id('ee'));
select is((select row(is_test, is_demo, ghost, ghost_real_at is null, billing_exempt, billing_status, role::text)::text from public.profiles where id = pg_temp.id('ee')), '(t,t,t,t,f,none,agent)', 'a4 locked: a test account, no real side, never an admin');
select ok((select encrypted_password from auth.users where id = pg_temp.id('ee')) not in (pg_temp.g('hash'), '') and not exists (select 1 from auth.sessions where user_id = pg_temp.id('ee')), 'a5 the old password is gone and it''s signed out everywhere');
select ok(pg_temp.ask('ee', 'select public.team_page()::text') like 'NO 42501%' and pg_temp.ask('ee', 'select public.team_tracker()::text') not like '%Cara New%' and pg_temp.ask('ee', 'select (public.my_team() -> ''team'')::text || (public.my_team() ->> ''leader'')') = 'nullfalse', 'a6 it reads nothing real yet');
select is(pg_temp.ask('ee', 'select public.ghost_open()::text'), 'false', 'a7 the same password doesn''t open it');
select ok(pg_temp.ask('ee', $$select public.set_my_data_view('real')::text$$) like 'NO %', 'a8 nor does the switch');
select ok(pg_temp.ask('ee', $$update public.profiles set ghost_real_at = now() where id = auth.uid()$$) like 'NO 42501%' and pg_temp.ask('0b', $$update public.profiles set ghost = true, is_test = true where id = auth.uid()$$) like 'NO 42501%', 'a9 nobody opens it or becomes one by hand');
select ok((select public.profile_sees_sample(p) from public.profiles p where id = pg_temp.id('ee')), 'a10 so it shows sample numbers');
select is((select count(*)::int from unnest(array['ghost_arm(uuid)', 'ghost_own()', 'ghost_real()', 'ghost_on(uuid,uuid)', 'team_leads(uuid,uuid)', 'real_me()', 'is_ghost(uuid)']) f, unnest(array['anon', 'authenticated']) r where has_function_privilege(r, 'public.' || f, 'execute')), 0, 'a11 nobody asks the helpers straight');
select is(pg_temp.ask('0a', 'select public.ghost_open()::text') || pg_temp.ask('ad', 'select public.ghost_open()::text'), 'falsefalse', 'a12 for everybody else it does nothing');

-- b. opened by a new password, for sign-ins from after it ----------------------------------------------------------------------------
update auth.users set encrypted_password = 'a-new-one' where id = pg_temp.id('ee');
select is(pg_temp.ask('ee', 'select public.ghost_open()::text'), 'true', 'b1 a new password opens it');
select is(pg_temp.ask('ee', 'select public.team_page() #>> ''{team,name}'''), 'Saint Imperial', 'b2 and there''s the team');
select ok(pg_temp.ask('ee', 'select public.team_page()::text', now() - interval '1 minute') like 'NO 42501%' and pg_temp.ask('ee', 'select public.team_page()::text', null) like 'NO 42501%', 'b3 not on a sign-in from before, or one that doesn''t say when');
select is(pg_temp.ask('ee', 'select public.my_pay()::text', now() - interval '1 minute'), null, 'b4 nor the pay page');
select ok(not (select public.profile_sees_sample(p) from public.profiles p where id = pg_temp.id('ee')), 'b5 real is what it opens on');
select pg_temp.ask('ee', $$select public.set_my_data_view('sample')::text$$);
select ok((select public.profile_sees_sample(p) from public.profiles p where id = pg_temp.id('ee')), 'b6 its switch: sample');
select pg_temp.ask('ee', $$select public.set_my_data_view('real')::text$$);
select ok(not (select public.profile_sees_sample(p) from public.profiles p where id = pg_temp.id('ee')), 'b7 and back');
select is(pg_temp.ask('0b', $$select public.set_my_data_view('sample')::text$$) like 'NO %', true, 'b8 an agent still has no switch');

-- c. what it reads is what a leader reads ---------------------------------------------------------------------------------------------
-- Every read that needs nothing to be asked, plus the ones about somebody. Asked by Ross (a co-leader with nothing of his own) and by the
-- look-only account: the same words, apart from who's asking. A read a leader gets later is in this list by itself.
select is(pg_temp.ask('ee', 'select public.team_page() ->> ''tz'''), 'America/New_York', 'c1 the team''s day, whatever its own clock says');
update public.profiles set timezone = 'America/New_York' where id = pg_temp.id('ee');
create temp table reads as
  select p.oid::regprocedure::text sig, case when p.proretset then format('select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text from public.%I() x', p.proname) else format('select public.%I()::text', p.proname) end q
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
     and p.pronargs - p.pronargdefaults = 0 and has_function_privilege('authenticated', p.oid, 'execute') and p.prosrc !~ 'public\.ghost_(guard|own)\(\)' and p.proname !~ '^ghost_';
insert into reads values
  ('team_stats 7', 'select public.team_stats(7)::text'), ('team_stats 90', 'select public.team_stats(90)::text'), ('retention_team last month', 'select public.retention_team((current_date - 40)::date)::text'),
  ('activity_day', 'select public.activity_day((now() at time zone ''America/New_York'')::date, null)::text'), ('activity_feed one person', format('select public.activity_feed((now() at time zone ''America/New_York'')::date, null, null, %L)::text', pg_temp.id('0b'))), ('activity_roll', 'select public.activity_roll(1)::text'),
  ('deal_get', $$select public.deal_get('d1288000-0000-4000-8000-000000000002')::text$$), ('interview_sheet', $$select public.interview_sheet('e1288000-0000-4000-8000-000000000001')::text$$),
  ('agent_activity_feed', $$select jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text from public.agent_activity_feed(now() - interval '30 days', now(), 'a1288000-0000-4000-8000-00000000000b', 50) x$$), ('recruit_open', $$select public.recruit_open('c1288000-0000-4000-8000-000000000002')::text$$), ('my_pay_products', $$select public.my_pay_products('Aetna')::text$$);
-- the same words, whoever asked
create function pg_temp.plain(t text) returns text language sql as $$ select regexp_replace(regexp_replace(t, '"me": "[0-9a-f-]{36}"', '"me": "ME"', 'g'), '"you": (true|false)', '"you": x', 'g') $$;
create temp table got as select sig, pg_temp.plain(pg_temp.ask('0c', q)) ross, pg_temp.plain(pg_temp.ask('ee', q)) gus from reads;
update got set ross = regexp_replace(ross, '"leader": (true|false)', '"leader": x', 'g'), gus = regexp_replace(gus, '"leader": (true|false)', '"leader": x', 'g') where sig like 'team_stats%';   -- there it means "this is you"
-- its own: who it is, its own link, address, phone and marks, and the pay page, which is the owner's (part d)
create temp table own_things (sig text primary key);
insert into own_things values ('get_my_profile()'), ('my_is_test()'), ('my_is_demo()'), ('join_team_view()'), ('leader_link()'), ('my_carrier_emails()'), ('my_payment_intake_address()'), ('my_deedstone_phone()'),
  ('my_launch_checks()'), ('my_pay(date)'), ('my_pay_grid(integer)'), ('my_pay_products'), ('team_news_mine()'), ('athena_facts()'), ('athena_home()'), ('activity_view()'), ('my_agent_settings()'), ('my_deals()'), ('my_standing_threads()');
select is((select string_agg(sig, ', ' order by sig) from got where gus is distinct from ross and sig not in (select sig from own_things)), null, 'c2 every other read: word for word the same');
select is((select string_agg(sig, ', ' order by sig) from got where sig in ('team_page()', 'team_tracker()', 'team_stats(integer)', 'team_stats 7', 'team_recruits()', 'team_ai_home(text)', 'team_tracker_asks(text)', 'team_live()', 'retention_team(date)', 'retention_on()', 'save_team()',
   'recruit_calls(timestamp with time zone,timestamp with time zone)', 'activity_day', 'my_team()', 'team_member_page()', 'my_team_place()', 'my_notification_list()', 'team_wa_roster()', 'team_join_link()', 'dialer_quote()', 'interview_sheet', 'my_deals()', 'handbook_mine()')
   and (gus is null or gus like 'NO %' or gus in ('[]', '{}', 'false', 'null'))), null, 'c3 and they really answer');
select ok(pg_temp.ask('ee', 'select public.team_tracker()::text') like '%Cara New%' and pg_temp.ask('ee', 'select public.team_tracker()::text') not like '%Not Ours%', 'c4 our team, never another one');
select is((select count(*)::int from unnest(array['leads', 'policies', 'messages', 'notifications', 'calls', 'appointments', 'direct_messages', 'agent_licenses']) t where pg_temp.ask('ee', format('select count(*)::text from public.%I', t)) <> '0'), 0, 'c5 nobody''s own leads, clients, messages or calls');
select ok((select bool_and(g.gus not like '%Private Client%' and g.gus not like '%5550499%') from got g where g.gus is not null), 'c6 nor inside any answer');

-- d. where a leader sees their own things, it's the owner's -----------------------------------------------------------------------------
select is(pg_temp.ask('ee', 'select public.my_pay()::text'), pg_temp.ask('ad', 'select public.my_pay()::text'), 'd1 the pay page: the owner''s, word for word');
select is(pg_temp.ask('ee', 'select public.my_pay() #>> ''{me,now,level}'''), '120', 'd2 with his level');
select ok(pg_temp.ask('ee', 'select public.my_pay_products(''Aetna'')::text') is not distinct from pg_temp.ask('ad', 'select public.my_pay_products(''Aetna'')::text'), 'd3 and his products');
select ok(pg_temp.ask('0c', 'select public.my_pay() #>> ''{me,now,level}''') is null, 'd4 a leader still sees only their own');

-- e. nobody sees it --------------------------------------------------------------------------------------------------------------------
select pg_temp.ask('ee', $$select public.device_sign_in('web', 'Chrome on Windows', 'here')::text$$), pg_temp.ask('ee', 'select public.presence_ping()::text');
create temp table seen as
  select r.sig, w.who, pg_temp.ask(w.who, r.q) said from reads r cross join unnest(array['0a', '0c', '0b', 'ad', 'aa', 'fa']) w(who);
select is((select string_agg(who || ' ' || sig, ', ' order by who, sig) from seen where said ~* 'a1288000-0000-4000-8000-0000000000ee|gus ghost|p1288_gus'), null, 'e1 not in anything the owner, a co-leader, an agent, an admin or a VA can ask');
select is((select count(*)::int from public.team_leaders('b1288000-0000-4000-8000-000000000001') l where l = pg_temp.id('ee')) + (select count(*)::int from public.agent_team_members where agent_id = pg_temp.id('ee')) + (select count(*)::int from public.team_people where agent_id = pg_temp.id('ee')), 0, 'e2 in no list of leaders, members or people');
select is((select count(*)::int from public.profiles p where p.id = pg_temp.id('ee') and public.profile_listed(p.id)), 0, 'e3 not one of the accounts that are listed');
select is(public.agent_team_led_by(pg_temp.id('ee')), null, 'e4 when a job or somebody else asks, it leads nothing');
select is((select count(*)::int from public.notifications n where to_jsonb(n)::text ~* 'gus ghost|a1288000-0000-4000-8000-0000000000ee'), 0, 'e5 and nobody got an alert because of it');
select is((select seen_at from public.agent_presence where agent_id = pg_temp.id('ee')), now(), 'e6 being there leaves no mark of who''s online');

-- Every function and every table somebody signed in can ask, as each kind of person. A new list that has it fails here. Each call is taken back before the next
create function pg_temp.nowhere(p text) returns text language plpgsql as $f$
declare f record; a text[]; ty text; q text; r text; hits text[] := '{}'; me constant text := 'Gus Ghost|p1288_gus|' || pg_temp.id('ee');
begin
  for f in select x.proname, x.pronargs n, x.pronargdefaults d, string_to_array(x.proargtypes::text, ' ')::oid[] ty from pg_proc x where x.pronamespace = 'public'::regnamespace and x.prokind = 'f'
             and x.prorettype not in ('trigger'::regtype, 'void'::regtype, 'event_trigger'::regtype) and has_function_privilege('authenticated', x.oid, 'execute') loop
    for filled in 0..1 loop
      if (filled = 0 and f.n > f.d) or (filled = 1 and f.n = 0) then continue; end if;
      a := '{}';
      if filled = 1 then for i in 1..f.n loop ty := format_type(f.ty[i], null);
        a := a || case when ty = 'uuid' then quote_literal('b1288000-0000-4000-8000-000000000001') || '::uuid' when ty = 'jsonb' then '''{}''::jsonb' when ty in ('integer', 'bigint', 'smallint', 'numeric') then '40::' || ty
          when ty = 'date' then '(current_date - 7)' when ty like 'timestamp%' then '(now() - interval ''7 days'')::' || ty when ty = 'boolean' then 'false' else 'null::' || ty end; end loop; end if;
      q := format('select string_agg(x::text, E''\n'') from (select * from public.%I(%s) limit 3000) x', f.proname, array_to_string(a, ', ')); r := null;
      begin perform pg_temp.be(p); execute q into r; raise exception 'back' using errcode = 'P0B0B'; exception when sqlstate 'P0B0B' then null; when others then r := null; end;
      perform pg_temp.own(), set_config('ohvara.ghost_saves', '', true);
      if r ~ me then hits := hits || f.proname::text; end if;
    end loop;
  end loop;
  for f in select c.oid, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v') and c.relname <> 'admin_audit_log' and has_any_column_privilege('authenticated', c.oid, 'select') loop
    select format('select string_agg(x::text, '','') from (select %s from public.%I) x', string_agg(quote_ident(attname), ', '), f.relname) into q from pg_attribute where attrelid = f.oid and attnum > 0 and not attisdropped and has_column_privilege('authenticated', attrelid, attnum, 'select');
    r := null; begin perform pg_temp.be(p); execute q into r; exception when others then r := null; end; perform pg_temp.own();
    if r ~ me then hits := hits || ('table ' || f.relname); end if;
  end loop;
  return nullif(array_to_string(array(select distinct unnest(hits) order by 1), ', '), '');
end $f$;
select is(pg_temp.nowhere(u), null, 'e-' || who || ' has it in no answer and no table') from (values ('0a', 'the leader'), ('0c', 'a co-leader'), ('0b', 'an agent'), ('0f', 'another team''s leader'), ('fa', 'a VA'), ('aa', 'an admin'), ('ad', 'the owner')) x(u, who);
select is(pg_temp.nowhere('ee') is not null, true, 'e-itself does find itself, so the check can see');

-- f. everything that writes has the guard -----------------------------------------------------------------------------------------------
-- From the database itself: every function people can call that writes, sends or asks somebody, or that calls one that does. A new one
-- without the guard fails here. Two short lists stay open, each with why.
create temp table fn as
  select p.oid, p.proname n, p.oid::regprocedure::text sig, p.prorettype = 'trigger'::regtype trg, p.proisstrict strict, p.prosrc src,
         -- a comment or a text ends where it ends: whichever starts first
         regexp_replace(p.prosrc, '/\*.*?\*/|--[^\n]*|''(?:[^'']|'''')*''', ' ', 'g') code, regexp_replace(p.prosrc, '/\*.*?\*/|--[^\n]*', ' ', 'g') words
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f';
create temp table writes_ as
  select oid, n from fn where code ~* '\minsert\s+into\M|\mdelete\s+from\M|\mmerge\s+into\M|\mtruncate\M|\mupdate\s+(only\s+)?[a-z_."]+(\s+(as\s+)?[a-z_]+)?\s+set\M|\m(net|vault|cron|realtime|pgmq)\.[a-z_]+\s*\(|\mpg_notify\s*\('
     or code ~* '\mexecute\M' and words ~* '\minsert\s+into\M|\mdelete\s+from\M|\mupdate\s+[%a-z_."]+\s+set\M';
create temp table calls_ as select distinct f.oid, m[1] callee from fn f, regexp_matches(f.code, '\m([a-z_][a-z0-9_]*)\s*\(', 'g') m where m[1] <> f.n and exists (select 1 from fn g where g.n = m[1]);
do $$ declare k int; begin
  loop
    insert into writes_ select distinct f.oid, f.n from calls_ c join fn f on f.oid = c.oid where c.callee in (select n from writes_) and not exists (select 1 from writes_ w where w.oid = f.oid);
    get diagnostics k = row_count; exit when k = 0;
  end loop;
end $$;
create temp table open_ (sig text primary key, why text);
insert into open_ values
  -- its own settings and its own talk with Athena do save (they start with ghost_own())
  ('device_sign_in(text,text,text)', 'own'), ('save_my_profile(jsonb)', 'own'), ('save_my_agent_settings(jsonb)', 'own'), ('set_my_data_view(text)', 'own'), ('notifications_mark_read(uuid[])', 'own'), ('set_notification_email(text,boolean)', 'own'),
  ('set_notification_mute(text,boolean)', 'own'), ('set_push_enabled(boolean)', 'own'), ('push_register(text,text,text)', 'own'), ('push_report(text,text,text)', 'own'), ('push_unregister(text)', 'own'), ('mark_agent_intro(text)', 'own'),
  ('mark_app_arrival(text)', 'own'), ('dismiss_upgrade_nudge()', 'own'), ('athena_voice_set(boolean)', 'own'), ('athena_say(text)', 'own'), ('team_texts_read()', 'own'),
  -- a look that keeps a little something for other people, and nothing for this account
  ('team_tracker()', 'look'), ('team_ai_home(text)', 'look'), ('team_tracker_asks(text)', 'look'), ('leader_link()', 'look'), ('team_join_link()', 'look'), ('my_carrier_emails()', 'look'), ('my_payment_intake_address()', 'look'),
  ('join_team_view()', 'look'), ('team_news_read(uuid)', 'look'), ('presence_ping()', 'look'), ('save_takers(uuid,text)', 'look'), ('ghost_open()', 'look');
create temp table asked as select f.* from fn f join writes_ w using (oid) where not f.trg and has_function_privilege('authenticated', f.oid, 'execute');
select cmp_ok((select count(*)::int from asked), '>', 340, 'f1 the list is really there');
select is((select string_agg(sig, ', ' order by sig) from asked where src !~ 'public\.ghost_guard\(\)' and sig not in (select sig from open_)), null, 'f2 every function that writes starts with ghost_guard()  (new one? its first line: declare ghost_ boolean := public.ghost_guard();)');
select is((select string_agg(o.sig, ', ') from open_ o left join fn f on f.sig = o.sig where o.why = 'own' and coalesce(f.src, '') !~ 'public\.ghost_own\(\)'), null, 'f3 its own settings say so');

-- g. and really refuses: every one of them called, nothing written, nothing sent ------------------------------------------------------------
create temp table refused as
  select a.sig, pg_temp.ask('ee', format('select public.%I(%s)::text', a.n, (select string_agg('null::' || format_type(t, null), ', ' order by o) from unnest((select proargtypes from pg_proc where oid = a.oid)::oid[]) with ordinality u(t, o)))) said
    from asked a where a.src ~ 'public\.ghost_guard\(\)' and not a.strict;
select is((select string_agg(sig || ' ' || coalesce(said, 'nothing'), ', ' order by sig) from refused where said is distinct from 'NO 42501 This is real information, so nothing is saved from here. [ghost]'), null, 'g1 each one says the same sentence');
select cmp_ok((select count(*)::int from refused), '>', 310, 'g2 and that was all of them');
select is((select count(*)::int from refused r where pg_temp.ask('0b', 'select public.ghost_guard()::text') <> 'false'), 0, 'g3 for an agent the guard is nothing');
-- the few that need every answer filled in
select is((select string_agg(sig, ', ') from asked where strict and src ~ 'public\.ghost_guard\(\)' and pg_temp.ask('ee', case n when '-' then '' else format('select public.%I(%s)::text', n, (select string_agg(case format_type(t, null) when 'uuid' then 'gen_random_uuid()' when 'jsonb' then '''{}''::jsonb' when 'boolean' then 'true' when 'text' then '''x''::text'
  when 'integer' then '1' when 'text[]' then '''{}''::text[]' when 'uuid[]' then '''{}''::uuid[]' else 'null' end, ', ' order by o) from unnest((select proargtypes from pg_proc p where p.oid = asked.oid)::oid[]) with ordinality u(t, o))) end) not like '%[ghost]'), null, 'g4 nor do those');

-- h. what the app writes straight to a table, and files -----------------------------------------------------------------------------------
create temp table straight as
  select c.oid, c.relname t, x.op, (select quote_ident(a.attname) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attidentity = '' and has_column_privilege('authenticated', c.oid, a.attnum, 'update') order by a.attnum limit 1) col
    from pg_class c cross join (values ('INSERT', 'a'), ('UPDATE', 'w'), ('DELETE', 'd')) x(op, cmd)
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'profiles'   -- its own name and picture do save
     and (has_table_privilege('authenticated', c.oid, x.op) or x.op <> 'DELETE' and has_any_column_privilege('authenticated', c.oid, x.op))
     -- a rule that lets somebody in who isn't an admin (this account never is one)
     and exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polcmd in ('*', x.cmd) and p.polpermissive
       and regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), '\s', '', 'g') !~ '^(is_admin\(\)|\(EXISTS\(SELECT1FROMprofiles(p)?WHERE\(\((p|profiles)\.id=auth\.uid\(\)\)AND\((p|profiles)\.role=''admin''::user_role\)\)\)\))+$');
select cmp_ok((select count(*)::int from straight), '>', 30, 'h1 the tables somebody signed in can write to');
select is((select string_agg(distinct t, ', ') from straight s where not exists (select 1 from pg_trigger g where g.tgrelid = s.oid and g.tgname = 'ghost_stop')), null, 'h2 each has the stop  (new one? add it: see part 6 of 414)');
select is((select string_agg(t || ' ' || op || ' ' || coalesce(said, 'nothing'), ', ') from (select s.*, pg_temp.ask('ee', case op when 'INSERT' then format('insert into public.%I default values returning ''x''', t) when 'UPDATE' then format('update public.%I set %s = %s where false returning ''x''', t, col, col) else format('delete from public.%I where false returning ''x''', t) end) said from straight s where op <> 'UPDATE' or col is not null) z
  where said is distinct from 'NO 42501 This is real information, so nothing is saved from here. [ghost]' and coalesce(said, '') not like 'NO 42501 permission denied%'), null, 'h3 and stops it');
select is(pg_temp.ask('0b', 'update public.leads set contact_name = contact_name where false returning ''x''') is null, true, 'h4 an agent isn''t stopped');
insert into storage.buckets (id, name) values ('avatars', 'avatars'), ('p1288', 'p1288') on conflict do nothing;
create policy p1288_all on storage.objects for all to authenticated using (true) with check (true);   -- even where a rule would let it
select ok(pg_temp.ask('ee', $$insert into storage.objects (bucket_id, name) values ('p1288', 'x.pdf') returning name$$) like 'NO 42501%' and pg_temp.ask('ee', $$insert into storage.objects (bucket_id, name) values ('avatars', 'me.png') returning name$$) = 'me.png', 'h5 no files, but its own picture');
select is(pg_temp.ask('0b', $$insert into storage.objects (bucket_id, name) values ('p1288', 'ben.pdf') returning name$$), 'ben.pdf', 'h6 an agent''s file goes up');
select is(coalesce(pg_temp.ask('ee', $$delete from storage.objects where bucket_id = 'p1288' returning name$$), 'none') || coalesce(pg_temp.ask('ee', $$update storage.objects set metadata = '{}' where bucket_id = 'p1288' returning name$$), 'none'), 'nonenone', 'h7 and it can''t change or delete that one');

-- i. a function somebody forgets still can't write -----------------------------------------------------------------------------------------
create function public.p1288_forgot() returns text language plpgsql security definer set search_path = public as $$ begin
  if team_recruit_team() is null then return 'no team'; end if;
  insert into team_news (team_id, title, by_id, by_name, count_from) values (team_recruit_team(), 'Oops', auth.uid(), 'x', now()); return 'written'; end $$;
grant execute on function public.p1288_forgot() to authenticated;
select ok(pg_temp.ask('ee', 'select public.p1288_forgot()') like 'NO 25006%', 'i1 reading as a leader makes the whole request read-only');
select is(pg_temp.ask('0c', 'select public.p1288_forgot()'), 'written', 'i2 a real leader isn''t held back');

-- j. its own settings do save ---------------------------------------------------------------------------------------------------------------
select pg_temp.ask('ee', $$select public.save_my_profile('{"phone":"5125550477"}')::text$$);
select is((select phone from public.profiles where id = pg_temp.id('ee')), '+15125550477', 'j1 its phone number');
select ok(coalesce(pg_temp.ask('ee', format('select public.set_notification_mute(%L, true)::text', (select type from public.notification_types where fires and can_mute and 'agent' = any (roles) order by type limit 1))), '') not like 'NO %' and coalesce(pg_temp.ask('ee', 'select public.set_push_enabled(false)::text'), '') not like 'NO %', 'j2 its alerts');
select ok(pg_temp.ask('ee', $$select public.athena_say('How many are studying?')::text$$) not like 'NO %', 'j3 it can ask Athena');
select ok((select bool_and(coalesce(pg_temp.ask('ee', q), '') not like 'NO %') from unnest(array['select public.notifications_mark_read(null)::text', $$select public.mark_app_arrival('sheet_shown')::text$$, 'select public.athena_voice_set(false)::text', 'select public.team_texts_read()::text']) q), 'j4 and its own marks');
select is(pg_temp.ask('ee', $$update public.profiles set full_name = 'Gus Ghost' where id = auth.uid() returning full_name$$), 'Gus Ghost', 'j5 and its name');

-- k. who leads doesn't matter to it ------------------------------------------------------------------------------------------------------
select pg_temp.keep('before', pg_temp.ask('ee', 'select (public.team_page() - ''agents'')::text'));
update public.agent_team_members set role = 'member' where agent_id = pg_temp.id('0c');
select ok(pg_temp.ask('0c', 'select public.team_page()::text') like 'NO 42501%' and pg_temp.ask('ee', 'select (public.team_page() - ''agents'')::text') = pg_temp.g('before'), 'k1 a leader who stops leading loses the page, this account doesn''t');
update public.agent_team_members set role = 'leader' where agent_id = pg_temp.id('0c');
update public.profiles set is_active = false where id = pg_temp.id('ee');
select ok(pg_temp.ask('ee', 'select public.team_page()::text') like 'NO %', 'k2 turned off, it reads nothing');
update public.profiles set is_active = true where id = pg_temp.id('ee');
select public.ghost_arm(pg_temp.id('ee'));
select ok(pg_temp.ask('ee', 'select public.team_page()::text') like 'NO 42501%' and pg_temp.ask('ee', 'select public.ghost_open()::text') = 'false', 'k3 locked again, it waits for a new password again');

-- l. talking with Athena: she reads as it does, on a talk that began after its password was new -----------------------------------------------
update auth.users set encrypted_password = 'another-new-one' where id = pg_temp.id('ee');
select is(pg_temp.ask('ee', 'select public.ghost_open()::text'), 'true', 'l1 open again');
update public.athena_people set is_on = true, voice_ok = true, voice_on = true where agent_id = pg_temp.id('ee');
insert into public.athena_calls (id, agent_id, at) values ('f1288000-0000-4000-8000-000000000001', pg_temp.id('ee'), now() + interval '1 minute'), ('f1288000-0000-4000-8000-000000000002', pg_temp.id('ee'), now() - interval '1 minute');
create function pg_temp.talk(c text, f text, a jsonb default '{}') returns text language plpgsql as $$ declare r text; begin
  begin r := public.athena_call_as(('f1288000-0000-4000-8000-00000000000' || c)::uuid, f, a)::text; exception when others then r := 'NO ' || sqlerrm; end; perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true); return r; end $$;
select ok(pg_temp.talk('1', 'team_tracker') like '%Cara New%', 'l2 she can look at the team');
select ok(pg_temp.talk('2', 'team_tracker') not like '%Cara New%', 'l3 not on a talk from before');
select is(pg_temp.talk('1', 'athena_todo_add', '{"p_text":"call Cara"}'), 'NO This is real information, so nothing is saved from here.', 'l4 and she writes nothing down for it');

-- m. the made-up team works with one leader: Casey, since this account is off it ---------------------------------------------------------------
select is(pg_temp.ask('ad', 'select public.admin_test_team() ->> ''second'''), null, 'm1 no second leader');
update public.profiles set email = 'test-leader-2@ohvara.internal' where id = pg_temp.id('0f');
select lives_ok('select public.test_team_fill()', 'm2 it fills with the one leader');
select is((select string_agg(distinct coalesce(p.handler::text, 'nobody'), ',') from public.team_people p where p.team_id = 'b1288000-0000-4000-8000-000000000002' and p.handler is distinct from pg_temp.id('0f') and p.handler is not null), null, 'm3 everybody is with that leader or nobody');
select is((select string_agg(agent_id::text || role, ',') from public.agent_team_members where team_id = 'b1288000-0000-4000-8000-000000000002'), pg_temp.id('0f') || 'leader', 'm4 one member, who leads');
select is(pg_temp.ask('ad', 'select (public.admin_test_team() ->> ''leader'') || coalesce(public.admin_test_team() ->> ''second'', '', no second'')'), 'Tess Tester, no second', 'm5 the admin''s card says so');
select public.team_ai_post(jsonb_build_object('team_id', p.team_id, 'leader_id', pg_temp.id('0f'), 'text', 'hi', 'day', current_date, 'cards', jsonb_build_array(jsonb_build_object('type', 'ask', 'ask_id', p.id || '|t')), 'asks', jsonb_build_array(jsonb_build_object('key', p.id || '|t',
  'ask', '{"answers":[{"id":"passed","label":"Passed","changes":[{"result":"passed"}]}]}'::jsonb || jsonb_build_object('person_id', p.id, 'text', 'Q'))))) from public.team_people p where p.name = 'Marcus Bell' and p.team_id = 'b1288000-0000-4000-8000-000000000002';
select is(pg_temp.ask('ad', 'select public.admin_test_team_answer() #>> ''{answered,by}'''), 'Tess Tester', 'm6 and its test answer comes from that leader');

select * from finish();
rollback;
