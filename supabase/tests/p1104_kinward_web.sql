-- p1104_kinward_web — pgTAP checks for 287_p1104_kinward_web_leads.sql: the kinwardprotection.com form intake
-- (web_intake_lead = ghl_intake_lead + consent proof in one transaction), lead_consents locked to admins, kw-v1 not
-- covering AI calls.
--
-- RUN: `npm run test:sql -- supabase/tests/p1104_kinward_web.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1104000-0000-4000-8000-00000000000a'::uuid, 'p1104_a@example.invalid', 'Kara Agent'),
               ('a1104000-0000-4000-8000-00000000000d'::uuid, 'p1104_d@example.invalid', 'Dex Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false where id = 'a1104000-0000-4000-8000-00000000000a';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1104000-0000-4000-8000-00000000000d';
insert into public.agent_lead_settings (agent_id, states) values ('a1104000-0000-4000-8000-00000000000a', array['TX'])
  on conflict (agent_id) do update set states = excluded.states;

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.p(k text, phone text, ref text, cov text) returns jsonb language sql as $$
  select jsonb_build_object('intake_key', k, 'lead_type', 'booked_appointment', 'coverage_type', cov, 'agent_id', ref,
    'first_name', 'Pat', 'last_name', 'Doe', 'phone', phone, 'email', 'pat@example.invalid', 'state', 'TX',
    'page_url', 'https://kinwardprotection.com/?t=fe', 'consent_at', '2026-11-29T20:00:00Z', 'consent_text_version', 'kw-v1',
    'answers', jsonb_build_object('age_band', '50-59', 'mortgage_balance_band', null, 'source', 'kinward_web'));
$$;
create function pg_temp.c() returns jsonb language sql as $$
  select jsonb_build_object('version', 'kw-v1', 'wording', (select wording from public.ai_consent_versions where version = 'kw-v1'),
    'checked', true, 'consented_at', '2026-11-29T20:00:00Z', 'ip', '203.0.113.9', 'user_agent', 'Mozilla/5.0 test', 'page_url', 'https://kinwardprotection.com/?t=fe');
$$;

-- kw-v1 exists, names Kinward Protection, and does not (yet) let the AI call.
select ok((select not covers_ai and wording like 'By checking this box%Kinward Protection%STOP%HELP%' from public.ai_consent_versions where version = 'kw-v1'),
  'kw-v1 stored with the wording, covers_ai false');

-- A lead with the agent code routes to that agent, with the coverage type and the consent proof.
select ok((select (public.web_intake_lead(pg_temp.p('kw:test-0001', '+15125550101',
  (select agent_code from public.profiles where id = 'a1104000-0000-4000-8000-00000000000a'), 'final_expense'), pg_temp.c()) ->> 'routing') = 'matched'),
  'agent code in the link → matched');
select is((select assigned_rep_id from public.leads where phone = '+15125550101'), 'a1104000-0000-4000-8000-00000000000a'::uuid, 'lead assigned to the coded agent');
select is((select coverage_type from public.leads where phone = '+15125550101'), 'final_expense', 'coverage type from the form');
select is((select qualifier_answers ->> 'consent_text_version' from public.leads where phone = '+15125550101'), 'kw-v1', 'lead carries the consent version');
select is((select qualifier_answers ->> 'source' from public.leads where phone = '+15125550101'), 'kinward_web', 'lead source answer = kinward_web');
select is((select count(*)::int from public.lead_consents lc join public.leads l on l.id = lc.lead_id
            where l.phone = '+15125550101' and lc.checked and lc.ip = '203.0.113.9' and lc.user_agent = 'Mozilla/5.0 test'
              and lc.wording like '%Kinward Protection%' and lc.page_url like 'https://kinwardprotection.com/%'), 1, 'consent proof stored with the lead');
select is((select count(*)::int from public.lead_intake where intake_key = 'kw:test-0001'), 1, 'lead_intake logged');

-- Same phone again: no second lead, the new consent still recorded against the first.
select ok((select (public.web_intake_lead(pg_temp.p('kw:test-0002', '+15125550101', null, 'final_expense'), pg_temp.c()) ->> 'duplicate')::boolean),
  'repeat phone → duplicate');
select is((select count(*)::int from public.leads where phone = '+15125550101'), 1, 'still one lead for the phone');
select is((select count(*)::int from public.lead_consents lc join public.leads l on l.id = lc.lead_id where l.phone = '+15125550101'), 2, 'second consent recorded on the first lead');

-- No code → unmatched (the admin alert path), still stored with consent.
select is((public.web_intake_lead(pg_temp.p('kw:test-0003', '+15125550102', null, 'mortgage_protection'), pg_temp.c()) ->> 'routing'), 'missing', 'no agent code → missing (admin alert)');

-- Refusals: box not ticked, version mismatch.
select throws_ok($$ select public.web_intake_lead(pg_temp.p('kw:test-0004', '+15125550103', null, 'iul'), pg_temp.c() || '{"checked": false}') $$,
  '22023', 'consent not given', 'unticked box refused');
select throws_ok($$ select public.web_intake_lead(pg_temp.p('kw:test-0005', '+15125550104', null, 'iul'), pg_temp.c() || '{"version": "mp-v1"}') $$,
  '22023', 'unknown consent version', 'version mismatch refused');

-- Locks: anon can't call it; an agent can't read consent proof.
select pg_temp.as_anon();
select throws_ok($$ select public.web_intake_lead('{}'::jsonb, '{}'::jsonb) $$, '42501', null, 'anon cannot call web_intake_lead');
select pg_temp.as_user('a1104000-0000-4000-8000-00000000000a');
select is((select count(*)::int from public.lead_consents), 0, 'agent sees no consent rows');
select pg_temp.as_owner();

select * from finish();
rollback;
