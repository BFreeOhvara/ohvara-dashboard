-- Undo for 389 (P1240, part 2). Run before 388's undo. Calls already handed to our VAs stay as they are.
begin;
do $do$
declare d text;
begin
  d := replace(pg_get_functiondef('public.save_apply(uuid, date, uuid, jsonb, uuid)'::regprocedure), E'\r', '');
  d := replace(d, '      s.acted := s.acted or exists (select 1 from servicing_tasks k where k.id = s.task_id and k.status in (''in_progress'', ''done''));' || E'\n', '');
  execute replace(d, '  if s.closed_on is not null and o.closed_on is null then perform save_vas_off(s.id, ''good''); elsif new_ or o.cls is distinct from s.cls then perform save_to_vas(s.id); end if;' || E'\n', '');
  d := replace(pg_get_functiondef('public.save_undo(jsonb, uuid)'::regprocedure), E'\r', '');
  execute replace(d, '  if s.task_id is not null and s.task_id::text is distinct from x -> ''was'' ->> ''task_id'' then perform save_vas_off(s.id, ''undone''); update save_policies set task_id = null where id = s.id; end if;' || E'\n', '');
  d := replace(pg_get_functiondef('public.save_act(uuid, text)'::regprocedure), E'\r', '');
  execute replace(d, '    if p_act = ''client_yes'' then perform save_to_vas(s.id); end if;' || E'\n', '');
  d := replace(pg_get_functiondef('public.save_json(save_policies, save_teams, boolean)'::regprocedure), E'\r', '');
  execute replace(d, 'coalesce((select save_serves(q.agent_id) from policies q where q.id = s.policy_id), false)', 'coalesce((select x.has_servicing from profiles x join policies q on q.agent_id = x.id where q.id = s.policy_id), false)');
  d := replace(pg_get_functiondef('public.save_choose(uuid, text, uuid)'::regprocedure), E'\r', '');
  execute replace(d, 'save_serves(q.agent_id)', 'coalesce((select has_servicing from profiles where id = q.agent_id), false)');
  d := replace(pg_get_functiondef('public.save_daily()'::regprocedure), E'\r', '');
  execute replace(d, 'set task_id = null, moved_at = now(), acted = s.acted or k.status = ''done'', fixed_at = case when k.outcome = ''saved'' then now() end from', 'set task_id = null, moved_at = now() from');
end $do$;
drop function public.save_vas_off(uuid, text), public.save_to_vas(uuid, uuid), public.save_serves(uuid);
commit;
