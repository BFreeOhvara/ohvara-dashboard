-- tests/e2e/cross_role_workflows.sql (P1006): workflows ACROSS roles, end to end, on the database.
-- Brayden, Nov 14 21:31: "test the workflows across roles, not one role at a time".
--
-- RUN: `node scripts/run-sql-tests.mjs tests/e2e/cross_role_workflows.sql` (PGlite, in memory, every migration
-- replayed). Never against live. One transaction, rolled back; makes its own users (p1006_*@example.invalid).
--
-- Cast: agent A (servicing on, comped), agent B (another agent), VA F, admin Z. Carriers 01 (old) and 02 (new).
-- Flows:
--   1. Agent submits a sale (replacing an old policy) -> the VA sees the servicing work -> admin sees the policy;
--      agent B and a signed-out caller see nothing.
--   2. VA works a task: claim -> done; the agent never edits it directly.
--   3. Agent asks for a change (service request) -> VA schedules it -> VA finishes it -> the agent sees it done.
--   4. Messages on the client: agent -> VA (VA notified), VA -> agent (agent notified), admin reads both,
--      agent B can't read or write.
--   5. Ohvara Support: an agent and a VA write to Support; the admin sees both lines.
--   6. Doors: every admin_* function refuses agent A and VA F; every va_*/fulfillment_* function refuses agent A.

begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated',
       'p1006_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role),
       jsonb_build_object('full_name', 'P1006 ' || u.n), now(), now()
  from (values
    ('a1006000-0000-4000-8000-00000000000a'::uuid, 'A', 'agent'),
    ('a1006000-0000-4000-8000-00000000000b'::uuid, 'B', 'agent'),
    ('a1006000-0000-4000-8000-0000000000f1'::uuid, 'F', 'fulfillment'),
    ('a1006000-0000-4000-8000-0000000000ad'::uuid, 'Z', 'agent')
  ) as u(id, n, role);
update public.profiles set role = 'admin' where id = 'a1006000-0000-4000-8000-0000000000ad';
update public.profiles set role = 'fulfillment' where id = 'a1006000-0000-4000-8000-0000000000f1';
update public.profiles set billing_exempt = true, billing_tier = 'premium', has_servicing = true, is_active = true
 where id in ('a1006000-0000-4000-8000-00000000000a', 'a1006000-0000-4000-8000-00000000000b');
update public.app_settings set submit_live = true, agent_billing_enforced = false where id = 1;

insert into public.carriers (id, name, is_active, hours, hours_tz, hours_status, hours_checked_at)
select i.id, i.name, true, h.hours, 'America/Chicago', 'verified', now()
  from (values ('d1006000-0000-4000-8000-000000000001'::uuid, 'P1006 Old Life'),
               ('d1006000-0000-4000-8000-000000000002'::uuid, 'P1006 New Life')) as i(id, name),
       (select jsonb_object_agg(d, jsonb_build_object('open', '00:00', 'close', '23:59')) as hours
          from unnest(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) d) h;

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;

create function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;
-- the error a statement raises, or 'no error'
create function pg_temp.err(p_sql text) returns text language plpgsql as $f$
begin
  execute p_sql;
  return 'no error';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end
$f$;

-- ── 1. agent submits a sale ─────────────────────────────────────────────────
select pg_temp.as_user('a1006000-0000-4000-8000-00000000000a');
select lives_ok($$
  insert into ids select 'pol', public.agent_submit_deal(
    p_first => 'Cara', p_last => 'Cross', p_phone => '5125550142', p_city => 'Austin', p_state => 'TX',
    p_timezone => 'America/Chicago', p_new_carrier => 'd1006000-0000-4000-8000-000000000002',
    p_replaced => true, p_old_carrier => 'd1006000-0000-4000-8000-000000000001',
    p_at => (date_trunc('day', now() at time zone 'America/Chicago') + interval '1 day 13 hours') at time zone 'America/Chicago',
    p_best_time => 'afternoon')
$$, '1a agent A submits a sale that replaces an old policy');
select is((select count(*)::int from public.policies where id = (select id from ids where name = 'pol')), 1, '1b agent A sees the new client');
reset role;
select ok((select count(*) from public.servicing_tasks where policy_id = (select id from ids where name = 'pol')) >= 1,
  '1c the sale made servicing work for our team');
select ok(exists (select 1 from public.policies where id = (select id from ids where name = 'pol') and agent_id = 'a1006000-0000-4000-8000-00000000000a'),
  '1d the policy belongs to agent A');

select pg_temp.as_user('a1006000-0000-4000-8000-0000000000f1');
select ok((select count(*) from public.va_servicing_queue() q where q.policy_id = (select id from ids where name = 'pol')) >= 1,
  '1e the VA sees the new client''s work in the servicing queue');
insert into ids select 'task', q.task_id from public.va_servicing_queue() q
 where q.policy_id = (select id from ids where name = 'pol') order by q.due_at nulls last limit 1;
reset role;

select pg_temp.as_user('a1006000-0000-4000-8000-0000000000ad');
select is((select count(*)::int from public.policies where id = (select id from ids where name = 'pol')), 1, '1f the admin sees the policy');
reset role;

select pg_temp.as_user('a1006000-0000-4000-8000-00000000000b');
select is((select count(*)::int from public.policies where id = (select id from ids where name = 'pol')), 0, '1g agent B can''t see agent A''s client');
select is((select count(*)::int from public.servicing_tasks where policy_id = (select id from ids where name = 'pol')), 0, '1h nor its servicing work');
reset role;

set local role anon;
select is(pg_temp.err($$ select count(*) from public.policies $$) ~ '^(42501|no error)', true, '1i signed out: policies are refused or empty');
reset role;

-- ── 2. VA works a task ──────────────────────────────────────────────────────
select pg_temp.as_user('a1006000-0000-4000-8000-00000000000a');
select is(left(pg_temp.err(format($$ update public.servicing_tasks set status = 'done' where id = %L $$, (select id from ids where name = 'task'))), 5),
  '42501', '2a the agent can''t mark our team''s task done');
reset role;
select pg_temp.as_user('a1006000-0000-4000-8000-0000000000f1');
select is(pg_temp.err(format($$ select public.va_servicing_claim(%L) $$, (select id from ids where name = 'task'))), 'no error', '2b the VA claims the task');
select is(left(pg_temp.err(format($$ select public.va_servicing_done(%L) $$, (select id from ids where name = 'task'))), 5), '22023', '2c Done before an outcome is refused');
select is(pg_temp.err(format($$ select public.va_servicing_outcome(%L, (select case kind when 'packet_check' then 'delivered' when 'welcome_call' then 'welcomed' when 'lapse_save' then 'saved' when 'chargeback_watch' then 'on_time' when 'review_call' then 'completed' else 'completed' end from public.servicing_tasks where id = %L)) $$,
  (select id from ids where name = 'task'), (select id from ids where name = 'task'))), 'no error', '2d the VA records the outcome');
select is(pg_temp.err(format($$ select public.va_servicing_done(%L) $$, (select id from ids where name = 'task'))), 'no error', '2e then finishes it');
reset role;
select is((select status::text from public.servicing_tasks where id = (select id from ids where name = 'task')), 'done', '2f the task is done');

-- ── 3. service request round trip ───────────────────────────────────────────
select pg_temp.as_user('a1006000-0000-4000-8000-00000000000a');
select lives_ok(format($$ insert into ids select 'req', public.agent_submit_service_request(%L, 'beneficiary_change', 'Add her son', 'morning') $$,
  (select id from ids where name = 'pol')), '3a agent A asks for a beneficiary change');
reset role;
select pg_temp.as_user('a1006000-0000-4000-8000-0000000000f1');
select is((select count(*)::int from public.va_servicing_queue() q where q.task_id = (select id from ids where name = 'req')), 1, '3b the VA sees the request');
select is(pg_temp.err(format($$ select public.va_servicing_schedule(%L, now() + interval '1 day') $$, (select id from ids where name = 'req'))),
  'no error', '3c the VA books it');
select is(pg_temp.err(format($$ select public.va_servicing_claim(%L) $$, (select id from ids where name = 'req'))), 'no error', '3d the VA starts it');
select is(pg_temp.err(format($$ select public.va_servicing_outcome(%L, 'completed') $$, (select id from ids where name = 'req'))), 'no error', '3e the VA records it completed');
select is(pg_temp.err(format($$ select public.va_servicing_done(%L) $$, (select id from ids where name = 'req'))), 'no error', '3f the VA finishes it');
reset role;
select pg_temp.as_user('a1006000-0000-4000-8000-00000000000a');
select ok((select count(*) from public.agent_my_service_requests((select id from ids where name = 'pol')) r
            where r.id = (select id from ids where name = 'req')) = 1, '3g the agent sees the request on the client');
reset role;
select ok((select status::text from public.servicing_tasks where id = (select id from ids where name = 'req')) in ('done', 'completed'),
  '3h the request is closed as done');
reset role;
select pg_temp.as_user('a1006000-0000-4000-8000-00000000000b');
select is(left(pg_temp.err(format($$ select public.agent_submit_service_request(%L, 'address_change', 'x', 'morning') $$, (select id from ids where name = 'pol'))), 5),
  '42501', '3i agent B can''t ask for changes on agent A''s client');
reset role;

-- ── 4. messages on the client ───────────────────────────────────────────────
select pg_temp.as_user('a1006000-0000-4000-8000-00000000000a');
select lives_ok(format($$ insert into public.policy_messages (policy_id, sender_id, body) values (%L, 'a1006000-0000-4000-8000-00000000000a', 'Can you call her Tuesday?') $$,
  (select id from ids where name = 'pol')), '4a agent A writes on the client');
reset role;
select ok(exists (select 1 from public.notifications where profile_id = 'a1006000-0000-4000-8000-0000000000f1' and type = 'message'),
  '4b the VA is notified');
select pg_temp.as_user('a1006000-0000-4000-8000-0000000000f1');
select ok(exists (select 1 from public.my_message_threads() t where t.policy_id = (select id from ids where name = 'pol')), '4c the VA has the conversation');
select lives_ok(format($$ insert into public.policy_messages (policy_id, sender_id, body) values (%L, 'a1006000-0000-4000-8000-0000000000f1', 'Booked for Tuesday 2 PM') $$,
  (select id from ids where name = 'pol')), '4d the VA answers');
reset role;
select ok(exists (select 1 from public.notifications where profile_id = 'a1006000-0000-4000-8000-00000000000a' and type = 'message'),
  '4e agent A is notified');
select pg_temp.as_user('a1006000-0000-4000-8000-0000000000ad');
select is((select count(*)::int from public.policy_messages where policy_id = (select id from ids where name = 'pol')), 2, '4f the admin reads both messages');
reset role;
select pg_temp.as_user('a1006000-0000-4000-8000-00000000000b');
select is((select count(*)::int from public.policy_messages where policy_id = (select id from ids where name = 'pol')), 0, '4g agent B reads none');
select is(left(pg_temp.err(format($$ insert into public.policy_messages (policy_id, sender_id, body) values (%L, 'a1006000-0000-4000-8000-00000000000b', 'x') $$,
  (select id from ids where name = 'pol'))), 5), '42501', '4h and can''t write');
reset role;

-- ── 5. Ohvara Support lines ─────────────────────────────────────────────────
select pg_temp.as_user('a1006000-0000-4000-8000-00000000000a');
select lives_ok($$ insert into public.direct_messages (agent_id, peer_id, sender_id, body)
                   values ('a1006000-0000-4000-8000-00000000000a', null, 'a1006000-0000-4000-8000-00000000000a', 'Agent needs help') $$, '5a agent A writes to Support');
reset role;
select pg_temp.as_user('a1006000-0000-4000-8000-0000000000f1');
select lives_ok($$ insert into public.direct_messages (agent_id, peer_id, sender_id, body)
                   values ('a1006000-0000-4000-8000-0000000000f1', null, 'a1006000-0000-4000-8000-0000000000f1', 'VA needs help') $$, '5b the VA writes to Support');
select is((select count(*)::int from public.direct_messages where agent_id = 'a1006000-0000-4000-8000-00000000000a'), 0, '5c the VA can''t read the agent''s Support line');
reset role;
select pg_temp.as_user('a1006000-0000-4000-8000-0000000000ad');
select is((select count(*)::int from public.direct_messages where body in ('Agent needs help', 'VA needs help')), 2, '5d the admin sees both Support messages');
select lives_ok($$ insert into public.direct_messages (agent_id, peer_id, sender_id, body)
                   values ('a1006000-0000-4000-8000-00000000000a', null, 'a1006000-0000-4000-8000-0000000000ad', 'On it') $$, '5e the admin answers the agent');
reset role;
select pg_temp.as_user('a1006000-0000-4000-8000-00000000000a');
select is((select count(*)::int from public.direct_messages where agent_id = 'a1006000-0000-4000-8000-00000000000a' and peer_id is null), 2, '5f agent A sees the answer');
reset role;

-- ── 6. doors: other roles' functions refuse ─────────────────────────────────
-- Calls each function with null arguments in its own block. "Refused" = it raised (any error) or returned nothing.
-- Anything that answered with data is listed by name.
create function pg_temp.leaks(p_who uuid, p_prefix text[]) returns text language plpgsql as $f$
declare f record; v text; out text := '';
begin
  for f in
    select p.oid, p.proname, p.proretset, pg_get_function_identity_arguments(p.oid) as args,
           (select string_agg('null::' || format_type(t, null), ', ' order by o)
              from unnest(p.proargtypes) with ordinality as a(t, o)) as nulls
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
       and has_function_privilege('authenticated', p.oid, 'execute')
       and exists (select 1 from unnest(p_prefix) x where p.proname like x)
       -- harmless helpers anyone may call: the VA desk's time zone and today's date on the desk clock
       and p.proname not in ('fulfillment_rep_tz', 'va_today')
     order by p.proname
  loop
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_who, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      if f.proretset then
        execute format('select count(*)::text from public.%I(%s) x', f.proname, coalesce(f.nulls, '')) into v;
        if v = '0' then v := null; end if;
      else
        execute format('select left(public.%I(%s)::text, 60)', f.proname, coalesce(f.nulls, '')) into v;
      end if;
      perform set_config('role', 'postgres', true);
      if v is not null and v not in ('[]', '{}', 'false', '0', '') then out := out || f.proname || '=' || v || '; '; end if;
    exception when others then
      perform set_config('role', 'postgres', true);
    end;
  end loop;
  return nullif(out, '');
end
$f$;
select is(pg_temp.leaks('a1006000-0000-4000-8000-00000000000a', array['admin\_%']), null, '6a no admin_* function answers agent A with data');
select is(pg_temp.leaks('a1006000-0000-4000-8000-0000000000f1', array['admin\_%']), null, '6b no admin_* function answers the VA with data');
select is(pg_temp.leaks('a1006000-0000-4000-8000-00000000000a', array['va\_%', 'fulfillment\_%']), null, '6c no va_*/fulfillment_* function answers agent A with data');

select * from finish();
rollback;
