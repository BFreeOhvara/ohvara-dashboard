-- Undo for 391 (P1250). Run whole. Put the site back first. The cards go; sheets, clients and steps already with our VAs stay.
begin;
create or replace function public.replacement_gate_closed(p policies) returns boolean language sql stable
set search_path = public as $$
  select coalesce((select replacement_gate_on from doc_settings), true)
     and p.replaced_old_policy is true
     and p.replacement_override is null
     and p.new_issued_on is null
$$;

create or replace function public.replacement_gate_state(p_policy uuid) returns jsonb language plpgsql stable
security definer set search_path = public as $$
declare p policies%rowtype; v_on boolean; v_applies boolean;
begin
  select * into p from policies where id = p_policy;
  if not found then return null; end if;
  if not (p.agent_id = auth.uid() or public.is_fulfillment() or public.is_admin() or auth.uid() is null) then
    raise exception 'Not your policy' using errcode = '42501';
  end if;
  v_on := coalesce((select replacement_gate_on from doc_settings), true);
  v_applies := v_on and p.replaced_old_policy is true;
  return jsonb_build_object(
    'applies', v_applies,
    'open', not v_applies or p.new_issued_on is not null or p.replacement_override is not null,
    'waiting_for', to_jsonb(case when v_applies and p.replacement_override is null and p.new_issued_on is null then array['issued'] else '{}'::text[] end),
    'issued_on', p.new_issued_on, 'old_draft_day', p.old_draft_day, 'cancel_due_on', p.cancel_due_on,
    'override', p.replacement_override, 'override_at', p.replacement_override_at);
end;
$$;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') or to_regnamespace('cron') is not null then perform cron.unschedule('old-policies'); end if;
end $$;
drop trigger if exists old_policy_from_sheet on public.call_sheets;
drop trigger if exists old_policy_new_client on public.policies;
drop trigger if exists old_policy_client on public.policies;
drop trigger if exists old_policy_from_eterna on public.save_policies;
drop trigger if exists old_policy_from_notice on public.payment_intake_emails;
drop trigger if exists old_policy_from_notice on public.payment_missed_events;
drop trigger if exists old_policy_from_task on public.servicing_tasks;
drop trigger if exists old_policies_account_gone on public.profiles;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'old\_polic%' or p.proname = 'my_old_policies') loop execute format('drop function %s cascade', f); end loop;
end $$;
drop table if exists public.old_policies;
delete from public.notifications where type = 'old_policy';
delete from public.notification_types where type = 'old_policy';
commit;
