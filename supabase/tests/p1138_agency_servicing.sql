-- p1138_agency_servicing — pgTAP checks for 314_p1138_agency_servicing.sql: agency Servicing is $429 for the first 100
-- clients and $249 per extra 100; public stays $499 + $299 and our own team $399 flat; an agent already on an agency
-- gets $429 on the next bill (agent_membership_due), with nothing else on the agency price list changed.
-- ROLLBACK-ONLY: its own test users (p1138_*@example.invalid).
-- RUN: `npm run test:sql -- supabase/tests/p1138_agency_servicing.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1138000-0000-4000-8000-00000000000a'::uuid, 'p1138_owner@example.invalid', 'Olivia Owner'),
               ('a1138000-0000-4000-8000-00000000000b'::uuid, 'p1138_b@example.invalid', 'Ben Agency'),
               ('a1138000-0000-4000-8000-00000000000c'::uuid, 'p1138_c@example.invalid', 'Pat Public'),
               ('a1138000-0000-4000-8000-00000000000d'::uuid, 'p1138_d@example.invalid', 'Nate House'),
               ('a1138000-0000-4000-8000-00000000000e'::uuid, 'p1138_e@example.invalid', 'Hana House')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false where id::text like 'a1138000-%';
insert into public.agent_team_settings (id) values (true) on conflict do nothing;

-- An active agency (Olivia + Ben) and our own house team (Nate + Hana), as 308 / 298 leave them.
insert into public.agent_teams (id, name, leader_id, kind, status) values
  ('b1138000-0000-4000-8000-00000000000a', 'Olivia Agency', 'a1138000-0000-4000-8000-00000000000a', 'agency', 'active'),
  ('b1138000-0000-4000-8000-00000000000d', 'Nate Team', 'a1138000-0000-4000-8000-00000000000d', 'house', 'active');
insert into public.agent_team_members (agent_id, team_id, how) values
  ('a1138000-0000-4000-8000-00000000000a', 'b1138000-0000-4000-8000-00000000000a', 'leader'),
  ('a1138000-0000-4000-8000-00000000000b', 'b1138000-0000-4000-8000-00000000000a', 'invite'),
  ('a1138000-0000-4000-8000-00000000000d', 'b1138000-0000-4000-8000-00000000000d', 'leader'),
  ('a1138000-0000-4000-8000-00000000000e', 'b1138000-0000-4000-8000-00000000000d', 'invite');
-- Servicing only, for everyone (Ben was already on his agency before the price drop).
insert into public.agent_billing_plans (agent_id, picked) select id, '{servicing}' from public.profiles where id::text like 'a1138000-%'
on conflict (agent_id) do update set picked = excluded.picked;

-- ── a. The price row ─────────────────────────────────────────────────────────────────────────────────────────
select is((select servicing_cents from public.agency_settings where id), 42900, 'a1 agency Servicing $429');
select is((select servicing_step_cents from public.agency_settings where id), 24900, 'a2 agency extra 100 clients $249');
select is((select servicing_base_clients from public.agency_settings where id), 100, 'a3 still 100 clients included');
select is((select array[plan_cents, delivered_cents, leads_monthly_cents, setup_fee_cents, dialer_cents] from public.agency_settings where id),
          array[29900, 1200, 59900, 14900, 12900], 'a4 nothing else on the agency list changed (P1157: weekly plan $129)');

-- ── b. Books: agency, public, our team ───────────────────────────────────────────────────────────────────────
select is((public.billing_book_for('a1138000-0000-4000-8000-00000000000b') ->> 'servicing_only_cents')::int, 42900, 'b1 agency agent: $429');
select is((public.billing_book_for('a1138000-0000-4000-8000-00000000000b') ->> 'servicing_step_cents')::int, 24900, 'b2 agency agent: +$249 per 100');
select is((public.billing_book_for('a1138000-0000-4000-8000-00000000000a') ->> 'servicing_only_cents')::int, 42900, 'b3 the owner: $429 too');
select is((public.billing_book_for('a1138000-0000-4000-8000-00000000000c') ->> 'servicing_only_cents')::int, 49900, 'b4 public: $499');
select is((public.billing_book_for('a1138000-0000-4000-8000-00000000000c') ->> 'servicing_step_cents')::int, 29900, 'b5 public: +$299 per 100');
select is((public.billing_book_for('a1138000-0000-4000-8000-00000000000d') ->> 'servicing_only_cents')::int, 39900, 'b6 our team: $399');
select ok(public.billing_book_for('a1138000-0000-4000-8000-00000000000e') ->> 'servicing_base_clients' is null, 'b7 our team: flat, no client cap');

-- ── c. Extra clients and the next bill ───────────────────────────────────────────────────────────────────────
select is(public.billing_extra_clients_cents(public.billing_book_for('a1138000-0000-4000-8000-00000000000b'), 1), 24900, 'c1 agency: 1 to 100 over = $249');
select is(public.billing_extra_clients_cents(public.billing_book_for('a1138000-0000-4000-8000-00000000000b'), 150), 49800, 'c2 agency: 150 over = 2 x $249');
select is(public.billing_extra_clients_cents(public.billing_book_for('a1138000-0000-4000-8000-00000000000c'), 150), 59800, 'c3 public: 150 over = 2 x $299');
select is((public.agent_membership_due('a1138000-0000-4000-8000-00000000000b') ->> 'servicing_cents')::int, 42900, 'c4 existing agency agent: next bill Servicing $429');
select is((public.agent_membership_due('a1138000-0000-4000-8000-00000000000c') ->> 'servicing_cents')::int, 49900, 'c5 public agent: next bill Servicing $499');

select * from finish();
rollback;
