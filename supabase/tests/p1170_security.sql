-- p1170_security — pgTAP checks for 332_p1170_security.sql: an email-locked invite's Google/Apple hold only lets in
-- that email; old closer-era rules no longer let one agent read or change another agent's rows; payouts can be
-- 'processing'.
--
-- RUN: `npm run test:sql -- supabase/tests/p1170_security.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

update public.app_settings set self_signup_open = false where id = 1;

-- Two invited agents: A owns the rows, B is the other agent.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', 'a1170000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated',
   'p1170_a@example.invalid', '{"provider":"email","role":"agent"}', '{"full_name":"Agent A"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a1170000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated',
   'p1170_b@example.invalid', '{"provider":"email","role":"agent"}', '{"full_name":"Agent B"}', now(), now());

-- ── M1: Google / Apple holds ──────────────────────────────────────────────────────────────────────────────────────
insert into public.rep_invites (id, token, role, created_by, expires_at, channel, invited_email) values
  ('b1170000-0000-4000-8000-000000000001', 'p1170tok0001', 'agent', 'a1170000-0000-4000-8000-00000000000a', now() + interval '7 days', 'email', 'p1170_inv@example.invalid'),
  ('b1170000-0000-4000-8000-000000000002', 'p1170tok0002', 'agent', 'a1170000-0000-4000-8000-00000000000a', now() + interval '7 days', null, null);
insert into public.invite_oauth_holds (id, invite_id, email, created_at) values
  ('c1170000-0000-4000-8000-000000000001', 'b1170000-0000-4000-8000-000000000001', 'p1170_inv@example.invalid', now() - interval '2 minutes');

select throws_ok($$insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', 'a1170000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated',
          'p1170_stranger@example.invalid', '{"provider":"google"}', '{"full_name":"Stranger"}', now(), now())$$,
  '42501', null, 'h1 an email-locked hold refuses a Google account with another email');
select is((select used_by from public.invite_oauth_holds where id = 'c1170000-0000-4000-8000-000000000001'), null,
          'h2 the locked hold is still open');

-- An open hold with no lock (made later) is there too: the stranger takes that one, never the locked one.
insert into public.invite_oauth_holds (id, invite_id, email, created_at) values
  ('c1170000-0000-4000-8000-000000000002', 'b1170000-0000-4000-8000-000000000002', null, now() - interval '1 minute');
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'a1170000-0000-4000-8000-0000000000c2', 'authenticated', 'authenticated',
        'p1170_other@example.invalid', '{"provider":"google"}', '{"full_name":"Other Person"}', now(), now());
select is((select used_by from public.invite_oauth_holds where id = 'c1170000-0000-4000-8000-000000000002'),
          'a1170000-0000-4000-8000-0000000000c2'::uuid, 'h3 another email takes the unlocked hold');
select is((select used_by from public.invite_oauth_holds where id = 'c1170000-0000-4000-8000-000000000001'), null,
          'h4 and leaves the locked hold alone');

-- The invited email takes its own hold, even with an older-or-newer unlocked one open.
insert into public.invite_oauth_holds (id, invite_id, email, created_at) values
  ('c1170000-0000-4000-8000-000000000003', 'b1170000-0000-4000-8000-000000000002', null, now() - interval '10 minutes');
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'a1170000-0000-4000-8000-0000000000c3', 'authenticated', 'authenticated',
        'P1170_Inv@example.invalid', '{"provider":"apple"}', '{"full_name":"Invited Person"}', now(), now());
select is((select used_by from public.invite_oauth_holds where id = 'c1170000-0000-4000-8000-000000000001'),
          'a1170000-0000-4000-8000-0000000000c3'::uuid, 'h5 the invited email (any case) takes the locked hold first');
select is((select role::text || '/' || signup_source from public.profiles where id = 'a1170000-0000-4000-8000-0000000000c3'), 'agent/invite',
          'h6 a plain agent, source invite');
select is((select used_by from public.invite_oauth_holds where id = 'c1170000-0000-4000-8000-000000000003'), null,
          'h7 the unlocked hold stays open for someone else');

-- ── M3: own rows only ─────────────────────────────────────────────────────────────────────────────────────────────
insert into public.leads (id, business_name, assigned_rep_id) values
  ('d1170000-0000-4000-8000-000000000001', 'P1170 lead', 'a1170000-0000-4000-8000-00000000000a');
insert into public.appointments (id, lead_id, rep_id, closer_id) values
  ('e1170000-0000-4000-8000-000000000001', 'd1170000-0000-4000-8000-000000000001', 'a1170000-0000-4000-8000-00000000000a', null);
insert into public.calls (lead_id, rep_id) values ('d1170000-0000-4000-8000-000000000001', 'a1170000-0000-4000-8000-00000000000a');
insert into public.messages (sender_id, sender_name, recipient, body) values
  ('a1170000-0000-4000-8000-00000000000a', 'Agent A', 'nate', 'p1170 test');

select set_config('request.jwt.claims', '{"sub":"a1170000-0000-4000-8000-00000000000b","role":"authenticated"}', true),
       set_config('role', 'authenticated', true);
select is((select count(*) from public.calls where rep_id = 'a1170000-0000-4000-8000-00000000000a'), 0::bigint, 'r1 B can''t read A''s calls');
select is((select count(*) from public.appointments where id = 'e1170000-0000-4000-8000-000000000001'), 0::bigint, 'r2 B can''t read A''s appointment');
update public.appointments set closer_notes = 'b was here' where id = 'e1170000-0000-4000-8000-000000000001';
select is((select count(*) from public.leads where id = 'd1170000-0000-4000-8000-000000000001'), 0::bigint, 'r3 B can''t read A''s lead (it has an appointment)');
select is((select count(*) from public.messages where sender_id = 'a1170000-0000-4000-8000-00000000000a'), 0::bigint, 'r4 B can''t read A''s message to nate');
update public.messages set read = true where sender_id = 'a1170000-0000-4000-8000-00000000000a';
reset role;
select is((select closer_notes from public.appointments where id = 'e1170000-0000-4000-8000-000000000001'), null, 'r5 B''s update of A''s appointment changed nothing');
select is((select read from public.messages where sender_id = 'a1170000-0000-4000-8000-00000000000a'), false, 'r6 B''s update of A''s message changed nothing');

select set_config('request.jwt.claims', '{"sub":"a1170000-0000-4000-8000-00000000000a","role":"authenticated"}', true),
       set_config('role', 'authenticated', true);
select is((select count(*) from public.appointments where id = 'e1170000-0000-4000-8000-000000000001')
          + (select count(*) from public.leads where id = 'd1170000-0000-4000-8000-000000000001')
          + (select count(*) from public.calls where rep_id = 'a1170000-0000-4000-8000-00000000000a'), 3::bigint,
          'r7 A still reads their own appointment, lead and call');
reset role;

-- ── L3 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
select ok(pg_get_constraintdef((select oid from pg_constraint where conname = 'commission_payouts_status_check')) like '%processing%',
          'p1 payouts can be processing');

select * from finish();
rollback;
