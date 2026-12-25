-- p1260_old_leftovers.sql — NOT RUN. Its own yes from Brayden (Test Board card 1260-old-leftovers).
-- Clears what people who deleted their account BEFORE P1260 left behind, with the same clean-up everyone gets now. Deletes real rows: can't be undone.
-- Dec 25: 10 deleted accounts, 8 left something (6 an invite with their email or phone, 1 the computer and city they signed in from, 1 their name
-- in a bell or email). Nobody left recruit answers or files. Count again first: the read-only query is in brain/Account Deletion.md (vault).
-- Run after 385. If p1260_everyone.sql is in too, their name also comes off the two permanent records.
-- Their old name and email are gone from the profile, so they come from the admin log's line for the day the account was made,
-- or from the team's list.
begin;
do $$
declare g record; o public.profiles; a jsonb; n int := 0;
begin
  for g in select id from public.profiles where deleted_at is not null order by deleted_at loop
    select * into o from public.profiles where id = g.id;
    select new_values into a from public.admin_audit_log where target_table = 'profiles' and target_id = g.id::text and action = 'insert' order by at limit 1;
    o.full_name := coalesce(nullif(btrim(a ->> 'full_name'), ''), o.full_name); o.email := coalesce(a ->> 'email', o.email); o.phone := coalesce(a ->> 'phone', o.phone); o.npn := coalesce(a ->> 'npn', o.npn);
    -- a recruit's account starts as "New user"; their name is on the team's list
    if o.full_name in ('New user', 'Deleted user') then o.full_name := coalesce((select name from public.team_people where agent_id = g.id and name <> 'Deleted user' limit 1), o.full_name); end if;
    perform public.account_clear(o);
    if to_regprocedure('public.account_clear_logs(public.profiles)') is not null then execute 'select public.account_clear_logs($1)' using o; end if;
    n := n + 1;
  end loop;
  raise notice '% deleted accounts cleaned', n;
end $$;
commit;
