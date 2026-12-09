-- P1125: a VA could never open a call from a policy (servicing) task. In line_open the presence record was named p,
-- and the policy check's subquery alias p resolved to that record: 'record "p" has no field "id"'. Same function, record renamed.
-- Grants unchanged (create or replace keeps them).
create or replace function public.line_open(p_va uuid, p_lead uuid, p_policy uuid, p_kind text default null)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare ln uuid; adm boolean; pres public.va_presence;
begin
  select role::text = 'admin' into adm from public.profiles where id = p_va;
  if p_lead is null and p_policy is null then raise exception 'A call starts from a task' using errcode = '22023'; end if;
  select * into pres from public.va_presence where user_id = p_va;
  if pres.status = 'wrap' then raise exception 'Log the last call''s outcome first' using errcode = '55000'; end if;
  if pres.status = 'ringing' then raise exception 'A call is ringing for you: answer it or press Not now' using errcode = '55000'; end if;
  if pres.status in ('on_call', 'on_hold_carrier') and exists (
       select 1 from public.va_lines v where v.id = pres.line_id and v.status in ('open', 'live', 'rescue')) then
    raise exception 'You are already on a call' using errcode = '55000';
  end if;
  if p_lead is not null and not coalesce(adm, false) and not exists (
       select 1 from public.leads l where l.id = p_lead
          and ((l.va_claimed_by = p_va and l.va_claim_expires_at > now()) or l.va_last_worked_by = p_va)) then
    raise exception 'Take this lead from your queue first' using errcode = '42501';
  end if;
  if p_policy is not null and p_lead is null and not coalesce(adm, false) and not exists (
       select 1 from public.policies p where p.id = p_policy and p.assigned_fulfillment_id = p_va) then
    raise exception 'This client is assigned to another VA' using errcode = '42501';
  end if;
  insert into public.va_lines (kind, lead_id, policy_id, va_id)
  values (coalesce(p_kind, case when p_lead is not null then 'lead' else 'servicing' end), p_lead, p_policy, p_va)
  returning id into ln;
  insert into public.va_presence (user_id, status, line_id, last_seen) values (p_va, 'on_call', ln, now())
  on conflict (user_id) do update set status = 'on_call', since = now(), line_id = ln;
  return ln;
end;
$$;
