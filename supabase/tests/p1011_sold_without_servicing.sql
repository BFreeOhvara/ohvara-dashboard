-- p1011_sold_without_servicing — Brayden (Dec 14): "Mark Sold must work for every agent without Servicing: when they
-- mark a lead Sold, it asks for the AP, they type it, done." Servicing is closed (servicing_open() false, migration 333).
-- An agent on Dialer + Text only (a self sign-up, nothing charged) marks Sold with AP:
--   a. a lead they reached on the Dialer (dialer_human: contact reached, lead 'contacting'), which P1107's lock used to
--      refuse as "Our team is still working this lead";
--   b. a hot lead (the person texted back);
--   c. a lead they reached by calling it from their own list (spoken_at set, not hot).
-- And the locks stay: another agent can't, a Sold lead is final, a team-worked lead (not reached) is still refused.
--
-- RUN: `npm run test:sql -- supabase/tests/p1011_sold_without_servicing.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1011000-0000-4000-8000-00000000000a'::uuid, 'p1011_sold_a@example.invalid', 'Ana Selfsignup'),
               ('a1011000-0000-4000-8000-00000000000b'::uuid, 'p1011_sold_b@example.invalid', 'Bo Other')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, billing_exempt = false, timezone = 'America/Chicago',
       billing_status = 'none', signup_source = 'self'
 where id in ('a1011000-0000-4000-8000-00000000000a', 'a1011000-0000-4000-8000-00000000000b');

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;

select pg_temp.as_owner();
select is(public.servicing_open(), false, 'z1 Servicing is closed');

-- Ana signs up for Dialer + Text only (reactivation): nothing charged, her portal opens (agent-billing calls this).
select is((public.billing_signup_start('servicing', null, 'a1011000-0000-4000-8000-00000000000a', '{reactivation}') ->> 'free')::boolean, true,
          'z2 Dialer + Text sign-up: open, nothing charged');
select pg_temp.as_user('a1011000-0000-4000-8000-00000000000a');
select is(public.is_locked_self_signup(), false, 'z3 her portal is not locked');
select pg_temp.as_owner();

-- Her list: d (reached on the Dialer), h (texted back: hot), s (she called it herself: spoken to), t (not reached yet,
-- a lead row made for it anyway: the lock still holds).
create temp table t (k text, id uuid);
grant all on t to authenticated;
with x as (
  insert into public.reactivation_lists (agent_id, name, price_cents_each, attest_text, attest_version, attested_at)
  values ('a1011000-0000-4000-8000-00000000000a', 'P1011 sold test', 100, 'I attest', 'test', now()) returning id)
insert into t select 'list', id from x;
with x as (
  insert into public.reactivation_contacts (list_id, agent_id, first_name, phone, state)
  select (select id from t where k = 'list'), 'a1011000-0000-4000-8000-00000000000a', n, p, 'TX'
    from (values ('d', '+15125510111'), ('h', '+15125510112'), ('s', '+15125510113'), ('t', '+15125510114')) v(n, p)
  returning id, first_name)
insert into t select 'c_' || first_name, id from x;
insert into t select 'l_' || right(k, 1), public.reactivation_lead_for(id) from t where k like 'c_%';
-- What dialer_human does when the person answers; the hot reply; her own call reaching them.
update public.reactivation_contacts set spoken_at = now(), reached = true, last_outcome = 'connected' where id = (select id from t where k = 'c_d');
update public.reactivation_contacts set status = 'hot' where id = (select id from t where k = 'c_h');
update public.reactivation_contacts set spoken_at = now() where id = (select id from t where k = 'c_s');

select pg_temp.as_user('a1011000-0000-4000-8000-00000000000a');
select is(public.lead_mark_sold((select id from t where k = 'l_d'), 1500, 'Mutual of Omaha', 'Mortgage protection'), 'sold', 'a1 reached on the Dialer: Sold with AP');
select is(public.lead_mark_sold((select id from t where k = 'l_h'), 900), 'sold', 'b1 a hot lead: Sold with AP');
select is(public.lead_mark_sold((select id from t where k = 'l_s'), 1200.5), 'sold', 'c1 spoken to from her own call: Sold with AP');
select throws_ok($$ select public.lead_mark_sold((select id from t where k = 'l_t'), 700) $$, '55000', 'Our team is still working this lead',
                 'd1 not reached yet: still the team''s');
select throws_ok($$ select public.lead_mark_sold((select id from t where k = 'l_d'), 700) $$, '55000', null, 'd2 Sold is final');
select throws_ok($$ select public.lead_mark_sold((select id from t where k = 'l_d'), null) $$, '22023', null, 'd3 AP still required');

select pg_temp.as_user('a1011000-0000-4000-8000-00000000000b');
select throws_ok($$ select public.lead_mark_sold((select id from t where k = 'l_t'), 700) $$, '42501', null, 'd4 another agent can''t');

select pg_temp.as_owner();
select is((select sale_ap from public.leads where id = (select id from t where k = 'l_d')), 1500::numeric, 'a2 its AP is saved');
select is((select count(*)::int from public.inbound_events where kind = 'outcome' and label = 'Sold'
            and lead_id in (select id from t where k like 'l_%')), 3, 'e1 three Sold events logged');

select * from finish();
rollback;
