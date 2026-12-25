-- Undo for 388 (P1240). Run whole. Put the site and the eterna-door function back first; nothing else reads these.
-- Everything Eterna sent about policies goes with it. No client, policy, bill or VA step elsewhere is touched, except a save call a leader already gave our VAs: that stays.
begin;
do $$ begin if to_regnamespace('cron') is not null then perform cron.unschedule('policies-need-saving'); end if; exception when others then null; end $$;
do $do$
declare d text;
begin
  d := replace(pg_get_functiondef('public.door_save(uuid)'::regprocedure), E'\r', '');
  execute replace(d, E'  if r.kind = ''policies'' then bef := save_run(r.id); r.items := ''[]''; end if;\n', '');
  d := replace(pg_get_functiondef('public.door_run_undo(uuid)'::regprocedure), E'\r', '');
  execute replace(d, E'    if r.kind = ''policies'' then kept := kept + save_undo(x, r.id)::int; continue; end if;\n', '');
  d := replace(pg_get_functiondef('public.door_take(uuid, text, text, date, jsonb)'::regprocedure), E'\r', '');
  d := replace(d, ' when ''policies'' then ''policy'' else ''calls'' end', ' else ''calls'' end');
  d := replace(d, 'items, found, seen, notes)', 'items, found, notes)');
  d := replace(d, 'case when jsonb_typeof(p -> ''seen'') = ''array'' then array(select jsonb_array_elements_text(p -> ''seen'')) end, ', '');
  execute replace(d, 'case when p_kind = ''policies'' then case when n = 1 then '' policy'' else '' policies'' end when n = 1 then', 'case when n = 1 then');
  d := replace(pg_get_functiondef('public.door_admin()'::regprocedure), E'\r', '');
  execute replace(d, '''saving'', coalesce((select is_on from save_teams z where z.team_id = t.id), false), ', '');
  d := replace(pg_get_functiondef('public.team_people_merge(uuid, uuid)'::regprocedure), E'\r', '');
  execute replace(d, '  update save_policies set person_id = k.id where person_id = d.id;
  update save_policies set also = array_replace(also, d.id, k.id) where d.id = any (also);
', '');
end $do$;
drop function public.save_set(uuid, boolean), public.save_days_set(int, int, int), public.save_offer_answer(uuid, boolean), public.save_choose(uuid, text, uuid), public.save_takers(uuid, text), public.save_act(uuid, text), public.save_team(), public.save_mine(), public.save_daily(), public.save_ctx(uuid),
  public.save_undo(jsonb, uuid), public.save_run(uuid), public.save_apply(uuid, date, uuid, jsonb, uuid), public.save_team_of(uuid), public.save_say(uuid, text, text, uuid);
drop function public.save_json(public.save_policies, public.save_teams, boolean), public.save_can_take(public.save_policies, uuid), public.save_level(public.save_policies, public.save_teams), public.save_open(public.save_policies, public.save_teams), public.save_vas(public.save_policies),
  public.save_stopped(public.save_policies), public.save_phone(public.save_policies), public.save_owner(public.save_policies), public.save_who(public.save_policies), public.save_active(uuid), public.save_day(timestamptz), public.save_rank(text);
drop table public.save_log, public.save_policies, public.save_teams;
delete from public.door_runs where kind = 'policies';
update public.door_teams set oks = oks - 'policies', last = last - 'policies';
update public.team_tracker_settings set imports = imports - 'policies' where imports ? 'policies';
alter table public.door_runs drop constraint door_runs_kind_check;
alter table public.door_runs add constraint door_runs_kind_check check (kind in ('contracting', 'onboarding', 'calls'));
alter table public.door_runs drop column seen;
delete from public.notifications where type in ('save_mine', 'save_team', 'save_offer');
delete from public.notification_types where type in ('save_mine', 'save_team', 'save_offer');
commit;
