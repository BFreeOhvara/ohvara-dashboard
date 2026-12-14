-- p1123_upload_lead_types — pgTAP checks for 300_p1123_upload_lead_types.sql: an agent's imported list can be any of
-- seven lead types; each type has its own text set; only switched-on types are texted (mortgage protection now); an
-- admin switch turns a type on (and approves its texts) or off (pauses that type's campaigns); the lead row carries the
-- type; billing and the shared steps are unchanged.
--
-- RUN: `npm run test:sql -- supabase/tests/p1123_upload_lead_types.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1123000-0000-4000-8000-00000000000a'::uuid, 'p1123_a@example.invalid', 'Ana Agent'),
               ('a1123000-0000-4000-8000-00000000000d'::uuid, 'p1123_d@example.invalid', 'Dee Admin')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago' where id = 'a1123000-0000-4000-8000-00000000000a';
update public.profiles set role = 'admin', is_active = true, is_demo = false where id = 'a1123000-0000-4000-8000-00000000000d';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true), set_config('role', 'anon', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.rows(pfx text, n int) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('first', 'P' || chr(64 + g), 'last', 'Q', 'phone', pfx || g, 'state', 'TX')) from generate_series(1, n) g
$$;

select pg_temp.as_owner();
insert into public.recovery_config (id) values (true) on conflict do nothing;
update public.recovery_config set reactivation_live = true, sms_live = false;
insert into public.state_call_rules (state, tz, call_start, call_end) values ('TX', array['America/Chicago'], '00:00', '23:59:59')
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = null, sun_end = null;
insert into public.agent_lead_settings (agent_id, states, licensed_states, licensed_at)
values ('a1123000-0000-4000-8000-00000000000a', '{TX}', '{TX}', now())
on conflict (agent_id) do update set states = excluded.states, licensed_states = excluded.licensed_states;

-- ── a. the seven types and their texts ──────────────────────────────────────────────────────────────────────────────
select is((select count(*)::int from public.upload_lead_types), 7, 'a1 seven upload lead types');
select is((select string_agg(key, ',' order by key) from public.upload_lead_types where texts_live), 'mortgage_protection', 'a2 only mortgage protection texts are on');
select is((select count(*)::int from public.upload_lead_types t
            where (select count(*) from public.sms_templates s where s.lead_type = t.key and s.step in ('d0', 'd1', 'd3', 'd7', 'd14', 'd21', 'checkin')) = 7),
          7, 'a3 every type has days 0/1/3/7/14/21 and its own check-in');
select is((select count(*)::int from public.sms_templates where lead_type not in ('mortgage_protection', 'any') and approved), 0, 'a4 the new texts are drafts');
select is((select count(*)::int from public.sms_templates where body !~ 'Kinward Protection'), 0, 'a5 every text names Kinward Protection');
select is((select count(*)::int from public.sms_templates where body ~ '\{agent\}|\$|approved|guarantee'), 0, 'a6 no agent names, prices or approval promises');
select is((select count(*)::int from public.sms_templates where step = 'd0' and body !~ 'Reply STOP to opt out\.$'), 0, 'a7 every first text ends with Reply STOP to opt out');
select is((select count(*)::int from public.sms_templates where lead_type not in ('mortgage_protection') and body ~* 'mortgage'), 0, 'a8 no other type (or a shared step) mentions mortgage protection');
select ok((select body ~ 'funeral' from public.sms_templates where lead_type = 'final_expense' and step = 'd0'), 'a9 final expense says funeral and burial costs');
select ok((select body ~ 'cash value' from public.sms_templates where lead_type = 'iul' and step = 'd0'), 'a10 IUL says it can build cash value');
select ok((select body ~ 'not part of the VA' from public.sms_templates where lead_type = 'veterans' and step = 'd3'), 'a11 veterans: we are not the VA');

-- ── b. who can read and switch ──────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_anon();
select throws_ok($$ select * from public.upload_lead_types $$, '42501', null, 'b1 anon can''t read the types');
select pg_temp.as_user('a1123000-0000-4000-8000-00000000000a');
select is((select count(*)::int from public.upload_lead_types), 7, 'b2 a signed-in agent can read the types (the upload picker)');
select throws_ok($$ select public.admin_upload_type_texts('iul', true) $$, '42501', null, 'b3 an agent can''t switch a type on');
select throws_ok($$ update public.upload_lead_types set texts_live = true where key = 'iul' $$, '42501', null, 'b4 nor write the table');

-- ── c. upload any type; only live types get texted ─────────────────────────────────────────────────────────────────
create temp table p1123_l (k text, r jsonb);
grant all on p1123_l to authenticated;
insert into p1123_l select 'mp', public.reactivation_create('MP list', pg_temp.rows('512711000', 3), true, 'p1100-draft', 'mortgage_protection');
insert into p1123_l select 'fe', public.reactivation_create('FE list', pg_temp.rows('512712000', 3), true, 'p1100-draft', 'final_expense');
insert into p1123_l select 'gl', public.reactivation_create('General', pg_temp.rows('512713000', 2), true, 'p1100-draft', 'general_life');
select throws_ok($$ select public.reactivation_create('Bad', pg_temp.rows('512714000', 1), true, 'p1100-draft', 'annuity') $$,
                 'P0001', 'Pick a lead type', 'c1 an unknown type is refused');
select is((select r ->> 'texts_live' from p1123_l where k = 'fe'), 'false', 'c2 the upload answer says final expense texts aren''t on yet');
select is((select r ->> 'texts_live' from p1123_l where k = 'mp'), 'true', 'c3 mortgage protection texts are on');
select pg_temp.as_owner();
select is((select lead_type from public.reactivation_lists where id = (select (r ->> 'list_id')::uuid from p1123_l where k = 'gl')), 'general_life', 'c4 the list keeps its type');
select public.reactivation_card_record('a1123000-0000-4000-8000-00000000000a', 'pm_a', 'fp_p1123', 'credit', 'visa', '4242', 'ok');
insert into public.dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at) values ('a1123000-0000-4000-8000-00000000000a', 'active', 0, 1500, 500, public.billing_today(), public.billing_today() + 7, now()) on conflict (agent_id) do nothing;  -- P1157: campaigns run on the weekly plan
select public.reactivation_start_list((r ->> 'list_id')::uuid, 'a1123000-0000-4000-8000-00000000000a') from p1123_l;
update public.reactivation_contacts set txt_next_at = now() - interval '1 minute' where status = 'queued' and txt_step = 0 and txt_started_at is null;  -- P1168: Day 0 goes the next morning; it's that morning now
select is((public.reactivation_tick() -> 'text' ->> 'queued')::int, 3, 'c5 only the mortgage protection list is texted');
select is((select count(*)::int from public.reactivation_contacts c join p1123_l x on (x.r ->> 'list_id')::uuid = c.list_id
            where x.k in ('fe', 'gl') and c.status = 'queued' and c.txt_step = 0), 5, 'c6 the other lists wait, untouched');

-- ── d. the admin turns final expense on ────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1123000-0000-4000-8000-00000000000d');
select ok((select bool_or((t ->> 'texts_live')::boolean) from jsonb_array_elements(public.admin_upload_type_texts('final_expense', true)) t
            where t ->> 'key' = 'final_expense'), 'd1 the admin turns final expense on');
select pg_temp.as_owner();
select is((select count(*)::int from public.sms_templates where lead_type = 'final_expense' and not approved), 0, 'd2 its texts are approved');
select is((select count(*)::int from public.admin_audit_log where target_table = 'upload_lead_types' and target_id = 'final_expense'), 1, 'd3 the switch is in the audit log');
select is((public.reactivation_tick() -> 'text' ->> 'queued')::int, 3, 'd4 the final expense list starts on the next run');
select is((select count(*)::int from public.sms_outbox where purpose = 'rx_d0' and body like 'Hi P_, this is Kinward Protection.%final expense%'), 3,
          'd5 they get the final expense words');
select is((select count(*)::int from public.reactivation_contacts c join p1123_l x on (x.r ->> 'list_id')::uuid = c.list_id
            where x.k = 'gl' and c.txt_step = 0), 2, 'd6 general life still waits');

-- ── e. off again = that type pauses; the lead row carries the type ──────────────────────────────────────────────────
select pg_temp.as_user('a1123000-0000-4000-8000-00000000000d');
select public.admin_upload_type_texts('final_expense', false);
select pg_temp.as_owner();
update public.sms_outbox set status = 'sent', sent_at = now() where purpose = 'rx_d0';
update public.reactivation_contacts set txt_next_at = now() - interval '1 minute' where txt_step = 1;
select is((public.reactivation_tick() -> 'text' ->> 'queued')::int, 3, 'e1 day 1: only mortgage protection goes on (final expense is paused)');
create temp table p1123_lead as
  select x.k, public.reactivation_lead_for((select c.id from public.reactivation_contacts c where c.list_id = (x.r ->> 'list_id')::uuid limit 1)) as id
    from p1123_l x where x.k in ('gl', 'fe');
select is((select l.lead_type || '/' || coalesce(l.coverage_type, '-') from public.leads l join p1123_lead y on y.id = l.id where y.k = 'gl'),
          'general_life/-', 'e2 a general life lead row says general_life (no product)');
select is((select l.lead_type || '/' || l.coverage_type from public.leads l join p1123_lead y on y.id = l.id where y.k = 'fe'),
          'final_expense/final_expense', 'e3 a final expense lead row carries the type');

select * from finish();
rollback;
