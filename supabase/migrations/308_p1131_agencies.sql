-- Migration 308: agency owners (Prompt 1131, Brayden Dec 6-7)
--
-- In plain words:
--   * Any agent can Start a team: team name, NPN, about how many agents, then the Agency plan ($299 a month). No
--     approval: once the first $299 is paid the account is an Agency Owner. Admin can pause or remove any agency.
--   * An agency is a P1120 team (agent_teams) with kind = 'agency'. The owner is its leader, so every Team Leader tool
--     (invites by email or text, join requests, stats, Listen / Whisper / Join, team numbers, Dialer stats) works for him
--     unchanged. Our own team stays kind = 'house' with its own prices.
--   * Agency prices, for the owner AND his agents (agency_settings, admin edits them):
--       uploaded leads $12 per appointment / hot lead · Fresh leads $599 a month + $149 setup (+10% of spend, as everyone)
--       Servicing $449 to 100 clients, +$299 per extra 100 · Dialer $89 a month.
--     billing_book_for / reactivation_settings_for / dialer_price_for lay them over the book for agency members, so every
--     bill, quote and sign-up reads them. Monthly prices switch at each agent's next bill (as P1120).
--   * The $299 is billed on the owner's card through the same charge engine (lead_spend_charges kind 'agency_month').
--     A declined card: push + email + the in-portal banner to the owner (no text), 3 days' grace (book grace_days), then
--     the agency lapses like a cancel. Cancel = at the end of the month already paid.
--   * Endings: an agency that ends (cancelled, unpaid, removed by admin) turns its team off: agents go to public prices
--     at their next bill (told ahead), sponsorships end (309), the owner's team tools lock. Members and data stay, so the
--     owner can start again and get everyone back.
--   * An agent is on one team at a time. Agents can now leave a team themselves (public prices from the next bill), and
--     an agency owner can remove agents from his roster.
--
-- NOT APPLIED until Brayden says yes.

begin;

-- 1. Agency prices -----------------------------------------------------------------------------------------------------
create table if not exists public.agency_settings (
  id                     boolean primary key default true check (id),
  plan_cents             int not null default 29900 check (plan_cents between 0 and 1000000),
  delivered_cents        int not null default 1200  check (delivered_cents between 0 and 20000),
  leads_monthly_cents    int not null default 59900 check (leads_monthly_cents between 0 and 1000000),
  setup_fee_cents        int not null default 14900 check (setup_fee_cents between 0 and 100000),
  servicing_cents        int not null default 44900 check (servicing_cents between 0 and 1000000),
  servicing_base_clients int not null default 100   check (servicing_base_clients between 1 and 100000),
  servicing_step_cents   int not null default 29900 check (servicing_step_cents between 0 and 1000000),
  dialer_cents           int not null default 8900  check (dialer_cents between 0 and 100000),
  grace_days             int not null default 3     check (grace_days between 0 and 30),
  remind_days            int not null default 3     check (remind_days between 1 and 14),
  updated_at             timestamptz not null default now()
);
insert into public.agency_settings (id) values (true) on conflict do nothing;
alter table public.agency_settings enable row level security;
revoke all on public.agency_settings from public, anon, authenticated;
drop trigger if exists agency_settings_audit on public.agency_settings;
create trigger agency_settings_audit after update on public.agency_settings for each row execute function public.audit_row();

-- 2. Agencies are teams with kind = 'agency' -----------------------------------------------------------------------------
alter table public.agent_teams add column if not exists kind text not null default 'house';
alter table public.agent_teams drop constraint if exists agent_teams_kind_check;
alter table public.agent_teams add constraint agent_teams_kind_check check (kind in ('house', 'agency'));
alter table public.agent_teams add column if not exists npn text check (npn is null or npn ~ '^[0-9]{1,10}$');
alter table public.agent_teams add column if not exists size_hint text check (size_hint is null or size_hint in ('1-5', '6-15', '16-50', '50+'));
-- pending (first $299 not paid yet) · active · past_due (card declined, in grace) · canceling (ends at period_end)
-- · paused (admin) · ended (cancelled or unpaid) · removed (admin). Only active / past_due / canceling are "on".
alter table public.agent_teams add column if not exists status text not null default 'active';
alter table public.agent_teams drop constraint if exists agent_teams_status_check;
alter table public.agent_teams add constraint agent_teams_status_check
  check (status in ('pending', 'active', 'past_due', 'canceling', 'paused', 'ended', 'removed'));
alter table public.agent_teams add column if not exists period_start date;
alter table public.agent_teams add column if not exists period_end date;
alter table public.agent_teams add column if not exists plan_cents int check (plan_cents is null or plan_cents >= 0);
alter table public.agent_teams add column if not exists grace_until timestamptz;
alter table public.agent_teams add column if not exists ended_at timestamptz;
alter table public.agent_teams add column if not exists end_reason text check (end_reason is null or end_reason in ('canceled', 'unpaid', 'removed', 'paused'));
alter table public.agent_teams add column if not exists reminded_for date;   -- the period_end the roster reminder went out for
create index if not exists agent_teams_agency_idx on public.agent_teams (status) where kind = 'agency';
alter table public.agent_teams drop constraint if exists agent_teams_house_on;
alter table public.agent_teams add constraint agent_teams_house_on check (kind = 'agency' or status = 'active');

-- 3. Charges: the Agency plan rides the same engine. 'agency_sponsor' is 309's (things the owner pays for an agent). ---
alter table public.lead_spend_charges drop constraint if exists lead_spend_charges_kind_check;
alter table public.lead_spend_charges add constraint lead_spend_charges_kind_check
  check (kind in ('weekly', 'change', 'va_cost', 'nightly', 'plan_upgrade', 'signup', 'plan_month', 'live_check', 'reactivation',
                  'product_add', 'reactivation_delivery', 'dialer_month', 'dialer_overage', 'agency_month', 'agency_sponsor'));
alter table public.lead_spend_charges add column if not exists team_id uuid references public.agent_teams(id) on delete set null;

-- Owner notices (bill reminders, roster, ending) and agents' heads-ups about what their team pays.
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute) values
  ('agency_notice', array['agent'], 'Your team: billing and changes', true, 'notify', true, true, true, true, 18, false)
on conflict (type) do update set roles = excluded.roles, label = excluded.label, email_default = excluded.email_default,
  email_via = excluded.email_via, in_bell = excluded.in_bell, push = excluded.push, money = excluded.money,
  fires = excluded.fires, sort = excluded.sort, can_mute = excluded.can_mute;

-- 4. Prices -------------------------------------------------------------------------------------------------------------
create or replace function public.agent_team_kind(p_agent uuid) returns text
language sql stable security definer set search_path = public as $$
  select t.kind from agent_team_members m join agent_teams t on t.id = m.team_id and t.active where m.agent_id = p_agent
$$;
revoke all on function public.agent_team_kind(uuid) from public, anon, authenticated;

create or replace function public.agency_team_book(p_book jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s agency_settings; tiers jsonb;
begin
  select * into s from agency_settings where id;
  select coalesce(jsonb_agg(t || jsonb_build_object('monthly_cents', s.leads_monthly_cents)), '[]'::jsonb) into tiers
    from jsonb_array_elements(coalesce(p_book->'tiers', '[]'::jsonb)) t;
  return p_book || jsonb_build_object(
    'tiers', tiers,
    'servicing_only_cents', s.servicing_cents,
    'servicing_base_clients', s.servicing_base_clients,
    'servicing_step_cents', s.servicing_step_cents,
    'setup', coalesce(p_book->'setup', '{}'::jsonb) || jsonb_build_object('fee_cents', s.setup_fee_cents),
    'team', true, 'agency', true);
end; $$;
revoke all on function public.agency_team_book(jsonb) from public, anon, authenticated;

create or replace function public.billing_book_for(p_agent uuid, p_on date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pl agent_billing_plans; d date := coalesce(p_on, billing_today()); b jsonb; k text;
begin
  select * into pl from agent_billing_plans where agent_id = p_agent;
  if pl.founding_version is not null and pl.founding_until > d then
    select bk.book || jsonb_build_object('version', bk.version, 'effective_from', bk.effective_from, 'status', bk.status,
                                         'locked_until', pl.founding_until)
      into b from billing_price_book bk where bk.version = pl.founding_version;
  end if;
  b := coalesce(b, price_book(d));
  k := agent_team_kind(p_agent);
  if k = 'agency' then b := agency_team_book(b);
  elsif k = 'house' then b := agent_team_book(b);
  end if;
  return b;
end; $$;

create or replace function public.reactivation_settings_for(p_agent uuid) returns public.reactivation_settings
language plpgsql stable security definer set search_path = public as $$
declare s reactivation_settings; tp int; k text := case when p_agent is null then null else agent_team_kind(p_agent) end;
begin
  select * into s from reactivation_settings where id;
  if k is not null then
    if k = 'agency' then select delivered_cents into tp from agency_settings where id;
    else select delivered_cents into tp from agent_team_settings where id; end if;
    s.delivered_cents := tp;
    s.intro_cents := least(s.intro_cents, tp);
  end if;
  return s;
end; $$;

create or replace function public.dialer_price_for(p_agent uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('team', agent_team_kind(p_agent) is not null, 'agency', agent_team_kind(p_agent) = 'agency',
           'cents', case agent_team_kind(p_agent) when 'agency' then (select dialer_cents from agency_settings where id)
                                                  when 'house' then s.team_cents else s.public_cents end,
           'included_minutes', s.included_minutes, 'overage_cents_per_hour', s.overage_cents_per_hour)
    from dialer_settings s where s.id
$$;
revoke all on function public.dialer_price_for(uuid) from public, anon, authenticated;

create or replace function public.agency_prices() returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(s) - 'id' - 'updated_at' from agency_settings s where s.id
$$;
revoke all on function public.agency_prices() from public, anon, authenticated;

-- 5. Joining and leaving ------------------------------------------------------------------------------------------------
-- As 298, with words for agency teams (their own prices) and the house words unchanged.
create or replace function public.agent_team_put(p_agent uuid, p_team uuid, p_how text, p_by uuid) returns void
language plpgsql security definer set search_path = public as $$
declare was uuid; tname text; tkind text; nb text;
begin
  select m.team_id into was from agent_team_members m where m.agent_id = p_agent;
  if p_team is null then
    delete from agent_team_members where agent_id = p_agent;
    if was is not null then
      insert into agent_team_log (team_id, agent_id, what, by_id) values (was, p_agent, 'left', p_by);
      nb := to_char((billing_bill_month(p_agent)->>'next')::date, 'Mon FMDD');
      perform notify(p_agent, 'team_joined', 'You''re off the team',
        'Public prices apply from your next bill' || coalesce(' (' || nb || ')', '') || '.', '/agent/billing', false,
        'team_left:' || p_agent || ':' || now()::text, '{}'::jsonb);
    end if;
    return;
  end if;
  if not exists (select 1 from profiles where id = p_agent and role::text = 'agent') then
    raise exception 'Only agents can be on a team' using errcode = '22023';
  end if;
  insert into agent_team_members (agent_id, team_id, how, added_by) values (p_agent, p_team, p_how, p_by)
  on conflict (agent_id) do update set team_id = excluded.team_id, how = excluded.how, added_by = excluded.added_by, joined_at = now();
  update agent_team_requests set status = 'cancelled', decided_at = now() where agent_id = p_agent and status = 'pending' and team_id <> p_team;
  insert into agent_team_log (team_id, agent_id, what, by_id, detail) values (p_team, p_agent, 'joined', p_by, jsonb_build_object('how', p_how));
  if was is distinct from p_team then
    select name, kind into tname, tkind from agent_teams where id = p_team;
    perform notify(p_agent, 'team_joined', 'You''re on ' || coalesce(tname, 'the team'),
      case when tkind = 'agency'
           then 'Agency prices apply: $' || to_char((select delivered_cents from agency_settings where id) / 100.0, 'FM990')
                || ' per appointment now, agency plan prices from your next bill.'
           else 'Team prices apply: $10 per appointment now, team plan prices from your next bill.' end,
      '/agent/billing', false, 'team_joined:' || p_agent || ':' || p_team, '{}'::jsonb);
  end if;
end; $$;
revoke all on function public.agent_team_put(uuid, uuid, text, uuid) from public, anon, authenticated;

-- An agent leaves the team they're on (not the leader of it). Public prices from their next bill.
create or replace function public.team_leave() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; t agent_teams; nb date;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select team_id into tid from agent_team_members where agent_id = me;
  if tid is null then raise exception 'You''re not on a team' using errcode = 'P0001', hint = 'no_team'; end if;
  select * into t from agent_teams where id = tid;
  if t.leader_id = me then raise exception 'You lead this team' using errcode = 'P0001', hint = 'leader'; end if;
  nb := (billing_bill_month(me)->>'next')::date;
  perform agent_team_put(me, null, 'leave', me);
  if t.active then
    perform notify(t.leader_id, 'agency_notice', coalesce((select nullif(btrim(full_name), '') from profiles where id = me), 'An agent') || ' left your team',
      'They''re off your roster now, so they''re no longer on your bill.', '/agent/team', false, 'team_left_owner:' || me || ':' || now()::text, '{}'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'public_from', nb);
end; $$;
revoke all on function public.team_leave() from public, anon;
grant execute on function public.team_leave() to authenticated;

-- An agency owner takes an agent off his roster (house teams: admin only, as before).
create or replace function public.team_remove_member(p_agent uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := agent_team_led_by(me);
begin
  if tid is null or (select kind from agent_teams where id = tid) <> 'agency' then
    raise exception 'Agency owners only' using errcode = '42501';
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

-- A public agent asks to join. No team named = our own team (the "Join the team" button). An agency is found by its
-- owner's email or phone (agency_find): there is no public list of agencies.
create or replace function public.team_request_join(p_team uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := p_team; rid uuid; lead_id uuid; nm text;
begin
  if me is null or not exists (select 1 from profiles where id = me and role::text = 'agent' and coalesce(is_active, true) and not coalesce(is_demo, false)) then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  if agent_team_of(me) is not null then raise exception 'You''re already on a team' using errcode = 'P0001', hint = 'on_team'; end if;
  if agent_team_led_by(me) is not null or exists (select 1 from agent_teams where leader_id = me and kind = 'agency' and status = 'pending') then
    raise exception 'You run your own team' using errcode = 'P0001', hint = 'leader';
  end if;
  if tid is null then select id into tid from agent_teams where active and kind = 'house' order by created_at limit 1; end if;
  select leader_id into lead_id from agent_teams where id = tid and active;
  if lead_id is null then raise exception 'No team to join yet' using errcode = 'P0001', hint = 'no_team'; end if;
  if exists (select 1 from agent_team_requests where agent_id = me and status = 'pending') then
    raise exception 'Your request is already with the team leader' using errcode = 'P0001', hint = 'pending';
  end if;
  insert into agent_team_requests (agent_id, team_id) values (me, tid) returning id into rid;
  select coalesce(nullif(btrim(full_name), ''), 'An agent') into nm from profiles where id = me;
  perform notify(lead_id, 'team_join_request', 'Join request: ' || nm, nm || ' asked to join your team.', '/agent/team?tab=requests',
                 true, 'team_req:' || rid, jsonb_build_object('request_id', rid));
  return jsonb_build_object('ok', true, 'request_id', rid);
end; $$;

-- Find an agency by its owner's email or phone (exact). Returns only the team name and id.
create or replace function public.agency_find(p_contact text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c text := lower(btrim(coalesce(p_contact, ''))); digits text := right(regexp_replace(coalesce(p_contact, ''), '\D', '', 'g'), 10); t agent_teams;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if length(c) < 5 then return null; end if;
  select x.* into t from agent_teams x join profiles p on p.id = x.leader_id
   where x.kind = 'agency' and x.active
     and (lower(p.email) = c or (length(digits) = 10 and right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 10) = digits))
   limit 1;
  if t.id is null then return null; end if;
  return jsonb_build_object('id', t.id, 'name', t.name);
end; $$;
revoke all on function public.agency_find(text) from public, anon;
grant execute on function public.agency_find(text) to authenticated;

-- The agent's own team picture, now with the agency side.
create or replace function public.my_team() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; lid uuid; t agent_teams; req agent_team_requests; s agent_team_settings; a agency_settings;
        teams jsonb; own agent_teams; rt agent_teams;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  tid := agent_team_of(me); lid := agent_team_led_by(me);
  select * into s from agent_team_settings where id;
  select * into a from agency_settings where id;
  if tid is not null then select * into t from agent_teams where id = tid; end if;
  select * into req from agent_team_requests where agent_id = me and status = 'pending';
  if req.id is not null then select * into rt from agent_teams where id = req.team_id; end if;
  -- The agency this agent owns, in any state (pending, past due, ended...), for Start a team / team billing.
  select * into own from agent_teams where leader_id = me and kind = 'agency' order by (status in ('active', 'past_due', 'canceling', 'pending')) desc, created_at desc limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name,
           'leader', split_part(coalesce(nullif(btrim(p.full_name), ''), 'Team leader'), ' ', 1)) order by x.created_at), '[]'::jsonb)
    into teams from agent_teams x join profiles p on p.id = x.leader_id where x.active and x.kind = 'house';
  return jsonb_build_object(
    'team', case when t.id is null then null else jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind,
             'leader', (select split_part(coalesce(nullif(btrim(full_name), ''), 'Team leader'), ' ', 1) from profiles where id = t.leader_id)) end,
    'leader', lid is not null, 'led_team', lid,
    'request', case when req.id is null then null else jsonb_build_object('id', req.id, 'team_id', req.team_id, 'team', rt.name, 'at', req.created_at) end,
    'teams', teams,
    'prices', case when t.kind = 'agency'
      then jsonb_build_object('delivered_cents', a.delivered_cents, 'leads_monthly_cents', a.leads_monthly_cents,
                              'setup_fee_cents', a.setup_fee_cents, 'servicing_cents', a.servicing_cents,
                              'servicing_cap_clients', a.servicing_base_clients, 'servicing_step_cents', a.servicing_step_cents,
                              'dialer_cents', a.dialer_cents, 'agency', true)
      else jsonb_build_object('delivered_cents', s.delivered_cents, 'leads_monthly_cents', s.leads_monthly_cents,
                              'setup_fee_cents', s.setup_fee_cents, 'servicing_cents', s.servicing_cents,
                              'servicing_cap_clients', s.servicing_cap_clients,
                              'dialer_cents', (select team_cents from dialer_settings where id)) end,
    'agency_prices', jsonb_build_object('plan_cents', a.plan_cents, 'delivered_cents', a.delivered_cents,
                              'leads_monthly_cents', a.leads_monthly_cents, 'setup_fee_cents', a.setup_fee_cents,
                              'servicing_cents', a.servicing_cents, 'servicing_cap_clients', a.servicing_base_clients,
                              'servicing_step_cents', a.servicing_step_cents, 'dialer_cents', a.dialer_cents),
    'own_agency', case when own.id is null then null else jsonb_build_object('id', own.id, 'name', own.name, 'status', own.status,
             'period_end', own.period_end, 'grace_until', own.grace_until) end,
    'routing', s.call_routing_on);
end; $$;

-- 6. The Agency plan ----------------------------------------------------------------------------------------------------
create or replace function public.agency_is_on(p_status text) returns boolean
language sql immutable set search_path = public as $$ select p_status in ('active', 'past_due', 'canceling') $$;

-- Start a team: makes the agency (pending) and its first $299 charge. Paid → Agency Owner at once (agency_charge_result).
create or replace function public.agency_start(p_name text, p_npn text, p_size text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); pr profiles; t agent_teams; nm text := btrim(coalesce(p_name, '')); v_npn text := regexp_replace(coalesce(p_npn, ''), '\D', '', 'g');
        a agency_settings; d date := billing_today(); e date; ch uuid;
begin
  select * into pr from profiles where id = me;
  if me is null or pr.role::text is distinct from 'agent' or not coalesce(pr.is_active, true) then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  if char_length(nm) not between 2 and 60 then raise exception 'Give your team a name (2 to 60 characters)' using errcode = '22023', hint = 'name'; end if;
  if v_npn !~ '^[0-9]{1,10}$' then raise exception 'Enter your NPN (numbers only)' using errcode = '22023', hint = 'npn'; end if;
  if p_size is null or p_size not in ('1-5', '6-15', '16-50', '50+') then raise exception 'Pick about how many agents' using errcode = '22023', hint = 'size'; end if;
  if agent_team_led_by(me) is not null then raise exception 'You already lead a team' using errcode = 'P0001', hint = 'leader'; end if;
  if agent_team_of(me) is not null then
    raise exception 'Leave your current team first' using errcode = 'P0001', hint = 'on_team';
  end if;
  if (select card_on_file_at from agent_billing_plans where agent_id = me) is null and not reactivation_card_ok(me) then
    raise exception 'Add a card in Billing first' using errcode = 'P0001', hint = 'no_card';
  end if;
  select * into a from agency_settings where id;
  -- One agency per owner: a pending one is re-used (name, NPN and size updated, the same charge retried); an ended one
  -- starts again with its members.
  select * into t from agent_teams where leader_id = me and kind = 'agency' order by created_at desc limit 1 for update;
  if t.id is not null and agency_is_on(t.status) then raise exception 'Your team is already on' using errcode = 'P0001', hint = 'on'; end if;
  if t.id is not null and t.status = 'removed' then raise exception 'Ohvara turned off your team. Contact support.' using errcode = 'P0001', hint = 'removed'; end if;
  if t.id is not null and t.status = 'paused' then raise exception 'Ohvara paused your team. Contact support.' using errcode = 'P0001', hint = 'paused'; end if;
  e := (d + interval '1 month')::date;
  if t.id is null then
    insert into agent_teams (name, leader_id, created_by, kind, npn, size_hint, status, active, plan_cents)
    values (nm, me, me, 'agency', v_npn, p_size, 'pending', false, a.plan_cents) returning * into t;
  else
    update agent_teams set name = nm, npn = v_npn, size_hint = p_size, status = 'pending', active = false, plan_cents = a.plan_cents,
           ended_at = null, end_reason = null, grace_until = null
     where id = t.id returning * into t;
  end if;
  insert into agent_team_log (team_id, agent_id, what, by_id, detail) values (t.id, me, 'agency_start', me, jsonb_build_object('size', p_size));
  -- A charge already waiting (a retry) is re-queued rather than doubled.
  select id into ch from lead_spend_charges where team_id = t.id and kind = 'agency_month' and status in ('due', 'processing', 'failed')
   order by created_at desc limit 1;
  if ch is not null then
    update lead_spend_charges set status = 'due', updated_at = now() where id = ch and status = 'failed';
  elsif a.plan_cents > 0 then
    insert into lead_spend_charges (agent_id, team_id, week_start, kind, amount_cents, key, note, bill_from, bill_to)
    values (me, t.id, billing_week_of(d), 'agency_month', a.plan_cents, 'agency_month:' || t.id || ':' || d || ':' || extract(epoch from now())::bigint,
            left('Ohvara Agency plan, ' || nm || ', ' || to_char(d, 'Mon FMDD') || ' to ' || to_char(e, 'Mon FMDD'), 300), d, e)
    returning id into ch;
  else
    perform agency_turn_on(t.id, d, e);
    return jsonb_build_object('team_id', t.id, 'status', 'active');
  end if;
  begin
    perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', me));
  exception when others then null;   -- the 15-minute run picks it up
  end;
  return jsonb_build_object('team_id', t.id, 'status', 'pending', 'charge_id', ch, 'price_cents', a.plan_cents);
end; $$;
revoke all on function public.agency_start(text, text, text) from public, anon;
grant execute on function public.agency_start(text, text, text) to authenticated;

-- Turn an agency on (first payment, an admin resume): the owner leads it and is on it; members come back at agency prices.
create or replace function public.agency_turn_on(p_team uuid, p_from date, p_to date) returns void
language plpgsql security definer set search_path = public as $$
declare t agent_teams; was text; m record;
begin
  select * into t from agent_teams where id = p_team for update;
  was := t.status;
  -- An owner who leads nothing else; the unique index allows one active team per leader.
  update agent_teams set active = false where leader_id = t.leader_id and active and id <> p_team and kind = 'house';
  update agent_teams set status = 'active', active = true, period_start = p_from, period_end = p_to, grace_until = null,
         ended_at = null, end_reason = null where id = p_team;
  perform agent_team_put(t.leader_id, p_team, 'leader', t.leader_id);
  insert into agent_team_log (team_id, agent_id, what, by_id, detail) values (p_team, t.leader_id, 'agency_on', auth.uid(), jsonb_build_object('was', was));
  if was = 'pending' then
    perform notify(t.leader_id, 'agency_notice', 'You''re an Agency Owner',
      t.name || ' is live. Invite your agents from the Team page: they get agency prices as soon as they join.',
      '/agent/team?tab=invite', false, 'agency_on:' || p_team || ':' || p_from, '{}'::jsonb);
  else
    for m in select agent_id from agent_team_members where team_id = p_team and agent_id <> t.leader_id loop
      perform notify(m.agent_id, 'agency_notice', t.name || ' is back on', 'Agency prices apply again from your next bill.',
        '/agent/billing', false, 'agency_back:' || p_team || ':' || m.agent_id || ':' || p_from, '{}'::jsonb);
    end loop;
  end if;
end; $$;
revoke all on function public.agency_turn_on(uuid, date, date) from public, anon, authenticated;

-- Sponsorships end with the agency; 309 fills this in.
create or replace function public.agency_sponsors_end(p_team uuid, p_why text) returns int
language plpgsql security definer set search_path = public as $$ begin return 0; end; $$;
revoke all on function public.agency_sponsors_end(uuid, text) from public, anon, authenticated;

-- An agency ends (cancelled at period end, unpaid after grace, removed or paused by admin): the team turns off.
-- Members stay on the roster (data stays); with the team off they pay public prices from their next bill.
create or replace function public.agency_end(p_team uuid, p_reason text, p_by uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare t agent_teams; m record; why text;
begin
  select * into t from agent_teams where id = p_team for update;
  if t.id is null or t.kind <> 'agency' then return; end if;
  update agent_teams set active = false, ended_at = now(), end_reason = p_reason, grace_until = null,
         status = case p_reason when 'removed' then 'removed' when 'paused' then 'paused' else 'ended' end
   where id = p_team;
  update agent_team_requests set status = 'cancelled', decided_at = now() where team_id = p_team and status = 'pending';
  update lead_spend_charges set status = 'cancelled', updated_at = now(),
         note = left(coalesce(note, '') || ' · team ended, not charged', 300)
   where team_id = p_team and kind = 'agency_month' and status in ('due', 'failed');
  perform agency_sponsors_end(p_team, p_reason);
  insert into agent_team_log (team_id, agent_id, what, by_id, detail) values (p_team, t.leader_id, 'agency_off', p_by, jsonb_build_object('reason', p_reason));
  why := case p_reason when 'canceled' then 'was cancelled' when 'unpaid' then 'wasn''t paid' when 'removed' then 'was turned off by Ohvara'
              else 'is paused by Ohvara' end;
  perform notify(t.leader_id, 'agency_notice', t.name || ' is off',
    'Your Agency plan ' || why || '. Your team tools are locked and your agents pay public prices from their next bill. '
      || case when p_reason in ('canceled', 'unpaid') then 'Start your team again any time from Billing.' else 'Contact support.' end,
    '/agent/billing', p_reason = 'unpaid', 'agency_off:' || p_team || ':' || now()::date, '{}'::jsonb);
  for m in select agent_id from agent_team_members where team_id = p_team and agent_id <> t.leader_id loop
    perform notify(m.agent_id, 'agency_notice', t.name || ' ended',
      'Public prices apply from your next bill (' || coalesce(to_char((billing_bill_month(m.agent_id)->>'next')::date, 'Mon FMDD'), 'soon')
        || '). Anything your team paid for stops; you can keep it in Billing.',
      '/agent/billing', false, 'agency_off_member:' || p_team || ':' || m.agent_id || ':' || now()::date, '{}'::jsonb);
  end loop;
end; $$;
revoke all on function public.agency_end(uuid, text, uuid) from public, anon, authenticated;

-- The owner cancels: the team stays on to the end of the month already paid. Agents are told now (ahead).
create or replace function public.agency_cancel() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t agent_teams; m record;
begin
  select * into t from agent_teams where leader_id = me and kind = 'agency' and status in ('active', 'past_due', 'pending') for update;
  if t.id is null then raise exception 'No team to cancel' using errcode = 'P0001', hint = 'no_team'; end if;
  if t.status = 'pending' then
    update lead_spend_charges set status = 'cancelled', updated_at = now() where team_id = t.id and kind = 'agency_month' and status in ('due', 'failed');
    update agent_teams set status = 'ended', ended_at = now(), end_reason = 'canceled' where id = t.id;
    return jsonb_build_object('status', 'ended');
  end if;
  if t.status = 'past_due' then
    perform agency_end(t.id, 'canceled', me);
    return jsonb_build_object('status', 'ended');
  end if;
  update agent_teams set status = 'canceling' where id = t.id;
  insert into agent_team_log (team_id, agent_id, what, by_id) values (t.id, me, 'agency_cancel', me);
  for m in select agent_id from agent_team_members where team_id = t.id and agent_id <> me loop
    perform notify(m.agent_id, 'agency_notice', t.name || ' ends ' || to_char(t.period_end, 'Mon FMDD'),
      'Your team owner cancelled the team. From then you pay public prices at your next bill, and anything the team paid for stops (you can keep it in Billing).',
      '/agent/billing', false, 'agency_cancel:' || t.id || ':' || m.agent_id || ':' || t.period_end, '{}'::jsonb);
  end loop;
  return jsonb_build_object('status', 'canceling', 'ends', t.period_end);
end; $$;
revoke all on function public.agency_cancel() from public, anon;
grant execute on function public.agency_cancel() to authenticated;

create or replace function public.agency_keep() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t agent_teams; m record;
begin
  select * into t from agent_teams where leader_id = me and kind = 'agency' and status = 'canceling' for update;
  if t.id is null then raise exception 'Nothing to keep' using errcode = 'P0001', hint = 'not_canceling'; end if;
  update agent_teams set status = 'active' where id = t.id;
  insert into agent_team_log (team_id, agent_id, what, by_id) values (t.id, me, 'agency_keep', me);
  for m in select agent_id from agent_team_members where team_id = t.id and agent_id <> me loop
    perform notify(m.agent_id, 'agency_notice', t.name || ' is staying', 'Your team owner kept the team. Nothing changes for you.',
      '/agent/billing', false, 'agency_keep:' || t.id || ':' || m.agent_id || ':' || now()::date, '{}'::jsonb);
  end loop;
  return jsonb_build_object('status', 'active');
end; $$;
revoke all on function public.agency_keep() from public, anon;
grant execute on function public.agency_keep() to authenticated;

-- Retry after a decline (the owner fixed his card): every failed charge his card pays goes again.
create or replace function public.agency_retry() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update lead_spend_charges set status = 'due', updated_at = now()
   where status = 'failed' and ((kind = 'agency_month' and agent_id = me) or (kind <> 'agency_month' and team_id is not null
         and team_id in (select id from agent_teams where leader_id = me and kind = 'agency')));
  get diagnostics n = row_count;
  begin
    perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'run'));
  exception when others then null;
  end;
  return jsonb_build_object('retried', n);
end; $$;
revoke all on function public.agency_retry() from public, anon;
grant execute on function public.agency_retry() to authenticated;

-- Charge results for the Agency plan.
create or replace function public.agency_charge_result(p_id uuid, p_status text, p_pi text, p_failure text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare c lead_spend_charges; t agent_teams; a agency_settings;
begin
  if p_status not in ('paid', 'processing', 'failed') then raise exception 'bad status'; end if;
  select * into c from lead_spend_charges where id = p_id for update;
  if c.status in ('paid', 'cancelled') then return jsonb_build_object('status', c.status, 'duplicate', true); end if;
  update lead_spend_charges set status = p_status, stripe_pi = coalesce(p_pi, stripe_pi), failure = left(p_failure, 300),
         attempts = attempts + case when p_status = 'failed' then 1 else 0 end, updated_at = now()
   where id = p_id;
  select * into t from agent_teams where id = c.team_id for update;
  select * into a from agency_settings where id;
  if p_status = 'paid' then
    if t.status in ('pending', 'ended') then
      perform agency_turn_on(t.id, c.bill_from, c.bill_to);
    elsif t.status = 'past_due' and not exists (select 1 from lead_spend_charges x where x.team_id = t.id and x.status = 'failed' and x.id <> c.id) then
      update agent_teams set status = 'active', grace_until = null where id = t.id;
    end if;
    perform billing_log(c.agent_id, 'charge_paid', null, jsonb_build_object('kind', c.kind, 'cents', c.amount_cents, 'team_id', c.team_id), null);
  elsif p_status = 'failed' then
    perform billing_log(c.agent_id, 'charge_failed', null, jsonb_build_object('kind', c.kind, 'cents', c.amount_cents, 'failure', p_failure), null);
    if t.status = 'pending' then
      perform notify(c.agent_id, 'billing_charge_failed', 'Your card didn''t go through',
        'Your Agency plan payment of $' || to_char(c.amount_cents / 100.0, 'FM999,990.00') || ' was declined, so your team isn''t on yet. Update your card and try again.',
        '/agent/billing', true, 'agency_start_failed:' || c.id || ':' || (c.attempts + 1), '{}'::jsonb);
    else
      perform agency_past_due(t.id, c.amount_cents, 'Agency plan');
    end if;
  end if;
  return jsonb_build_object('status', p_status);
end; $$;
revoke all on function public.agency_charge_result(uuid, text, text, text) from public, anon, authenticated;

-- A decline on anything the owner's card pays: past due with grace, the owner told by push + email (the portal banner
-- reads the status), agents on paid-for items get a heads-up (309).
create or replace function public.agency_past_due(p_team uuid, p_cents int, p_what text) returns void
language plpgsql security definer set search_path = public as $$
declare t agent_teams; g int;
begin
  select grace_days into g from agency_settings where id;
  select * into t from agent_teams where id = p_team for update;
  if t.id is null then return; end if;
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

-- Route results: the two agency kinds here, everything else as 307.
create or replace function public.lead_spend_charge_result(p_id uuid, p_status text, p_pi text default null, p_failure text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c lead_spend_charges;
begin
  select * into c from lead_spend_charges where id = p_id;
  if not found then raise exception 'no such charge'; end if;
  if c.kind = 'agency_month' then return agency_charge_result(p_id, p_status, p_pi, p_failure); end if;
  if c.kind = 'agency_sponsor' or (c.team_id is not null and c.kind <> 'agency_month') then
    return agency_sponsor_result(p_id, p_status, p_pi, p_failure);
  end if;
  if c.kind in ('dialer_month', 'dialer_overage') then return dialer_charge_result(p_id, p_status, p_pi, p_failure); end if;
  if c.kind <> 'reactivation_delivery' then return lead_spend_charge_result_p955(p_id, p_status, p_pi, p_failure); end if;
  if p_status not in ('paid', 'processing', 'failed') then raise exception 'bad status'; end if;
  select * into c from lead_spend_charges where id = p_id for update;
  if c.status in ('paid', 'cancelled') then return jsonb_build_object('status', c.status, 'duplicate', true); end if;
  return reactivation_delivery_result(c, p_status, p_pi, p_failure);
end; $$;

-- 309 replaces this (charges the owner pays for an agent).
create or replace function public.agency_sponsor_result(p_id uuid, p_status text, p_pi text, p_failure text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update lead_spend_charges set status = p_status, stripe_pi = coalesce(p_pi, stripe_pi), failure = left(p_failure, 300), updated_at = now() where id = p_id;
  return jsonb_build_object('status', p_status);
end; $$;
revoke all on function public.agency_sponsor_result(uuid, text, text, text) from public, anon, authenticated;

-- 7. The tick (hourly): renewals, cancels at period end, grace over, the roster reminder before each bill. ------------
create or replace function public.agency_tick() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare d date := billing_today(); a agency_settings; t agent_teams; ne date; renewed int := 0; ended int := 0; reminded int := 0;
        owners uuid[] := '{}'; o uuid; n int; lines jsonb;
begin
  select * into a from agency_settings where id;
  for t in select * from agent_teams where kind = 'agency' and status in ('active', 'past_due', 'canceling') for update loop
    -- Grace over: the team ends as unpaid.
    if t.status in ('past_due', 'canceling') and t.grace_until is not null and t.grace_until < now() then
      perform agency_end(t.id, 'unpaid', null); ended := ended + 1; continue;
    end if;
    -- The roster reminder, remind_days before the bill (once per period).
    if t.status = 'active' and t.period_end - d <= a.remind_days and t.period_end > d and t.reminded_for is distinct from t.period_end then
      select count(*) into n from agent_team_members where team_id = t.id;
      lines := agency_bill_lines(t.id);
      perform notify(t.leader_id, 'agency_notice', 'Your team bill on ' || to_char(t.period_end, 'Mon FMDD'),
        n || case when n = 1 then ' person' else ' people' end || ' on your team. Agency plan $' || to_char(t.plan_cents / 100.0, 'FM999,990')
          || coalesce(' + team items about $' || to_char(nullif((lines->>'monthly_cents')::int, 0) / 100.0, 'FM999,990') || ' a month', '')
          || '. You''re billed for everyone on your team. Remove agents who leave.',
        '/agent/team?tab=billing', false, 'agency_remind:' || t.id || ':' || t.period_end, '{}'::jsonb);
      update agent_teams set reminded_for = t.period_end where id = t.id;
      reminded := reminded + 1;
    end if;
    continue when t.period_end is null or t.period_end > d;
    if t.status = 'canceling' then
      perform agency_end(t.id, 'canceled', null); ended := ended + 1; continue;
    end if;
    -- Renew: next month's $299 (the admin price in effect now), billed on the owner's card.
    ne := (t.period_end + interval '1 month')::date;
    update agent_teams set period_start = t.period_end, period_end = ne, plan_cents = a.plan_cents where id = t.id;
    if a.plan_cents > 0 then
      insert into lead_spend_charges (agent_id, team_id, week_start, kind, amount_cents, key, note, bill_from, bill_to)
      values (t.leader_id, t.id, billing_week_of(d), 'agency_month', a.plan_cents, 'agency_month:' || t.id || ':' || t.period_end,
              left('Ohvara Agency plan, ' || t.name || ', ' || to_char(t.period_end, 'Mon FMDD') || ' to ' || to_char(ne, 'Mon FMDD'), 300),
              t.period_end, ne)
      on conflict (key) do nothing;
      owners := owners || t.leader_id;
    end if;
    renewed := renewed + 1;
  end loop;
  perform agency_sponsors_tick();
  foreach o in array array(select distinct x from unnest(owners) x) loop
    begin
      perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', o));
    exception when others then null;
    end;
  end loop;
  return jsonb_build_object('renewed', renewed, 'ended', ended, 'reminded', reminded);
end; $$;
revoke all on function public.agency_tick() from public, anon, authenticated;
grant execute on function public.agency_tick() to service_role;

-- 309 fills these in.
create or replace function public.agency_bill_lines(p_team uuid) returns jsonb
language sql stable security definer set search_path = public as $$ select jsonb_build_object('lines', '[]'::jsonb, 'monthly_cents', 0) $$;
revoke all on function public.agency_bill_lines(uuid) from public, anon, authenticated;
create or replace function public.agency_sponsors_tick() returns int
language plpgsql security definer set search_path = public as $$ begin return 0; end; $$;
revoke all on function public.agency_sponsors_tick() from public, anon, authenticated;

do $$ begin
  perform cron.schedule('agency-tick', '12 * * * *', 'select public.agency_tick()');
exception when others then raise notice 'agency-tick not scheduled: %', sqlerrm;
end $$;

-- 8. Admin --------------------------------------------------------------------------------------------------------------
-- House teams only on the P1120 Teams page; agencies have their own list.
create or replace function public.admin_teams() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s agent_team_settings; va jsonb; m0 date := date_trunc('month', billing_today())::date;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into s from agent_team_settings where id;
  va := coalesce(admin_va_minutes(null)->'agents', '[]'::jsonb);
  return jsonb_build_object(
    'settings', to_jsonb(s) - 'id',
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'active', t.active, 'leader_id', t.leader_id,
               'leader', coalesce(nullif(btrim(lp.full_name), ''), 'Leader'),
               'pending', (select count(*) from agent_team_requests r where r.team_id = t.id and r.status = 'pending')) order by t.created_at)
             from agent_teams t join profiles lp on lp.id = t.leader_id where t.kind = 'house'), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(x order by x->>'name') from (
      select jsonb_build_object('agent_id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'), 'team_id', m.team_id,
        'how', m.how, 'joined_at', m.joined_at,
        'clients', (billing_client_counts(p.id)->>'total')::int,
        'servicing', servicing_active(p.id),
        'va_minutes', coalesce((select (a->>'minutes')::int from jsonb_array_elements(va) a where a->>'agent_id' = p.id::text), 0),
        'va_cost_cents', coalesce((select (a->>'va_cost_cents')::int from jsonb_array_elements(va) a where a->>'agent_id' = p.id::text), 0),
        'cell', (select call_phone is not null from deedstone_agent_lines where agent_id = p.id),
        'number', (select jsonb_build_object('id', n.id, 'phone', n.phone, 'registration', n.registration, 'registration_at', n.registration_at,
                     'twilio', n.twilio_sid is not null)
                     from deedstone_numbers n where n.pool = 'team' and n.active and n.agent_id = p.id),
        'calls_30d', cs.n, 'answered_30d', cs.answered, 'minutes_month', cs.mins) x
        from agent_team_members m join profiles p on p.id = m.agent_id join agent_teams tt on tt.id = m.team_id and tt.kind = 'house'
        cross join lateral (
          select count(*) filter (where c.created_at > now() - interval '30 days' and c.direction = 'out') n,
                 count(*) filter (where c.created_at > now() - interval '30 days' and c.direction = 'out' and c.connected_at is not null) answered,
                 round(coalesce(sum(extract(epoch from (coalesce(c.ended_at, now()) - c.connected_at)) / 60.0)
                   filter (where c.connected_at is not null and (c.created_at at time zone 'America/Chicago')::date >= m0), 0))::int mins
            from deedstone_calls c where c.agent_id = p.id and c.conference is not null) cs) s), '[]'::jsonb),
    'agents', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), p.email)) order by p.full_name)
             from profiles p where p.role::text = 'agent' and coalesce(p.is_active, true) and not coalesce(p.is_demo, false)
               and p.deleted_at is null), '[]'::jsonb),
    'cost', jsonb_build_object('per_min', s.cost_in_min + s.cost_out_min + 2 * s.cost_conf_min,
                               'coach_per_min', s.cost_in_min + s.cost_conf_min, 'number_month', s.cost_number_month));
end; $$;

-- An agency owner can't also be made a house Team Leader (one team each).
create or replace function public.admin_team_leader_set(p_user uuid, p_on boolean, p_name text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t agent_teams; pr profiles;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into pr from profiles where id = p_user;
  if pr.id is null or pr.role::text <> 'agent' then raise exception 'Only an agent can lead a team' using errcode = '22023'; end if;
  if p_on and exists (select 1 from agent_teams where leader_id = p_user and kind = 'agency' and status in ('pending', 'active', 'past_due', 'canceling')) then
    raise exception 'This agent owns an agency' using errcode = 'P0001', hint = 'agency_owner';
  end if;
  select * into t from agent_teams where leader_id = p_user and kind = 'house' order by active desc, created_at desc limit 1;
  if p_on then
    if t.id is null then
      insert into agent_teams (name, leader_id, created_by)
      values (coalesce(nullif(btrim(p_name), ''), split_part(coalesce(nullif(btrim(pr.full_name), ''), 'Team'), ' ', 1) || '''s team'), p_user, auth.uid())
      returning * into t;
    else
      update agent_teams set active = true, name = coalesce(nullif(btrim(p_name), ''), name) where id = t.id returning * into t;
    end if;
    perform agent_team_put(p_user, t.id, 'leader', auth.uid());
    insert into agent_team_log (team_id, agent_id, what, by_id) values (t.id, p_user, 'leader_on', auth.uid());
  elsif t.id is not null then
    update agent_teams set active = false where id = t.id;
    update agent_team_requests set status = 'cancelled', decided_at = now() where team_id = t.id and status = 'pending';
    insert into agent_team_log (team_id, agent_id, what, by_id) values (t.id, p_user, 'leader_off', auth.uid());
  end if;
  return jsonb_build_object('ok', true, 'team_id', t.id);
end; $$;

create or replace function public.admin_agencies() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from agency_settings s where s.id),
    'agencies', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'status', t.status, 'npn', t.npn, 'size', t.size_hint,
        'owner_id', t.leader_id, 'owner', coalesce(nullif(btrim(p.full_name), ''), p.email), 'owner_email', p.email,
        'members', (select count(*) from agent_team_members m where m.team_id = t.id),
        'period_end', t.period_end, 'grace_until', t.grace_until, 'created_at', t.created_at, 'ended_at', t.ended_at, 'end_reason', t.end_reason,
        'plan_cents', coalesce(t.plan_cents, 0),
        'sponsored', agency_bill_lines(t.id),
        'paid_30d_cents', coalesce((select sum(c.amount_cents) from lead_spend_charges c where c.team_id = t.id and c.status = 'paid'
                                      and c.created_at > now() - interval '30 days'), 0),
        'failed', (select count(*) from lead_spend_charges c where c.team_id = t.id and c.status = 'failed')) order by t.created_at desc)
      from agent_teams t join profiles p on p.id = t.leader_id where t.kind = 'agency'), '[]'::jsonb));
end; $$;
revoke all on function public.admin_agencies() from public, anon;
grant execute on function public.admin_agencies() to authenticated;

-- Pause (team off, no bills), resume (on again from today, a new month billed), remove (off for good).
create or replace function public.admin_agency_set(p_team uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t agent_teams; a agency_settings; d date := billing_today(); e date := (billing_today() + interval '1 month')::date;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into t from agent_teams where id = p_team and kind = 'agency' for update;
  if t.id is null then raise exception 'Agency not found' using errcode = 'P0002'; end if;
  select * into a from agency_settings where id;
  if p_action = 'pause' then
    if not agency_is_on(t.status) then raise exception 'Only a team that''s on can be paused' using errcode = 'P0001'; end if;
    perform agency_end(p_team, 'paused', auth.uid());
  elsif p_action = 'resume' then
    if t.status <> 'paused' then raise exception 'Only a paused team can be resumed' using errcode = 'P0001'; end if;
    if a.plan_cents > 0 then
      update agent_teams set status = 'pending' where id = p_team;
      insert into lead_spend_charges (agent_id, team_id, week_start, kind, amount_cents, key, note, bill_from, bill_to)
      values (t.leader_id, t.id, billing_week_of(d), 'agency_month', a.plan_cents, 'agency_month:' || t.id || ':' || d || ':resume',
              left('Ohvara Agency plan, ' || t.name || ', ' || to_char(d, 'Mon FMDD') || ' to ' || to_char(e, 'Mon FMDD'), 300), d, e)
      on conflict (key) do update set status = 'due', updated_at = now();
      begin
        perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', t.leader_id));
      exception when others then null;
      end;
    else
      perform agency_turn_on(p_team, d, e);
    end if;
  elsif p_action = 'remove' then
    if t.status = 'removed' then return jsonb_build_object('ok', true); end if;
    perform agency_end(p_team, 'removed', auth.uid());
  else
    raise exception 'pause, resume or remove' using errcode = '22023';
  end if;
  insert into agent_team_log (team_id, agent_id, what, by_id) values (p_team, t.leader_id, 'admin_' || p_action, auth.uid());
  return jsonb_build_object('ok', true);
end; $$;
revoke all on function public.admin_agency_set(uuid, text) from public, anon;
grant execute on function public.admin_agency_set(uuid, text) to authenticated;

create or replace function public.admin_agency_settings_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cents text[] := array['plan_cents', 'delivered_cents', 'leads_monthly_cents', 'setup_fee_cents', 'servicing_cents', 'servicing_step_cents', 'dialer_cents'];
        k text; before jsonb;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select to_jsonb(s) into before from agency_settings s where id;
  foreach k in array cents || array['servicing_base_clients', 'grace_days', 'remind_days'] loop
    if p ? k and (jsonb_typeof(p->k) <> 'number' or (p->>k)::numeric <> floor((p->>k)::numeric)) then
      raise exception 'Whole numbers only (%)', k using errcode = '22023';
    end if;
  end loop;
  update agency_settings set
    plan_cents = coalesce((p->>'plan_cents')::int, plan_cents),
    delivered_cents = coalesce((p->>'delivered_cents')::int, delivered_cents),
    leads_monthly_cents = coalesce((p->>'leads_monthly_cents')::int, leads_monthly_cents),
    setup_fee_cents = coalesce((p->>'setup_fee_cents')::int, setup_fee_cents),
    servicing_cents = coalesce((p->>'servicing_cents')::int, servicing_cents),
    servicing_base_clients = coalesce((p->>'servicing_base_clients')::int, servicing_base_clients),
    servicing_step_cents = coalesce((p->>'servicing_step_cents')::int, servicing_step_cents),
    dialer_cents = coalesce((p->>'dialer_cents')::int, dialer_cents),
    grace_days = coalesce((p->>'grace_days')::int, grace_days),
    remind_days = coalesce((p->>'remind_days')::int, remind_days),
    updated_at = now()
   where id;
  insert into agent_team_log (what, by_id, detail) values ('agency_settings', auth.uid(), jsonb_build_object('before', before, 'change', p));
  return jsonb_build_object('ok', true);
end; $$;
revoke all on function public.admin_agency_settings_save(jsonb) from public, anon;
grant execute on function public.admin_agency_settings_save(jsonb) to authenticated;

commit;
