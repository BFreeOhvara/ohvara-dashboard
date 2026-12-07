-- Migration 309: the agency owner pays for things for his team (Prompt 1131, Brayden Dec 6-7)
--
-- In plain words:
--   * On his team billing page the owner can pay for any product for one agent or the whole team: the Dialer, uploaded-
--     lead appointment fees, Fresh leads (the monthly, the setup and/or the daily spend), Servicing. At agency prices.
--   * How it's billed: every charge stays the agent's charge (their plan, their Dialer month, their appointments, their
--     nights of spend), but a covered one is paid with the OWNER's card (lead_spend_charges.payer_id + team_id). Part of
--     a charge covered (say Fresh leads monthly but not Servicing) = that part split off as an 'agency_sponsor' charge on
--     the owner's card. So the agent is never charged for it, and nothing is ever billed twice.
--   * Whole team = everyone on the roster except the owner, including agents who join later. Team Dialer: anyone on the
--     team without the Dialer gets it straight away (their month starts the day they join and goes on the owner's card);
--     agents who already pay for it are covered from their next month. The owner sees the live count and total
--     ("Team dialer: 8 agents x $89 = $712/mo") and is reminded before each bill (308 agency_tick).
--   * The roster is the owner's job: whoever is on it is covered and billed. Removed or left = not covered from then;
--     a team-paid Dialer then ends at the end of that agent's month unless they keep it on their own card.
--   * The owner stops covering something: it ends at the end of his month (period_end); covered agents are told now and
--     can keep it (their own card, agency prices) or let it stop.
--   * Owner's card declines on any of it: the same alerts as the Agency plan (push + email + the banner, never a text),
--     his team past due for the grace days; agents on covered items get a heads-up. The agency ending ends everything.
--
-- NOT APPLIED until Brayden says yes (needs 308).

begin;

-- 1. What the owner pays for -------------------------------------------------------------------------------------------
create table if not exists public.agency_sponsorships (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.agent_teams(id) on delete cascade,
  product     text not null check (product in ('dialer', 'uploaded_appts', 'leads_monthly', 'leads_setup', 'leads_spend', 'servicing')),
  agent_id    uuid references public.profiles(id) on delete cascade,     -- null = the whole team
  status      text not null default 'active' check (status in ('active', 'ending', 'ended')),
  ends_on     date,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  ended_at    timestamptz,
  check (status <> 'ending' or ends_on is not null)
);
create unique index if not exists agency_sponsorships_one on public.agency_sponsorships
  (team_id, product, coalesce(agent_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status <> 'ended';
create index if not exists agency_sponsorships_agent on public.agency_sponsorships (agent_id) where status <> 'ended';
alter table public.agency_sponsorships enable row level security;
revoke all on public.agency_sponsorships from public, anon, authenticated;

alter table public.lead_spend_charges add column if not exists payer_id uuid references public.profiles(id) on delete set null;
create index if not exists lead_spend_charges_team_idx on public.lead_spend_charges (team_id, created_at desc) where team_id is not null;

create or replace function public.agency_product_words(p text) returns text
language sql immutable set search_path = public as $$
  select case p when 'dialer' then 'the Dialer' when 'uploaded_appts' then 'appointments from uploaded leads'
                when 'leads_monthly' then 'Fresh leads monthly' when 'leads_setup' then 'the Fresh leads setup'
                when 'leads_spend' then 'Fresh leads daily spend' when 'servicing' then 'Servicing' else p end
$$;

-- The agency paying for this agent's product right now (null = the agent pays). Never the owner himself.
create or replace function public.agency_covers(p_agent uuid, p_product text) returns uuid
language sql stable security definer set search_path = public as $$
  select t.id from agent_team_members m
    join agent_teams t on t.id = m.team_id and t.active and t.kind = 'agency' and t.leader_id <> p_agent
   where m.agent_id = p_agent
     and exists (select 1 from agency_sponsorships s where s.team_id = t.id and s.product = p_product and s.status in ('active', 'ending')
                    and (s.agent_id is null or s.agent_id = p_agent))
$$;
revoke all on function public.agency_covers(uuid, text) from public, anon, authenticated;

-- 2. Every charge: a covered one goes on the owner's card -------------------------------------------------------------
create or replace function public.lead_spend_charge_zz_team_pays() returns trigger
language plpgsql security definer set search_path = public as $$
declare tid uuid; owner uuid; covered int := 0; lead_part int := 0; svc_part int := 0; c_setup boolean; c_lead boolean; c_svc boolean;
        c_spend boolean; has_leads boolean; nm text; words text[] := '{}';
begin
  if new.kind in ('agency_month', 'agency_sponsor') or new.team_id is not null or new.agent_id is null then return new; end if;
  if not exists (select 1 from agent_team_members m join agent_teams t on t.id = m.team_id and t.kind = 'agency' and t.active
                  where m.agent_id = new.agent_id) then
    return new;
  end if;
  -- Whole charges that are one product.
  tid := case new.kind when 'reactivation_delivery' then agency_covers(new.agent_id, 'uploaded_appts')
                       when 'nightly' then agency_covers(new.agent_id, 'leads_spend')
                       when 'dialer_month' then agency_covers(new.agent_id, 'dialer')
                       when 'dialer_overage' then agency_covers(new.agent_id, 'dialer') end;
  if tid is not null then
    new.team_id := tid; new.payer_id := (select leader_id from agent_teams where id = tid);
    new.note := left(coalesce(new.note, '') || ' · paid by your team', 300);
    return new;
  end if;
  if new.kind not in ('plan_month', 'signup', 'product_add') then return new; end if;

  -- Plans: the Fresh leads part and the Servicing part (+ extra clients), the setup, the first day of spend.
  has_leads := new.kind = 'plan_month' and coalesce(new.plan_cents, 0) > coalesce(new.servicing_cents, 0)
               or new.kind <> 'plan_month' and ('leads' = any(coalesce(new.products, '{}')) or coalesce(new.tier_to, '') not in ('servicing', ''));
  svc_part := case when new.kind = 'plan_month' then coalesce(new.servicing_cents, 0)
                   when 'servicing' = any(coalesce(new.products, '{}')) then
                     case when has_leads then coalesce(new.servicing_cents, 0) else coalesce(new.plan_cents, 0) end
                   else 0 end;
  lead_part := greatest(0, coalesce(new.plan_cents, 0) - svc_part);
  c_lead := lead_part > 0 and agency_covers(new.agent_id, 'leads_monthly') is not null;
  c_svc := svc_part > 0 and agency_covers(new.agent_id, 'servicing') is not null;
  c_setup := new.kind <> 'plan_month' and coalesce(new.setup_cents, 0) > 0 and has_leads and agency_covers(new.agent_id, 'leads_setup') is not null;
  c_spend := new.kind <> 'plan_month' and coalesce(new.spend_cents, 0) > 0 and agency_covers(new.agent_id, 'leads_spend') is not null;
  covered := case when c_lead then lead_part else 0 end
           + case when c_svc then svc_part + case when new.kind = 'plan_month' then coalesce(new.extra_cents, 0) else 0 end else 0 end
           + case when c_setup then new.setup_cents else 0 end
           + case when c_spend then new.spend_cents + coalesce(new.fee_cents, 0) else 0 end;
  if covered <= 0 then return new; end if;
  tid := coalesce(agency_covers(new.agent_id, 'leads_monthly'), agency_covers(new.agent_id, 'servicing'),
                  agency_covers(new.agent_id, 'leads_setup'), agency_covers(new.agent_id, 'leads_spend'));
  select leader_id into owner from agent_teams where id = tid;
  if covered >= new.amount_cents then
    new.team_id := tid; new.payer_id := owner;
    new.note := left(coalesce(new.note, '') || ' · paid by your team', 300);
    return new;
  end if;
  -- Part covered: the covered part is its own charge on the owner's card; the agent's charge keeps the rest.
  if c_lead then words := array_append(words, 'Fresh leads monthly'); end if;
  if c_svc then words := array_append(words, 'Servicing'); end if;
  if c_setup then words := array_append(words, 'Fresh leads setup'); end if;
  if c_spend then words := array_append(words, 'first day of spend'); end if;
  select coalesce(nullif(btrim(full_name), ''), 'Agent') into nm from profiles where id = new.agent_id;
  insert into lead_spend_charges (agent_id, payer_id, team_id, week_start, kind, amount_cents, key, note, bill_from, bill_to, products, for_day)
  values (new.agent_id, owner, tid, new.week_start, 'agency_sponsor', covered, new.key || ':team',
          left(nm || ': ' || array_to_string(words, ', ') || coalesce(' · ' || new.note, ''), 300), new.bill_from, new.bill_to, new.products, new.for_day);
  if c_lead then new.plan_cents := new.plan_cents - lead_part; end if;
  if c_svc then
    new.plan_cents := new.plan_cents - svc_part;
    new.servicing_cents := null;
    if new.kind = 'plan_month' then new.extra_cents := 0; end if;
  end if;
  if c_setup then new.setup_cents := 0; end if;
  if c_spend then new.spend_cents := null; new.fee_cents := null; end if;
  new.amount_cents := new.amount_cents - covered;
  new.note := left(coalesce(new.note, '') || ' · your team pays ' || array_to_string(words, ', '), 300);
  return new;
end; $$;
drop trigger if exists lead_spend_charge_zz_team_pays on public.lead_spend_charges;
create trigger lead_spend_charge_zz_team_pays before insert on public.lead_spend_charges
  for each row execute function public.lead_spend_charge_zz_team_pays();

-- The card that pays: the payer's when there is one. An owner's run also picks up what his card pays for his agents.
create or replace function public.lead_spend_claim_charges_p932(p_limit integer default 25, p_agent uuid default null)
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare c lead_spend_charges;
begin
  for c in select * from lead_spend_charges
            -- Due ones, and processing ones left 2+ minutes (a re-check, or a crash before Stripe answered: the
            -- function retries with the same idempotency key, so Stripe never charges twice).
            where (status = 'due' or (status = 'processing' and updated_at < now() - interval '2 minutes'))
              and (p_agent is null or agent_id = p_agent or payer_id = p_agent)
            order by created_at limit greatest(1, least(p_limit, 100)) for update skip locked loop
    update lead_spend_charges set status = 'processing', attempts = attempts + case when c.status = 'due' then 1 else 0 end,
           updated_at = now() where id = c.id returning * into c;
    return next to_jsonb(c) || jsonb_build_object('customer', (select stripe_customer_id from profiles where id = coalesce(c.payer_id, c.agent_id)),
                                                  'recheck', c.stripe_pi is not null);
  end loop;
end; $$;
revoke all on function public.lead_spend_claim_charges_p932(integer, uuid) from public, anon, authenticated;

-- 3. Results for what the owner's card pays ----------------------------------------------------------------------------
create or replace function public.agency_sponsor_result(p_id uuid, p_status text, p_pi text, p_failure text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare c lead_spend_charges; t agent_teams; r jsonb; what text;
begin
  if p_status not in ('paid', 'processing', 'failed') then raise exception 'bad status'; end if;
  select * into c from lead_spend_charges where id = p_id for update;
  if c.status in ('paid', 'cancelled') then return jsonb_build_object('status', c.status, 'duplicate', true); end if;
  select * into t from agent_teams where id = c.team_id;
  if p_status = 'failed' then
    -- The agent's own decline handling never runs for a charge their team pays: the owner is told, not the agent.
    update lead_spend_charges set status = 'failed', stripe_pi = coalesce(p_pi, stripe_pi), failure = left(p_failure, 300),
           attempts = attempts + 1, updated_at = now() where id = p_id;
    perform billing_log(coalesce(c.payer_id, c.agent_id), 'charge_failed', null,
      jsonb_build_object('kind', c.kind, 'cents', c.amount_cents, 'failure', p_failure, 'for_agent', c.agent_id, 'team_id', c.team_id), null);
    what := case c.kind when 'dialer_month' then 'The Dialer' when 'dialer_overage' then 'Dialer extra time'
                        when 'reactivation_delivery' then 'An appointment from uploaded leads' when 'nightly' then 'Fresh leads spend'
                        else 'A team charge' end
            || ' for ' || coalesce((select nullif(btrim(full_name), '') from profiles where id = c.agent_id), 'an agent');
    perform agency_past_due(c.team_id, c.amount_cents, what);
    select * into t from agent_teams where id = c.team_id;
    perform notify(c.agent_id, 'agency_notice', 'Heads-up: your team''s card was declined',
      'Your team owner''s card didn''t go through for something the team pays for you. Nothing changes for you yet; '
        || 'they have until ' || coalesce(to_char(t.grace_until at time zone 'America/Chicago', 'Mon FMDD'), 'soon') || ' to fix it.',
      '/agent/billing', false, 'agency_headsup:' || c.team_id || ':' || c.agent_id || ':' || now()::date, '{}'::jsonb);
    return jsonb_build_object('status', 'failed');
  end if;
  -- Paid / processing: the charge's own handler (it marks the plan, Dialer month or appointment paid as usual).
  if c.kind = 'agency_sponsor' then
    update lead_spend_charges set status = p_status, stripe_pi = coalesce(p_pi, stripe_pi), failure = null, updated_at = now() where id = p_id;
    r := jsonb_build_object('status', p_status);
  elsif c.kind in ('dialer_month', 'dialer_overage') then
    r := dialer_charge_result(p_id, p_status, p_pi, p_failure);
  elsif c.kind = 'reactivation_delivery' then
    r := reactivation_delivery_result(c, p_status, p_pi, p_failure);
  else
    r := lead_spend_charge_result_p955(p_id, p_status, p_pi, p_failure);
  end if;
  if p_status = 'paid' and t.status = 'past_due'
     and not exists (select 1 from lead_spend_charges x where x.team_id = t.id and x.status = 'failed' and x.id <> c.id) then
    update agent_teams set status = 'active', grace_until = null where id = t.id;
  end if;
  return r;
end; $$;
revoke all on function public.agency_sponsor_result(uuid, text, text, text) from public, anon, authenticated;

-- 4. The Dialer for covered agents -------------------------------------------------------------------------------------
-- Start (or keep) an agent's Dialer when their team pays for it. The month's charge goes on the owner's card (the
-- trigger above). No card of their own needed.
create or replace function public.dialer_start_for(p_agent uuid) returns text
language plpgsql security definer set search_path = public as $$
declare sub dialer_subscriptions; pr jsonb := dialer_price_for(p_agent); d date := billing_today(); e date := (billing_today() + interval '1 month')::date;
begin
  select * into sub from dialer_subscriptions where agent_id = p_agent for update;
  if sub.agent_id is not null and sub.status in ('active', 'past_due') then return 'had'; end if;
  if sub.agent_id is not null and sub.status = 'canceling' then
    update dialer_subscriptions set status = 'active', cancel_at = null, updated_at = now() where agent_id = p_agent;
    return 'kept';
  end if;
  insert into dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at,
                                    cancel_at, ended_at, warned_80, warned_100)
  values (p_agent, 'active', (pr->>'cents')::int, (pr->>'included_minutes')::int, (pr->>'overage_cents_per_hour')::int, d, e, now(), null, null, null, null)
  on conflict (agent_id) do update set status = 'active', price_cents = excluded.price_cents, included_minutes = excluded.included_minutes,
    overage_cents_per_hour = excluded.overage_cents_per_hour, period_start = d, period_end = e, started_at = now(), cancel_at = null,
    ended_at = null, warned_80 = null, warned_100 = null, updated_at = now();
  if (pr->>'cents')::int > 0 then
    insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note)
    values (p_agent, billing_week_of(d), 'dialer_month', (pr->>'cents')::int, 'dialer_month:' || p_agent || ':' || d,
            left('Dialer, ' || to_char(d, 'Mon FMDD') || ' to ' || to_char(e, 'Mon FMDD') || ' · '
                 || trim(to_char((pr->>'included_minutes')::int / 60.0, 'FM9990.9'), '.') || ' hours included', 300))
    on conflict (key) do nothing;
  end if;
  return 'started';
end; $$;
revoke all on function public.dialer_start_for(uuid) from public, anon, authenticated;

-- A team-paid Dialer that's no longer paid for: it runs to the end of the agent's month, then stops unless they keep it.
create or replace function public.dialer_team_stop(p_agent uuid, p_team_name text) returns void
language plpgsql security definer set search_path = public as $$
declare sub dialer_subscriptions;
begin
  if agency_covers(p_agent, 'dialer') is not null then return; end if;
  select * into sub from dialer_subscriptions where agent_id = p_agent and status in ('active', 'past_due') for update;
  if sub.agent_id is null then return; end if;
  update dialer_subscriptions set status = 'canceling', cancel_at = period_end, updated_at = now() where agent_id = p_agent;
  perform notify(p_agent, 'agency_notice', coalesce(p_team_name, 'Your team') || ' stops paying for your Dialer',
    'Your Dialer runs to ' || to_char(sub.period_end, 'Mon FMDD') || ', then stops. To keep it on your own card, tap Keep the Dialer in Billing.',
    '/agent/billing', false, 'dialer_team_stop:' || p_agent || ':' || sub.period_end, '{}'::jsonb);
end; $$;
revoke all on function public.dialer_team_stop(uuid, text) from public, anon, authenticated;

-- dialer_subscribe as 307, but no card of their own needed when their team pays.
create or replace function public.dialer_subscribe() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); sub dialer_subscriptions; pr jsonb; d date := billing_today(); e date; ch uuid;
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
  if agency_covers(me, 'dialer') is null and (select card_on_file_at from agent_billing_plans where agent_id = me) is null and not reactivation_card_ok(me) then
    raise exception 'Add a card in Billing first' using hint = 'no_card';
  end if;
  pr := dialer_price_for(me);
  e := (d + interval '1 month')::date;
  insert into dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end, started_at,
                                    cancel_at, ended_at, warned_80, warned_100)
  values (me, 'active', (pr->>'cents')::int, (pr->>'included_minutes')::int, (pr->>'overage_cents_per_hour')::int, d, e, now(), null, null, null, null)
  on conflict (agent_id) do update set status = 'active', price_cents = excluded.price_cents, included_minutes = excluded.included_minutes,
    overage_cents_per_hour = excluded.overage_cents_per_hour, period_start = d, period_end = e, started_at = now(), cancel_at = null,
    ended_at = null, warned_80 = null, warned_100 = null, updated_at = now();
  if (pr->>'cents')::int > 0 then
    insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note)
    values (me, billing_week_of(d), 'dialer_month', (pr->>'cents')::int, 'dialer_month:' || me || ':' || d,
            left('Dialer, ' || to_char(d, 'Mon FMDD') || ' to ' || to_char(e, 'Mon FMDD') || ' · '
                 || trim(to_char((pr->>'included_minutes')::int / 60.0, 'FM9990.9'), '.') || ' hours included', 300))
    on conflict (key) do nothing returning id into ch;
    begin
      perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', me));
    exception when others then null;   -- the 15-minute run picks it up
    end;
  end if;
  return jsonb_build_object('status', 'active', 'charge_id', ch, 'price_cents', (pr->>'cents')::int, 'period_end', e);
end;
$$;
revoke all on function public.dialer_subscribe() from public, anon;
grant execute on function public.dialer_subscribe() to authenticated;

-- 5. The owner turns things on and off ---------------------------------------------------------------------------------
create or replace function public.agency_sponsor_set(p_product text, p_agent uuid default null, p_on boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t agent_teams; s agency_sponsorships; m record; n int := 0; word text := agency_product_words(p_product);
        ends date;
begin
  select * into t from agent_teams where leader_id = me and kind = 'agency' and active for update;
  if t.id is null then raise exception 'Agency owners only' using errcode = '42501'; end if;
  if p_product not in ('dialer', 'uploaded_appts', 'leads_monthly', 'leads_setup', 'leads_spend', 'servicing') then
    raise exception 'Unknown product' using errcode = '22023';
  end if;
  if p_agent is not null and (p_agent = me or not exists (select 1 from agent_team_members where agent_id = p_agent and team_id = t.id)) then
    raise exception 'Pick an agent on your team' using errcode = 'P0001', hint = 'not_member';
  end if;
  select * into s from agency_sponsorships
   where team_id = t.id and product = p_product and agent_id is not distinct from p_agent and status <> 'ended' for update;
  if p_on then
    if t.status = 'canceling' then raise exception 'Your team is ending. Keep your team first.' using errcode = 'P0001', hint = 'canceling'; end if;
    if s.id is null then
      insert into agency_sponsorships (team_id, product, agent_id, created_by) values (t.id, p_product, p_agent, me) returning * into s;
    elsif s.status = 'ending' then
      update agency_sponsorships set status = 'active', ends_on = null where id = s.id returning * into s;
    end if;
    insert into agent_team_log (team_id, agent_id, what, by_id, detail) values (t.id, p_agent, 'pays_on', me, jsonb_build_object('product', p_product));
    for m in select x.agent_id from agent_team_members x where x.team_id = t.id and x.agent_id <> me and (p_agent is null or x.agent_id = p_agent) loop
      if p_product = 'dialer' then perform dialer_start_for(m.agent_id); end if;
      perform notify(m.agent_id, 'agency_notice', t.name || ' pays for ' || word,
        case when p_product in ('leads_monthly', 'servicing') then 'From your next bill it''s on your team, not you.'
             when p_product = 'dialer' then 'Your Dialer is on and your team pays for it. Find it under Dialer.'
             else 'From now on your team pays for it, not you.' end,
        case when p_product = 'dialer' then '/agent/dialer' else '/agent/billing' end, false,
        'agency_pays:' || s.id || ':' || m.agent_id, '{}'::jsonb);
      n := n + 1;
    end loop;
    return jsonb_build_object('ok', true, 'id', s.id, 'agents', n);
  end if;
  -- Off: covered to the end of the owner's month, agents told now.
  if s.id is null or s.status = 'ending' then return jsonb_build_object('ok', true, 'ends', s.ends_on); end if;
  ends := coalesce(t.period_end, billing_today());
  update agency_sponsorships set status = 'ending', ends_on = ends where id = s.id;
  insert into agent_team_log (team_id, agent_id, what, by_id, detail) values (t.id, p_agent, 'pays_off', me, jsonb_build_object('product', p_product, 'ends', ends));
  for m in select x.agent_id from agent_team_members x where x.team_id = t.id and x.agent_id <> me and (p_agent is null or x.agent_id = p_agent) loop
    perform notify(m.agent_id, 'agency_notice', t.name || ' stops paying for ' || word || ' on ' || to_char(ends, 'Mon FMDD'),
      'After that it''s on your own bill at agency prices. Keep it, or turn it off in Billing before then.',
      '/agent/billing', false, 'agency_pays_off:' || s.id || ':' || m.agent_id, '{}'::jsonb);
  end loop;
  return jsonb_build_object('ok', true, 'ends', ends);
end; $$;
revoke all on function public.agency_sponsor_set(text, uuid, boolean) from public, anon;
grant execute on function public.agency_sponsor_set(text, uuid, boolean) to authenticated;

-- End one (or every) sponsorship now: team-paid Dialers run to the end of each agent's month.
create or replace function public.agency_sponsor_finish(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s agency_sponsorships; m record; tname text;
begin
  update agency_sponsorships set status = 'ended', ended_at = now() where id = p_id and status <> 'ended' returning * into s;
  if s.id is null then return; end if;
  select name into tname from agent_teams where id = s.team_id;
  if s.product = 'dialer' then
    for m in select x.agent_id from agent_team_members x where x.team_id = s.team_id and (s.agent_id is null or x.agent_id = s.agent_id) loop
      perform dialer_team_stop(m.agent_id, tname);
    end loop;
  end if;
end; $$;
revoke all on function public.agency_sponsor_finish(uuid) from public, anon, authenticated;

create or replace function public.agency_sponsors_end(p_team uuid, p_why text) returns int
language plpgsql security definer set search_path = public as $$
declare s agency_sponsorships; n int := 0;
begin
  for s in select * from agency_sponsorships where team_id = p_team and status <> 'ended' loop
    perform agency_sponsor_finish(s.id); n := n + 1;
  end loop;
  return n;
end; $$;
revoke all on function public.agency_sponsors_end(uuid, text) from public, anon, authenticated;

create or replace function public.agency_sponsors_tick() returns int
language plpgsql security definer set search_path = public as $$
declare s agency_sponsorships; n int := 0;
begin
  for s in select * from agency_sponsorships where status = 'ending' and ends_on <= billing_today() loop
    perform agency_sponsor_finish(s.id); n := n + 1;
  end loop;
  return n;
end; $$;
revoke all on function public.agency_sponsors_tick() from public, anon, authenticated;

-- 6. Joining and leaving an agency that pays for things ----------------------------------------------------------------
create or replace function public.agency_member_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare t agent_teams; old_t agent_teams; items text;
begin
  -- Joined (or moved to) an agency: what the team pays for, and the team Dialer straight away.
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or old.team_id is distinct from new.team_id) then
    select * into t from agent_teams where id = new.team_id;
    if t.kind = 'agency' and t.active and t.leader_id <> new.agent_id then
      if exists (select 1 from agency_sponsorships where team_id = t.id and product = 'dialer' and agent_id is null and status in ('active', 'ending')) then
        perform dialer_start_for(new.agent_id);
      end if;
      select string_agg(distinct agency_product_words(product), ', ') into items from agency_sponsorships
       where team_id = t.id and agent_id is null and status in ('active', 'ending');
      if items is not null then
        perform notify(new.agent_id, 'agency_notice', t.name || ' pays for ' || items, 'Your team owner covers these for everyone on the team.',
          '/agent/billing', false, 'agency_join_pays:' || t.id || ':' || new.agent_id || ':' || now()::date, '{}'::jsonb);
      end if;
    end if;
  end if;
  -- Left (or moved off) an agency: a team-paid Dialer runs to the end of their month. Their own sponsorships end.
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.team_id is distinct from new.team_id) then
    select * into old_t from agent_teams where id = old.team_id;
    if old_t.kind = 'agency' then
      update agency_sponsorships set status = 'ended', ended_at = now() where team_id = old_t.id and agent_id = old.agent_id and status <> 'ended';
      if exists (select 1 from agency_sponsorships where team_id = old_t.id and product = 'dialer'
                   and (agent_id is null or agent_id = old.agent_id) and (status <> 'ended' or ended_at > now() - interval '1 minute')) then
        perform dialer_team_stop(old.agent_id, old_t.name);
      end if;
    end if;
  end if;
  return null;
end; $$;
drop trigger if exists agency_member_changed on public.agent_team_members;
create trigger agency_member_changed after insert or update of team_id or delete on public.agent_team_members
  for each row execute function public.agency_member_changed();

-- 7. What the owner sees ------------------------------------------------------------------------------------------------
-- Monthly items per agent on the roster (agency prices), usage items as they happen (last 30 days paid).
create or replace function public.agency_bill_lines(p_team uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a agency_settings; t agent_teams; s agency_sponsorships; lines jsonb := '[]'::jsonb; total int := 0; n int; unit int; amt int;
        who jsonb; used int; book jsonb;
begin
  select * into a from agency_settings where id;
  select * into t from agent_teams where id = p_team;
  book := agency_team_book(price_book(billing_today()));
  for s in select * from agency_sponsorships where team_id = p_team and status <> 'ended'
            order by array_position(array['dialer', 'leads_monthly', 'servicing', 'uploaded_appts', 'leads_spend', 'leads_setup'], product), agent_id nulls first loop
    -- Who this covers right now: the roster (not the owner), or the one agent; monthly items only for agents who have them.
    select coalesce(jsonb_agg(jsonb_build_object('agent_id', m.agent_id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'),
             'cents', case s.product
               when 'dialer' then a.dialer_cents
               when 'leads_monthly' then a.leads_monthly_cents
               when 'servicing' then a.servicing_cents + billing_extra_clients_cents(book,
                   greatest(0, coalesce((billing_client_counts(m.agent_id)->>'total')::int, 0) - a.servicing_base_clients))
               else 0 end) order by p.full_name), '[]'::jsonb), count(*)
      into who, n
      from agent_team_members m join profiles p on p.id = m.agent_id
     where m.team_id = p_team and m.agent_id <> t.leader_id and (s.agent_id is null or m.agent_id = s.agent_id)
       and (s.product not in ('leads_monthly', 'servicing') or billing_has(m.agent_id, case when s.product = 'servicing' then 'servicing' else 'leads' end));
    unit := case s.product when 'dialer' then a.dialer_cents when 'leads_monthly' then a.leads_monthly_cents
                           when 'servicing' then a.servicing_cents when 'uploaded_appts' then a.delivered_cents
                           when 'leads_setup' then a.setup_fee_cents else null end;
    amt := case when s.product in ('dialer', 'leads_monthly', 'servicing')
                then coalesce((select sum((x->>'cents')::int) from jsonb_array_elements(who) x), 0) else 0 end;
    select coalesce(sum(c.amount_cents), 0) into used from lead_spend_charges c
     where c.team_id = p_team and c.status = 'paid' and c.created_at > now() - interval '30 days'
       and (s.agent_id is null or c.agent_id = s.agent_id)
       and case s.product when 'uploaded_appts' then c.kind = 'reactivation_delivery' when 'leads_spend' then c.kind = 'nightly'
                          when 'dialer' then c.kind in ('dialer_month', 'dialer_overage')
                          when 'leads_setup' then c.kind = 'agency_sponsor' and c.note ilike '%setup%'
                          when 'leads_monthly' then c.kind in ('plan_month', 'agency_sponsor') and c.note ilike '%leads%'
                          when 'servicing' then c.kind in ('plan_month', 'agency_sponsor') and c.note ilike '%servicing%' end;
    total := total + amt;
    lines := lines || jsonb_build_array(jsonb_build_object(
      'id', s.id, 'product', s.product, 'scope', case when s.agent_id is null then 'team' else 'agent' end, 'agent_id', s.agent_id,
      'agent', (select coalesce(nullif(btrim(full_name), ''), 'Agent') from profiles where id = s.agent_id),
      'status', s.status, 'ends_on', s.ends_on, 'monthly', s.product in ('dialer', 'leads_monthly', 'servicing'),
      'count', n, 'unit_cents', unit, 'monthly_cents', amt, 'paid_30d_cents', used, 'agents', who));
  end loop;
  return jsonb_build_object('lines', lines, 'monthly_cents', total, 'plan_cents', coalesce(t.plan_cents, a.plan_cents));
end; $$;
revoke all on function public.agency_bill_lines(uuid) from public, anon, authenticated;

-- The owner's team billing page.
create or replace function public.my_agency() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); t agent_teams; a agency_settings;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into t from agent_teams where leader_id = me and kind = 'agency'
   order by (status in ('active', 'past_due', 'canceling', 'pending')) desc, created_at desc limit 1;
  select * into a from agency_settings where id;
  if t.id is null then
    return jsonb_build_object('team', null, 'prices', to_jsonb(a) - 'id' - 'updated_at',
      'card', (select card_label from agent_billing_plans where agent_id = me));
  end if;
  return jsonb_build_object(
    'team', jsonb_build_object('id', t.id, 'name', t.name, 'status', t.status, 'npn', t.npn, 'size', t.size_hint,
              'period_start', t.period_start, 'period_end', t.period_end, 'grace_until', t.grace_until, 'plan_cents', coalesce(t.plan_cents, a.plan_cents),
              'ended_at', t.ended_at, 'end_reason', t.end_reason),
    'prices', to_jsonb(a) - 'id' - 'updated_at',
    'bill', agency_bill_lines(t.id),
    'roster', coalesce((select jsonb_agg(jsonb_build_object('agent_id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'),
                'owner', p.id = me, 'joined_at', m.joined_at,
                'has', jsonb_build_object('leads', billing_has(p.id, 'leads'), 'servicing', billing_has(p.id, 'servicing'),
                                          'dialer', exists (select 1 from dialer_subscriptions d where d.agent_id = p.id and d.status in ('active', 'past_due', 'canceling'))),
                'covered', (select coalesce(jsonb_agg(distinct s.product), '[]'::jsonb) from agency_sponsorships s
                             where s.team_id = t.id and s.status <> 'ended' and (s.agent_id is null or s.agent_id = p.id) and p.id <> me))
              order by (p.id = me) desc, p.full_name)
             from agent_team_members m join profiles p on p.id = m.agent_id where m.team_id = t.id), '[]'::jsonb),
    'charges', coalesce((select jsonb_agg(x order by x->>'at' desc) from (
               select jsonb_build_object('id', c.id, 'kind', c.kind, 'cents', c.amount_cents, 'status', c.status, 'note', c.note, 'at', c.created_at,
                        'agent', case when c.agent_id = me then null else (select coalesce(nullif(btrim(full_name), ''), 'Agent') from profiles where id = c.agent_id) end) x
                 from lead_spend_charges c where c.team_id = t.id order by c.created_at desc limit 40) z), '[]'::jsonb),
    'failed', (select count(*) from lead_spend_charges c where c.team_id = t.id and c.status = 'failed'),
    'card', (select card_label from agent_billing_plans where agent_id = me));
end; $$;
revoke all on function public.my_agency() from public, anon;
grant execute on function public.my_agency() to authenticated;

-- What the agent's team pays for them (Billing shows "Paid by <team>").
create or replace function public.my_team_pays() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); t agent_teams;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select x.* into t from agent_team_members m join agent_teams x on x.id = m.team_id and x.active and x.kind = 'agency' where m.agent_id = me;
  if t.id is null or t.leader_id = me then return jsonb_build_object('team', null, 'items', '[]'::jsonb); end if;
  return jsonb_build_object('team', t.name, 'team_status', t.status, 'team_ends', case when t.status = 'canceling' then t.period_end end,
    'items', coalesce((select jsonb_agg(distinct jsonb_build_object('product', s.product, 'ends_on', s.ends_on))
                         from agency_sponsorships s where s.team_id = t.id and s.status <> 'ended' and (s.agent_id is null or s.agent_id = me)), '[]'::jsonb));
end; $$;
revoke all on function public.my_team_pays() from public, anon;
grant execute on function public.my_team_pays() to authenticated;

commit;
