-- Undo for 394 (P1243). Run whole. Put the site and the functions (athena, eterna-pay) back first. Everything on the Pay page goes: what
-- agents typed, Eterna's lines, the grid and the rules. Deals, clients and leads were never changed, so they stay as they are.
begin;
delete from public.save_policies where num like 'DEMO-PAY-%' and team_id in (select id from public.agent_teams where is_test);   -- the made-up ones Test Agent looks at
drop trigger if exists pay_account_gone on public.profiles;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(pay_|my_pay$|my_pay_)' loop execute format('drop function if exists %s cascade', f); end loop;
end $$;
drop table if exists public.pay_looks, public.pay_balances, public.pay_slips, public.pay_runs, public.pay_fit, public.pay_proof, public.pay_rules, public.pay_rates, public.pay_carriers, public.pay_marks, public.pay_people, public.pay_teams;
commit;
