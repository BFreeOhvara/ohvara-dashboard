-- 364 P1228: the live database refuses an update with no WHERE. The one row of team_ai_line is id = true.
create or replace function public.team_ai_line_set(p jsonb) returns jsonb
language sql security definer set search_path = public as $$
  update team_ai_line set number = coalesce(p ->> 'number', number), agent_id = coalesce(p ->> 'agent_id', agent_id), llm_id = coalesce(p ->> 'llm_id', llm_id), voice_id = coalesce(p ->> 'voice_id', voice_id), updated_at = now()
  where id returning to_jsonb(team_ai_line)
$$;
