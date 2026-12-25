-- p1260_old_leftovers.sql — NOT RUN. Its own yes from Brayden (Test Board card 1260-old-leftovers).
-- Clears what people who deleted their account BEFORE P1260 left behind, with the same clean-up everyone gets now. Deletes real rows: can't be undone.
-- Dec 25: 10 deleted accounts, 8 left something (6 an invite with their email or phone, 1 the computer and city they signed in from, 1 their name
-- in a bell or email). Nobody left recruit answers or files. Count again first: p1260_old_leftovers_count.sql, read only. If it says "files in
-- storage", remove those through storage before this (a row here never takes a file with it).
-- Run after 392. Only what's tied to the old account goes, and nothing made after it was deleted (account_gone_at): someone who came back with the same
-- email keeps their new account, application and invites. Rehearsed on made-up people (p1260_delete_others.sql, part o).
-- Their old name comes from the admin log's line for the day the account was made, or from the team's list.
begin;
do $$
declare g record; o public.profiles; a jsonb; n int := 0;
begin
  for g in select id from public.profiles where deleted_at is not null order by deleted_at loop
    select * into o from public.profiles where id = g.id;
    select new_values into a from public.admin_audit_log where target_table = 'profiles' and target_id = g.id::text and action = 'insert' order by at limit 1;
    o.full_name := coalesce(nullif(btrim(a ->> 'full_name'), ''), o.full_name);
    -- a recruit's account starts as "New user"; their name is on the team's list
    if o.full_name in ('New user', 'Deleted user') then o.full_name := coalesce((select name from public.team_people where agent_id = g.id and name <> 'Deleted user' limit 1), o.full_name); end if;
    -- bells that quote a message or a bug report that went with the account (from 392 on, a trigger drops them). First, while their name is still on them
    perform public.account_drop_bells(array(select n.id from public.notifications n where o.full_name <> 'Deleted user' and (n.title in (o.full_name, 'Bug report from ' || o.full_name) or position(g.id::text in coalesce(n.link, '')) > 0 or starts_with(n.message, o.full_name || ' in Team chat: ') or starts_with(n.message, o.full_name || ': '))
      and ((n.dedupe_key like 'dm:%' and not exists (select 1 from public.direct_messages d where 'dm:' || d.id = n.dedupe_key)) or (n.dedupe_key like 'pm:%' and not exists (select 1 from public.policy_messages d where 'pm:' || d.id = n.dedupe_key))
        or (n.dedupe_key like 'bug:%' and not exists (select 1 from public.bug_reports d where 'bug:' || d.id = n.dedupe_key)) or (n.type = 'team_message' and not exists (select 1 from public.team_messages d where d.id::text = n.data ->> 'message_id')))));
    perform public.account_forget(o);
    n := n + 1;
  end loop;
  raise notice '% deleted accounts cleaned', n;
end $$;
commit;
