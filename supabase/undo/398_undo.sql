-- Undo for 398 (P1279). Run whole. Put the site and the fulfillment-call function back first; nothing else reads these.
-- Test calls already made stay on Test Agent's lead like any call. No real lead, client or bill is touched.
begin;
do $do$
declare d text;
begin
  d := replace(pg_get_functiondef('public.deedstone_call_begin(uuid, uuid, uuid)'::regprocedure), E'\r', '');
  execute replace(d, ' and coalesce(current_setting(''ohvara.owner_test'', true), '''') <> ''on''', '');
end $do$;
drop trigger if exists owner_test_account_gone on public.profiles;
drop function public.owner_test_account_gone(), public.owner_test_heard(uuid, boolean), public.owner_tests(), public.owner_test_begin(uuid, text), public.owner_test_target(uuid, text), public.owner_test_settle(uuid);
drop table public.owner_test_runs, public.owner_test_setup;
commit;
