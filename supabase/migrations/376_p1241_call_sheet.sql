-- 376_p1241_call_sheet.sql — P1241: the call sheet. Filled in while the agent is on the phone, saved as they type.
-- (375 is left free for P1238, built at the same time.)
--
--   * call_sheets: one per person talked to. call_sheet_health: health answers, notes and why they called, kept apart.
--     No direct access to either table. Only the writing agent, or a leader who holds the lead now, can open health.
--     Admins can't, and it's never in the list, the stats, Activity, the bell or an export.
--   * Never stored: Social Security, driver's license, bank or card numbers. call_sheet_private() refuses text that looks
--     like one, on the sheet and in lead notes (add_inbound_note). Same rules as src/lib/callSheet1241.js.
--   * Sold: marks the lead Sold with its AP (lead_mark_sold, every P1107 lock unchanged), makes the client, and queues the
--     team's Discord card when the agent is on the bot's team. The bot needs no change: it already posts every waiting win.
--   * The same deal posted in WhatsApp is recognised (the "Ref XXXXX" line, else same agent + AP) and is not counted or
--     posted twice (team_wins.twin).
--   * Not sold: a normal follow up lead. A person with no lead gets one here, marked from_sheet, and from_sheet leads
--     are never called or texted by Ohvara (route_new_lead skips them).
--   * Kept: wrong number = erased at once; not interested 30 days; open or follow up 90 days after the last touch;
--     sold 90 days after the sale; account deleted = all erased. The lead type, source and result stay for the stats.
--   * On per team (agent_teams.call_sheets_on) or for everyone (app_settings.call_sheets_all). Only the test team is on
--     after this file.
-- NOT APPLIED until Brayden says yes.

alter table public.agent_teams  add column if not exists call_sheets_on  boolean not null default false;
alter table public.app_settings add column if not exists call_sheets_all boolean not null default false;
alter table public.leads        add column if not exists from_sheet      boolean not null default false;
comment on column public.leads.from_sheet is 'P1241: made by the agent''s own call sheet. Ohvara never calls or texts these.';

do $$
declare c text;
begin
  select conname into c from pg_constraint where conrelid = 'public.policies'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%agent_added%';
  if c is null then raise exception 'P1241: policies source check not found'; end if;
  execute format('alter table public.policies drop constraint %I', c);
  alter table public.policies add constraint policies_source_check check (source in ('ohvara', 'agent_added', 'call_sheet'));
end $$;

create table if not exists public.call_sheets (
  id         uuid primary key,                                              -- made on the phone or computer, so it works offline
  agent_id   uuid not null references public.profiles(id) on delete cascade,
  lead_id    uuid references public.leads(id) on delete set null,
  policy_id  uuid references public.policies(id) on delete set null,
  with_sheet uuid references public.call_sheets(id) on delete set null,     -- a spouse on the same call
  came       text not null default 'new' check (came in ('new', 'lead', 'dialer', 'live')),
  status     text not null default 'open' check (status in ('open', 'sold', 'not_sold', 'wrong')),
  info       jsonb not null default '{}'::jsonb check (jsonb_typeof(info) = 'object'),
  phone      text,                                                          -- +1…, from info.phone
  calls      timestamptz[] not null default '{}',
  reason     text check (reason is null or length(reason) <= 60),
  next_at    timestamptz,
  sale       jsonb check (sale is null or jsonb_typeof(sale) = 'object'),   -- { policy_number, ap, carrier, product, draft, approved, approved_at }
  ref        text not null unique check (ref ~ '^[B-DF-HJ-NP-TV-XZ]{5}$'),   -- letters only, so it's never read as an amount
  win_id     uuid references public.team_wins(id) on delete set null,
  done_at    timestamptz,
  erased_at  timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists call_sheets_agent_idx on public.call_sheets (agent_id, updated_at desc);
create index if not exists call_sheets_lead_idx on public.call_sheets (lead_id) where lead_id is not null;
create table if not exists public.call_sheet_health (
  sheet_id   uuid primary key references public.call_sheets(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.call_sheets enable row level security;
alter table public.call_sheet_health enable row level security;
revoke all on public.call_sheets, public.call_sheet_health from public, anon, authenticated;
comment on table public.call_sheet_health is 'P1241: health answers and private notes. Read only through call_sheet_get, by the writing agent or a leader who holds the lead.';

-- 1. On or off ------------------------------------------------------------------------------------------------------------
create or replace function public.call_sheet_is_on(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = p_user and p.role::text = 'agent' and coalesce(p.is_active, true) and p.deleted_at is null)
     and (coalesce((select bool_or(call_sheets_all) from app_settings), false)
          or exists (select 1 from agent_teams t where t.call_sheets_on
                       and (t.leader_id = p_user or exists (select 1 from agent_team_members m where m.team_id = t.id and m.agent_id = p_user))))
$$;
revoke all on function public.call_sheet_is_on(uuid) from public, anon, authenticated;

create or replace function public.call_sheet_me() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not call_sheet_is_on(auth.uid()) then raise exception 'Call sheets aren''t on for you yet' using errcode = '42501', hint = 'off'; end if;
  return auth.uid();
end; $$;
revoke all on function public.call_sheet_me() from public, anon, authenticated;

-- 2. Numbers that never belong in Ohvara ------------------------------------------------------------------------------------
-- Returns 'ssn', 'bank' or 'license', else null. Same patterns, same order, as privateNumber() in src/lib/callSheet1241.js.
create or replace function public.call_sheet_private(p text) returns text
language plpgsql immutable set search_path = public as $$
declare t text := translate(lower(coalesce(p, '')), U&'\2010\2011\2012\2013\2014\00A0', '----- '); s text;
begin
  if t !~ '[0-9]' then return null; end if;
  if t ~ '(^|[^0-9])[0-9]{3}[-. ]+[0-9]{2}[-. ]+[0-9]{4}([^0-9]|$)' then return 'ssn'; end if;
  if t ~ '(ssn|social *(security)? *(number|num|no|#))[^0-9$]{0,20}[0-9][0-9. -]{2,}' then return 'ssn'; end if;
  if t ~ 'social[^0-9$]{0,25}[0-9]([. -]?[0-9]){5,}' then return 'ssn'; end if;
  if t ~ '(routing|aba|account|acct)[^0-9$]{0,20}[0-9]([ -]?[0-9]){5,}' then return 'bank'; end if;
  s := regexp_replace(t, '([+]?1[-. ]?)?[(]?[0-9]{3}[)]?[-. ]+[0-9]{3}[-. ]+[0-9]{4}', ' ', 'g');       -- phone numbers are fine
  if s ~ '(bank|checking|savings)[^0-9$]{0,20}[0-9]([ -]?[0-9]){7,}' then return 'bank'; end if;
  if s ~ '(^|[^0-9])[0-9]{4}[ -]+[0-9]{4}[ -]+[0-9]{4}[ -]+[0-9]{1,4}([^0-9]|$)' then return 'bank'; end if;
  if s ~ '[0-9]{12,}' then return 'bank'; end if;
  if s ~ '(driver|licen[sc]e|(^|[^a-z])dl([^a-z]|$))[^0-9]{0,24}[0-9]([ -]?[0-9]){4,}' then return 'license'; end if;
  if s ~ '(^|[^a-z0-9])[a-z][0-9]{3}-[0-9]{3}-[0-9]{2}-[0-9]{3}-[0-9]' then return 'license'; end if;
  if s ~ '(^|[^a-z0-9])[a-z]{1,2}[0-9]{7,14}([^0-9]|$)' then return 'license'; end if;
  if s ~ '(^|[^0-9])[0-9]{3}[-. ]+[0-9]{3}[-. ]+[0-9]{3}([^0-9]|$)' then return 'ssn'; end if;
  if s ~ '(^|[^0-9])[0-9]{9}([^0-9]|$)' then return 'ssn'; end if;
  if s ~ '(^|[^0-9])[02-9][0-9]{10}([^0-9]|$)' then return 'bank'; end if;
  return null;
end; $$;
create or replace function public.call_sheet_private_words(p text) returns text
language sql immutable set search_path = public as $$
  select 'That looks like a ' || case p when 'ssn' then 'Social Security number' when 'license' then 'driver''s license number' else 'bank or card number' end
         || '. Ask for it inside the carrier''s app, not here'
$$;
revoke all on function public.call_sheet_private(text), public.call_sheet_private_words(text) from public, anon, authenticated;

-- The same guard on every lead note.
do $$
declare src text; anchor text := '  select id, lead_type, assigned_rep_id into v_lead from leads where id = p_lead;';
begin
  select replace(pg_get_functiondef('public.add_inbound_note(uuid,text)'::regprocedure), chr(13), '') into src;
  if position('call_sheet_private' in src) = 0 then
    if position(anchor in src) = 0 then raise exception 'P1241: add_inbound_note changed, re-check before applying'; end if;
    execute replace(src, anchor, '  if public.call_sheet_private(v_note) is not null then   -- P1241' || chr(10)
      || '    raise exception ''%'', public.call_sheet_private_words(public.call_sheet_private(v_note)) using errcode = ''22023'';' || chr(10)
      || '  end if;' || chr(10) || anchor);
  end if;
end $$;

-- 3. A sheet's lead is never called or texted, and isn't a paid lead ---------------------------------------------------------
do $$
declare src text; a text;
begin
  select replace(pg_get_functiondef('public.route_new_lead()'::regprocedure), chr(13), '') into src;
  if position('from_sheet' in src) = 0 then
    a := 'and new.reactivation_id is null';
    if position(a in src) = 0 then raise exception 'P1241: route_new_lead changed, re-check before applying'; end if;
    execute replace(src, a, a || ' and not new.from_sheet');
  end if;
  select replace(pg_get_functiondef('public.leads_paid_agents_only()'::regprocedure), chr(13), '') into src;
  if position('ohvara.call_sheet' in src) = 0 then
    a := 'and new.reactivation_id is null';
    if position(a in src) = 0 then raise exception 'P1241: leads_paid_agents_only changed, re-check before applying'; end if;
    execute replace(src, a, a || chr(10) || '     and coalesce(current_setting(''ohvara.call_sheet'', true), '''') <> ''on''   -- P1241: their own caller');
  end if;
  select replace(pg_get_functiondef('public.block_self_signup_without_servicing()'::regprocedure), chr(13), '') into src;
  if position('ohvara.call_sheet' in src) = 0 then
    a := 'if auth.uid() is not null';
    if position(a in src) = 0 then raise exception 'P1241: block_self_signup_without_servicing changed, re-check before applying'; end if;
    execute replace(src, a, a || chr(10) || '     and not (new.source = ''call_sheet'' and not coalesce(new.fulfillment_assigned, false) and coalesce(current_setting(''ohvara.call_sheet'', true), '''') = ''on'')   -- P1241: no servicing asked');
  end if;
  -- Activity: the sold / follow up line already says it, so no "New lead" and no "Deal posted on WhatsApp" for a sheet.
  select replace(pg_get_functiondef('public.activity_take(text,jsonb,jsonb)'::regprocedure), chr(13), '') into src;
  if position('from_sheet' in src) = 0 then
    a := 'or n ->> ''reactivation_id'' is not null then return; end if;';
    if position(a in src) = 0 then raise exception 'P1241: activity_take (leads) changed, re-check before applying'; end if;
    src := replace(src, a, 'or n ->> ''reactivation_id'' is not null or n ->> ''from_sheet'' = ''true'' then return; end if;');
    a := '  when ''team_wins'' then' || chr(10);
    if position(a in src) = 0 then raise exception 'P1241: activity_take (team_wins) changed, re-check before applying'; end if;
    src := replace(src, a, a || '    if n ->> ''source'' = ''portal'' or n ->> ''twin'' is not null then return; end if;' || chr(10));
    execute src;
  end if;
end $$;

-- 4. The team's Discord card, counted once ----------------------------------------------------------------------------------
alter table public.team_wins
  add column if not exists agent_id uuid references public.profiles(id) on delete cascade,
  add column if not exists twin     uuid references public.team_wins(id) on delete set null;
alter table public.team_wins alter column sender_key drop not null;
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.team_wins'::regclass and contype = 'c'
             and (pg_get_constraintdef(oid) like '%whatsapp%' or pg_get_constraintdef(oid) like '%discord_state%') loop
    execute format('alter table public.team_wins drop constraint %I', c);
  end loop;
  alter table public.team_wins add constraint team_wins_source_check check (source in ('whatsapp', 'portal')
    and (case source when 'portal' then agent_id is not null and sender_key is null else sender_key is not null end));
  alter table public.team_wins add constraint team_wins_discord_state_check check (discord_state in ('pending', 'posted', 'gone', 'waiting'));
end $$;
comment on column public.team_wins.twin is 'P1241: this WhatsApp post is the same deal as that call sheet sale. Never counted or posted again.';

-- The call sheet sale a WhatsApp deal is about: the Ref line in the post, else the same agent and AP (posted within a
-- day, or the sale is still waiting on the carrier). A sale matches one live post only.
create or replace function public.team_win_twin(w public.team_wins) returns uuid
language sql stable security definer set search_path = public as $$
  with m as (select regexp_replace(w.source_msg_id, '#[0-9]{1,3}$', '') msg),
  rf as (select upper((regexp_match(p.body, '\mref[:# ]+([b-df-hj-np-tv-xz]{5})\M', 'i'))[1]) ref
           from team_win_posts p, m where p.team_id = w.team_id and p.msg_id = m.msg),
  c as (select x.id, x.ap, x.posted_at, x.discord_state, s.ref is not null and s.ref = (select ref from rf limit 1) byref
          from team_wins x left join call_sheets s on s.win_id = x.id
         where x.team_id = w.team_id and x.source = 'portal' and x.deleted_at is null
           and not exists (select 1 from team_wins o where o.twin = x.id and o.id <> w.id and o.deleted_at is null)
           and (s.ref = (select ref from rf limit 1)
                or (x.agent_id = team_sender_agent(w.team_id, w.sender_key) and x.ap = w.ap
                    and (abs(extract(epoch from (x.posted_at - w.posted_at))) <= 86400
                         or (x.discord_state = 'waiting' and x.posted_at > w.posted_at - interval '60 days')))))
  select c.id from c
   where not c.byref or c.ap = w.ap or w.source_msg_id like '%#1'          -- a post with several deals: the Ref is for the one with that AP
   order by (c.byref and c.ap = w.ap) desc, c.byref desc, abs(extract(epoch from (c.posted_at - w.posted_at))), c.id limit 1
$$;
revoke all on function public.team_win_twin(public.team_wins) from public, anon, authenticated;

create or replace function public.team_wins_twin_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare was uuid := case when tg_op = 'UPDATE' then old.twin end;
begin
  if new.source <> 'whatsapp' or new.deleted_at is not null then return new; end if;
  if tg_op = 'INSERT' or was is null or (new.ap, new.sender_key) is distinct from (old.ap, old.sender_key) then
    new.twin := coalesce(team_win_twin(new), new.twin);
    if tg_op = 'UPDATE' and was is not null and team_win_twin(new) is null then new.twin := null; end if;
  end if;
  if new.twin is not null and new.discord_message_id is null then new.discord_state := 'gone';
  elsif new.twin is null and was is not null and new.discord_message_id is null then new.discord_state := 'pending'; end if;
  return new;
end; $$;
revoke all on function public.team_wins_twin_trg() from public, anon, authenticated;
drop trigger if exists team_wins_twin on public.team_wins;
create trigger team_wins_twin before insert or update on public.team_wins for each row execute function public.team_wins_twin_trg();

-- A sheet still waiting on the carrier, then posted as approved in WhatsApp: it's approved, and its card goes out once.
create or replace function public.team_wins_twin_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update team_wins x set discord_state = case when new.discord_message_id is null then 'pending' else 'gone' end, posted_at = new.posted_at,
                         draft_date = coalesce(x.draft_date, new.draft_date), updated_at = now()
   where x.id = new.twin and x.discord_state = 'waiting';
  if found then
    update call_sheets set sale = sale || jsonb_build_object('approved', true, 'approved_at', now(), 'draft', coalesce(sale ->> 'draft', new.draft_date::text))
     where win_id = new.twin and sale is not null;
  end if;
  return null;
end; $$;
revoke all on function public.team_wins_twin_after() from public, anon, authenticated;
drop trigger if exists team_wins_twin_after on public.team_wins;
create trigger team_wins_twin_after after insert or update on public.team_wins for each row
  when (new.source = 'whatsapp' and new.twin is not null and new.deleted_at is null) execute function public.team_wins_twin_after();

do $$
declare src text; a text;
begin
  -- the bot is told 'same' for a twin, so it doesn't post it
  select replace(pg_get_functiondef('public.team_win_sync(uuid,text,text,text,timestamptz,jsonb)'::regprocedure), chr(13), '') into src;
  if position('nw.twin' in src) = 0 then
    a := '    out := out || jsonb_build_array(team_win_json(nw) || jsonb_build_object(''state'', st));';
    if position(a in src) = 0 then raise exception 'P1241: team_win_sync changed, re-check before applying'; end if;
    execute replace(src, a, '    if nw.twin is not null and nw.discord_message_id is null then st := ''same''; end if;   -- P1241: the call sheet''s card says it' || chr(10) || a);
  end if;
  -- a twin is the call sheet's sale: not counted again
  select replace(pg_get_functiondef('public.team_wins_resolved(uuid)'::regprocedure), chr(13), '') into src;
  if position('w.twin' in src) = 0 then
    a := 'where w.team_id = p_team and w.deleted_at is null';
    if position(a in src) = 0 then raise exception 'P1241: team_wins_resolved changed, re-check before applying'; end if;
    execute replace(src, a, a || ' and w.source = ''whatsapp'' and w.twin is null');
  end if;
  -- the card's name for a call sheet sale
  select replace(pg_get_functiondef('public.team_win_json(team_wins)'::regprocedure), chr(13), '') into src;
  if position('w.agent_id' in src) = 0 then
    a := 'from (select team_sender_agent(w.team_id, w.sender_key) agent) a';
    if position(a in src) = 0 then raise exception 'P1241: team_win_json changed, re-check before applying'; end if;
    src := replace(src, a, 'from (select coalesce(w.agent_id, team_sender_agent(w.team_id, w.sender_key)) agent) a');
    a := '''named'', exists (';
    if position(a in src) = 0 then raise exception 'P1241: team_win_json (named) changed, re-check before applying'; end if;
    execute replace(src, a, '''named'', w.agent_id is not null or exists (');
  end if;
end $$;

-- The agent corrects the AP later (lead_sale_set, policy_sale_set): the card follows. discord_name null = the bot edits it.
create or replace function public.call_sheet_sale_follow() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.sale_ap is null then return null; end if;
  update call_sheets s set sale = s.sale || jsonb_strip_nulls(jsonb_build_object('ap', new.sale_ap, 'product', new.sale_product,
           'carrier', case when tg_table_name = 'leads' then to_jsonb(new) ->> 'sale_carrier' end))
   where s.sale is not null and s.erased_at is null and s.status = 'sold'
     and case when tg_table_name = 'leads' then s.lead_id = new.id else s.policy_id = new.id and s.lead_id is null end;
  update team_wins w set ap = new.sale_ap, product = left(coalesce(new.sale_product, w.product), 60),
           carrier = left(coalesce(case when tg_table_name = 'leads' then to_jsonb(new) ->> 'sale_carrier' end, w.carrier), 60), discord_name = null, updated_at = now()
    from call_sheets s
   where s.win_id = w.id and s.status = 'sold' and w.deleted_at is null
     and case when tg_table_name = 'leads' then s.lead_id = new.id else s.policy_id = new.id and s.lead_id is null end;
  return null;
end; $$;
revoke all on function public.call_sheet_sale_follow() from public, anon, authenticated;
drop trigger if exists call_sheet_sale_follow on public.leads;
create trigger call_sheet_sale_follow after update of sale_ap, sale_carrier, sale_product on public.leads for each row
  when ((new.sale_ap, new.sale_carrier, new.sale_product) is distinct from (old.sale_ap, old.sale_carrier, old.sale_product)) execute function public.call_sheet_sale_follow();
drop trigger if exists call_sheet_sale_follow on public.policies;
create trigger call_sheet_sale_follow after update of sale_ap, sale_product on public.policies for each row
  when ((new.sale_ap, new.sale_product) is distinct from (old.sale_ap, old.sale_product)) execute function public.call_sheet_sale_follow();

-- 5. Reading ----------------------------------------------------------------------------------------------------------------
create or replace function public.call_sheet_json(s public.call_sheets) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'lead_id', s.lead_id, 'policy_id', s.policy_id, 'with_sheet', s.with_sheet, 'came', s.came, 'status', s.status,
           'info', s.info, 'calls', to_jsonb(s.calls), 'reason', s.reason, 'next_at', s.next_at, 'sale', s.sale, 'ref', s.ref,
           'discord', (select case when s.sale is null then null when w.id is null then 'off' when w.discord_state = 'waiting' then 'waiting' else 'on' end from (select 1) o left join team_wins w on w.id = s.win_id),
           'created_at', s.created_at, 'updated_at', s.updated_at, 'done_at', s.done_at)
$$;
revoke all on function public.call_sheet_json(public.call_sheets) from public, anon, authenticated;

-- Someone this agent already has under that number: a lead first, then a client. Never another agent's.
create or replace function public.call_sheet_known(p_agent uuid, p_phone text) returns jsonb
language sql stable security definer set search_path = public as $$
  select x.j from (
    select jsonb_build_object('kind', 'lead', 'id', l.id, 'name', coalesce(nullif(btrim(l.contact_name), ''), 'A lead'), 'stage', l.inbound_stage,
             'state', l.state, 'email', l.email, 'city', l.city, 'lead_type', l.lead_type) j, 1 o, l.created_at at
      from leads l where p_phone is not null and l.assigned_rep_id = p_agent and l.lead_type <> 'cancellation' and sms_e164(l.phone) = p_phone
    union all
    select jsonb_build_object('kind', 'client', 'id', c.id, 'name', coalesce(nullif(btrim(concat_ws(' ', c.client_first_name, c.client_last_name)), ''), 'A client'),
             'state', c.state, 'city', c.client_city, 'carrier', coalesce(c.new_carrier_name, c.carrier_name)), 2, c.created_at
      from policies c where p_phone is not null and c.agent_id = p_agent and c.archived_at is null and sms_e164(c.client_phone) = p_phone) x
   order by x.o, x.at desc limit 1
$$;
revoke all on function public.call_sheet_known(uuid, text) from public, anon, authenticated;

create or replace function public.call_sheet_get(p_id uuid default null, p_lead uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := call_sheet_me(); s call_sheets; mine boolean;
begin
  if p_id is not null then select * into s from call_sheets where id = p_id;
  else
    select * into s from call_sheets x where x.lead_id = p_lead and x.status <> 'wrong' and x.erased_at is null and x.with_sheet is null
       and (x.agent_id = me or exists (select 1 from leads l where l.id = p_lead and l.assigned_rep_id = me))
     order by (x.agent_id = me) desc, x.updated_at desc limit 1;
  end if;
  mine := s.agent_id = me;
  if s.id is null or s.erased_at is not null
     or not coalesce(mine or (agent_team_led_by(me) is not null and exists (select 1 from leads l where l.id = s.lead_id and l.assigned_rep_id = me)), false) then
    return null;                                                             -- the same answer for "none" and "not yours"
  end if;
  return call_sheet_json(s) || jsonb_build_object('mine', mine, 'by', case when not mine then (select full_name from profiles where id = s.agent_id) end,
    'health', coalesce((select h.data from call_sheet_health h where h.sheet_id = s.id), '{}'::jsonb),
    'known', case when s.lead_id is null and s.with_sheet is null then call_sheet_known(me, s.phone) end);
end; $$;

-- The agent's sheets (no health, ever) and whether the switch is on.
create or replace function public.my_call_sheets() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not call_sheet_is_on(me) then return jsonb_build_object('on', false, 'sheets', '[]'::jsonb); end if;
  return jsonb_build_object('on', true,
    'servicing', coalesce((select has_servicing from profiles where id = me), false) and coalesce((select submit_live from app_settings where id = 1), false),
    'sheets', coalesce((select jsonb_agg(call_sheet_json(s) order by s.updated_at desc)
                          from (select * from call_sheets x where x.agent_id = me and x.status <> 'wrong' and x.erased_at is null order by x.updated_at desc limit 200) s), '[]'::jsonb));
end; $$;

-- 6. Saving as they type ------------------------------------------------------------------------------------------------------
create or replace function public.call_sheet_ref() returns text
language plpgsql volatile set search_path = public as $$
declare a text := 'BCDFGHJKLMNPQRSTVWXZ'; r text;
begin
  loop
    r := ''; for i in 1..5 loop r := r || substr(a, 1 + floor(random() * 20)::int, 1); end loop;
    exit when not exists (select 1 from call_sheets where ref = r);
  end loop;
  return r;
end; $$;
revoke all on function public.call_sheet_ref() from public, anon, authenticated;

-- One field: the clean value ('' = cleared), or why it was refused. 'ssn' | 'bank' | 'license' | 'bad'.
create or replace function public.call_sheet_field(p_key text, p_value text, out v text, out why text)
language plpgsql immutable set search_path = public as $$
declare d text;
begin
  v := btrim(coalesce(p_value, ''), E' \t\r\n');
  if v = '' then return; end if;
  if length(v) > (case when p_key in ('notes', 'conditions', 'medicines', 'why') then 2000 else 200 end) then why := 'bad'; return; end if;
  case
    when p_key = 'phone' then
      d := regexp_replace(v, '[^0-9]', '', 'g');
      if v ~ '^[0-9]{3}[-. ][0-9]{2}[-. ][0-9]{4}$' then why := 'ssn'; elsif v !~ '^[0-9+(). -]+$' or length(d) > 11 then why := 'bad'; end if;
    when p_key in ('dob', 'ben_dob') then
      if v !~ '^(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}$' then why := 'bad'; else
        begin if v::date > '2100-01-01' or to_char(v::date, 'YYYY-MM-DD') <> v then why := 'bad'; end if; exception when others then why := 'bad'; end;
      end if;
    when p_key = 'state' then v := upper(v); if v !~ '^[A-Z]{2}$' then why := 'bad'; end if;
    when p_key = 'zip' then if v !~ '^[0-9]{1,5}(-[0-9]{0,4})?$' then why := case when call_sheet_private(v) is not null then call_sheet_private(v) else 'bad' end; end if;
    when p_key = 'draft_day' then if v !~ '^([1-9]|[12][0-9]|3[01])$' then why := 'bad'; end if;
    when p_key = 'tobacco' then if v not in ('yes', 'no', 'quit') then why := 'bad'; end if;
    when p_key = 'lead_type' then
      if v not in ('mortgage_protection', 'final_expense', 'iul', 'truckers', 'veterans', 'term_life', 'general_life', 'policy_help', 'policy_review') then why := 'bad'; end if;
    when p_key = 'source' then
      if v not in ('ohvara', 'facebook', 'google', 'bought', 'mail', 'tv', 'referral', 'own', 'other') then why := 'bad'; end if;
    when p_key = 'email' then if v ~ '\s' then why := 'bad'; end if;
    else why := call_sheet_private(v);
  end case;
end; $$;
revoke all on function public.call_sheet_field(text, text) from public, anon, authenticated;

-- p_patch: { lead_id?, with_sheet?, came?, call? (this is a call, at this time), info?: { key: text }, health?: { key: text } }.
-- Only the keys sent change. Anything refused is named and the rest is saved. Safe to send twice.
create or replace function public.call_sheet_save(p_id uuid, p_patch jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := call_sheet_me(); s call_sheets; k text; val text; f record; refused jsonb := '{}'::jsonb; nw jsonb; h jsonb; lid uuid; ws uuid; at_ timestamptz;
  info_keys constant text[] := array['name', 'phone', 'email', 'address', 'city', 'state', 'zip', 'dob', 'birth_place', 'job', 'income', 'ben_name', 'ben_rel', 'ben_dob', 'draft_day', 'budget', 'lead_type', 'source'];
  health_keys constant text[] := array['height', 'weight', 'tobacco', 'conditions', 'medicines', 'doctor', 'why', 'notes'];
begin
  if p_id is null or jsonb_typeof(coalesce(p_patch, 'null')) <> 'object' or length(p_patch::text) > 40000 then raise exception 'Nothing to save' using errcode = '22023'; end if;
  if p_patch ->> 'lead_id' ~ '^[0-9a-f-]{36}$' then lid := (p_patch ->> 'lead_id')::uuid; end if;
  if p_patch ->> 'with_sheet' ~ '^[0-9a-f-]{36}$' then ws := (p_patch ->> 'with_sheet')::uuid; end if;
  if lid is not null and not exists (select 1 from leads where id = lid and assigned_rep_id = me and lead_type <> 'cancellation') then
    raise exception 'That lead isn''t yours' using errcode = '42501';
  end if;
  if ws is not null and not exists (select 1 from call_sheets where id = ws and agent_id = me) then ws := null; end if;
  perform pg_advisory_xact_lock(hashtextextended('call_sheet:' || me::text, 0));
  select * into s from call_sheets where id = p_id for update;
  if s.id is not null and s.agent_id <> me then raise exception 'That call sheet isn''t yours' using errcode = '42501'; end if;
  if s.id is null and lid is not null and ws is null then                    -- the same person again: one sheet, not two
    select * into s from call_sheets x where x.agent_id = me and x.lead_id = lid and x.status <> 'wrong' and x.erased_at is null and x.with_sheet is null
     order by x.updated_at desc limit 1 for update;
  end if;
  if s.id is null then
    if (select count(*) from call_sheets where agent_id = me and created_at > now() - interval '1 day') >= 400 then
      raise exception 'That''s a lot of call sheets for one day. Try again tomorrow' using errcode = '54000';
    end if;
    insert into call_sheets (id, agent_id, lead_id, with_sheet, ref, came) values (p_id, me, lid, ws, call_sheet_ref(),
      case when p_patch ->> 'came' in ('lead', 'dialer', 'live') then p_patch ->> 'came' else 'new' end) returning * into s;
  elsif s.status = 'wrong' or s.erased_at is not null then
    raise exception 'This call sheet was closed' using errcode = '55000', hint = 'closed';
  end if;

  nw := s.info;
  if jsonb_typeof(p_patch -> 'info') = 'object' then
    for k, val in select * from jsonb_each_text(p_patch -> 'info') loop
      if not k = any (info_keys) then continue; end if;
      select * into f from call_sheet_field(k, val);
      if f.why is not null then refused := refused || jsonb_build_object(k, f.why);
      elsif f.v = '' then nw := nw - k; else nw := nw || jsonb_build_object(k, f.v); end if;
    end loop;
  end if;
  if jsonb_typeof(p_patch -> 'health') = 'object' then
    h := coalesce((select data from call_sheet_health where sheet_id = s.id), '{}'::jsonb);
    for k, val in select * from jsonb_each_text(p_patch -> 'health') loop
      if not k = any (health_keys) then continue; end if;
      select * into f from call_sheet_field(k, val);
      if f.why is not null then refused := refused || jsonb_build_object(k, f.why);
      elsif f.v = '' then h := h - k; else h := h || jsonb_build_object(k, f.v); end if;
    end loop;
    insert into call_sheet_health (sheet_id, data) values (s.id, h) on conflict (sheet_id) do update set data = excluded.data, updated_at = now();
  end if;
  begin at_ := least((p_patch ->> 'call')::timestamptz, now()); exception when others then at_ := null; end;
  if at_ < now() - interval '3 days' then at_ := null; end if;
  update call_sheets set info = nw, phone = sms_e164(nw ->> 'phone'), lead_id = coalesce(lead_id, lid), updated_at = now(),
         calls = case when at_ is not null and (cardinality(calls) = 0 or at_ > calls[cardinality(calls)] + interval '30 minutes') and cardinality(calls) < 100
                      then calls || at_ else calls end,
         status = case when at_ is not null and status = 'not_sold' and at_ > coalesce(done_at, at_) + interval '30 minutes' then 'open' else status end
   where id = s.id returning * into s;
  return call_sheet_json(s) || jsonb_build_object('refused', refused,
    'known', case when s.lead_id is null and s.with_sheet is null then call_sheet_known(me, s.phone) end);
end; $$;

-- 7. How it ended -------------------------------------------------------------------------------------------------------------
create or replace function public.call_sheet_mine(p_id uuid) returns public.call_sheets
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := call_sheet_me(); s call_sheets;
begin
  perform pg_advisory_xact_lock(hashtextextended('call_sheet:' || me::text, 0));
  select * into s from call_sheets where id = p_id and agent_id = me and erased_at is null for update;
  if s.id is null or s.status = 'wrong' then raise exception 'That call sheet isn''t there any more' using errcode = 'P0002'; end if;
  return s;
end; $$;
revoke all on function public.call_sheet_mine(uuid) from public, anon, authenticated;

-- The sheet's lead: the one it was opened from, else the agent's own open lead under that number (never for a spouse,
-- who shares the phone), else a new one if p_make. Ohvara never contacts a lead made here.
create or replace function public.call_sheet_lead(s public.call_sheets, p_make boolean) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare lid uuid; lt text := coalesce(s.info ->> 'lead_type', 'general_life');
begin
  select id into lid from leads where id = s.lead_id and assigned_rep_id = s.agent_id;
  if lid is null and s.with_sheet is null and s.phone is not null then
    select l.id into lid from leads l where l.assigned_rep_id = s.agent_id and l.lead_type <> 'cancellation' and sms_e164(l.phone) = s.phone
       and coalesce(l.outcome, '') not in ('sold', 'not_interested') and coalesce(l.inbound_stage, '') not in ('sold', 'lost')
     order by l.created_at desc limit 1;
  end if;
  if lid is null and p_make then
    if nullif(s.info ->> 'name', '') is null then raise exception 'Add their name first' using errcode = '22023', hint = 'name'; end if;
    if s.phone is null then raise exception 'Add their 10-digit phone number first' using errcode = '22023', hint = 'phone'; end if;
    perform set_config('ohvara.call_sheet', 'on', true);
    insert into leads (business_name, contact_name, phone, email, city, state, lead_type, coverage_type, assigned_rep_id, inbound_stage, from_sheet, qualifier_answers)
    values ('Call sheet', left(s.info ->> 'name', 120), s.phone, s.info ->> 'email', s.info ->> 'city', s.info ->> 'state', lt,
            (select ct.key from coverage_types ct where ct.key = lt), s.agent_id, 'met', true, jsonb_strip_nulls(jsonb_build_object('call_sheet', true, 'source', s.info ->> 'source')))
    returning id into lid;
    perform set_config('ohvara.call_sheet', '', true);
  end if;
  return lid;
end; $$;
revoke all on function public.call_sheet_lead(public.call_sheets, boolean) from public, anon, authenticated;

-- p_sale: { ap, carrier, product?, policy_number?, draft?, approved }. The same call twice changes nothing.
create or replace function public.call_sheet_sold(p_id uuid, p_sale jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s call_sheets := call_sheet_mine(p_id); me uuid := auth.uid(); v_ap numeric; car text; prod text; num text; dr date; ok_ boolean; lid uuid; l record;
        same_sale boolean := false; on_lead boolean := false; pid uuid; serv boolean; tid uuid; wa uuid; w uuid; nm text; sale_ jsonb;
begin
  if s.status = 'sold' then return call_sheet_json(s) || jsonb_build_object('again', true); end if;
  begin v_ap := (p_sale ->> 'ap')::numeric; exception when others then v_ap := null; end;
  v_ap := sale_ap_check(v_ap);
  car := left(nullif(btrim(coalesce(p_sale ->> 'carrier', '')), ''), 60); prod := left(nullif(btrim(coalesce(p_sale ->> 'product', '')), ''), 60);
  num := nullif(btrim(coalesce(p_sale ->> 'policy_number', '')), '');
  if car is null then raise exception 'Pick the carrier' using errcode = '22023', hint = 'carrier'; end if;
  if length(num) > 40 then raise exception 'Check the policy number' using errcode = '22023', hint = 'policy_number'; end if;
  if num ~ '^[0-9]{3}[-. ][0-9]{2}[-. ][0-9]{4}$' then raise exception '%', call_sheet_private_words('ssn') using errcode = '22023', hint = 'policy_number'; end if;
  if (p_sale ->> 'draft') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then begin dr := (p_sale ->> 'draft')::date; exception when others then dr := null; end; end if;
  ok_ := coalesce(p_sale ->> 'approved', '') = 'true';
  if ok_ and dr is null then raise exception 'Add the draft date' using errcode = '22023', hint = 'draft'; end if;
  nm := nullif(btrim(coalesce(s.info ->> 'name', '')), '');
  if nm is null then raise exception 'Add their name first' using errcode = '22023', hint = 'name'; end if;
  if s.phone is null then raise exception 'Add their 10-digit phone number first' using errcode = '22023', hint = 'phone'; end if;

  -- the lead: marked Sold with its AP. A lead whose result is already final keeps it, and the client carries the AP.
  lid := call_sheet_lead(s, false);
  select outcome, outcome_at, inbound_stage into l from leads where id = lid;
  same_sale := coalesce(l.outcome = 'sold' and l.outcome_at > s.created_at - interval '1 hour', false);           -- they marked it Sold on the lead during this call
  if same_sale then perform lead_sale_set(lid, v_ap, car, prod); on_lead := true;
  elsif lid is null then
    if not exists (select 1 from policies c where c.agent_id = me and c.archived_at is null and sms_e164(c.client_phone) = s.phone) or s.with_sheet is not null then
      lid := call_sheet_lead(s, true); perform lead_mark_sold(lid, v_ap, car, prod, null); on_lead := true;
    end if;
  elsif l.outcome in ('sold', 'not_interested') or l.inbound_stage in ('sold', 'lost') then on_lead := false;
  else perform lead_mark_sold(lid, v_ap, car, prod, null); on_lead := true; end if;

  -- the client: with Servicing, Submit makes it (the servicing team needs more details); without, it's made here.
  serv := coalesce((select has_servicing from profiles where id = me), false) and coalesce((select submit_live from app_settings where id = 1), false);
  if num is not null then
    select c.id into pid from policies c where c.agent_id = me and c.archived_at is null and lower(btrim(c.policy_number)) = lower(num) order by c.created_at limit 1;
  end if;
  if pid is null and not serv then
    perform set_config('ohvara.call_sheet', 'on', true);
    insert into policies (agent_id, status, source, client_first_name, client_last_name, client_phone, client_city, state, carrier_name, policy_number, draft_day,
                          fulfillment_assigned, sms_consent, sale_ap, sale_product)
    values (me, 'Submitted', 'call_sheet', left(split_part(nm, ' ', 1), 80), left(btrim(substr(nm, length(split_part(nm, ' ', 1)) + 1)), 80), s.phone, s.info ->> 'city', s.info ->> 'state',
            car, num, extract(day from dr)::int, false, false, case when not on_lead then v_ap end, case when not on_lead then prod end)
    returning id into pid;
    perform set_config('ohvara.call_sheet', '', true);
  end if;
  if on_lead and pid is not null then update leads set client_policy_id = coalesce(client_policy_id, pid) where id = lid; end if;

  -- the team's Discord card (only the team the deal bot posts for)
  select t.id into tid from agent_teams t where t.id = team_bot_team(null) and t.active
     and (t.leader_id = me or exists (select 1 from agent_team_members m where m.team_id = t.id and m.agent_id = me));
  if tid is not null then
    select x.id into wa from team_wins x where x.team_id = tid and x.source = 'whatsapp' and x.deleted_at is null and x.twin is null and x.ap = v_ap
       and team_sender_agent(tid, x.sender_key) = me and x.posted_at > now() - interval '24 hours' order by x.posted_at desc limit 1;
    insert into team_wins (team_id, source, source_msg_id, agent_id, carrier, product, ap, draft_date, posted_at, discord_state)
    values (tid, 'portal', 'sheet:' || s.id, me, car, prod, v_ap, dr, now(), case when wa is not null then 'gone' when ok_ then 'pending' else 'waiting' end)
    returning id into w;
    if wa is not null then update team_wins set twin = w, updated_at = now() where id = wa; ok_ := true; end if;   -- they posted it first: that card stands
  end if;

  sale_ := jsonb_strip_nulls(jsonb_build_object('ap', v_ap, 'carrier', car, 'product', prod, 'policy_number', num, 'draft', dr, 'approved', ok_, 'approved_at', case when ok_ then now() end));
  update call_sheets set status = 'sold', sale = sale_, lead_id = case when on_lead then lid else null end, policy_id = pid, win_id = w,
         reason = null, next_at = null, done_at = now(), updated_at = now()
   where id = s.id returning * into s;
  return call_sheet_json(s) || jsonb_build_object('submit', serv and pid is null);
end; $$;

create or replace function public.call_sheet_approved(p_id uuid, p_draft date) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s call_sheets := call_sheet_mine(p_id);
begin
  if s.status <> 'sold' then raise exception 'Mark it Sold first' using errcode = '55000'; end if;
  if p_draft is null then raise exception 'Add the draft date' using errcode = '22023', hint = 'draft'; end if;
  if (s.sale ->> 'approved') = 'true' then return call_sheet_json(s); end if;
  update team_wins set draft_date = p_draft, posted_at = now(), discord_state = 'pending', updated_at = now() where id = s.win_id and discord_state = 'waiting' and deleted_at is null;
  update policies set draft_day = extract(day from p_draft)::int where id = s.policy_id and source = 'call_sheet';
  update call_sheets set sale = sale || jsonb_build_object('approved', true, 'approved_at', now(), 'draft', p_draft), updated_at = now() where id = s.id returning * into s;
  return call_sheet_json(s);
end; $$;

-- p_next_at: a normal follow up on that day. Null: not interested, no follow up.
create or replace function public.call_sheet_not_sold(p_id uuid, p_reason text, p_next_at timestamptz default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s call_sheets := call_sheet_mine(p_id); lid uuid; l record; words text;
begin
  if s.status = 'sold' then raise exception 'This one is already marked Sold' using errcode = '55000'; end if;
  words := case p_reason when 'think' then 'Wants to think about it' when 'spouse' then 'Wants to talk it over' when 'price' then 'Price' when 'compare' then 'Comparing other offers'
             when 'covered' then 'Already covered' when 'call_dropped' then 'The call dropped' when 'busy' then 'Bad time to talk' when 'no_fit' then 'No plan fit' when 'other' then 'Another reason' end;
  if words is null then raise exception 'Pick a reason' using errcode = '22023', hint = 'reason'; end if;
  if p_next_at is not null and (p_next_at <= now() or p_next_at > now() + interval '2 years') then raise exception 'Pick a follow up date in the future' using errcode = '22023', hint = 'next'; end if;
  lid := call_sheet_lead(s, false);
  select outcome, inbound_stage into l from leads where id = lid;
  if p_next_at is not null then
    if lid is null or l.outcome in ('sold', 'not_interested') or l.inbound_stage in ('sold', 'lost') then
      s.lead_id := null; lid := call_sheet_lead(s, true); perform set_inbound_outcome(lid, 'follow_up', words, p_next_at);
    elsif l.outcome = 'follow_up' or l.inbound_stage = 'follow_up' then                                             -- talked again, still a follow up: a new day
      update leads set follow_up_at = p_next_at, outcome_at = now(), outcome_by = auth.uid() where id = lid;
      insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_id, actor_name, actor_role)
      select lid, s.agent_id, 'outcome', 'Follow up', jsonb_build_object('outcome', 'follow_up', 'from_stage', 'follow_up', 'note', words, 'follow_up_at', p_next_at),
             p.id, coalesce(nullif(btrim(p.full_name), ''), 'Unknown'), p.role::text from profiles p where p.id = auth.uid();
    else perform set_inbound_outcome(lid, 'follow_up', words, p_next_at); end if;
  elsif lid is not null and not (coalesce(l.outcome, '') in ('sold', 'not_interested') or coalesce(l.inbound_stage, '') in ('sold', 'lost')) then
    perform set_inbound_outcome(lid, 'not_interested', null, null, words);
  end if;                                                                     -- nobody to follow up and no lead: only the sheet says so
  update call_sheets set status = 'not_sold', reason = words, next_at = p_next_at, lead_id = lid, done_at = now(), updated_at = now() where id = s.id returning * into s;
  return call_sheet_json(s);
end; $$;

-- Everything personal goes; what stays is the lead type, source and result (for What's working).
create or replace function public.call_sheet_erase(p_id uuid) returns void
language sql volatile security definer set search_path = public as $$
  delete from call_sheet_health where sheet_id = p_id;
  update call_sheets set info = coalesce((select jsonb_object_agg(key, value) from jsonb_each(info) where key in ('lead_type', 'source')), '{}'::jsonb),
         phone = null, sale = case when sale is not null then jsonb_strip_nulls(jsonb_build_object('ap', sale -> 'ap')) end, erased_at = now() where id = p_id;
$$;
revoke all on function public.call_sheet_erase(uuid) from public, anon, authenticated;

create or replace function public.call_sheet_wrong(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := call_sheet_me(); s call_sheets;
begin
  select * into s from call_sheets where id = p_id and agent_id = me for update;
  if s.id is null or s.status = 'wrong' then return jsonb_build_object('ok', true); end if;                          -- never saved, or already gone
  if s.status = 'sold' then raise exception 'This one is already marked Sold' using errcode = '55000'; end if;
  update call_sheets set status = 'wrong', done_at = now(), updated_at = now(), lead_id = null where id = s.id;
  perform call_sheet_erase(s.id);
  return jsonb_build_object('ok', true);
end; $$;

create or replace function public.call_sheet_health_delete(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s call_sheets := call_sheet_mine(p_id);
begin
  delete from call_sheet_health where sheet_id = s.id;
  return jsonb_build_object('ok', true);
end; $$;

-- 8. What's working -------------------------------------------------------------------------------------------------------------
-- People talked to, sales and AP by lead type and source. Sheets, plus leads with a result and no sheet. Each person once.
create or replace function public.call_sheet_stats(p_days int default 90) returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select call_sheet_me() id), since as (select now() - make_interval(days => greatest(1, least(coalesce(p_days, 90), 730))) t),
  x as (
    select coalesce(s.info ->> 'lead_type', l.lead_type) lt, coalesce(nullif(s.info ->> 'source', 'ohvara'), case l.lead_source when 'meta' then 'facebook' else l.lead_source end, s.info ->> 'source') src,
           s.status = 'sold' sold, case when s.status = 'sold' then coalesce(l.sale_ap, c.sale_ap, (s.sale ->> 'ap')::numeric) end ap
      from call_sheets s join me on me.id = s.agent_id cross join since left join leads l on l.id = s.lead_id left join policies c on c.id = s.policy_id
     where s.status <> 'wrong' and coalesce(s.done_at, s.created_at) >= since.t
    union all
    select l.lead_type, case l.lead_source when 'meta' then 'facebook' else l.lead_source end, l.outcome = 'sold', case when l.outcome = 'sold' then l.sale_ap end
      from leads l join me on me.id = l.assigned_rep_id cross join since
     where l.outcome is not null and l.lead_type <> 'cancellation' and coalesce(l.outcome_at, l.created_at) >= since.t
       and not exists (select 1 from call_sheets s where s.lead_id = l.id and s.agent_id = me.id and s.status <> 'wrong')),
  g as (select lt, src, count(*) talked, count(*) filter (where sold) sales, coalesce(sum(ap), 0) ap from x group by lt, src)
  select jsonb_build_object('days', (select extract(day from now() - t)::int from since),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('lead_type', lt, 'source', src, 'talked', talked, 'sales', sales, 'ap', ap) order by sales desc, talked desc, lt, src) from g), '[]'::jsonb))
$$;

revoke all on function public.call_sheet_get(uuid, uuid), public.my_call_sheets(), public.call_sheet_save(uuid, jsonb), public.call_sheet_sold(uuid, jsonb),
  public.call_sheet_approved(uuid, date), public.call_sheet_not_sold(uuid, text, timestamptz), public.call_sheet_wrong(uuid), public.call_sheet_health_delete(uuid),
  public.call_sheet_stats(int) from public, anon;
grant execute on function public.call_sheet_get(uuid, uuid), public.my_call_sheets(), public.call_sheet_save(uuid, jsonb), public.call_sheet_sold(uuid, jsonb),
  public.call_sheet_approved(uuid, date), public.call_sheet_not_sold(uuid, text, timestamptz), public.call_sheet_wrong(uuid), public.call_sheet_health_delete(uuid),
  public.call_sheet_stats(int) to authenticated;

-- 9. How long it's kept ------------------------------------------------------------------------------------------------------------
create or replace function public.call_sheet_purge() returns int
language plpgsql volatile security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from call_sheets where erased_at is null and (
             (status = 'not_sold' and next_at is null and done_at < now() - interval '30 days')
          or (status in ('open', 'not_sold') and greatest(updated_at, coalesce(next_at, updated_at)) < now() - interval '90 days')
          or (status = 'sold' and done_at < now() - interval '90 days')) limit 5000 loop
    perform call_sheet_erase(r.id); n := n + 1;
  end loop;
  return n;
end; $$;
revoke all on function public.call_sheet_purge() from public, anon, authenticated;
grant execute on function public.call_sheet_purge() to service_role;

create or replace function public.call_sheets_account_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin delete from call_sheets where agent_id = new.id; return null; end; $$;
revoke all on function public.call_sheets_account_gone() from public, anon, authenticated;
drop trigger if exists call_sheets_account_gone on public.profiles;
create trigger call_sheets_account_gone after update of deleted_at on public.profiles for each row
  when (old.deleted_at is null and new.deleted_at is not null) execute function public.call_sheets_account_gone();

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') or to_regnamespace('cron') is not null then
    perform cron.schedule('call-sheet-purge', '25 9 * * *', 'select public.call_sheet_purge()');
  end if;
end $$;

-- 10. The test team only -------------------------------------------------------------------------------------------------------------
update public.agent_teams set call_sheets_on = true where is_test;

-- 11. Athena, while talking: she may fill in the sheet (never its health answers) --------------------------------------------
do $$
declare src text; a text;
begin
  select replace(pg_get_functiondef('public.athena_call_as(uuid,text,jsonb)'::regprocedure), chr(13), '') into src;
  if position('call_sheet_save' in src) = 0 then
    a := '''athena_todo_add'', ''set_notification_mute'')';
    if position(a in src) = 0 then raise exception 'P1241: athena_call_as (list) changed, re-check before applying'; end if;
    src := replace(src, a, '''athena_todo_add'', ''set_notification_mute'', ''my_call_sheets'', ''call_sheet_save'')');
    a := '    when ''team_tracker'' then team_tracker()' || chr(10);
    if position(a in src) = 0 then raise exception 'P1241: athena_call_as (calls) changed, re-check before applying'; end if;
    execute replace(src, a, a || '    when ''my_call_sheets'' then my_call_sheets()' || chr(10)
      || '    when ''call_sheet_save'' then call_sheet_save((p_args ->> ''p_id'')::uuid, (p_args -> ''p_patch'') - ''health'')' || chr(10));
  end if;
end $$;
