-- 343_p1188_team_wins.sql — P1188 (Brayden, Dec 15–16): deals posted in the Saint Imperial WhatsApp become team wins.
--
--   "They post deals in the Saint Imperial WhatsApp. They don't have to post anywhere else. It automatically updates in the
--    Discord and the portal. Leaderboard and wins nobody can type in; it should update automatically."
--   Dec 16: "Track every WhatsApp sender by their phone number from their first deal, even with no Ohvara account and no
--    Discord. Show them by a real name a Team Leader sets once (default to their WhatsApp name until then). Their deals
--    count on the portal Team leaderboard and Discord right away. When they later sign up and verify that same phone,
--    all their past deals automatically become their stats (no double counting). Leaders can also link by hand."
--
--   * team_wa_senders: every person who has posted a deal in the team WhatsApp, keyed by their number (from the first
--     deal on): their WhatsApp name, the real name a leader sets once, and an optional hand link to an agent.
--   * Who a sender is, worked out on every read (never stored on the deal): the agent a leader linked, else the agent on
--     the team whose verified cell is that number, else nobody yet (the sender counts on their own). So the moment an
--     agent on the team verifies that cell, every past deal from it is theirs, with nothing to migrate.
--   * team_wins: one row per deal the read-only WhatsApp bot (ohvara-bot/) parsed: sender number, carrier, product, AP,
--     when, and its Discord message. Never a client name or the post's text. Nobody reads the tables directly.
--   * team_sales_all(): every sale of an agent on the team = portal sales (P1183 rule) + their WhatsApp deals; a WhatsApp
--     deal and a portal Sold of the same AP within 24 h count once (one win, both sources). team_sender_deals(): the
--     deals of senders who aren't an agent yet. Both feed the members' page, the leader's page and the Discord board.
--   * Leaders: team_page gains senders (board rows + who they are), wins; team_wa_name / team_wa_link / team_win_delete.
--   * Bot (service role): team_win_sync, team_win_revoke, team_win_discord, team_bot_todo (incl. Discord posts whose name
--     changed: a leader named the sender, or they became an agent), team_board, team_bot_state_get/_put, team_bot_alert.

begin;

-- 1. Tables ------------------------------------------------------------------------------------------------------------
create table if not exists public.team_wa_senders (
  team_id    uuid not null references public.agent_teams(id) on delete cascade,
  sender_key text not null check (length(sender_key) between 2 and 80),   -- '+15125550123', or 'lid:…' if WhatsApp hides it
  wa_name    text check (wa_name is null or length(wa_name) <= 60),       -- their WhatsApp name, latest seen
  real_name  text check (real_name is null or length(real_name) between 2 and 60),  -- set once by a leader
  agent_id   uuid references public.profiles(id) on delete set null,      -- a leader's hand link (optional)
  first_at   timestamptz not null default now(),
  last_at    timestamptz not null default now(),
  named_by   uuid references public.profiles(id) on delete set null,
  named_at   timestamptz,
  linked_by  uuid references public.profiles(id) on delete set null,
  linked_at  timestamptz,
  primary key (team_id, sender_key)
);
alter table public.team_wa_senders enable row level security;
revoke all on public.team_wa_senders from public, anon, authenticated;
comment on table public.team_wa_senders is
  'P1188: everyone who posted a deal in the team WhatsApp, by number. Real name set by a leader. Read through functions only.';

create table if not exists public.team_wins (
  id            uuid primary key default gen_random_uuid(),
  team_id       uuid not null references public.agent_teams(id) on delete cascade,
  source        text not null default 'whatsapp' check (source in ('whatsapp')),
  source_msg_id text not null check (length(source_msg_id) between 1 and 200),   -- WhatsApp message id + '#n' (deal n of the post)
  sender_key    text not null check (length(sender_key) between 2 and 80),
  sender_name   text check (sender_name is null or length(sender_name) <= 60),   -- WhatsApp name on this post
  carrier       text check (carrier is null or length(carrier) <= 60),
  product       text check (product is null or length(product) <= 60),
  ap            numeric(12,2) check (ap is null or (ap > 0 and ap < 1000000)),
  posted_at     timestamptz not null,
  discord_message_id text check (discord_message_id is null or discord_message_id ~ '^[0-9]{5,25}$'),
  discord_state text not null default 'pending' check (discord_state in ('pending', 'posted', 'gone')),
  discord_name  text,                                                              -- the name the Discord post shows
  deleted_at    timestamptz,
  deleted_by    uuid references public.profiles(id) on delete set null,
  deleted_why   text check (deleted_why is null or deleted_why in ('leader', 'admin', 'sender', 'edited')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (source, source_msg_id),
  foreign key (team_id, sender_key) references public.team_wa_senders (team_id, sender_key) on delete cascade
);
create index if not exists team_wins_team_idx on public.team_wins (team_id, posted_at desc) where deleted_at is null;
create index if not exists team_wins_sender_idx on public.team_wins (team_id, sender_key);
alter table public.team_wins enable row level security;
revoke all on public.team_wins from public, anon, authenticated;
comment on table public.team_wins is
  'P1188: deals the WhatsApp bot read from the team group. No client data. Read/written only through functions.';

-- The bot's small memory: WhatsApp cursor, the pinned leaderboard message id, last heartbeat.
create table if not exists public.team_bot_state (
  key        text primary key check (length(key) between 1 and 60),
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.team_bot_state enable row level security;
revoke all on public.team_bot_state from public, anon, authenticated;

-- 2. Admin alert type (the WhatsApp session logged out, Discord failing) ----------------------------------------------
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select 'team_bot_alert', array['admin'], 'The team deal bot needs attention', false, null, true, true, false, true,
       coalesce((select max(sort) from public.notification_types), 0) + 1, true
 where not exists (select 1 from public.notification_types t where t.type = 'team_bot_alert');

-- 3. Who is who ----------------------------------------------------------------------------------------------------------
-- Our house team (Saint Imperial) when the bot doesn't name one.
create or replace function public.team_bot_team(p_team uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(p_team, (select id from agent_teams where kind = 'house' and active order by created_at limit 1))
$$;
revoke all on function public.team_bot_team(uuid) from public, anon, authenticated;

-- The agent on the team a sender is: a leader's link, else the agent whose verified cell is that number, else the
-- agent whose profile phone is (the verify step writes both). Nobody yet → null.
create or replace function public.team_sender_agent(p_team uuid, p_sender text) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.agent_id from team_wa_senders s join agent_team_members m on m.agent_id = s.agent_id and m.team_id = p_team
      where s.team_id = p_team and s.sender_key = p_sender),
    (select m.agent_id from agent_team_members m join deedstone_agent_lines l on l.agent_id = m.agent_id
      where m.team_id = p_team and p_sender like '+%' and l.call_phone = p_sender order by m.joined_at limit 1),
    (select m.agent_id from agent_team_members m join profiles p on p.id = m.agent_id
      where m.team_id = p_team and p_sender like '+%' and sms_e164(p.phone) = p_sender order by m.joined_at limit 1))
$$;
revoke all on function public.team_sender_agent(uuid, text) from public, anon, authenticated;

-- A sender's name: the real name a leader set, else their WhatsApp name. p_short: "Roos Smith" → "Roos S." (real names
-- only; a WhatsApp name is shown as it is).
create or replace function public.team_sender_label(s team_wa_senders, p_short boolean) returns text
language sql stable security definer set search_path = public as $$
  select case when nullif(btrim(s.real_name), '') is not null
              then case when p_short then team_short_name(s.real_name) else btrim(s.real_name) end
              else coalesce(nullif(btrim(s.wa_name), ''), 'WhatsApp') end
$$;
revoke all on function public.team_sender_label(public.team_wa_senders, boolean) from public, anon, authenticated;

-- Live deals of a team with who they belong to now (agent or null).
create or replace function public.team_wins_resolved(p_team uuid)
returns table (id uuid, sender_key text, agent uuid, at timestamptz, ap numeric, carrier text, product text)
language sql stable security definer set search_path = public as $$
  with s as (select x.sender_key, team_sender_agent(p_team, x.sender_key) agent
               from team_wa_senders x where x.team_id = p_team)
  select w.id, w.sender_key, s.agent, w.posted_at, w.ap, w.carrier, w.product
    from team_wins w join s on s.sender_key = w.sender_key
   where w.team_id = p_team and w.deleted_at is null
$$;
revoke all on function public.team_wins_resolved(uuid) from public, anon, authenticated;

-- 4. Every sale, counted once ----------------------------------------------------------------------------------------------
-- Agents: portal sales (P1183 rule) paired with their WhatsApp deals of the same AP posted within 24 hours. Pairs are
-- one-to-one: a WhatsApp deal and a portal sale pair when each is the other's nearest (in time) candidate. A pair is
-- one sale; anything unpaired counts on its own.
create or replace function public.team_sales_all(p_team uuid)
returns table (agent uuid, at timestamptz, ap numeric, carrier text, product text, sources text[], win_id uuid)
language sql stable security definer set search_path = public as $$
  with p as (
    select 'L' || l.id pid, l.assigned_rep_id agent, coalesce(l.outcome_at, l.created_at) at, l.sale_ap ap,
           nullif(btrim(l.sale_carrier), '') carrier, nullif(btrim(l.sale_product), '') product
      from leads l join agent_team_members m on m.agent_id = l.assigned_rep_id and m.team_id = p_team
     where l.outcome = 'sold' and l.lead_type <> 'cancellation'
    union all
    select 'P' || c.id, c.agent_id, c.created_at, c.sale_ap, nullif(btrim(c.carrier_name), ''), nullif(btrim(coalesce(c.sale_product, c.product_name)), '')
      from policies c join agent_team_members m on m.agent_id = c.agent_id and m.team_id = p_team
     where c.sale_ap is not null and c.archived_at is null and c.status::text not in ('Follow-up', 'Not Interested', 'Not Approved')),
  w as (select r.id, r.agent, r.at, r.ap, r.carrier, r.product from team_wins_resolved(p_team) r where r.agent is not null),
  cand as (
    select w.id wid, p.pid, abs(extract(epoch from (w.at - p.at))) gap
      from w join p on p.agent = w.agent and p.ap = w.ap and abs(extract(epoch from (w.at - p.at))) <= 86400),
  pair as (
    select c.wid, c.pid from (
      select cand.*, row_number() over (partition by wid order by gap, pid) rw,
                     row_number() over (partition by pid order by gap, wid) rp
        from cand) c
     where c.rw = 1 and c.rp = 1)
  select p.agent, p.at, p.ap, coalesce(p.carrier, w.carrier), coalesce(p.product, w.product),
         case when w.id is null then array['portal'] else array['portal', 'whatsapp'] end, w.id
    from p left join pair on pair.pid = p.pid left join w on w.id = pair.wid
  union all
  select w.agent, w.at, w.ap, w.carrier, w.product, array['whatsapp'], w.id
    from w where not exists (select 1 from pair where pair.wid = w.id)
$$;
revoke all on function public.team_sales_all(uuid) from public, anon, authenticated;

-- Same shape as P1183's, so every per-agent reader of it counts their WhatsApp deals (once).
create or replace function public.team_sales_of(p_team uuid)
returns table (agent uuid, at timestamptz, ap numeric, carrier text, product text)
language sql stable security definer set search_path = public as $$
  select s.agent, s.at, s.ap, s.carrier, s.product from team_sales_all(p_team) s
$$;
revoke all on function public.team_sales_of(uuid) from public, anon, authenticated;

-- Deals of senders who aren't an agent on the team (yet).
create or replace function public.team_sender_deals(p_team uuid)
returns table (sender_key text, at timestamptz, ap numeric, carrier text, product text, win_id uuid)
language sql stable security definer set search_path = public as $$
  select r.sender_key, r.at, r.ap, r.carrier, r.product, r.id from team_wins_resolved(p_team) r where r.agent is null
$$;
revoke all on function public.team_sender_deals(uuid) from public, anon, authenticated;

-- Senders who aren't agents, with their AP / deals per period from the given starts. p_leader: their number too.
-- Members get an opaque id (never the number).
create or replace function public.team_sender_rows(p_team uuid, p_day timestamptz, p_wk timestamptz, p_mo timestamptz,
                                                   p_leader boolean, p_short boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) from (
    select jsonb_build_object(
             'id', 'wa:' || left(md5(s.sender_key), 12), 'whatsapp', true, 'name', team_sender_label(s, p_short),
             'today', jsonb_build_object('ap', coalesce(sum(d.ap) filter (where d.at >= p_day), 0), 'sales', count(*) filter (where d.at >= p_day)),
             'week',  jsonb_build_object('ap', coalesce(sum(d.ap) filter (where d.at >= p_wk), 0),  'sales', count(*) filter (where d.at >= p_wk)),
             'month', jsonb_build_object('ap', coalesce(sum(d.ap) filter (where d.at >= p_mo), 0),  'sales', count(*) filter (where d.at >= p_mo)),
             'all',   jsonb_build_object('ap', coalesce(sum(d.ap), 0), 'sales', count(*)))
           || case when p_leader then jsonb_build_object(
                'sender_key', s.sender_key, 'wa_name', s.wa_name, 'named', nullif(btrim(s.real_name), '') is not null,
                'ends', case when s.sender_key like '+%' then right(s.sender_key, 4) end,
                'first_at', s.first_at, 'last_at', s.last_at) else '{}'::jsonb end x
      from team_wa_senders s join team_sender_deals(p_team) d on d.sender_key = s.sender_key
     where s.team_id = p_team
     group by s.team_id, s.sender_key, s.wa_name, s.real_name, s.agent_id, s.first_at, s.last_at,
              s.named_by, s.named_at, s.linked_by, s.linked_at) z
$$;
revoke all on function public.team_sender_rows(uuid, timestamptz, timestamptz, timestamptz, boolean, boolean) from public, anon, authenticated;

-- The wins feed (last 30 days, newest first): who, carrier, product, AP, when, sources. Never a client.
-- p_leader: win ids (to delete) and the sender's number key; members get neither.
create or replace function public.team_wins_feed(p_team uuid, p_leader boolean, p_limit int) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(z.w order by z.at desc), '[]'::jsonb) from (
    select y.w, y.at from (
      select jsonb_build_object('agent_id', s.agent, 'name', team_short_name(p.full_name), 'avatar_color', p.avatar_color,
                                'carrier', s.carrier, 'product', s.product, 'ap', s.ap, 'at', s.at,
                                'sources', to_jsonb(s.sources))
             || case when p_leader then jsonb_build_object('win_id', s.win_id) else '{}'::jsonb end w, s.at
        from team_sales_all(p_team) s join profiles p on p.id = s.agent
       where s.at > now() - interval '30 days'
      union all
      select jsonb_build_object('agent_id', null, 'id', 'wa:' || left(md5(d.sender_key), 12), 'whatsapp', true,
                                'name', team_sender_label(x, not p_leader), 'named', nullif(btrim(x.real_name), '') is not null,
                                'carrier', d.carrier, 'product', d.product, 'ap', d.ap, 'at', d.at, 'sources', jsonb_build_array('whatsapp'))
             || case when p_leader then jsonb_build_object('win_id', d.win_id, 'sender_key', d.sender_key) else '{}'::jsonb end, d.at
        from team_sender_deals(p_team) d join team_wa_senders x on x.team_id = p_team and x.sender_key = d.sender_key
       where d.at > now() - interval '30 days'
    ) y order by y.at desc limit greatest(1, least(coalesce(p_limit, 20), 50))) z
$$;
revoke all on function public.team_wins_feed(uuid, boolean, int) from public, anon, authenticated;

-- Every deal of the team (agents + senders), for the AP trend.
create or replace function public.team_deal_amounts(p_team uuid) returns table (at timestamptz, ap numeric)
language sql stable security definer set search_path = public as $$
  select s.at, s.ap from team_sales_all(p_team) s
  union all
  select d.at, d.ap from team_sender_deals(p_team) d
$$;
revoke all on function public.team_deal_amounts(uuid) from public, anon, authenticated;

-- 5. Members' page: as P1183; senders who aren't agents yet rank on the same board, wins say where they came from --
create or replace function public.team_member_page() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); pr profiles; tid uuid; t agent_teams; tz text; nowl timestamp; d_day date; d_wk date; d_mo date;
        day_at timestamptz; wk_at timestamptz; mo_at timestamptz; agents jsonb; senders jsonb; wins jsonb; trend jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into pr from profiles where id = me;
  if pr.role::text is distinct from 'agent' or not coalesce(pr.is_active, true) then raise exception 'Agents only' using errcode = '42501'; end if;
  tid := agent_team_of(me);
  if tid is null then raise exception 'Team members only' using errcode = '42501'; end if;
  select * into t from agent_teams where id = tid;
  if not (t.kind = 'house' or agency_is_on(t.status)) then raise exception 'Your team is off right now' using errcode = 'P0001', hint = 'off'; end if;

  tz := coalesce(nullif(btrim(pr.timezone), ''), 'America/Chicago');
  begin nowl := now() at time zone tz; exception when others then tz := 'America/Chicago'; nowl := now() at time zone tz; end;
  d_day := nowl::date; d_wk := date_trunc('week', nowl)::date; d_mo := date_trunc('month', nowl)::date;
  day_at := d_day::timestamp at time zone tz; wk_at := d_wk::timestamp at time zone tz; mo_at := d_mo::timestamp at time zone tz;

  senders := team_sender_rows(tid, day_at, wk_at, mo_at, false, true);

  -- one board: agents and senders ranked together (AP, then more deals, then name)
  with mem as (
    select p.id::text pid, p.id, coalesce(nullif(btrim(p.full_name), ''), 'Agent') full_name, p.avatar_color, (p.id = t.leader_id or m.role = 'leader') leader
      from agent_team_members m join profiles p on p.id = m.agent_id where m.team_id = tid),
  agg as (
    select mem.pid, team_short_name(mem.full_name) nm,
           coalesce(sum(s.ap) filter (where s.at >= day_at), 0) td_ap, count(s.at) filter (where s.at >= day_at) td_n,
           coalesce(sum(s.ap) filter (where s.at >= wk_at), 0)  wk_ap, count(s.at) filter (where s.at >= wk_at)  wk_n,
           coalesce(sum(s.ap) filter (where s.at >= mo_at), 0)  mo_ap, count(s.at) filter (where s.at >= mo_at)  mo_n,
           coalesce(sum(s.ap), 0) al_ap, count(s.at) al_n
      from mem left join team_sales_of(tid) s on s.agent = mem.id
     group by mem.pid, mem.full_name
    union all
    select x->>'id', x->>'name', (x->'today'->>'ap')::numeric, (x->'today'->>'sales')::bigint, (x->'week'->>'ap')::numeric, (x->'week'->>'sales')::bigint,
           (x->'month'->>'ap')::numeric, (x->'month'->>'sales')::bigint, (x->'all'->>'ap')::numeric, (x->'all'->>'sales')::bigint
      from jsonb_array_elements(senders) x),
  ranked as (
    select agg.*,
           row_number() over (order by td_ap desc, td_n desc, nm, pid) td_r,
           row_number() over (order by wk_ap desc, wk_n desc, nm, pid) wk_r,
           row_number() over (order by mo_ap desc, mo_n desc, nm, pid) mo_r,
           row_number() over (order by al_ap desc, al_n desc, nm, pid) al_r
      from agg),
  out as (
    select r.*, jsonb_build_object(
             'today', jsonb_build_object('ap', r.td_ap, 'rank', r.td_r), 'week', jsonb_build_object('ap', r.wk_ap, 'rank', r.wk_r),
             'month', jsonb_build_object('ap', r.mo_ap, 'rank', r.mo_r), 'all', jsonb_build_object('ap', r.al_ap, 'rank', r.al_r)) periods
      from ranked r)
  select coalesce((select jsonb_agg(jsonb_build_object(
           'agent_id', m.id, 'name', o.nm, 'avatar_color', m.avatar_color, 'leader', m.leader, 'owner', m.id = t.leader_id, 'you', m.id = me,
           'on_call', exists (select 1 from dialer_calls d where d.agent_id = m.id and d.status = 'connected' and d.connected_at > now() - interval '3 hours')
                   or exists (select 1 from deedstone_calls c where c.agent_id = m.id and c.team_id = tid and c.conference is not null
                                and c.status = 'live' and c.created_at > now() - interval '3 hours')) || o.periods order by o.nm, m.id)
             from out o join mem m on m.pid = o.pid), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('id', o.pid, 'name', o.nm, 'whatsapp', true) || o.periods order by o.nm)
             from out o where o.pid like 'wa:%'), '[]'::jsonb)
    into agents, senders;

  wins := team_wins_feed(tid, false, 20);

  with s as (select (x.at at time zone tz)::date d, coalesce(x.ap, 0) ap from team_deal_amounts(tid) x)
  select jsonb_build_object(
    'days', (select jsonb_agg(coalesce((select sum(s.ap) from s where s.d = g::date), 0) order by g)
               from generate_series((d_day - 29)::timestamp, d_day::timestamp, interval '1 day') g),
    'months', (select jsonb_agg(coalesce((select sum(s.ap) from s where date_trunc('month', s.d::timestamp) = g), 0) order by g)
                 from generate_series(d_mo::timestamp - interval '11 months', d_mo::timestamp, interval '1 month') g))
    into trend;

  return jsonb_build_object(
    'team', jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind),
    'role', 'member', 'tz', tz, 'day_start', d_day, 'week_start', d_wk, 'month_start', d_mo,
    'agents', agents, 'senders', senders, 'wins', wins, 'trend', trend);
end; $$;
revoke all on function public.team_member_page() from public, anon;
grant execute on function public.team_member_page() to authenticated;

-- 6. Leader's page: as P1169 (agents' sales read team_sales_of: WhatsApp counted once) + senders + wins ----------------
create or replace function public.team_page() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; t agent_teams; tz text; nowl timestamp; d_day date; d_wk date; d_mo date;
        day_at timestamptz; wk_at timestamptz; mo_at timestamptz; agents jsonb; trend jsonb; wins jsonb; senders jsonb; linked jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  tid := agent_team_led_by(me);
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  select * into t from agent_teams where id = tid;
  select coalesce(nullif(btrim(timezone), ''), 'America/Chicago') into tz from profiles where id = me;
  begin nowl := now() at time zone tz; exception when others then tz := 'America/Chicago'; nowl := now() at time zone tz; end;
  d_day := nowl::date; d_wk := date_trunc('week', nowl)::date; d_mo := date_trunc('month', nowl)::date;
  day_at := d_day::timestamp at time zone tz; wk_at := d_wk::timestamp at time zone tz; mo_at := d_mo::timestamp at time zone tz;

  select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) into agents from (
    select jsonb_build_object(
      'agent_id', p.id, 'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'), 'avatar_color', p.avatar_color,
      'leader', p.id = t.leader_id or m.role = 'leader', 'owner', p.id = t.leader_id, 'you', p.id = me, 'joined_at', m.joined_at,
      'on', coalesce(p.billing_exempt, false) or servicing_active(p.id) or leads_active(p.id) or dialer_plan_on(p.id),
      'today', jsonb_build_object('appointments', ap.td, 'sales', so.td_n, 'ap', so.td_ap, 'no_ap', so.td_x),
      'week',  jsonb_build_object('appointments', ap.wk, 'sales', so.wk_n, 'ap', so.wk_ap, 'no_ap', so.wk_x),
      'month', jsonb_build_object('appointments', ap.mo, 'sales', so.mo_n, 'ap', so.mo_ap, 'no_ap', so.mo_x),
      'all',   jsonb_build_object('appointments', ap.al, 'sales', so.al_n, 'ap', so.al_ap, 'no_ap', so.al_x),
      'dialer_minutes_week', dialer_usage_minutes(p.id, d_wk, d_wk + 7),
      'dialer_month', dialer_stats_for(p.id, mo_at),
      'last_active', greatest((select max(last_seen_at) from push_devices where profile_id = p.id),
                              (select u.last_sign_in_at from auth.users u where u.id = p.id))) x
      from agent_team_members m join profiles p on p.id = m.agent_id
      cross join lateral (
        select count(*) filter (where q.at >= day_at) td, count(*) filter (where q.at >= wk_at) wk,
               count(*) filter (where q.at >= mo_at) mo, count(*) al
          from (select coalesce(l.delivered_at, l.created_at) at
                  from leads l
                 where l.assigned_rep_id = p.id and l.lead_type <> 'cancellation'
                   and l.inbound_product is distinct from 'live_call'
                   and (l.booking_id is not null or l.va_outcome = 'booked' or l.outcome is not null)) q) ap
      cross join lateral (
        select count(*) filter (where s.at >= day_at) td_n, coalesce(sum(s.ap) filter (where s.at >= day_at), 0) td_ap,
               count(*) filter (where s.at >= day_at and s.ap is null) td_x,
               count(*) filter (where s.at >= wk_at) wk_n, coalesce(sum(s.ap) filter (where s.at >= wk_at), 0) wk_ap,
               count(*) filter (where s.at >= wk_at and s.ap is null) wk_x,
               count(*) filter (where s.at >= mo_at) mo_n, coalesce(sum(s.ap) filter (where s.at >= mo_at), 0) mo_ap,
               count(*) filter (where s.at >= mo_at and s.ap is null) mo_x,
               count(*) al_n, coalesce(sum(s.ap), 0) al_ap, count(*) filter (where s.ap is null) al_x
          from team_sales_of(tid) s where s.agent = p.id) so
     where m.team_id = tid) z;

  with s as (select (x.at at time zone tz)::date d, coalesce(x.ap, 0) ap from team_deal_amounts(tid) x)
  select jsonb_build_object(
    'days', (select jsonb_agg(coalesce((select sum(s.ap) from s where s.d = g::date), 0) order by g)
               from generate_series((d_day - 29)::timestamp, d_day::timestamp, interval '1 day') g),
    'months', (select jsonb_agg(coalesce((select sum(s.ap) from s where date_trunc('month', s.d::timestamp) = g), 0) order by g)
                 from generate_series(d_mo::timestamp - interval '11 months', d_mo::timestamp, interval '1 month') g))
    into trend;

  wins := team_wins_feed(tid, true, 30);
  senders := team_sender_rows(tid, day_at, wk_at, mo_at, true, false);

  -- WhatsApp numbers that are an agent on the team: by a leader's hand link, or by the agent's verified cell
  select coalesce(jsonb_agg(jsonb_build_object(
           'sender_key', s.sender_key, 'wa_name', s.wa_name, 'agent_id', a.agent, 'agent_name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'),
           'how', case when s.agent_id = a.agent then 'hand' else 'cell' end,
           'ends', case when s.sender_key like '+%' then right(s.sender_key, 4) end) order by p.full_name), '[]'::jsonb)
    into linked
    from team_wa_senders s
    cross join lateral (select team_sender_agent(tid, s.sender_key) agent) a
    join profiles p on p.id = a.agent
   where s.team_id = tid;

  return jsonb_build_object(
    'team', jsonb_build_object('id', t.id, 'name', t.name, 'kind', t.kind, 'status', t.status),
    'role', case when t.kind = 'agency' then 'owner' else 'leader' end, 'owner', t.leader_id = me,
    'day_start', d_day, 'week_start', d_wk, 'month_start', d_mo, 'tz', tz,
    'agents', agents, 'trend', trend, 'wins', wins, 'senders', senders, 'linked', linked);
end; $$;
revoke all on function public.team_page() from public, anon;
grant execute on function public.team_page() to authenticated;

-- 7. Leader tools --------------------------------------------------------------------------------------------------------
-- Delete a wrong WhatsApp win (the bot then takes it off Discord and redoes the leaderboard). Team Leader / owner of the
-- win's team, or an admin.
create or replace function public.team_win_delete(p_win uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); w team_wins; adm boolean := coalesce(is_admin(), false); mine boolean;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into w from team_wins where id = p_win for update;
  mine := coalesce(agent_team_led_by(me) = w.team_id, false);
  if w.id is null or not (adm or mine) then raise exception 'Team leaders only' using errcode = '42501'; end if;
  if w.deleted_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  update team_wins set deleted_at = now(), deleted_by = me, deleted_why = case when mine then 'leader' else 'admin' end, updated_at = now()
   where id = p_win;
  return jsonb_build_object('ok', true);
end; $$;
revoke all on function public.team_win_delete(uuid) from public, anon;
grant execute on function public.team_win_delete(uuid) to authenticated;

-- A sender's real name, set once by a leader (empty = back to their WhatsApp name). Shown on the Team page and Discord.
create or replace function public.team_wa_name(p_sender text, p_name text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; nm text := nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  tid := agent_team_led_by(me);
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  if nm is not null and (length(nm) < 2 or length(nm) > 60 or nm !~ '[[:alpha:]]') then
    raise exception 'Type their name (2 to 60 letters)' using errcode = 'P0001';
  end if;
  update team_wa_senders set real_name = nm, named_by = me, named_at = now() where team_id = tid and sender_key = p_sender;
  if not found then raise exception 'That WhatsApp number isn''t on your team' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true, 'name', nm);
end; $$;
revoke all on function public.team_wa_name(text, text) from public, anon;
grant execute on function public.team_wa_name(text, text) to authenticated;

-- Link a WhatsApp number to an agent on the team by hand (p_agent null = take the hand link off). All of its deals,
-- past and future, count for that agent.
create or replace function public.team_wa_link(p_sender text, p_agent uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; n int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  tid := agent_team_led_by(me);
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  if not exists (select 1 from team_wa_senders where team_id = tid and sender_key = p_sender) then
    raise exception 'That WhatsApp number isn''t on your team' using errcode = 'P0001';
  end if;
  if p_agent is not null and not exists (select 1 from agent_team_members where team_id = tid and agent_id = p_agent) then
    raise exception 'Pick an agent on your team' using errcode = 'P0001';
  end if;
  update team_wa_senders set agent_id = p_agent, linked_by = me, linked_at = now() where team_id = tid and sender_key = p_sender;
  select count(*) into n from team_wins where team_id = tid and sender_key = p_sender and deleted_at is null;
  return jsonb_build_object('ok', true, 'deals', n);
end; $$;
revoke all on function public.team_wa_link(text, uuid) from public, anon;
grant execute on function public.team_wa_link(text, uuid) to authenticated;

-- 8. The bot (service role only) ----------------------------------------------------------------------------------------
-- What Discord shows for a win: the agent's "First L." if the number is an agent, else the sender's real name
-- ("First L."), else their WhatsApp name.
create or replace function public.team_win_json(w team_wins) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', w.id, 'msg', w.source_msg_id,
           'name', coalesce((select team_short_name(p.full_name) from profiles p where p.id = a.agent),
                            (select team_sender_label(s, true) from team_wa_senders s where s.team_id = w.team_id and s.sender_key = w.sender_key),
                            'Someone'),
           'matched', a.agent is not null, 'carrier', w.carrier, 'product', w.product, 'ap', w.ap,
           'posted_at', w.posted_at, 'discord_message_id', w.discord_message_id, 'discord_state', w.discord_state,
           'deleted', w.deleted_at is not null)
    from (select team_sender_agent(w.team_id, w.sender_key) agent) a
$$;

-- One WhatsApp post → its deals (p_deals: [{carrier, product, ap}], [] = not a deal any more). The sender is tracked
-- by number from their first deal. Idempotent: the same post again changes nothing; an edit updates the deals and drops
-- any it no longer has. Returns each deal's state for Discord: 'new' (post it), 'changed' (edit it), 'same', 'gone'
-- (delete it), 'deleted' (a leader removed it: leave it).
create or replace function public.team_win_sync(p_team uuid, p_msg text, p_sender text, p_sender_name text,
                                                p_posted_at timestamptz, p_deals jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare tid uuid := team_bot_team(p_team); d jsonb; i int := 0; mid text; old team_wins; nw team_wins;
        st text; out jsonb := '[]'::jsonb; nm text := left(nullif(btrim(p_sender_name), ''), 60);
        car text; prod text; amt numeric; at timestamptz := coalesce(p_posted_at, now());
begin
  if tid is null then raise exception 'No team' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_msg), '') = '' or coalesce(btrim(p_sender), '') = '' or length(p_sender) > 80 then
    raise exception 'Message and sender required' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_deals, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_deals, '[]'::jsonb)) > 10 then
    raise exception 'Deals must be a list of at most 10' using errcode = '22023';
  end if;

  if jsonb_array_length(coalesce(p_deals, '[]'::jsonb)) > 0 then
    insert into team_wa_senders (team_id, sender_key, wa_name, first_at, last_at) values (tid, p_sender, nm, at, at)
    on conflict (team_id, sender_key) do update
      set wa_name = coalesce(excluded.wa_name, team_wa_senders.wa_name),
          first_at = least(team_wa_senders.first_at, excluded.first_at), last_at = greatest(team_wa_senders.last_at, excluded.last_at);
  end if;

  for d in select value from jsonb_array_elements(coalesce(p_deals, '[]'::jsonb)) loop
    i := i + 1; mid := p_msg || '#' || i;
    car := left(nullif(btrim(d->>'carrier'), ''), 60); prod := left(nullif(btrim(d->>'product'), ''), 60);
    amt := case when (d->>'ap') ~ '^[0-9]+(\.[0-9]+)?$' and (d->>'ap')::numeric > 0 and (d->>'ap')::numeric < 1000000
                then round((d->>'ap')::numeric, 2) end;
    select * into old from team_wins where source = 'whatsapp' and source_msg_id = mid for update;
    if old.id is null then
      insert into team_wins (team_id, source_msg_id, sender_key, sender_name, carrier, product, ap, posted_at)
      values (tid, mid, p_sender, nm, car, prod, amt, at) returning * into nw;
      st := 'new';
    elsif old.deleted_at is not null and old.deleted_why in ('leader', 'admin') then
      nw := old; st := 'deleted';                     -- a leader removed it: an edit never brings it back
    elsif old.deleted_at is null and old.carrier is not distinct from car and old.product is not distinct from prod and old.ap is not distinct from amt then
      nw := old; st := 'same';
    else
      update team_wins set carrier = car, product = prod, ap = amt, sender_name = coalesce(nm, sender_name),
                           deleted_at = null, deleted_by = null, deleted_why = null, updated_at = now()
       where id = old.id returning * into nw;
      st := case when old.deleted_at is null then 'changed' else 'new' end;
      if st = 'new' and nw.discord_state = 'gone' then
        update team_wins set discord_state = 'pending', discord_message_id = null where id = nw.id returning * into nw;
      end if;
    end if;
    out := out || jsonb_build_array(team_win_json(nw) || jsonb_build_object('state', st));
  end loop;

  -- deals the post no longer has (edited down, or not a deal any more)
  for old in select * from team_wins where source = 'whatsapp' and deleted_at is null
                and left(source_msg_id, length(p_msg) + 1) = p_msg || '#'
                and substr(source_msg_id, length(p_msg) + 2) ~ '^[0-9]{1,3}$'
                and substr(source_msg_id, length(p_msg) + 2)::int > i loop
    update team_wins set deleted_at = now(), deleted_why = 'edited', updated_at = now() where id = old.id returning * into nw;
    out := out || jsonb_build_array(team_win_json(nw) || jsonb_build_object('state', 'gone'));
  end loop;
  return out;
end; $$;

-- The sender deleted their WhatsApp post: its deals go.
create or replace function public.team_win_revoke(p_msg text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare w team_wins; out jsonb := '[]'::jsonb;
begin
  for w in update team_wins set deleted_at = now(), deleted_why = 'sender', updated_at = now()
            where source = 'whatsapp' and deleted_at is null and left(source_msg_id, length(p_msg) + 1) = p_msg || '#'
           returning * loop
    out := out || jsonb_build_array(team_win_json(w) || jsonb_build_object('state', 'gone'));
  end loop;
  return out;
end; $$;

-- The bot posted / edited / removed the win's Discord message (p_name: the name that message now shows).
create or replace function public.team_win_discord(p_win uuid, p_message text, p_state text, p_name text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if p_state not in ('posted', 'gone', 'pending') then raise exception 'Bad state' using errcode = '22023'; end if;
  update team_wins set discord_state = p_state,
                       discord_message_id = case when p_state = 'posted' then coalesce(p_message, discord_message_id) else discord_message_id end,
                       discord_name = coalesce(left(p_name, 80), discord_name),
                       updated_at = now()
   where id = p_win;
end; $$;

-- The bot's to-do: wins to post (not on Discord yet, last 2 days), wins to take down (deleted, still on Discord), and
-- posts to re-word (last 30 days) because the name changed: a leader set the real name, or the number became an agent.
create or replace function public.team_bot_todo(p_team uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with t as (select team_bot_team(p_team) id)
  select jsonb_build_object(
    'post', coalesce((select jsonb_agg(team_win_json(w) order by w.posted_at) from team_wins w, t
                       where w.team_id = t.id and w.deleted_at is null and w.discord_state = 'pending'
                         and w.posted_at > now() - interval '2 days'), '[]'::jsonb),
    'remove', coalesce((select jsonb_agg(team_win_json(w) order by w.posted_at) from team_wins w, t
                         where w.team_id = t.id and w.deleted_at is not null and w.discord_state = 'posted'), '[]'::jsonb),
    'rename', coalesce((select jsonb_agg(j order by j->>'posted_at') from (
                          select team_win_json(w) j, w.discord_name from team_wins w, t
                           where w.team_id = t.id and w.deleted_at is null and w.discord_state = 'posted'
                             and w.discord_message_id is not null and w.posted_at > now() - interval '30 days') x
                         where x.j->>'name' is distinct from x.discord_name), '[]'::jsonb))
$$;

-- The Discord leaderboard: top 10 by AP (ties: more deals, then name) for today / this week / this month in Central time.
-- Agents count every sale (portal + WhatsApp, once); senders who aren't agents count under their (real) name.
create or replace function public.team_board(p_team uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := team_bot_team(p_team); tz text := 'America/Chicago'; nowl timestamp := now() at time zone 'America/Chicago';
        starts timestamptz[]; keys text[] := array['today', 'week', 'month']; res jsonb := '{}'::jsonb; i int;
begin
  starts := array[(nowl::date)::timestamp at time zone tz,
                  (date_trunc('week', nowl))::timestamp at time zone tz,
                  (date_trunc('month', nowl))::timestamp at time zone tz];
  for i in 1..3 loop
    res := res || jsonb_build_object(keys[i], (
      select coalesce(jsonb_agg(jsonb_build_object('name', b.name, 'ap', b.ap, 'deals', b.deals, 'rank', b.rk) order by b.rk), '[]'::jsonb)
        from (select a.name, a.ap, a.deals, row_number() over (order by a.ap desc, a.deals desc, a.name, a.k) rk
                from (select 'a:' || s.agent k, team_short_name(max(p.full_name)) name, coalesce(sum(s.ap), 0) ap, count(*) deals
                        from team_sales_all(tid) s join profiles p on p.id = s.agent
                       where s.at >= starts[i] group by s.agent
                      union all
                      select 'w:' || d.sender_key, max(team_sender_label(x, true)), coalesce(sum(d.ap), 0), count(*)
                        from team_sender_deals(tid) d join team_wa_senders x on x.team_id = tid and x.sender_key = d.sender_key
                       where d.at >= starts[i] group by d.sender_key) a
               where a.ap > 0) b
       where b.rk <= 10));
  end loop;
  return jsonb_build_object('team', (select name from agent_teams where id = tid), 'tz', tz, 'at', now()) || res;
end; $$;

create or replace function public.team_bot_state_get(p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value from team_bot_state where key = p_key
$$;
create or replace function public.team_bot_state_put(p_key text, p_value jsonb) returns void
language sql volatile security definer set search_path = public as $$
  insert into team_bot_state (key, value, updated_at) values (p_key, coalesce(p_value, '{}'::jsonb), now())
  on conflict (key) do update set value = excluded.value, updated_at = now()
$$;

-- The bot needs a person (WhatsApp logged out, Discord refusing): admins get a bell + push, once per kind per hour.
create or replace function public.team_bot_alert(p_kind text, p_detail text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  perform route_notify_admins('team_bot_alert',
    case p_kind when 'whatsapp_logged_out' then 'Deal bot: WhatsApp logged out — scan the QR again'
                when 'discord' then 'Deal bot: Discord isn''t taking posts'
                else 'Deal bot needs attention' end,
    left(coalesce(p_detail, ''), 300), '/admin', 'team_bot_alert:' || left(coalesce(p_kind, 'x'), 40) || ':' || to_char(now(), 'YYYYMMDDHH24'));
end; $$;

do $$ declare f text; begin
  foreach f in array array['team_win_sync(uuid, text, text, text, timestamptz, jsonb)', 'team_win_revoke(text)',
                           'team_win_json(public.team_wins)', 'team_win_discord(uuid, text, text, text)', 'team_bot_todo(uuid)',
                           'team_board(uuid)', 'team_bot_state_get(text)', 'team_bot_state_put(text, jsonb)', 'team_bot_alert(text, text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

commit;
