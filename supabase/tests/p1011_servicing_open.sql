-- p1011_servicing_open — pgTAP checks for 333_p1011_servicing_open.sql: Servicing starts closed; anyone can read the
-- switch; only an admin can flip it; while it's closed a new Servicing charge (sign-up or Add, insert or the sign-up's
-- second-step products update, a Servicing-only sign-up row) is refused and a team can't start paying for Servicing;
-- other products, existing Servicing charges and a team's existing Servicing sponsorship are untouched; open = allowed.
--
-- RUN: `npm run test:sql -- supabase/tests/p1011_servicing_open.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1011000-0000-4000-8000-00000000000a'::uuid, 'p1011_a@example.invalid', 'Ana Agent', 'agent'),
               ('a1011000-0000-4000-8000-00000000000b'::uuid, 'p1011_b@example.invalid', 'Lee Leader', 'agent'),
               ('a1011000-0000-4000-8000-00000000000d'::uuid, 'p1011_d@example.invalid', 'Dee Admin', 'admin')) u(id, email, name, role);
update public.profiles set role = 'agent', is_active = true, is_demo = false
 where id in ('a1011000-0000-4000-8000-00000000000a', 'a1011000-0000-4000-8000-00000000000b');
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1011000-0000-4000-8000-00000000000d';
insert into public.app_settings (id) select 1 where not exists (select 1 from public.app_settings);
-- Fresh leads open, so only the Servicing guard is under test here.
update public.app_settings set fresh_leads_open = true;

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.charge(k text, prods text[], key text, tier text default 'standard') returns uuid language sql as $$
  insert into public.lead_spend_charges (agent_id, week_start, kind, amount_cents, key, products, tier_to, setup_cents, plan_cents)
  values ('a1011000-0000-4000-8000-00000000000a', current_date, k, 100, key, prods, tier, 0, 100) returning id
$$;

-- s1 closed by default; anon and agents can read it
select is(public.servicing_open(), false, 's1 closed by default');
select pg_temp.as_anon();
select is(public.servicing_open(), false, 's1 anon can read it');
select pg_temp.as_user('a1011000-0000-4000-8000-00000000000a');
select is(public.servicing_open(), false, 's1 an agent can read it');

-- s2 only an admin flips it
select throws_ok($$ select public.admin_servicing_open(true) $$, '42501', null, 's2 an agent cannot open it');
select pg_temp.as_anon();
select throws_ok($$ select public.admin_servicing_open(true) $$, '42501', null, 's2 anon cannot open it');
select pg_temp.as_owner();

-- s3 closed: a new Servicing charge is refused; other products go through
select throws_ok($$ select pg_temp.charge('product_add', '{servicing}', 's3-add', 'servicing') $$, 'P0001', null, 's3 Add Servicing refused while closed');
select throws_ok($$ select pg_temp.charge('signup', '{leads,servicing}', 's3-signup') $$, 'P0001', null, 's3 sign-up with Servicing refused');
select throws_ok($$ select pg_temp.charge('signup', null, 's3-svc-only', 'servicing') $$, 'P0001', null, 's3 a Servicing-only sign-up row refused');
select lives_ok($$ select pg_temp.charge('product_add', '{leads}', 's3-leads') $$, 's3 Fresh leads still fine');
select lives_ok($$ select pg_temp.charge('signup', '{leads}', 's3-two-step') $$, 's3 sign-up row for Fresh leads');
select throws_ok($$ update public.lead_spend_charges set products = '{leads,servicing}' where key = 's3-two-step' $$, 'P0001', null,
  's3 sign-up second step adding Servicing refused');
select lives_ok($$ insert into public.lead_spend_charges (agent_id, week_start, kind, amount_cents, key, products, tier_to, plan_cents, bill_from, bill_to)
  values ('a1011000-0000-4000-8000-00000000000a', current_date, 'plan_month', 100, 's3-month', '{servicing}', 'servicing', 100, current_date, current_date + 30) $$, 's3 the monthly bill of an agent who has it is untouched');
alter table public.lead_spend_charges disable trigger servicing_charge_guard;
select pg_temp.charge('product_add', '{servicing}', 's3-had', 'servicing');   -- bought before the switch existed
alter table public.lead_spend_charges enable trigger servicing_charge_guard;
select lives_ok($$ update public.lead_spend_charges set products = '{servicing}', status = 'paid' where key = 's3-had' $$,
  's3 a charge that already had Servicing is left alone');

-- s4 closed: a team can't start paying for Servicing; one already on stays and a stop can be undone
select pg_temp.as_user('a1011000-0000-4000-8000-00000000000d');
select public.admin_team_leader_set('a1011000-0000-4000-8000-00000000000b', true, 'Test Team');
select pg_temp.as_owner();
select throws_ok($$ insert into public.agency_sponsorships (team_id, product, created_by)
  select id, 'servicing', leader_id from public.agent_teams where leader_id = 'a1011000-0000-4000-8000-00000000000b' $$, 'P0001', null,
  's4 a team can''t start paying for Servicing while closed');
select lives_ok($$ insert into public.agency_sponsorships (team_id, product, created_by)
  select id, 'dialer', leader_id from public.agent_teams where leader_id = 'a1011000-0000-4000-8000-00000000000b' $$,
  's4 other products still fine');
alter table public.agency_sponsorships disable trigger servicing_sponsor_guard;
insert into public.agency_sponsorships (team_id, product, created_by, status, ends_on)
  select id, 'servicing', leader_id, 'ending', current_date + 5 from public.agent_teams where leader_id = 'a1011000-0000-4000-8000-00000000000b';
alter table public.agency_sponsorships enable trigger servicing_sponsor_guard;
select lives_ok($$ update public.agency_sponsorships set status = 'active', ends_on = null where product = 'servicing' $$,
  's4 a team already paying for Servicing can undo its stop');

-- s5 admin opens it: allowed
select pg_temp.as_user('a1011000-0000-4000-8000-00000000000d');
select is(public.admin_servicing_open(true), true, 's5 admin opens Servicing');
select pg_temp.as_owner();
select lives_ok($$ select pg_temp.charge('product_add', '{servicing}', 's5-add', 'servicing') $$, 's5 Add Servicing goes through once open');
delete from public.agency_sponsorships where product = 'servicing';
select lives_ok($$ insert into public.agency_sponsorships (team_id, product, created_by)
  select id, 'servicing', leader_id from public.agent_teams where leader_id = 'a1011000-0000-4000-8000-00000000000b' $$,
  's5 a team can pay for Servicing once open');

select * from finish();
rollback;
