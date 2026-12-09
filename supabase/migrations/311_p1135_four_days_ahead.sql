-- Migration 311: Fresh leads start when the money lands, and stay 4 days paid ahead (Prompt 1135, Brayden Dec 8)
--
-- Why: a card payment becomes usable in our Stripe balance 2 BUSINESS days after it's made, but Meta bills our prepaid
-- card as the ads spend. Over a weekend Meta could bill before the agent's money landed. Brayden: "Yes, that
-- essentially solves the gap."
--
-- In plain words, what changes for an agent (Fresh leads only):
--   * The first Fresh leads payment covers FOUR days of lead spend + the 10% booking desk (was two). Setup and the first
--     month are unchanged. Example at $100 a day: $299 setup + $699 month + $400 lead spend + $40 booking desk = $1,438.
--   * The ads go live at 12:00 AM Central at the end of the day the money lands (Stripe's available_on), so the next
--     day is the first full day. Pay Tue Dec 8 -> lands Thu Dec 10 -> first live day Fri Dec 11. Pay Fri -> lands Tue
--     -> first live day Wed. Never before the money is available. The 4 paid days are the first live day and the 3 after.
--   * Agents never see a time or the word midnight, only the day: "Your ads go live Fri, Dec 11. You'll start getting
--     leads that day."
--   * Nightly billing starts the night the ads go live: each night at 8 PM one more day, so 4 days are always paid ahead.
--   * Spend changes, pauses, declines, stops and unused prepaid days keep today's rules, with 4 days ahead instead of 2.
--     A declined nightly charge sends the same push + email; the ads keep running on the days already paid.
--
-- How (technical):
--   1. agent_billing_plans.fresh_live_on (the first live day), lead_spend_charges.funds_available_on (Stripe's
--      available_on for a sign-up / add-leads payment, written by the lead-spend function before it reports "paid").
--   2. us_bank_holiday(d), fresh_funds_land_estimate(paid) (2 business days, weekends + Federal Reserve holidays skipped:
--      used when Stripe's date is missing and for the quote before paying), fresh_live_on_for(paid, available), and
--      fresh_live_on_set(charge) (saves the day on the plan).
--   3. billing_settings.days_ahead 2 -> 4.
--   4. (also) the prepaid days from the start each get their own ledger line: they shared one PaymentIntent id, so
--      only the first reached the ledger (unique kind + ref) and from the first live day the balance read 1 day short.
--      billing_signup_quote_p933: the 4 days are dated from the estimated first live day; returns live_on + days_ahead.
--      billing_charge_result_p933 (sign-up) and billing_product_add_result (Servicing -> add Fresh leads): the 4 paid
--      days start on the first live day; the "paid" notice names the day.
--   5. lead_spend_nightly: an agent whose first live day hasn't come yet is not charged (billing starts that night);
--      a day the credit already covered (nightly_covered) is never charged on a later night (found by the 3-week test).
--      lead_spend_next_charge: counts from the first live day while it's still to come; returns charge_on + live_on.
--   6. billing_runs: before the first live day lead_spend = 'starting' (not 'unpaid_day'): no ads, no warning banner.
--   7. meta_pending_controls: also lists an agent whose first live day is coming (prepare = true) so the Meta engine
--      makes the campaign paused ahead of time, ad set starting at 12:00 AM Central that day; the hourly refresh at
--      midnight turns it on. Returns live_on.
--   8. my_billing + agent_launch_facts return the first live day (agent Overview/Billing, admin Setup ticket);
--      launch_check_words: "Paid: setup + first 4 days".
-- Safe to run again: every step checks whether it already ran.

do $$
begin
  if to_regprocedure('public.billing_charge_result_p933(public.lead_spend_charges,text,text,text)') is null then raise exception 'P1135 needs 260 applied first'; end if;
  if to_regprocedure('public.billing_product_add_result(public.lead_spend_charges,text,text,text)') is null then raise exception 'P1135 needs 273 applied first'; end if;
  if to_regprocedure('public.fresh_states_needed(uuid)') is null then raise exception 'P1135 needs 302 (P1119) applied first'; end if;
  if to_regprocedure('public.meta_pending_controls()') is null then raise exception 'P1135 needs 301 (P1119) applied first'; end if;
end $$;

-- ── 1. Columns ────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.agent_billing_plans add column if not exists fresh_live_on date;
comment on column public.agent_billing_plans.fresh_live_on is
  'P1135: the first day Fresh leads run (12:00 AM Central): the day after the first payment''s money lands in Stripe.';
alter table public.lead_spend_charges add column if not exists funds_available_on date;
comment on column public.lead_spend_charges.funds_available_on is
  'P1135: Stripe available_on (UTC date) for this payment, written by the lead-spend function before it reports paid.';

-- ── 2. Start-date math ────────────────────────────────────────────────────────────────────────────────────────────
-- Federal Reserve bank holidays (Stripe counts business days the way US banks do). A holiday on a Sunday moves to
-- Monday; one on a Saturday is not moved (the Friday is a normal business day).
create or replace function public.us_bank_holiday(d date) returns boolean
language plpgsql immutable set search_path = public, pg_temp as $$
declare m int := extract(month from d); dom int := extract(day from d); dow int := extract(isodow from d);
        nth int := (extract(day from d)::int - 1) / 7 + 1; md text; md_prev text;
begin
  if dow > 5 then return false; end if;
  md := to_char(d, 'MM-DD'); md_prev := to_char(d - 1, 'MM-DD');
  return md in ('01-01', '06-19', '07-04', '11-11', '12-25')
      or (dow = 1 and md_prev in ('01-01', '06-19', '07-04', '11-11', '12-25'))
      or (m = 1 and dow = 1 and nth = 3)      -- Martin Luther King Jr. Day
      or (m = 2 and dow = 1 and nth = 3)      -- Presidents' Day
      or (m = 5 and dow = 1 and dom > 24)     -- Memorial Day (last Monday)
      or (m = 9 and dow = 1 and nth = 1)      -- Labor Day
      or (m = 10 and dow = 1 and nth = 2)     -- Columbus Day
      or (m = 11 and dow = 4 and nth = 4);    -- Thanksgiving
end $$;

-- When a card payment made on p_paid lands (2 business days later). Used only when Stripe's own date is missing.
create or replace function public.fresh_funds_land_estimate(p_paid date) returns date
language plpgsql immutable set search_path = public, pg_temp as $$
declare d date := p_paid; n int := 0;
begin
  loop
    d := d + 1;
    if extract(isodow from d) < 6 and not us_bank_holiday(d) then n := n + 1; end if;
    exit when n >= 2;
  end loop;
  return d;
end $$;

-- The first live day: the day after the money lands, never before tomorrow.
create or replace function public.fresh_live_on_for(p_paid date, p_available date default null) returns date
language sql immutable set search_path = public, pg_temp as $$
  select greatest(coalesce(p_available, public.fresh_funds_land_estimate(p_paid)), p_paid) + 1
$$;

-- Saves the first live day for a paid sign-up / add-leads charge (paid today) and returns it.
create or replace function public.fresh_live_on_set(p_charge uuid) returns date
language plpgsql security definer set search_path = public as $$
declare ch lead_spend_charges; v date;
begin
  select * into ch from lead_spend_charges where id = p_charge;
  if ch.id is null then return null; end if;
  v := fresh_live_on_for(billing_today(), ch.funds_available_on);
  update agent_billing_plans set fresh_live_on = v, updated_at = now() where agent_id = ch.agent_id;
  perform billing_log(ch.agent_id, 'fresh_live_on', null,
                      jsonb_build_object('live_on', v, 'funds_available_on', ch.funds_available_on, 'estimated', ch.funds_available_on is null),
                      'Ads go live ' || to_char(v, 'Dy, Mon FMDD'));
  return v;
end $$;

-- The lead-spend function (service role) records when Stripe says the money lands.
create or replace function public.lead_spend_funds_landing(p_id uuid, p_available_on date) returns void
language sql security definer set search_path = public as $$
  update lead_spend_charges set funds_available_on = p_available_on where id = p_id and p_available_on is not null
$$;

revoke all on function public.us_bank_holiday(date) from public, anon;
revoke all on function public.fresh_funds_land_estimate(date) from public, anon;
revoke all on function public.fresh_live_on_for(date, date) from public, anon;
revoke all on function public.fresh_live_on_set(uuid) from public, anon, authenticated;
revoke all on function public.lead_spend_funds_landing(uuid, date) from public, anon, authenticated;
grant execute on function public.us_bank_holiday(date) to authenticated, service_role;
grant execute on function public.fresh_funds_land_estimate(date) to authenticated, service_role;
grant execute on function public.fresh_live_on_for(date, date) to authenticated, service_role;
grant execute on function public.fresh_live_on_set(uuid) to service_role;
grant execute on function public.lead_spend_funds_landing(uuid, date) to service_role;

-- ── 3. Four days ahead ────────────────────────────────────────────────────────────────────────────────────────────
alter table public.billing_settings drop constraint if exists billing_settings_days_ahead_check;
alter table public.billing_settings add constraint billing_settings_days_ahead_check check (days_ahead between 1 and 7);
update public.billing_settings set days_ahead = 4 where id and days_ahead is distinct from 4;
comment on column public.billing_settings.days_ahead is
  'P1135 (Brayden, Dec 8): 4 = the first Fresh leads payment pays the first live day and the 3 after; from the night the '
  'ads go live, each evening pays one more day, so 4 days are always paid ahead.';

-- ── 4–8. Function bodies (text swaps on the current body, as 302 did; each checks it still matches) ──────────────
create or replace function pg_temp.p1135_swap(p_fn text, p_done text, p_pairs text[]) returns void language plpgsql as $$
declare def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r', ''); i int; o text;
begin
  if position(p_done in def) > 0 then return; end if; -- already applied
  for i in 1 .. array_length(p_pairs, 1) / 2 loop
    o := replace(p_pairs[2 * i - 1], E'\r', '');
    if position(o in def) = 0 then raise exception '% changed; update P1135 (311) by hand. Missing: %', p_fn, left(o, 120); end if;
    def := replace(def, o, replace(p_pairs[2 * i], E'\r', ''));
  end loop;
  execute def;
end $$;

-- 4a. The quote: 4 days, dated from the estimated first live day.
select pg_temp.p1135_swap('public.billing_signup_quote_p933(text,integer,uuid)', 'P1135', array[
  $o$d int := coalesce(p_daily_cents, 0); lo int; hi int; maxd int;$o$,
  $n$d int := coalesce(p_daily_cents, 0); lo int; hi int; maxd int;
        v_live date := fresh_live_on_for(billing_today()); -- P1135: estimate; the real day comes from Stripe once paid$n$,
  $o$jsonb_build_object('day', billing_today() + k,$o$,
  $n$jsonb_build_object('day', v_live + k - 1,$n$,
  $o$'days', days, 'spend_cents', spend,$o$,
  $n$'days', days, 'live_on', case when d > 0 then v_live end, 'days_ahead', ahead, 'spend_cents', spend,$n$
]);

-- 4b. Sign-up paid: the paid days start on the first live day; the notice names the day.
select pg_temp.p1135_swap('public.billing_charge_result_p933(public.lead_spend_charges,text,text,text)', 'v_live', array[
  $o$declare d jsonb; k int; nid uuid;$o$,
  $n$declare d jsonb; k int; nid uuid; v_live date; /* P1135: the first live day */$n$,
  $o$    if coalesce(c.spend_cents, 0) > 0 then
      for k in 1 .. coalesce(lead_spend_days_ahead(), 2) loop$o$,
  $n$    if coalesce(c.spend_cents, 0) > 0 then
      v_live := fresh_live_on_set(c.id);
      for k in 1 .. coalesce(lead_spend_days_ahead(), 2) loop$n$,
  $o$c.bill_from + k$o$,
  $n$(v_live + k - 1)$n$,
  $o$        perform lead_spend_charge_result_p932(nid, 'paid', p_pi, null);$o$,
  $n$        -- P1135: no PaymentIntent id here, so each prepaid day gets its own ledger line (ref 'charge:<id>'); with the
        -- shared id only the first day reached the ledger (unique kind + ref) and the balance read short. The row
        -- keeps stripe_pi from its insert.
        perform lead_spend_charge_result_p932(nid, 'paid', null, null);$n$,
  $o$then ' and your first days of leads.' else '.' end,$o$,
  $n$then ' and your first ' || coalesce(lead_spend_days_ahead(), 4) || ' days of leads. Your ads go live '
                             || to_char(v_live, 'Dy, Mon FMDD') || '. You''ll start getting leads that day.' else '.' end,$n$
]);

-- 4c. Servicing agent adds Fresh leads: same start rule.
select pg_temp.p1135_swap('public.billing_product_add_result(public.lead_spend_charges,text,text,text)', 'v_live', array[
  $o$ahead int := coalesce(lead_spend_days_ahead(), 2);$o$,
  $n$ahead int := coalesce(lead_spend_days_ahead(), 2); v_live date; /* P1135: the first live day */$n$,
  $o$day_spend := c.spend_cents / ahead; day_fee := round(day_spend * c.fee_rate)::int;$o$,
  $n$day_spend := c.spend_cents / ahead; day_fee := round(day_spend * c.fee_rate)::int;
      v_live := fresh_live_on_set(c.id);$n$,
  $o$billing_today() + k$o$,
  $n$(v_live + k - 1)$n$,
  $o$        perform lead_spend_charge_result_p932(nid, 'paid', p_pi, null);$o$,
  $n$        perform lead_spend_charge_result_p932(nid, 'paid', null, null); -- P1135: own ledger line per prepaid day$n$,
  $o$case when prod = 'leads' then 'We''re setting up your leads now.' else$o$,
  $n$case when prod = 'leads' then 'We''re setting up your leads now.'
                   || case when v_live is not null then ' Your ads go live ' || to_char(v_live, 'Dy, Mon FMDD')
                           || '. You''ll start getting leads that day.' else '' end else$n$
]);

-- 5a. Nightly: nothing is charged before the night the ads go live.
select pg_temp.p1135_swap('public.lead_spend_nightly(date)', 'fresh_live_on', array[
  $o$    continue when pl.agent_id is null or pl.card_on_file_at is null or pl.products = 'servicing' or pl.spend_paused;$o$,
  $n$    continue when pl.agent_id is null or pl.card_on_file_at is null or pl.products = 'servicing' or pl.spend_paused;
    -- P1135: billing starts the night the ads go live (the first 4 days were paid with the start).
    continue when pl.fresh_live_on is not null and pl.fresh_live_on > v_day;$n$,
  $o$      continue when exists (select 1 from lead_spend_charges c where c.agent_id = a.id and c.kind = 'nightly' and c.for_day = dd);$o$,
  $n$      continue when exists (select 1 from lead_spend_charges c where c.agent_id = a.id and c.kind = 'nightly' and c.for_day = dd);
      -- P1135: a day the credit already covered is paid; with 4 days ahead it comes round 3 more nights and was being
      -- charged again once the credit (now reserved for it) no longer covered it.
      continue when exists (select 1 from agent_billing_events e where e.agent_id = a.id and e.kind = 'nightly_covered' and e.after->>'for_day' = dd::text);$n$
]);

-- 5b. The next charge: while the first live day is still to come, it's that night's charge.
select pg_temp.p1135_swap('public.lead_spend_next_charge(uuid)', 'v_base', array[
  $o$spend int; credit int; net int; rate numeric; hr int;$o$,
  $n$spend int; credit int; net int; rate numeric; hr int; live date; v_base date; -- P1135$n$,
  $o$  select charge_hour into hr from billing_settings where id;$o$,
  $n$  select charge_hour into hr from billing_settings where id;
  select fresh_live_on into live from agent_billing_plans where agent_id = p_agent;
  v_base := greatest(today, coalesce(live, today));$n$,
  $o$generate_series(today + 1, today + n, interval '1 day') g
   where not exists (select 1 from lead_spend_charges x where x.agent_id = p_agent and x.kind = 'nightly' and x.for_day = g::date);$o$,
  $n$generate_series(v_base + 1, v_base + n, interval '1 day') g
   where not exists (select 1 from lead_spend_charges x where x.agent_id = p_agent and x.kind = 'nightly' and x.for_day = g::date)
     and not exists (select 1 from agent_billing_events e where e.agent_id = p_agent and e.kind = 'nightly_covered' and e.after->>'for_day' = (g::date)::text);$n$,
  $o$v_for := coalesce(v_for, today + n);$o$,
  $n$v_for := coalesce(v_for, v_base + n);$n$,
  $o$'days_ahead', n)$o$,
  $n$'days_ahead', n, 'charge_on', greatest(today, v_for - n), 'live_on', live)$n$
]);

-- 6. Before the first live day the leads are "starting": no ads, no "today isn't paid" warning.
select pg_temp.p1135_swap('public.billing_runs(uuid)', 'starting', array[
  $o$    when daily = 0 then 'off'$o$,
  $n$    when pl.fresh_live_on is not null and pl.fresh_live_on > today then 'starting' -- P1135
    when daily = 0 then 'off'$n$
]);

-- 8. What the agent and the admin read.
select pg_temp.p1135_swap('public.my_billing()', 'leads_live_on', array[
  $o$  return v
    || jsonb_build_object('spend'$o$,
  $n$  return v
    || jsonb_build_object('leads_live_on', (select b.fresh_live_on from agent_billing_plans b where b.agent_id = auth.uid()),
                          'days_ahead', lead_spend_days_ahead()) -- P1135
    || jsonb_build_object('spend'$n$
]);
select pg_temp.p1135_swap('public.agent_launch_facts(uuid)', 'liveOn', array[
  $o$'statesNeeded', public.fresh_states_needed(p_agent),$o$,
  $n$'statesNeeded', public.fresh_states_needed(p_agent), 'liveOn', b.fresh_live_on, -- P1135$n$
]);
select pg_temp.p1135_swap('public.launch_check_words(text)', 'first 4 days', array[
  $o$'Paid: setup + first 2 days'$o$,
  $n$'Paid: setup + first 4 days'$n$
]);

-- 7. The Meta engine's list: also an agent whose first live day is coming and has no campaign yet (prepare).
create or replace function public.meta_pending_controls() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'agent_id', c.agent_id, 'run', c.run, 'daily_budget_cents', c.daily_budget_cents, 'cap_cents', c.cap_cents,
    'code', p.agent_code, 'name', p.full_name,
    'states', coalesce(nullif(ls.states, '{}'), ls.licensed_states, '{}'),
    'live_on', b.fresh_live_on,
    'prepare', not c.run and coalesce(b.fresh_live_on > billing_today(), false),
    'camp', to_jsonb(m))), '[]'::jsonb)
  from agent_campaign_control c
  join profiles p on p.id = c.agent_id
  left join agent_lead_settings ls on ls.agent_id = c.agent_id
  left join meta_campaigns m on m.agent_id = c.agent_id
  left join agent_billing_plans b on b.agent_id = c.agent_id
  where c.lead_type = 'appts'
    and ((c.pushed_at is null or c.pushed_at < c.changed_at) and (c.run or m.agent_id is not null)
      or (m.status = 'error' and coalesce(m.next_try_at, now()) <= now())
      or (c.run and m.adset_id is not null and m.states is distinct from coalesce(nullif(ls.states, '{}'), ls.licensed_states))
      -- P1135: make the campaign (paused) before the first live day, so it can turn on at 12:00 AM Central that day.
      or (not c.run and b.fresh_live_on > billing_today() and m.live_ad_id is null
          and coalesce(b.products, 'both') <> 'servicing' and not coalesce(b.spend_paused, false)
          and billing_status_of(c.agent_id) in ('active', 'pilot')
          and (m.status is distinct from 'error' or coalesce(m.next_try_at, now()) <= now())))
$$;
revoke all on function public.meta_pending_controls() from public, anon, authenticated;
grant execute on function public.meta_pending_controls() to service_role;
