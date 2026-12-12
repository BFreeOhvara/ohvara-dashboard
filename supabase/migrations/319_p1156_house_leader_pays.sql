-- Migration 319: our own team's Team Leader gets the agency owner's team page, with no team fee (Prompt 1156, Brayden Dec 11)
--
-- In plain words:
--   * Nate is Saint Imperial's Team Leader (our own team, agent_teams.kind 'house'). His account works like an agency
--     owner's once they've paid: invite agents, see their stats, and pay for things for one agent or the whole team
--     (Dialer, Fresh leads monthly/setup/spend, Servicing, uploaded-lead appointments). Never a $299 team fee.
--   * What he pays for is priced at our team prices ($79 Dialer, $499 Fresh leads, $399 Servicing, $10 per appointment,
--     setup waived: agent_team_settings + dialer_settings.team_cents) and goes on his own card, same charge engine as an
--     agency owner (lead_spend_charges payer_id + team_id). He needs a card on file to turn one on.
--   * Our team has no team month and is never past due: a declined charge tells him (push + email, like an agency owner)
--     and gives his agents a heads-up, but the team stays on. Turning a paid-for item off ends it today; a team-paid
--     Dialer still runs to the end of each agent's month. Taking the Team Leader off ends everything he pays for.
--   * He can take an agent off his team (they go to public prices from their next bill), like an agency owner.
--   * The 309 functions below are exact copies with only those changes (kind 'agency' → 'agency' or 'house').
--
-- NOT APPLIED until Brayden says yes. Tests: supabase/tests/p1156_house_leader_pays.sql (PGlite).

begin;

-- 1. Who covers what: an agency, or our own team ------------------------------------------------------------------------
create or replace function public.agency_covers(p_agent uuid, p_product text) returns uuid
language sql stable security definer set search_path = public as $$
  select t.id from agent_team_members m
    join agent_teams t on t.id = m.team_id and t.active and t.kind in ('agency', 'house') and t.leader_id <> p_agent
   where m.agent_id = p_agent
     and exists (select 1 from agency_sponsorships s where s.team_id = t.id and s.product = p_product and s.status in ('active', 'ending')
                    and (s.agent_id is null or s.agent_id = p_agent))
$$;
revoke all on function public.agency_covers(uuid, text) from public, anon, authenticated;

-- 2. Every charge: a covered one goes on the payer's card (309, our team too) ---------------------------------------------

create or replace function public.lead_spend_charge_zz_team_pays() returns trigger
language plpgsql security definer set search_path = public as $$
declare tid uuid; owner uuid; covered int := 0; lead_part int := 0; svc_part int := 0; c_setup boolean; c_lead boolean; c_svc boolean;
        c_spend boolean; has_leads boolean; nm text; words text[] := '{}';
begin
  if new.kind in ('agency_month', 'agency_sponsor') or new.team_id is not null or new.agent_id is null then return new; end if;
  if not exists (select 1 from agent_team_members m join agent_teams t on t.id = m.team_id and t.kind in ('agency', 'house') and t.active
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

-- 3. Results, turning things on and off, joining and leaving, and the owner's page: our team too (309 copies) --------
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
      case when t.kind = 'house' then 'Your Team Leader''s card didn''t go through for something the team pays for you. Nothing changes for you yet.'
           else 'Your team owner''s card didn''t go through for something the team pays for you. Nothing changes for you yet; '
        || 'they have until ' || coalesce(to_char(t.grace_until at time zone 'America/Chicago', 'Mon FMDD'), 'soon') || ' to fix it.' end,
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

create or replace function public.agency_sponsor_set(p_product text, p_agent uuid default null, p_on boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t agent_teams; s agency_sponsorships; m record; n int := 0; word text := agency_product_words(p_product);
        ends date;
begin
  -- P1156: an agency owner, or the Team Leader of our own team (no team fee; things he pays for go on his card).
  select * into t from agent_teams where leader_id = me and kind in ('agency', 'house') and active
   order by (kind = 'agency') desc, created_at limit 1 for update;
  if t.id is null then raise exception 'Team owners only' using errcode = '42501'; end if;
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
    if t.kind = 'house' and (select card_on_file_at from agent_billing_plans where agent_id = me) is null then
      raise exception 'Add a card in Billing first' using errcode = 'P0001', hint = 'no_card';
    end if;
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
  ends := case when t.kind = 'house' then billing_today() else coalesce(t.period_end, billing_today()) end;
  update agency_sponsorships set status = 'ending', ends_on = ends where id = s.id;
  insert into agent_team_log (team_id, agent_id, what, by_id, detail) values (t.id, p_agent, 'pays_off', me, jsonb_build_object('product', p_product, 'ends', ends));
  for m in select x.agent_id from agent_team_members x where x.team_id = t.id and x.agent_id <> me and (p_agent is null or x.agent_id = p_agent) loop
    perform notify(m.agent_id, 'agency_notice', t.name || ' stops paying for ' || word || ' on ' || to_char(ends, 'Mon FMDD'),
      case when t.kind = 'house' then 'After that it''s on your own bill at our team prices. Keep it, or turn it off in Billing.'
           else 'After that it''s on your own bill at agency prices. Keep it, or turn it off in Billing before then.' end,
      '/agent/billing', false, 'agency_pays_off:' || s.id || ':' || m.agent_id, '{}'::jsonb);
  end loop;
  return jsonb_build_object('ok', true, 'ends', ends);
end; $$;
revoke all on function public.agency_sponsor_set(text, uuid, boolean) from public, anon;
grant execute on function public.agency_sponsor_set(text, uuid, boolean) to authenticated;

create or replace function public.agency_member_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare t agent_teams; old_t agent_teams; items text;
begin
  -- Joined (or moved to) an agency: what the team pays for, and the team Dialer straight away.
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or old.team_id is distinct from new.team_id) then
    select * into t from agent_teams where id = new.team_id;
    if t.kind in ('agency', 'house') and t.active and t.leader_id <> new.agent_id then
      if exists (select 1 from agency_sponsorships where team_id = t.id and product = 'dialer' and agent_id is null and status in ('active', 'ending')) then
        perform dialer_start_for(new.agent_id);
      end if;
      select string_agg(distinct agency_product_words(product), ', ') into items from agency_sponsorships
       where team_id = t.id and agent_id is null and status in ('active', 'ending');
      if items is not null then
        perform notify(new.agent_id, 'agency_notice', t.name || ' pays for ' || items, case when t.kind = 'house' then 'Your Team Leader covers these for everyone on the team.' else 'Your team owner covers these for everyone on the team.' end,
          '/agent/billing', false, 'agency_join_pays:' || t.id || ':' || new.agent_id || ':' || now()::date, '{}'::jsonb);
      end if;
    end if;
  end if;
  -- Left (or moved off) an agency: a team-paid Dialer runs to the end of their month. Their own sponsorships end.
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.team_id is distinct from new.team_id) then
    select * into old_t from agent_teams where id = old.team_id;
    if old_t.kind in ('agency', 'house') then
      update agency_sponsorships set status = 'ended', ended_at = now() where team_id = old_t.id and agent_id = old.agent_id and status <> 'ended';
      if exists (select 1 from agency_sponsorships where team_id = old_t.id and product = 'dialer'
                   and (agent_id is null or agent_id = old.agent_id) and (status <> 'ended' or ended_at > now() - interval '1 minute')) then
        perform dialer_team_stop(old.agent_id, old_t.name);
      end if;
    end if;
  end if;
  return null;
end; $$;

create or replace function public.agency_bill_lines(p_team uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a agency_settings; t agent_teams; s agency_sponsorships; lines jsonb := '[]'::jsonb; total int := 0; n int; unit int; amt int;
        who jsonb; used int; book jsonb; hs agent_team_settings;
begin
  select * into a from agency_settings where id;
  select * into t from agent_teams where id = p_team;
  book := agency_team_book(price_book(billing_today()));
  -- P1156: our own team's Team Leader pays our team prices (no team fee).
  if t.kind = 'house' then
    select * into hs from agent_team_settings where id;
    a.dialer_cents := (select team_cents from dialer_settings where id);
    a.leads_monthly_cents := hs.leads_monthly_cents; a.servicing_cents := hs.servicing_cents;
    a.delivered_cents := hs.delivered_cents; a.setup_fee_cents := hs.setup_fee_cents;
    a.servicing_base_clients := coalesce(hs.servicing_cap_clients, 1000000); a.servicing_step_cents := hs.servicing_step_cents;
    a.plan_cents := 0;
    book := agent_team_book(price_book(billing_today()));
  end if;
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

create or replace function public.my_agency() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); t agent_teams; a agency_settings; hs agent_team_settings;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into t from agent_teams where leader_id = me and kind = 'agency'
   order by (status in ('active', 'past_due', 'canceling', 'pending')) desc, created_at desc limit 1;
  -- P1156: no agency → the house team this agent leads (our team's Team Leader gets the same page, no team fee).
  if t.id is null then
    select * into t from agent_teams where leader_id = me and kind = 'house' and active order by created_at limit 1;
  end if;
  select * into a from agency_settings where id;
  -- P1156: our own team's Team Leader pays our team prices (no team fee).
  if t.kind = 'house' then
    select * into hs from agent_team_settings where id;
    a.dialer_cents := (select team_cents from dialer_settings where id);
    a.leads_monthly_cents := hs.leads_monthly_cents; a.servicing_cents := hs.servicing_cents;
    a.delivered_cents := hs.delivered_cents; a.setup_fee_cents := hs.setup_fee_cents;
    a.servicing_base_clients := coalesce(hs.servicing_cap_clients, 1000000); a.servicing_step_cents := hs.servicing_step_cents;
    a.plan_cents := 0;
  end if;
  if t.id is null then
    return jsonb_build_object('team', null, 'prices', to_jsonb(a) - 'id' - 'updated_at',
      'card', (select card_label from agent_billing_plans where agent_id = me));
  end if;
  return jsonb_build_object(
    'team', jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind, 'status', t.status, 'npn', t.npn, 'size', t.size_hint,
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

-- 4. A decline on our team: told, never past due (agent_teams_house_on keeps a house team 'active') ----------------------
create or replace function public.agency_past_due(p_team uuid, p_cents int, p_what text) returns void
language plpgsql security definer set search_path = public as $$
declare t agent_teams; g int;
begin
  select grace_days into g from agency_settings where id;
  select * into t from agent_teams where id = p_team for update;
  if t.id is null then return; end if;
  if t.kind = 'house' then
    perform notify(t.leader_id, 'billing_charge_failed', 'Your card didn''t go through',
      p_what || ' ($' || to_char(p_cents / 100.0, 'FM999,990.00') || ') was declined. Update your card in Billing so your team stays covered.',
      '/agent/billing', true, 'agency_declined:' || p_team || ':' || now()::date || ':' || md5(p_what), '{}'::jsonb);
    return;
  end if;
  if t.status in ('active', 'canceling') then
    update agent_teams set status = case when t.status = 'canceling' then 'canceling' else 'past_due' end,
           grace_until = coalesce(grace_until, now() + make_interval(days => g)) where id = p_team returning * into t;
  end if;
  perform notify(t.leader_id, 'billing_charge_failed', 'Your card didn''t go through',
    p_what || ' ($' || to_char(p_cents / 100.0, 'FM999,990.00') || ') was declined. Update your card by '
      || to_char(coalesce(t.grace_until, now()) at time zone 'America/Chicago', 'Mon FMDD') || ' to keep your team on.',
    '/agent/billing', true, 'agency_declined:' || p_team || ':' || now()::date || ':' || md5(p_what), '{}'::jsonb);
end; $$;
revoke all on function public.agency_past_due(uuid, int, text) from public, anon, authenticated;

-- 5. Our Team Leader taken off: everything he paid for ends (a team-paid Dialer runs to the end of each agent's month) --
create or replace function public.agent_team_house_off() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'house' and old.active and not new.active then perform agency_sponsors_end(new.id, 'leader_off'); end if;
  return null;
end; $$;
revoke all on function public.agent_team_house_off() from public, anon, authenticated;
drop trigger if exists agent_team_house_off on public.agent_teams;
create trigger agent_team_house_off after update of active on public.agent_teams
  for each row execute function public.agent_team_house_off();

-- 6. Take an agent off the team: agency owners and our Team Leader ----------------------------------------------------
create or replace function public.team_remove_member(p_agent uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := agent_team_led_by(me);
begin
  if tid is null or (select kind from agent_teams where id = tid) not in ('agency', 'house') then
    raise exception 'Team owners only' using errcode = '42501';
  end if;
  if p_agent = me then raise exception 'You can''t remove yourself' using errcode = 'P0001', hint = 'self'; end if;
  if not exists (select 1 from agent_team_members where agent_id = p_agent and team_id = tid) then
    raise exception 'Not on your team' using errcode = 'P0002';
  end if;
  perform agent_team_put(p_agent, null, 'removed', me);
  return jsonb_build_object('ok', true);
end; $$;
revoke all on function public.team_remove_member(uuid) from public, anon;
grant execute on function public.team_remove_member(uuid) to authenticated;

-- 7. What an agent on our team sees their Team Leader pays for ---------------------------------------------------------
create or replace function public.my_team_pays() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); t agent_teams;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select x.* into t from agent_team_members m join agent_teams x on x.id = m.team_id and x.active and x.kind in ('agency', 'house') where m.agent_id = me;
  if t.id is null or t.leader_id = me then return jsonb_build_object('team', null, 'items', '[]'::jsonb); end if;
  -- Our team: the card only shows once the Team Leader pays for something (agency agents always see theirs).
  if t.kind = 'house' and not exists (select 1 from agency_sponsorships s where s.team_id = t.id and s.status <> 'ended' and (s.agent_id is null or s.agent_id = me)) then
    return jsonb_build_object('team', null, 'items', '[]'::jsonb);
  end if;
  return jsonb_build_object('team', t.name, 'kind', t.kind, 'team_status', t.status, 'team_ends', case when t.status = 'canceling' then t.period_end end,
    'items', coalesce((select jsonb_agg(distinct jsonb_build_object('product', s.product, 'ends_on', s.ends_on))
                         from agency_sponsorships s where s.team_id = t.id and s.status <> 'ended' and (s.agent_id is null or s.agent_id = me)), '[]'::jsonb));
end; $$;
revoke all on function public.my_team_pays() from public, anon;
grant execute on function public.my_team_pays() to authenticated;

commit;
