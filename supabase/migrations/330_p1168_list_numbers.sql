-- 330_p1168_list_numbers — P1168: local numbers for each uploaded list, bought within a monthly cap, and campaigns that
-- start the next morning.
--
-- Brayden (Dec 13): with only the 872 texting number almost no lead sees a local number. When an agent's list starts we
-- buy the numbers it needs right away (we front it from the Twilio balance), so as the bank grows most area codes are
-- already covered. And a list doesn't text the minute it's uploaded: Day 0 goes out the next morning.
--
--   The plan        bank_list_plan(list), when the list starts (draft → working / waiting_scrub): the area codes that
--                   hold ~80% of its leads (plan_share_pct, at most plan_max_area = 8), skipping those the bank already
--                   has, plus one number for each state with leads and no number (and no area-code buy) there.
--                   number_list_plans keeps it: items, count, monthly cost, status. Admin › Numbers shows it.
--   Auto-buy        only while number_bank_settings.buy_live is on. The number-bank function ('list_buy', run by pg_cron's
--                   secret right after the plan and every 15 minutes) checks the Twilio balance first (under
--                   low_balance_cents = $20 → nothing bought, admins alerted to top up), then buys item by item, top area
--                   codes first, while this month's spend (every buy this calendar month, Central) + the number stays
--                   within cap_cents (default $50). What doesn't fit waits ('cap', admins alerted once per list) and is
--                   bought next month or when the cap is raised. Each number joins Ohvara Texts + the Dialer bank as
--                   P1158/P1163 buys do (CNAM, webhooks, texting pool). Manual admin buys count toward the month too.
--   Next morning    a never-texted contact queued on a started list gets txt_next_at = 9:00 (sms_engine_settings
--                   .first_text_at) the next day (Central) in the lead's time zone (the later zone of a two-zone state),
--                   then the normal 8 AM–8 PM window. The cadence counts from that first text (txt_started_at), as now.
--   Hold            reactivation_text_tick first runs reactivation_start_hold(): a list due for its first texts whose
--                   numbers are still being bought (plan pending / buying / low balance, or a bought number not yet in
--                   the texting pool) waits one more morning, once; then it starts with the best numbers we have.
--                   Over-cap numbers never hold a list.
--   Agents          my_reactivation_lists gives starts_at + numbers_ready: "Getting your local numbers ready · Starts
--                   tomorrow at 9 AM", then "Texting".
--   Unused          Admin › Numbers flags bank numbers with no calls or texts for unused_days (60). Never auto-released.
--
-- NOT APPLIED until Brayden says yes. buy_live stays OFF (as today); cap_cents = 5000 until Brayden sets it.
-- Redefines: reactivation_text_tick (320 + one line), my_reactivation_lists (320 + 2 keys), admin_number_bank (326 +
-- month / list buys / unused), admin_bank_settings_save (326 + cap_cents, unused_days). Everything else is new.

begin;

-- ── 1. Settings and columns ─────────────────────────────────────────────────────────────────────────────────────
alter table public.number_bank_settings
  add column if not exists cap_cents         int not null default 5000 check (cap_cents between 0 and 1000000),  -- a month, auto-buys
  add column if not exists low_balance_cents int not null default 2000 check (low_balance_cents between 0 and 100000),
  add column if not exists plan_share_pct    int not null default 80 check (plan_share_pct between 10 and 100),
  add column if not exists plan_max_area     int not null default 8 check (plan_max_area between 1 and 30),
  add column if not exists unused_days       int not null default 60 check (unused_days between 7 and 365),
  add column if not exists balance_cents     int,
  add column if not exists balance_at        timestamptz;

alter table public.sms_engine_settings
  add column if not exists first_text_at time not null default '09:00';

alter table public.reactivation_lists
  add column if not exists start_day  date,                                  -- the day Day 0 texts go (Central date)
  add column if not exists start_held boolean not null default false;        -- waited one morning for its numbers

alter table public.number_bank_log drop constraint if exists number_bank_log_action_check;
alter table public.number_bank_log add constraint number_bank_log_action_check check (action in ('buy', 'retire', 'rest', 'wake',
  'home_assign', 'home_release', 'register', 'carrier_registered', 'settings', 'state', 'suggest', 'suggest_dismissed',
  'list_plan', 'list_hold', 'cap', 'low_balance'));

create table if not exists public.number_list_plans (
  id             uuid primary key default gen_random_uuid(),
  list_id        uuid not null references public.reactivation_lists(id) on delete cascade,   -- one per start / added upload
  agent_id       uuid references public.profiles(id) on delete set null,
  leads          int not null default 0,
  covered_pct    int not null default 0,          -- share of the list's leads in the chosen area codes
  items          jsonb not null default '[]'::jsonb,
                 -- [{ key, kind: area|state, area_code, state, leads, status: buy|covered|bought|cap|wait|unavailable|failed,
                 --    phone, number_id, error }]
  count          int not null default 0,          -- numbers to buy when planned
  monthly_cents  int not null default 0,
  status         text not null default 'none' check (status in ('none', 'off', 'pending', 'buying', 'ready', 'cap', 'low_balance')),
  bought         int not null default 0,
  spent_cents    int not null default 0,
  tries          int not null default 0,
  claimed_at     timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists number_list_plans_list_idx on public.number_list_plans (list_id);
create index if not exists number_list_plans_status_idx on public.number_list_plans (status) where status in ('pending', 'buying', 'cap', 'low_balance');
alter table public.number_list_plans enable row level security;
revoke all on public.number_list_plans from public, anon, authenticated;

insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort)
select t.type, t.roles, t.label, false, null, true, true, false, true, coalesce((select max(sort) from public.notification_types), 0) + t.k
  from (values ('bank_cap_reached', array['admin'], 'Numbers are waiting on the monthly cap', 1),
               ('bank_low_balance', array['admin'], 'Twilio balance is too low to buy numbers', 2)) t(type, roles, label, k)
 where not exists (select 1 from public.notification_types n where n.type = t.type);

-- ── 2. Helpers ──────────────────────────────────────────────────────────────────────────────────────────────────
-- Midnight Central that starts this calendar month: the cap's month.
create or replace function public.bank_month_start(p_at timestamptz default now()) returns timestamptz
language sql stable set search_path = public as $$
  select (date_trunc('month', p_at at time zone 'America/Chicago')) at time zone 'America/Chicago'
$$;

-- What we've added to the Twilio bill this month: every buy (auto and by hand), at its monthly price.
create or replace function public.bank_month_spend() returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_cents), 0)::int from number_bank_log where action = 'buy' and at >= bank_month_start(now())
$$;

-- A bank number that still counts for coverage.
create or replace function public.bank_has_area(p_area text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from deedstone_numbers where pool = 'bank' and status <> 'retired' and active and area_code = p_area)
$$;
create or replace function public.bank_has_state(p_state text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from deedstone_numbers where pool = 'bank' and status <> 'retired' and active and state = p_state)
$$;

-- Day 0: first_text_at (9 AM) on p_day in the lead's time zone (a two-zone state: 9 AM in both, i.e. the later zone),
-- then the state's own texting window. Unknown state → 9 AM Central.
create or replace function public.rx_first_text_at(p_state text, p_day date) returns timestamptz
language plpgsql stable security definer set search_path = public as $$
declare r state_call_rules; z text; c timestamptz; best timestamptz; t time := coalesce((select first_text_at from sms_engine_settings where id), '09:00');
begin
  select * into r from state_call_rules where state = upper(btrim(coalesce(p_state, '')));
  if r.state is null or r.tz is null or cardinality(r.tz) = 0 then return (p_day + t) at time zone 'America/Chicago'; end if;
  foreach z in array r.tz loop
    c := (p_day + t) at time zone z;
    if best is null or c > best then best := c; end if;
  end loop;
  return coalesce(sms_window_next(r.state, best), best);
end; $$;

-- Tomorrow, Central: the day a list started now begins texting.
create or replace function public.rx_next_day() returns date
language sql stable set search_path = public as $$ select ((now() at time zone 'America/Chicago')::date + 1) $$;

-- ── 3. The plan for a list (or for the leads just added to a running one) ──────────────────────────────────────
-- p_contacts null = the whole list (it just started); else only those leads (an upload added to a running campaign).
create or replace function public.bank_list_plan(p_list uuid, p_contacts uuid[] default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s number_bank_settings := bank_settings(); l reactivation_lists; p number_list_plans; tot int; acc int := 0; n_area int := 0;
        r record; items jsonb := '[]'::jsonb; states text[] := '{}'; k_buy int; st text; covered boolean;
begin
  select * into l from reactivation_lists where id = p_list;
  if l.id is null then return null; end if;
  select count(*) into tot from reactivation_contacts c
   where c.list_id = p_list and c.status <> 'removed' and (p_contacts is null or c.id = any(p_contacts));
  if tot > 0 then
    -- Area codes, biggest first, until ~80% of the leads (at most plan_max_area). Covered ones count but aren't bought.
    for r in select substr(c.phone, 3, 3) ac, count(*)::int k, mode() within group (order by c.state) st
               from reactivation_contacts c where c.list_id = p_list and c.status <> 'removed' and (p_contacts is null or c.id = any(p_contacts))
              group by 1 order by 2 desc, 1 loop
      exit when n_area >= s.plan_max_area or acc * 100 >= tot * s.plan_share_pct;
      n_area := n_area + 1; acc := acc + r.k;
      covered := bank_has_area(r.ac);
      items := items || jsonb_build_object('key', 'ac:' || r.ac, 'kind', 'area', 'area_code', r.ac, 'state', r.st, 'leads', r.k,
                                           'status', case when covered then 'covered' else 'buy' end);
      states := states || r.st;
    end loop;
    -- One number per state that has leads and no number (or area-code buy) there.
    for r in select c.state st, count(*)::int k from reactivation_contacts c
              where c.list_id = p_list and c.status <> 'removed' and (p_contacts is null or c.id = any(p_contacts))
              group by 1 order by 2 desc, 1 loop
      continue when r.st = any(states) or bank_has_state(r.st);
      items := items || jsonb_build_object('key', 'st:' || r.st, 'kind', 'state', 'state', r.st, 'leads', r.k, 'status', 'buy');
    end loop;
  end if;
  select count(*) into k_buy from jsonb_array_elements(items) i where i ->> 'status' = 'buy';
  st := case when k_buy = 0 then 'none' when not s.buy_live then 'off' else 'pending' end;
  insert into number_list_plans (list_id, agent_id, leads, covered_pct, items, count, monthly_cents, status)
  values (p_list, l.agent_id, coalesce(tot, 0), case when tot > 0 then round(100.0 * acc / tot)::int else 0 end, items, k_buy,
          k_buy * s.monthly_cents, st)
  returning * into p;
  insert into number_bank_log (action, agent_id, cost_cents, detail)
  values ('list_plan', l.agent_id, p.monthly_cents, jsonb_build_object('list_id', p_list, 'plan_id', p.id, 'list', l.name, 'count', k_buy,
          'status', st, 'leads', p.leads, 'covered_pct', p.covered_pct, 'added', p_contacts is not null));
  if st = 'pending' then
    begin
      perform fulfillment_cron_post('number-bank', jsonb_build_object('action', 'list_buy', 'plan_id', p.id));
    exception when others then raise warning 'bank_list_plan: kick failed (%), the 15-minute run buys it', sqlerrm;
    end;
  end if;
  return to_jsonb(p);
end; $$;

-- A list that starts gets its plan and its start day. Never blocks the start.
create or replace function public.bank_list_start_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('working', 'waiting_scrub') and old.status is distinct from new.status
     and old.status in ('draft', 'waiting_payment', 'payment_failed')
     or (new.status = 'working' and old.status = 'waiting_scrub' and not exists (select 1 from number_list_plans where list_id = new.id)) then
    begin
      perform bank_list_plan(new.id);
    exception when others then raise warning 'bank_list_plan(%): %', new.id, sqlerrm;
    end;
  end if;
  return null;
end; $$;
-- An upload added to a running campaign (reactivation_create with p_into) gets a plan for those leads.
create or replace function public.bank_list_added_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select n.list_id, array_agg(n.id) ids from added n join reactivation_lists l on l.id = n.list_id
            where n.status = 'queued' and l.status = 'working' group by n.list_id loop
    begin
      perform bank_list_plan(r.list_id, r.ids);
    exception when others then raise warning 'bank_list_plan(% added): %', r.list_id, sqlerrm;
    end;
  end loop;
  return null;
end; $$;
create or replace function public.rx_list_day_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'working' and old.status is distinct from 'working' and old.status in ('draft', 'waiting_payment', 'payment_failed', 'waiting_scrub') then
    new.start_day := rx_next_day();
  end if;
  return new;
end; $$;
drop trigger if exists rx_list_day on public.reactivation_lists;
create trigger rx_list_day before update of status on public.reactivation_lists for each row execute function public.rx_list_day_trg();
drop trigger if exists bank_list_start on public.reactivation_lists;
create trigger bank_list_start after update of status on public.reactivation_lists for each row execute function public.bank_list_start_trg();
drop trigger if exists bank_list_added on public.reactivation_contacts;
create trigger bank_list_added after insert on public.reactivation_contacts referencing new table as added
  for each statement execute function public.bank_list_added_trg();

-- A never-texted contact becomes due the next morning in its own time zone (not the minute the list starts).
create or replace function public.rx_contact_day_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare d date;
begin
  if new.status = 'queued' and (tg_op = 'INSERT' or old.status is distinct from 'queued')
     and new.txt_step = 0 and new.txt_started_at is null then
    select greatest(coalesce(l.start_day, rx_next_day()), rx_next_day()) into d from reactivation_lists l where l.id = new.list_id;
    new.txt_next_at := rx_first_text_at(new.state, coalesce(d, rx_next_day()));
  end if;
  return new;
end; $$;
drop trigger if exists rx_contact_day on public.reactivation_contacts;
create trigger rx_contact_day before insert or update of status on public.reactivation_contacts for each row execute function public.rx_contact_day_trg();

-- ── 4. Buying (the number-bank function, service role) ──────────────────────────────────────────────────────────
-- Plans to buy now: pending, low balance (retry), cap (once the month has room), a run that died.
create or replace function public.bank_lists_due() returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from number_list_plans p join reactivation_lists l on l.id = p.list_id
   where l.status not in ('cancelled', 'merged', 'done')
     and (p.status in ('pending', 'low_balance')
          or (p.status = 'cap' and bank_month_spend() + (select monthly_cents from number_bank_settings where id) <= (select cap_cents from number_bank_settings where id))
          or (p.status = 'buying' and p.claimed_at < now() - interval '15 minutes'))
   order by p.created_at limit 20
$$;

-- Takes a plan for one run. p_force: an admin's "Buy now" (a plan made while buying was off, or failed items).
create or replace function public.bank_list_claim(p_plan uuid, p_force boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare p number_list_plans; s number_bank_settings := bank_settings(); fresh jsonb := '[]'::jsonb; i jsonb; nm text;
begin
  select * into p from number_list_plans where id = p_plan for update;
  if p.id is null then return null; end if;
  if not (p.status in ('pending', 'low_balance', 'cap') or (p.status = 'buying' and p.claimed_at < now() - interval '15 minutes')
          or (p_force and p.status in ('off', 'ready'))) then return null; end if;
  -- Since the plan was made another list may have bought the same area code or state.
  for i in select * from jsonb_array_elements(p.items) loop
    if i ->> 'status' in ('buy', 'cap', 'wait', 'failed', 'unavailable') and (case when i ->> 'kind' = 'area' then bank_has_area(i ->> 'area_code')
                                                                                else bank_has_state(i ->> 'state') end) then
      i := i || jsonb_build_object('status', 'covered');
    elsif p_force and i ->> 'status' = 'failed' then
      i := i || jsonb_build_object('status', 'buy');
    end if;
    fresh := fresh || i;
  end loop;
  update number_list_plans set items = fresh, status = 'buying', claimed_at = now(), tries = tries + 1, updated_at = now()
   where id = p_plan returning * into p;
  select name into nm from reactivation_lists where id = p.list_id;
  return jsonb_build_object('plan_id', p.id, 'list_id', p.list_id, 'agent_id', p.agent_id, 'list', nm, 'items', p.items,
    'spend_cents', bank_month_spend(), 'cap_cents', s.cap_cents, 'low_cents', s.low_balance_cents, 'buy_live', s.buy_live,
    'monthly_cents', s.monthly_cents);
end; $$;

-- One item's outcome. A bought number is marked on its 'buy' log line with the list.
create or replace function public.bank_list_item(p_plan uuid, p_key text, p_status text, p_number uuid default null, p_phone text default null,
  p_error text default null, p_cents int default null) returns void
language plpgsql volatile security definer set search_path = public as $$
declare p number_list_plans; l reactivation_lists;
begin
  if p_status not in ('bought', 'cap', 'wait', 'unavailable', 'failed', 'covered', 'buy') then
    raise exception 'bad status %', p_status using errcode = '22023';
  end if;
  update number_list_plans set
    items = (select coalesce(jsonb_agg(case when e ->> 'key' = p_key then e || jsonb_strip_nulls(jsonb_build_object('status', p_status,
               'number_id', p_number, 'phone', p_phone, 'error', left(p_error, 120))) else e end order by o), '[]'::jsonb)
               from jsonb_array_elements(items) with ordinality t(e, o)),
    bought = bought + case when p_status = 'bought' then 1 else 0 end,
    spent_cents = spent_cents + case when p_status = 'bought' then coalesce(p_cents, 0) else 0 end,
    updated_at = now()
  where id = p_plan returning * into p;
  if p_status = 'bought' and p_number is not null and p.id is not null then
    select * into l from reactivation_lists where id = p.list_id;
    update number_bank_log set detail = detail || jsonb_build_object('list_id', l.id, 'plan_id', p.id, 'list', l.name, 'auto', true),
           agent_id = coalesce(agent_id, l.agent_id)
     where id = (select max(id) from number_bank_log where action = 'buy' and number_id = p_number);
  end if;
end; $$;

-- Ends a run. p_note: 'low_balance' (Twilio under the line: alert), 'off' (buying was off), 'balance_unknown', or null.
create or replace function public.bank_list_finish(p_plan uuid, p_note text default null, p_balance_cents int default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare p number_list_plans; s number_bank_settings := bank_settings(); n_wait int; n_cap int; st text; nm text; who text;
begin
  if p_balance_cents is not null then
    update number_bank_settings set balance_cents = p_balance_cents, balance_at = now() where id;
  end if;
  select * into p from number_list_plans where id = p_plan for update;
  if p.id is null then return null; end if;
  select count(*) filter (where e ->> 'status' in ('buy', 'wait')), count(*) filter (where e ->> 'status' = 'cap')
    into n_wait, n_cap from jsonb_array_elements(p.items) e;
  st := case when n_wait > 0 then (case p_note when 'low_balance' then 'low_balance' when 'off' then 'off' else 'pending' end)
             when n_cap > 0 then 'cap' else 'ready' end;
  update number_list_plans set status = st, claimed_at = null, updated_at = now() where id = p_plan returning * into p;
  select l.name, pr.full_name into nm, who from reactivation_lists l left join profiles pr on pr.id = l.agent_id where l.id = p.list_id;
  if st = 'low_balance' then
    insert into number_bank_log (action, agent_id, detail) values ('low_balance', p.agent_id,
      jsonb_build_object('list_id', p.list_id, 'plan_id', p.id, 'list', nm, 'waiting', n_wait, 'balance_cents', p_balance_cents));
    perform route_notify_admins('bank_low_balance', 'Top up Twilio to buy numbers',
      'Twilio has ' || coalesce(to_char(p_balance_cents / 100.0, 'FM$999,990.00'), 'too little') || ', under '
        || to_char(s.low_balance_cents / 100.0, 'FM$999,990.00') || '. ' || n_wait || case when n_wait = 1 then ' number' else ' numbers' end
        || ' for ' || coalesce(who, 'an agent') || '''s list "' || coalesce(nm, 'a list') || '" are waiting. They buy on their own once it''s topped up.',
      '/admin/numbers', 'bank_low_balance:' || (now() at time zone 'America/Chicago')::date::text);
  elsif st = 'cap' then
    insert into number_bank_log (action, agent_id, cost_cents, detail) values ('cap', p.agent_id, n_cap * s.monthly_cents,
      jsonb_build_object('list_id', p.list_id, 'plan_id', p.id, 'list', nm, 'waiting', n_cap, 'spend_cents', bank_month_spend(), 'cap_cents', s.cap_cents));
    perform route_notify_admins('bank_cap_reached', 'Cap reached: ' || n_cap || case when n_cap = 1 then ' number' else ' numbers' end
        || ' waiting, ' || to_char(n_cap * s.monthly_cents / 100.0, 'FM$999,990.00') || '/mo',
      coalesce(who, 'An agent') || '''s list "' || coalesce(nm, 'a list') || '" still starts from the closest numbers we have. This month: '
        || to_char(bank_month_spend() / 100.0, 'FM$999,990.00') || ' of ' || to_char(s.cap_cents / 100.0, 'FM$999,990.00')
        || '. Raise the cap in Admin › Numbers › Settings to buy them now.',
      '/admin/numbers', 'bank_cap:' || p.id::text || ':' || to_char(now() at time zone 'America/Chicago', 'YYYY-MM'));
  end if;
  return jsonb_build_object('status', st, 'waiting', n_wait, 'cap', n_cap);
end; $$;

-- Are the list's new numbers ready to text from? No plan, nothing to buy, buying off, or over the cap → yes (don't wait).
create or replace function public.bank_list_numbers_ready(p_list uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from number_list_plans p where p.list_id = p_list and p.status in ('pending', 'buying', 'low_balance'))
     and not exists (select 1 from number_list_plans p, jsonb_array_elements(p.items) e join deedstone_numbers n on n.id = (e ->> 'number_id')::uuid
                      where p.list_id = p_list and e ->> 'status' = 'bought' and not (n.active and n.sms_pool and n.status <> 'retired'))
$$;

-- pg_cron, every 15 minutes: runs the buyer when a plan is due and buying is on.
create or replace function public.bank_list_buy_kick() returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if not (bank_settings()).buy_live or not exists (select 1 from bank_lists_due()) then return false; end if;
  perform fulfillment_cron_post('number-bank', jsonb_build_object('action', 'list_buy'));
  return true;
end; $$;

-- ── 5. Start-of-campaign hold ───────────────────────────────────────────────────────────────────────────────────
-- A list due for its first texts whose numbers aren't ready waits one more morning, once.
create or replace function public.reactivation_start_hold() returns int
language plpgsql volatile security definer set search_path = public as $$
declare l record; d date := rx_next_day(); k int := 0;
begin
  for l in select rl.id, rl.agent_id, rl.name from reactivation_lists rl
            where rl.status = 'working' and not rl.start_held and rl.start_day is not null
              and exists (select 1 from reactivation_contacts c where c.list_id = rl.id and c.status = 'queued' and c.txt_step = 0
                            and c.txt_started_at is null and c.txt_next_at <= now())
              and not exists (select 1 from reactivation_contacts c where c.list_id = rl.id and c.txt_started_at is not null)
              and not bank_list_numbers_ready(rl.id)
            for update of rl skip locked loop
    update reactivation_lists set start_held = true, start_day = d, updated_at = now() where id = l.id;
    update reactivation_contacts set txt_next_at = rx_first_text_at(state, d), updated_at = now()
     where list_id = l.id and status = 'queued' and txt_step = 0 and txt_started_at is null;
    insert into number_bank_log (action, agent_id, detail) values ('list_hold', l.agent_id, jsonb_build_object('list_id', l.id, 'list', l.name, 'day', d));
    k := k + 1;
  end loop;
  return k;
end; $$;

-- 320's text tick, plus the hold first.
create or replace function public.reactivation_text_tick()
returns jsonb language plpgsql security definer set search_path = public as $$
declare s reactivation_settings; r record; k int; d int; st0 timestamptz; oid uuid; queued int := 0; ended int := 0; links int := 0; checkins int := 0;
        n int; lists uuid[] := '{}'; held int;
begin
  select * into s from reactivation_settings where id;
  if s.channel <> 'text' then return jsonb_build_object('channel', s.channel); end if;
  held := reactivation_start_hold();   -- P1168
  n := cardinality(s.text_days);
  for r in select rc.* from reactivation_contacts rc join reactivation_lists l on l.id = rc.list_id
            where rc.status in ('queued', 'texting') and coalesce(rc.txt_state, 'active') = 'active'
              and coalesce(rc.txt_next_at, rc.next_at, now()) <= now() and l.status = 'working'
              and l.mode <> 'dialer' and rc.spoken_at is null
              and exists (select 1 from upload_lead_types ut where ut.key = l.lead_type and ut.texts_live)
              and not public.profile_is_test(rc.agent_id)
              and dialer_plan_on(rc.agent_id)
              and not exists (select 1 from sms_outbox o where o.contact_id = rc.id and o.status in ('queued', 'sending'))
            order by coalesce(rc.txt_next_at, rc.next_at) limit 500 for update of rc skip locked loop
    k := r.txt_step + 1;
    lists := lists || r.list_id;
    if k > n then
      update reactivation_contacts set status = 'no_answer', txt_state = 'done', txt_next_at = null, updated_at = now() where id = r.id;
      ended := ended + 1; continue;
    end if;
    d := s.text_days[k];
    oid := sms_enqueue(r.phone, r.state, r.agent_id, r.id, case when k = 1 then 4 else 3 end, 'rx_d' || d,
                       reactivation_text_body(r.id, 'd' || d), now(), 'rx:' || r.id || ':d' || d);
    if oid is null and sms_blocked(r.phone) then
      update reactivation_contacts set status = 'stop', txt_state = 'dnc', txt_next_at = null, updated_at = now() where id = r.id;
      continue;
    end if;
    st0 := coalesce(r.txt_started_at, now());
    update reactivation_contacts set status = 'texting', txt_state = 'active', txt_step = k, txt_started_at = st0, attempts = least(k, 10),
           next_at = null, txt_next_at = case when k < n then st0 + make_interval(days => s.text_days[k + 1])
                                              else st0 + make_interval(days => s.text_days[k] + 2) end,
           updated_at = now()
     where id = r.id;
    queued := queued + 1;
  end loop;
  for r in select rc.* from reactivation_contacts rc where rc.status = 'hot' and rc.hot_called_at is null and rc.link_sent_at is null
              and rc.link_due_at <= now() and coalesce(rc.txt_state, '') <> 'dnc' and rc.spoken_at is null and dialer_plan_on(rc.agent_id)
            limit 200 for update skip locked loop
    perform sms_enqueue(r.phone, r.state, r.agent_id, r.id, 1, 'rx_link', reactivation_text_body(r.id, 'link'), now(), 'rx:' || r.id || ':link');
    update reactivation_contacts set link_sent_at = now(), updated_at = now() where id = r.id;
    links := links + 1;
  end loop;
  for r in select rc.* from reactivation_contacts rc where rc.status = 'not_now' and rc.txt_state = 'paused' and rc.checkin_at <= now()
              and rc.spoken_at is null and dialer_plan_on(rc.agent_id)
              and exists (select 1 from reactivation_lists l join upload_lead_types ut on ut.key = l.lead_type
                           where l.id = rc.list_id and ut.texts_live and l.mode <> 'dialer')
            limit 200 for update skip locked loop
    perform sms_enqueue(r.phone, r.state, r.agent_id, r.id, 3, 'rx_checkin', reactivation_text_body(r.id, 'checkin'), now(), 'rx:' || r.id || ':checkin');
    update reactivation_contacts set txt_state = 'checked_in', checkin_at = null, updated_at = now() where id = r.id;
    checkins := checkins + 1;
  end loop;
  for r in select distinct x as id from unnest(lists) x loop perform reactivation_list_check(r.id); end loop;
  return jsonb_build_object('queued', queued, 'ended', ended, 'links', links, 'checkins', checkins, 'held', held);
end;
$$;

-- ── 6. Agents: when the list starts ─────────────────────────────────────────────────────────────────────────────
create or replace function public.my_reactivation_lists()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status, 'created_at', l.created_at, 'model', l.model,
           'lead_type', l.lead_type, 'mode', l.mode, 'uploaded', l.uploaded, 'removed', l.removed, 'callable', l.callable, 'amount_cents', l.amount_cents,
           'price_cents_each', l.price_cents_each, 'refunded_cents', l.refunded_cents, 'paid_at', l.paid_at, 'started_at', l.started_at,
           'pause_kind', l.pause_kind, 'pause_reason', l.pause_reason, 'progress', reactivation_progress(l.id),
           'dialer', (select jsonb_build_object('dialed', count(*), 'connected', count(*) filter (where x.connected_at is not null)) from dialer_calls x where x.list_id = l.id),
           'merged_count', (select count(*) from reactivation_lists m where m.merged_into = l.id),
           'delivered', (select count(*) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status in ('paid', 'waived')),
           'charged_cents', (select coalesce(sum(d.amount_cents - d.refunded_cents), 0) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status in ('paid', 'refunded')),
           'owed', (select count(*) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status in ('failed', 'charging', 'pending')),
           -- P1168: before its first text, when it starts and whether its local numbers are still being set up.
           'starts_at', case when l.status = 'working' and not exists (select 1 from reactivation_contacts c where c.list_id = l.id and c.txt_started_at is not null)
                             then (select min(c.txt_next_at) from reactivation_contacts c where c.list_id = l.id and c.status = 'queued'
                                     and c.txt_step = 0 and c.txt_started_at is null and c.txt_next_at > now()) end,
           'numbers_ready', bank_list_numbers_ready(l.id))
           order by l.created_at desc), '[]'::jsonb)
    from reactivation_lists l where l.agent_id = auth.uid() and l.status not in ('cancelled', 'merged')
$$;

-- ── 7. Admin › Numbers ──────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.admin_number_bank() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s number_bank_settings;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  perform bank_wake();
  perform bank_suggest_scan();
  s := bank_settings();
  return jsonb_build_object(
    'settings', to_jsonb(s) - 'id',
    'numbers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', n.id, 'phone', n.phone, 'area_code', n.area_code, 'state', n.state, 'pool', n.pool, 'label', n.label, 'status', n.status,
        'active', n.active, 'rest_until', n.rest_until, 'rest_reason', n.rest_reason, 'caller_name', n.caller_name,
        'registration', n.registration, 'carrier_registered', n.carrier_registered, 'twilio', n.twilio_sid is not null,
        'monthly_cents', n.monthly_cents, 'created_at', n.created_at, 'retired_at', n.retired_at,
        'sms_pool', n.sms_pool, 'sms_pool_error', n.sms_pool_error,
        'assigned', case
          when n.pool = 'team' then jsonb_build_object('kind', 'agent', 'agent_id', n.agent_id, 'name', (select full_name from profiles where id = n.agent_id), 'team', true)
          when h.agent_id is not null then jsonb_build_object('kind', 'agent', 'agent_id', h.agent_id, 'name', h.full_name,
                                                              'released_at', h.home_released_at)
          when n.pool = 'bank' then jsonb_build_object('kind', 'pool')
          else jsonb_build_object('kind', n.pool) end,
        'today', deedstone_today(n.id),
        'week', (select count(*) from deedstone_number_use u where u.number_id = n.id and u.at > now() - interval '7 days'
                   and u.kind not in ('team_in', 'bank_in')),
        'texts_today', sms_number_today(n.phone),
        'texts_week', (select count(*) from sms_outbox o where o.from_number = n.phone and o.status in ('sending', 'sent')
                         and o.claimed_at > now() - interval '7 days'),
        'answered7', (select count(*) filter (where d.status in ('connected', 'completed', 'abandoned')) from dialer_calls d
                        where d.from_number = n.phone and d.created_at > now() - interval '7 days'),
        'finished7', (select count(*) filter (where d.status not in ('dialing', 'canceled')) from dialer_calls d
                        where d.from_number = n.phone and d.created_at > now() - interval '7 days'),
        'sticky', (select count(*) from lead_numbers ln where ln.number_id = n.id),
        -- P1168: last call or text, and the 60-day flag (bank numbers only; never released on its own).
        'last_used_at', lu.at,
        'unused', n.pool = 'bank' and n.status <> 'retired' and coalesce(lu.at, n.created_at) < now() - make_interval(days => s.unused_days))
      order by (n.status = 'retired'), n.pool <> 'bank', n.state nulls last, n.phone)
      from deedstone_numbers n
      left join lateral (select l.agent_id, l.home_released_at, p.full_name from deedstone_agent_lines l join profiles p on p.id = l.agent_id
                          where l.home_number_id = n.id
                            and (l.home_released_at is null or l.home_released_at > now() - make_interval(days => s.release_days)) limit 1) h on true
      left join lateral (select greatest(
                           (select max(u.at) from deedstone_number_use u where u.number_id = n.id),
                           (select max(o.claimed_at) from sms_outbox o where o.from_number = n.phone and o.status in ('sending', 'sent')),
                           (select max(d.created_at) from dialer_calls d where d.from_number = n.phone)) at) lu on true
      where n.pool in ('bank', 'main', 'team', 'reactivation')), '[]'::jsonb),
    'suggestions', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'area_code', g.area_code, 'state', g.state, 'reason', g.reason,
        'agent_id', g.agent_id, 'agent', (select full_name from profiles where id = g.agent_id), 'leads', g.leads,
        'monthly_cents', coalesce(g.monthly_cents, s.monthly_cents), 'created_at', g.created_at) order by g.created_at desc)
      from number_suggestions g where g.status = 'open'), '[]'::jsonb),
    'waiting_agents', (select count(*) from dialer_subscriptions ds where ds.status in ('active', 'canceling', 'past_due')
                         and (bank_home_of(ds.agent_id)).id is null),
    -- P1168: this month against the cap, and each list's buy.
    'month', jsonb_build_object(
        'bought', (select count(*) from number_bank_log g where g.action = 'buy' and g.at >= bank_month_start(now())),
        'auto', (select count(*) from number_bank_log g where g.action = 'buy' and g.at >= bank_month_start(now()) and g.detail ? 'list_id'),
        'spent_cents', bank_month_spend(), 'cap_cents', s.cap_cents,
        'waiting', (select count(*) from number_list_plans p, jsonb_array_elements(p.items) e
                     where p.status in ('cap', 'low_balance', 'pending', 'buying') and e ->> 'status' in ('cap', 'wait', 'buy'))),
    'list_buys', coalesce((select jsonb_agg(jsonb_build_object('plan_id', p.id, 'list_id', p.list_id, 'list', l.name, 'agent', pr.full_name, 'created_at', p.created_at,
        'leads', p.leads, 'covered_pct', p.covered_pct, 'count', p.count, 'monthly_cents', p.monthly_cents, 'status', p.status,
        'bought', p.bought, 'spent_cents', p.spent_cents, 'items', p.items, 'start_day', l.start_day, 'start_held', l.start_held,
        'list_status', l.status) order by p.created_at desc)
      from (select * from number_list_plans order by created_at desc limit 25) p
      join reactivation_lists l on l.id = p.list_id left join profiles pr on pr.id = p.agent_id), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(jsonb_build_object('at', g.at, 'action', g.action, 'phone', g.phone, 'cost_cents', g.cost_cents,
        'by', (select full_name from profiles where id = g.actor), 'agent', (select full_name from profiles where id = g.agent_id),
        'detail', g.detail) order by g.at desc)
      from (select * from number_bank_log order by at desc limit 60) g), '[]'::jsonb));
end; $$;

create or replace function public.admin_bank_settings_save(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s number_bank_settings;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  update number_bank_settings set
    daily_cap = coalesce((p ->> 'daily_cap')::int, daily_cap),
    rest_days = coalesce((p ->> 'rest_days')::int, rest_days),
    rest_drop_pct = coalesce((p ->> 'rest_drop_pct')::int, rest_drop_pct),
    per_state = coalesce((p ->> 'per_state')::int, per_state),
    buy_live = coalesce((p ->> 'buy_live')::boolean, buy_live),
    suggest_live = coalesce((p ->> 'suggest_live')::boolean, suggest_live),
    suggest_min_leads = coalesce((p ->> 'suggest_min_leads')::int, suggest_min_leads),
    sms_warn_per_day = coalesce((p ->> 'sms_warn_per_day')::int, sms_warn_per_day),
    cap_cents = coalesce((p ->> 'cap_cents')::int, cap_cents),              -- P1168
    unused_days = coalesce((p ->> 'unused_days')::int, unused_days),        -- P1168
    registry = case when jsonb_typeof(p -> 'registry') = 'object' then registry || (p -> 'registry') else registry end,
    updated_at = now()
  where id returning * into s;
  insert into number_bank_log (action, actor, detail) values ('settings', auth.uid(), p - 'registry'
    || case when p ? 'registry' then jsonb_build_object('registry', 'changed') else '{}'::jsonb end);
  return to_jsonb(s) - 'id';
end; $$;

-- ── 8. Schedule + grants ────────────────────────────────────────────────────────────────────────────────────────
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'number-bank-list-buy';
end $$;
select cron.schedule('number-bank-list-buy', '*/15 * * * *', $$select public.bank_list_buy_kick()$$);

do $$
declare f text;
begin
  foreach f in array array['bank_month_start(timestamptz)', 'bank_month_spend()', 'bank_has_area(text)', 'bank_has_state(text)',
    'rx_first_text_at(text,date)', 'rx_next_day()', 'bank_list_plan(uuid,uuid[])', 'bank_list_start_trg()', 'bank_list_added_trg()', 'rx_list_day_trg()', 'rx_contact_day_trg()',
    'bank_lists_due()', 'bank_list_claim(uuid,boolean)', 'bank_list_item(uuid,text,text,uuid,text,text,integer)',
    'bank_list_finish(uuid,text,integer)', 'bank_list_numbers_ready(uuid)', 'bank_list_buy_kick()', 'reactivation_start_hold()',
    'reactivation_text_tick()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['admin_number_bank()', 'admin_bank_settings_save(jsonb)', 'my_reactivation_lists()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
