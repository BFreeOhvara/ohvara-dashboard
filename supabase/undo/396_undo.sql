-- Undo for 396 (P1270). Run whole. Put the site and the athena, team-ai and eterna-door functions back first; nothing else reads these.
-- The goals and Eterna's 30-day and chargeback percents go with it. No policy, client or bill is touched.
begin;
do $do$
declare d text;
begin
  d := replace(pg_get_functiondef('public.door_apply(uuid, text, date, uuid, jsonb, jsonb, uuid)'::regprocedure), E'\r', '');
  d := replace(d, ' x.d30 := door_num(r, ''d30'', 0, 100); x.rcb := door_num(r, ''rcb'', 0, 100);', '');
  d := replace(d, ' d30 = excluded.d30, rcb = excluded.rcb,', '');
  execute replace(d, '(coalesce(p.stats, ''{}''::jsonb) - array[''m3'', ''d30'', ''rcb'']) || jsonb_strip_nulls(jsonb_build_object(''close'', x.close, ''calls'', x.mtd_calls, ''m3'', x.m3, ''d30'', x.d30, ''rcb'', x.rcb))', 'coalesce(p.stats, ''{}''::jsonb) || jsonb_strip_nulls(jsonb_build_object(''close'', x.close, ''calls'', x.mtd_calls, ''m3'', x.m3))');
  d := replace(pg_get_functiondef('public.team_tracker_import(text, jsonb)'::regprocedure), E'\r', '');
  d := replace(d, ' || case when t -> ''stats'' ? ''d30'' then array[''d30''] else ''{}''::text[] end || case when t -> ''stats'' ? ''rcb'' then array[''rcb''] else ''{}''::text[] end', '');
  execute replace(d, 'stats = case when stat is null then p.stats else (select coalesce(jsonb_object_agg(e.key, e.value), ''{}''::jsonb) from jsonb_each(coalesce(p.stats, ''{}''::jsonb)) e where e.key in (''d30'', ''rcb'')) || stat end', 'stats = coalesce(stat, p.stats)');
  d := replace(pg_get_functiondef('public.door_admin()'::regprocedure), E'\r', '');
  execute replace(d, '''retention'', coalesce((select is_on from retention_teams z where z.team_id = t.id), false), ', '');
end $do$;
drop function public.retention_set(uuid, boolean), public.retention_goals_set(int, int, int), public.retention_for_me(), public.retention_on(), public.retention_mine(date), public.retention_team(date), public.retention_json(uuid, date, uuid), public.retention_word(text);
drop table public.retention_teams;
alter table public.team_call_days drop column d30, drop column rcb;
update public.team_people set stats = stats - array['d30', 'rcb'] where stats ?| array['d30', 'rcb'];
commit;
