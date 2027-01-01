-- P1248: takes everything a robot run made off the test copy again: its people, their leads, clients, Tracker rows and what hangs on them.
-- One call at the end of every run (lib.mjs cleanup). It also takes what a run that crashed over 3 hours ago left. The copy only.

-- what belongs to the robots: this run's word is in every email and name it made
create or replace function copy.robot_ids(p_run text, p_leads uuid[], p_policies uuid[], p_people uuid[], out runs text[], out who uuid[], out folks uuid[], out l uuid[], out p uuid[], out s uuid[], out idea uuid[])
language plpgsql set search_path = public as $$
begin
  if p_run !~ '^[a-z]{6}$' then raise exception 'Which run?'; end if;
  select array_agg(distinct x) into runs from (select p_run x
    union all select split_part(email, '.', 2) from auth.users where email like 'robot.%@notices.ohvara.com' and created_at < now() - interval '3 hours'
    union all select lower(split_part(name, ' ', 3)) from team_people where name ~ '^Robot \w+ [A-Z][a-z]{5}$' and created_at < now() - interval '3 hours') z;
  select coalesce(array_agg(id), '{}') into who from auth.users where email like 'robot.%@notices.ohvara.com' and split_part(email, '.', 2) = any (runs);
  select coalesce(array_agg(id), '{}') into folks from team_people where id = any (p_people) or agent_id = any (who) or (name ~ '^Robot \w+ [A-Z][a-z]{5}$' and lower(split_part(name, ' ', 3)) = any (runs)) or id in (select person_id from team_path where user_id = any (who));
  select coalesce(array_agg(id), '{}') into l from leads where id = any (p_leads) or assigned_rep_id = any (who);
  select coalesce(array_agg(id), '{}') into p from policies where id = any (p_policies) or agent_id = any (who);
  select coalesce(array_agg(id), '{}') into s from call_sheets where agent_id = any (who);
  select coalesce(array_agg(distinct idea_id), '{}') into idea from idea_people where agent_id = any (who) and is_first;   -- its own ideas; a "me too" on somebody's idea only takes that back
end $$;

-- the files of its recruits: they're taken out of storage before their rows go
create or replace function copy.robot_files(p_run text, p_leads uuid[], p_policies uuid[], p_people uuid[]) returns jsonb language sql set search_path = public as $$
  select coalesce(jsonb_agg(path), '[]') from team_path_files where person_id = any ((copy.robot_ids(p_run, p_leads, p_policies, p_people)).folks) $$;

-- rows that refuse to let their person go (billing notes and the like). The database knows which ones, so this list keeps itself. Some of these
-- logs can't be deleted from at all, so it's called with the rules off.
create or replace function copy.robot_logs(p_run text, p_leads uuid[], p_policies uuid[], p_people uuid[]) returns void language plpgsql set search_path = public as $$
declare i record; r record;
begin
  select * into i from copy.robot_ids(p_run, p_leads, p_policies, p_people);
  for r in select c.conrelid::regclass t, a.attname c, case c.confrelid when 'public.leads'::regclass then i.l when 'public.policies'::regclass then i.p when 'public.team_people'::regclass then i.folks else i.who end v
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
            where c.contype = 'f' and c.confdeltype in ('a', 'r') and c.connamespace = 'public'::regnamespace and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass, 'public.leads'::regclass, 'public.policies'::regclass, 'public.team_people'::regclass)
              and c.conrelid not in ('public.policies'::regclass, 'public.profiles'::regclass) loop
    execute format('delete from %s where %I = any ($1)', r.t, r.c) using r.v;
  end loop;
  delete from doc_audit where policy_id = any (i.p);   -- goes with its client by itself, but refuses to while the rules are on
end $$;

create or replace function copy.robot_clean(p_run text, p_leads uuid[], p_policies uuid[], p_people uuid[], p_everywhere boolean default false) returns jsonb
language plpgsql set search_path = public as $$
declare i record; r record; n int; ids uuid[]; found text[] := '{}';
begin
  select * into i from copy.robot_ids(p_run, p_leads, p_policies, p_people);
  ids := i.who || i.folks || i.l || i.p || i.s || i.idea;
  -- a page that crashed for the test admin writes a line in her name; she stays, the lines since this run began don't
  delete from bug_reports where reporter_id = 'c0c0c0c0-0000-4000-8000-000000000001' and description like '[Automatic]%' and created_at >= (select min(created_at) from auth.users where id = any (i.who));
  -- what a robot does rings other people's bells too: those lines hold its run's word, or tell of a message it wrote
  with bells as (delete from notifications where created_at >= (select min(created_at) from auth.users where id = any (i.who)) and (concat_ws(' ', title, detail) ~* ('\m(' || array_to_string(i.runs, '|') || ')\M')
      or dedupe_key in (select 'pm:' || id from policy_messages where sender_id = any (i.who) union all select 'dm:' || id from direct_messages where sender_id = any (i.who) union all select 'client_alone:' || unnest(i.who))) returning id)
  delete from notification_emails where notification_id in (select id from bells);
  -- the short list: rows that would stay behind with nobody on them, because their link is only loosened when its person goes
  -- (working hours go first: while they go, the database writes the agent a lead setting, and that needs the agent to be there still)
  for r in select * from (values ('agent_working_hours', 'agent_id', i.who), ('call_sheet_health', 'sheet_id', i.s), ('call_sheets', 'id', i.s), ('team_wins', 'agent_id', i.who), ('deedstone_calls', 'lead_id', i.l), ('deedstone_calls', 'policy_id', i.p), ('call_attempts', 'lead_id', i.l), ('call_attempts', 'policy_id', i.p),
      ('inbound_events', 'lead_id', i.l), ('inbound_events', 'agent_id', i.who), ('activity_log', 'lead_id', i.l), ('activity_log', 'agent_id', i.who), ('activity_log', 'subject_id', i.who), ('activity_log', 'actor_id', i.who), ('activity_log', 'person_id', i.folks),
      ('idea_notes', 'agent_id', i.who), ('idea_people', 'agent_id', i.who), ('ideas', 'id', i.idea), ('bug_reports', 'reporter_id', i.who), ('agent_team_log', 'agent_id', i.who), ('save_policies', 'person_id', i.folks)) x (t, c, v) loop
    execute format('delete from public.%I where %I = any ($1)', r.t, r.c) using r.v;
  end loop;
  update leads set client_policy_id = null, booking_id = null where id = any (i.l) and (client_policy_id is not null or booking_id is not null);   -- a lead and the client it became point at each other
  update policies set assigned_fulfillment_id = null where assigned_fulfillment_id = any (i.who) and not id = any (i.p);   -- the database can hand another robot's client to this run's VA
  delete from policies where id = any (i.p); delete from leads where id = any (i.l); delete from team_people where id = any (i.folks); delete from auth.users where id = any (i.who);
  delete from pending_signups where email like 'robot.%@notices.ohvara.com' and split_part(email, '.', 2) = any (i.runs);
  delete from rep_invites where invited_email like 'robot.%@notices.ohvara.com' and split_part(invited_email, '.', 2) = any (i.runs);
  delete from team_applications where email like 'robot.%@notices.ohvara.com' and split_part(email, '.', 2) = any (i.runs);   -- and the call it booked
  update door_teams d set uplines = coalesce((select jsonb_object_agg(u.key, u.value) from jsonb_each(d.uplines) u where u.key !~ ('\m(' || array_to_string(i.runs, '|') || ')\M')), '{}') where d.uplines::text ~ ('\m(' || array_to_string(i.runs, '|') || ')\M');   -- P1301: who a robot leader said that somebody is
  delete from pay_rates where source = 'robot'; delete from pay_rules where source = 'robot'; delete from pay_carriers where note = 'robot';   -- P1284: the made-up comp grid the Pay job brings
  delete from copy.caught where to_whom ~ 'robot\.\w+\.\w+@notices\.ohvara\.com';

  -- for whoever adds a job: does any table still hold one of them?
  if p_everywhere then
    for r in select c.table_name t, string_agg(format('%I = any ($1)', c.column_name), ' or ') w from information_schema.columns c join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE'
              where c.table_schema = 'public' and c.data_type = 'uuid' and c.table_name <> 'admin_audit_log' group by 1 loop
      execute format('select count(*) from public.%I where %s', r.t, r.w) into n using ids;
      if n > 0 then found := found || format('%s (%s)', r.t, n); end if;
    end loop;
  end if;
  return jsonb_build_object('accounts', cardinality(i.who), 'leads', cardinality(i.l), 'clients', cardinality(i.p), 'people', cardinality(i.folks), 'old', cardinality(i.runs) - 1, 'left', found);
end $$;
