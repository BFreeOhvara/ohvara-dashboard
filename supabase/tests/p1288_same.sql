begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- P1288: the same switches for everybody. Ona has no team, Pia made her own account and hasn't paid, Lou will lead a new team, Gus an agency,
-- Tia is a test account, Oscar has led a team for years, Ada is an admin.
create function pg_temp.id(x text) returns uuid language sql immutable as $$ select ('a1289000-0000-4000-8000-0000000000' || x)::uuid $$;
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.id(u.x), 'authenticated', 'authenticated', 'p1288s_' || u.x || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('01', 'Ona Alone'), ('02', 'Pia Selfmade'), ('03', 'Lou Leader'), ('04', 'Gus Agency'), ('05', 'Tia Test'), ('06', 'Mel Member'), ('07', 'Oscar Old'), ('ad', 'Ada Admin')) u(x, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', signup_source = 'invite' where id::text like 'a1289000-%';
update public.profiles set signup_source = 'self', billing_status = 'none', billing_exempt = false where id = pg_temp.id('02');
update public.profiles set is_test = true where id = pg_temp.id('05');
update public.profiles set role = 'admin' where id = pg_temp.id('ad');
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
-- Old House was here before, with one switch turned off by hand and Eterna not connected
update public.app_settings set same_for_all = false, delete_stops_charges = false where id = 1; update public.agent_teams set active = false;
insert into public.agent_teams (id, name, leader_id, kind) values ('b1289000-0000-4000-8000-000000000001', 'Old House', pg_temp.id('07'), 'house');
insert into public.team_news_settings (team_id, is_on) values ('b1289000-0000-4000-8000-000000000001', false) on conflict (team_id) do update set is_on = false;
delete from public.athena_people where agent_id::text like 'a1289000-%';
update public.app_settings set same_for_all = true where id = 1;
create temp table was as select public.same_for_all_now() j;
create function pg_temp.ask(who text, q text) returns text language plpgsql as $$ declare r text; begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(who), 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
  begin execute q into r; exception when others then r := 'NO ' || sqlerrm; end;
  perform set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); return r; end $$;
create function pg_temp.on_(t uuid) returns text language sql as $$
  select concat_ws(',', case when (select is_on from public.athena_teams where team_id = t) then 'athena' end, case when (select form_on from public.deal_teams where team_id = t) then 'deals' end,
    case when (select is_on from public.team_news_settings where team_id = t) then 'news' end, case when public.tracker_notes_on(t) then 'leads' end, case when (select is_on from public.idea_teams where team_id = t) then 'ideas' end,
    case when (select paths_on from public.team_tracker_settings where team_id = t) then 'path' end, case when public.team_own_on(t) then 'own' end,
    case when (select is_on from public.handbook_teams where team_id = t) then 'handbook' end, case when (select is_on from public.retention_teams where team_id = t) then 'retention' end,
    case when (select is_on from public.save_teams where team_id = t) then 'saving' end, case when (select is_on and real_on from public.pay_teams where team_id = t) then 'pay' end,
    case when (select call_sheets_on from public.agent_teams where id = t) then 'SHEET' end, case when exists (select 1 from public.form_teams where team_id = t) then 'FORMS' end, case when (select wa_on from public.deal_teams where team_id = t) then 'WHATSAPP' end) $$;

-- 0. everybody who was here already, once --------------------------------------------------------------------------------------------------
select is(pg_temp.on_('b1289000-0000-4000-8000-000000000001'), 'athena,deals,leads,ideas,path,own', '01 a team that was here gets what was missing, and what it had off stays off');
select is((select jsonb_build_array(is_on, solo) from public.athena_people where agent_id = pg_temp.id('01')), '[true, true]', '02 so does an agent with no team');
select is((select string_agg(tbl, ',' order by tbl) from public.same_added where key in ('b1289000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001')), 'app_settings,athena_teams,deal_teams,idea_teams,team_ai,team_tracker_settings', '03 and it wrote down exactly what it turned on');
select is(public.same_for_all_now(), (select j from was), '04 a second time does nothing');

-- a. a new team starts with what Saint Imperial has ------------------------------------------------------------------------------------------
select ok(pg_temp.ask('ad', format('select public.admin_team_leader_set(%L, true, ''Lou House'')::text', pg_temp.id('03'))) not like 'NO %', 'a1 an admin makes Lou a Team Leader');
create function pg_temp.lou() returns uuid language sql as $$ select id from public.agent_teams where leader_id = pg_temp.id('03') $$;
select is(pg_temp.on_(pg_temp.lou()), 'athena,deals,news,leads,ideas,path,own', 'a2 everything but what needs Eterna, the call sheet, the forms robot and WhatsApp');
select is((select jsonb_build_array(is_on, solo, team_id = pg_temp.lou()) from public.athena_people where agent_id = pg_temp.id('03')), '[true,false,true]', 'a3 Lou has Athena through the team');
insert into public.agent_teams (id, name, leader_id, kind, status, active, plan_cents) values ('b1289000-0000-4000-8000-000000000004', 'Gus Agency', pg_temp.id('04'), 'agency', 'active', true, 29900);
select is(pg_temp.on_('b1289000-0000-4000-8000-000000000004'), 'athena,deals,news', 'a4 an agency starts with what an agency has');
update public.idea_teams set is_on = false where team_id = pg_temp.lou(); update public.deal_teams set form_on = false where team_id = pg_temp.lou();
select public.team_start_with(pg_temp.lou());
select is(pg_temp.on_(pg_temp.lou()), 'athena,news,leads,path,own', 'a5 what somebody turned off stays off');
update public.idea_teams set is_on = true where team_id = pg_temp.lou(); update public.deal_teams set form_on = true where team_id = pg_temp.lou();

-- b. Eterna: the day the team connects it -----------------------------------------------------------------------------------------------------
select ok(pg_temp.ask('ad', format('select public.door_set(%L, true)::text', pg_temp.lou())) not like 'NO %', 'b1 an admin turns Eterna on for the team');
select is(pg_temp.on_(pg_temp.lou()), 'athena,deals,news,leads,ideas,path,own,handbook,retention,saving,pay', 'b2 and everything that needs it is on');
select is((select jsonb_build_array(p.real_seen, l.actor = pg_temp.id('ad')) from public.pay_teams p left join public.admin_audit_log l on l.action = 'pay_real_on' and l.target_id = p.team_id::text where p.team_id = pg_temp.lou()), '[null, true]', 'b2 nobody sees a payment before the owner has looked, and it is in the log');
update public.retention_teams set is_on = false where team_id = pg_temp.lou();
select pg_temp.ask('ad', format('select public.door_set(%L, false)::text', pg_temp.lou())), pg_temp.ask('ad', format('select public.door_set(%L, true)::text', pg_temp.lou()));
select ok(pg_temp.on_(pg_temp.lou()) not like '%retention%', 'b3 off and on again: what was turned off stays off');

-- c. an agent with no team ------------------------------------------------------------------------------------------------------------------------
select is(pg_temp.ask('01', 'select public.athena_home() ->> ''on'''), 'true', 'c1 Ona has Athena from her first day');
select ok(pg_temp.ask('01', 'select public.athena_facts()::text') like '%"on_team": false%', 'c2 who reads her own things');
select is(pg_temp.ask('01', 'select (public.my_deals() - ''deals'' - ''sheets'' - ''name'')::text')::jsonb, '{"on": true, "team": false, "servicing": false, "discord": null, "whatsapp": false, "old_on": true}'::jsonb, 'c3 and Submit a deal, with no team');
select is((pg_temp.ask('01', format('select public.deal_submit(''d1289000-0000-4000-8000-000000000001'', %L)::text', json_build_object('first', 'Ida', 'last', 'Client', 'ap', 1200, 'carrier', 'Americo', 'approved', true, 'draft', current_date + 5)))::jsonb
            - 'at' - 'created_at' - 'policy_id' - 'draft'), '{"id": "d1289000-0000-4000-8000-000000000001", "status": "approved", "first": "Ida", "last": "Client", "phone": null, "ap": 1200, "carrier": "Americo", "product": null, "policy_number": null, "lead_id": null, "to_service": false, "discord": "off", "whatsapp": "off", "whatsapp_text": null, "old": null, "old_card": null}'::jsonb, 'c4 it saves, posts nowhere, and has no words for a team''s WhatsApp');
select is((select jsonb_build_array(team_id, win_id) from public.deals where agent_id = pg_temp.id('01')), '[null, null]', 'c5 no team and no team post on it');
select is((select count(*)::int from public.policies where agent_id = pg_temp.id('01') and client_first_name = 'Ida' and sale_ap = 1200), 1, 'c6 and it''s in her own numbers');
insert into public.deals (id, agent_id, status, first, last, ap, carrier, created_at) values ('d1289000-0000-4000-8000-000000000002', pg_temp.id('01'), 'waiting', 'Otto', 'Late', 900, 'Americo', now() - interval '4 days');
select ok((select prosrc from pg_proc where oid = 'public.deal_tick()'::regprocedure) like '%deal_ok(d.agent_id)%', 'c7 and she''s asked about one that waits, like everybody');
select is(pg_temp.ask('05', 'select public.athena_home() ->> ''on'''), 'false', 'c8 a test account doesn''t get her by itself');
select is(pg_temp.ask('05', 'select public.my_deals() ->> ''on'''), 'false', 'c9 nor the form');

-- d. a portal somebody made themselves and hasn't paid for ---------------------------------------------------------------------------------------
select is(pg_temp.ask('02', 'select public.is_locked_self_signup()::text'), 'true', 'd1 Pia''s portal is locked');
select is(pg_temp.ask('02', 'select public.athena_home() ->> ''on'''), 'false', 'd2 so Athena is asleep');
select ok(pg_temp.ask('02', 'select public.athena_say(''hi'')::text') like 'NO Athena isn''t on for you yet%', 'd3 and answers nothing');
select is(pg_temp.ask('02', 'select public.my_deals() ->> ''on'''), 'false', 'd4 no form either');
select ok(pg_temp.ask('02', 'select public.deal_submit(gen_random_uuid(), ''{}'')::text') like 'NO Submit a deal isn''t on for you yet%', 'd5 and the server says so');
update public.profiles set billing_status = 'active' where id = pg_temp.id('02');
select is(pg_temp.ask('02', 'select concat(public.athena_home() ->> ''on'', public.my_deals() ->> ''on'')'), 'truetrue', 'd6 paid: both are there');

-- e. joining and leaving --------------------------------------------------------------------------------------------------------------------------
create function pg_temp.mel() returns jsonb language sql as $$ select jsonb_build_array(is_on, solo, team_id is not null) from public.athena_people where agent_id = pg_temp.id('06') $$;
select is(pg_temp.mel(), '[true, true, false]', 'e1 Mel has no team');
select public.agent_team_put(pg_temp.id('06'), pg_temp.lou(), 'admin', pg_temp.id('ad'));
select is(pg_temp.mel(), '[true, false, true]', 'e2 joins: the team''s switch decides now');
select public.agent_team_put(pg_temp.id('06'), null, 'admin', pg_temp.id('ad'));
select is(pg_temp.mel(), '[true, true, false]', 'e3 leaves: keeps her');
update public.athena_teams set is_on = false where team_id = pg_temp.lou();
select public.agent_team_put(pg_temp.id('06'), pg_temp.lou(), 'admin', pg_temp.id('ad'));
select is(pg_temp.mel(), '[false, false, true]', 'e4 a team that has her off: off');
select public.agent_team_put(pg_temp.id('06'), null, 'admin', pg_temp.id('ad'));
select is(pg_temp.mel(), '[false, false, true]', 'e5 it doesn''t come on by leaving');
update public.athena_people set is_on = false where agent_id = pg_temp.id('01'); update public.athena_teams set is_on = true where team_id = pg_temp.lou();
select public.agent_team_put(pg_temp.id('01'), pg_temp.lou(), 'admin', pg_temp.id('ad'));
select is((select is_on from public.athena_people where agent_id = pg_temp.id('01')), false, 'e6 somebody an admin turned off stays off on a team');
select is(pg_temp.ask('01', 'select concat(public.my_deals() ->> ''on'', public.my_deals() ->> ''team'')'), 'truetrue', 'e7 and has the team''s form');

-- f. the page that says who has what, and the one switch back -------------------------------------------------------------------------------------------
select is(pg_temp.ask('ad', 'select (public.admin_whats_new() -> ''all'')::text')::jsonb - 'sheet' - 'licensed' - 'delete', '{"charges": true, "same": true, "oldcall": true, "athena": true, "deals": true}'::jsonb, 'f1 everyone has them, and no charges after a delete');
update public.deal_teams set form_on = false where team_id = pg_temp.lou();
select is(pg_temp.ask('ad', 'select public.admin_whats_new() -> ''all'' ->> ''deals'''), 'false', 'f2 one team without it: the teams are named instead');
update public.app_settings set same_for_all = false where id = 1;
insert into public.agent_teams (id, name, leader_id) values ('b1289000-0000-4000-8000-000000000009', 'Later House', pg_temp.id('06'));
select is(pg_temp.on_('b1289000-0000-4000-8000-000000000009'), '', 'f3 switched back: a new team starts with nothing on');
select is(pg_temp.ask('02', 'select public.my_deals() ->> ''on'''), 'false', 'f4 and an agent with no team has no form');

-- g. nobody can call the parts ---------------------------------------------------------------------------------------------------------------------------
select is((select string_agg(p.proname, ',') from pg_proc p where p.proname in ('team_start_with', 'team_started', 'eterna_start_with', 'eterna_started', 'agent_on_own', 'deal_ok', 'agent_started', 'same_for_all_now')
            and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), null, 'g1 the new functions are the server''s own');

-- h. "You moved up to #1" never goes to a made-up account, and one never keeps it from a real agent ------------------------------------------------------
update public.profiles set leaderboard_rank1_notified_month = null where id::text like 'a1289000-%';
insert into public.policies (agent_id, client_first_name, client_last_name, carrier_name, status, monthly_premium, policy_sold_date)
select pg_temp.id(x.w), 'Wanda', 'Client', 'Aetna', 'Submitted', x.y / 12, current_date from (values ('05', 900000), ('07', 1200)) x(w, y);
select is((select string_agg(right(id::text, 2), ',') from public.profiles where leaderboard_rank1_notified_month is not null and id::text like 'a1289000-%'), '07', 'h1 the real agent hears it, the test account with more doesn''t');

select * from finish();
rollback;
