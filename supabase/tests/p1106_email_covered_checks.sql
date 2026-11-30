-- p1106_email_covered_checks — pgTAP checks for 289_p1106_email_covered_checks.sql: "Still on the books?" skips a
-- policy once a notice from ITS carrier has come through the agent's forwarding address; every other policy is asked
-- as before (connected carrier → no ask, unconnected → ask, mixed day → only the unconnected).
--
-- RUN: `npm run test:sql` (local PGlite). One transaction, rolled back. Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', 'p1106_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'),
       jsonb_build_object('full_name', u.fname), now(), now()
  from (values
    ('a1106000-0000-4000-8000-00000000000a'::uuid, 'agent',  'Dana Walker'),
    ('a1106000-0000-4000-8000-00000000000b'::uuid, 'agent2', 'Bo Bee')
  ) as u(id, n, fname);
update public.profiles set is_active = true, timezone = 'UTC' where id::text like 'a1106000-%';

create function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
-- The ids in the signed-in agent's check lists, as text, sorted.
create function pg_temp.asked() returns text language sql as $$
  select coalesce(string_agg(right(c->>'policy_id', 1), ',' order by c->>'policy_id'), '')
    from jsonb_array_elements(public.agent_check_lists()) l, jsonb_array_elements(l->'clients') c
$$;
grant execute on function pg_temp.asked() to authenticated;

-- Three policies on the books for months, each owing this month's check: Ethos, Americo, Lone Carrier.
insert into public.policies (id, agent_id, client_first_name, client_last_name, carrier_name, policy_number, status, effective_date, state,
                             draft_day, check_from, fulfillment_assigned, fulfillment_stage, replaced_old_policy, new_carrier_name)
values
  ('b1106000-0000-4000-8000-000000000001', 'a1106000-0000-4000-8000-00000000000a', 'Maria', 'Lopez', null, 'ETH-1', 'In Effect', current_date - 120, 'TX', 1, current_date - 120, true, 'Pending', false, 'Ethos Test Co'),
  ('b1106000-0000-4000-8000-000000000002', 'a1106000-0000-4000-8000-00000000000a', 'Ann',   'Reyes', null, 'AM-2',  'In Effect', current_date - 120, 'TX', 1, current_date - 120, true, 'Pending', false, 'Americo'),
  ('b1106000-0000-4000-8000-000000000003', 'a1106000-0000-4000-8000-00000000000a', 'Joe',   'Park',  null, 'LC-3',  'In Effect', current_date - 120, 'TX', 1, current_date - 120, true, 'Pending', false, 'Lone Carrier');
-- Checkable = a Protected / Ongoing servicing stage (client_checkable).
delete from public.servicing_tasks where policy_id::text like 'b1106000-%';

select is((select count(*)::int from public.policy_servicing_status where policy_id::text like 'b1106000-%' and stage in ('protected', 'ongoing')), 3,
          'setup: all three policies are checkable');

select pg_temp.as_user('a1106000-0000-4000-8000-00000000000a');
select is(pg_temp.asked(), '1,2,3', 'no carrier emails yet: all three are asked about');
select is(public.my_notice_carriers(), '{"carriers": [], "covered": []}'::jsonb, 'no connected carriers yet');
select is(jsonb_array_length(public.my_carrier_emails()->'connected'), 0, 'the setup card shows none connected');

-- Notices land (as the reader would write them).
select pg_temp.as_owner();
insert into public.payment_intake_emails (agent_id, message_id, received_at, from_addr, subject, parsed, notice_kind, status, policy_id)
values
  -- Ethos: the reader worked out the carrier (different case on purpose), no policy matched.
  ('a1106000-0000-4000-8000-00000000000a', 'p1106-1', now() - interval '3 days', 'notices@ethostest.example', 'Payment received', '{"category": "paid", "carrier": "ETHOS test co"}', 'paid', 'unmatched', null),
  -- Americo: set aside as not a notice (a newsletter): does NOT count.
  ('a1106000-0000-4000-8000-00000000000a', 'p1106-2', now() - interval '2 days', 'news@americo.example', 'Our newsletter', '{"category": "ignore", "carrier": "Americo"}', 'other', 'not_a_notice', null),
  -- Another agent's Americo notice: does NOT count for Dana.
  ('a1106000-0000-4000-8000-00000000000b', 'p1106-3', now() - interval '1 day', 'notices@americo.example', 'Payment failed', '{"category": "failed", "carrier": "Americo"}', 'missed', 'unmatched', null);

select ok(public.client_email_covered((select p from public.policies p where id = 'b1106000-0000-4000-8000-000000000001')), 'Ethos policy is covered (carrier match ignores case)');
select ok(not public.client_email_covered((select p from public.policies p where id = 'b1106000-0000-4000-8000-000000000002')), 'Americo is not covered by a set-aside email or another agent''s notice');

select pg_temp.as_user('a1106000-0000-4000-8000-00000000000a');
select is(pg_temp.asked(), '2,3', 'mixed day: only the unconnected carriers are asked about');
select is(jsonb_array_length(public.my_notice_carriers()->'carriers'), 1, 'one connected carrier');
select is(public.my_notice_carriers()->'carriers'->0->>'name', 'ETHOS test co', 'named as the notice named it');
select ok((public.my_carrier_emails()->'connected'->0->>'last_notice_at') is not null, 'the setup card gets the last notice time');

-- A matched notice with no carrier read: the matched policy's carrier counts.
select pg_temp.as_owner();
insert into public.payment_intake_emails (agent_id, message_id, received_at, from_addr, subject, parsed, notice_kind, status, policy_id)
values ('a1106000-0000-4000-8000-00000000000a', 'p1106-4', now() - interval '1 hour', 'dana@gmail.com', 'Fwd: Premium not received', '{"category": "failed"}', 'missed', 'matched',
        'b1106000-0000-4000-8000-000000000003');
select pg_temp.as_user('a1106000-0000-4000-8000-00000000000a');
select is(pg_temp.asked(), '2', 'a matched notice connects that policy''s carrier');
select is(jsonb_array_length(public.my_notice_carriers()->'carriers'), 2, 'two connected carriers');
select is(public.my_notice_carriers()->'covered', '["b1106000-0000-4000-8000-000000000001", "b1106000-0000-4000-8000-000000000003"]'::jsonb, 'the portal gets the covered policy ids');

-- Another agent sees only their own.
select pg_temp.as_user('a1106000-0000-4000-8000-00000000000b');
select is(public.my_notice_carriers()->'carriers'->0->>'name', 'Americo', 'each agent sees only their own connected carriers');

-- An answer already on screen for a covered policy still saves.
select pg_temp.as_user('a1106000-0000-4000-8000-00000000000a');
select is((public.agent_books_check(
            public.client_check_due((select p from public.policies p where id = 'b1106000-0000-4000-8000-000000000001'), (now() at time zone 'America/Chicago')::date),
            array['b1106000-0000-4000-8000-000000000001']::uuid[]))->>'yes', '1',
          'a covered policy can still be answered (list was already open)');

-- Locked down.
select throws_ok($$ select * from public.notice_carriers_for('a1106000-0000-4000-8000-00000000000a') $$, '42501', null, 'agents can''t read another agent''s carriers directly');
select pg_temp.as_owner();
select ok(not has_function_privilege('anon', 'public.my_notice_carriers()', 'execute'), 'signed-out visitors can''t call my_notice_carriers');
select ok(not has_function_privilege('authenticated', 'public.client_email_covered(public.policies)', 'execute'), 'client_email_covered is internal');

select * from finish();
rollback;
