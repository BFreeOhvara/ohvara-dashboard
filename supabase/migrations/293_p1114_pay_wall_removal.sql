-- Migration 293: no pay wall after sign-up; nothing runs unpaid (Prompt 1114, P1007 part 2)
--
-- Brayden, Dec 1: a new self-signup agent lands on the normal portal Overview. They pay when they turn something on
-- (Leads, Servicing, their own leads). Plan: brain/ohvara/Pay Wall Removal Plan.md (requirements 10-15).
--
-- Before: migration 190 locked a self-signup who had paid for nothing out of almost everything (writes on ~24 tables,
-- reads on shared tables). The portal couldn't open without paying first.
-- After:
--   1. The blanket write lock comes off the agent's own workspace: licence/carrier appointments, lead settings
--      (states, hours), monthly goals, follow-up reminders, direct messages, training progress, bug reports. It stays
--      on everything that touches other people's work or the servicing desk (leads, calls, appointments, policies,
--      servicing tasks, team channels, the on-duty switch, ...), and on reads of other agents' and clients' data.
--   2. Reference data opens (app settings incl. the intro video switch, carriers, training videos, notification and
--      consent wording, the commission schedule, recovery switches).
--   3. Leads only reach an agent with paid Leads (self-signups; invited agents unchanged). Every path that sets
--      leads.assigned_rep_id is covered by one trigger; assign_lead skips unpaid agents so the next paid agent gets the
--      lead; the ad/Kinward intake routes an unpaid agent's lead to admin's Unassigned ('unpaid', admins notified).
--      An unpaid self-signup can't switch their lead settings to active.
--   4. The AI caller never dials for an agent without paid Leads.
--   5. servicing_active(): a self-signup needs Leads or Servicing in their plan AND a paid status (Leads includes
--      servicing of what's sold, P959). A Reactivation-only sign-up no longer sets has_servicing. Removing Servicing
--      still ends at the next bill date (picked keeps it until then).
--   6. Products start empty for a self-signup (no default Leads): agent_billing_plans.picked defaults to '{}' for
--      them, billing_has() stops assuming Leads for them, and the one unsigned self-signup row is reset.
--   7. Own leads are texted: the wording agents see ("people being called", "Reactivation calls paused", "keep calling").
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. Paid status (today's servicing_active body, kept under its own name) ──
create or replace function public.billing_paid(p_agent uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select billing_exempt
        or billing_status = 'active'
        or (billing_status = 'past_due' and billing_grace_until > now())
        or (billing_status = 'canceled' and billing_current_period_end > now())
      from profiles where id = p_agent
  ), false)
$$;
revoke all on function public.billing_paid(uuid) from public, anon;
grant execute on function public.billing_paid(uuid) to authenticated;

-- ── 2. Does this agent get leads? Invited agents, comped agents and non-agents: as before. Self-signups: paid Leads.
create or replace function public.agent_takes_leads(p_agent uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from profiles p
     where p.id = p_agent and p.role = 'agent' and p.signup_source = 'self'
       and not coalesce(p.billing_exempt, false)
       and not public.leads_active(p.id)
  )
$$;
revoke all on function public.agent_takes_leads(uuid) from public, anon;
grant execute on function public.agent_takes_leads(uuid) to authenticated;

-- ── 3. Servicing: a self-signup needs Leads or Servicing in the plan, paid ──
create or replace function public.servicing_active(p_agent uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.billing_exempt
        or (public.billing_paid(p.id)
            and (p.signup_source is distinct from 'self'
                 or exists (select 1 from agent_billing_plans b
                             where b.agent_id = p.id and b.picked && array['leads', 'servicing']::text[])
                 -- a paid self-signup from before plans had rows (old checkout = Servicing)
                 or not exists (select 1 from agent_billing_plans b where b.agent_id = p.id)))
      from profiles p where p.id = p_agent
  ), false)
$$;

-- ── 4. The lock keeps today's meaning (paid for nothing at all), now only where 190's lines are left ──
create or replace function public.is_locked_self_signup()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles p
     where p.id = auth.uid()
       and p.role = 'agent'
       and p.signup_source = 'self'
       and not (public.billing_paid(p.id) or public.leads_active(p.id))
  )
$$;

-- agent_portal_access: 'unlocked' = paid for anything (own leads only counts); 'servicing' follows the new rule.
create or replace function public.agent_portal_access(p_agent uuid default auth.uid())
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_role text; v_self boolean; v_servicing boolean; v_leads boolean;
begin
  if not (coalesce(p_agent = auth.uid(), false)
          or public.is_admin()
          or current_setting('role', true) = 'service_role'
          or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select role::text, signup_source = 'self' into v_role, v_self from profiles where id = p_agent;
  if not found then
    return jsonb_build_object('self', false, 'servicing', false, 'leads', false, 'unlocked', false);
  end if;
  v_servicing := public.servicing_active(p_agent);
  v_leads     := public.leads_active(p_agent);
  return jsonb_build_object('self', v_self, 'servicing', v_servicing, 'leads', v_leads,
                            'unlocked', v_servicing or v_leads or public.billing_paid(p_agent) or v_role <> 'agent');
end; $$;

create or replace function public.block_locked_self_signup_writer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('ohvara.signup_details', true), '') = 'on' then return coalesce(new, old); end if;
  if auth.uid() is not null and public.is_locked_self_signup() then
    raise exception 'Turn on Leads or Servicing in Billing to use this.' using errcode = '42501', hint = 'nothing_on';
  end if;
  return coalesce(new, old);
end; $$;

-- The agent's own workspace: no more write lock (row-level security still limits each table to the agent's own rows).
do $$
declare t text;
begin
  foreach t in array array['agent_carrier_appointments', 'agent_lead_settings', 'agent_licenses', 'agent_monthly_goals',
                           'bug_reports', 'closer_followups', 'direct_message_reads', 'direct_messages', 'training_progress'] loop
    execute format('drop trigger if exists a0_block_locked_self_signup on public.%I', t);
  end loop;
end $$;

-- The agent's own settings (timezone, hours, on-duty default) can be saved with nothing on.
do $$
declare src text;
begin
  select pg_get_functiondef('public.save_my_agent_settings(jsonb)'::regprocedure) into src;
  if position('Choose a plan to unlock your portal.' in src) > 0 then
    src := regexp_replace(src, 'if public\.is_locked_self_signup\(\) then\s*raise exception ''Choose a plan to unlock your portal\.'' using errcode = ''42501'';\s*end if;',
                          '-- P1114: no pay wall on the agent''s own settings.');
    if position('Choose a plan to unlock your portal.' in src) > 0 then raise exception 'P1114: save_my_agent_settings changed, re-check before applying'; end if;
    execute src;
  end if;
end $$;

-- Reference data: readable by every signed-in person again (190 added the lock line).
drop policy if exists "Everyone reads app settings" on public.app_settings;
create policy "Everyone reads app settings" on public.app_settings for select to authenticated using (auth.uid() is not null);
drop policy if exists carriers_select on public.carriers;
create policy carriers_select on public.carriers for select to authenticated using (auth.uid() is not null);
drop policy if exists training_videos_select on public.training_videos;
create policy training_videos_select on public.training_videos for select to authenticated using (auth.uid() is not null);
drop policy if exists commission_schedule_select_authenticated on public.commission_schedule;
create policy commission_schedule_select_authenticated on public.commission_schedule for select to authenticated using (true);
drop policy if exists "Signed-in read notification types" on public.notification_types;
create policy "Signed-in read notification types" on public.notification_types for select to authenticated using (true);
drop policy if exists recovery_config_read on public.recovery_config;
create policy recovery_config_read on public.recovery_config for select to authenticated using (true);
drop policy if exists sms_consent_scripts_read on public.sms_consent_scripts;
create policy sms_consent_scripts_read on public.sms_consent_scripts for select to authenticated using (true);

-- ── 5. Leads reach paid agents only ──────────────────────────────────────────
-- One gate for every writer of assigned_rep_id (assign_lead, the ad and Kinward intake, admin Assign, anything later).
-- Own-list leads (reactivation_id) are paid per delivery and samples are fake: both pass. A system path is turned back
-- to Unassigned; an admin gets a plain error instead of a silent no-op.
create or replace function public.leads_paid_agents_only()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_rep_id is not null
     and (tg_op = 'INSERT' or new.assigned_rep_id is distinct from old.assigned_rep_id)
     and new.reactivation_id is null
     and not coalesce(new.is_sample, false)
     and new.lead_type is distinct from 'cancellation'
     and not public.agent_takes_leads(new.assigned_rep_id) then
    if auth.uid() is not null and public.is_admin() then
      raise exception 'This agent hasn''t started Leads yet, so they can''t get leads.' using errcode = 'P0001', hint = 'leads_not_paid';
    end if;
    if tg_op = 'INSERT' then
      new.assigned_rep_id := null; new.delivered_at := null; new.agent_status := null;
    else
      new.assigned_rep_id := old.assigned_rep_id; new.delivered_at := old.delivered_at; new.agent_status := old.agent_status;
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists leads_paid_agents_only on public.leads;
create trigger leads_paid_agents_only
  before insert or update of assigned_rep_id on public.leads
  for each row execute function public.leads_paid_agents_only();

-- assign_lead: skip unpaid agents so the lead goes to the next paid agent (not to Unassigned by the trigger).
do $$
declare src text; old_line text := 'and public.licence_allows(s.agent_id, v_state)';
begin
  select pg_get_functiondef('public.assign_lead(uuid)'::regprocedure) into src;
  if position(old_line in src) = 0 then raise exception 'P1114: assign_lead changed, re-check before applying'; end if;
  if position('agent_takes_leads' in src) = 0 then
    execute replace(src, old_line, 'and public.agent_takes_leads(s.agent_id)   -- P1114: paid Leads only' || chr(10) || '     ' || old_line);
  end if;
end $$;

-- The ad / Kinward intake: an unpaid agent's lead is routed 'unpaid' (Unassigned for admin, every admin notified).
alter table public.lead_intake drop constraint if exists lead_intake_routing_check;
alter table public.lead_intake add constraint lead_intake_routing_check
  check (routing = any (array['matched', 'campaign', 'unknown', 'missing', 'inactive', 'unlicensed', 'duplicate', 'assigned', 'unpaid']));

do $$
declare src text;
  a1 text := 'v_route := ''inactive'';\s*else';
  a2 text := 'if v_route in (''missing'', ''unknown'') then';
  a3 text := 'case v_route when ''missing'' then ''No agent ID in the ad link and no Meta campaign ID. Pick one.''';
begin
  select pg_get_functiondef('public.ghl_intake_lead_p915(jsonb)'::regprocedure) into src;
  if position('''unpaid''' in src) = 0 and (src !~ a1 or position(a2 in src) = 0 or position(a3 in src) = 0) then
    raise exception 'P1114: ghl_intake_lead_p915 changed, re-check before applying';
  end if;
  if position('''unpaid''' in src) = 0 then
    src := regexp_replace(src, a1, 'v_route := ''inactive'';' || chr(10)
      || '  elsif not public.agent_takes_leads(v_by) then' || chr(10)
      || '    v_route := ''unpaid'';   -- P1114: the agent hasn''t started Leads: Unassigned for admin' || chr(10) || '  else');
    src := replace(src, a2, 'if v_route in (''missing'', ''unknown'', ''unpaid'') then');
    src := replace(src, a3, 'case v_route when ''unpaid'' then ''The ad''''s agent hasn''''t started Leads yet. Pick a paid agent.''' || chr(10)
      || '                           when ''missing'' then ''No agent ID in the ad link and no Meta campaign ID. Pick one.''');
    execute src;
  end if;
end $$;

-- An unpaid self-signup can save states but can't switch their lead settings on (admins and the system can).
create or replace function public.agent_lead_settings_paid_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.active and (tg_op = 'INSERT' or not coalesce(old.active, false))
     and auth.uid() is not null and not public.is_admin()
     and not public.agent_takes_leads(new.agent_id) then
    raise exception 'Start Leads in Billing first.' using errcode = 'P0001', hint = 'leads_not_paid';
  end if;
  return new;
end; $$;
drop trigger if exists agent_lead_settings_paid_guard on public.agent_lead_settings;
create trigger agent_lead_settings_paid_guard
  before insert or update of active on public.agent_lead_settings
  for each row execute function public.agent_lead_settings_paid_guard();

-- ── 6. The AI caller: never for an agent without paid Leads ──────────────────
do $$
declare src text;
  a1 text := 'if l.assigned_rep_id is null then return query select ''wait'', ''agent_not_on'', ''wait_agent'', null::timestamptz; return; end if;';
begin
  select pg_get_functiondef('public.ai_caller_takes(uuid)'::regprocedure) into src;
  if position(a1 in src) = 0 then raise exception 'P1114: ai_caller_takes changed, re-check before applying'; end if;
  if position('agent_takes_leads' in src) = 0 then
    execute replace(src, a1, a1 || chr(10)
      || '  if not public.agent_takes_leads(l.assigned_rep_id) then return query select ''wait'', ''agent_not_on'', ''wait_agent'', null::timestamptz; return; end if;  -- P1114');
  end if;
end $$;

-- ── 7. Products start empty for a self-signup ────────────────────────────────
alter table public.agent_billing_plans drop constraint if exists agent_billing_plans_picked_check;
alter table public.agent_billing_plans add constraint agent_billing_plans_picked_check
  check (cardinality(picked) <= 3 and picked <@ array['leads', 'servicing', 'reactivation']::text[]);  -- '{}' = nothing on yet
alter table public.agent_billing_plans alter column picked set default '{}'::text[];

-- billing_plan() makes rows with the default: an invited agent still starts with Leads, as before.
create or replace function public.billing_products_sync()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' and coalesce(cardinality(new.picked), 0) = 0
     and not exists (select 1 from profiles where id = new.agent_id and signup_source = 'self') then
    new.picked := '{leads}'::text[];
  end if;
  new.picked := billing_products_norm(new.picked);
  if new.picked_next is not null then new.picked_next := billing_products_norm(new.picked_next); end if;
  if tg_op = 'INSERT' or new.picked is distinct from old.picked then
    new.products := case when 'leads' = any(new.picked) then 'both' else 'servicing' end;
  elsif new.products is distinct from old.products then
    -- Old code that still sets products (P933's sign-up) moves picked with it.
    new.picked := case when new.products = 'servicing' then '{servicing}'::text[] else billing_products_norm(new.picked || '{leads}') end;
  end if;
  return new;
end; $$;

create or replace function public.billing_has(p_agent uuid, p_product text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p_product = any(picked) from agent_billing_plans where agent_id = p_agent),
                  p_product = 'leads' and not exists (select 1 from profiles where id = p_agent and signup_source = 'self'))
$$;

-- Self-signups who never signed up: nothing on (today: the one test account).
update public.agent_billing_plans b set picked = '{}'::text[], updated_at = now()
  from public.profiles p
 where p.id = b.agent_id and p.signup_source = 'self'
   and b.signed_up_at is null and b.setup_paid_at is null and b.picked <> '{}'::text[];

-- A Reactivation-only sign-up (own leads, nothing monthly) doesn't get servicing.
do $$
declare src text;
  a1 text := 'update profiles set billing_status = ''active'', billing_grace_until = null, billing_updated_at = now(), has_servicing = true,' || chr(13) || chr(10) || '           leads_status = ''none'' where id = me;';
  a1n text := 'update profiles set billing_status = ''active'', billing_grace_until = null, billing_updated_at = now(), has_servicing = true,' || chr(10) || '           leads_status = ''none'' where id = me;';
begin
  select pg_get_functiondef('public.billing_signup_start(text,integer,uuid,text[])'::regprocedure) into src;
  if position(a1 in src) > 0 then
    execute replace(src, a1, replace(a1, 'has_servicing = true', 'has_servicing = false'));
  elsif position(a1n in src) > 0 then
    execute replace(src, a1n, replace(a1n, 'has_servicing = true', 'has_servicing = false'));
  elsif position('has_servicing = false' in src) = 0 then
    raise exception 'P1114: billing_signup_start changed, re-check before applying';
  end if;
end $$;

-- ── 8. Own leads are texted: wording agents see ──────────────────────────────
do $$
declare src text;
begin
  select pg_get_functiondef('public.reactivation_start_list(uuid,uuid)'::regprocedure) into src;
  if position('people being called' in src) > 0 then
    execute replace(src, 'people being called until', 'people being texted until');
  end if;
  select pg_get_functiondef('public.billing_product_remove(text,uuid)'::regprocedure) into src;
  if position('lists already paid keep calling' in src) > 0 then
    execute replace(src, 'lists already paid keep calling', 'lists already started keep texting');
  end if;
end $$;
update public.notification_types set label = 'Own-lead texting paused: the card was declined'
 where type = 'reactivation_card_paused' and label like '%calls paused%';
