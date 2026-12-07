-- P1129 — Admin › + › Add a client: an admin adds one client to an agent's book, for servicing. The same fields and
-- checks as the agent's own Add a client (agent_add_clients, migration 246): first and last name, phone, city, state,
-- carrier, draft day, monthly premium (optional), a note. The agent must have Servicing (profiles.has_servicing not
-- false). Same result: a policies row (source agent_added, as the agent's own adds; the audit log says an admin did it) and a welcome call for the client care team. Audit-logged.
-- Only adds a function; no table or policy changes.

create or replace function public.admin_add_client(p_agent uuid, p_row jsonb, p_ack boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_me      uuid := auth.uid();
  v_batch   uuid := gen_random_uuid();
  v_first text; v_last text; v_phone text; v_city text; v_state text; v_carrier text; v_digits text;
  v_dd int; v_prem numeric; v_id uuid; v_due timestamptz;
  v_from timestamptz := now();
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if not exists (select 1 from profiles where id = p_agent and role::text = 'agent' and coalesce(is_active, true)) then
    raise exception 'Pick an agent' using errcode = '22023';
  end if;
  if exists (select 1 from profiles where id = p_agent and has_servicing is false) then
    raise exception 'That agent doesn''t have Servicing' using errcode = '22023';
  end if;
  if not coalesce(p_ack, false) then
    raise exception 'Tick that this client knows the client care team may call them' using errcode = '22023';
  end if;
  if p_row is null or jsonb_typeof(p_row) <> 'object' then raise exception 'No client to add' using errcode = '22023'; end if;

  v_first   := nullif(btrim(p_row->>'first_name'), '');
  v_last    := nullif(btrim(p_row->>'last_name'), '');
  v_digits  := regexp_replace(coalesce(p_row->>'phone', ''), '\D', '', 'g');
  if length(v_digits) = 11 and left(v_digits, 1) = '1' then v_digits := substr(v_digits, 2); end if;
  v_phone   := case when length(v_digits) = 10 and left(v_digits, 1) <> '1' then '+1' || v_digits end;
  v_city    := nullif(btrim(p_row->>'city'), '');
  v_state   := upper(nullif(btrim(p_row->>'state'), ''));
  v_carrier := nullif(btrim(p_row->>'carrier'), '');
  begin v_dd := (p_row->>'draft_day')::int; exception when others then v_dd := null; end;
  if v_dd not between 1 and 31 then v_dd := null; end if;

  if v_first is null or v_last is null or v_carrier is null or v_city is null or v_dd is null or v_state is null then
    raise exception 'Fill in name, city, state, carrier and draft day' using errcode = '22023';
  end if;
  if v_phone is null then raise exception 'That phone number doesn''t look right' using errcode = '22023'; end if;
  if v_state !~ '^[A-Z]{2}$' then raise exception 'State is two letters, like TX' using errcode = '22023'; end if;
  if exists (select 1 from policies where agent_id = p_agent and archived_at is null
              and right(regexp_replace(coalesce(client_phone, ''), '\D', '', 'g'), 10) = v_digits) then
    raise exception 'That phone number is already on this agent''s book' using errcode = '23505';
  end if;

  begin v_prem := nullif(p_row->>'monthly_premium', '')::numeric; exception when others then v_prem := null; end;
  if v_prem < 0 then v_prem := null; end if;

  insert into policies (agent_id, status, source, added_batch_id, client_first_name, client_last_name, client_phone,
                        client_city, state, carrier_name, monthly_premium, draft_day, notes,
                        check_from, fulfillment_assigned, sms_consent)
  values (p_agent, 'In Effect', 'agent_added', v_batch, left(v_first, 80), left(v_last, 80), v_phone,
          left(v_city, 120), v_state, left(v_carrier, 120), v_prem, v_dd, left(nullif(btrim(p_row->>'notes'), ''), 2000),
          (v_from at time zone 'America/Chicago')::date, false, false)
  returning id into v_id;

  v_due := public.book_welcome_due(v_from);
  insert into servicing_tasks (agent_id, policy_id, kind, status, due_at, requested_by, requested_by_id, note)
  values (p_agent, v_id, 'welcome_call', 'requested', v_due, 'agent', v_me,
          'Added by an admin to the agent''s book. Introduce their client care team, check the details, ask about texts.');

  insert into client_import_batches (id, agent_id, rows_read, added, skipped, ack_text)
  values (v_batch, p_agent, 1, 1, '[]'::jsonb, 'Added by an admin: this client knows the client care team may call them.');

  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values)
  values (v_me, (select full_name from profiles where id = v_me), 'admin_add_client', 'client_add', 'policies', v_id::text,
          jsonb_build_object('agent_id', p_agent, 'name', v_first || ' ' || v_last, 'carrier', v_carrier, 'state', v_state));
  return jsonb_build_object('policy_id', v_id);
end; $$;
revoke all on function public.admin_add_client(uuid, jsonb, boolean) from public, anon;
grant execute on function public.admin_add_client(uuid, jsonb, boolean) to authenticated;
