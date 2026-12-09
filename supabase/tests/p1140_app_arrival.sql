-- p1140_app_arrival — pgTAP checks for 314_p1140_app_arrival.sql: a new account has no decision yet, the first
-- decision sticks, opening the phone app is stamped once and settles an undecided sheet, people can't write the table
-- directly or read someone else's row, and the video's own record (agent_intro_seen) is never touched.
-- ROLLBACK-ONLY: its own test users (p1140_*@example.invalid).
-- RUN: `npm run test:sql -- supabase/tests/p1140_app_arrival.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', 'p1140_' || u.n || '@example.invalid',
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'),
       jsonb_build_object('full_name', u.full_name), now(), now()
  from (values
    ('b1140000-0000-4000-8000-00000000000a'::uuid, 'phone', 'Pat Phone'),
    ('b1140000-0000-4000-8000-00000000000b'::uuid, 'desk', 'Dee Desk'),
    ('b1140000-0000-4000-8000-00000000000c'::uuid, 'app', 'Abe App')
  ) as u(id, n, full_name);

create function pg_temp.as_user(me uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end; $$;
create function pg_temp.st() returns jsonb language sql as $$ select public.app_arrival_state() $$;

-- ── a. a brand-new account: nothing decided ─────────────────────────────────────────
select pg_temp.as_user('b1140000-0000-4000-8000-00000000000a');
select is(pg_temp.st()->>'sheet', null, 'a1 new account: sheet not decided');
select is(pg_temp.st()->>'app_opened', 'false', 'a2 new account: app never opened');

-- ── b. phone browser: shown, and it sticks ──────────────────────────────────────────
select lives_ok($$ select public.mark_app_arrival('sheet_shown') $$, 'b1 mark sheet_shown');
select is(pg_temp.st()->>'sheet', 'shown', 'b2 sheet is shown');
select ok(pg_temp.st()->>'sheet_at' is not null, 'b3 sheet_at stamped');
select lives_ok($$ select public.mark_app_arrival('sheet_skipped') $$, 'b4 a later skipped call');
select is(pg_temp.st()->>'sheet', 'shown', 'b5 the first decision sticks');
select lives_ok($$ select public.mark_app_arrival('app_opened') $$, 'b6 opens the app');
select is(pg_temp.st()->>'app_opened', 'true', 'b7 app opened recorded, sheet still shown');
select throws_ok($$ select public.mark_app_arrival('watched') $$, null, null, 'b8 any other value is refused');
select throws_ok($$ insert into public.app_arrival (user_id, sheet) values ('b1140000-0000-4000-8000-00000000000b', 'shown') $$, null, null, 'b9 no direct writes');

-- ── c. computer: skipped; never sees another person's row ───────────────────────────
select pg_temp.as_user('b1140000-0000-4000-8000-00000000000b');
select lives_ok($$ select public.mark_app_arrival('sheet_skipped') $$, 'c1 desktop marks skipped');
select is(pg_temp.st()->>'sheet', 'skipped', 'c2 skipped');
select is((select count(*)::int from public.app_arrival), 1, 'c3 reads only their own row');

-- ── d. first load inside the app: sheet settled as skipped ──────────────────────────
select pg_temp.as_user('b1140000-0000-4000-8000-00000000000c');
select public.mark_app_arrival('app_opened');
select is(pg_temp.st()->>'sheet', 'skipped', 'd1 app first: the browser never shows the sheet later');

-- ── e. the video's record is untouched ──────────────────────────────────────────────
reset role;
select is((select count(*)::int from public.agent_intro_seen where user_id::text like 'b1140000-%'), 0, 'e1 no agent_intro_seen rows from the sheet or the app');

select * from finish();
rollback;
