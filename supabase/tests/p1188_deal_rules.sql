begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- (same people/teams as p1188_team_wins.sql)
-- Lee leads Saint Imperial (house); Ben + Dee are on it. Oscar owns Rivera Agency. Rae signs up later.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1188000-0000-4000-8000-00000000000a'::uuid, 'p1188_lee@example.invalid', 'Lee Leader'),
               ('a1188000-0000-4000-8000-00000000000b'::uuid, 'p1188_ben@example.invalid', 'Ben Agent'),
               ('a1188000-0000-4000-8000-00000000000d'::uuid, 'p1188_dee@example.invalid', 'Dee Roos'),
               ('a1188000-0000-4000-8000-00000000000e'::uuid, 'p1188_oscar@example.invalid', 'Oscar Owner'),
               ('a1188000-0000-4000-8000-00000000000f'::uuid, 'p1188_rae@example.invalid', 'Rae Newcomb')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago', billing_status = 'none', phone = null
 where id::text like 'a1188000-%';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_bot() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true), set_config('role', 'service_role', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;

select pg_temp.as_owner();
insert into public.dialer_settings (id) values (true) on conflict do nothing;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
create temp table r (k text, v jsonb);
grant all on r to authenticated, anon, service_role;

insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, created_at) values
  ('b1188000-0000-4000-8000-000000000001', 'Saint Imperial', 'a1188000-0000-4000-8000-00000000000a', 'a1188000-0000-4000-8000-00000000000a', 'house', 'active', true, now() - interval '1 year'),
  ('b1188000-0000-4000-8000-000000000002', 'Rivera Agency', 'a1188000-0000-4000-8000-00000000000e', 'a1188000-0000-4000-8000-00000000000e', 'agency', 'active', true, now());
-- the replayed database may already hold another house team; make ours the one the bot picks
update public.agent_teams set created_at = now() where kind = 'house' and id <> 'b1188000-0000-4000-8000-000000000001';
select public.agent_team_put('a1188000-0000-4000-8000-00000000000a', 'b1188000-0000-4000-8000-000000000001', 'leader', 'a1188000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1188000-0000-4000-8000-00000000000b', 'b1188000-0000-4000-8000-000000000001', 'admin', 'a1188000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1188000-0000-4000-8000-00000000000d', 'b1188000-0000-4000-8000-000000000001', 'admin', 'a1188000-0000-4000-8000-00000000000a');
select public.agent_team_put('a1188000-0000-4000-8000-00000000000e', 'b1188000-0000-4000-8000-000000000002', 'leader', 'a1188000-0000-4000-8000-00000000000e');
insert into public.deedstone_agent_lines (agent_id, call_phone, call_phone_at) values ('a1188000-0000-4000-8000-00000000000b', '+15125550111', now())
on conflict (agent_id) do update set call_phone = excluded.call_phone;

-- Ben marked a lead Sold in the portal 2 hours ago: $1,440 AP.
insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id,
                          inbound_stage, outcome, outcome_at, sale_ap, sale_carrier, sale_product, created_at)
values ('c1188000-0000-4000-8000-000000000001', 'Lead', 'Mary Client', '+15125511881', 'TX', 'mortgage_protection', 'meta',
        'a1188000-0000-4000-8000-00000000000b', 'sold', 'sold', now() - interval '2 hours', 1440, null, null, now() - interval '3 days');

-- ── 344: draft date ─────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_bot();
insert into r select 'd1', public.team_win_sync(null, 'DR1', '+15125550999', 'Roos 💸', now(), '[{"carrier":"Transamerica","ap":1176,"draft":"2027-01-03"}]');
select is((select v->0->>'state' from r where k = 'd1'), 'new', 'd1 a dated deal is new');
select is((select v->0->>'draft' from r where k = 'd1'), '2027-01-03', 'd2 the row carries its draft date');
select is((select v->0->>'product' from r where k = 'd1'), null, 'd3 no product is tracked');
insert into r select 'd4', public.team_win_sync(null, 'DR1', '+15125550999', 'Roos 💸', now(), '[{"carrier":"Transamerica","ap":1176,"draft":"2027-01-03"}]');
select is((select v->0->>'state' from r where k = 'd4'), 'same', 'd4 the same post again changes nothing');
insert into r select 'd5', public.team_win_sync(null, 'DR1', '+15125550999', 'Roos 💸', now(), '[{"carrier":"Transamerica","ap":1176,"draft":"2027-01-05"}]');
select is((select v->0->>'state' from r where k = 'd5'), 'changed', 'd5 an edit that moves the draft date is a change');
select is((select v->0->>'draft' from r where k = 'd5'), '2027-01-05', 'd6 and the new date is kept');
insert into r select 'd7', public.team_win_sync(null, 'DR2', '+15125550999', 'Roos 💸', now(), '[{"carrier":"Ethos","ap":1074,"draft":"not a date"}]');
select is((select v->0->>'draft' from r where k = 'd7'), null, 'd7 a bad draft value is stored as no date');
select is(public.team_win_label(null, '+15125550111'), 'Ben A.', 'd8 label: a number that is an agent shows the agent');
select is(public.team_win_label(null, '+15125550999'), 'Roos 💸', 'd9 label: an unknown number shows its WhatsApp name');
select is(public.team_win_label(null, '+19999999999'), null, 'd10 label: a number never seen is null');
select pg_temp.as_user('a1188000-0000-4000-8000-00000000000a');
select throws_ok($$ select public.team_win_label(null, '+15125550111') $$, '42501', null, 'd11 a signed-in user can''t call team_win_label');
select pg_temp.as_owner();
select is((select draft_date from public.team_wins where source_msg_id = 'DR1#1'), '2027-01-05'::date, 'd12 draft_date column holds it');

select * from finish();
rollback;
