-- 402_p1274_no_hours (Prompt 1274): an agent who never saved working hours can still book their own calls.
-- Book a call (a Follow up lead, a check-in with a client) and Athena's time check asked agent_in_working_hours, which
-- says no to everything for an agent with no hours saved, so every booking failed. One rule now, the same one the page
-- keeps (src/lib/callSlots.js agentOpen): with hours saved, inside them; with none, any time from 8 AM to 8 PM where the
-- person lives. A blocked day is never open. agent_in_working_hours itself stays as it is: the AI caller, live
-- transfers and the slot finders keep reading it, so nobody without hours gets calls or bookings they didn't make.
begin;
create or replace function public.agent_open_for(p_agent uuid, p_at timestamptz, p_state text default null)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_tz text; v_zones text[];
begin
  if p_agent is null or p_at is null then return false; end if;
  if exists (select 1 from agent_working_hours where agent_id = p_agent) then return agent_in_working_hours(p_agent, p_at); end if;
  select timezone into v_tz from profiles where id = p_agent;
  begin perform p_at at time zone v_tz; exception when others then v_tz := null; end;
  v_tz := coalesce(v_tz, 'America/Chicago');
  if agent_day_blocked(p_agent, (p_at at time zone v_tz)::date) then return false; end if;
  -- A state on two clocks: open when it's 8 AM to 8 PM on either (the page knows the city). No state known: their agent's clock.
  select r.tz into v_zones from state_call_rules r where r.state = upper(btrim(coalesce(p_state, '')));
  return exists (select 1 from unnest(coalesce(nullif(v_zones, '{}'), array[v_tz])) z
                  where (p_at at time zone z)::time >= time '08:00' and (p_at at time zone z)::time < time '20:00');
end; $$;
revoke all on function public.agent_open_for(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.agent_open_for(uuid, timestamptz, text) to service_role;

do $do$
declare d text; f text; was text; now_ text; i int;
  c constant text[] := array[
    'public.agent_book_lead(uuid, timestamptz)', 'not public.agent_in_working_hours(v_agent, p_at)', 'not public.agent_open_for(v_agent, p_at, (select state from leads where id = p_lead))',
    'public.agent_book_client_call(uuid, timestamptz, text)', 'not public.agent_in_working_hours(me, p_at)', 'not public.agent_open_for(me, p_at, (select state from policies where id = p_policy))',
    'public.athena_time_ok(timestamptz, uuid)', 'not agent_in_working_hours(me, p_at)', 'not agent_open_for(me, p_at, (select state from leads where id = p_lead))'];
begin
  for i in 1 .. array_length(c, 1) / 3 loop
    f := c[i * 3 - 2]; was := c[i * 3 - 1]; now_ := c[i * 3]; d := pg_get_functiondef(f::regprocedure);
    if position(now_ in d) > 0 then continue; end if;
    if position(was in d) = 0 then raise exception 'P1274: % changed since', f; end if;
    execute replace(d, was, now_);
  end loop;
end $do$;
commit;
