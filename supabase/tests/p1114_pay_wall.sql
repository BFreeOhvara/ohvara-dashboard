-- P1114 checks: an unpaid self-signup gets no lead, no AI call and can't add a policy; a paid one does.
-- Runs as one DO block that ALWAYS ends in an exception, so nothing it does is kept. Read the result from the error:
--   P1114 RESULTS (M failed): then one PASS/FAIL line per check (the format scripts/run-sql-tests.mjs reads)
-- Makes its own throwaway self-signup agent.
do $tests$
declare
  me uuid; res text[] := '{}'; pass int := 0; fail int := 0;
  lid uuid; r jsonb; t_by text; t_reason text; ok boolean; msg text; st text;
  procedure_ok boolean;
begin
  -- A throwaway self-signup agent (rolled back with everything else).
  me := gen_random_uuid();
  set local session_replication_role = replica;
  insert into auth.users (id, email) values (me, 'p1114-' || me || '@test.invalid');
  insert into profiles (id, role, full_name, email, signup_source, is_active) values (me, 'agent', 'P1114 Test', 'p1114-' || me || '@test.invalid', 'self', true);
  set local session_replication_role = origin;

  -- Start unpaid: nothing paid, nothing picked.
  update profiles set billing_status = 'none', leads_status = 'none', billing_exempt = false, is_active = true where id = me;
  perform billing_plan(me);
  update agent_billing_plans set picked = '{}', signed_up_at = null, setup_paid_at = null where agent_id = me;
  -- 1. agent_takes_leads
  ok := not agent_takes_leads(me);
  res := res || ('unpaid takes no leads: ' || case when ok then 'ok' else 'FAIL' end); if ok then pass := pass + 1; else fail := fail + 1; end if;

  -- 2. a system write of assigned_rep_id is turned back to Unassigned
  insert into leads (lead_type, lead_source, business_name, contact_name, phone, state, qualifier_answers, is_sample)
  values ('mortgage_protection', 'meta', 'P1114 Test', 'P1114 Test', '+15005550006', 'TX',
          jsonb_build_object('consent_at', now()::text, 'source', 'p1114_test', 'is_test', true), false)
  returning id into lid;
  update leads set assigned_rep_id = me, delivered_at = now(), agent_status = 'assigned' where id = lid;
  ok := (select assigned_rep_id is null and delivered_at is null from leads where id = lid);
  res := res || ('system assign to unpaid stays Unassigned: ' || case when ok then 'ok' else 'FAIL' end); if ok then pass := pass + 1; else fail := fail + 1; end if;

  -- 3. assign_lead never picks an unpaid agent (source check: the trigger would turn it back anyway)
  ok := position('agent_takes_leads' in pg_get_functiondef('public.assign_lead(uuid)'::regprocedure)) > 0;
  res := res || ('assign_lead skips unpaid: ' || case when ok then 'ok' else 'FAIL' end); if ok then pass := pass + 1; else fail := fail + 1; end if;

  -- 4. the ad intake routes an unpaid agent's lead to Unassigned ('unpaid')
  r := ghl_intake_lead(jsonb_build_object('intake_key', 'p1114-test-' || gen_random_uuid(), 'phone', '+15005550007', 'state', 'TX',
                       'first_name', 'P1114', 'last_name', 'Test', 'agent_id', me::text, 'is_test', 'true'));
  ok := r->>'routing' = 'unpaid' and (select assigned_rep_id is null from leads where id = (r->>'lead_id')::uuid);
  res := res || ('intake to unpaid = unpaid/Unassigned: ' || case when ok then 'ok' else 'FAIL (' || coalesce(r->>'routing', 'null') || ')' end); if ok then pass := pass + 1; else fail := fail + 1; end if;

  -- 5. the AI caller doesn't dial for an unpaid agent (lead forced onto them with triggers off)
  set local session_replication_role = replica;
  update leads set assigned_rep_id = me where id = lid;
  set local session_replication_role = origin;
  update recovery_config set ai_caller_live = true;            -- only for this pure read; switched back below
  update ai_caller_settings set all_agents = true where id;
  select x."by", x.reason into t_by, t_reason from ai_caller_takes(lid) x;
  ok := t_by = 'wait' and t_reason = 'agent_not_on';
  res := res || ('AI caller skips unpaid: ' || case when ok then 'ok' else 'FAIL (' || coalesce(t_by, '') || '/' || coalesce(t_reason, '') || ')' end); if ok then pass := pass + 1; else fail := fail + 1; end if;

  update recovery_config set ai_caller_live = false;

  -- 6. servicing: none unpaid, none with own leads only, yes with Servicing paid
  ok := not servicing_active(me);
  update profiles set billing_status = 'active' where id = me;
  update agent_billing_plans set picked = '{reactivation}' where agent_id = me;
  ok := ok and not servicing_active(me);
  res := res || ('no servicing unpaid / own leads only: ' || case when ok then 'ok' else 'FAIL' end); if ok then pass := pass + 1; else fail := fail + 1; end if;
  update profiles set billing_status = 'none' where id = me;
  update agent_billing_plans set picked = '{}' where agent_id = me;

  -- 7-9. as the unpaid agent (signed in)
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    insert into policies default values;
    msg := 'inserted';
  exception when others then msg := sqlerrm;
  end;
  ok := msg like 'Turn on Leads or Servicing%' or msg like 'Add a Servicing plan%';
  res := res || ('unpaid can''t add a policy: ' || case when ok then 'ok' else 'FAIL (' || msg || ')' end); if ok then pass := pass + 1; else fail := fail + 1; end if;

  begin
    insert into agent_lead_settings (agent_id, active) values (me, false)
      on conflict (agent_id) do update set active = false, updated_at = now();
    msg := 'saved';
  exception when others then msg := sqlerrm;
  end;
  ok := msg = 'saved';
  res := res || ('unpaid can save lead settings: ' || case when ok then 'ok' else 'FAIL (' || msg || ')' end); if ok then pass := pass + 1; else fail := fail + 1; end if;

  begin
    update agent_lead_settings set active = true where agent_id = me;
    msg := 'switched on';
  exception when others then msg := sqlerrm;
  end;
  ok := msg = 'Start Leads in Billing first.';
  res := res || ('unpaid can''t switch leads on: ' || case when ok then 'ok' else 'FAIL (' || msg || ')' end); if ok then pass := pass + 1; else fail := fail + 1; end if;

  ok := (select count(*) from app_settings) > 0 and (select count(*) from training_videos) >= 0
        and not exists (select 1 from profiles where id <> me and role = 'agent');
  res := res || ('unpaid reads settings, not other agents: ' || case when ok then 'ok' else 'FAIL' end); if ok then pass := pass + 1; else fail := fail + 1; end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);

  -- 10. billing_has: no default Leads for a self-signup
  ok := not billing_has(me, 'leads');
  res := res || ('self-signup has no default Leads: ' || case when ok then 'ok' else 'FAIL' end); if ok then pass := pass + 1; else fail := fail + 1; end if;

  -- 11-13. paid Leads: takes leads, gets the AI caller past the agent check, gets servicing
  update profiles set leads_status = 'active', billing_status = 'active' where id = me;
  update agent_billing_plans set picked = '{leads}', signed_up_at = now() where agent_id = me;
  ok := agent_takes_leads(me);
  update leads set assigned_rep_id = null where id = lid;
  update leads set assigned_rep_id = me, delivered_at = now() where id = lid;
  ok := ok and (select assigned_rep_id = me from leads where id = lid);
  res := res || ('paid gets the lead: ' || case when ok then 'ok' else 'FAIL' end); if ok then pass := pass + 1; else fail := fail + 1; end if;
  update recovery_config set ai_caller_live = true;
  select x."by", x.reason into t_by, t_reason from ai_caller_takes(lid) x;
  update recovery_config set ai_caller_live = false;
  ok := coalesce(t_reason, '') <> 'agent_not_on';
  res := res || ('AI caller past the agent check for paid: ' || case when ok then 'ok' else 'FAIL (' || coalesce(t_by, '') || '/' || coalesce(t_reason, '') || ')' end); if ok then pass := pass + 1; else fail := fail + 1; end if;
  -- P1116 (295_p1116_new_pricing.sql): "Servicing is no longer included with Fresh leads" (v4 sells it apart), so paid Leads alone is NOT servicing.
  ok := not servicing_active(me);
  res := res || ('paid Leads has no servicing (sold apart since P1116): ' || case when ok then 'ok' else 'FAIL' end); if ok then pass := pass + 1; else fail := fail + 1; end if;

  raise exception 'P1114 RESULTS (% failed):%', fail,
    (select string_agg(chr(10) || case when e like '%: ok' then 'PASS ' || left(e, -4) else 'FAIL ' || e end, '' order by n)
       from unnest(res) with ordinality u(e, n));
end $tests$;
