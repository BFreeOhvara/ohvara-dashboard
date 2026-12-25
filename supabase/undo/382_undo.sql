-- Undo for 382. Run whole. Put the site back first and take the eterna-door function down; nothing else reads these.
-- What the door already saved on people stays (npn, email, carriers, states, program, stats): undo those runs in the portal BEFORE this.
begin;
do $$ begin if to_regnamespace('cron') is not null then perform cron.unschedule('eterna-door-watch'); end if; exception when others then null; end $$;
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.raven_ideas(boolean)'::regprocedure);
  execute replace(d, '''from'', case when i.source = ''grok'' then ''from Grok'' end, ''seen'', i.extra, ', '');
  d := pg_get_functiondef('public.team_tracker()'::regprocedure);
  execute replace(d, ', ''door'', door_for(tid))', ')');
  d := pg_get_functiondef('public.team_people_json(uuid)'::regprocedure);
  execute replace(d, ' ''eterna'', p.eterna, ''calls'', door_calls_json(p.id),', '');
  d := pg_get_functiondef('public.team_people_merge(uuid, uuid)'::regprocedure);
  d := regexp_replace(d, '  update team_call_days c set.*?  delete from team_people where id = d\.id;', '  delete from team_people where id = d.id;');
  execute replace(d, E'\n  update team_people set eterna = coalesce(eterna, d.eterna) where id = k.id;', '');
end $do$;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'door\_%' or p.proname = 'my_eterna_calls') loop execute format('drop function %s', f); end loop;
end $$;
drop table public.team_call_days, public.door_asks, public.door_others, public.door_runs, public.door_teams;
alter table public.team_people drop column eterna;
delete from public.ideas where source = 'grok';
alter table public.ideas drop column source, drop column extra;
delete from public.notifications where type in ('eterna_door', 'eterna_calls');
delete from public.notification_types where type in ('eterna_door', 'eterna_calls');
commit;
