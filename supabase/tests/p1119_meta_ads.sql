-- p1119_meta_ads — pgTAP checks for 301_p1119_meta_ads.sql: the switch gates everything that goes to Meta, the web
-- form keeps Meta's match data, CRM stages are queued once each (and only for matchable web leads while on), the
-- engine's campaign save ticks Setup and maps routing, and who can call / read what.
--
-- RUN: `npm run test:sql -- supabase/tests/p1119_meta_ads.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1119000-0000-4000-8000-00000000000a'::uuid, 'p1119_a@example.invalid', 'Jane Smith'),
               ('a1119000-0000-4000-8000-00000000000d'::uuid, 'p1119_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false where id = 'a1119000-0000-4000-8000-00000000000a';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1119000-0000-4000-8000-00000000000d';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.intake(phone text, eid text) returns uuid language sql as $$
  select (public.web_intake_lead(
    jsonb_build_object('intake_key', 'kw:' || phone, 'lead_type', 'booked_appointment', 'coverage_type', 'mortgage_protection',
      'agent_id', (select agent_code from profiles where id = 'a1119000-0000-4000-8000-00000000000a'),
      'first_name', 'Pat', 'last_name', 'Lee', 'phone', phone, 'email', 'pat' || right(phone, 4) || '@example.invalid', 'state', 'TX',
      'consent_at', now(), 'consent_text_version', 'kw-v1', 'campaign_id', '120200000000001', 'ad_id', '120200000000009',
      'answers', jsonb_build_object('source', 'kinward_web'),
      'meta', jsonb_build_object('event_id', eid, 'fbc', 'fb.1.1733250000000.AbCdEfGhIjKlMn', 'fbp', 'fb.1.1733250000000.1234567890')),
    jsonb_build_object('version', 'kw-v1', 'wording', repeat('I agree to be contacted. ', 4), 'checked', true, 'ip', '1.2.3.4', 'user_agent', 'UA', 'page_url', 'https://kinwardprotection.com/'))->>'lead_id')::uuid
$$;

-- 1-3: off by default; a form lead keeps its match data but nothing is queued for Meta.
select is((select meta_ads_live from public.app_settings order by id limit 1), false, 'meta_ads_live is off by default');
create temp table t_ids (k text primary key, id uuid);
insert into t_ids values ('off', pg_temp.intake('+15127100001', 'kw.offevent01'));
select is((select event_id from public.meta_lead_match where lead_id = (select id from t_ids where k = 'off')), 'kw.offevent01', 'the form''s event ID is kept');
select is((select count(*)::int from public.meta_capi_events), 0, 'switch off: no Lead event queued');

-- 4-5: stage changes while off queue nothing.
update public.leads set inbound_stage = 'booked' where id = (select id from t_ids where k = 'off');
select is((select count(*)::int from public.meta_capi_events), 0, 'switch off: a booking queues nothing');
select is((select campaign_id from public.lead_intake where lead_id = (select id from t_ids where k = 'off')), '120200000000001', 'the Meta campaign ID from the ad link rides into lead_intake');

-- 6-12: on.
update public.app_settings set meta_ads_live = true;
insert into t_ids values ('on', pg_temp.intake('+15127100002', 'kw.onevent0002'));
select is((select event_id || ':' || status from public.meta_capi_events where lead_id = (select id from t_ids where k = 'on') and stage = 'lead'), 'kw.onevent0002:pending', 'switch on: the Lead is queued with the browser''s event ID');
update public.leads set inbound_stage = 'booked' where id = (select id from t_ids where k = 'on');
select is((select event_id from public.meta_capi_events where lead_id = (select id from t_ids where k = 'on') and stage = 'schedule'),
          'kw_schedule_' || (select id from t_ids where k = 'on'), 'a booking queues Schedule');
update public.leads set inbound_stage = 'met' where id = (select id from t_ids where k = 'on');
update public.leads set transfer_status = 'connected' where id = (select id from t_ids where k = 'on');
select is((select count(*)::int from public.meta_capi_events where lead_id = (select id from t_ids where k = 'on') and stage = 'schedule'), 1, 'Schedule is sent once per lead');
update public.leads set outcome = 'sold' where id = (select id from t_ids where k = 'on');
select is((select count(*)::int from public.meta_capi_events where lead_id = (select id from t_ids where k = 'on') and stage = 'purchase'), 1, 'sold queues Purchase');
update public.leads set bad_lead_at = now() where id = (select id from t_ids where k = 'on');
select is((select count(*)::int from public.meta_capi_events where lead_id = (select id from t_ids where k = 'on') and stage = 'not_a_fit'), 1, 'a bad lead queues kw_not_a_fit');
-- A lead with no match data (not from the web form) never goes to Meta.
delete from public.meta_lead_match where lead_id = (select id from t_ids where k = 'off');
update public.leads set outcome = 'sold' where id = (select id from t_ids where k = 'off');
select is((select count(*)::int from public.meta_capi_events where lead_id = (select id from t_ids where k = 'off')), 0, 'no match data: nothing queued');
select is(public.meta_stage_of(row(l.*)::public.leads, row(l.*)::public.leads), '{}'::text[], 'no change, no stage')
  from public.leads l where l.id = (select id from t_ids where k = 'on');

-- 13-15: the engine saved a campaign: Setup ticked, routing mapped, an older mapping let go.
insert into public.ghl_campaign_agents (campaign_id, agent_id, lead_type) values ('old-ghl-1', 'a1119000-0000-4000-8000-00000000000a', 'appts');
select public.meta_campaign_saved('a1119000-0000-4000-8000-00000000000a', '120200000000777', '120200000000778', 'Jane Smith - Kinward');
select ok(exists (select 1 from public.agent_setup_ticks where agent_id = 'a1119000-0000-4000-8000-00000000000a' and step = 'campaign'), 'Setup''s campaign step is ticked');
select is((select agent_id from public.ghl_campaign_agents where campaign_id = '120200000000777'), 'a1119000-0000-4000-8000-00000000000a'::uuid, 'the campaign routes to the agent');
select is((select agent_id from public.ghl_campaign_agents where campaign_id = 'old-ghl-1'), null, 'the old mapping lets go');

-- 16-24: who can do what.
select pg_temp.as_anon();
select throws_ok($$select public.admin_meta_ads()$$, '42501', null, 'anon cannot read Admin › Ads');
select pg_temp.as_user('a1119000-0000-4000-8000-00000000000a');
select throws_ok($$select public.admin_meta_ads()$$, '42501', 'admins only', 'an agent cannot read Admin › Ads');
select throws_ok($$select public.meta_ads_kick('tick')$$, '42501', null, 'an agent cannot kick the engine');
select throws_ok($$select count(*) from public.meta_lead_match$$, '42501', null, 'match data is service-only');
select is((select count(*)::int from public.meta_capi_events), 0, 'an agent sees no CAPI rows');
select ok((public.my_lead_results() ? 'd7') and (public.my_lead_results() ? 'd30'), 'the agent''s results: 7 and 30 days');
select pg_temp.as_user('a1119000-0000-4000-8000-00000000000d');
select ok((public.admin_meta_ads() ->> 'live')::boolean, 'an admin reads Admin › Ads');
select throws_ok($$select public.admin_meta_live_set(true)$$, '22023', 'Add the ad account, Page, Pixel and template IDs first', 'the switch refuses without the IDs');
select lives_ok($$select public.admin_meta_settings_save('{"swap_mode":"auto","purchase_value_cents":85000}')$$, 'an admin saves settings');
select pg_temp.as_owner();

select * from finish();
rollback;
