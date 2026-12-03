-- 296_p1006_trigger_fn_grants (P1006 test run, Dec 2): three trigger functions are callable by signed-out and
-- signed-in callers on live, against the P922 rule (supabase/tests/p922_locked_doors.sql, check 2).
-- Postgres refuses to run a trigger function outside a trigger, so nothing was exposed; this just shuts the doors.
-- Triggers keep firing: a trigger does not check the caller's EXECUTE on its function.
-- NOT APPLIED: needs Brayden's yes (P1006 hard stop on database changes).
revoke execute on function public.agent_lead_settings_paid_guard() from public, anon, authenticated;
revoke execute on function public.leads_paid_agents_only() from public, anon, authenticated;
revoke execute on function public.profiles_guard_data_view() from public, anon, authenticated;
