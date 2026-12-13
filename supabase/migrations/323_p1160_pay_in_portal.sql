-- 323_p1160_pay_in_portal — P1160 (Brayden, Dec 12): no more "Add a card first". Every purchase is paid right inside the
-- portal (Stripe's Payment Element in our own window, never a new page), and the card is saved by Stripe as part of
-- paying, only for things that bill again later.
--
-- How it works:
--   * A purchase made by an agent with no card on file no longer raises 'no_card'. Its charge is made as usual but
--     with status 'awaiting' (pay_here = true): the 15-minute run never charges it off-session. The portal opens the
--     payment window for it (lead-spend pay_open makes an on-session PaymentIntent with setup_future_usage off_session),
--     and once Stripe says the payment succeeded (lead-spend pay_check / the 15-minute run re-reading the PaymentIntent
--     / the payment_intent.succeeded webhook — never the page alone) the charge is recorded paid and the product turns
--     on exactly as an off-session charge would turn it on. The card becomes the customer's default for renewals.
--   * The agent has a card: nothing changes (cost + Confirm, charged to the saved card, P1157).
--   * Purchases that mark their charge: billing_product_add (Fresh leads, Servicing), the sign-up (billing_signup_start),
--     agency_start (the $299 team fee) — each sets ohvara.pay_here to the buyer's id for its own transaction and the trigger below turns
--     its 'due' charge into 'awaiting' when the payer has no card. dialer_subscribe makes its own awaiting charge and
--     starts the weekly plan only when it is paid (dialer_sub_on), so a closed window or a declined card turns nothing on.
--   * A team owner paying for his agents (agency_sponsor_set) still needs a card first; the portal saves it in the same
--     window (SetupIntent) and then turns it on. Its message no longer sends anyone to Billing.
--   * Reactivation-only sign-up (nothing charged) no longer needs a card.
--   * An awaiting charge nobody paid is cancelled after 24 hours (billing_pay_awaiting + the 15-minute run), or at once
--     when the window is closed (billing_pay_cancel), after Stripe confirms the payment didn't go through.
--
-- Service-role only: billing_pay_get, billing_pay_pi, billing_pay_cancel, billing_pay_awaiting, billing_customer_set.

-- ── 1. The 'awaiting' status, and which charges are paid in the window ───────────────────────────────────────────
alter table public.lead_spend_charges drop constraint if exists lead_spend_charges_status_check;
alter table public.lead_spend_charges add constraint lead_spend_charges_status_check
  check (status in ('due', 'processing', 'paid', 'failed', 'cancelled', 'awaiting'));
alter table public.lead_spend_charges add column if not exists pay_here boolean not null default false;
alter table public.lead_spend_charges add column if not exists starts text;
alter table public.lead_spend_charges drop constraint if exists lead_spend_charges_starts_check;
alter table public.lead_spend_charges add constraint lead_spend_charges_starts_check check (starts is null or starts in ('dialer'));
comment on column public.lead_spend_charges.pay_here is
  'P1160: paid by the agent in the portal''s payment window (on-session PaymentIntent that saves the card), not off-session.';
comment on column public.lead_spend_charges.starts is
  'P1160: what this charge turns on once paid (dialer = the weekly Dialer + Text campaign starts on payment).';
create index if not exists lead_spend_charges_awaiting on public.lead_spend_charges (updated_at) where status = 'awaiting';

-- A card that can be charged later: saved by Stripe (card_check / a paid window) or a fresh reactivation card check.
create or replace function public.billing_card_ok(p_agent uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select card_on_file_at is not null from agent_billing_plans where agent_id = p_agent), false)
      or reactivation_card_ok(p_agent)
$$;
revoke all on function public.billing_card_ok(uuid) from public, anon, authenticated;

-- ── 2. The trigger: inside a purchase (ohvara.pay_here = the buyer's id), a payer with no card pays in the window ──
-- Only the buyer's own charge in that transaction; anything else (renewals, nightly, other agents) is untouched.
-- Named zzz so it runs after lead_spend_charge_zz_team_pays (that one may hand the charge to the team owner).
create or replace function public.lead_spend_charge_zzz_pay_here() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'due' and coalesce(current_setting('ohvara.pay_here', true), '') = new.agent_id::text
     and not billing_card_ok(coalesce(new.payer_id, new.agent_id)) then
    new.status := 'awaiting';
    new.pay_here := true;
  end if;
  return new;
end $$;
revoke all on function public.lead_spend_charge_zzz_pay_here() from public, anon, authenticated;
drop trigger if exists lead_spend_charge_zzz_pay_here on public.lead_spend_charges;
create trigger lead_spend_charge_zzz_pay_here before insert on public.lead_spend_charges
  for each row execute function public.lead_spend_charge_zzz_pay_here();

-- ── 3. Function bodies (text swaps on the current body; each checks it still matches, as 311 did) ────────────────
create or replace function pg_temp.p1160_swap(p_fn text, p_done text, p_pairs text[]) returns void language plpgsql as $$
declare def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r', ''); i int; o text;
begin
  if position(p_done in def) > 0 then return; end if; -- already applied
  for i in 1 .. array_length(p_pairs, 1) / 2 loop
    o := replace(p_pairs[2 * i - 1], E'\r', '');
    if position(o in def) = 0 then raise exception '% changed; update P1160 (323) by hand. Missing: %', p_fn, left(o, 120); end if;
    def := replace(def, o, replace(p_pairs[2 * i], E'\r', ''));
  end loop;
  execute def;
end $$;

-- 3a. Adding Fresh leads or Servicing: no card → the charge waits for the window. A stale unpaid window is replaced.
select pg_temp.p1160_swap('public.billing_product_add(text,text,integer,uuid)', 'P1160', array[
  $o$if pl.card_on_file_at is null then raise exception 'Add a card first' using hint = 'no_card'; end if;$o$,
  $n$perform set_config('ohvara.pay_here', me::text, true); -- P1160: no card → paid in the portal's window$n$,
  $o$  select * into open_c from lead_spend_charges where agent_id = me and kind = 'product_add' and p_product = any(products)
     and status in ('due', 'processing') limit 1;$o$,
  $n$  update lead_spend_charges set status = 'cancelled', note = left(coalesce(note, '') || ' · window closed', 300), updated_at = now()
   where agent_id = me and kind = 'product_add' and p_product = any(products) and status = 'awaiting';
  select * into open_c from lead_spend_charges where agent_id = me and kind = 'product_add' and p_product = any(products)
     and status in ('due', 'processing') limit 1;$n$,
  $o$return q || jsonb_build_object('charge_id', ch, 'status', 'due');$o$,
  $n$return q || jsonb_build_object('charge_id', ch, 'status', (select status from lead_spend_charges where id = ch));$n$
]);

-- 3b. The sign-up: same. (A reactivation-only sign-up charges nothing, so it needs no card any more.)
select pg_temp.p1160_swap('public.billing_signup_start_p933(text,integer,uuid)', 'P1160', array[
  $o$if pl.card_on_file_at is null then raise exception 'Add a card first' using hint = 'no_card'; end if;$o$,
  $n$perform set_config('ohvara.pay_here', me::text, true); -- P1160: no card → paid in the portal's window$n$,
  $o$  select * into open_c from lead_spend_charges where agent_id = me and kind = 'signup' and status in ('due', 'processing') limit 1;$o$,
  $n$  update lead_spend_charges set status = 'cancelled', note = left(coalesce(note, '') || ' · window closed', 300), updated_at = now()
   where agent_id = me and kind = 'signup' and status = 'awaiting';
  select * into open_c from lead_spend_charges where agent_id = me and kind = 'signup' and status in ('due', 'processing') limit 1;$n$,
  $o$return q || jsonb_build_object('charge_id', ch, 'status', 'due');$o$,
  $n$return q || jsonb_build_object('charge_id', ch, 'status', (select status from lead_spend_charges where id = ch));$n$
]);
select pg_temp.p1160_swap('public.billing_signup_start_p1116(text,integer,uuid,text[])', 'P1160', array[
  $o$    if pl.card_on_file_at is null then raise exception 'Add a card first' using hint = 'no_card'; end if;
$o$,
  $n$    -- P1160: nothing is charged, so no card is needed.
$n$
]);
-- The team-bill-day proration of the sign-up applies to a charge waiting for the window too.
select pg_temp.p1160_swap('public.billing_signup_start(text,integer,uuid,text[])', 'P1160', array[
  $o$and status = 'due' and kind = 'signup' for update;$o$,
  $n$and status in ('due', 'awaiting') and kind = 'signup' for update; -- P1160$n$
]);

-- 3c. Starting an agency ($299 team fee): same; the team turns on when it's paid (as before).
select pg_temp.p1160_swap('public.agency_start(text,text,text,boolean,text)', 'P1160', array[
  $o$  if (select card_on_file_at from agent_billing_plans where agent_id = me) is null and not reactivation_card_ok(me) then
    raise exception 'Add a card in Billing first' using errcode = 'P0001', hint = 'no_card';
  end if;$o$,
  $n$  perform set_config('ohvara.pay_here', me::text, true); -- P1160: no card → paid in the portal's window$n$,
  $o$and kind = 'agency_month' and status in ('due', 'processing', 'failed')$o$,
  $n$and kind = 'agency_month' and status in ('due', 'processing', 'failed', 'awaiting')$n$,
  $o$return jsonb_build_object('team_id', t.id, 'status', 'pending', 'charge_id', ch,$o$,
  $n$return jsonb_build_object('team_id', t.id, 'status', case when (select status from lead_spend_charges where id = ch) = 'awaiting' then 'pay' else 'pending' end, 'charge_id', ch,$n$
]);

-- 3d. A team owner paying for his agents: the portal saves his card in the same window first; never "go to Billing".
select pg_temp.p1160_swap('public.agency_sponsor_set(text,uuid,boolean)', 'P1160', array[
  $o$    if t.kind = 'house' and (select card_on_file_at from agent_billing_plans where agent_id = me) is null then
      raise exception 'Add a card in Billing first' using errcode = 'P0001', hint = 'no_card';$o$,
  $n$    if t.kind = 'house' and not billing_card_ok(me) then -- P1160
      raise exception 'Pay with your card first' using errcode = 'P0001', hint = 'no_card';$n$
]);

-- ── 4. The weekly Dialer + Text campaign: with no card it starts when its first week is paid ─────────────────────
-- The plan row on, for a week from p_from (dialer_begin without its charge: the window's payment was that charge).
create or replace function public.dialer_sub_on(p_agent uuid, p_from date) returns void
language plpgsql security definer set search_path = public as $$
declare pr jsonb := dialer_price_for(p_agent); e date := p_from + 7;
begin
  if exists (select 1 from dialer_subscriptions where agent_id = p_agent and status in ('active', 'past_due')) then return; end if;
  insert into dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, texts_included, text_block,
                                    text_block_cents, period_start, period_end, started_at, cancel_at, ended_at, warned_80, warned_100,
                                    warned_t80, warned_t100)
  values (p_agent, 'active', (pr->>'cents')::int, (pr->>'included_minutes')::int, (pr->>'overage_cents_per_hour')::int,
          (pr->>'texts_included')::int, (pr->>'text_block')::int, (pr->>'text_block_cents')::int, p_from, e, now(), null, null, null, null, null, null)
  on conflict (agent_id) do update set status = 'active', price_cents = excluded.price_cents, included_minutes = excluded.included_minutes,
    overage_cents_per_hour = excluded.overage_cents_per_hour, texts_included = excluded.texts_included, text_block = excluded.text_block,
    text_block_cents = excluded.text_block_cents, period_start = p_from, period_end = e, started_at = now(), cancel_at = null,
    ended_at = null, warned_80 = null, warned_100 = null, warned_t80 = null, warned_t100 = null, updated_at = now();
end; $$;
revoke all on function public.dialer_sub_on(uuid, date) from public, anon, authenticated;

create or replace function public.dialer_subscribe() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); sub dialer_subscriptions; pr jsonb; ch uuid; d date := billing_today(); amt int;
begin
  if me is null or (select role::text from profiles where id = me) is distinct from 'agent' then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  select * into sub from dialer_subscriptions where agent_id = me for update;
  if sub.agent_id is not null and sub.status in ('active', 'past_due') then return jsonb_build_object('status', sub.status, 'already', true); end if;
  if sub.agent_id is not null and sub.status = 'canceling' then
    update dialer_subscriptions set status = 'active', cancel_at = null, updated_at = now() where agent_id = me;
    return jsonb_build_object('status', 'active', 'kept', true);
  end if;
  pr := dialer_price_for(me);
  amt := (pr->>'cents')::int;
  -- P1160: no card (and the team doesn't pay) → the first week is paid in the portal's window; the plan starts once it's paid.
  if agency_covers(me, 'dialer') is null and not billing_card_ok(me) and amt > 0 then
    select id into ch from lead_spend_charges
     where agent_id = me and starts = 'dialer' and status = 'awaiting' and amount_cents = amt order by created_at desc limit 1;
    if ch is null then
      update lead_spend_charges set status = 'cancelled', note = left(coalesce(note, '') || ' · window closed', 300), updated_at = now()
       where agent_id = me and starts = 'dialer' and status = 'awaiting';
      insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note, bill_from, bill_to, status, pay_here, starts)
      values (me, billing_week_of(d), 'dialer_month', amt, 'dialer_start:' || me || ':' || extract(epoch from clock_timestamp())::bigint,
              left(dialer_week_note(d, d + 7, pr), 300), d, d + 7, 'awaiting', true, 'dialer')
      returning id into ch;
    end if;
    return jsonb_build_object('status', 'pay', 'pay', true, 'charge_id', ch, 'price_cents', amt, 'period_end', d + 7);
  end if;
  ch := dialer_begin(me);
  if ch is not null then
    begin
      perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', me));
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('status', 'active', 'charge_id', ch, 'price_cents', amt, 'period_end', d + 7);
end; $$;
revoke all on function public.dialer_subscribe() from public, anon;
grant execute on function public.dialer_subscribe() to authenticated;

-- Paid in the window → the plan starts today (a week from the day it was paid).
select pg_temp.p1160_swap('public.dialer_charge_result(uuid,text,text,text)', 'P1160', array[
  $o$  elsif p_status = 'paid' and c.kind = 'dialer_month' then$o$,
  $n$  elsif p_status = 'paid' and c.starts = 'dialer' then -- P1160: paid in the window, the weekly plan starts now
    perform dialer_sub_on(c.agent_id, billing_today());
  elsif p_status = 'paid' and c.kind = 'dialer_month' then$n$
]);

-- ── 5. The window's own calls (lead-spend, service role) ─────────────────────────────────────────────────────────
-- The charge the window pays, if it's this agent's to pay (the agent, or the team owner it was handed to).
create or replace function public.billing_pay_get(p_charge uuid, p_agent uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(c) || jsonb_build_object('payer', coalesce(c.payer_id, c.agent_id), 'customer', p.stripe_customer_id,
           'email', coalesce(p.email, (select u.email from auth.users u where u.id = p.id)), 'name', p.full_name,
           'save', c.kind not in ('live_check', 'reactivation'), 'card', (select card_label from agent_billing_plans where agent_id = p.id))
    from lead_spend_charges c join profiles p on p.id = coalesce(c.payer_id, c.agent_id)
   where c.id = p_charge and coalesce(c.payer_id, c.agent_id) = p_agent
$$;
revoke all on function public.billing_pay_get(uuid, uuid) from public, anon, authenticated;

create or replace function public.billing_pay_pi(p_charge uuid, p_pi text) returns void
language sql security definer set search_path = public as $$
  update lead_spend_charges set stripe_pi = p_pi, updated_at = now() where id = p_charge and status = 'awaiting'
$$;
revoke all on function public.billing_pay_pi(uuid, text) from public, anon, authenticated;

-- The window was closed without paying: nothing turns on. Returns the PaymentIntent to cancel (or null).
create or replace function public.billing_pay_cancel(p_charge uuid, p_agent uuid) returns text
language sql security definer set search_path = public as $$
  update lead_spend_charges set status = 'cancelled', note = left(coalesce(note, '') || ' · window closed', 300), updated_at = now()
   where id = p_charge and status = 'awaiting' and coalesce(payer_id, agent_id) = p_agent
  returning stripe_pi
$$;
revoke all on function public.billing_pay_cancel(uuid, uuid) from public, anon, authenticated;

create or replace function public.billing_customer_set(p_agent uuid, p_customer text) returns void
language sql security definer set search_path = public as $$
  update profiles set stripe_customer_id = p_customer, billing_updated_at = now() where id = p_agent and stripe_customer_id is null
$$;
revoke all on function public.billing_customer_set(uuid, text) from public, anon, authenticated;

-- For the 15-minute run: windows with a PaymentIntent to re-read (a payment the page never reported). Unpaid ones over
-- 24 hours old come back with expired = true: the run re-reads the PaymentIntent once more (paid → recorded paid), else
-- cancels it and the charge. One with no PaymentIntent (the window never opened the form) is cancelled here.
create or replace function public.billing_pay_awaiting(p_limit int default 50) returns setof jsonb
language plpgsql security definer set search_path = public as $$
begin
  update lead_spend_charges set status = 'cancelled', note = left(coalesce(note, '') || ' · not paid in 24 hours', 300), updated_at = now()
   where status = 'awaiting' and stripe_pi is null and updated_at < now() - interval '24 hours';
  return query select jsonb_build_object('id', x.id, 'pi', x.stripe_pi, 'payer', coalesce(x.payer_id, x.agent_id),
                                         'expired', x.updated_at < now() - interval '24 hours')
    from lead_spend_charges x where x.status = 'awaiting' and x.stripe_pi is not null
     and x.updated_at < now() - interval '1 minute' order by x.updated_at limit greatest(1, least(p_limit, 200));
end $$;
revoke all on function public.billing_pay_awaiting(int) from public, anon, authenticated;

-- ── 6. Payment methods in the portal: the only card can't be removed while something renews on it ─────────────────
create or replace function public.billing_renews(p_agent uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from dialer_subscriptions where agent_id = p_agent and status in ('active', 'past_due', 'canceling'))
      or leads_active(p_agent)
      or exists (select 1 from agent_billing_plans b join profiles p on p.id = b.agent_id
                  where b.agent_id = p_agent and not coalesce(p.billing_exempt, false) and b.signed_up_at is not null
                    and b.picked && '{servicing,leads}'::text[])
      or exists (select 1 from agent_teams t where t.leader_id = p_agent and t.kind = 'agency' and t.status in ('active', 'past_due', 'canceling'))
      or exists (select 1 from agency_sponsorships s join agent_teams t on t.id = s.team_id
                  where t.leader_id = p_agent and s.status = 'active')
$$;
revoke all on function public.billing_renews(uuid) from public, anon, authenticated;
