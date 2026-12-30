-- P1243 — what somebody is paid stays on their own Pay page. These fail the day a later migration opens it up:
--   1. no table has rights for anyone, the service role included   2. no other function reads one   3. only the listed functions can be called
begin;
select plan(6);
select is((select count(*)::int from pg_class c cross join (values ('anon'), ('authenticated'), ('service_role')) r(name) cross join (values ('select'), ('insert'), ('update'), ('delete')) p(priv)
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname ~ '^pay_(teams|people|marks|carriers|rates|rules|proof|fit|runs|slips|balances|looks|grid_runs|held|products|policies|names)$' and has_table_privilege(r.name, c.oid, p.priv)), 0, 'nobody has rights on a pay table');
select is((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname ~ '^pay_(teams|people|marks|carriers|rates|rules|proof|fit|runs|slips|balances|looks|grid_runs|held|products|policies|names)$' and c.relrowsecurity), 17, 'all seventeen are there, with row security on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename ~ '^pay_(teams|people|marks|carriers|rates|rules|proof|fit|runs|slips|balances|looks|grid_runs|held|products|policies|names)$'), 0, 'and no policy lets anyone in');
select is((select coalesce(string_agg(p.proname, ', ' order by p.proname), '') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~ '\mpay_(teams|people|marks|carriers|rates|rules|proof|fit|runs|slips|balances|looks|grid_runs|held|products|policies|names|of|item|deals|guess|match|fit_slips)\M' and p.proname !~ '^(pay_|my_pay$|my_pay_)'
            and p.proname not in ('account_clear', 'admin_whats_new')), '',   -- one takes a deleted admin's name off a look (411), one only asks if Pay is on for a team (410)
          'no other function in Ohvara reads them. Yours needs Brayden''s yes first');
select is((select string_agg(r.rolname || ':' || p.proname, ' ' order by r.rolname, p.proname) from pg_proc p cross join pg_roles r where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(pay_|my_pay$|my_pay_)' and r.rolname in ('anon', 'authenticated', 'service_role') and has_function_privilege(r.oid, p.oid, 'execute')),
          'authenticated:my_pay authenticated:my_pay_erase authenticated:my_pay_grid authenticated:my_pay_mark authenticated:my_pay_products authenticated:my_pay_real authenticated:my_pay_set authenticated:pay_admin authenticated:pay_grid_answer authenticated:pay_grid_undo authenticated:pay_look authenticated:pay_real_ok authenticated:pay_real_set authenticated:pay_set service_role:pay_ask service_role:pay_grid_take service_role:pay_take', 'only these can be called, each checks who''s asking');
select is((select coalesce(string_agg(p.proname, ', ' order by p.proname), '') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(pay_|my_pay$|my_pay_)' and p.prokind = 'f' and not coalesce(p.proconfig, '{}') && array['search_path=public']), '', 'every one names its schema');
select * from finish();
rollback;
