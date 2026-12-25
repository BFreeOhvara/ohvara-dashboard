-- P1240, part 2 (Brayden through Raven, Dec 25): with Servicing, our VAs keep doing the calls. When Eterna shows a missed payment or
-- a lapse on an Ohvara client whose agent has Servicing, it goes down the road Servicing already has: payment_missed_record (238) for
-- a miss, the lapse_save step (206) and the "being fixed" mark (246) for a lapse. No second version, no second call. Everyone else: as in 388.
create or replace function public.save_serves(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select has_servicing from profiles where id = p), false) and servicing_active(p) $$;
create or replace function public.save_to_vas(p_id uuid, p_by uuid default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare s save_policies; q policies; k uuid;
begin
  select * into s from save_policies where id = p_id;
  if s.policy_id is null or s.cls not in ('missed', 'lapsed') or s.open_on is null or s.closed_on is not null or s.holder is not null or save_stopped(s) then return false; end if;
  select * into q from policies where id = s.policy_id;
  if q.id is null or not save_serves(q.agent_id) or q.archived_at is not null or q.closed_at is not null or coalesce(q.is_sample, false) then return false; end if;
  if save_vas(s) then return true; end if;   -- they're already on it
  if s.cls = 'missed' then
    perform payment_missed_record(q.id, s.cls_on, 'portal_check', p_by, 'Eterna: ' || coalesce(s.word, 'missed'));   -- opens the call and tells the agent
  else
    update policies set fixing_reason = 'lapsed', fixing_since = s.cls_on where id = q.id and fixing_reason is null;
  end if;
  select id into k from servicing_tasks where policy_id = q.id and kind = 'lapse_save' and status in ('requested', 'scheduled', 'in_progress') order by created_at limit 1;
  if k is null then
    insert into servicing_tasks (agent_id, policy_id, kind, status, due_at, requested_by, requested_by_id, note)
    values (q.agent_id, q.id, 'lapse_save', 'requested', payment_save_deadline(now()), 'system', p_by, 'Eterna shows ' || coalesce(s.word, 'a problem') || ' since ' || to_char(s.cls_on, 'Mon FMDD') || '. Call and get it back on.') returning id into k;
  end if;
  update save_policies set task_id = k where id = s.id;
  perform save_say(s.id, 'vas', null, p_by);
  return true;
end; $$;
-- Eterna shows it paid again, or the update was undone: close the miss the way a "payment received" email does, and let go of a call nobody started.
create or replace function public.save_vas_off(p_id uuid, p_why text) returns void
language plpgsql security definer set search_path = public as $$
declare s save_policies; n int;
begin
  select * into s from save_policies where id = p_id;
  if s.policy_id is null then return; end if;
  update payment_missed_events set resolved_at = now(), resolution = case when p_why = 'undone' then 'cancelled' else 'paid' end where policy_id = s.policy_id and resolved_at is null and (p_why <> 'undone' or lapse_task_id = s.task_id);
  if s.task_id is null then return; end if;
  update servicing_tasks set status = 'cancelled', cancel_reason = case when p_why = 'undone' then 'The Eterna update was undone' else 'Eterna shows it paid again' end where id = s.task_id and status in ('requested', 'scheduled');
  get diagnostics n = row_count;
  if n > 0 then update policies set fixing_reason = null, fixing_since = null where id = s.policy_id and fixing_reason = 'lapsed'; end if;
end; $$;
do $do$
declare d text; was text; f text;
begin
  d := replace(pg_get_functiondef('public.save_apply(uuid, date, uuid, jsonb, uuid)'::regprocedure), E'\r', '');
  if position('save_to_vas' in d) = 0 then
    was := '      s.closed_on := p_day; s.closed_how := case when not s.acted';
    if position(was in d) = 0 then raise exception 'P1240: save_apply changed since this was written'; end if;
    d := replace(d, was, '      s.acted := s.acted or exists (select 1 from servicing_tasks k where k.id = s.task_id and k.status in (''in_progress'', ''done''));' || E'\n' || was);
    was := '  return jsonb_build_object(''p'', p_person, ''s'', s.id,';
    if position(was in d) = 0 then raise exception 'P1240: save_apply changed since this was written'; end if;
    execute replace(d, was, '  if s.closed_on is not null and o.closed_on is null then perform save_vas_off(s.id, ''good''); elsif new_ or o.cls is distinct from s.cls then perform save_to_vas(s.id); end if;' || E'\n' || was);
  end if;
  d := replace(pg_get_functiondef('public.save_undo(jsonb, uuid)'::regprocedure), E'\r', '');
  if position('save_vas_off' in d) = 0 then
    was := '  delete from save_log where item_id = s.id and run_id = p_run;';
    if position(was in d) = 0 then raise exception 'P1240: save_undo changed since this was written'; end if;
    execute replace(d, was, '  if s.task_id is not null and s.task_id::text is distinct from x -> ''was'' ->> ''task_id'' then perform save_vas_off(s.id, ''undone''); update save_policies set task_id = null where id = s.id; end if;' || E'\n' || was);
  end if;
  -- an agent says "yes, that's my client": the VAs start from there
  d := replace(pg_get_functiondef('public.save_act(uuid, text)'::regprocedure), E'\r', '');
  if position('save_to_vas' in d) = 0 then
    was := 'maybe = null where id = s.id;' || E'\n' || '    return save_mine();';
    if position(was in d) = 0 then raise exception 'P1240: save_act changed since this was written'; end if;
    execute replace(d, was, 'maybe = null where id = s.id;' || E'\n' || '    if p_act = ''client_yes'' then perform save_to_vas(s.id); end if;' || E'\n' || '    return save_mine();');
  end if;
  -- "has Servicing" means has it and it's paid, the same everywhere
  foreach f in array array['public.save_json(save_policies, save_teams, boolean)', 'public.save_choose(uuid, text, uuid)'] loop
    d := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
    if position('save_serves' in d) = 0 then
      was := case when f like '%json%' then 'coalesce((select x.has_servicing from profiles x join policies q on q.agent_id = x.id where q.id = s.policy_id), false)' else 'coalesce((select has_servicing from profiles where id = q.agent_id), false)' end;
      if position(was in d) = 0 then raise exception 'P1240: % changed since this was written', f; end if;
      execute replace(d, was, case when f like '%json%' then 'coalesce((select save_serves(q.agent_id) from policies q where q.id = s.policy_id), false)' else 'save_serves(q.agent_id)' end);
    end if;
  end loop;
  -- the VAs finished: saved waits for Eterna to show it, anything else is the agent's again
  d := replace(pg_get_functiondef('public.save_daily()'::regprocedure), E'\r', '');
  if position('k.outcome' in d) = 0 then
    was := 'set task_id = null, moved_at = now() from';
    if position(was in d) = 0 then raise exception 'P1240: save_daily changed since this was written'; end if;
    execute replace(d, was, 'set task_id = null, moved_at = now(), acted = s.acted or k.status = ''done'', fixed_at = case when k.outcome = ''saved'' then now() end from');
  end if;
end $do$;
revoke all on function public.save_serves(uuid), public.save_to_vas(uuid, uuid), public.save_vas_off(uuid, text) from public, anon, authenticated;
grant execute on function public.save_serves(uuid), public.save_to_vas(uuid, uuid), public.save_vas_off(uuid, text) to service_role;
