-- Undo for 407 (P1272). Everything is what it was before: a delete stops only the plan itself, and old policies go with the agent who deleted.
-- Quicker, and enough if only the charging part is the trouble (the test team keeps it): update app_settings set delete_stops_charges = false where id = 1;
-- What was already stopped stays stopped: a Dialer that ended, a team that ends, a charge that was cancelled, a card that came off at Stripe. Clients whose agent
-- deleted keep their old-policy row (it only ever holds our team back from cancelling), and one that was given to an agent stays with them.
-- delete-account and lead-spend work with or without this: put the functions back separately only if they are the trouble.
begin;
drop trigger if exists account_charges_gone on public.profiles;
drop trigger if exists lead_spend_charge_zzzz_gone on public.lead_spend_charges;
drop trigger if exists app_settings_live_guard_p1272 on public.app_settings;

do $do$
declare d text; f text; was text; now_ text; i int;
  c constant text[] := array[
    -- nothing starts for somebody gone: a late payment, a leader who pays for the whole team, an admin
    'public.dialer_sub_on(uuid, date)', E'begin\n  if exists (select 1 from dialer_subscriptions where agent_id = p_agent and status in (''active'', ''past_due'')) then return; end if;\n',
      E'begin\n  if account_stopped(p_agent) then return; end if;   -- P1272\n  if exists (select 1 from dialer_subscriptions where agent_id = p_agent and status in (''active'', ''past_due'')) then return; end if;\n',
    'public.dialer_begin(uuid)', E'begin\n  insert into dialer_subscriptions (agent_id, status,', E'begin\n  if account_stopped(p_agent) then return null; end if;   -- P1272\n  insert into dialer_subscriptions (agent_id, status,',
    'public.agency_turn_on(uuid, date, date)', E'  was := t.status;\n', E'  was := t.status;\n  if account_stopped(t.leader_id) then return; end if;   -- P1272\n',
    'public.admin_agency_set(uuid, text)', E'    if t.status <> ''paused'' then raise exception ''Only a paused team can be resumed'' using errcode = ''P0001''; end if;\n',
      E'    if t.status <> ''paused'' then raise exception ''Only a paused team can be resumed'' using errcode = ''P0001''; end if;\n    if account_stopped(t.leader_id) then raise exception ''The owner deleted their account, so this team can''''t be turned back on'' using errcode = ''P0001''; end if;   -- P1272\n',
    'public.dialer_tick()', E'begin\n  update dialer_sessions set status = ''ended'', ended_at = now(), end_reason = case when status = ''dial_wait''',
      E'begin\n  begin perform account_stop_sweep(); exception when others then raise warning ''account_stop_sweep: %'', sqlerrm; end;   -- P1272\n  update dialer_sessions set status = ''ended'', ended_at = now(), end_reason = case when status = ''dial_wait''',
    'public.lead_spend_charge_result(uuid, text, text, text)', E'  if not found then raise exception ''no such charge''; end if;\n',
      E'  if not found then raise exception ''no such charge''; end if;\n  if p_status in (''failed'', ''paid'') and c.status not in (''paid'', ''cancelled'') and account_stopped(coalesce(c.payer_id, c.agent_id)) then   -- P1272\n    if p_status = ''failed'' then return account_charge_ended(p_id, p_pi, p_failure); end if;\n    perform account_paid_late(c);\n  end if;\n',
    -- the agent who was given the job: whose client it is, their phone, and the dates they add go on the client's record like their own agent's would
    'public.old_policy_json(old_policies)', '''at'', r.created_at,', '''at'', r.created_at, ''given'', exists (select 1 from policies p where p.id = r.policy_id and p.agent_id <> r.agent_id), ''phone'', (select coalesce(p.client_phone, r.phone) from policies p where p.id = r.policy_id and p.agent_id <> r.agent_id),',
    'public.old_policy_act(uuid, text, jsonb)', 'where id = r.policy_id and agent_id = me and (new_issued_on', 'where id = r.policy_id and (new_issued_on',
    -- our team's own to-do stays with the client's record, whoever was given the job
    'public.old_policy_to_vas(uuid)', 'values (r.agent_id, r.policy_id, ''carrier_call''', 'values ((select p.agent_id from policies p where p.id = r.policy_id), r.policy_id, ''carrier_call''',
    'public.old_policy_to_vas(uuid)', 'values (r.policy_id, r.agent_id, ''service_request''', 'values (r.policy_id, (select p.agent_id from policies p where p.id = r.policy_id), ''service_request''',
    'public.replacement_mark(uuid, text, date, text)', '(p.agent_id = auth.uid() and not public.is_fulfillment())) then', '(p.agent_id = auth.uid() and not public.is_fulfillment()) or exists (select 1 from public.old_policies o where o.policy_id = p_policy and o.agent_id = auth.uid())) then',
    'public.replacement_gate_state(uuid)', 'or public.is_admin() or auth.uid() is null) then', 'or public.is_admin() or auth.uid() is null or exists (select 1 from public.old_policies o where o.policy_id = p_policy and o.agent_id = auth.uid())) then'
  ];
begin
  for i in reverse array_length(c, 1) / 3 .. 1 loop
    f := c[i * 3 - 2]; was := c[i * 3 - 1]; now_ := c[i * 3]; d := pg_get_functiondef(f::regprocedure);
    if position(E'\r' in d) > 0 then was := replace(was, E'\n', E'\r\n'); now_ := replace(now_, E'\n', E'\r\n'); end if;
    continue when position(now_ in d) = 0;
    if length(d) - length(replace(d, now_, '')) <> length(now_) then raise exception 'Undo 407: % changed since: %', f, now_; end if;
    execute replace(d, now_, was);
  end loop;
end $do$;

create or replace function public.lead_spend_claim_charges(p_limit integer default 25, p_agent uuid default null) returns setof jsonb language plpgsql security definer set search_path to 'public' as $function$
begin
  update lead_spend_charges c set status = 'cancelled', note = left(coalesce(c.note, '') || ' · test account, never charged', 300), updated_at = now()
   where c.status = 'due' and (p_agent is null or c.agent_id = p_agent)
     and exists (select 1 from profiles p where p.id = c.agent_id and p.is_demo);
  return query select * from lead_spend_claim_charges_p932(p_limit, p_agent);
end; $function$;
create or replace function public.old_policy_tell(r public.old_policies, p_title text, p_detail text, p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform notify(r.agent_id, 'old_policy', p_title, p_detail, '/agent/clients?old=1', true, 'old_policy:' || r.id || ':' || p_key, jsonb_build_object('policy_id', r.policy_id));
end; $$;
create or replace function public.old_policy_ours(r public.old_policies) returns boolean language sql stable security definer set search_path = public as $$
  select r.vas_off is null and save_serves(r.agent_id) and exists (select 1 from policies p where p.id = r.policy_id and p.archived_at is null and p.closed_at is null) $$;
create or replace function public.old_policies_account_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin delete from old_policies where agent_id = new.id; return null; end; $$;

drop function if exists public.admin_give_old_policy(uuid, uuid), public.admin_clients_alone(), public.my_delete_stops(), public.account_paid_late(lead_spend_charges), public.account_charge_ended(uuid, text, text),
  public.lead_spend_charge_gone(), public.account_stop_sweep(), public.account_charges_gone(), public.account_charges_stop(uuid), public.account_team_owed(agent_teams), public.account_stopped(uuid), public.account_stop_on(uuid),
  public.account_is_test(uuid);
delete from public.notifications where type = 'client_alone';
delete from public.notification_types where type = 'client_alone';
alter table public.app_settings drop column if exists delete_stops_charges;
commit;
