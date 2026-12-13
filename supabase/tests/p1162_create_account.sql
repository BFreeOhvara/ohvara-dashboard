-- p1162_create_account — pgTAP checks for 323_p1162_create_account.sql: names capitalized on every save, and one
-- brand-new Google/Apple account per invite hold while public sign-up is closed (always a plain agent).
--
-- RUN: `npm run test:sql -- supabase/tests/p1162_create_account.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

update public.app_settings set self_signup_open = false where id = 1;

-- ── Names ─────────────────────────────────────────────────────────────────────────────────────────────────────────
select is(public.name_case('mary-jane o''brien'), 'Mary-Jane O''Brien', 'n1 lowercase: capital after hyphen and apostrophe');
select is(public.name_case('JOHN'), 'John', 'n2 all caps');
select is(public.name_case('DeShawn McDonald'), 'DeShawn McDonald', 'n3 mixed case kept exactly');
select is(public.name_case('  sam   ellis '), 'Sam Ellis', 'n4 spaces trimmed and collapsed');
select is(public.name_case('john smith III'), 'John Smith III', 'n5 Roman-numeral suffix kept');
select is(public.name_case('pat@example.com'), 'pat@example.com', 'n6 an email is left alone');
select is(public.name_case('New user'), 'New user', 'n6b the New user stand-in is left alone');
select is(public.name_case('AJ smith'), 'AJ Smith', 'n6d initials in capitals are kept');
select is(public.name_case('Test agent_a'), 'Test agent_a', 'n6c a word that isn''t a name word is left alone');

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'a1162000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated',
        'p1162_lead@example.invalid', '{"provider":"email","role":"agent"}', '{"full_name":"mary-jane o''brien"}', now(), now());
select is((select full_name from public.profiles where id = 'a1162000-0000-4000-8000-00000000000a'), 'Mary-Jane O''Brien',
          'n7 a new profile is saved capitalized');
update public.profiles set full_name = 'JOHN smith' where id = 'a1162000-0000-4000-8000-00000000000a';
select is((select full_name from public.profiles where id = 'a1162000-0000-4000-8000-00000000000a'), 'John Smith', 'n8 an edit is capitalized');
update public.profiles set full_name = 'DeShawn McDonald' where id = 'a1162000-0000-4000-8000-00000000000a';
select is((select full_name from public.profiles where id = 'a1162000-0000-4000-8000-00000000000a'), 'DeShawn McDonald', 'n9 a mixed-case edit is kept');

-- ── Google / Apple from an invite ─────────────────────────────────────────────────────────────────────────────────
select throws_ok($$insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', 'a1162000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated',
          'p1162_g1@example.invalid', '{"provider":"google"}', '{"full_name":"Gee One"}', now(), now())$$,
  '42501', null, 'g1 sign-up closed, no hold: Google can''t make an account');

insert into public.rep_invites (id, token, role, created_by, expires_at, channel, invited_email)
values ('b1162000-0000-4000-8000-000000000001', 'p1162tok0001', 'agent', 'a1162000-0000-4000-8000-00000000000a', now() + interval '7 days', 'email', 'p1162_inv@example.invalid');
insert into public.invite_oauth_holds (invite_id) values ('b1162000-0000-4000-8000-000000000001');

select throws_ok($$insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', 'a1162000-0000-4000-8000-00000000000e', 'authenticated', 'authenticated',
          'p1162_e1@example.invalid', '{"provider":"email"}', '{"full_name":"Em One"}', now(), now())$$,
  '42501', null, 'g2 an email sign-up never takes a Google/Apple hold');

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'a1162000-0000-4000-8000-00000000000c', 'authenticated', 'authenticated',
        'p1162_g2@example.invalid', '{"provider":"google"}', '{"full_name":"gee two"}', now(), now());
select is((select role::text || '/' || signup_source from public.profiles where id = 'a1162000-0000-4000-8000-00000000000c'), 'agent/invite',
          'g3 with a hold: a plain agent, source invite');
select is((select used_by from public.invite_oauth_holds where invite_id = 'b1162000-0000-4000-8000-000000000001'),
          'a1162000-0000-4000-8000-00000000000c'::uuid, 'g4 the hold names the account it let in');
select is((select full_name from public.profiles where id = 'a1162000-0000-4000-8000-00000000000c'), 'Gee Two', 'g5 Google name capitalized');
select throws_ok($$insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', 'a1162000-0000-4000-8000-00000000000d', 'authenticated', 'authenticated',
          'p1162_g3@example.invalid', '{"provider":"apple"}', '{}', now(), now())$$,
  '42501', null, 'g6 one account per hold');

insert into public.invite_oauth_holds (invite_id, expires_at) values ('b1162000-0000-4000-8000-000000000001', now() - interval '1 minute');
select throws_ok($$insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', 'a1162000-0000-4000-8000-00000000000f', 'authenticated', 'authenticated',
          'p1162_g4@example.invalid', '{"provider":"apple"}', '{}', now(), now())$$,
  '42501', null, 'g7 an expired hold lets nobody in');

-- ── Locked doors ──────────────────────────────────────────────────────────────────────────────────────────────────
select ok(not has_table_privilege('anon', 'public.invite_oauth_holds', 'select')
          and not has_table_privilege('authenticated', 'public.invite_oauth_holds', 'select'), 'd1 holds: service role only');
select ok(not has_function_privilege('anon', 'public.name_case(text)', 'execute'), 'd2 anon can''t run name_case');

select * from finish();
rollback;
