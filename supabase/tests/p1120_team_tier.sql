-- p1120_team_tier — pgTAP checks for 298_p1120_team_tier.sql (Prompt 1120): teams, team prices laid over the book,
-- the Join the team request, the leader's stats and live calls, team numbers (call-through, calls in, texts), grants.
-- RUN: node scripts/run-sql-tests.mjs supabase/tests/p1120_team_tier.sql
-- Local PGlite only; one transaction, rolled back. Never against live.
--
-- Cast: N leader (Nate), M agent put on the team by admin, P public agent who asks to join, S a stranger agent,
-- Z admin. M has a team number +15125550120 and a confirmed cell +15125550121.

begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', 'p1120_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'),
       jsonb_build_object('full_name', u.fullname), now(), now()
  from (values ('f1120000-0000-4000-8000-00000000000a'::uuid, 'n', 'Nate Leader'),
               ('f1120000-0000-4000-8000-00000000000b'::uuid, 'm', 'Mia Member'),
               ('f1120000-0000-4000-8000-00000000000c'::uuid, 'p', 'Pat Public'),
               ('f1120000-0000-4000-8000-00000000000e'::uuid, 's', 'Sam Stranger'),
               ('f1120000-0000-4000-8000-00000000000d'::uuid, 'z', 'Zed Admin')) as u(id, n, fullname);
update public.profiles set is_active = true, timezone = 'America/Chicago' where id::text like 'f1120000-%';
update public.profiles set role = 'admin' where id = 'f1120000-0000-4000-8000-00000000000d';
insert into public.agent_working_hours (agent_id, weekday, start_time, end_time)
select 'f1120000-0000-4000-8000-00000000000b', d, '00:00', '24:00' from generate_series(1, 7) d;
insert into public.agent_billing_plans (agent_id, plan, picked, tier_key)
select a::uuid, 'paid', '{leads,servicing}', 'leads'
  from unnest(array['f1120000-0000-4000-8000-00000000000a', 'f1120000-0000-4000-8000-00000000000c']) a;

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

-- ── 1. Admin makes Nate a Team Leader ───────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"f1120000-0000-4000-8000-00000000000e","role":"authenticated"}', true), set_config('role', 'authenticated', true);
select throws_ok($$ select admin_team_leader_set('f1120000-0000-4000-8000-00000000000a', true) $$, '42501', null, 'an agent can''t make a leader');
reset role;
select set_config('request.jwt.claims', '{"sub":"f1120000-0000-4000-8000-00000000000d","role":"authenticated"}', true), set_config('role', 'authenticated', true);
select lives_ok($$ select admin_team_leader_set('f1120000-0000-4000-8000-00000000000a', true, 'Nate''s team') $$, 'admin makes Nate a Team Leader');
select lives_ok($$ select admin_team_member_set('f1120000-0000-4000-8000-00000000000b', (select id from agent_teams where leader_id = 'f1120000-0000-4000-8000-00000000000a')) $$, 'admin puts Mia on the team');
select throws_ok($$ select admin_team_member_set('f1120000-0000-4000-8000-00000000000a', null) $$, 'P0001', null, 'a leader can''t be taken off his own team');
reset role;
insert into ids select 'team', id from agent_teams where leader_id = 'f1120000-0000-4000-8000-00000000000a';
select is((select how from agent_team_members where agent_id = 'f1120000-0000-4000-8000-00000000000a'), 'leader', 'the leader is on his team');
select is(agent_team_of('f1120000-0000-4000-8000-00000000000b'), (select v from ids where k = 'team'), 'Mia is on Nate''s team');

-- ── 2. Team prices over the book ────────────────────────────────────────────────────────────────────────────────
select is((billing_book_for('f1120000-0000-4000-8000-00000000000c')->'tiers'->0->>'monthly_cents')::int, 69900, 'public: Fresh leads $699');
select is((billing_book_for('f1120000-0000-4000-8000-00000000000c')->'setup'->>'fee_cents')::int, 29900, 'public: setup $299');
select is((billing_book_for('f1120000-0000-4000-8000-00000000000a')->'tiers'->0->>'monthly_cents')::int, 49900, 'team: Fresh leads $499');
select is((billing_book_for('f1120000-0000-4000-8000-00000000000a')->'setup'->>'fee_cents')::int, 0, 'team: setup waived');
select is((billing_book_for('f1120000-0000-4000-8000-00000000000a')->>'servicing_only_cents')::int, 39900, 'team: Servicing $399');
select ok(billing_book_for('f1120000-0000-4000-8000-00000000000a')->>'servicing_base_clients' is null, 'team: no client cap');
select is((agent_membership_due('f1120000-0000-4000-8000-00000000000a')->>'membership_cents')::int, 89800, 'team bill: $499 + $399, no extra clients');
select is((agent_membership_due('f1120000-0000-4000-8000-00000000000a')->>'setup_cents')::int, 0, 'team bill: no setup line');
select is((agent_membership_due('f1120000-0000-4000-8000-00000000000c')->>'membership_cents')::int, 119800, 'public bill unchanged: $699 + $499');
select is((reactivation_settings_for('f1120000-0000-4000-8000-00000000000a')).delivered_cents, 1000, 'team: $10 per appointment');
select is((reactivation_settings_for('f1120000-0000-4000-8000-00000000000c')).delivered_cents, 1500, 'public: $15 per appointment');

-- ── 3. Join the team request ────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"f1120000-0000-4000-8000-00000000000c","role":"authenticated"}', true), set_config('role', 'authenticated', true);
select ok((my_team()->'team') = 'null'::jsonb and not (my_team()->>'leader')::boolean, 'Pat: not on a team, not a leader');
-- P1232: the one-tap request is gone (Join our team is an application now); one from before is still answered the old way.
select throws_ok($$ select team_request_join() $$, 'P0001', null, 'the old one-tap request says to apply');
reset role;
select lives_ok($$ with r as (insert into agent_team_requests (agent_id, team_id) values ('f1120000-0000-4000-8000-00000000000c', agent_team_ours()) returning id) insert into ids select 'req', id from r $$, 'an old request of Pat''s');
select set_config('request.jwt.claims', '{"sub":"f1120000-0000-4000-8000-00000000000c","role":"authenticated"}', true), set_config('role', 'authenticated', true);
select throws_ok($$ select team_stats() $$, '42501', null, 'a non-leader can''t see team stats');
reset role;
select set_config('request.jwt.claims', '{"sub":"f1120000-0000-4000-8000-00000000000e","role":"authenticated"}', true), set_config('role', 'authenticated', true);
select throws_ok($$ select team_decide((select v from ids where k = 'req'), true) $$, '42501', null, 'a stranger can''t approve');
reset role;
select set_config('request.jwt.claims', '{"sub":"f1120000-0000-4000-8000-00000000000a","role":"authenticated"}', true), set_config('role', 'authenticated', true);
-- P1165: join requests are answered by admins only; the Team Leader neither sees nor answers them.
select is(team_requests(), '[]'::jsonb, 'Nate sees no requests (admins answer them)');
select throws_ok($$ select team_decide((select v from ids where k = 'req'), true) $$, '42501', null, 'Nate can''t approve');
reset role;
select set_config('request.jwt.claims', '{"sub":"f1120000-0000-4000-8000-00000000000d","role":"authenticated"}', true), set_config('role', 'authenticated', true);
select lives_ok($$ select admin_team_decide((select v from ids where k = 'req'), true) $$, 'an admin approves');
reset role;
select set_config('request.jwt.claims', '{"sub":"f1120000-0000-4000-8000-00000000000a","role":"authenticated"}', true), set_config('role', 'authenticated', true);
select is(jsonb_array_length(team_stats()), 3, 'Nate''s stats: himself, Mia, Pat');
select ok(not (team_stats()->0 ? 'billing') and not (team_stats()->0 ? 'clients'), 'stats carry no billing or clients');
reset role;
select is((billing_book_for('f1120000-0000-4000-8000-00000000000c')->'tiers'->0->>'monthly_cents')::int, 49900, 'Pat now bills at team prices');

-- ── 4. Team number: call-through, calls in, texts ───────────────────────────────────────────────────────────────
insert into ids select 'num', team_number_saved('f1120000-0000-4000-8000-00000000000b', '+15125550120', null);
insert into deedstone_agent_lines (agent_id, call_phone, call_phone_at) values ('f1120000-0000-4000-8000-00000000000b', '+15125550121', now());
select ok((team_routing_for('f1120000-0000-4000-8000-00000000000b')->>'ready')::boolean, 'Mia: team calls route through her number');
select is((deedstone_assign('f1120000-0000-4000-8000-00000000000b')).phone, '+15125550120', 'Mia''s Kinward caller ID is her own number');
insert into deedstone_calls (id, agent_id, from_number, agent_phone, client_phone, client_name, status, dial_by, conference, team_id)
values ('e1120000-0000-4000-8000-000000000001', 'f1120000-0000-4000-8000-00000000000b', '+15125550120', '+15125550121', '+15125550199',
        'Carl Client', 'dial_wait', now() + interval '60 seconds', 'team-e1120000-0000-4000-8000-000000000001', (select v from ids where k = 'team'));
select is((team_through_take('+15125550177', '+15125550120', 'CA0000000000000000000000000000001')->>'agent')::boolean, false,
  'a call from another phone is not the agent''s dial');
select is(team_through_take('+15125550121', '+15125550120', 'CA0000000000000000000000000000002')->>'call_id',
  'e1120000-0000-4000-8000-000000000001', 'the agent''s dial finds the waiting client');
select is((team_through_take('+15125550121', '+15125550999', 'CA0000000000000000000000000000003')->>'team_number')::boolean, false,
  'not a team number: left to the usual routing');
insert into ids select 'in', (team_inbound_start('CA0000000000000000000000000000009', '+15125550188', '+15125550120')->>'call_id')::uuid;
select is((select direction || ':' || status from deedstone_calls where id = (select v from ids where k = 'in')), 'in:ringing_agent',
  'a client calling back rings Mia (in hours)');
select is((team_text_in('+15125550120', '+15125550188', 'Can you call me?', 'SM0000000000000000000000000000001')->>'agent_id'),
  'f1120000-0000-4000-8000-00000000000b', 'a text to the number lands with Mia');
select ok(team_text_in('+15125550555', '+15125550188', 'hello', 'SM0000000000000000000000000000002') is null, 'a text to another number is not a team text');

-- ── 5. Live calls + coaching ────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"f1120000-0000-4000-8000-00000000000a","role":"authenticated"}', true), set_config('role', 'authenticated', true);
select ok(team_live_calls() @> jsonb_build_array(jsonb_build_object('id', (select v from ids where k = 'in'))), 'Nate sees Mia''s call in his live list');
reset role;
select ok((team_coach_check('f1120000-0000-4000-8000-00000000000a', (select v from ids where k = 'in'))->>'ok')::boolean, 'Nate may drop in');
select ok(not (team_coach_check('f1120000-0000-4000-8000-00000000000e', (select v from ids where k = 'in'))->>'ok')::boolean, 'a stranger may not');

-- ── 6. Settings, leaving, grants ────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"f1120000-0000-4000-8000-00000000000d","role":"authenticated"}', true), set_config('role', 'authenticated', true);
select throws_ok($$ select admin_team_settings_save('{"servicing_cents": 399.5}') $$, '22023', null, 'whole cents only');
select lives_ok($$ select admin_team_settings_save('{"servicing_cap_clients": 50}') $$, 'admin sets a team client cap');
reset role;
select is((billing_book_for('f1120000-0000-4000-8000-00000000000a')->>'servicing_base_clients')::int, 50, 'the cap reaches the bill');
select ok(not has_function_privilege('anon', 'public.my_team()', 'execute')
          and not has_function_privilege('authenticated', 'public.team_call_intent(uuid, uuid, uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.billing_book_for(uuid, date)', 'execute'), 'grants: no anon, server-only stays server-only');

select * from finish();
rollback;
