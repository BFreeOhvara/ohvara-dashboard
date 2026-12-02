-- Migration 295: new pricing (Prompt 1116, Brayden Dec 2)
--
-- In plain words:
--   * Your own leads: free to upload, $15 per booked appointment or hot lead (was $20). New deliveries only; a
--     delivery already made keeps the price it was made at.
--   * Fresh leads: $299 setup once + $699 a month + the daily lead spend the agent picks on ONE slider ($50-$500 a day,
--     no Starter / Growth / Pro), charged each night for the next day, + 10% on top of the spend (was 12%).
--     Servicing is no longer included with Fresh leads.
--   * Servicing: $499 a month up to 100 clients (every client counts), +$299 per extra 100 (was +$200), counted on the
--     bill date. $299 setup.
--   * One $299 setup per account, whatever they take.
--   * First Fresh leads charge = setup + first month + ONE day of spend + 10% (Brayden, Dec 2: billing_settings.days_ahead
--     2 -> 1). Each evening at 8 PM tomorrow is charged; a declined card is retried at 8 AM and a day not paid when it
--     starts brings no new leads (lead_spend_charge_result_p910 already words the notice by the charge's date).
--
-- How: price book version 4 (append-only: versions 1-3 stay; v4 is in effect from the day this runs). The engine
-- already reads every price from the book; the functions below change only where v3's "Leads includes servicing"
-- rule was written into them. A book without included_added_clients (v4) = Leads and Servicing are separate plans.
-- Also: the upgrade nudge for uploaders (setting + per-agent dismissal) and the admin VA-minutes month view.

-- 1. Price book v4 --------------------------------------------------------------------------------------------------
insert into public.billing_price_book (version, effective_from, status, book, note) values (4, billing_today(), 'final',
  jsonb_build_object(
    'tiers', jsonb_build_array(
      jsonb_build_object('key', 'leads', 'label', 'Fresh leads', 'from', 50, 'to', 500, 'monthly_cents', 69900)),
    'lead_fee_rate', 0.10,
    'servicing_only_cents', 49900,
    'servicing_base_clients', 100,
    'servicing_step_clients', 100,
    'servicing_step_cents', 29900,
    'included_added_clients', null,
    'paid_min_daily_cents', 5000,
    'setup', jsonb_build_object('mode', 'fee', 'fee_cents', 29900, 'min_months', 0, 'refundable', false),
    'grace_days', 3,
    'card_fee_rate', 0.03,
    'low_days', 2),
  'P1116 (Brayden, Dec 2): one Fresh leads plan $699 + 10% of spend ($50-$500/day slider), servicing apart ($499 to 100 clients, +$299 per 100), $299 setup once.');

-- 2. Your own leads: $15 per appointment or hot lead -----------------------------------------------------------------
update public.reactivation_settings set delivered_cents = 1500, updated_at = now() where id;

-- One day of lead spend ahead (Brayden, Dec 2). The engine reads it through lead_spend_days_ahead().
update public.billing_settings set days_ahead = 1 where id;
create or replace function public.launch_check_words(k text)
 returns text language sql immutable set search_path to 'public'
as $function$
  select case k
    when 'paid' then 'Paid: setup + first day'
    when 'states' then 'States picked'
    when 'hours' then 'Hours set'
    when 'link' then 'Ad link + campaign saved'
    when 'testLead' then 'Test lead arrived for this agent'
    when 'testCall' then 'Test call reached the agent'
    when 'app' then 'App installed + test push answered'
    when 'profile' then 'States picked'
    else k end
$function$;

-- 3. Upgrade nudge for uploaders --------------------------------------------------------------------------------------
alter table public.billing_settings
  add column if not exists upgrade_nudge_after int default 20 check (upgrade_nudge_after is null or upgrade_nudge_after between 1 and 500);
comment on column public.billing_settings.upgrade_nudge_after is
  'P1116: after this many booked appointments from their own leads, an agent without Fresh leads sees "Want fresh leads too?" on Overview and Leads. Null = off.';

create table if not exists public.agent_upgrade_nudge (
  agent_id uuid primary key references public.profiles(id) on delete cascade,
  dismissed_at timestamptz not null default now()
);
alter table public.agent_upgrade_nudge enable row level security;
revoke all on public.agent_upgrade_nudge from anon, authenticated;

-- { show, booked, after } for the signed-in agent. Comes back at most once a month after a dismiss.
create or replace function public.my_upgrade_nudge()
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare me uuid := auth.uid(); after_n int; booked int; picked text[]; dismissed timestamptz;
begin
  if me is null or not exists (select 1 from profiles where id = me and role = 'agent') then
    return jsonb_build_object('show', false);
  end if;
  select upgrade_nudge_after into after_n from billing_settings where id;
  select b.picked into picked from agent_billing_plans b where b.agent_id = me;
  select count(*) into booked from reactivation_deliveries d where d.agent_id = me and d.kind = 'booked' and d.status <> 'failed';
  select n.dismissed_at into dismissed from agent_upgrade_nudge n where n.agent_id = me;
  return jsonb_build_object('booked', booked, 'after', after_n,
    'show', after_n is not null and booked >= after_n and not ('leads' = any(coalesce(picked, '{}')))
            and (dismissed is null or dismissed < now() - interval '1 month'));
end; $function$;

create or replace function public.dismiss_upgrade_nudge()
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if auth.uid() is null or not exists (select 1 from profiles where id = auth.uid() and role = 'agent') then
    raise exception 'Only an agent can do this' using errcode = '42501';
  end if;
  insert into agent_upgrade_nudge (agent_id, dismissed_at) values (auth.uid(), now())
  on conflict (agent_id) do update set dismissed_at = excluded.dismissed_at;
end; $function$;

create or replace function public.admin_upgrade_nudge_set(p_after int)
 returns int
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if p_after is not null and (p_after < 1 or p_after > 500) then raise exception 'Between 1 and 500, or off' using errcode = '22023'; end if;
  update billing_settings set upgrade_nudge_after = p_after, updated_at = now(), updated_by = auth.uid() where id;
  return p_after;
end; $function$;

create or replace function public.admin_upgrade_nudge_get()
 returns int
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select case when is_admin() then (select upgrade_nudge_after from billing_settings where id) end
$function$;

revoke all on function public.my_upgrade_nudge(), public.dismiss_upgrade_nudge(), public.admin_upgrade_nudge_set(int),
  public.admin_upgrade_nudge_get() from public, anon;
grant execute on function public.my_upgrade_nudge(), public.dismiss_upgrade_nudge(), public.admin_upgrade_nudge_set(int),
  public.admin_upgrade_nudge_get() to authenticated;

-- 4. VA minutes per client and per agent, by month (admin) -------------------------------------------------------------
-- Minutes = VA live time on calls (va_lines live_at -> ended_at) for the agent's clients (policies) and leads, in the
-- month (Central time). Cost = each VA's own hourly pay (fulfillment_pay; $8/h when not set). Servicing revenue = the
-- agent's Servicing plan + extra clients today (agent_membership_due). Texts and non-call task time aren't timed.
create or replace function public.admin_va_minutes(p_month date default null)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare m0 date := date_trunc('month', coalesce(p_month, billing_today()))::date; m1 date; rows jsonb;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  m1 := (m0 + interval '1 month')::date;
  with l as (
    select coalesce(po.agent_id, ld.assigned_rep_id) agent_id, l.policy_id, l.lead_id,
           coalesce(nullif(btrim(concat_ws(' ', po.client_first_name, po.client_last_name)), ''), ld.contact_name, ld.business_name, 'Unknown') client,
           extract(epoch from (coalesce(l.ended_at, l.live_at) - l.live_at)) / 60.0 mins,
           coalesce(fp.hourly_rate_cents, 800) rate
      from va_lines l
      left join policies po on po.id = l.policy_id
      left join leads ld on ld.id = l.lead_id
      left join fulfillment_pay fp on fp.profile_id = l.va_id
     where l.live_at is not null
       and (l.live_at at time zone 'America/Chicago')::date >= m0 and (l.live_at at time zone 'America/Chicago')::date < m1
  ), per_client as (
    select agent_id, coalesce(policy_id, lead_id) id, max(client) client, sum(mins) mins, sum(mins * rate / 60.0) cost
      from l where agent_id is not null group by 1, 2
  ), per_agent as (
    select agent_id, sum(mins) mins, sum(cost) cost,
           jsonb_agg(jsonb_build_object('id', id, 'client', client, 'minutes', round(mins)::int, 'cost_cents', round(cost)::int)
                     order by mins desc) clients
      from per_client group by 1
  ), agents as (
    select p.id, p.full_name, 'servicing' = any(coalesce(b.picked, '{}')) svc
      from profiles p left join agent_billing_plans b on b.agent_id = p.id
     where p.role = 'agent' and ('servicing' = any(coalesce(b.picked, '{}')) or p.id in (select agent_id from per_agent))
  )
  select coalesce(jsonb_agg(x order by (x->>'minutes')::int desc, x->>'name'), '[]'::jsonb) into rows
    from (
      select jsonb_build_object(
        'agent_id', a.id, 'name', coalesce(nullif(btrim(a.full_name), ''), 'Unknown'), 'servicing', a.svc,
        'clients', (billing_client_counts(a.id)->>'total')::int,
        'minutes', round(coalesce(pa.mins, 0))::int, 'va_cost_cents', round(coalesce(pa.cost, 0))::int,
        'servicing_cents', case when a.svc then coalesce((md.d->>'servicing_cents')::int, 0) + coalesce((md.d->>'extra_clients_cents')::int, 0) else 0 end,
        'profit_cents', case when a.svc then coalesce((md.d->>'servicing_cents')::int, 0) + coalesce((md.d->>'extra_clients_cents')::int, 0) else 0 end
                        - round(coalesce(pa.cost, 0))::int,
        'by_client', coalesce(pa.clients, '[]'::jsonb)) x
        from agents a
        left join per_agent pa on pa.agent_id = a.id
        cross join lateral (select agent_membership_due(a.id) d) md
    ) s;
  return jsonb_build_object('month', m0, 'agents', rows);
end; $function$;

revoke all on function public.admin_va_minutes(date) from public, anon;
grant execute on function public.admin_va_minutes(date) to authenticated;

-- 5. Functions where v3 wrote "Leads includes servicing" in (generated from the live definitions) -------------------
-- agent_membership_due: v4 counts every client for Servicing, none for Leads only (null included_added_clients).
CREATE OR REPLACE FUNCTION public.agent_membership_due(p_agent uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pl agent_billing_plans; pb jsonb := billing_book_for(p_agent); tier jsonb; mode text; fee int; v_months int; term_end date;
        lead_base int := 0; svc_base int := 0; base int; monthly int; cc jsonb := billing_client_counts(p_agent); incl int; cnt int;
        over int := 0; extra int := 0; lines jsonb := '[]'::jsonb; leads boolean; svc boolean; picked text[];
begin
  select * into pl from agent_billing_plans where agent_id = p_agent;
  if pl.agent_id is null then pl.plan := 'paid'; pl.picked := '{leads}'; end if;
  picked := coalesce(pl.picked, '{leads}');
  if pl.plan = 'pilot' then
    return jsonb_build_object('plan', 'pilot', 'membership_cents', 0, 'setup_cents', 0, 'lines', '[]'::jsonb, 'products', to_jsonb(picked),
                              'clients', cc || jsonb_build_object('included', null, 'over', 0, 'extra_cents', 0), 'lead_fee_rate', 0);
  end if;
  leads := 'leads' = any(picked); svc := 'servicing' = any(picked);
  if leads then
    select t into tier from jsonb_array_elements(pb->'tiers') t where t->>'key' = pl.tier_key;
    tier := coalesce(tier, billing_tier_in(pb, lead_spend_daily_total(p_agent)));
    lead_base := coalesce(nullif(tier->>'monthly_cents', '')::int, 0);
    lines := lines || jsonb_build_array(jsonb_build_object('key', 'leads', 'label', 'Plan, ' || (tier->>'label'), 'cents', lead_base));
  end if;
  if svc then
    svc_base := (pb->>'servicing_only_cents')::int;
    lines := lines || jsonb_build_array(jsonb_build_object('key', 'servicing', 'label', 'Servicing', 'cents', svc_base));
    if not leads then tier := jsonb_build_object('key', 'servicing', 'label', 'Servicing', 'monthly_cents', svc_base); end if;
  end if;
  if not (leads or svc) then tier := jsonb_build_object('key', 'reactivation', 'label', 'Reactivation', 'monthly_cents', 0); end if;
  -- Included clients. v3: Leads 50 added · Servicing 100 (all clients) · both 150 added.
  -- v4 (P1116): Leads includes no servicing; Servicing counts ALL clients against servicing_base_clients (100), with or
  -- without Leads. Reactivation only: what they sell is theirs, nothing counted.
  incl := case when leads and svc and pb->>'included_added_clients' is not null
                 then (pb->>'included_added_clients')::int + (pb->>'servicing_base_clients')::int
               when svc then (pb->>'servicing_base_clients')::int
               when leads then (pb->>'included_added_clients')::int end;
  cnt := case when svc and (not leads or pb->>'included_added_clients' is null) then (cc->>'total')::int else (cc->>'added')::int end;
  if incl is not null then over := greatest(0, cnt - incl); extra := billing_extra_clients_cents(pb, over); end if;
  base := lead_base + svc_base;
  monthly := base + extra;
  mode := coalesce(pl.setup_mode, pb->'setup'->>'mode');
  fee := case when pl.setup_paid_at is not null or not (leads or svc) then 0
              when mode = 'fee' then coalesce(pl.setup_fee_cents, (pb->'setup'->>'fee_cents')::int) else 0 end;
  v_months := case when mode = 'none_min_term' then coalesce(pl.min_term_months, (pb->'setup'->>'min_months')::int) else 0 end;
  term_end := case when v_months > 0 and pl.paid_start is not null then (pl.paid_start + make_interval(0, v_months))::date end;
  if extra > 0 then
    lines := lines || jsonb_build_array(jsonb_build_object('key', 'extra', 'label', 'Extra clients: ' || over || ' over the ' || incl || ' included', 'cents', extra));
  end if;
  if fee > 0 then lines := lines || jsonb_build_array(jsonb_build_object('key', 'setup', 'label', 'Setup (one time)', 'cents', fee)); end if;
  return jsonb_build_object(
    'plan', 'paid', 'tier', tier, 'next_tier', pl.next_tier_key, 'price_version', coalesce(pl.tier_version, (pb->>'version')::int),
    'products', to_jsonb(picked), 'products_next', to_jsonb(pl.picked_next), 'products_next_from', pl.picked_next_from,
    'membership_cents', monthly, 'plan_cents', base, 'lead_plan_cents', lead_base, 'servicing_cents', svc_base,
    'extra_clients_cents', extra, 'setup_mode', mode, 'setup_cents', fee, 'min_term_end', term_end,
    'early_cancel_cents', case when term_end is not null and term_end > billing_today() and monthly is not null
                               then monthly * greatest(1, ceil(extract(epoch from (term_end::timestamp - billing_today()::timestamp)) / (86400 * 30.4))::int) else 0 end,
    'clients', cc || jsonb_build_object('included', incl, 'over', over, 'extra_cents', extra),
    'lead_fee_rate', case when leads then lead_spend_fee_rate(p_agent) else 0 end,
    'lines', lines);
end; $function$;

-- billing_added_clients_quote: same counting as agent_membership_due (v4: Servicing counts all clients).
CREATE OR REPLACE FUNCTION public.billing_added_clients_quote(p_new integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := auth.uid(); m jsonb; pl agent_billing_plans; pb jsonb; cc jsonb; all_n boolean; incl int; now_n int; after_n int;
        x_now int; x_after int;
begin
  if me is null or not exists (select 1 from profiles where id = me and role = 'agent') then
    raise exception 'Only an agent can add clients' using errcode = '42501';
  end if;
  if p_new is null or p_new < 0 or p_new > 2000 then raise exception 'Between 0 and 2,000 clients' using errcode = '22023'; end if;
  select * into pl from agent_billing_plans where agent_id = me;
  pb := billing_book_for(me); cc := billing_client_counts(me); m := agent_membership_due(me);
  incl := nullif(m->'clients'->>'included', '')::int;
  all_n := 'servicing' = any(coalesce(pl.picked, '{leads}'))
           and (not ('leads' = any(coalesce(pl.picked, '{leads}'))) or pb->>'included_added_clients' is null);
  now_n := case when all_n then (cc->>'total')::int else (cc->>'added')::int end;
  after_n := now_n + p_new;
  x_now := case when incl is null then 0 else billing_extra_clients_cents(pb, now_n - incl) end;
  x_after := case when incl is null then 0 else billing_extra_clients_cents(pb, after_n - incl) end;
  return jsonb_build_object('counts', case when all_n then 'all' else 'added' end, 'included', incl, 'count_now', now_n, 'count_after', after_n,
    'extra_now_cents', x_now, 'extra_after_cents', x_after, 'change_cents', x_after - x_now,
    'step_clients', coalesce((pb->>'servicing_step_clients')::int, 100), 'step_cents', coalesce((pb->>'servicing_step_cents')::int, 0),
    'pilot', coalesce(pl.plan, 'paid') = 'pilot');
end; $function$;

-- billing_product_quote: v4 lets Leads agents add Servicing; one setup fee per account; adding Leads keeps Servicing.
CREATE OR REPLACE FUNCTION public.billing_product_quote(p_product text, p_tier text DEFAULT NULL::text, p_daily_cents integer DEFAULT NULL::integer, p_agent uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := coalesce(p_agent, auth.uid()); pl agent_billing_plans; book jsonb; bm jsonb; running boolean; monthly int;
        plan int; setup int; sq jsonb; label text; tier text; from_svc boolean := false; svc int; today date := billing_today();
        nxt date;
begin
  if me is null or (p_agent is not null and auth.uid() is not null and p_agent <> auth.uid() and not is_admin()) then
    raise exception 'Not your account' using errcode = '42501';
  end if;
  if p_product not in ('leads', 'servicing', 'reactivation') then raise exception 'Pick a product' using errcode = '22023', hint = 'bad_product'; end if;
  select * into pl from agent_billing_plans where agent_id = me;
  if pl.agent_id is null or (pl.signed_up_at is null and pl.setup_paid_at is null) then
    raise exception 'Sign up first' using errcode = 'P0001', hint = 'not_signed_up';
  end if;
  if p_product = any(pl.picked) then
    if pl.picked_next is not null and not (p_product = any(pl.picked_next)) then
      raise exception 'It''s set to end on %. Keep it instead.', to_char(pl.picked_next_from, 'Mon FMDD') using errcode = 'P0001', hint = 'pending_removal';
    end if;
    raise exception 'You already have it' using errcode = 'P0001', hint = 'already_have';
  end if;
  if p_product = 'reactivation' then
    return jsonb_build_object('product', 'reactivation', 'label', 'Reactivation', 'setup_cents', 0, 'plan_cents', 0, 'monthly_cents', 0,
      'days', '[]'::jsonb, 'spend_cents', 0, 'fee_cents', 0, 'fee_rate', 0, 'total_cents', 0, 'prorated', false, 'upgrade', false);
  end if;
  book := billing_book_for(me);
  -- v3 books included servicing with Leads; v4 (P1116) sells it apart, so Leads + Servicing is two plans.
  if p_product = 'servicing' and 'leads' = any(pl.picked) and book->>'included_added_clients' is not null then
    raise exception 'Servicing is included in your lead plan' using errcode = 'P0001', hint = 'included';
  end if;
  running := pl.paid_start is not null and pl.paid_start <= today and ('leads' = any(pl.picked) or 'servicing' = any(pl.picked));
  if p_product = 'servicing' then
    monthly := (book->>'servicing_only_cents')::int; label := 'Servicing'; tier := 'servicing';
    setup := case when pl.setup_paid_at is null then coalesce((book->'setup'->>'fee_cents')::int, 0) else 0 end;
    sq := jsonb_build_object('days', '[]'::jsonb, 'spend_cents', 0, 'fee_cents', 0, 'fee_rate', 0, 'daily_cents', 0);
  else
    sq := billing_signup_quote_p933(p_tier, p_daily_cents, me);
    monthly := (sq->>'plan_cents')::int; label := sq->>'label'; tier := sq->>'tier';
    -- v4: one setup per account (already paid with Servicing = none now), and Servicing stays its own plan.
    setup := case when pl.leads_setup_at is null and (book->>'included_added_clients' is not null or pl.setup_paid_at is null)
                  then coalesce((book->'setup'->>'fee_cents')::int, 0) else 0 end;
    from_svc := running and 'servicing' = any(pl.picked) and book->>'included_added_clients' is not null;
  end if;
  svc := (book->>'servicing_only_cents')::int;
  if from_svc then
    bm := billing_bill_month(me);
    plan := greatest(0, monthly - svc);
    nxt := (bm->>'next')::date;
  else
    plan := monthly;
    nxt := (today + interval '1 month')::date;
  end if;
  return jsonb_build_object('product', p_product, 'tier', tier, 'label', label, 'monthly_cents', monthly, 'plan_cents', plan,
    'prorated', false, 'upgrade', from_svc, 'from_label', case when from_svc then 'Servicing' end, 'from_cents', case when from_svc then svc end,
    'days_left', null, 'days_in_month', null,
    'bill_from', case when from_svc then bm->>'start' else today::text end, 'bill_to', nxt::text,
    'setup_cents', setup, 'days', sq->'days', 'daily_cents', (sq->>'daily_cents')::int, 'spend_cents', (sq->>'spend_cents')::int,
    'fee_cents', (sq->>'fee_cents')::int, 'fee_rate', (sq->>'fee_rate')::numeric,
    'total_cents', setup + plan + (sq->>'spend_cents')::int + (sq->>'fee_cents')::int);
end; $function$;

-- billing_product_add_result: Leads alone no longer turns servicing on under v4.
CREATE OR REPLACE FUNCTION public.billing_product_add_result(c lead_spend_charges, p_status text, p_pi text, p_failure text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare prod text := c.products[1]; pl agent_billing_plans; k int; nid uuid; ahead int := coalesce(lead_spend_days_ahead(), 2);
        label text; day_spend int; day_fee int; keep_day boolean := c.days_left is not null or c.tier_from = 'servicing';
        from_svc boolean := c.tier_from = 'servicing';
begin
  update lead_spend_charges set status = p_status, stripe_pi = coalesce(p_pi, stripe_pi),
         failure = case when p_status = 'failed' then left(coalesce(p_failure, 'Declined'), 300) else null end, updated_at = now()
   where id = c.id;
  if p_status = 'processing' then return jsonb_build_object('status', p_status); end if;
  label := case prod when 'leads' then 'Leads' else 'Servicing' end;
  if p_status = 'failed' then
    perform billing_log(c.agent_id, 'charge_failed', null, jsonb_build_object('kind', c.kind, 'cents', c.amount_cents, 'failure', p_failure), null);
    perform notify(c.agent_id, 'billing_charge_failed', 'Your card didn''t go through',
                   'Nothing was charged and ' || label || ' wasn''t added. Try another card.', '/billing', true,
                   'product-failed:' || c.id || ':' || c.attempts, null);
    return jsonb_build_object('status', p_status);
  end if;
  select * into pl from agent_billing_plans where agent_id = c.agent_id for update;
  update agent_billing_plans set
         picked = case when from_svc then array_remove(picked, 'servicing') else picked end || array[prod],
         picked_next = case when picked_next is null then null
                            when from_svc then array_remove(picked_next, 'servicing') || array[prod] else picked_next || array[prod] end,
         setup_paid_at = coalesce(setup_paid_at, now()), signed_up_at = coalesce(signed_up_at, now()),
         leads_setup_at = case when prod = 'leads' then coalesce(leads_setup_at, now()) else leads_setup_at end,
         paid_start = case when keep_day then coalesce(paid_start, c.bill_from) else c.bill_from end,
         tier_key = case when prod = 'leads' then c.tier_to else tier_key end,
         tier_version = case when prod = 'leads' then (billing_book_for(c.agent_id)->>'version')::int else tier_version end,
         next_tier_key = case when prod = 'leads' then null else next_tier_key end,
         next_tier_from = case when prod = 'leads' then null else next_tier_from end,
         spend_paused = case when prod = 'leads' then false else spend_paused end, updated_at = now()
   where agent_id = c.agent_id;
  update profiles set billing_status = 'active', billing_grace_until = null, billing_updated_at = now(),
         has_servicing = case when prod = 'servicing' or (billing_book_for(c.agent_id)->>'included_added_clients') is not null then true else has_servicing end,
         billing_current_period_end = case when keep_day then billing_current_period_end else (c.bill_to::timestamp at time zone 'America/Chicago') end,
         leads_status = case when prod = 'leads' then 'active' else leads_status end
   where id = c.agent_id;
  if prod = 'leads' then
    perform billing_set_daily(c.agent_id, c.plan_daily_cents);
    if coalesce(c.spend_cents, 0) > 0 then
      day_spend := c.spend_cents / ahead; day_fee := round(day_spend * c.fee_rate)::int;
      for k in 1 .. ahead loop
        continue when exists (select 1 from lead_spend_charges x where x.agent_id = c.agent_id and x.kind = 'nightly' and x.for_day = billing_today() + k);
        insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note, for_day, spend_cents, fee_cents, credit_cents,
                                        fee_rate, status, attempts, stripe_pi)
        values (c.agent_id, billing_week_of(billing_today() + k), 'nightly', day_spend + day_fee,
                'nightly:' || c.agent_id || ':' || (billing_today() + k), 'sign-up', billing_today() + k, day_spend, day_fee, 0,
                c.fee_rate, 'processing', 1, p_pi)
        returning id into nid;
        perform lead_spend_charge_result_p932(nid, 'paid', p_pi, null);
      end loop;
    end if;
  end if;
  perform billing_log(c.agent_id, 'product_added', jsonb_build_object('products', pl.picked),
                      jsonb_build_object('products', case when from_svc then array_remove(pl.picked, 'servicing') else pl.picked end || array[prod],
                                         'cents', c.amount_cents, 'pi', p_pi),
                      case when from_svc then 'Moved up from Servicing to ' || label else 'Added ' || label end);
  perform notify(c.agent_id, 'billing_charged', label || ' added',
                 'Paid $' || to_char(c.amount_cents / 100.0, 'FM999,990.00') || '. ' ||
                 case when prod = 'leads' then 'We''re setting up your leads now.' else 'Add your clients any time on Clients.' end,
                 '/billing', false, 'product-paid:' || c.id, jsonb_build_object('cents', c.amount_cents));
  perform notify(adm.id, 'new_agent_paid', 'Agent added ' || label,
                 coalesce((select full_name from profiles where id = c.agent_id), 'An agent') || ' added ' || label
                 || ': $' || to_char(c.amount_cents / 100.0, 'FM999,990.00'), '/admin', false, 'product-paid:' || c.id || ':' || adm.id, null)
    from profiles adm where adm.role = 'admin' and coalesce(adm.is_active, true);
  return jsonb_build_object('status', p_status, 'product', prod);
end; $function$;

-- billing_charge_result_p933 (sign-up charge): a Leads sign-up under v4 does not include servicing.
CREATE OR REPLACE FUNCTION public.billing_charge_result_p933(c lead_spend_charges, p_status text, p_pi text, p_failure text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d jsonb; k int; nid uuid; grace int; label text;
        period_end timestamptz := ((c.bill_to)::timestamp at time zone 'America/Chicago');
begin
  update lead_spend_charges set status = p_status, stripe_pi = coalesce(p_pi, stripe_pi),
         failure = case when p_status = 'failed' then left(coalesce(p_failure, 'Declined'), 300) else null end, updated_at = now()
   where id = c.id;
  if c.kind = 'live_check' then
    perform billing_log(c.agent_id, 'live_check', null, jsonb_build_object('status', p_status, 'cents', c.amount_cents, 'pi', p_pi), 'Live $1 check');
    return jsonb_build_object('status', p_status);
  end if;
  if p_status = 'processing' then return jsonb_build_object('status', p_status); end if;
  grace := coalesce((billing_book_for(c.agent_id)->>'grace_days')::int, 3);
  label := coalesce((select x->>'label' from jsonb_array_elements(billing_book_for(c.agent_id)->'tiers') x where x->>'key' = c.tier_to),
                    case when c.tier_to = 'servicing' then 'Servicing' else c.tier_to end);

  if c.kind = 'signup' and p_status = 'paid' then
    update agent_billing_plans set setup_paid_at = now(), paid_start = c.bill_from, updated_at = now() where agent_id = c.agent_id;
    update profiles set billing_status = 'active', billing_current_period_end = period_end, billing_grace_until = null,
           billing_updated_at = now(),
           has_servicing = case when c.tier_to = 'servicing' or (billing_book_for(c.agent_id)->>'included_added_clients') is not null then true else has_servicing end,
           leads_status = case when c.tier_to = 'servicing' then 'none' else 'active' end
     where id = c.agent_id;
    if coalesce(c.spend_cents, 0) > 0 then
      for k in 1 .. coalesce(lead_spend_days_ahead(), 2) loop
        continue when exists (select 1 from lead_spend_charges x where x.agent_id = c.agent_id and x.kind = 'nightly' and x.for_day = c.bill_from + k);
        insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note, for_day, spend_cents, fee_cents, credit_cents,
                                        fee_rate, status, attempts, stripe_pi)
        values (c.agent_id, billing_week_of(c.bill_from + k), 'nightly',
                (c.spend_cents / coalesce(lead_spend_days_ahead(), 2)) + round((c.spend_cents / coalesce(lead_spend_days_ahead(), 2)) * c.fee_rate)::int,
                'nightly:' || c.agent_id || ':' || (c.bill_from + k), 'sign-up', c.bill_from + k,
                c.spend_cents / coalesce(lead_spend_days_ahead(), 2), round((c.spend_cents / coalesce(lead_spend_days_ahead(), 2)) * c.fee_rate)::int, 0,
                c.fee_rate, 'processing', 1, p_pi)
        returning id into nid;
        perform lead_spend_charge_result_p932(nid, 'paid', p_pi, null);
      end loop;
    end if;
    perform billing_log(c.agent_id, 'charge_paid', null, jsonb_build_object('kind', c.kind, 'cents', c.amount_cents, 'setup_cents', c.setup_cents,
                        'plan_cents', c.plan_cents, 'spend_cents', c.spend_cents, 'fee_cents', c.fee_cents, 'tier', c.tier_to, 'pi', p_pi), null);
    perform notify(c.agent_id, 'billing_charged', 'You''re all set',
                   'Paid $' || to_char(c.amount_cents / 100.0, 'FM999,990.00') || ': setup, your ' || label || ' plan for this month'
                   || case when coalesce(c.spend_cents, 0) > 0 then ' and your first days of leads.' else '.' end,
                   '/billing', false, 'signup-paid:' || c.id, jsonb_build_object('cents', c.amount_cents));
    perform notify(adm.id, 'new_agent_paid', 'New agent paid',
                   coalesce((select full_name from profiles where id = c.agent_id), 'An agent') || ' signed up on ' || label
                   || ': $' || to_char(c.amount_cents / 100.0, 'FM999,990.00'), '/admin', false, 'signup-paid:' || c.id || ':' || adm.id, null)
      from profiles adm where adm.role = 'admin' and coalesce(adm.is_active, true);
  elsif c.kind = 'signup' and p_status = 'failed' then
    perform billing_log(c.agent_id, 'charge_failed', null, jsonb_build_object('kind', c.kind, 'cents', c.amount_cents, 'failure', p_failure), null);
    perform notify(c.agent_id, 'billing_charge_failed', 'Your card didn''t go through',
                   'Nothing was charged and nothing started. Try another card.', '/billing', true, 'signup-failed:' || c.id || ':' || c.attempts, null);
  elsif c.kind = 'plan_month' and p_status = 'paid' then
    update profiles set billing_status = 'active', billing_current_period_end = period_end, billing_grace_until = null, billing_updated_at = now()
     where id = c.agent_id;
    update lead_spend_charges set status = 'cancelled', note = left(coalesce(note, '') || ' · settled by a later payment', 300), updated_at = now()
     where agent_id = c.agent_id and kind = 'plan_month' and status = 'failed' and id <> c.id and bill_from <= c.bill_from;
    perform billing_log(c.agent_id, 'charge_paid', null, jsonb_build_object('kind', c.kind, 'cents', c.amount_cents, 'plan_cents', c.plan_cents,
                        'extra_cents', c.extra_cents, 'from', c.bill_from, 'to', c.bill_to, 'pi', p_pi), null);
    perform notify(c.agent_id, 'billing_charged', 'Plan paid',
                   'Paid $' || to_char(c.amount_cents / 100.0, 'FM999,990.00') || ' for ' || label || ', '
                   || to_char(c.bill_from, 'Mon FMDD') || ' to ' || to_char(c.bill_to, 'Mon FMDD') || '.',
                   '/billing', false, 'month-paid:' || c.id, jsonb_build_object('cents', c.amount_cents));
    perform lead_spend_refresh_control(c.agent_id);
  elsif c.kind = 'plan_month' and p_status = 'failed' then
    update profiles set billing_status = 'past_due', billing_updated_at = now(),
           billing_grace_until = coalesce(case when billing_status = 'past_due' then billing_grace_until end, now() + make_interval(days => grace))
     where id = c.agent_id;
    perform billing_log(c.agent_id, 'charge_failed', null, jsonb_build_object('kind', c.kind, 'cents', c.amount_cents, 'failure', p_failure), null);
    perform notify(c.agent_id, 'billing_charge_failed', 'Your plan payment didn''t go through',
                   'New leads are stopped until it''s paid. Servicing keeps going for ' || grace || ' days. Update your card and we try again straight away.',
                   '/billing', true, 'month-failed:' || c.id || ':' || c.attempts, null);
    perform notify(adm.id, 'billing_payment_problem', 'A plan payment failed',
                   coalesce((select full_name from profiles where id = c.agent_id), 'An agent') || ': ' || coalesce(p_failure, 'declined'),
                   '/admin', true, 'month-failed:' || c.id || ':' || c.attempts || ':' || adm.id, null)
      from profiles adm where adm.role = 'admin' and coalesce(adm.is_active, true);
    perform lead_spend_refresh_control(c.agent_id);
  end if;
  return jsonb_build_object('status', p_status);
end; $function$;

-- billing_signup_quote_p933: "Servicing" (no longer "Servicing only": Leads does not include it).
CREATE OR REPLACE FUNCTION public.billing_signup_quote_p933(p_tier text, p_daily_cents integer, p_agent uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := coalesce(p_agent, auth.uid()); book jsonb; t jsonb; setup int; plan int; rate numeric := 0;
        ahead int := coalesce(lead_spend_days_ahead(), 2); days jsonb := '[]'::jsonb; k int; spend int := 0; fee int := 0;
        d int := coalesce(p_daily_cents, 0); lo int; hi int; maxd int;
begin
  if me is null or (p_agent is not null and auth.uid() is not null and p_agent <> auth.uid() and not is_admin()) then
    raise exception 'Not your account' using errcode = '42501';
  end if;
  book := billing_book_for(me);
  setup := coalesce((book->'setup'->>'fee_cents')::int, 0);
  if p_tier = 'servicing' then
    plan := (book->>'servicing_only_cents')::int;
    t := jsonb_build_object('key', 'servicing', 'label', 'Servicing', 'monthly_cents', plan);
    d := 0;
  else
    select x into t from jsonb_array_elements(book->'tiers') x where x->>'key' = p_tier;
    if t is null then raise exception 'Pick a plan' using errcode = '22023', hint = 'bad_tier'; end if;
    plan := (t->>'monthly_cents')::int;
    maxd := billing_max_daily(me);
    lo := greatest((t->>'from')::int * 100, coalesce((book->>'paid_min_daily_cents')::int, 5000));
    hi := least(coalesce(nullif(t->>'to', '')::int * 100, maxd), maxd);
    if d < lo or d > hi then
      raise exception 'For % the daily spend is $% to $% a day', t->>'label', lo / 100, hi / 100 using errcode = '22023', hint = 'over_plan';
    end if;
    rate := coalesce((book->>'lead_fee_rate')::numeric, 0);
    for k in 1 .. ahead loop
      days := days || jsonb_build_array(jsonb_build_object('day', billing_today() + k, 'spend_cents', d, 'fee_cents', round(d * rate)::int));
      spend := spend + d; fee := fee + round(d * rate)::int;
    end loop;
  end if;
  return jsonb_build_object('tier', t->>'key', 'label', t->>'label', 'daily_cents', d, 'setup_cents', setup, 'plan_cents', plan,
    'days', days, 'spend_cents', spend, 'fee_cents', fee, 'fee_rate', rate, 'total_cents', setup + plan + spend + fee,
    'version', (book->>'version')::int,
    'founding_left', greatest(0, coalesce((select founding_count from billing_settings where id), 0)
                                 - (select count(*) from agent_billing_plans where founding_no is not null))::int);
end; $function$;

-- servicing_active: a self-signup serves clients with Servicing (or Leads on a v3 book that included it).
CREATE OR REPLACE FUNCTION public.servicing_active(p_agent uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((
    select p.billing_exempt
        or (public.billing_paid(p.id)
            and (p.signup_source is distinct from 'self'
                 or exists (select 1 from agent_billing_plans b
                             where b.agent_id = p.id
                               and ('servicing' = any(b.picked)
                                    or ('leads' = any(b.picked) and (public.billing_book_for(p.id)->>'included_added_clients') is not null)))
                 -- a paid self-signup from before plans had rows (old checkout = Servicing)
                 or not exists (select 1 from agent_billing_plans b where b.agent_id = p.id)))
      from profiles p where p.id = p_agent
  ), false)
$function$;
