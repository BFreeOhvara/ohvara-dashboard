-- 407_p1272_after_delete.sql — P1272 (cards 1260-charged-after-delete and 1260-old-policy-hold, both yes, Dec 25). Add-only. Needs 397 (P1260) and 391 (P1250).
--
-- 1. NOBODY IS CHARGED AFTER THEY DELETE. Our renewals aren't Stripe subscriptions: our own timers write a line in lead_spend_charges and lead-spend charges the
--    saved card. So a delete stops both ends. delete-account cancels the plan and takes the card off at Stripe first (no Stripe, no delete). Then, in the same
--    step as the delete itself:
--      * their Dialer ends. A team they own ends on the day it's paid to, or now if this month isn't paid. What they paid for their agents stops, and so does
--        what a team paid for them. Their agents are told
--      * what was waiting to be charged to them is cancelled
--      * a rule on the charges table: a charge for someone who's gone can't be made, and can't come back
--    A payment already on its way is looked up at Stripe, never made (lead-spend, `gone`). No refund for time already paid.
--    THE SWITCH is app_settings.delete_stops_charges. Off: only the test team has this, everyone else is exactly as before. Brayden wants one more yes first.
--      on:   update app_settings set delete_stops_charges = true where id = 1;      (off: false). That's the only step: account_stop_sweep() catches up with
--            everyone who deleted earlier within five minutes.
-- 2. A CLIENT BETWEEN TWO POLICIES. The row that holds our team back from cancelling the old one stays when the agent deletes. Admins see a client who needs an
--    agent, and can give that one job to somebody. The client's record, the sale and the pay stay where they are. No switch: old policies only exist where call
--    sheets are on, which is the test team.
-- Undo: supabase/undo/407_undo.sql.

do $$
begin
  if to_regprocedure('public.account_clear_on(uuid)') is null then raise exception 'P1272: needs 397 first'; end if;
  if to_regprocedure('public.old_policy_tell(old_policies,text,text,text)') is null then raise exception 'P1272: needs 391 first'; end if;
end $$;

-- ── 1. the switch ────────────────────────────────────────────────────────────────────────────────
alter table public.app_settings add column if not exists delete_stops_charges boolean not null default false;
comment on column public.app_settings.delete_stops_charges is 'P1272: deleting an account stops every charge, for everyone. Off = the test team only. Needs Brayden''s yes.';
-- like the other live switches: not from the portal, by anyone (the settings page saves what it shows, and this isn't on it)
drop trigger if exists app_settings_live_guard_p1272 on public.app_settings;
create trigger app_settings_live_guard_p1272 before update of delete_stops_charges on public.app_settings for each row execute function public.live_flags_guard('delete_stops_charges');

create or replace function public.account_is_test(p_uid uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select on_test_team(p_uid) or exists (select 1 from team_path w join agent_teams t on t.id = w.team_id where w.user_id = p_uid and t.is_test) $$;

create or replace function public.account_stop_on(p_uid uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select bool_or(delete_stops_charges) from app_settings), false) or account_is_test(p_uid) $$;

-- They're gone, and it's on for them.
create or replace function public.account_stopped(p_uid uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select case when exists (select 1 from profiles where id = p_uid and deleted_at is not null) then account_stop_on(p_uid) else false end $$;

-- ── 2. everything that could charge them, stopped ────────────────────────────────────────────────
-- This month's team fee is still owed: a charge for it is waiting or was declined.
create or replace function public.account_team_owed(t agent_teams) returns boolean language sql stable security definer set search_path to 'public' as $$
  select t.status = 'past_due' or t.period_end is null or t.period_end <= billing_today()
      or exists (select 1 from lead_spend_charges c where c.status in ('due', 'failed', 'awaiting') and c.bill_to > billing_today()
                   and (c.kind = 'agency_month' and c.team_id = t.id or c.kind = 'plan_month' and c.agent_id = t.leader_id and coalesce(c.team_fee_cents, 0) > 0)) $$;

-- Safe to run again: it only touches what's still open. Null = not on for them, or they're not gone.
create or replace function public.account_charges_stop(p_uid uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare t agent_teams; m record; s record; n int := 0; teams int := 0; dial boolean; items text; told text; ends boolean;
begin
  if not account_stopped(p_uid) then return null; end if;

  -- Their Dialer, ended the way dialer_tick ends one, without a last charge for extra time.
  update dialer_subscriptions set status = 'ended', ended_at = now(), updated_at = now() where agent_id = p_uid and status in ('active', 'canceling', 'past_due');
  dial := found;
  if dial then
    update reactivation_lists set mode = 'texts', updated_at = now() where agent_id = p_uid and mode <> 'texts';
    update dialer_sessions set status = 'ended', ended_at = now(), end_reason = 'dialer_ended' where agent_id = p_uid and status <> 'ended';
  end if;
  -- A pause with an end date would have turned their ads back on that day. Now it has none.
  update agent_lead_pause set resume_on = null, updated_at = now() where agent_id = p_uid and active and resume_on is not null;
  -- What a team paid for them.
  for s in select id from agency_sponsorships where agent_id = p_uid and status <> 'ended' loop perform agency_sponsor_finish(s.id); end loop;

  -- The teams they lead. The team itself stays, with everyone on it (P1260): this is only about who pays.
  for t in select x.* from agent_teams x where x.leader_id = p_uid and (x.kind = 'agency' and (x.status in ('pending', 'active', 'past_due') or x.status = 'canceling' and account_team_owed(x))
             or exists (select 1 from agency_sponsorships q where q.team_id = x.id and q.status <> 'ended')) order by x.created_at for update loop
    teams := teams + 1;
    if t.kind = 'agency' and t.status = 'pending' then
      update agent_teams set status = 'ended', ended_at = now(), end_reason = 'canceled' where id = t.id;
    elsif t.kind = 'agency' and t.status in ('active', 'past_due', 'canceling') and account_team_owed(t) then
      perform agency_end(t.id, 'canceled', p_uid);                             -- it tells everyone on the team
    else
      ends := t.kind = 'agency' and t.status = 'active';
      if ends then
        update agent_teams set status = 'canceling' where id = t.id;
        insert into agent_team_log (team_id, agent_id, what, by_id) values (t.id, p_uid, 'agency_cancel', p_uid);
      end if;
      told := 'Your ' || case when t.kind = 'house' then 'Team Leader' else 'team owner' end || ' closed their account.';
      for m in select x.agent_id from agent_team_members x where x.team_id = t.id and x.agent_id <> p_uid loop
        -- the Dialer has its own message, with its own date (dialer_team_stop)
        select string_agg(distinct agency_product_words(q.product), ' and ') into items from agency_sponsorships q
         where q.team_id = t.id and q.status <> 'ended' and q.product <> 'dialer' and (q.agent_id is null or q.agent_id = m.agent_id);
        begin
          if ends then
            perform notify(m.agent_id, 'agency_notice', t.name || ' ends ' || to_char(t.period_end, 'Mon FMDD'),
              told || ' After that you pay public prices at your next bill.' || coalesce(' They paid for ' || items || ' for you. From now on that''s on your own bill. Keep it, or turn it off in Billing.', ''),
              '/agent/billing', false, 'agency_gone:' || t.id || ':' || m.agent_id, '{}'::jsonb);
          elsif items is not null then
            perform notify(m.agent_id, 'agency_notice', t.name || ' stops paying for ' || items, told || ' From now on it''s on your own bill. Keep it, or turn it off in Billing.',
              '/agent/billing', false, 'agency_gone:' || t.id || ':' || m.agent_id, '{}'::jsonb);
          end if;
        exception when others then raise warning 'account_charges_stop, telling %: %', m.agent_id, sqlerrm; end;
      end loop;
    end if;
    perform agency_sponsors_end(t.id, 'canceled');
  end loop;

  -- What was waiting to be charged to them. When a team pays for them, the owner still pays for what they used, but not for a Dialer month that just stopped.
  update lead_spend_charges set status = 'cancelled', note = left(coalesce(note, '') || ' · account deleted, not charged', 300), updated_at = now()
   where status in ('due', 'awaiting', 'failed') and coalesce(payer_id, agent_id) = p_uid or status in ('due', 'awaiting') and agent_id = p_uid and kind = 'dialer_month';
  get diagnostics n = row_count;

  if dial or teams > 0 or n > 0 then
    perform billing_log(p_uid, 'account_stopped', null, jsonb_build_object('dialer', dial, 'teams', teams, 'charges', n), 'Account deleted: nothing more is charged');
  end if;
  return jsonb_build_object('dialer', dial, 'teams', teams, 'charges', n);
end; $$;

-- With the delete. It sorts before the clean-up (account_gone_clear), so it still reads what's there. If it can't finish, the delete goes on: the rule on the
-- charges table below holds by itself, and the sweep tries again.
create or replace function public.account_charges_gone() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  begin perform account_charges_stop(new.id);
  exception when others then raise warning 'account_charges_stop %: %', new.id, sqlerrm; end;
  return null;
end; $$;
drop trigger if exists account_charges_gone on public.profiles;
create trigger account_charges_gone after update of deleted_at on public.profiles for each row when (old.deleted_at is null and new.deleted_at is not null) execute function public.account_charges_gone();

-- Anyone gone who still has something that charges: they deleted before this was on, or it couldn't finish. First thing in dialer_tick, every five minutes.
create or replace function public.account_stop_sweep() returns integer language plpgsql security definer set search_path to 'public' as $$
declare u record; n int := 0;
begin
  for u in select p.id from profiles p where p.deleted_at is not null and account_stopped(p.id) and (
        exists (select 1 from dialer_subscriptions d where d.agent_id = p.id and d.status in ('active', 'canceling', 'past_due'))
     or exists (select 1 from agent_teams t where t.leader_id = p.id and (t.kind = 'agency' and (t.status in ('pending', 'active', 'past_due') or t.status = 'canceling' and account_team_owed(t))
                  or exists (select 1 from agency_sponsorships q where q.team_id = t.id and q.status <> 'ended')))
     or exists (select 1 from agency_sponsorships q where q.agent_id = p.id and q.status <> 'ended')
     or exists (select 1 from agent_lead_pause z where z.agent_id = p.id and z.active and z.resume_on is not null)
     or exists (select 1 from lead_spend_charges c where c.status in ('due', 'awaiting', 'failed') and coalesce(c.payer_id, c.agent_id) = p.id)) loop
    begin perform account_charges_stop(u.id); n := n + 1;
    exception when others then raise warning 'account_stop_sweep %: %', u.id, sqlerrm; end;
  end loop;
  return n;
end; $$;

-- THE RULE. It sorts last, after the line knows who pays (zz_team_pays) and whether it waits for a payment window (zzz_pay_here).
create or replace function public.lead_spend_charge_gone() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    if new.status in ('due', 'awaiting', 'processing', 'failed') and (account_stopped(new.agent_id) or account_stopped(new.payer_id)) then return null; end if;
  elsif new.status in ('due', 'awaiting', 'failed') and new.status is distinct from old.status and account_stopped(coalesce(new.payer_id, new.agent_id)) then
    new.status := 'cancelled'; new.note := left(coalesce(new.note, '') || ' · account deleted, not charged', 300);
  end if;
  return new;
end; $$;
drop trigger if exists lead_spend_charge_zzzz_gone on public.lead_spend_charges;
create trigger lead_spend_charge_zzzz_gone before insert or update of status on public.lead_spend_charges for each row execute function public.lead_spend_charge_gone();

-- What lead-spend picks up. Somebody gone is never handed over to be charged; a payment that was already on its way is, marked `gone`: ask Stripe, never pay.
create or replace function public.lead_spend_claim_charges(p_limit integer default 25, p_agent uuid default null) returns setof jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  update lead_spend_charges c set status = 'cancelled', note = left(coalesce(c.note, '') || ' · test account, never charged', 300), updated_at = now()
   where c.status = 'due' and (p_agent is null or c.agent_id = p_agent)
     and exists (select 1 from profiles p where p.id = c.agent_id and p.is_demo);
  update lead_spend_charges c set status = 'cancelled', note = left(coalesce(c.note, '') || ' · account deleted, not charged', 300), updated_at = now()
   where c.status = 'due' and (p_agent is null or c.agent_id = p_agent or c.payer_id = p_agent) and account_stopped(coalesce(c.payer_id, c.agent_id));
  return query select x || jsonb_build_object('gone', account_stopped(coalesce((x ->> 'payer_id')::uuid, (x ->> 'agent_id')::uuid))) from lead_spend_claim_charges_p932(p_limit, p_agent) x;
end; $$;

-- The answer for somebody gone. Not paid: it ends here, without a "your card was declined" to anyone, and if it was their team's month the team ends now.
create or replace function public.account_charge_ended(p_id uuid, p_pi text, p_failure text) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare c lead_spend_charges; t record;
begin
  update lead_spend_charges set status = 'cancelled', stripe_pi = coalesce(p_pi, stripe_pi), failure = left(p_failure, 300), note = left(coalesce(note, '') || ' · account deleted, not charged', 300), updated_at = now()
   where id = p_id and status not in ('paid', 'cancelled') returning * into c;
  if c.bill_to > billing_today() and (c.kind = 'agency_month' or c.kind = 'plan_month' and coalesce(c.team_fee_cents, 0) > 0) then
    for t in select id from agent_teams where leader_id = coalesce(c.payer_id, c.agent_id) and kind = 'agency' and status in ('active', 'past_due', 'canceling') and (c.kind = 'plan_month' or id = c.team_id) loop
      perform agency_end(t.id, 'canceled', null);
    end loop;
  end if;
  return jsonb_build_object('status', 'cancelled');
end; $$;
-- It went through all the same: it was at Stripe when they deleted. It's written down like any payment, and an admin looks at it: giving money back is theirs to decide.
create or replace function public.account_paid_late(c lead_spend_charges) returns void language plpgsql security definer set search_path to 'public' as $$
declare a uuid;
begin
  for a in select * from notify_admins() loop
    perform notify(a, 'billing_payment_problem', 'A payment went through after a delete', '$' || to_char(c.amount_cents / 100.0, 'FM999,990.00') || ' · id ' || left(coalesce(c.payer_id, c.agent_id)::text, 8)
      || '. It was already at Stripe when they deleted. See if it should go back.', '/admin/billing?tab=agents', true, 'paid_late:' || c.id, jsonb_build_object('charge_id', c.id));
  end loop;
exception when others then raise warning 'account_paid_late %: %', c.id, sqlerrm;
end; $$;

-- What the delete window says will stop. Null = the old words.
create or replace function public.my_delete_stops() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare me uuid := auth.uid(); t agent_teams;
begin
  if me is null or not account_stop_on(me) then return null; end if;
  select * into t from agent_teams where leader_id = me and kind = 'agency' and status in ('active', 'past_due', 'canceling') order by created_at desc limit 1;
  return jsonb_build_object(
    'dialer', exists (select 1 from dialer_subscriptions where agent_id = me and status in ('active', 'canceling', 'past_due')),
    'team', t.name, 'ends', case when t.id is not null and not account_team_owed(t) then t.period_end end,
    'agents', (select count(*) from agent_team_members m join profiles p on p.id = m.agent_id where m.team_id = t.id and m.agent_id <> me and p.deleted_at is null),
    'pays', exists (select 1 from agency_sponsorships q join agent_teams x on x.id = q.team_id where x.leader_id = me and q.status <> 'ended'),
    'card', exists (select 1 from agent_billing_plans where agent_id = me and card_on_file_at is not null));
end; $$;

-- ── 3. a client between two policies, and their agent is gone ────────────────────────────────────
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select 'client_alone', array['admin'], 'A client needs an agent', false, null, true, true, false, true, coalesce((select max(sort) from public.notification_types), 0) + 1, true
 where not exists (select 1 from public.notification_types where type = 'client_alone');

-- Deleting: rows for a client of ours stay, whatever they say ("wait", "they're keeping it", "the agent cancelled it already"), so our team is held back like before.
-- One with no client behind it was only on the agent's own call sheet, and one our team already cancelled is finished: those go.
create or replace function public.old_policies_account_gone() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare n int; one text; a uuid; test text := case when account_is_test(new.id) then ' Test team.' else '' end;
begin
  delete from old_policies where agent_id = new.id and (policy_id is null or done_by = 'vas');
  select count(distinct r.policy_id), min(old_policy_who(r)) into n, one from old_policies r join policies p on p.id = r.policy_id and p.archived_at is null and p.closed_at is null
   where r.agent_id = new.id and r.done_on is null and r.kept_at is null;
  if n > 0 then
    begin
      for a in select * from notify_admins() loop
        perform notify(a, 'client_alone', case when n = 1 then one || ' needs an agent' else n || ' clients need an agent' end,
          'Between two policies, and their agent deleted their account. Our team won''t cancel the old one until the new one is paid.' || test, '/admin?alone=1', true, 'client_alone:' || new.id, '{}'::jsonb);
      end loop;
    exception when others then raise warning 'old_policies_account_gone %: %', new.id, sqlerrm; end;
  end if;
  return null;
end; $$;

-- What their agent would have been told goes to the admins, when somebody has to do something.
create or replace function public.old_policy_tell(r old_policies, p_title text, p_detail text, p_key text) returns void language plpgsql security definer set search_path to 'public' as $$
declare a uuid;
begin
  if exists (select 1 from profiles where id = r.agent_id and deleted_at is not null) then
    if p_key !~ '^(ok:|bad:|off$|two$)' or p_key ~ '^ok:' and old_policy_ours(r) then return; end if;
    for a in select * from notify_admins() loop
      perform notify(a, 'client_alone', p_title, p_detail || ' Their agent is gone, so give them to another one.' || case when account_is_test(r.agent_id) then ' Test team.' else '' end,
        '/admin?alone=1', true, 'old_policy:' || r.id || ':' || p_key, jsonb_build_object('policy_id', r.policy_id));
    end loop;
    return;
  end if;
  perform notify(r.agent_id, 'old_policy', p_title, p_detail, '/agent/clients?old=1', true, 'old_policy:' || r.id || ':' || p_key, jsonb_build_object('policy_id', r.policy_id));
end; $$;

-- Our team makes the call when the client's own agent has that on their plan. Giving the job to someone else doesn't change who calls.
create or replace function public.old_policy_ours(r old_policies) returns boolean language sql stable security definer set search_path to 'public' as $$
  select r.vas_off is null and exists (select 1 from policies p where p.id = r.policy_id and p.archived_at is null and p.closed_at is null and save_serves(p.agent_id)) $$;

-- The admins' list, one line per client, and who they could be given to: agents with old policies on, the test team apart from everyone else.
create or replace function public.admin_clients_alone() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v jsonb;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select jsonb_agg(x.j order by x.o, x.at) into v from (
    select distinct on (r.policy_id) r.created_at at, case when old_policy_safe(r) then 0 when r.bad is not null then 1 else 2 end o,
      jsonb_build_object('client', p.id, 'first', coalesce(nullif(p.client_first_name, ''), r.first), 'last', coalesce(nullif(p.client_last_name, ''), r.last), 'phone', coalesce(p.client_phone, r.phone),
        'car', coalesce(r.car, p.new_carrier_name, p.carrier_name), 'old_car', r.old_car, 'old_num', r.old_num, 'state', case when old_policy_safe(r) then 'ok' when r.bad is not null then 'bad' else 'wait' end,
        'issued', r.issued_on, 'paid', r.paid_on, 'bad', r.bad, 'bad_on', r.bad_on, 'ours', old_policy_ours(r), 'booked', old_policy_booked(r), 'couldnt', r.vas_off is not null,
        'gone', (u.deleted_at at time zone 'America/Chicago')::date, 'test', account_is_test(u.id), 'team', t.name, 'team_id', t.id,
        'n', (select count(*) from old_policies z where z.policy_id = r.policy_id and z.done_on is null and z.kept_at is null)) j
      from old_policies r join profiles u on u.id = r.agent_id and u.deleted_at is not null
      join policies p on p.id = r.policy_id and p.archived_at is null and p.closed_at is null
      left join agent_team_members m on m.agent_id = u.id left join agent_teams t on t.id = m.team_id
     where r.done_on is null and r.kept_at is null order by r.policy_id, r.main desc, r.created_at) x;
  return jsonb_build_object('today', old_policy_day(), 'items', coalesce(v, '[]'::jsonb), 'agents', case when v is null then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'), 'team', t.name, 'team_id', t.id, 'test', account_is_test(p.id)) order by p.full_name)
      from profiles p left join agent_team_members m on m.agent_id = p.id left join agent_teams t on t.id = m.team_id
     where p.role::text = 'agent' and p.is_active and p.deleted_at is null and (not coalesce(p.is_demo, false) or account_is_test(p.id)) and call_sheet_is_on(p.id)), '[]'::jsonb) end);
end; $$;

-- Give the job to an agent. Only the job: they see the client's name, phone and the two policies, and get the bells. p_agent null = take it back.
create or replace function public.admin_give_old_policy(p_policy uuid, p_agent uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare p policies; was uuid; to_ uuid; r old_policies; nm text;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into p from policies where id = p_policy and archived_at is null and closed_at is null;
  if p.id is null or not exists (select 1 from profiles where id = p.agent_id and deleted_at is not null) then raise exception 'That client has an agent' using errcode = '55000'; end if;
  select * into r from old_policies where policy_id = p.id and done_on is null and kept_at is null order by main desc, created_at limit 1 for update;
  if r.id is null then raise exception 'Nothing left to do for that client' using errcode = '55000'; end if;
  was := r.agent_id; to_ := coalesce(p_agent, p.agent_id);
  if was = to_ then return admin_clients_alone(); end if;
  if p_agent is not null then
    if not exists (select 1 from profiles where id = was and deleted_at is not null) then raise exception 'Somebody gave them an agent already' using errcode = '55000'; end if;
    if not call_sheet_is_on(p_agent) or account_is_test(p_agent) is distinct from account_is_test(p.agent_id) then raise exception 'Pick an agent from the list' using errcode = '22023'; end if;
  end if;
  update old_policies set agent_id = to_, asked_at = null, nudged_at = null, updated_at = now() where policy_id = p.id;
  if p_agent is not null then
    perform old_policy_tell(x, old_policy_who(x) || ' needs you', 'Their agent left. ' || case when old_policy_safe(x) and old_policy_ours(x) then 'The new policy is paid, and our team calls to cancel the old one.'
      when old_policy_safe(x) then 'The new policy is paid. Call ' || coalesce(x.old_car, 'the old carrier') || ' with them on the line to cancel the old one.'
      when x.bad is not null then 'The new policy fell through, so they still need the old one.' else 'Make sure the old policy stays until the new one is paid.' end, 'given:' || extract(epoch from now())::bigint) from old_policies x where x.id = r.id;
  end if;
  select full_name into nm from profiles where id = auth.uid();
  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, old_values, new_values)
  values (auth.uid(), nm, 'admin_give_old_policy', case when p_agent is null then 'take_back_old_policy' else 'give_old_policy' end, 'old_policies', p.id::text, jsonb_build_object('agent_id', was), jsonb_build_object('agent_id', to_));
  return admin_clients_alone();
end; $$;

-- ── 4. the functions that were there already ─────────────────────────────────────────────────────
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
  for i in 1 .. array_length(c, 1) / 3 loop
    f := c[i * 3 - 2]; was := c[i * 3 - 1]; now_ := c[i * 3]; d := pg_get_functiondef(f::regprocedure);
    if position(E'\r' in d) > 0 then was := replace(was, E'\n', E'\r\n'); now_ := replace(now_, E'\n', E'\r\n'); end if;      -- saved with Windows line endings: they keep them
    continue when position(now_ in d) > 0;
    if length(d) - length(replace(d, was, '')) <> length(was) then raise exception 'P1272: % changed since this was written: %', f, was; end if;
    execute replace(d, was, now_);
  end loop;
end $do$;

-- ── 5. who may run what ──────────────────────────────────────────────────────────────────────────
do $$ declare f text; begin
  foreach f in array array['account_is_test(uuid)', 'account_stop_on(uuid)', 'account_stopped(uuid)', 'account_team_owed(agent_teams)', 'account_charges_stop(uuid)', 'account_charges_gone()', 'account_stop_sweep()',
      'lead_spend_charge_gone()', 'lead_spend_claim_charges(integer, uuid)', 'account_charge_ended(uuid, text, text)', 'account_paid_late(lead_spend_charges)', 'my_delete_stops()', 'old_policies_account_gone()',
      'old_policy_tell(old_policies, text, text, text)', 'old_policy_ours(old_policies)', 'admin_clients_alone()', 'admin_give_old_policy(uuid, uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to %s', f, case when f in ('my_delete_stops()', 'admin_clients_alone()', 'admin_give_old_policy(uuid, uuid)') then 'authenticated, service_role' else 'service_role' end);
  end loop;
end $$;
