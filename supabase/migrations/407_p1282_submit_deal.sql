-- 407_p1282_submit_deal.sql — P1282: Submit a deal. One short form for any sale; the deal bot posts it in Discord and WhatsApp.
--
--   * deals: one row per submitted deal, with an id made on the phone or computer, so a double tap or a bad connection is one deal.
--   * A tapped lead is marked Sold and gets a client. Anyone else is a new client who carries the AP. Same name alone never joins two people.
--   * Waiting on the carrier counts nowhere and posts nowhere: deal_facts() keeps it out of every total until it's approved, and the
--     day it's approved is the day it counts for. The call sheet's own "Waiting on the carrier" follows the same rule now.
--   * deal_wa: what the bot posts in the WhatsApp group. Claimed one at a time with the message's id saved first, so a restart
--     never sends twice. 20 seconds apart, 60 a day, 12 hours late at most, only in the one group whose id is saved here.
--   * deal_teams: two switches per team, both off. The form, and the bot's posting.
-- Never here: health answers, birth dates, Social Security or bank numbers. The WhatsApp words never name the client.

-- 1. Tables: read and written through functions only ----------------------------------------------------------------------------
create table if not exists public.deal_teams (
  team_id    uuid primary key references public.agent_teams(id) on delete cascade,
  form_on    boolean not null default false,
  form_at    timestamptz,                                                  -- when the form went on: older typed deals get no "tap Submit" tip
  wa_on      boolean not null default false,
  wa_group   text check (wa_group is null or wa_group ~ '^[0-9-]{8,40}@g\.us$'),
  updated_at timestamptz not null default now(),
  check (not wa_on or wa_group is not null)
);
create table if not exists public.deals (
  id            uuid primary key,
  agent_id      uuid not null references public.profiles(id) on delete cascade,
  team_id       uuid references public.agent_teams(id) on delete set null,
  status        text not null default 'waiting' check (status in ('waiting', 'approved', 'taken_back')),
  first         text check (length(first) <= 80),
  last          text check (length(last) <= 80),
  phone         text,
  ap            numeric not null check (ap > 0 and ap <= 10000000),
  carrier       text not null check (length(carrier) <= 60),
  product       text check (length(product) <= 60),
  policy_number text check (length(policy_number) <= 40),
  draft_date    date,
  at            timestamptz,                                               -- the moment it counts for (approved, or their WhatsApp post)
  lead_id       uuid references public.leads(id) on delete set null,
  lead_was      jsonb,                                                     -- the lead before, so taking the deal back puts it right
  policy_id     uuid references public.policies(id) on delete set null,
  made_policy   boolean not null default false,
  made_lead     boolean not null default false,
  win_id        uuid references public.team_wins(id) on delete set null,
  reminded_at   timestamptz,
  taken_at      timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (status <> 'approved' or (draft_date is not null and at is not null))
);
create index if not exists deals_agent_idx on public.deals (agent_id, created_at desc);
create index if not exists deals_lead_idx on public.deals (lead_id) where lead_id is not null;
create index if not exists deals_policy_idx on public.deals (policy_id) where policy_id is not null;
create index if not exists deals_win_idx on public.deals (win_id) where win_id is not null;
create table if not exists public.deal_wa (
  deal_id    uuid primary key references public.deals(id) on delete cascade,
  team_id    uuid not null references public.agent_teams(id) on delete cascade,
  state      text not null default 'waiting' check (state in ('waiting', 'sending', 'sent', 'skipped', 'unsure', 'deleted')),
  why        text,                                                         -- skipped: 'typed' | 'late' | 'taken_back' | 'failed'
  doing      text check (doing in ('post', 'edit', 'delete')),
  boot       text,                                                         -- which run of the bot has it
  wa_id      text,                                                         -- the message's id, saved before it's sent
  jid        text,
  said       text,
  tries      int not null default 0,
  queued_at  timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at    timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists deal_wa_open_idx on public.deal_wa (team_id, state, queued_at);
create table if not exists public.deal_tips (agent_id uuid primary key references public.profiles(id) on delete cascade, at timestamptz not null default now());
do $$
declare t text;
begin
  foreach t in array array['deal_teams', 'deals', 'deal_wa', 'deal_tips'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
comment on table public.deals is 'P1282: deals agents submitted. Private: read only through my_deals() and the deal_ functions.';
comment on table public.deal_wa is 'P1282: the bot''s WhatsApp posts, one per deal. A row in ''unsure'' is never sent again.';
alter table public.team_wins drop constraint if exists team_wins_deleted_why_check;
alter table public.team_wins add constraint team_wins_deleted_why_check check (deleted_why is null or deleted_why in ('leader', 'admin', 'sender', 'edited', 'agent'));

insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select 'deal', array['agent'], 'Your submitted deals', false, null, true, true, false, true, coalesce((select max(sort) from public.notification_types), 0) + 1, true
 where not exists (select 1 from public.notification_types where type = 'deal');

-- 2. Small answers --------------------------------------------------------------------------------------------------------------
create or replace function public.deal_team(p_user uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select t.id from agent_teams t join deal_teams d on d.team_id = t.id and d.form_on join profiles p on p.id = p_user
   where t.active and p.role::text = 'agent' and coalesce(p.is_active, true) and p.deleted_at is null
     and not (p.signup_source = 'self' and not (billing_paid(p.id) or leads_active(p.id)))      -- the portal is still locked for them (is_locked_self_signup)
     and (t.leader_id = p_user or exists (select 1 from agent_team_members m where m.team_id = t.id and m.agent_id = p_user))
   order by (t.leader_id = p_user) desc, t.created_at limit 1
$$;
create or replace function public.deal_me() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if deal_team(auth.uid()) is null then raise exception 'Submit a deal isn''t on for you yet' using errcode = '42501', hint = 'off'; end if;
  return auth.uid();
end; $$;
-- 123-45-6789, however it's spaced. A plain 9-digit policy number is fine.
create or replace function public.deal_ssn(p text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(translate(p, U&'\2010\2011\2012\2013\2014\00A0', '----- ') ~ '(^|[^0-9])[0-9]{3}\s*[-. ]\s*[0-9]{2}\s*[-. ]\s*[0-9]{4}([^0-9]|$)', false)
$$;
create or replace function public.deal_serves(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select has_servicing from profiles where id = p_user), false) and coalesce((select submit_live from app_settings where id = 1), false)
$$;
-- What the bot says in WhatsApp. Never the client's name, or anything about them.
create or replace function public.deal_wa_text(d deals) returns text
language sql stable security definer set search_path = public as $$
  select concat_ws(E'\n', U&'\+01F389 New deal', coalesce(nullif(left(btrim(regexp_replace(p.full_name, '\s+', ' ', 'g')), 60), ''), 'Agent'),
           '$' || case when d.ap = trunc(d.ap) then to_char(d.ap, 'FM999,999,990') else to_char(d.ap, 'FM999,999,990.00') end || ' AP',
           'Drafts ' || to_char(d.draft_date, 'FMMon FMDD'), d.carrier, 'Submitted in Ohvara')
    from profiles p where p.id = d.agent_id
$$;
-- Every sale from a deal or a call sheet: is it still waiting on the carrier, and when does it count for.
create or replace function public.deal_facts() returns table (lead_id uuid, policy_id uuid, waiting boolean, at timestamptz)
language sql stable security definer set search_path = public as $$
  select x.lead_id, x.policy_id, bool_and(x.waiting), min(x.at) from (
    select d.lead_id, case when d.lead_id is null then d.policy_id end policy_id, d.status = 'waiting' waiting, d.at from deals d where d.status <> 'taken_back'
    union all
    select s.lead_id, case when s.lead_id is null then s.policy_id end, s.sale ->> 'approved' = 'false',
           case when s.sale ->> 'approved' = 'true' then coalesce((select w.posted_at from team_wins w where w.id = s.win_id), (s.sale ->> 'approved_at')::timestamptz) end
      from call_sheets s where s.status = 'sold' and s.erased_at is null and s.sale is not null) x
   where x.lead_id is not null or x.policy_id is not null group by 1, 2
$$;

create or replace function public.deal_json(d deals) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', d.id, 'status', d.status, 'first', d.first, 'last', d.last, 'phone', d.phone, 'ap', d.ap, 'carrier', d.carrier, 'product', d.product,
           'policy_number', d.policy_number, 'draft', d.draft_date, 'at', d.at, 'lead_id', d.lead_id, 'policy_id', d.policy_id, 'created_at', d.created_at,
           'to_service', d.policy_id is null and d.status <> 'taken_back' and deal_serves(d.agent_id) and not exists (select 1 from leads l where l.id = d.lead_id and l.client_policy_id is not null),
           'discord', (select case when w.id is null then 'off' when d.status = 'waiting' then 'waiting' when w.discord_state = 'posted' then 'posted'
                                   when exists (select 1 from team_wins o where o.twin = w.id and o.deleted_at is null) then 'typed' when w.discord_state = 'pending' then 'posting' else 'off' end
                         from (select 1) one left join team_wins w on w.id = d.win_id and w.deleted_at is null),
           'whatsapp', (select case when a.deal_id is null then case when t.wa_on and d.status = 'waiting' then 'waiting' when t.wa_on then 'none' else 'off' end
                                    when a.state = 'sent' then 'posted' when a.state in ('waiting', 'sending') then case when bot.up then 'posting' else 'later' end
                                    when a.state = 'skipped' and a.why = 'typed' then 'typed' else a.state end
                          from (select 1) one left join deal_wa a on a.deal_id = d.id left join deal_teams t on t.team_id = d.team_id
                               left join lateral (select coalesce((select b.value ->> 'whatsapp' = 'open' and (b.value ->> 'at')::timestamptz > now() - interval '4 minutes' from team_bot_state b where b.key = 'heartbeat'), false) up) bot on true),
           'whatsapp_text', case when d.draft_date is not null then deal_wa_text(d) end)
$$;

-- 3. The two posts ----------------------------------------------------------------------------------------------------------------
-- An approved deal goes in the bot's list, only for a team whose posting is on.
create or replace function public.deal_wa_put(d deals) returns void
language sql security definer set search_path = public as $$
  insert into deal_wa (deal_id, team_id, state, why)
  select d.id, d.team_id, case when y.typed then 'skipped' else 'waiting' end, case when y.typed then 'typed' end
    from deal_teams t, lateral (select exists (select 1 from team_wins o where o.twin = d.win_id and o.deleted_at is null) typed) y
   where t.team_id = d.team_id and t.wa_on and d.status = 'approved'
  on conflict (deal_id) do nothing
$$;

-- 4. Submit -------------------------------------------------------------------------------------------------------------------------
-- What was typed, checked. Errors carry the box they're about (hint).
create or replace function public.deal_read(p jsonb) returns jsonb
language plpgsql stable set search_path = public as $$
declare k text; f text := left(nullif(btrim(regexp_replace(coalesce(p ->> 'first', ''), '\s+', ' ', 'g')), ''), 80); l text := left(nullif(btrim(regexp_replace(coalesce(p ->> 'last', ''), '\s+', ' ', 'g')), ''), 80);
        ph text := nullif(btrim(coalesce(p ->> 'phone', '')), ''); a numeric; car text := left(nullif(btrim(coalesce(p ->> 'carrier', '')), ''), 60);
        prod text := left(nullif(btrim(coalesce(p ->> 'product', '')), ''), 60); num text := nullif(btrim(coalesce(p ->> 'policy_number', '')), ''); dr date;
begin
  foreach k in array array['first', 'last', 'phone', 'ap', 'carrier', 'product', 'policy_number', 'draft'] loop
    if deal_ssn(p ->> k) then raise exception 'That looks like a Social Security number. It never goes in Ohvara' using errcode = '22023', hint = k; end if;
  end loop;
  if f is null then raise exception 'Add their first name' using errcode = '22023', hint = 'first'; end if;
  if l is null then raise exception 'Add their last name' using errcode = '22023', hint = 'last'; end if;
  if ph is not null then
    ph := sms_e164(ph);
    if ph is null then raise exception 'That phone number needs 10 digits' using errcode = '22023', hint = 'phone'; end if;
  end if;
  begin a := round((p ->> 'ap')::numeric, 2); exception when others then a := null; end;
  if a is null or a <= 0 then raise exception 'Add the annual premium (AP)' using errcode = '22023', hint = 'ap'; end if;
  if a >= 1000000 then raise exception 'That AP looks too big. Check it' using errcode = '22023', hint = 'ap'; end if;
  if car is null then raise exception 'Pick the carrier' using errcode = '22023', hint = 'carrier'; end if;
  if length(num) > 40 then raise exception 'Check the policy number' using errcode = '22023', hint = 'policy_number'; end if;
  if (p ->> 'draft') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then begin dr := (p ->> 'draft')::date; exception when others then dr := null; end; end if;
  if dr is not null and (dr < current_date - 60 or dr > current_date + 400) then raise exception 'Check the first draft date' using errcode = '22023', hint = 'draft'; end if;
  return jsonb_build_object('first', f, 'last', l, 'phone', ph, 'ap', a, 'carrier', car, 'product', prod, 'policy_number', num, 'draft', dr);
end; $$;

create or replace function public.deal_mine(p_id uuid) returns deals
language plpgsql security definer set search_path = public as $$
declare me uuid := deal_me(); d deals;
begin
  perform pg_advisory_xact_lock(hashtextextended('deal:' || me::text, 0));
  select * into d from deals where id = p_id and agent_id = me for update;
  if d.id is null then raise exception 'That deal isn''t there any more' using errcode = 'P0002'; end if;
  return d;
end; $$;

create or replace function public.deal_submit(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := deal_me(); tid uuid := deal_team(auth.uid()); v jsonb; d deals; l leads; c policies; ok_ boolean := coalesce(p ->> 'approved', '') = 'true'; serv boolean := deal_serves(auth.uid());
        lid uuid; pid uuid; was jsonb; made_p boolean := false; made_l boolean := false; on_lead boolean := false; bot uuid; typed uuid; typed_at timestamptz; w uuid; nm text; n numeric;
begin
  if p_id is null then raise exception 'Try again' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('deal:' || me::text, 0));
  select * into d from deals where id = p_id;
  if d.id is not null then
    if d.agent_id <> me then raise exception 'Try again' using errcode = '22023'; end if;
    return deal_json(d) || jsonb_build_object('again', true);                    -- a double tap, or the phone sent it twice
  end if;
  if (select count(*) from deals where agent_id = me and created_at > now() - interval '1 hour') >= 40 then raise exception 'That''s a lot of deals in one hour. Try again later' using errcode = '54000'; end if;
  v := deal_read(p); n := (v ->> 'ap')::numeric;
  if ok_ and v ->> 'draft' is null then raise exception 'Add the first draft date' using errcode = '22023', hint = 'draft'; end if;
  nm := (v ->> 'first') || ' ' || (v ->> 'last');

  -- Who it is: the one they tapped. Nobody tapped: only somebody with this same phone AND first name is the same person.
  if (p ->> 'lead_id') ~ '^[0-9a-f-]{36}$' then select * into l from leads where id = (p ->> 'lead_id')::uuid and assigned_rep_id = me and lead_type <> 'cancellation' for update; end if;
  if (p ->> 'policy_id') ~ '^[0-9a-f-]{36}$' then select * into c from policies where id = (p ->> 'policy_id')::uuid and agent_id = me and archived_at is null for update; end if;
  if ((p ->> 'lead_id') is not null and l.id is null) or ((p ->> 'policy_id') is not null and c.id is null) then
    raise exception 'That person isn''t in your list any more. Pick them again' using errcode = '22023', hint = 'first'; end if;
  if l.id is null and c.id is null and v ->> 'phone' is not null then
    select x.* into l from leads x where x.assigned_rep_id = me and x.lead_type <> 'cancellation' and sms_e164(x.phone) = v ->> 'phone'
       and lower(split_part(btrim(coalesce(x.contact_name, '')), ' ', 1)) = lower(split_part(v ->> 'first', ' ', 1))
       and coalesce(x.outcome, '') not in ('sold', 'not_interested') and coalesce(x.inbound_stage, '') not in ('sold', 'lost') order by x.created_at desc limit 1 for update;
  end if;

  -- The lead, marked Sold. One that already has its result keeps it and the client carries the AP, unless they had marked this very sale.
  if l.id is not null then
    if l.outcome = 'sold' and l.outcome_at > now() - interval '7 days' and (l.sale_ap is null or l.sale_ap = n)
       and not exists (select 1 from deals x where x.lead_id = l.id and x.status <> 'taken_back') and not exists (select 1 from call_sheets s where s.lead_id = l.id and s.status = 'sold' and s.erased_at is null) then
      on_lead := true;
    else on_lead := not (coalesce(l.outcome, '') in ('sold', 'not_interested') or coalesce(l.inbound_stage, '') in ('sold', 'lost')); end if;
  elsif serv and c.id is null then                                               -- with Servicing, Submit a policy makes the client: hold the sale on a lead until then
    perform set_config('ohvara.call_sheet', 'on', true);
    insert into leads (business_name, contact_name, phone, lead_type, assigned_rep_id, inbound_stage, from_sheet, qualifier_answers)
    values ('Submitted deal', left(nm, 120), v ->> 'phone', 'general_life', me, 'met', true, '{"deal": true}'::jsonb) returning * into l;
    perform set_config('ohvara.call_sheet', '', true);
    made_l := true; on_lead := true;
  end if;
  if on_lead then
    lid := l.id;
    was := case when not made_l then jsonb_build_object('outcome', l.outcome, 'outcome_at', l.outcome_at, 'outcome_by', l.outcome_by, 'inbound_stage', l.inbound_stage, 'follow_up_at', l.follow_up_at, 'outcome_reason', l.outcome_reason,
             'sale_ap', l.sale_ap, 'sale_carrier', l.sale_carrier, 'sale_product', l.sale_product, 'sale_ap_at', l.sale_ap_at, 'client_policy_id', l.client_policy_id) end;
    update leads set outcome = 'sold', outcome_at = case when l.outcome = 'sold' then outcome_at else now() end, outcome_by = me, inbound_stage = 'sold', follow_up_at = null, outcome_reason = null,
                     sale_ap = n, sale_carrier = v ->> 'carrier', sale_product = v ->> 'product', sale_ap_at = now() where id = lid;
    if l.outcome is distinct from 'sold' then
      insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_id, actor_name, actor_role)
      select lid, me, 'outcome', 'Sold', jsonb_build_object('outcome', 'sold', 'from_stage', l.inbound_stage, 'deal', p_id), me, coalesce(nullif(btrim(full_name), ''), 'Unknown'), role::text from profiles where id = me;
    end if;
  end if;

  -- The client. A client they tapped who has no sale on them yet is used as is; a second policy is its own row, like every policy.
  if c.id is not null and c.sale_ap is null and (c.carrier_name is null or lower(c.carrier_name) = lower(v ->> 'carrier')) and c.policy_number is null then
    pid := c.id;
    update policies set sale_ap = case when not on_lead then n end, sale_product = case when not on_lead then v ->> 'product' end, carrier_name = v ->> 'carrier', policy_number = v ->> 'policy_number',
                        client_phone = coalesce(client_phone, v ->> 'phone') where id = pid;
  elsif not serv then
    if on_lead and l.client_policy_id is not null then select id into pid from policies where id = l.client_policy_id and agent_id = me and archived_at is null; end if;
    if pid is null then
      perform set_config('ohvara.call_sheet', 'on', true);
      insert into policies (agent_id, status, source, client_first_name, client_last_name, client_phone, client_city, state, carrier_name, policy_number, draft_day, fulfillment_assigned, sms_consent, sale_ap, sale_product)
      values (me, 'Submitted', 'call_sheet', v ->> 'first', v ->> 'last', coalesce(v ->> 'phone', sms_e164(c.client_phone), sms_e164(l.phone)), coalesce(c.client_city, l.city), coalesce(c.state, l.state), v ->> 'carrier', v ->> 'policy_number',
              extract(day from (v ->> 'draft')::date)::int, false, false, case when not on_lead then n end, case when not on_lead then v ->> 'product' end) returning id into pid;
      perform set_config('ohvara.call_sheet', '', true);
      made_p := true;
    end if;
  elsif not on_lead then                                                         -- Servicing, and a second policy for somebody they know: the client is made now
    perform set_config('ohvara.call_sheet', 'on', true);
    insert into policies (agent_id, status, source, client_first_name, client_last_name, client_phone, carrier_name, policy_number, draft_day, fulfillment_assigned, sms_consent, sale_ap, sale_product)
    values (me, 'Submitted', 'call_sheet', v ->> 'first', v ->> 'last', coalesce(v ->> 'phone', sms_e164(c.client_phone), sms_e164(l.phone)), v ->> 'carrier', v ->> 'policy_number', extract(day from (v ->> 'draft')::date)::int, false, false, n, v ->> 'product') returning id into pid;
    perform set_config('ohvara.call_sheet', '', true);
    made_p := true;
  end if;
  if on_lead and pid is not null then update leads set client_policy_id = coalesce(client_policy_id, pid) where id = lid; end if;

  -- The team's Discord card, only for the team the deal bot posts for. They typed it in WhatsApp first: that post stands, and it's approved.
  select t.id into bot from agent_teams t where t.id = team_bot_team(null) and t.id = tid and t.active;
  if bot is not null then
    select x.id, x.posted_at, coalesce(x.draft_date, (v ->> 'draft')::date) into typed, typed_at, d.draft_date from team_wins x where x.team_id = bot and x.source = 'whatsapp' and x.deleted_at is null and x.twin is null and x.ap = n
       and team_sender_agent(bot, x.sender_key) = me and x.posted_at > now() - interval '24 hours' order by x.posted_at desc limit 1;
    if typed is not null and coalesce((v ->> 'draft')::date, d.draft_date) is not null then ok_ := true; else typed := null; end if;
    insert into team_wins (team_id, source, source_msg_id, agent_id, carrier, product, ap, draft_date, posted_at, discord_state)
    values (bot, 'portal', 'deal:' || p_id, me, v ->> 'carrier', v ->> 'product', n, coalesce((v ->> 'draft')::date, d.draft_date), coalesce(typed_at, now()), case when typed is not null then 'gone' when ok_ then 'pending' else 'waiting' end) returning id into w;
    if typed is not null then update team_wins set twin = w, updated_at = now() where id = typed; end if;
  end if;

  insert into deals (id, agent_id, team_id, status, first, last, phone, ap, carrier, product, policy_number, draft_date, at, lead_id, lead_was, policy_id, made_policy, made_lead, win_id)
  values (p_id, me, tid, case when ok_ then 'approved' else 'waiting' end, v ->> 'first', v ->> 'last', coalesce(v ->> 'phone', sms_e164(l.phone), sms_e164(c.client_phone)), n, v ->> 'carrier', v ->> 'product', v ->> 'policy_number',
          coalesce((v ->> 'draft')::date, d.draft_date), case when ok_ then coalesce(typed_at, now()) end, lid, was, pid, made_p, made_l, w) returning * into d;
  perform deal_wa_put(d);
  return deal_json(d);
end; $$;

create or replace function public.deal_approved(p_id uuid, p_draft date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d deals := deal_mine(p_id);
begin
  if d.status = 'approved' then return deal_json(d); end if;
  if d.status = 'taken_back' then raise exception 'You took this deal back' using errcode = '55000'; end if;
  if p_draft is null then raise exception 'Add the first draft date' using errcode = '22023', hint = 'draft'; end if;
  if p_draft < current_date - 60 or p_draft > current_date + 400 then raise exception 'Check the first draft date' using errcode = '22023', hint = 'draft'; end if;
  update deals set status = 'approved', draft_date = p_draft, at = now(), updated_at = now() where id = d.id returning * into d;
  update team_wins set draft_date = p_draft, posted_at = now(), discord_state = 'pending', updated_at = now() where id = d.win_id and discord_state = 'waiting' and deleted_at is null;
  if d.made_policy then update policies set draft_day = extract(day from p_draft)::int where id = d.policy_id; end if;
  perform deal_wa_put(d);
  return deal_json(d);
end; $$;

create or replace function public.deal_change(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d deals := deal_mine(p_id); v jsonb;
begin
  if d.status = 'taken_back' then raise exception 'You took this deal back' using errcode = '55000'; end if;
  v := deal_read(p);
  if d.status = 'approved' and v ->> 'draft' is null then raise exception 'Add the first draft date' using errcode = '22023', hint = 'draft'; end if;
  update deals set first = v ->> 'first', last = v ->> 'last', phone = v ->> 'phone', ap = (v ->> 'ap')::numeric, carrier = v ->> 'carrier', product = v ->> 'product', policy_number = v ->> 'policy_number',
                   draft_date = (v ->> 'draft')::date, updated_at = now() where id = d.id returning * into d;
  -- the card first, so a typed post of the same deal still finds it
  update team_wins set ap = d.ap, carrier = d.carrier, product = d.product, draft_date = d.draft_date, discord_name = null, updated_at = now() where id = d.win_id and deleted_at is null;
  update team_wins set ap = d.ap, carrier = d.carrier, product = coalesce(d.product, product), draft_date = d.draft_date, discord_name = null, updated_at = now() where twin = d.win_id and deleted_at is null;
  if d.lead_id is not null then update leads set sale_ap = d.ap, sale_carrier = d.carrier, sale_product = d.product, sale_ap_at = now() where id = d.lead_id and outcome = 'sold'; end if;
  if d.made_lead then update leads set contact_name = left(d.first || ' ' || d.last, 120), phone = d.phone where id = d.lead_id and from_sheet; end if;
  -- "Add a phone": somebody who had none gets it; a number they already have is never changed from here
  if d.phone is not null then
    update leads set phone = d.phone where id = d.lead_id and nullif(btrim(phone), '') is null;
    update policies set client_phone = d.phone where id = d.policy_id and nullif(btrim(client_phone), '') is null;
  end if;
  if d.policy_id is not null then
    update policies set carrier_name = d.carrier, policy_number = coalesce(d.policy_number, policy_number), sale_ap = case when d.lead_id is null then d.ap end, sale_product = case when d.lead_id is null then d.product end where id = d.policy_id;
    if d.made_policy then update policies set client_first_name = d.first, client_last_name = d.last, client_phone = d.phone, draft_day = extract(day from d.draft_date)::int where id = d.policy_id; end if;
  end if;
  return deal_json(d);
end; $$;

-- Taken back: it counts nowhere, the cards come down, the lead is as it was. A client we made for it goes to the archive, never erased.
create or replace function public.deal_take_back(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d deals := deal_mine(p_id); w jsonb := d.lead_was;
begin
  if d.status = 'taken_back' then return deal_json(d); end if;
  update deals set status = 'taken_back', taken_at = now(), updated_at = now() where id = d.id returning * into d;
  update team_wins set deleted_at = now(), deleted_by = d.agent_id, deleted_why = 'agent', updated_at = now() where (id = d.win_id or twin = d.win_id) and deleted_at is null;
  update deal_wa set state = 'skipped', why = 'taken_back', updated_at = now() where deal_id = d.id and state = 'waiting';
  if d.lead_id is not null and w is not null then
    update leads set outcome = w ->> 'outcome', outcome_at = (w ->> 'outcome_at')::timestamptz, outcome_by = (w ->> 'outcome_by')::uuid, inbound_stage = w ->> 'inbound_stage', follow_up_at = (w ->> 'follow_up_at')::timestamptz,
           outcome_reason = w ->> 'outcome_reason', sale_ap = (w ->> 'sale_ap')::numeric, sale_carrier = w ->> 'sale_carrier', sale_product = w ->> 'sale_product', sale_ap_at = (w ->> 'sale_ap_at')::timestamptz,
           client_policy_id = case when d.made_policy and client_policy_id = d.policy_id then (w ->> 'client_policy_id')::uuid else client_policy_id end
     where id = d.lead_id and outcome = 'sold';
  elsif d.lead_id is not null then
    update leads set outcome = 'not_interested', outcome_reason = 'Deal taken back', inbound_stage = 'lost', sale_ap = null, client_policy_id = null where id = d.lead_id and from_sheet;
  end if;
  if d.policy_id is not null then
    if d.made_policy then update policies set archived_at = now(), sale_ap = null where id = d.policy_id and not coalesce(fulfillment_assigned, false);
    end if;
    update policies set sale_ap = null, sale_product = null where id = d.policy_id and d.lead_id is null;
  end if;
  return deal_json(d);
end; $$;

create or replace function public.deal_get(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select deal_json(d) from deals d where d.id = p_id and d.agent_id = auth.uid()
$$;
create or replace function public.my_deals() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  tid := deal_team(me);
  if tid is null then return jsonb_build_object('on', false, 'deals', '[]'::jsonb, 'sheets', '[]'::jsonb); end if;
  return jsonb_build_object('on', true, 'name', (select full_name from profiles where id = me), 'servicing', deal_serves(me),
    'discord', tid = team_bot_team(null), 'whatsapp', coalesce((select wa_on from deal_teams where team_id = tid), false),
    'deals', coalesce((select jsonb_agg(deal_json(d) order by d.created_at desc) from deals d where d.agent_id = me and d.status <> 'taken_back' and d.first is not null and (d.status = 'waiting' or d.created_at > now() - interval '90 days')), '[]'::jsonb),
    -- sold on a call sheet and still waiting on the carrier: the same list, the same button
    'sheets', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'sheet', true, 'status', 'waiting', 'first', split_part(s.info ->> 'name', ' ', 1), 'last', btrim(substr(s.info ->> 'name', length(split_part(s.info ->> 'name', ' ', 1)) + 1)),
                 'ap', s.sale -> 'ap', 'carrier', s.sale ->> 'carrier', 'draft', s.sale ->> 'draft', 'created_at', s.done_at) order by s.done_at desc)
               from call_sheets s where s.agent_id = me and s.status = 'sold' and s.erased_at is null and s.sale ->> 'approved' = 'false'), '[]'::jsonb));
end; $$;

-- 5. Leaderboard card: the member page's own numbers, without its feed and chart ---------------------------------------------------
create or replace function public.my_team_place() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if agent_team_of(auth.uid()) is null or deal_team(auth.uid()) is null then return null; end if;      -- the card comes on with the team's form
  begin p := team_member_page(); exception when insufficient_privilege or raise_exception then return null; end;
  return p - 'wins' - 'trend';
end; $$;

-- A deal's sale in the call sheet's shape, for Pay.
create or replace function public.deal_sale(p_agent uuid, p_lead uuid, p_policy uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object('ap', d.ap, 'carrier', d.carrier, 'product', d.product, 'policy_number', d.policy_number, 'draft', d.draft_date, 'approved', d.status = 'approved'))
    from deals d where d.agent_id = p_agent and d.status <> 'taken_back' and (d.lead_id = p_lead or d.policy_id = p_policy) order by d.created_at desc limit 1
$$;

-- 6. Every count leaves out what's still waiting -----------------------------------------------------------------------------------
do $$
declare r record; src text; was text; now_ text := '';
begin
  for r in select x.*, lead(x.fn) over (order by x.n) as next_fn from (select v.*, row_number() over () n from (values
    ('public.team_sales_all(uuid)',
      'select ''L'' || l.id pid, l.assigned_rep_id agent, coalesce(l.outcome_at, l.created_at) at, l.sale_ap ap,', 'select ''L'' || l.id pid, l.assigned_rep_id agent, coalesce(f.at, l.outcome_at, l.created_at) at, l.sale_ap ap,'),
    ('public.team_sales_all(uuid)', 'with p as (', 'with f as materialized (select * from deal_facts()),   -- P1282' || chr(10) || '  p as ('),
    ('public.team_sales_all(uuid)', 'from leads l join agent_team_members m on m.agent_id = l.assigned_rep_id and m.team_id = p_team', 'from leads l join agent_team_members m on m.agent_id = l.assigned_rep_id and m.team_id = p_team left join f on f.lead_id = l.id'),
    ('public.team_sales_all(uuid)', 'where l.outcome = ''sold'' and l.lead_type <> ''cancellation''', 'where l.outcome = ''sold'' and l.lead_type <> ''cancellation'' and f.waiting is not true'),
    ('public.team_sales_all(uuid)', 'select ''P'' || c.id, c.agent_id, c.created_at, c.sale_ap,', 'select ''P'' || c.id, c.agent_id, coalesce(f.at, c.created_at), c.sale_ap,'),
    ('public.team_sales_all(uuid)', 'from policies c join agent_team_members m on m.agent_id = c.agent_id and m.team_id = p_team', 'from policies c join agent_team_members m on m.agent_id = c.agent_id and m.team_id = p_team left join f on f.policy_id = c.id'),
    ('public.team_sales_all(uuid)', 'where c.sale_ap is not null and c.archived_at is null', 'where c.sale_ap is not null and f.waiting is not true and c.archived_at is null'),
    ('public.my_sales()', '''at'', coalesce(l.outcome_at, l.created_at)', '''at'', coalesce(f.at, l.outcome_at, l.created_at)'),
    ('public.my_sales()', 'from leads l', 'from leads l left join deal_facts() f on f.lead_id = l.id   -- P1282: not while it''s waiting on the carrier'),
    ('public.my_sales()', 'and l.outcome = ''sold''', 'and l.outcome = ''sold'' and f.waiting is not true'),
    ('public.team_stats(integer)', 'count(*) filter (where l.outcome = ''sold'') sales', 'count(*) filter (where l.outcome = ''sold'' and not exists (select 1 from deal_facts() f where f.lead_id = l.id and f.waiting)) sales'),
    ('public.pay_deals(uuid,uuid,uuid,date)', 'select ''l:'' || l.id k, coalesce(l.outcome_at, l.created_at) at,', 'select ''l:'' || l.id k, coalesce((select f.at from deal_facts() f where f.lead_id = l.id), l.outcome_at, l.created_at) at,'),
    ('public.pay_deals(uuid,uuid,uuid,date)', '(select c.sale from call_sheets c where c.agent_id = p_agent and c.lead_id = l.id and c.status = ''sold'' order by c.done_at desc limit 1) sale,',
      'coalesce((select c.sale from call_sheets c where c.agent_id = p_agent and c.lead_id = l.id and c.status = ''sold'' order by c.done_at desc limit 1), deal_sale(p_agent, l.id, null)) sale,'),
    ('public.pay_deals(uuid,uuid,uuid,date)', '(select jsonb_agg(jsonb_build_object(''k'', ''w:'' || y.id, ''draft'', y.draft_date)) from call_sheets c join team_wins y on y.twin = c.win_id and y.deleted_at is null where c.agent_id = p_agent and c.lead_id = l.id and c.status = ''sold'') tw',
      '(select jsonb_agg(jsonb_build_object(''k'', ''w:'' || y.id, ''draft'', y.draft_date)) from (select c.win_id from call_sheets c where c.agent_id = p_agent and c.lead_id = l.id and c.status = ''sold'' union select d.win_id from deals d where d.agent_id = p_agent and d.lead_id = l.id and d.status = ''approved'') c join team_wins y on y.twin = c.win_id and y.deleted_at is null) tw'),
    ('public.pay_deals(uuid,uuid,uuid,date)', 'and l.outcome = ''sold'' and l.lead_type <> ''cancellation'' and coalesce(l.outcome_at, l.created_at) >= p_since',
      'and l.outcome = ''sold'' and l.lead_type <> ''cancellation'' and coalesce((select f.at from deal_facts() f where f.lead_id = l.id), l.outcome_at, l.created_at) >= p_since and not exists (select 1 from deal_facts() f where f.lead_id = l.id and f.waiting)'),
    ('public.pay_deals(uuid,uuid,uuid,date)', 'select ''p:'' || c.id, c.created_at, c.sale_ap,', 'select ''p:'' || c.id, coalesce((select f.at from deal_facts() f where f.policy_id = c.id), c.created_at), c.sale_ap,'),
    ('public.pay_deals(uuid,uuid,uuid,date)', '(select x.sale from call_sheets x where x.agent_id = p_agent and x.policy_id = c.id and x.status = ''sold'' order by x.done_at desc limit 1),',
      'coalesce((select x.sale from call_sheets x where x.agent_id = p_agent and x.policy_id = c.id and x.status = ''sold'' order by x.done_at desc limit 1), deal_sale(p_agent, null, c.id)),'),
    ('public.pay_deals(uuid,uuid,uuid,date)', '(select jsonb_agg(jsonb_build_object(''k'', ''w:'' || y.id, ''draft'', y.draft_date)) from call_sheets x join team_wins y on y.twin = x.win_id and y.deleted_at is null where x.agent_id = p_agent and x.policy_id = c.id and x.status = ''sold'')',
      '(select jsonb_agg(jsonb_build_object(''k'', ''w:'' || y.id, ''draft'', y.draft_date)) from (select x.win_id from call_sheets x where x.agent_id = p_agent and x.policy_id = c.id and x.status = ''sold'' union select d.win_id from deals d where d.agent_id = p_agent and d.policy_id = c.id and d.status = ''approved'') x join team_wins y on y.twin = x.win_id and y.deleted_at is null)'),
    ('public.pay_deals(uuid,uuid,uuid,date)', 'and c.created_at >= p_since) q;', 'and coalesce((select f.at from deal_facts() f where f.policy_id = c.id), c.created_at) >= p_since and not exists (select 1 from deal_facts() f where f.policy_id = c.id and f.waiting)) q;'),
    ('public.team_win_sync(uuid,text,text,text,timestamp with time zone,jsonb)', 'old.deleted_why in (''leader'', ''admin'')', 'old.deleted_why in (''leader'', ''admin'', ''agent'')')
  ) v(fn, a, b)) x order by x.n loop
    if to_regprocedure(r.fn) is null then raise exception 'P1282: % is missing', r.fn; end if;
    if r.fn <> now_ then select replace(pg_get_functiondef(to_regprocedure(r.fn)), chr(13), '') into src; was := src; now_ := r.fn; end if;
    if position(r.b in src) = 0 then
    if (length(src) - length(replace(src, r.a, ''))) / length(r.a) <> 1 then raise exception 'P1282: % changed, re-check before applying (%)', r.fn, left(r.a, 60); end if;
    src := replace(src, r.a, r.b);
    end if;
    if r.next_fn is distinct from r.fn and src <> was then execute src; end if;
  end loop;
end $$;

-- The sale edited on the lead or the client (P1169's Edit): the deal, its card and its WhatsApp post follow.
create or replace function public.deal_sale_follow() returns trigger
language plpgsql security definer set search_path = public as $$
declare d deals;
begin
  if new.sale_ap is null then return null; end if;
  for d in select * from deals x where x.status <> 'taken_back' and case when tg_table_name = 'leads' then x.lead_id = new.id else x.policy_id = new.id and x.lead_id is null end loop
    if (d.ap, d.product) is not distinct from (new.sale_ap, left(new.sale_product, 60)) and (tg_table_name <> 'leads' or to_jsonb(new) ->> 'sale_carrier' is not distinct from d.carrier) then continue; end if;
    update deals set ap = new.sale_ap, product = left(new.sale_product, 60), carrier = coalesce(left(case when tg_table_name = 'leads' then to_jsonb(new) ->> 'sale_carrier' end, 60), carrier), updated_at = now() where id = d.id returning * into d;
    update team_wins set ap = d.ap, carrier = d.carrier, product = d.product, discord_name = null, updated_at = now() where id = d.win_id and deleted_at is null;
    update team_wins set ap = d.ap, carrier = d.carrier, product = coalesce(d.product, product), discord_name = null, updated_at = now() where twin = d.win_id and deleted_at is null;
  end loop;
  return null;
end; $$;
drop trigger if exists deal_sale_follow on public.leads;
create trigger deal_sale_follow after update of sale_ap, sale_carrier, sale_product on public.leads for each row
  when (new.sale_ap is distinct from old.sale_ap or new.sale_carrier is distinct from old.sale_carrier or new.sale_product is distinct from old.sale_product) execute function public.deal_sale_follow();
drop trigger if exists deal_sale_follow on public.policies;
create trigger deal_sale_follow after update of sale_ap, sale_product on public.policies for each row
  when (new.sale_ap is distinct from old.sale_ap or new.sale_product is distinct from old.sale_product) execute function public.deal_sale_follow();

-- They typed a waiting deal in WhatsApp: it's approved, that post is the one that counts, and the bot stays quiet about it.
create or replace function public.deal_typed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update deals set status = 'approved', at = new.posted_at, draft_date = coalesce(draft_date, new.draft_date, (new.posted_at at time zone 'America/Chicago')::date), updated_at = now() where win_id = new.twin and status = 'waiting';
  update deal_wa a set state = 'skipped', why = 'typed', updated_at = now() from deals d where d.id = a.deal_id and d.win_id = new.twin and a.state = 'waiting';
  return null;
end; $$;
drop trigger if exists deal_typed on public.team_wins;
create trigger deal_typed after insert or update on public.team_wins for each row
  when (new.source = 'whatsapp' and new.twin is not null and new.deleted_at is null) execute function public.deal_typed();

-- A leader took the deal off the board: the WhatsApp post comes down too, while it can.
create or replace function public.deal_win_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update deal_wa a set state = 'skipped', why = 'taken_back', updated_at = now() from deals d where d.id = a.deal_id and d.win_id = new.id and a.state = 'waiting';
  return null;
end; $$;
drop trigger if exists deal_win_gone on public.team_wins;
create trigger deal_win_gone after update of deleted_at on public.team_wins for each row
  when (new.source = 'portal' and new.deleted_at is not null and old.deleted_at is null) execute function public.deal_win_gone();

create or replace function public.deals_account_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin delete from deals where agent_id = new.id; return null; end; $$;
drop trigger if exists deals_account_gone on public.profiles;
create trigger deals_account_gone after update of deleted_at on public.profiles for each row
  when (old.deleted_at is null and new.deleted_at is not null) execute function public.deals_account_gone();

-- 7. The bot (service role only) ------------------------------------------------------------------------------------------------------
-- The next thing to do in WhatsApp, or nothing. p_boot: this run of the bot. p_group: the group it reads. p_new: the id a new message will carry.
-- → { do: 'post' | 'edit' | 'delete', deal, jid, text, wa_id } and / or { tell: ['…'] } (words for the admins, each said once).
create or replace function public.deal_wa_next(p_boot text, p_group text, p_new text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t deal_teams; a deal_wa; d deals; tell text[] := '{}'; x record; today date := (now() at time zone 'America/Chicago')::date; sent_ int;
begin
  perform pg_advisory_xact_lock(hashtextextended('deal_wa', 0));
  if coalesce(p_boot, '') = '' or coalesce(p_new, '') = '' then raise exception 'Which run, which message' using errcode = '22023'; end if;
  -- left over from a run that stopped halfway, or silent for 3 minutes: nobody knows if it went out, so it's never sent again
  for x in update deal_wa w set state = 'unsure', doing = null, updated_at = now() from deals q join profiles p on p.id = q.agent_id
            where q.id = w.deal_id and w.state = 'sending' and (w.boot is distinct from p_boot or w.claimed_at < now() - interval '3 minutes') returning q.ap, p.full_name loop
    tell := tell || format('I can''t tell if %s''s $%s AP deal went out in WhatsApp. Check the group. If it isn''t there, post it by hand. I won''t send it again.', x.full_name, to_char(x.ap, 'FM999,999,990'));
  end loop;
  update deal_wa set doing = null where doing in ('edit', 'delete') and (boot is distinct from p_boot or claimed_at < now() - interval '3 minutes');
  select count(*) into sent_ from deal_wa where state = 'waiting' and queued_at < now() - interval '12 hours';
  if sent_ > 0 then
    update deal_wa set state = 'skipped', why = 'late', updated_at = now() where state = 'waiting' and queued_at < now() - interval '12 hours';
    tell := tell || format('%s deal%s waited more than 12 hours for WhatsApp, so I didn''t post %s there. Discord and the leaderboard have %s.', sent_, case when sent_ = 1 then '' else 's' end, case when sent_ = 1 then 'it' else 'them' end, case when sent_ = 1 then 'it' else 'them' end);
  end if;
  select dt.* into t from deal_teams dt where dt.team_id = team_bot_team(null) and dt.wa_on;
  if t.team_id is null then return jsonb_strip_nulls(jsonb_build_object('off', true, 'tell', to_jsonb(nullif(tell, '{}')))); end if;
  if p_group is distinct from t.wa_group then return jsonb_strip_nulls(jsonb_build_object('off', true, 'group', false, 'tell', to_jsonb(nullif(tell, '{}')))); end if;
  if exists (select 1 from deal_wa where claimed_at > now() - interval '20 seconds') then return jsonb_strip_nulls(jsonb_build_object('wait', true, 'tell', to_jsonb(nullif(tell, '{}')))); end if;

  -- taken back: delete it, while WhatsApp still lets it (2 days)
  select w.* into a from deal_wa w join deals q on q.id = w.deal_id left join team_wins v on v.id = q.win_id
   where w.team_id = t.team_id and w.state = 'sent' and w.doing is null and w.tries < 3 and (q.status = 'taken_back' or v.deleted_at is not null) and w.sent_at > now() - interval '48 hours' order by w.sent_at limit 1 for update of w;
  if a.deal_id is not null then
    update deal_wa set doing = 'delete', boot = p_boot, claimed_at = now(), tries = tries + 1 where deal_id = a.deal_id;
    return jsonb_strip_nulls(jsonb_build_object('do', 'delete', 'deal', a.deal_id, 'jid', a.jid, 'wa_id', a.wa_id, 'tell', to_jsonb(nullif(tell, '{}'))));
  end if;
  -- changed: edit it, while WhatsApp still lets it (15 minutes)
  select w.* into a from deal_wa w join deals q on q.id = w.deal_id
   where w.team_id = t.team_id and w.state = 'sent' and w.doing is null and w.tries < 3 and q.status = 'approved' and w.said is distinct from deal_wa_text(q) and w.sent_at > now() - interval '14 minutes' order by w.sent_at limit 1 for update of w;
  if a.deal_id is not null then
    select * into d from deals where id = a.deal_id;
    update deal_wa set doing = 'edit', boot = p_boot, claimed_at = now(), tries = tries + 1 where deal_id = a.deal_id;
    return jsonb_strip_nulls(jsonb_build_object('do', 'edit', 'deal', a.deal_id, 'jid', a.jid, 'wa_id', a.wa_id, 'text', deal_wa_text(d), 'tell', to_jsonb(nullif(tell, '{}'))));
  end if;
  -- a new one
  update deal_wa w set state = 'skipped', why = 'typed', updated_at = now() from deals q join team_wins o on o.twin = q.win_id and o.deleted_at is null where q.id = w.deal_id and w.state = 'waiting';
  select w.* into a from deal_wa w join deals q on q.id = w.deal_id where w.team_id = t.team_id and w.state = 'waiting' and q.status = 'approved' order by w.queued_at limit 1 for update of w;
  if a.deal_id is null then return jsonb_strip_nulls(jsonb_build_object('tell', to_jsonb(nullif(tell, '{}')))); end if;
  select count(*) into sent_ from deal_wa where state in ('sending', 'sent', 'unsure', 'deleted') and coalesce(sent_at, claimed_at) >= today::timestamp at time zone 'America/Chicago';
  if sent_ >= 60 then
    if coalesce((select value ->> 'day' from team_bot_state where key = 'deal_wa_full'), '') <> today::text then
      insert into team_bot_state (key, value) values ('deal_wa_full', jsonb_build_object('day', today)) on conflict (key) do update set value = excluded.value, updated_at = now();
      tell := tell || '60 deals posted in WhatsApp today, which is my limit. The rest wait until midnight Central. Discord and the leaderboard keep going.'::text;
    end if;
    return jsonb_strip_nulls(jsonb_build_object('full', true, 'tell', to_jsonb(nullif(tell, '{}'))));
  end if;
  select * into d from deals where id = a.deal_id;
  update deal_wa set state = 'sending', doing = 'post', boot = p_boot, wa_id = p_new, jid = t.wa_group, said = deal_wa_text(d), claimed_at = now(), updated_at = now() where deal_id = a.deal_id;
  return jsonb_strip_nulls(jsonb_build_object('do', 'post', 'deal', a.deal_id, 'jid', t.wa_group, 'wa_id', p_new, 'text', deal_wa_text(d), 'tell', to_jsonb(nullif(tell, '{}'))));
end; $$;

-- How it went → the state it's in now. 'ok'; 'no' = it surely never left (WhatsApp wasn't connected): it waits again; 'refused' = WhatsApp said no; anything else = nobody knows.
create or replace function public.deal_wa_done(p_deal uuid, p_did text, p_how text, p_said text default null) returns text
language plpgsql security definer set search_path = public as $$
declare a deal_wa;
begin
  select * into a from deal_wa where deal_id = p_deal for update;
  if a.deal_id is null then return null; end if;
  if p_did = 'post' then
    if p_how = 'ok' and a.state in ('sending', 'unsure') then update deal_wa set state = 'sent', why = null, doing = null, tries = 0, sent_at = coalesce(claimed_at, now()), updated_at = now() where deal_id = p_deal;
    elsif a.state <> 'sending' then return a.state;
    elsif p_how = 'no' and a.tries < 20 then update deal_wa set state = 'waiting', doing = null, wa_id = null, claimed_at = null, tries = tries + 1, updated_at = now() where deal_id = p_deal;
    elsif p_how in ('no', 'refused') then update deal_wa set state = 'skipped', why = 'failed', doing = null, updated_at = now() where deal_id = p_deal;
    else update deal_wa set state = 'unsure', doing = null, updated_at = now() where deal_id = p_deal; end if;
  elsif p_did = 'edit' then update deal_wa set doing = null, said = case when p_how = 'ok' then coalesce(p_said, said) else said end, tries = case when p_how = 'ok' then 0 else tries end, updated_at = now() where deal_id = p_deal;
  elsif p_did = 'delete' then update deal_wa set doing = null, state = case when p_how = 'ok' then 'deleted' else state end, updated_at = now() where deal_id = p_deal; end if;
  return (select state from deal_wa where deal_id = p_deal);
end; $$;

-- 8. Once an hour: reminders, tips, and what's kept --------------------------------------------------------------------------------------
create or replace function public.deal_tick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; tips int := 0; h int := extract(hour from now() at time zone 'America/Chicago'); quiet timestamptz;
begin
  -- names, phones and policy numbers live on the client; the deal forgets its own copy 90 days after it's settled
  update deals set first = null, last = null, phone = null, policy_number = null, updated_at = now() where first is not null and status <> 'waiting' and coalesce(taken_at, at) < now() - interval '90 days';
  if h not between 9 and 19 then return jsonb_build_object('reminded', 0, 'tips', 0); end if;
  for r in select d.* from deals d where d.status = 'waiting' and d.reminded_at is null and d.created_at < now() - interval '3 days' and deal_team(d.agent_id) is not null limit 200 for update skip locked loop
    update deals set reminded_at = now() where id = r.id;
    perform notify(r.agent_id, 'deal', 'Is ' || r.first || '''s deal approved yet?', '$' || to_char(r.ap, 'FM999,999,990') || ' AP with ' || r.carrier || '. Tap It''s approved and it counts and posts.', '/agent?deals=waiting', true, 'deal_waiting:' || r.id);
    n := n + 1;
  end loop;
  for r in select distinct a.agent from team_wins w join deal_teams t on t.team_id = w.team_id and t.form_on cross join lateral (select team_sender_agent(w.team_id, w.sender_key) agent) a
            where w.source = 'whatsapp' and w.deleted_at is null and w.twin is null and w.posted_at > greatest(now() - interval '24 hours', t.form_at) and a.agent is not null and deal_team(a.agent) is not null
              and not exists (select 1 from deal_tips p where p.agent_id = a.agent and p.at > now() - interval '7 days') loop
    insert into deal_tips (agent_id, at) values (r.agent, now()) on conflict (agent_id) do update set at = now();
    perform notify(r.agent, 'deal', 'Next time tap Submit a deal', (select case when wa_on then 'We post it to WhatsApp for you.' else 'It counts right away, and we post it for you.' end from deal_teams where team_id = deal_team(r.agent)), '/agent?deals=new', false, 'deal_tip:' || current_date);
    tips := tips + 1;
  end loop;
  -- nobody has typed a deal for 14 days: the admins hear it once. Reading the group is never switched off by itself.
  select greatest(t.form_at, (select max(w.posted_at) from team_wins w where w.team_id = t.team_id and w.source = 'whatsapp')) into quiet from deal_teams t where t.team_id = team_bot_team(null) and t.form_on;
  if quiet < now() - interval '14 days' then
    perform route_notify_admins('team_bot_alert', 'Nobody types deals in WhatsApp any more', 'No typed deal for 14 days. Everyone submits in Ohvara. The bot keeps reading the group until you say stop.', '/admin', 'deal_quiet:' || quiet::date);
  end if;
  return jsonb_build_object('reminded', n, 'tips', tips);
end; $$;
select cron.schedule('deal-tick', '17 * * * *', 'select public.deal_tick()');

-- 9. Who may call what ----------------------------------------------------------------------------------------------------------------------
do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
            and p.proname in ('deal_team', 'deal_me', 'deal_ssn', 'deal_serves', 'deal_wa_text', 'deal_facts', 'deal_json', 'deal_wa_put', 'deal_read', 'deal_mine', 'deal_submit', 'deal_approved', 'deal_change', 'deal_take_back', 'deal_get',
              'my_deals', 'my_team_place', 'deal_sale', 'deal_sale_follow', 'deal_typed', 'deal_win_gone', 'deals_account_gone', 'deal_wa_next', 'deal_wa_done', 'deal_tick') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    if f ~ '^(public\.)?(deal_submit|deal_approved|deal_change|deal_take_back|deal_get|my_deals|my_team_place)\(' then execute format('grant execute on function %s to authenticated', f); end if;
    if f ~ '^(public\.)?(deal_wa_next|deal_wa_done)\(' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
