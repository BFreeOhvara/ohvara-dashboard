-- P1011 (Brayden, Dec 14): Servicing stays "Coming soon" until Brayden opens it — there are no VAs to do the work yet.
-- Same pattern as Fresh leads (325). Team Leaders and agency owners can't pay for Servicing while it's closed either.
--   app_settings.servicing_open (off)   the one switch. Admin › Ads shows it, next to "Fresh leads open to agents".
--   servicing_open()                    anyone may read it (the sign-up page asks before sign-in finishes).
--   admin_servicing_open(p_on)          admins only.
--   lead_spend_charges guard            while it's off, no new Servicing purchase can be started: a sign-up charge or a
--                                       Billing › Add a product charge (billing_signup_start / billing_product_add,
--                                       through lead-spend) that adds Servicing is refused, whatever the page shows.
--   agency_sponsorships guard           while it's off, a Team Leader / agency owner can't start paying for Servicing
--                                       (agency_sponsor_set) for the team or one agent.
-- Agents who already have Servicing keep it: their monthly bill (plan_month), extra clients and removals aren't
-- touched, a charge row that already had Servicing is left alone, and a team already paying for it keeps paying
-- (and can undo a stop). Admin's own tools (Admin › Add a client etc.) are not gated.
-- PROPOSED number 333; NOT APPLIED until Brayden says yes. Safe to run twice.

alter table public.app_settings add column if not exists servicing_open boolean not null default false;
comment on column public.app_settings.servicing_open is
  'P1011: off = Servicing shows Coming soon everywhere, can''t be bought or paid for by a team. Brayden opens it once VAs are ready.';

create or replace function public.servicing_open()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select servicing_open from app_settings limit 1), false)
$$;
revoke all on function public.servicing_open() from public;
grant execute on function public.servicing_open() to anon, authenticated, service_role;

create or replace function public.admin_servicing_open(p_on boolean)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  update app_settings set servicing_open = coalesce(p_on, false), updated_at = now();
  return servicing_open();
end;
$$;
revoke all on function public.admin_servicing_open(boolean) from public, anon;
grant execute on function public.admin_servicing_open(boolean) to authenticated;

-- Guard 1: charges. Sign-up writes its products in a second step (insert, then update products), so both are checked;
-- a Servicing-only sign-up is inserted with tier_to = 'servicing' before its products are written, so that's caught on
-- insert too. A row that already had Servicing is left alone (its paid/failed result updates don't touch products).
create or replace function public.servicing_charge_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('signup', 'product_add')
     and (('servicing' = any(coalesce(new.products, '{}'::text[]))
           and (tg_op = 'INSERT' or not ('servicing' = any(coalesce(old.products, '{}'::text[])))))
          or (tg_op = 'INSERT' and new.kind = 'signup' and new.tier_to = 'servicing'))
     and not servicing_open() then
    raise exception 'Servicing is coming soon. Nothing was charged.' using errcode = 'P0001', hint = 'servicing_soon';
  end if;
  return new;
end;
$$;
revoke all on function public.servicing_charge_guard() from public, anon, authenticated;

drop trigger if exists servicing_charge_guard on public.lead_spend_charges;
create trigger servicing_charge_guard before insert or update of products on public.lead_spend_charges
  for each row execute function public.servicing_charge_guard();

-- Guard 2: a team paying for Servicing. A new sponsorship row is refused while it's off; turning a stop back on
-- ('ending' → 'active', the team already paid for it) is allowed.
create or replace function public.servicing_sponsor_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.product = 'servicing' and new.status = 'active' and tg_op = 'INSERT' and not servicing_open() then
    raise exception 'Servicing is coming soon. Your team can pay for it once it opens.' using errcode = 'P0001', hint = 'servicing_soon';
  end if;
  return new;
end;
$$;
revoke all on function public.servicing_sponsor_guard() from public, anon, authenticated;

drop trigger if exists servicing_sponsor_guard on public.agency_sponsorships;
create trigger servicing_sponsor_guard before insert on public.agency_sponsorships
  for each row execute function public.servicing_sponsor_guard();

-- ── Mark Sold works for every agent, Servicing or not (Brayden, Dec 14) ─────────────────────────────────────────────
-- "Mark Sold must work for every agent without Servicing: when they mark a lead Sold, it asks for the AP, they type it,
-- done." The Sold sheet (P1169, lead_mark_sold) never needed Servicing, but P1107's lock refused a lead from the
-- agent's own list that they reached on the Dialer (or by calling it themselves) and that hadn't texted back: the lead
-- sits at 'contacting', so it read as "Our team is still working this lead". A person on the agent's own list who
-- texted back (hot) or whom the agent has spoken to is the agent's to mark. Everything else is unchanged: final results
-- stay final, no-shows and booked appointments keep their timing locks, a lead not reached yet stays the team's.
-- Body copied from live (303_p1126_agent_final, unchanged since) with the one condition widened.
create or replace function public.lead_result_block(p_lead uuid)
 returns text language plpgsql stable security definer set search_path to 'public' as $function$
declare
  v_lead record;
  v_ns   timestamptz;
  v_bk   timestamptz;
  v_appt timestamptz;
begin
  select inbound_stage, outcome, inbound_product, transfer_status into v_lead from leads where id = p_lead;
  if not found then return 'team'; end if;
  if v_lead.outcome in ('sold', 'not_interested') or v_lead.inbound_stage in ('sold', 'lost') then return 'final'; end if;
  if v_lead.outcome = 'follow_up' or v_lead.inbound_stage = 'follow_up' then return null; end if;
  -- P1126: a hot lead from the agent's own list. P1011: or one they've spoken to (Dialer or their own call).
  if exists (select 1 from reactivation_contacts rc
              where rc.lead_id = p_lead and (rc.status = 'hot' or rc.reached or rc.spoken_at is not null)) then return null; end if;
  select max(coalesce(e.created_at, e.at)) into v_ns from inbound_events e
   where e.lead_id = p_lead and e.kind = 'no_show' and e.state <> 'skipped';
  select max(coalesce(e.created_at, e.at)) into v_bk from inbound_events e
   where e.lead_id = p_lead and e.kind = 'booked' and e.state <> 'skipped';
  if v_ns is not null and (v_bk is null or v_ns > v_bk) then return 'no_show'; end if;
  if v_lead.inbound_stage = 'met' then return null; end if;
  if v_lead.inbound_product = 'live_call' and v_lead.transfer_status in ('requested', 'connected') then return null; end if;
  v_appt := public.lead_appt_at(p_lead);
  if v_appt is not null then return case when v_appt <= now() then null else 'too_early' end; end if;
  if v_lead.inbound_stage = 'booked' then return 'no_time'; end if;
  return 'team';
end;
$function$;
revoke all on function public.lead_result_block(uuid) from public, anon, authenticated;
