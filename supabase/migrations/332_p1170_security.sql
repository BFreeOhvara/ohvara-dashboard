-- 332_p1170_security — P1170 (Brayden, Dec 14): fixes from the P930 review before sign-up opens.
--
--   M1  Google / Apple from an invite keeps the invite's email lock. claim-invite oauth_start writes the invite's
--       locked address on the hold; handle_new_user gives a hold only to an account with that email (a hold with no
--       address: any new Google/Apple account, as before, but only as a plain agent with no team). claim-invite
--       claim_oauth refuses a different email (same words as the password path, P731) and uses up the hold the trigger
--       gave this account (claimed_at). The 5-holds-per-invite cap stays in claim-invite.
--   M3  Old closer-era rules narrowed to the row's own person + admin: calls_rep_select dropped (calls_rep_own already
--       covers own + admin), appointments_closer_select / _update (with a matching with_check), leads_rep_select's
--       "any agent sees a lead with an appointment" clause, and the closer inbox rules on messages (any agent could
--       read and change every message to 'nate'). Nothing in the portal reads appointments or messages; calls and
--       leads are only read for the signed-in person's own rows (useProfiles, DayFilterBar, useMpLeads).
--   L3  commission_payouts gets a 'processing' status: stripe-pay-commission takes the row (pending/approved →
--       processing) before calling Stripe, so two clicks at once can't pay twice.

-- ── M1 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.invite_oauth_holds add column if not exists email text;
alter table public.invite_oauth_holds add column if not exists claimed_at timestamptz;
comment on column public.invite_oauth_holds.email is
  'P1170: the address an email invite is locked to (lowercase). handle_new_user gives this hold only to an account with this email. Null: the invite has no email lock.';
comment on column public.invite_oauth_holds.claimed_at is
  'P1170: when claim-invite claim_oauth used this hold to take the invite. A hold is used once.';

create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  colors text[] := array['red', 'blue', 'green', 'yellow'];
  v_role text := new.raw_app_meta_data->>'role';
  v_provider text := new.raw_app_meta_data->>'provider';
  v_pending_role text;
  v_source text;
  v_terms_version text;
  v_terms_accepted_at timestamptz;
  v_hold uuid;
begin
  delete from pending_signups where created_at < now() - interval '1 hour';

  delete from pending_signups where email = lower(new.email)
    returning role, source, terms_version, terms_accepted_at
    into v_pending_role, v_source, v_terms_version, v_terms_accepted_at;
  v_role := coalesce(v_role, v_pending_role);

  -- P1162: Google / Apple from an invite (/join held a spot first). Always a plain agent; the invite's team comes
  -- after, when the page claims it by token as this person (claim-invite claim_oauth).
  -- P1170: a hold made for an email-locked invite goes only to that email (and is taken first); never to another.
  if v_role is null and v_provider in ('google', 'apple') then
    update invite_oauth_holds set used_by = new.id, used_at = now()
     where id = (select id from invite_oauth_holds
                  where used_by is null and expires_at > now()
                    and (email is null or email = lower(new.email))
                  order by (email is null), created_at limit 1 for update skip locked)
    returning id into v_hold;
    if v_hold is not null then
      v_role := 'agent';
      v_source := 'invite';
    end if;
  end if;

  -- P999: Google / Apple, while sign-up is open. Same rules as a sign-up-page account.
  if v_role is null and v_provider in ('google', 'apple')
     and coalesce((select self_signup_open from app_settings where id = 1), false) then
    v_role := 'agent';
    v_source := 'self';
  end if;

  -- P1004: 'admin' only from an owner's admin invite (claim-invite, service role).
  if v_role is null or v_role not in ('agent', 'fulfillment', 'admin') then
    raise exception 'Accounts are made from an invite only' using errcode = '42501';
  end if;
  insert into profiles (id, email, full_name, role, username, avatar_color,
                        signup_source, terms_version, terms_accepted_at)
  values (
    new.id,
    new.email,
    -- P1024: never the email. No name given = 'New user' until the person types theirs.
    coalesce(
      nullif(case when new.raw_user_meta_data->>'full_name' like '%@%' then '' else btrim(new.raw_user_meta_data->>'full_name') end, ''),
      nullif(case when new.raw_user_meta_data->>'name' like '%@%' then '' else btrim(new.raw_user_meta_data->>'name') end, ''),
      'New user'),
    v_role::user_role,
    new.raw_user_meta_data->>'username',
    colors[floor(random() * array_length(colors, 1) + 1)::int],
    coalesce(v_source, 'invite'),
    v_terms_version,
    v_terms_accepted_at
  );
  return new;
end;
$function$;

-- ── M3 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
drop policy if exists calls_rep_select on public.calls;

drop policy if exists appointments_closer_select on public.appointments;
create policy appointments_closer_select on public.appointments for select to authenticated
  using (((closer_id = auth.uid()) or (rep_id = auth.uid()) or public.is_admin())
         and ((closer_id = auth.uid()) or (rep_id = auth.uid()) or (not (select public.is_locked_self_signup()))));

drop policy if exists appointments_closer_update on public.appointments;
create policy appointments_closer_update on public.appointments for update to authenticated
  using ((closer_id = auth.uid()) or (rep_id = auth.uid()) or public.is_admin())
  with check ((closer_id = auth.uid()) or (rep_id = auth.uid()) or public.is_admin());

drop policy if exists leads_rep_select on public.leads;
create policy leads_rep_select on public.leads for select to authenticated
  using (((assigned_rep_id = auth.uid()) or (assigned_closer_id = auth.uid()) or public.is_admin())
         and ((assigned_rep_id = auth.uid()) or (assigned_closer_id = auth.uid()) or (not (select public.is_locked_self_signup()))));

drop policy if exists messages_select_closer_inbox on public.messages;
drop policy if exists messages_update_closer_inbox on public.messages;

-- ── L3 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.commission_payouts drop constraint if exists commission_payouts_status_check;
alter table public.commission_payouts add constraint commission_payouts_status_check
  check (status in ('pending', 'approved', 'processing', 'paid', 'failed'));
