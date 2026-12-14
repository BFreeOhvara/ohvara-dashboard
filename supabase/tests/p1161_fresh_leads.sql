-- p1161_fresh_leads — pgTAP checks for 325_p1161_fresh_leads_open.sql: Fresh leads start closed; anyone can read the
-- switch; only an admin can flip it; while it's closed a new Fresh leads charge (sign-up or Add, insert or the sign-up's
-- second-step products update) is refused, other products and existing Fresh leads charges are untouched; open = allowed.
--
-- RUN: `npm run test:sql -- supabase/tests/p1161_fresh_leads.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
-- P1011 (333): Servicing is closed by default; these checks buy it, so open it.
insert into public.app_settings (id) select 1 where not exists (select 1 from public.app_settings);
update public.app_settings set servicing_open = true;

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1161000-0000-4000-8000-00000000000a'::uuid, 'p1161_a@example.invalid', 'Ana Agent', 'agent'),
               ('a1161000-0000-4000-8000-00000000000d'::uuid, 'p1161_d@example.invalid', 'Dee Admin', 'admin')) u(id, email, name, role);
update public.profiles set role = 'agent', is_active = true, is_demo = false where id = 'a1161000-0000-4000-8000-00000000000a';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1161000-0000-4000-8000-00000000000d';
insert into public.app_settings (id) select 1 where not exists (select 1 from public.app_settings);

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.charge(k text, prods text[], key text) returns uuid language sql as $$
  insert into public.lead_spend_charges (agent_id, week_start, kind, amount_cents, key, products, tier_to, setup_cents, plan_cents)
  values ('a1161000-0000-4000-8000-00000000000a', current_date, k, 100, key, prods, 'standard', 0, 100) returning id
$$;

-- f1 closed by default; anon and agents can read it
select is(public.fresh_leads_open(), false, 'f1 closed by default');
select pg_temp.as_anon();
select is(public.fresh_leads_open(), false, 'f1 anon can read it');
select pg_temp.as_user('a1161000-0000-4000-8000-00000000000a');
select is(public.fresh_leads_open(), false, 'f1 an agent can read it');

-- f2 only an admin flips it
select throws_ok($$ select public.admin_fresh_leads_open(true) $$, '42501', null, 'f2 an agent cannot open it');
select pg_temp.as_anon();
select throws_ok($$ select public.admin_fresh_leads_open(true) $$, '42501', null, 'f2 anon cannot open it');
select pg_temp.as_owner();

-- f3 closed: a new Fresh leads charge is refused; other products go through
select throws_ok($$ select pg_temp.charge('product_add', '{leads}', 'f3-add') $$, 'P0001', null, 'f3 Add Fresh leads refused while closed');
select throws_ok($$ select pg_temp.charge('signup', '{leads,servicing}', 'f3-signup') $$, 'P0001', null, 'f3 sign-up with Fresh leads refused');
select lives_ok($$ select pg_temp.charge('product_add', '{servicing}', 'f3-svc') $$, 'f3 Servicing still fine');
select lives_ok($$ select pg_temp.charge('signup', '{servicing}', 'f3-two-step') $$, 'f3 sign-up row for Servicing');
select throws_ok($$ update public.lead_spend_charges set products = '{leads}' where key = 'f3-two-step' $$, 'P0001', null,
  'f3 sign-up second step adding Fresh leads refused');
alter table public.lead_spend_charges disable trigger fresh_leads_guard;
select pg_temp.charge('product_add', '{leads}', 'f3-had');   -- bought before the switch existed
alter table public.lead_spend_charges enable trigger fresh_leads_guard;
select lives_ok($$ update public.lead_spend_charges set products = '{leads,servicing}' where key = 'f3-had' $$,
  'f3 a charge that already had Fresh leads is left alone');

-- f4 admin opens it: allowed
select pg_temp.as_user('a1161000-0000-4000-8000-00000000000d');
select is(public.admin_fresh_leads_open(true), true, 'f4 admin opens Fresh leads');
select pg_temp.as_owner();
select lives_ok($$ select pg_temp.charge('product_add', '{leads}', 'f4-add') $$, 'f4 Add Fresh leads goes through once open');

select * from finish();
rollback;
