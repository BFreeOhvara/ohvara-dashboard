-- Migration 298: the Team tier (Prompt 1120, Brayden Dec 3)
--
-- In plain words:
--   * A team = a Team Leader (Nate) + the agents on it. A Team Leader is an agent (role stays 'agent': everything an
--     agent has) who also leads a team. Admin makes anyone a Team Leader; more than one team can exist.
--   * Team prices (public prices are unchanged, price book v4):
--       Own leads $10 per appointment or hot lead (public $15)
--       Fresh leads $499 a month (public $699), same daily spend + 10%, setup waived (Brayden, Dec 3: yes)
--       Servicing $399 a month flat, no client cap (public $499 up to 100, +$299 per 100). Admin can set a team cap.
--     Prices live in agent_team_settings (one row, admin edits them). billing_book_for() lays them over the book for a
--     team agent, so every bill, quote and sign-up already reads them. The monthly price switches at the next bill,
--     both ways (no proration since 273; Brayden, Dec 3: next bill). $10 per appointment applies from the next delivery.
--   * Joining: an admin puts an agent on a team, a leader's email/text invite (rep_invites.team_id: the account lands
--     on the team), or a public agent's "Join the team" request that the leader approves.
--   * Team stats for the leader: appointments, live transfers, show rate, sales, spend, last active. No billing details,
--     no settings, no clients.
--   * Team calls: each team agent gets a dedicated Kinward number (deedstone_numbers pool 'team', agent_id). Their Call
--     is "call-through": tapping Call records the client for 60 seconds (status 'dial_wait') and the phone app dials
--     the agent's own Kinward number; Twilio sees the agent's verified cell, finds the waiting client and connects them
--     from the agent's number inside a conference (team-<call id>), where the leader can Listen / Whisper / Join.
--     Clients who call that number back ring the agent's cell (same conference); no answer → voicemail, or the
--     servicing team if the agent picked that. Texts to the number land in the agent's portal + a push.
--     Every team call plays "This call may be monitored for quality." to the client (Brayden, Dec 3: every call).
--   * Admin: Teams page (leaders, members, client counts, VA minutes, numbers and their registration, call costs,
--     settings including turning team call routing off).

-- 1. Settings ---------------------------------------------------------------------------------------------------------
create table if not exists public.agent_team_settings (
  id                     boolean primary key default true check (id),
  delivered_cents        int not null default 1000  check (delivered_cents between 0 and 20000),
  leads_monthly_cents    int not null default 49900 check (leads_monthly_cents between 0 and 1000000),
  setup_fee_cents        int not null default 0     check (setup_fee_cents between 0 and 100000),
  servicing_cents        int not null default 39900 check (servicing_cents between 0 and 1000000),
  servicing_cap_clients  int check (servicing_cap_clients is null or servicing_cap_clients between 1 and 100000),
  servicing_step_cents   int not null default 29900 check (servicing_step_cents between 0 and 1000000),
  call_routing_on        boolean not null default true,
  auto_numbers           boolean not null default true,
  monitor_notice         text not null default 'This call may be monitored for quality.'
                           check (char_length(monitor_notice) between 1 and 200),
  -- Twilio's US prices (Dec 2026), for the admin cost lines. Dollars.
  cost_number_month      numeric(8,4) not null default 1.15,
  cost_in_min            numeric(8,4) not null default 0.0085,
  cost_out_min           numeric(8,4) not null default 0.0140,
  cost_conf_min          numeric(8,4) not null default 0.0018,
  trust                  jsonb not null default '{}'::jsonb,   -- Trust Hub SIDs found by team-numbers (profile, shaken, voice_integrity, cnam)
  updated_at             timestamptz not null default now()
);
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
alter table public.agent_team_settings enable row level security;
drop policy if exists agent_team_settings_admin on public.agent_team_settings;
create policy agent_team_settings_admin on public.agent_team_settings for select to authenticated using (public.is_admin());

-- 2. Teams ------------------------------------------------------------------------------------------------------------
create table if not exists public.agent_teams (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  leader_id   uuid not null references public.profiles(id) on delete cascade,
  active      boolean not null default true,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index if not exists agent_teams_one_per_leader on public.agent_teams (leader_id) where active;
alter table public.agent_teams enable row level security;
drop policy if exists agent_teams_read on public.agent_teams;
create policy agent_teams_read on public.agent_teams for select to authenticated using (public.is_admin());

create table if not exists public.agent_team_members (
  agent_id   uuid primary key references public.profiles(id) on delete cascade,
  team_id    uuid not null references public.agent_teams(id) on delete cascade,
  how        text not null check (how in ('admin', 'invite', 'request', 'leader')),
  added_by   uuid references public.profiles(id) on delete set null,
  joined_at  timestamptz not null default now()
);
create index if not exists agent_team_members_team on public.agent_team_members (team_id);
alter table public.agent_team_members enable row level security;
drop policy if exists agent_team_members_read on public.agent_team_members;
create policy agent_team_members_read on public.agent_team_members for select to authenticated using (public.is_admin());

create table if not exists public.agent_team_requests (
  id          uuid primary key default gen_random_uuid(),
  agent_id    uuid not null references public.profiles(id) on delete cascade,
  team_id     uuid not null references public.agent_teams(id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid references public.profiles(id) on delete set null
);
create unique index if not exists agent_team_requests_one_open on public.agent_team_requests (agent_id) where status = 'pending';
alter table public.agent_team_requests enable row level security;
drop policy if exists agent_team_requests_read on public.agent_team_requests;
create policy agent_team_requests_read on public.agent_team_requests for select to authenticated using (public.is_admin());

-- A leader's invite puts the new account on the team (claim-invite reads it).
alter table public.rep_invites add column if not exists team_id uuid references public.agent_teams(id) on delete set null;
-- A team invite sent by text only works for that phone: the Join page texts a 6-digit code to it (claim-invite keeps a
-- hash of code + invite id here, 10 minutes, 5 tries). The confirmed phone becomes the agent's Kinward cell.
alter table public.rep_invites add column if not exists code_hash text;
alter table public.rep_invites add column if not exists code_expires_at timestamptz;
alter table public.rep_invites add column if not exists code_tries int not null default 0;
alter table public.rep_invites add column if not exists code_sent int not null default 0;

-- Every change to a team goes in the audit log like other money/role changes.
create table if not exists public.agent_team_log (
  id         bigint generated always as identity primary key,
  team_id    uuid,
  agent_id   uuid,
  what       text not null,
  by_id      uuid,
  detail     jsonb not null default '{}'::jsonb,
  at         timestamptz not null default now()
);
alter table public.agent_team_log enable row level security;
drop policy if exists agent_team_log_admin on public.agent_team_log;
create policy agent_team_log_admin on public.agent_team_log for select to authenticated using (public.is_admin());

-- 3. Helpers ----------------------------------------------------------------------------------------------------------
create or replace function public.agent_team_of(p_agent uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select m.team_id from agent_team_members m join agent_teams t on t.id = m.team_id and t.active where m.agent_id = p_agent
$$;

create or replace function public.agent_team_led_by(p_user uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select t.id from agent_teams t join profiles p on p.id = t.leader_id
   where t.leader_id = p_user and t.active and p.role::text = 'agent' and coalesce(p.is_active, true)
$$;

-- The book an agent is billed from, with team prices laid over it (team agents only).
create or replace function public.agent_team_book(p_book jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s agent_team_settings; tiers jsonb;
begin
  select * into s from agent_team_settings where id;
  select coalesce(jsonb_agg(t || jsonb_build_object('monthly_cents', s.leads_monthly_cents)), '[]'::jsonb) into tiers
    from jsonb_array_elements(coalesce(p_book->'tiers', '[]'::jsonb)) t;
  return p_book || jsonb_build_object(
    'tiers', tiers,
    'servicing_only_cents', s.servicing_cents,
    'servicing_base_clients', s.servicing_cap_clients,
    'servicing_step_cents', s.servicing_step_cents,
    'setup', coalesce(p_book->'setup', '{}'::jsonb) || jsonb_build_object('fee_cents', s.setup_fee_cents),
    'team', true);
end; $$;

-- billing_book_for: as live (founding lock, else the book in effect) + the team overlay.
create or replace function public.billing_book_for(p_agent uuid, p_on date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pl agent_billing_plans; d date := coalesce(p_on, billing_today()); b jsonb;
begin
  select * into pl from agent_billing_plans where agent_id = p_agent;
  if pl.founding_version is not null and pl.founding_until > d then
    select bk.book || jsonb_build_object('version', bk.version, 'effective_from', bk.effective_from, 'status', bk.status,
                                         'locked_until', pl.founding_until)
      into b from billing_price_book bk where bk.version = pl.founding_version;
  end if;
  b := coalesce(b, price_book(d));
  if agent_team_of(p_agent) is not null then b := agent_team_book(b); end if;
  return b;
end; $$;

-- The own-leads price an agent pays: the team price on a team (an intro price only if it's lower).
create or replace function public.reactivation_settings_for(p_agent uuid) returns public.reactivation_settings
language plpgsql stable security definer set search_path = public as $$
declare s reactivation_settings; tp int;
begin
  select * into s from reactivation_settings where id;
  if p_agent is not null and agent_team_of(p_agent) is not null then
    select delivered_cents into tp from agent_team_settings where id;
    s.delivered_cents := tp;
    s.intro_cents := least(s.intro_cents, tp);
  end if;
  return s;
end; $$;

-- 4. Own leads at the team price (the live definitions, with the settings row read through reactivation_settings_for)
create or replace function public.reactivation_deliver(p_call uuid, p_kind text)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare c ai_calls; rc reactivation_contacts; s reactivation_settings; did uuid; free_ boolean;
begin
  select * into c from ai_calls where id = p_call;
  select * into rc from reactivation_contacts where id = c.reactivation_contact_id;
  if rc.id is null then return null; end if;
  s := reactivation_settings_for(rc.agent_id);
  if exists (select 1 from reactivation_deliveries where contact_id = rc.id and status in ('pending', 'charging', 'failed')) then
    return jsonb_build_object('status', 'already_owed');
  end if;
  free_ := exists (select 1 from reactivation_deliveries where contact_id = rc.id and status = 'paid');
  insert into reactivation_deliveries (contact_id, list_id, agent_id, lead_id, call_id, kind, status, amount_cents, bill_after)
  values (rc.id, rc.list_id, rc.agent_id, c.lead_id, c.id, p_kind, case when free_ then 'free_rebook' else 'pending' end,
          case when free_ then 0 else s.delivered_cents end,
          case when p_kind = 'transferred' then now() + make_interval(secs => s.transfer_min_secs) else now() end)
  returning id into did;
  if free_ then
    insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
    values (c.lead_id, rc.agent_id, 'note', 'Rebooked by our team. No charge (already delivered).', jsonb_build_object('reactivation', true, 'free_rebook', true), 'Our team', 'team');
    return jsonb_build_object('status', 'free_rebook', 'delivery_id', did);
  end if;
  if p_kind = 'booked' then perform reactivation_bill(did); end if;
  return jsonb_build_object('status', 'pending', 'delivery_id', did);
end;
$function$;

create or replace function public.reactivation_deliver_text(p_contact uuid, p_kind text, p_appt timestamp with time zone default null::timestamp with time zone)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare rc reactivation_contacts; s reactivation_settings; did uuid; free_ boolean; shown boolean; lid uuid; amt int; paid int;
begin
  if p_kind not in ('hot_lead', 'booked') then raise exception 'bad kind %', p_kind using errcode = '22023'; end if;
  select * into rc from reactivation_contacts where id = p_contact;
  if rc.id is null then return null; end if;
  s := reactivation_settings_for(rc.agent_id);
  lid := reactivation_lead_for(rc.id);
  if p_kind = 'booked' then
    update leads set inbound_stage = 'booked', appointment_at = p_appt, va_outcome = 'booked' where id = lid;
  end if;
  if exists (select 1 from reactivation_deliveries where contact_id = rc.id and status in ('pending', 'charging', 'failed')) then
    return jsonb_build_object('status', 'already_owed', 'lead_id', lid);
  end if;
  -- Already paid for (this list or another of the agent's lists, same number): free, and the person shows.
  -- Still owed on another list: free here too, but hidden until that charge goes through.
  shown := exists (select 1 from reactivation_deliveries d join reactivation_contacts c on c.id = d.contact_id
                    where d.agent_id = rc.agent_id and c.phone = rc.phone and d.status in ('paid', 'waived'));
  free_ := shown or exists (select 1 from reactivation_deliveries d join reactivation_contacts c on c.id = d.contact_id
                    where d.agent_id = rc.agent_id and c.phone = rc.phone and d.status in ('pending', 'charging', 'failed'));
  select count(*) into paid from reactivation_deliveries where agent_id = rc.agent_id and status = 'paid';
  amt := case when s.intro_on and paid < s.intro_count then s.intro_cents else s.delivered_cents end;
  if not free_ and amt = 0 then shown := true; end if;              -- an intro price of $0: free, shows at once
  insert into reactivation_deliveries (contact_id, list_id, agent_id, lead_id, kind, status, amount_cents, bill_after, appt_at)
  values (rc.id, rc.list_id, rc.agent_id, lid, p_kind, case when free_ or amt = 0 then 'free_rebook' else 'pending' end,
          case when free_ then 0 else amt end, now(), p_appt)
  returning id into did;
  if free_ or amt = 0 then
    if shown then update leads set reactivated_at = coalesce(reactivated_at, now()), delivered_at = coalesce(delivered_at, now()) where id = lid; end if;
    insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
    values (lid, rc.agent_id, 'note', case when p_kind = 'booked' then 'Booked by text. No charge (already delivered).' else 'Replied again. No charge (already delivered).' end,
            jsonb_build_object('reactivation', true, 'free_rebook', true), 'Our team', 'team');
    if shown and p_kind = 'hot_lead' then perform reactivation_hot_alert(did); end if;
    if shown and p_kind = 'booked' then
      perform notify(rc.agent_id, 'appointment_booked', 'Booked from your old-lead texts',
        coalesce((select nullif(contact_name, '') from leads where id = lid), 'Someone on your list') || ' booked a call with you. No charge (already delivered).',
        '/leads?lead=' || lid, false, 'reactivation_booked_free:' || did, jsonb_build_object('lead_id', lid));
    end if;
    return jsonb_build_object('status', 'free', 'delivery_id', did, 'lead_id', lid);
  end if;
  perform reactivation_bill(did);
  return jsonb_build_object('status', 'pending', 'delivery_id', did, 'lead_id', lid);
end;
$function$;

create or replace function public.reactivation_terms()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare s reactivation_settings; me uuid := auth.uid(); c reactivation_cards; paid int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  s := reactivation_settings_for(me);
  select * into c from reactivation_cards where agent_id = me order by checked_at desc limit 1;
  select count(*) into paid from reactivation_deliveries where agent_id = me and status = 'paid';
  return jsonb_build_object('model', 'per_delivered', 'channel', s.channel, 'delivered_cents', s.delivered_cents,
    'intro', case when s.intro_on and paid < s.intro_count then jsonb_build_object('cents', s.intro_cents, 'left', s.intro_count - paid) end,
    'transfer_min_secs', s.transfer_min_secs, 'max_attempts', s.max_attempts, 'cadence_days', to_jsonb(s.cadence_days), 'text_days', to_jsonb(s.text_days),
    'hot_wait_mins', s.hot_wait_mins,
    'live', coalesce((select reactivation_live from recovery_config limit 1), false),
    'scrub_connected', s.scrub_provider <> 'none', 'scrub_required', s.scrub_required, 'limits', reactivation_limits(me),
    'card', case when c.id is null then null else jsonb_build_object('status', c.status, 'brand', c.brand, 'last4', c.last4, 'checked_at', c.checked_at) end,
    'owed', (select count(*) from reactivation_deliveries where agent_id = me and status = 'failed'),
    'licensed', to_jsonb(coalesce((select coalesce(licensed_states, states) from agent_lead_settings where agent_id = me), '{}'::text[])),
    'team', agent_team_of(me) is not null);
end;
$function$;

create or replace function public.reactivation_create(p_name text, p_rows jsonb, p_attest boolean, p_attest_version text default 'p1100-draft'::text, p_lead_type text default 'mortgage_protection'::text)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare
  me uuid := auth.uid(); s reactivation_settings; lic text[]; lid uuid; x jsonb; ph text; st text; lim jsonb; room int;
  seen text[] := '{}'; rm jsonb := jsonb_build_object('bad_number', 0, 'duplicate', 0, 'existing', 0, 'unlicensed', 0, 'dnc', 0, 'over_limit', 0);
  kept int := 0; why text; d dnc_numbers; dup boolean; ndup int := 0; lt text := coalesce(nullif(p_lead_type, ''), 'mortgage_protection');
begin
  if me is null or (select role::text from profiles where id = me) is distinct from 'agent' then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  if not coalesce(p_attest, false) then raise exception 'Tick the line about the list first' using hint = 'attest'; end if;
  if lt not in ('mortgage_protection', 'final_expense', 'iul', 'truckers', 'veterans', 'term_life') then
    raise exception 'Pick a lead type' using hint = 'lead_type';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The list is empty' using hint = 'empty'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Up to 5,000 people per list' using hint = 'too_many'; end if;
  s := reactivation_settings_for(me);
  if exists (select 1 from reactivation_deliveries where agent_id = me and status = 'failed') then
    raise exception 'Update your card first: a $% charge didn''t go through.', s.delivered_cents / 100
      using hint = 'card_owed';
  end if;
  lim := reactivation_limits(me);
  room := (lim ->> 'room')::int;
  if room <= 0 then
    raise exception 'You can have up to % people in campaigns until % appointments are paid.', lim ->> 'max_callable', s.new_until_paid
      using hint = 'over_limit';
  end if;
  lic := coalesce((select coalesce(licensed_states, states) from agent_lead_settings where agent_id = me), '{}');
  insert into reactivation_lists (agent_id, name, status, uploaded, price_cents_each, attest_text, attest_version, attested_at, model, lead_type)
  values (me, left(coalesce(nullif(trim(p_name), ''), 'Old leads'), 120), 'draft', jsonb_array_length(p_rows), s.delivered_cents,
          case when s.channel = 'text'
               then 'These people asked to be contacted about life insurance, and they agreed to be contacted by phone and text. I have the right to have Kinward Protection text them for me, and I’m responsible for this list.'
               else 'These people asked to be contacted about life insurance, and I have the right to have them contacted by phone. I’m responsible for this list.' end,
          left(coalesce(p_attest_version, 'p1100-draft'), 40), now(), 'per_delivered', lt)
  returning id into lid;
  for x in select * from jsonb_array_elements(p_rows) loop
    ph := reactivation_phone(x ->> 'phone');
    st := upper(trim(coalesce(x ->> 'state', '')));
    why := null;
    if ph is null then why := 'bad_number';
    elsif ph = any(seen) then why := 'duplicate';
    elsif exists (select 1 from leads l where l.assigned_rep_id = me and sms_e164(l.phone) = ph)
       or exists (select 1 from policies p where p.agent_id = me and sms_e164(p.client_phone) = ph) then why := 'existing';
    elsif st !~ '^[A-Z]{2}$' or not (st = any(lic)) then why := 'unlicensed';
    else
      select * into d from dnc_numbers where phone = ph;
      if sms_is_opted_out(ph) or coalesce(d.internal, false) or coalesce(d.national, false) then why := 'dnc'; end if;
    end if;
    if why is null and kept >= room then why := 'over_limit'; end if;
    if ph is not null then seen := seen || ph; end if;
    if why is not null then rm := jsonb_set(rm, array[why], to_jsonb((rm ->> why)::int + 1)); continue; end if;
    dup := exists (select 1 from reactivation_contacts c where c.phone = ph and c.agent_id <> me);
    if dup then ndup := ndup + 1; end if;
    insert into reactivation_contacts (list_id, agent_id, first_name, last_name, phone, state, age, mortgage_cents, lead_date, source, dupe)
    values (lid, me, left(nullif(trim(x ->> 'first'), ''), 60), left(nullif(trim(x ->> 'last'), ''), 60), ph, st,
            case when (x ->> 'age') ~ '^\d{1,3}$' and (x ->> 'age')::int between 18 and 110 then (x ->> 'age')::int end,
            case when (x ->> 'mortgage_cents') ~ '^\d{1,12}$' and (x ->> 'mortgage_cents')::bigint > 0 then (x ->> 'mortgage_cents')::bigint end,
            left(nullif(trim(x ->> 'lead_date'), ''), 40), left(nullif(trim(x ->> 'source'), ''), 80), dup);
    kept := kept + 1;
  end loop;
  if kept = 0 then raise exception 'After cleaning, nobody is left to text.' using hint = 'empty'; end if;
  update reactivation_lists set removed = rm, callable = kept, amount_cents = 0, over_limit = (rm ->> 'over_limit')::int, dupes = ndup,
         updated_at = now() where id = lid;
  return jsonb_build_object('list_id', lid, 'uploaded', jsonb_array_length(p_rows), 'callable', kept, 'removed', rm, 'dupes', ndup,
                            'delivered_cents', s.delivered_cents, 'amount_cents', 0, 'limits', lim, 'lead_type', lt);
end;
$function$;

-- 5. Joining and leaving ----------------------------------------------------------------------------------------------
-- The one place membership changes (admin, invite, approved request). Logs it and tells the agent.
create or replace function public.agent_team_put(p_agent uuid, p_team uuid, p_how text, p_by uuid) returns void
language plpgsql security definer set search_path = public as $$
declare was uuid := agent_team_of(p_agent); tname text;
begin
  if p_team is null then
    delete from agent_team_members where agent_id = p_agent;
    if was is not null then
      insert into agent_team_log (team_id, agent_id, what, by_id) values (was, p_agent, 'left', p_by);
      perform notify(p_agent, 'team_joined', 'You''re off the team',
        'Public prices apply from your next bill.', '/agent/billing', false, 'team_left:' || p_agent || ':' || now()::text, '{}'::jsonb);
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
    select name into tname from agent_teams where id = p_team;
    perform notify(p_agent, 'team_joined', 'You''re on ' || coalesce(tname, 'the team'),
      'Team prices apply: $10 per appointment now, team plan prices from your next bill.', '/agent/billing', false,
      'team_joined:' || p_agent || ':' || p_team, '{}'::jsonb);
  end if;
end; $$;

-- Admin: make someone a Team Leader (on) or not (off). A new leader gets a team (named after them) and is on it.
create or replace function public.admin_team_leader_set(p_user uuid, p_on boolean, p_name text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t agent_teams; pr profiles;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into pr from profiles where id = p_user;
  if pr.id is null or pr.role::text <> 'agent' then raise exception 'Only an agent can lead a team' using errcode = '22023'; end if;
  select * into t from agent_teams where leader_id = p_user order by active desc, created_at desc limit 1;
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

-- Admin: put an agent on a team, or off (null).
create or replace function public.admin_team_member_set(p_agent uuid, p_team uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if p_team is not null and not exists (select 1 from agent_teams where id = p_team and active) then
    raise exception 'That team isn''t active' using errcode = '22023';
  end if;
  if p_team is null and exists (select 1 from agent_teams where leader_id = p_agent and active) then
    raise exception 'Turn off Team Leader first' using errcode = 'P0001';
  end if;
  perform agent_team_put(p_agent, p_team, 'admin', auth.uid());
  return jsonb_build_object('ok', true);
end; $$;

-- An agent's own team picture (Billing, Settings, the Team page).
create or replace function public.my_team() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; lid uuid; t agent_teams; req agent_team_requests; s agent_team_settings; teams jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  tid := agent_team_of(me); lid := agent_team_led_by(me);
  select * into s from agent_team_settings where id;
  if tid is not null then select * into t from agent_teams where id = tid; end if;
  select * into req from agent_team_requests where agent_id = me and status = 'pending';
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name,
           'leader', split_part(coalesce(nullif(btrim(p.full_name), ''), 'Team leader'), ' ', 1)) order by x.created_at), '[]'::jsonb)
    into teams from agent_teams x join profiles p on p.id = x.leader_id where x.active;
  return jsonb_build_object(
    'team', case when t.id is null then null else jsonb_build_object('id', t.id, 'name', t.name,
             'leader', (select split_part(coalesce(nullif(btrim(full_name), ''), 'Team leader'), ' ', 1) from profiles where id = t.leader_id)) end,
    'leader', lid is not null, 'led_team', lid,
    'request', case when req.id is null then null else jsonb_build_object('id', req.id, 'team_id', req.team_id, 'at', req.created_at) end,
    'teams', teams,
    'prices', jsonb_build_object('delivered_cents', s.delivered_cents, 'leads_monthly_cents', s.leads_monthly_cents,
                                 'setup_fee_cents', s.setup_fee_cents, 'servicing_cents', s.servicing_cents,
                                 'servicing_cap_clients', s.servicing_cap_clients),
    'routing', s.call_routing_on);
end; $$;

-- A public agent asks to join (the "Join the team" button). One open request at a time.
create or replace function public.team_request_join(p_team uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := p_team; rid uuid; lead_id uuid; nm text;
begin
  if me is null or not exists (select 1 from profiles where id = me and role::text = 'agent' and coalesce(is_active, true) and not coalesce(is_demo, false)) then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  if agent_team_of(me) is not null then raise exception 'You''re already on a team' using errcode = 'P0001', hint = 'on_team'; end if;
  if tid is null then select id into tid from agent_teams where active order by created_at limit 1; end if;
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

create or replace function public.team_request_cancel() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update agent_team_requests set status = 'cancelled', decided_at = now() where agent_id = auth.uid() and status = 'pending';
  return jsonb_build_object('ok', true);
end; $$;

-- The leader's open requests.
create or replace function public.team_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := agent_team_led_by(auth.uid());
begin
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'),
           'email', p.email, 'at', r.created_at) order by r.created_at)
    from agent_team_requests r join profiles p on p.id = r.agent_id where r.team_id = tid and r.status = 'pending'), '[]'::jsonb);
end; $$;

create or replace function public.team_decide(p_request uuid, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := agent_team_led_by(me); r agent_team_requests;
begin
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  select * into r from agent_team_requests where id = p_request for update;
  if r.id is null or r.team_id <> tid then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if r.status <> 'pending' then raise exception 'Already decided' using errcode = 'P0001', hint = 'decided'; end if;
  update agent_team_requests set status = case when p_approve then 'approved' else 'declined' end, decided_at = now(), decided_by = me
   where id = r.id;
  if p_approve then
    perform agent_team_put(r.agent_id, tid, 'request', me);
  else
    perform notify(r.agent_id, 'team_joined', 'Team request declined', 'The team leader didn''t approve your request this time.',
                   '/settings', false, 'team_declined:' || r.id, '{}'::jsonb);
  end if;
  return jsonb_build_object('ok', true, 'agent_id', r.agent_id);
end; $$;

-- The leader's team stats (last p_days days): no billing details, no settings, no clients.
create or replace function public.team_stats(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := agent_team_led_by(auth.uid()); since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x order by x->>'name') from (
      select jsonb_build_object(
        'agent_id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'), 'leader', p.id = auth.uid(),
        'joined_at', m.joined_at,
        'appointments', st.appts, 'transfers', st.transfers, 'showed', st.showed, 'resolved', st.resolved,
        'show_rate', case when st.resolved > 0 then round(st.showed::numeric / st.resolved, 3) end,
        'sales', st.sales,
        'spend_cents', coalesce((select sum(c.spend_cents) from lead_spend_charges c
                                   where c.agent_id = p.id and c.status = 'paid' and c.created_at >= since), 0)
                       + coalesce((select sum(d.amount_cents) from reactivation_deliveries d
                                   where d.agent_id = p.id and d.status = 'paid' and d.paid_at >= since), 0),
        'last_active', greatest((select max(last_seen_at) from push_devices where profile_id = p.id),
                                (select u.last_sign_in_at from auth.users u where u.id = p.id))) x
        from agent_team_members m join profiles p on p.id = m.agent_id
        cross join lateral (
          select count(*) filter (where l.inbound_product is distinct from 'live_call'
                                    and (l.booking_id is not null or l.va_outcome = 'booked' or l.outcome is not null)) appts,
                 count(*) filter (where l.inbound_product = 'live_call' and l.transfer_status = 'connected') transfers,
                 count(*) filter (where l.inbound_product is distinct from 'live_call'
                                    and l.outcome in ('showed', 'sold', 'follow_up', 'not_interested')) showed,
                 count(*) filter (where l.inbound_product is distinct from 'live_call'
                                    and l.outcome in ('showed', 'sold', 'follow_up', 'not_interested', 'no_show')) resolved,
                 count(*) filter (where l.outcome = 'sold') sales
            from leads l
           where l.assigned_rep_id = p.id and l.lead_type <> 'cancellation'
             and coalesce(l.delivered_at, l.created_at) >= since) st
       where m.team_id = tid) s), '[]'::jsonb);
end; $$;

-- 6. Team numbers and team calls ----------------------------------------------------------------------------------
alter table public.deedstone_numbers drop constraint if exists deedstone_numbers_pool_check;
alter table public.deedstone_numbers add constraint deedstone_numbers_pool_check check (pool = any (array['main', 'reactivation', 'team']));
alter table public.deedstone_numbers add column if not exists agent_id uuid references public.profiles(id) on delete set null;
alter table public.deedstone_numbers add column if not exists twilio_sid text check (twilio_sid is null or twilio_sid ~ '^PN[0-9a-f]{32}$');
alter table public.deedstone_numbers add column if not exists registration jsonb not null default '{}'::jsonb;  -- {shaken, voice_integrity, cnam, branded: status}
alter table public.deedstone_numbers add column if not exists registration_at timestamptz;
create unique index if not exists deedstone_numbers_one_team_line on public.deedstone_numbers (agent_id) where pool = 'team' and active;
alter table public.deedstone_numbers drop constraint if exists deedstone_numbers_team_has_agent;
alter table public.deedstone_numbers add constraint deedstone_numbers_team_has_agent check (pool <> 'team' or agent_id is not null);

alter table public.deedstone_number_use drop constraint if exists deedstone_number_use_kind_check;
alter table public.deedstone_number_use add constraint deedstone_number_use_kind_check
  check (kind = any (array['agent_call', 'ai_call', 'va_call', 'transfer', 'code', 'team_in']));

alter table public.deedstone_calls drop constraint if exists deedstone_calls_status_check;
alter table public.deedstone_calls add constraint deedstone_calls_status_check
  check (status = any (array['dial_wait', 'calling_agent', 'ringing_agent', 'agent_on', 'calling_client', 'live', 'ended']));
alter table public.deedstone_calls add column if not exists direction text not null default 'out' check (direction in ('out', 'in'));
alter table public.deedstone_calls add column if not exists conference text;      -- team calls: 'team-<id>'
alter table public.deedstone_calls add column if not exists team_id uuid references public.agent_teams(id) on delete set null;
alter table public.deedstone_calls add column if not exists dial_by timestamptz;   -- call-through: the agent's dial must arrive by then
alter table public.deedstone_calls add column if not exists inbound_sid text;      -- the caller's leg on a call in
alter table public.deedstone_calls add column if not exists coach_id uuid references public.profiles(id) on delete set null;
alter table public.deedstone_calls add column if not exists coach_call_sid text;
alter table public.deedstone_calls add column if not exists coach_mode text check (coach_mode is null or coach_mode in ('listen', 'whisper', 'join'));
alter table public.deedstone_calls add column if not exists voicemail_sid text;
alter table public.deedstone_calls add column if not exists voicemail_secs int;
alter table public.deedstone_calls alter column agent_phone drop not null;
create index if not exists deedstone_calls_team_live on public.deedstone_calls (team_id, status) where status <> 'ended';
create unique index if not exists deedstone_calls_inbound_sid on public.deedstone_calls (inbound_sid) where inbound_sid is not null;

-- Where a team agent's missed calls go: their voicemail, or the servicing team (Servicing agents only).
alter table public.deedstone_agent_lines add column if not exists missed_to text not null default 'voicemail'
  check (missed_to in ('voicemail', 'servicing'));

-- Texts sent to a team agent's number: the agent reads them in the portal (Messages) and gets a push.
create table if not exists public.team_number_texts (
  id          uuid primary key default gen_random_uuid(),
  agent_id    uuid not null references public.profiles(id) on delete cascade,
  number_id   uuid references public.deedstone_numbers(id) on delete set null,
  from_phone  text not null,
  name        text,
  lead_id     uuid references public.leads(id) on delete set null,
  policy_id   uuid references public.policies(id) on delete set null,
  body        text not null check (char_length(body) between 1 and 1600),
  message_sid text unique,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists team_number_texts_agent on public.team_number_texts (agent_id, created_at desc);
alter table public.team_number_texts enable row level security;
drop policy if exists team_number_texts_own on public.team_number_texts;
create policy team_number_texts_own on public.team_number_texts for select to authenticated
  using (agent_id = auth.uid() or public.is_admin());

-- The agent's dedicated team number, if they're on a team and have one.
create or replace function public.team_number_of(p_agent uuid) returns public.deedstone_numbers
language sql stable security definer set search_path = public as $$
  select n.* from deedstone_numbers n
   where n.pool = 'team' and n.active and n.agent_id = p_agent and agent_team_of(p_agent) is not null
   limit 1
$$;

-- Team calls route through Ohvara: on a team, routing on, a dedicated number, a confirmed cell.
create or replace function public.team_routing_for(p_agent uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare n deedstone_numbers := team_number_of(p_agent); ph text; on_ boolean;
begin
  select call_routing_on into on_ from agent_team_settings where id;
  select call_phone into ph from deedstone_agent_lines where agent_id = p_agent;
  return jsonb_build_object('team', agent_team_of(p_agent) is not null, 'routing_on', coalesce(on_, false),
    'number', n.phone, 'number_id', n.id, 'cell', ph,
    'ready', agent_team_of(p_agent) is not null and coalesce(on_, false) and n.id is not null and ph is not null);
end; $$;

-- deedstone_assign: a team agent's own dedicated number comes first, then the shared pool as before.
create or replace function public.deedstone_assign(p_agent uuid)
 returns deedstone_numbers language plpgsql security definer set search_path to 'public'
as $function$
declare
  n    public.deedstone_numbers;
  lim  int := (select daily_limit from deedstone_settings());
  need int;
  full_ boolean := false;
begin
  if p_agent is null then return null; end if;
  n := team_number_of(p_agent);
  if n.id is not null then return n; end if;
  select x.* into n from deedstone_agent_lines l join deedstone_numbers x on x.id = l.number_id
   where l.agent_id = p_agent and x.active and x.pool = 'main';
  if n.id is not null then return n; end if;
  perform pg_advisory_xact_lock(hashtext('deedstone_assign'));
  need := deedstone_agent_load(p_agent);
  select x.* into n from deedstone_numbers x
   where x.active and x.pool = 'main' and deedstone_number_load(x.id) + need <= lim
   order by x.sort, x.created_at limit 1;
  if n.id is null then
    full_ := true;
    select x.* into n from deedstone_numbers x where x.active and x.pool = 'main'
     order by deedstone_number_load(x.id), x.sort, x.created_at limit 1;
  end if;
  if n.id is null then return null; end if;
  insert into deedstone_agent_lines (agent_id, number_id, assigned_at) values (p_agent, n.id, now())
  on conflict (agent_id) do update set number_id = excluded.number_id, assigned_at = now(), updated_at = now();
  if full_ then
    perform route_notify_admins('deedstone_number_hot', 'Every Kinward number is full',
      'A new agent was put on ' || n.phone || '. Add a Kinward number in Settings.', '/admin/settings?tab=numbers',
      'deedstone_full:' || deedstone_day(now())::text);
  end if;
  return n;
end;
$function$;

-- deedstone_call_connect: also takes a call-through that's waiting for the agent's dial.
create or replace function public.deedstone_call_connect(p_call uuid)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare c deedstone_calls; chk record;
begin
  select * into c from deedstone_calls where id = p_call for update;
  if c.id is null or c.status not in ('dial_wait', 'calling_agent', 'agent_on') then return jsonb_build_object('ok', false, 'reason', 'gone'); end if;
  if c.status = 'dial_wait' and c.dial_by < now() then
    update deedstone_calls set status = 'ended', end_reason = 'dial_late', ended_at = now() where id = p_call;
    return jsonb_build_object('ok', false, 'reason', 'gone');
  end if;
  select * into chk from predial_eval(c.client_phone, c.state, c.lead_id, 'call', now(), c.policy_id, false);
  if not chk.ok then
    update deedstone_calls set status = 'ended', end_reason = 'predial_' || chk.reason, ended_at = now() where id = p_call;
    return jsonb_build_object('ok', false, 'reason', chk.reason);
  end if;
  update deedstone_calls set status = 'calling_client', agent_on_at = coalesce(agent_on_at, now()) where id = p_call;
  perform predial_log_attempt(c.client_phone, c.lead_id, c.policy_id, null, c.agent_id);
  return jsonb_build_object('ok', true, 'from', c.from_number, 'client_phone', c.client_phone, 'name', c.client_name,
                            'conference', c.conference);
end;
$function$;

-- Tap Call (team agent): the pre-dial check now, then the client waits 60 s for the agent's dial. Last tap wins.
create or replace function public.team_call_intent(p_agent uuid, p_lead uuid, p_policy uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb := team_routing_for(p_agent); b jsonb; id_ uuid;
begin
  if not coalesce((r->>'ready')::boolean, false) then
    return jsonb_build_object('ok', false, 'reason', case when not (r->>'team')::boolean then 'not_team'
      when not (r->>'routing_on')::boolean then 'routing_off' when r->>'number' is null then 'no_team_number' else 'no_agent_phone' end);
  end if;
  update deedstone_calls set status = 'ended', end_reason = 'replaced', ended_at = now()
   where agent_id = p_agent and status = 'dial_wait';
  b := deedstone_call_begin(p_agent, p_lead, p_policy);
  if not coalesce((b->>'ok')::boolean, false) then return b; end if;
  id_ := (b->>'call_id')::uuid;
  update deedstone_calls set status = 'dial_wait', dial_by = now() + interval '60 seconds', conference = 'team-' || id_,
         team_id = agent_team_of(p_agent)
   where id = id_;
  return b || jsonb_build_object('dial', r->>'number', 'conference', 'team-' || id_);
end; $$;

-- The agent's dial reached their number. From must be their confirmed cell; the newest waiting client is taken.
create or replace function public.team_through_take(p_from text, p_to text, p_call_sid text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n deedstone_numbers; ph text; c deedstone_calls; r jsonb;
begin
  select * into n from deedstone_numbers where phone = sms_e164(p_to) and pool = 'team' and active;
  if n.id is null then return jsonb_build_object('team_number', false); end if;
  select call_phone into ph from deedstone_agent_lines where agent_id = n.agent_id;
  if ph is null or ph <> sms_e164(p_from) then return jsonb_build_object('team_number', true, 'agent', false, 'agent_id', n.agent_id); end if;
  select * into c from deedstone_calls where agent_id = n.agent_id and status = 'dial_wait' and dial_by >= now()
   order by created_at desc limit 1 for update;
  if c.id is null then return jsonb_build_object('team_number', true, 'agent', true, 'pending', false); end if;
  update deedstone_calls set agent_call_sid = p_call_sid where id = c.id;
  r := deedstone_call_connect(c.id);
  return jsonb_build_object('team_number', true, 'agent', true, 'pending', true, 'call_id', c.id) || r;
end; $$;

-- A call in to a team number from anyone but the agent: who it is, whether the agent can take it, and where it
-- goes if they don't (voicemail, or the servicing team for Servicing agents who picked that).
create or replace function public.team_inbound_start(p_call_sid text, p_caller text, p_to text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n deedstone_numbers; e text := sms_e164(p_caller); dl deedstone_agent_lines; pol policies; lead uuid; nm text;
        c deedstone_calls; id_ uuid; go boolean;
begin
  select * into n from deedstone_numbers where phone = sms_e164(p_to) and pool = 'team' and active;
  if n.id is null then return jsonb_build_object('team_number', false); end if;
  select * into c from deedstone_calls where inbound_sid = p_call_sid;
  if c.id is not null then
    return jsonb_build_object('team_number', true, 'call_id', c.id, 'conference', c.conference, 'again', true);
  end if;
  select * into dl from deedstone_agent_lines where agent_id = n.agent_id;
  if e is not null then
    select * into pol from policies where agent_id = n.agent_id and sms_e164(client_phone) = e order by created_at desc limit 1;
    if pol.id is not null then nm := trim(pol.client_first_name || ' ' || pol.client_last_name);
    else
      select id, coalesce(contact_name, business_name) into lead, nm from leads
       where assigned_rep_id = n.agent_id and sms_e164(phone) = e order by created_at desc limit 1;
    end if;
  end if;
  go := dl.call_phone is not null and agent_in_working_hours(n.agent_id, now());
  insert into deedstone_calls (agent_id, lead_id, policy_id, number_id, from_number, agent_phone, client_phone, client_name, state,
                               status, direction, team_id, inbound_sid)
  values (n.agent_id, lead, pol.id, n.id, n.phone, dl.call_phone, coalesce(e, 'unknown'), nm, pol.state,
          case when go then 'ringing_agent' else 'ended' end, 'in', agent_team_of(n.agent_id), p_call_sid)
  returning id into id_;
  update deedstone_calls set conference = 'team-' || id_, end_reason = case when go then null else 'after_hours' end,
         ended_at = case when go then null else now() end where id = id_;
  insert into deedstone_number_use (number_id, kind, agent_id, ref) values (n.id, 'team_in', n.agent_id, p_call_sid);
  return jsonb_build_object('team_number', true, 'call_id', id_, 'conference', 'team-' || id_, 'ring', go,
    'agent_phone', dl.call_phone, 'name', nm, 'number', n.phone,
    'missed_to', case when dl.missed_to = 'servicing' and servicing_active(n.agent_id) then 'servicing' else 'voicemail' end,
    'agent_name', (select split_part(coalesce(nullif(btrim(full_name), ''), 'Your agent'), ' ', 1) from profiles where id = n.agent_id));
end; $$;

-- A voicemail left on a team number: on the call row, and the agent is told.
create or replace function public.team_voicemail_saved(p_call uuid, p_recording_sid text, p_secs int) returns void
language plpgsql security definer set search_path = public as $$
declare c deedstone_calls;
begin
  update deedstone_calls set voicemail_sid = p_recording_sid, voicemail_secs = p_secs where id = p_call returning * into c;
  if c.id is null then return; end if;
  perform notify(c.agent_id, 'team_voicemail', 'Voicemail from ' || coalesce(nullif(c.client_name, ''), c.client_phone),
    coalesce(p_secs, 0) || ' second message on your Kinward number.', '/messages?tab=kinward', true, 'team_vm:' || c.id,
    jsonb_build_object('call_id', c.id));
end; $$;

-- A text to a team number: kept for the agent (portal Messages) + a push. Returns null when it isn't a team number.
create or replace function public.team_text_in(p_to text, p_from text, p_body text, p_sid text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n deedstone_numbers; e text := sms_e164(p_from); pol policies; lead uuid; nm text; tid uuid;
begin
  select * into n from deedstone_numbers where phone = sms_e164(p_to) and pool = 'team' and active;
  if n.id is null or n.agent_id is null then return null; end if;
  if e is not null then
    select * into pol from policies where agent_id = n.agent_id and sms_e164(client_phone) = e order by created_at desc limit 1;
    if pol.id is not null then nm := trim(pol.client_first_name || ' ' || pol.client_last_name);
    else
      select id, coalesce(contact_name, business_name) into lead, nm from leads
       where assigned_rep_id = n.agent_id and sms_e164(phone) = e order by created_at desc limit 1;
    end if;
  end if;
  insert into team_number_texts (agent_id, number_id, from_phone, name, lead_id, policy_id, body, message_sid)
  values (n.agent_id, n.id, coalesce(e, left(p_from, 20)), nm, lead, pol.id, left(coalesce(nullif(btrim(p_body), ''), '(empty text)'), 1600), p_sid)
  on conflict (message_sid) do nothing
  returning id into tid;
  if tid is not null then
    perform notify(n.agent_id, 'team_text', 'Text from ' || coalesce(nullif(nm, ''), e, 'a number'), left(p_body, 140),
      '/messages?tab=kinward', true, 'team_text:' || tid, jsonb_build_object('text_id', tid));
  end if;
  return jsonb_build_object('ok', true, 'id', tid, 'agent_id', n.agent_id);
end; $$;

-- The agent's own line: their number, cell, where missed calls go, and their texts + voicemails.
create or replace function public.my_team_line() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); r jsonb; dl deedstone_agent_lines;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  r := team_routing_for(me);
  select * into dl from deedstone_agent_lines where agent_id = me;
  return r || jsonb_build_object('missed_to', coalesce(dl.missed_to, 'voicemail'), 'servicing', servicing_active(me),
    'texts', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'from', t.from_phone, 'name', t.name, 'body', t.body,
                         'at', t.created_at, 'read', t.read_at is not null, 'lead_id', t.lead_id, 'policy_id', t.policy_id) order by t.created_at desc)
                       from (select * from team_number_texts where agent_id = me order by created_at desc limit 100) t), '[]'::jsonb),
    'voicemails', coalesce((select jsonb_agg(jsonb_build_object('call_id', c.id, 'from', c.client_phone, 'name', c.client_name,
                         'secs', c.voicemail_secs, 'at', c.created_at) order by c.created_at desc)
                       from (select * from deedstone_calls where agent_id = me and voicemail_sid is not null order by created_at desc limit 50) c), '[]'::jsonb));
end; $$;

create or replace function public.team_line_missed_set(p_to text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or agent_team_of(me) is null then raise exception 'Team agents only' using errcode = '42501'; end if;
  if p_to not in ('voicemail', 'servicing') then raise exception 'Pick voicemail or servicing' using errcode = '22023'; end if;
  if p_to = 'servicing' and not servicing_active(me) then raise exception 'Servicing isn''t on your plan' using errcode = 'P0001', hint = 'no_servicing'; end if;
  insert into deedstone_agent_lines (agent_id, missed_to) values (me, p_to)
  on conflict (agent_id) do update set missed_to = excluded.missed_to, updated_at = now();
  return jsonb_build_object('ok', true, 'missed_to', p_to);
end; $$;

create or replace function public.team_texts_read() returns void
language sql security definer set search_path = public as $$
  update team_number_texts set read_at = now() where agent_id = auth.uid() and read_at is null
$$;

-- The leader's live list: team calls happening now (no notifications: Brayden, Dec 3).
create or replace function public.team_live_calls() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := agent_team_led_by(auth.uid());
begin
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'agent_id', c.agent_id,
           'agent', coalesce(nullif(btrim(p.full_name), ''), 'Agent'), 'client', split_part(coalesce(nullif(c.client_name, ''), 'Client'), ' ', 1),
           'direction', c.direction, 'status', c.status, 'since', coalesce(c.connected_at, c.created_at),
           'coach_mode', case when c.coach_id = auth.uid() then c.coach_mode end) order by c.created_at)
    from deedstone_calls c join profiles p on p.id = c.agent_id
   where c.team_id = tid and c.conference is not null and c.status in ('calling_client', 'ringing_agent', 'live')
     and c.created_at > now() - interval '3 hours'), '[]'::jsonb);
end; $$;

-- Service: may this user coach this call? Gives the conference and the agent's leg (Whisper needs it).
create or replace function public.team_coach_check(p_user uuid, p_call uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c deedstone_calls; tid uuid := agent_team_led_by(p_user);
begin
  select * into c from deedstone_calls where id = p_call;
  if c.id is null or tid is null or c.team_id is distinct from tid or c.agent_id = p_user then
    return jsonb_build_object('ok', false, 'reason', 'not_yours');
  end if;
  if c.status not in ('calling_client', 'ringing_agent', 'live') or c.conference is null then
    return jsonb_build_object('ok', false, 'reason', 'ended');
  end if;
  return jsonb_build_object('ok', true, 'conference', c.conference, 'agent_call_sid', c.agent_call_sid, 'status', c.status);
end; $$;

-- 7. Admin: the Teams page ------------------------------------------------------------------------------------------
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
             from agent_teams t join profiles lp on lp.id = t.leader_id), '[]'::jsonb),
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
        from agent_team_members m join profiles p on p.id = m.agent_id
        cross join lateral (
          select count(*) filter (where c.created_at > now() - interval '30 days' and c.direction = 'out') n,
                 count(*) filter (where c.created_at > now() - interval '30 days' and c.direction = 'out' and c.connected_at is not null) answered,
                 round(coalesce(sum(extract(epoch from (coalesce(c.ended_at, now()) - c.connected_at)) / 60.0)
                   filter (where c.connected_at is not null and (c.created_at at time zone 'America/Chicago')::date >= m0), 0))::int mins
            from deedstone_calls c where c.agent_id = p.id and c.conference is not null) cs) s), '[]'::jsonb),
    'agents', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), p.email)) order by p.full_name)
             from profiles p where p.role::text = 'agent' and coalesce(p.is_active, true) and not coalesce(p.is_demo, false)
               and p.deleted_at is null), '[]'::jsonb),
    -- One team-call minute: agent leg in + client leg out + two conference seats; a coach adds an in leg + a seat.
    'cost', jsonb_build_object('per_min', s.cost_in_min + s.cost_out_min + 2 * s.cost_conf_min,
                               'coach_per_min', s.cost_in_min + s.cost_conf_min, 'number_month', s.cost_number_month));
end; $$;

create or replace function public.admin_team_settings_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cents text[] := array['delivered_cents', 'leads_monthly_cents', 'setup_fee_cents', 'servicing_cents', 'servicing_step_cents'];
        k text; before jsonb;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select to_jsonb(s) into before from agent_team_settings s where id;
  foreach k in array cents loop
    if p ? k and (jsonb_typeof(p->k) <> 'number' or (p->>k)::numeric <> floor((p->>k)::numeric)) then
      raise exception 'Whole cents only (%)', k using errcode = '22023';
    end if;
  end loop;
  update agent_team_settings set
    delivered_cents = coalesce((p->>'delivered_cents')::int, delivered_cents),
    leads_monthly_cents = coalesce((p->>'leads_monthly_cents')::int, leads_monthly_cents),
    setup_fee_cents = coalesce((p->>'setup_fee_cents')::int, setup_fee_cents),
    servicing_cents = coalesce((p->>'servicing_cents')::int, servicing_cents),
    servicing_step_cents = coalesce((p->>'servicing_step_cents')::int, servicing_step_cents),
    servicing_cap_clients = case when p ? 'servicing_cap_clients' then nullif(p->>'servicing_cap_clients', '')::int else servicing_cap_clients end,
    call_routing_on = coalesce((p->>'call_routing_on')::boolean, call_routing_on),
    auto_numbers = coalesce((p->>'auto_numbers')::boolean, auto_numbers),
    updated_at = now()
   where id;
  insert into agent_team_log (what, by_id, detail) values ('settings', auth.uid(), jsonb_build_object('before', before, 'change', p));
  return jsonb_build_object('ok', true);
end; $$;

-- Service (team-numbers): record a number bought for a team agent, and its registration.
create or replace function public.team_number_saved(p_agent uuid, p_phone text, p_twilio_sid text) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  update deedstone_numbers set active = false, updated_at = now() where pool = 'team' and agent_id = p_agent and active and phone <> p_phone;
  insert into deedstone_numbers (phone, label, caller_name, pool, agent_id, twilio_sid, active)
  values (p_phone, left('Team line: ' || coalesce((select full_name from profiles where id = p_agent), 'agent'), 60), 'KINWARD PROTECT',
          'team', p_agent, p_twilio_sid, true)
  on conflict (phone) do update set pool = 'team', agent_id = excluded.agent_id, twilio_sid = excluded.twilio_sid, active = true, updated_at = now()
  returning id into id_;
  insert into agent_team_log (team_id, agent_id, what, detail) values (agent_team_of(p_agent), p_agent, 'number', jsonb_build_object('phone', p_phone));
  return id_;
end; $$;

create or replace function public.team_number_registration(p_number uuid, p_reg jsonb) returns void
language sql security definer set search_path = public as $$
  update deedstone_numbers set registration = registration || coalesce(p_reg, '{}'::jsonb), registration_at = now(), updated_at = now()
   where id = p_number
$$;

-- 8. Notification types ---------------------------------------------------------------------------------------------
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort)
select v.type, array['agent'], v.label, false, null, true, true, false, true, coalesce((select max(sort) from public.notification_types), 0) + v.n
  from (values ('team_join_request', 'Someone asked to join your team', 1), ('team_joined', 'Team changes', 2),
               ('team_text', 'A text to your Kinward number', 3), ('team_voicemail', 'A voicemail on your Kinward number', 4)) v(type, label, n)
 where not exists (select 1 from public.notification_types t where t.type = v.type);

-- 9. Grants ---------------------------------------------------------------------------------------------------------
do $$
declare f text;
begin
  -- Signed-in users (each checks who's calling inside).
  foreach f in array array[
    'public.admin_team_leader_set(uuid, boolean, text)', 'public.admin_team_member_set(uuid, uuid)', 'public.my_team()',
    'public.team_request_join(uuid)', 'public.team_request_cancel()', 'public.team_requests()', 'public.team_decide(uuid, boolean)',
    'public.team_stats(integer)', 'public.my_team_line()', 'public.team_line_missed_set(text)', 'public.team_texts_read()',
    'public.team_live_calls()', 'public.admin_teams()', 'public.admin_team_settings_save(jsonb)', 'public.reactivation_terms()',
    'public.reactivation_create(text, jsonb, boolean, text, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- Server only (edge functions, the billing engine).
  foreach f in array array[
    'public.agent_team_of(uuid)', 'public.agent_team_led_by(uuid)', 'public.agent_team_book(jsonb)', 'public.billing_book_for(uuid, date)',
    'public.reactivation_settings_for(uuid)', 'public.reactivation_deliver(uuid, text)',
    'public.reactivation_deliver_text(uuid, text, timestamp with time zone)', 'public.agent_team_put(uuid, uuid, text, uuid)',
    'public.team_number_of(uuid)', 'public.team_routing_for(uuid)', 'public.deedstone_assign(uuid)', 'public.deedstone_call_connect(uuid)',
    'public.team_call_intent(uuid, uuid, uuid)', 'public.team_through_take(text, text, text)', 'public.team_inbound_start(text, text, text)',
    'public.team_voicemail_saved(uuid, text, integer)', 'public.team_text_in(text, text, text, text)', 'public.team_coach_check(uuid, uuid)',
    'public.team_number_saved(uuid, text, text)', 'public.team_number_registration(uuid, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
