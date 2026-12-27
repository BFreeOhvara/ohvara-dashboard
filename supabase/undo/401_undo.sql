-- Undo for 401 (P1274). The three checks read agent_in_working_hours again, so an agent with no hours saved can't book. No calls are removed.
begin;
do $do$
declare d text; f text; was text; now_ text; i int;
  c constant text[] := array[
    'public.agent_book_lead(uuid, timestamptz)', 'not public.agent_in_working_hours(v_agent, p_at)', 'not public.agent_open_for(v_agent, p_at, (select state from leads where id = p_lead))',
    'public.agent_book_client_call(uuid, timestamptz, text)', 'not public.agent_in_working_hours(me, p_at)', 'not public.agent_open_for(me, p_at, (select state from policies where id = p_policy))',
    'public.athena_time_ok(timestamptz, uuid)', 'not agent_in_working_hours(me, p_at)', 'not agent_open_for(me, p_at, (select state from leads where id = p_lead))'];
begin
  for i in 1 .. array_length(c, 1) / 3 loop
    f := c[i * 3 - 2]; was := c[i * 3 - 1]; now_ := c[i * 3]; d := pg_get_functiondef(f::regprocedure);
    if position(now_ in d) = 0 then raise exception 'P1274 undo: % changed since', f; end if;
    execute replace(d, now_, was);
  end loop;
end $do$;
drop function if exists public.agent_open_for(uuid, timestamptz, text);
commit;
