-- P1243 (Quincy's idea, Brayden Dec 23) — the Pay page: what each deal should pay and when. Add-only. OFF for every team but the test
-- team. It moves no money and nothing on it is owed by Ohvara: Eterna and the carriers pay the agent.
--   * Private. No table here can be read by anyone, the service role included. An agent reads their own through my_pay(), nobody else's.
--     A leader gets their own overrides, never a teammate's pay or comp level. An admin's look is written down first, and the agent sees it.
--   * The math is rows, each with its source and the day it starts: pay_rates (the comp grid) and pay_rules (how much comes up front, what's
--     held back, how long it takes). The rows are Eterna's, so they go straight into the database and are never in this repo: it's public.
--   * pay_guess() is the one place an estimate is made. pay_fit_run() runs that same function over real payments (pay_proof, no names), and
--     a carrier only shows a number while it comes within 95% of them.
--   * Eterna's real numbers (pay_slips, pay_balances) have their own switch that only the owner can turn on, their own key and their own
--     function (eterna-pay), and come in only for agents who said yes. No other function in Ohvara may name these tables (p1243_pay.sql).

-- 1. Tables: no policies, no rights for anyone --------------------------------------------------------------------------------
create table if not exists public.pay_teams (
  team_id    uuid primary key references public.agent_teams(id) on delete cascade,
  is_on      boolean not null default false,
  real_on    boolean not null default false,                                          -- Eterna's real numbers: its own yes, its own key
  key_hash   text unique, key_ends text, key_at timestamptz, key_by uuid references public.profiles(id) on delete set null,
  last_at    timestamptz, stopped text,
  updated_at timestamptz not null default now(), updated_by uuid references public.profiles(id) on delete set null
);
create table if not exists public.pay_people (                                         -- what an agent told us about how they're paid
  agent_id   uuid primary key references public.profiles(id) on delete cascade,
  levels     jsonb not null default '[]'::jsonb check (jsonb_typeof(levels) = 'array'), -- [{ from, level, program }], oldest first
  how        text not null default 'advance' check (how in ('advance', 'monthly')),     -- most of a year up front, or month by month
  owe        numeric not null default 0 check (owe between 0 and 1000000), owe_at timestamptz, -- a balance below zero is paid off first
  over       jsonb not null default '{}'::jsonb check (jsonb_typeof(over) = 'object'),  -- whose deals pay them an override: { team_people id: how many steps down, 1 to 7 }
  real_at    timestamptz,                                                               -- they said yes to Eterna's real numbers
  updated_at timestamptz not null default now()
);
create table if not exists public.pay_marks (                                          -- what they said about one deal
  agent_id   uuid not null references public.profiles(id) on delete cascade,
  key        text not null check (key ~ '^o?[lpws]:[0-9a-f-]{36}$'),                     -- lead, client, WhatsApp post or Eterna's policy. o first: a leader's own share of a teammate's
  product    text check (char_length(product) <= 160), draft_on date,
  state      text check (state in ('declined', 'canceled', 'lapsed', 'fine')), state_on date,
  fine_of    text,                                                                      -- how it stood when they said it's back on: that word only, never a later one
  twice      boolean not null default false,                                            -- they said this copy is counted twice
  paid       numeric check (paid between 0 and 1000000), paid_on date, paid_at timestamptz, -- how much, which day, and when they said so
  updated_at timestamptz not null default now(),
  primary key (agent_id, key)
);
create table if not exists public.pay_carriers (
  name text primary key check (char_length(name) <= 60), also text[] not null default '{}',
  need int not null default 3 check (need between 1 and 50),                            -- real payments to check before it may show a number
  note text check (char_length(note) <= 200)                                            -- why it can't be estimated, in an agent's words
);
create table if not exists public.pay_rates (                                          -- the comp grid, by the day a version starts
  carrier text not null, product text not null check (char_length(product) <= 160), type text, level int not null check (level between 0 and 200),
  pct numeric not null check (pct between 0 and 300), from_day date not null, source text not null check (char_length(source) between 4 and 200),
  primary key (carrier, product, level, from_day)
);
create table if not exists public.pay_rules (                                          -- '*' = every carrier; the closest match wins
  id bigserial primary key, carrier text not null default '*', product text,
  kind text not null check (kind in ('advance', 'reserve', 'lag', 'bank', 'override')), -- % of the year up front, % held back, workdays from draft to slip, slip to bank, % of AP
  val numeric not null check (val between 0 and 1000), from_day date not null, source text not null check (char_length(source) between 4 and 200)
);
create unique index if not exists pay_rules_one on public.pay_rules (carrier, coalesce(product, ''), kind, from_day);
create table if not exists public.pay_proof (                                          -- real payments the math is checked against. Never a name
  id bigserial primary key, who text not null check (who ~ '^(Me|T[0-9]{1,3})$'), day date not null, carrier text not null, product text,
  kind text not null default 'own' check (kind in ('own', 'override')), program text, entry text not null check (entry in ('advance', 'monthly', 'chargeback')),
  level int, ap numeric not null, gross numeric not null, paid numeric, reserve numeric, counts boolean not null default true, note text check (char_length(note) <= 200)
);
create table if not exists public.pay_fit (                                            -- how close the math comes, filled by pay_fit_run()
  carrier text primary key, n int not null, close numeric, ok boolean not null, most numeric, products text[] not null default '{}', at timestamptz not null default now()
);
create table if not exists public.pay_runs (                                           -- one drop from the bot: counts only
  id uuid primary key default gen_random_uuid(), team_id uuid not null references public.agent_teams(id) on delete cascade,
  run text not null check (char_length(run) between 4 and 100), at timestamptz not null default now(), people int not null default 0, rows int not null default 0, fresh int not null default 0, left_out int not null default 0,
  unique (team_id, run)
);
create table if not exists public.pay_slips (                                          -- Eterna's own lines, for agents who said yes
  id uuid primary key default gen_random_uuid(), agent_id uuid not null references public.profiles(id) on delete cascade, same text not null, day date not null,
  kind text not null check (kind in ('own', 'override', 'other')), entry text not null check (entry in ('advance', 'monthly', 'chargeback', 'payout', 'other')),
  num text check (char_length(num) <= 30), carrier text check (char_length(carrier) <= 60), product text check (char_length(product) <= 160), ap numeric, gross numeric, paid numeric not null, reserve numeric,
  run_id uuid references public.pay_runs(id) on delete set null, unique (agent_id, same)
);
create index if not exists pay_slips_agent on public.pay_slips (agent_id, day desc);
create table if not exists public.pay_balances (
  agent_id uuid primary key references public.profiles(id) on delete cascade, balance numeric, reserve numeric, debt numeric, at timestamptz not null default now()
);
create table if not exists public.pay_looks (                                          -- an admin opened somebody's page. The agent sees this list
  id bigserial primary key, agent_id uuid not null references public.profiles(id) on delete cascade, by_id uuid references public.profiles(id) on delete set null,
  by_name text, why text not null check (char_length(why) between 4 and 200), at timestamptz not null default now()
);
create index if not exists pay_looks_agent on public.pay_looks (agent_id, at desc);
do $$
declare t text;
begin
  foreach t in array array['pay_teams', 'pay_people', 'pay_marks', 'pay_carriers', 'pay_rates', 'pay_rules', 'pay_proof', 'pay_fit', 'pay_runs', 'pay_slips', 'pay_balances', 'pay_looks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('comment on table public.%I is %L', t, 'P1243: private. Read only through my_pay() and the pay_ functions. Never read it from anywhere else.');
  end loop;
end $$;
revoke all on sequence public.pay_rules_id_seq, public.pay_proof_id_seq, public.pay_looks_id_seq from public, anon, authenticated, service_role;

-- 2. The math --------------------------------------------------------------------------------------------------------------------
-- One name per carrier: "Fidelity Life (InstaBrain)" and "MOO" are the grid's Fidelity Life and Mutual of Omaha.
create or replace function public.pay_car(p text) returns text
language sql stable security definer set search_path = public as $$
  with x as (select lower(btrim(regexp_replace(regexp_replace(coalesce(p, ''), '\(.*?\)', ' ', 'g'), '\s+', ' ', 'g'))) t)
  select coalesce((select c.name from pay_carriers c, x where x.t <> '' and (lower(c.name) = x.t or x.t in (select lower(a) from unnest(c.also) a)) limit 1),
                  (select c.name from carriers c, x where x.t <> '' and (lower(c.name) = x.t or x.t in (select lower(a) from unnest(c.aliases) a)) order by (lower(c.name) = x.t) desc limit 1), nullif(btrim(p), '')) $$;
-- n working days after d. A draft on a weekend or a bank holiday goes through on the next working day.
create or replace function public.pay_workday(d date, n int) returns date
language plpgsql immutable set search_path = public as $$
declare x date := d; k int := 0;
begin
  if d is null or n is null then return null; end if;
  while extract(isodow from x) > 5 or us_bank_holiday(x) loop x := x + 1; end loop;
  while k < n loop x := x + 1; if extract(isodow from x) < 6 and not us_bank_holiday(x) then k := k + 1; end if; end loop;
  return x;
end $$;
create or replace function public.pay_rule(p_car text, p_prod text, p_kind text, p_day date) returns numeric
language sql stable security definer set search_path = public as $$
  select r.val from pay_rules r where r.kind = p_kind and r.carrier in (p_car, '*') and (r.product is null or r.product = p_prod) and r.from_day <= p_day
   order by (r.product is not null) desc, (r.carrier <> '*') desc, r.from_day desc limit 1 $$;
create or replace function public.pay_rate(p_car text, p_prod text, p_level int, p_day date) returns numeric
language sql stable security definer set search_path = public as $$
  select r.pct from pay_rates r where r.carrier = p_car and r.product = p_prod and r.level = p_level and r.from_day <= p_day order by r.from_day desc limit 1 $$;
-- What one deal pays the person who wrote it, the first time: { pct, adv, hold_pct, gross, hold, net }. Null = the tables don't say.
-- p_sold picks the grid and the up-front share, p_pay what's held back that day.
create or replace function public.pay_guess(p_car text, p_prod text, p_level int, p_ap numeric, p_how text, p_sold date, p_pay date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pct numeric := pay_rate(p_car, p_prod, p_level, p_sold); adv numeric := case when p_how = 'monthly' then 100.0 / 12 else pay_rule(p_car, p_prod, 'advance', p_sold) end;
        held numeric := coalesce(pay_rule(p_car, p_prod, 'reserve', coalesce(p_pay, p_sold)), 0); g numeric; h numeric;
begin
  if pct is null or adv is null or coalesce(p_ap, 0) <= 0 then return null; end if;
  g := round(p_ap * pct / 100 * adv / 100, 2); h := round(g * held / 100, 2);
  return jsonb_build_object('pct', pct, 'adv', round(adv, 2), 'hold_pct', held, 'gross', g, 'hold', h, 'net', g - h);
end $$;
-- The same function against every real payment. A carrier needs enough of them (pay_carriers.need) and 95% on average. A deal more than 15%
-- bigger than any that came out right shows no number either (Eterna stops paying up front at a limit), so it isn't scored.
create or replace function public.pay_fit_run() returns void
language sql security definer set search_path = public as $$
  delete from pay_fit where true;
  insert into pay_fit (carrier, n, close, ok, most, products)
  with e as (
    select case when p.kind = 'override' then 'Overrides' else p.carrier end grp, p.product, p.ap, p.gross,
           case when p.kind = 'override' then round(p.ap * pay_rule('*', p.program, 'override', p.day) / 100, 2) else (pay_guess(p.carrier, p.product, p.level, p.ap, p.entry, p.day, p.day) ->> 'gross')::numeric end est
      from pay_proof p where p.counts and p.gross > 0 and p.entry <> 'chargeback'),
  c as (select e.*, case when est is null then 0 else greatest(0, 1 - abs(est - gross) / gross) end hit from e),
  m as (select grp, max(ap) filter (where hit >= 0.98) most from c group by grp),
  s as (select c.*, m.most, m.most is null or c.ap <= m.most * 1.15 scored from c join m using (grp))
  select s.grp, count(*) filter (where scored), round(100 * avg(hit) filter (where scored), 1),
         count(*) filter (where scored) >= coalesce((select need from pay_carriers k where k.name = s.grp), 3) and coalesce(avg(hit) filter (where scored), 0) >= 0.95,
         min(s.most), coalesce(array_agg(distinct s.product) filter (where hit >= 0.98 and s.product is not null), '{}')
    from s group by s.grp $$;
create or replace function public.pay_fit_trg() returns trigger language plpgsql security definer set search_path = public as $$ begin perform pay_fit_run(); return null; end $$;
do $$
declare t text;
begin
  foreach t in array array['pay_rates', 'pay_rules', 'pay_proof', 'pay_carriers'] loop
    execute format('drop trigger if exists pay_fit_again on public.%I', t);
    execute format('create trigger pay_fit_again after insert or update or delete on public.%I for each statement execute function public.pay_fit_trg()', t);
  end loop;
end $$;

-- 3. One agent's deals, each once -----------------------------------------------------------------------------------------------
create or replace function public.pay_team_of(p uuid) returns uuid language sql stable security definer set search_path = public as $$
  select t.team_id from pay_teams t join agent_team_members m on m.team_id = t.team_id join agent_teams a on a.id = t.team_id and coalesce(a.active, true) join profiles p2 on p2.id = m.agent_id
   where m.agent_id = p and t.is_on and p2.role::text = 'agent' and coalesce(p2.is_active, true) and p2.deleted_at is null limit 1 $$;
-- On the team right now. Somebody who left keeps their row on the team's list, but their sales are nobody's business here any more.
create or replace function public.pay_here(q team_people) returns boolean language sql stable security definer set search_path = public as $$
  select q.out is null and (q.agent_id is null or exists (select 1 from agent_team_members m where m.agent_id = q.agent_id and m.team_id = q.team_id)) $$;
create or replace function public.pay_day(p text) returns date language plpgsql immutable set search_path = public as $$
begin if p ~ '^\d{4}-\d{2}-\d{2}$' then return p::date; end if; return null; exception when others then return null; end $$;
-- Marked Sold in the portal (the leaderboard's rule, 359), posted in WhatsApp, and Eterna's own policies. The same deal in two of them is
-- one: same AP within a day; for Eterna the client, the policy number, or the carrier with nearly the same AP within 10 days. A couple's
-- two equal policies stay two. p_person: somebody on the team's list, with or without an account.
create or replace function public.pay_deals(p_team uuid, p_agent uuid, p_person uuid, p_since date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p jsonb := '[]'; w jsonb; s jsonb; d jsonb; pu text[] := '{}'; wu text[] := '{}'; su text[] := '{}'; pw jsonb := '{}'; ds jsonb := '{}'; more jsonb := '{}'; into_ text[] := '{}'; r record;
        tk text[] := array(select k.key from pay_marks k where k.agent_id = p_agent and k.twice);
begin
  if p_agent is not null then
    select coalesce(jsonb_agg(to_jsonb(q)), '[]') into p from (
      select 'l:' || l.id k, coalesce(l.outcome_at, l.created_at) at, l.sale_ap ap, nullif(btrim(l.sale_carrier), '') car, nullif(btrim(l.sale_product), '') prod, nullif(btrim(l.contact_name), '') nm,
             -- a sale sent in from a lead makes a client the lead doesn't point at: the same phone and first name, within 3 days
             coalesce(l.client_policy_id, (select c.id from policies c where c.agent_id = p_agent and c.archived_at is null and sms_e164(c.client_phone) = sms_e164(l.phone) and lower(split_part(btrim(c.client_first_name), ' ', 1)) = lower(split_part(btrim(l.contact_name), ' ', 1))
                and abs(extract(epoch from (c.created_at - coalesce(l.outcome_at, l.created_at)))) <= 259200 order by abs(extract(epoch from (c.created_at - coalesce(l.outcome_at, l.created_at)))), c.id limit 1)) pol,
             (select c.sale from call_sheets c where c.agent_id = p_agent and c.lead_id = l.id and c.status = 'sold' order by c.done_at desc limit 1) sale,
             -- its WhatsApp post, already known as the same deal (376): what they said about that post still counts
             (select jsonb_agg(jsonb_build_object('k', 'w:' || y.id, 'draft', y.draft_date)) from call_sheets c join team_wins y on y.twin = c.win_id and y.deleted_at is null where c.agent_id = p_agent and c.lead_id = l.id and c.status = 'sold') tw
        from leads l where l.assigned_rep_id = p_agent and l.outcome = 'sold' and l.lead_type <> 'cancellation' and coalesce(l.outcome_at, l.created_at) >= p_since
      union all
      select 'p:' || c.id, c.created_at, c.sale_ap, nullif(btrim(c.carrier_name), ''), nullif(btrim(coalesce(c.sale_product, c.product_name)), ''), nullif(btrim(concat_ws(' ', c.client_first_name, c.client_last_name)), ''), c.id,
             (select x.sale from call_sheets x where x.agent_id = p_agent and x.policy_id = c.id and x.status = 'sold' order by x.done_at desc limit 1),
             (select jsonb_agg(jsonb_build_object('k', 'w:' || y.id, 'draft', y.draft_date)) from call_sheets x join team_wins y on y.twin = x.win_id and y.deleted_at is null where x.agent_id = p_agent and x.policy_id = c.id and x.status = 'sold')
        from policies c where c.agent_id = p_agent and c.sale_ap is not null and c.archived_at is null and c.status::text not in ('Follow-up', 'Not Interested') and c.created_at >= p_since) q;
  end if;
  -- a number that belongs to an account is that account's, so somebody listed twice isn't counted twice
  with snd as (select x.sender_key from team_wa_senders x where x.team_id = p_team and (p_agent is not null and team_sender_agent(p_team, x.sender_key) = p_agent
                 or p_agent is null and team_sender_agent(p_team, x.sender_key) is null and x.sender_key in (select unnest(sender_keys) from team_people where id = p_person and team_id = p_team)))
  select coalesce(jsonb_agg(jsonb_build_object('k', 'w:' || x.id, 'at', x.posted_at, 'ap', x.ap, 'car', x.carrier, 'prod', x.product, 'draft', x.draft_date)), '[]') into w
    from team_wins x join snd on snd.sender_key = x.sender_key where x.team_id = p_team and x.deleted_at is null and x.source = 'whatsapp' and x.twin is null and x.posted_at >= p_since;
  select coalesce(jsonb_agg(jsonb_build_object('k', 's:' || x.id, 'at', coalesce(x.sold_on, save_day(x.created_at)), 'ap', x.ap, 'car', x.carrier, 'c', pay_car(x.carrier), 'first', x.first, 'last1', x.last1, 'draft', x.draft_on, 'num', x.num, 'nn', payment_norm_policy(x.num), 'pol', x.policy_id,
           'cls', nullif(x.cls, 'unknown'), 'word', x.word, 'on', x.cls_on)), '[]') into s
    from save_policies x join save_teams t on t.team_id = x.team_id and t.is_on join team_people q on q.id = x.person_id
   where x.team_id = p_team and (p_agent is not null and q.agent_id = p_agent or p_agent is null and q.id = p_person) and coalesce(x.sold_on, save_day(x.created_at)) >= p_since;
  -- portal and WhatsApp, oldest first: that way a couple's two equal sales never leave one over. A dollar apart is rounding
  for r in select a.k ak, b.k bk from jsonb_to_recordset(p) a(k text, at timestamptz, ap numeric) join jsonb_to_recordset(w) b(k text, at timestamptz, ap numeric)
              on abs(a.ap - b.ap) <= 1 and abs(extract(epoch from (a.at - b.at))) <= 86400 order by a.at, b.at, 1, 2 loop
    if r.ak = any (pu) or r.bk = any (wu) then continue; end if;
    pu := pu || r.ak; wu := wu || r.bk; pw := pw || jsonb_build_object(r.ak, r.bk);
  end loop;
  select coalesce(jsonb_agg(z), '[]') into d from (
    select jsonb_build_object('k', a ->> 'k', 'keys', jsonb_build_array(a ->> 'k') || case when b is null then '[]'::jsonb else jsonb_build_array(b ->> 'k') end || case when jsonb_typeof(a -> 'tw') = 'array' then jsonb_path_query_array(a -> 'tw', '$[*].k') else '[]'::jsonb end,
             'sold', save_day(coalesce((b ->> 'at')::timestamptz, (a ->> 'at')::timestamptz)), 'ap', (a ->> 'ap')::numeric, 'c', pay_car(coalesce(a ->> 'car', b ->> 'car')), 'prod', coalesce(a ->> 'prod', b ->> 'prod'), 'nm', a ->> 'nm', 'pol', a ->> 'pol',
             'num', a -> 'sale' ->> 'policy_number', 'nn', payment_norm_policy(a -> 'sale' ->> 'policy_number'), 'draft', coalesce(pay_day(a -> 'sale' ->> 'draft'), pay_day(b ->> 'draft'), pay_day(a -> 'tw' -> 0 ->> 'draft'))) z
      from jsonb_array_elements(p) a left join jsonb_array_elements(w) b on b ->> 'k' = pw ->> (a ->> 'k')
    union all
    select jsonb_build_object('k', b ->> 'k', 'keys', jsonb_build_array(b ->> 'k'), 'sold', save_day((b ->> 'at')::timestamptz), 'ap', (b ->> 'ap')::numeric, 'c', pay_car(b ->> 'car'), 'prod', b ->> 'prod', 'draft', pay_day(b ->> 'draft'))
      from jsonb_array_elements(w) b where b ->> 'k' <> all (wu)) q;
  -- Eterna's policy: the same client, then the same policy number, then the carrier with nearly the same AP. Never somebody with another
  -- name, or another number unless the first name agrees (a number typed wrong). A copy they called "counted twice" goes last.
  for r in with a as materialized (select x.k, x.sold, x.ap, x.c, x.nn, x.pol, lower(split_part(x.nm, ' ', 1)) fn, lower(left(x.nm, 1)) f1, lower(left(regexp_replace(x.nm, '^.* ', ''), 1)) l1, x.k = any (tk) tw from jsonb_to_recordset(d) x(k text, sold date, ap numeric, c text, nn text, pol text, nm text)),
                b as materialized (select x.k, x.at, x.ap, x.c, x.nn, x.pol, lower(split_part(btrim(x.first), ' ', 1)) fn, lower(left(btrim(x.first), 1)) f1, lower(left(btrim(x.last1), 1)) l1 from jsonb_to_recordset(s) x(k text, at date, ap numeric, c text, nn text, pol text, first text, last1 text)),
                c as (select a.k ak, b.k bk, a.tw, coalesce(a.fn = b.fn, false) same, abs(coalesce(a.ap - b.ap, 0)) gap, abs(a.sold - b.at) days,
                             case when a.pol = b.pol then 0 when a.nn = b.nn then 1 when a.nn <> b.nn and a.fn is distinct from b.fn then null when a.f1 <> b.f1 and a.l1 <> b.l1 then null
                                  when coalesce(a.c, b.c) = b.c and abs(a.ap - b.ap) <= greatest(12, a.ap * 0.02) and abs(a.sold - b.at) <= 10 then 2 end rk from a cross join b)
           select * from c where rk is not null order by rk, tw, same desc, gap, days, ak, bk loop
    if ds ? r.ak or r.bk = any (su) then continue; end if;
    su := su || r.bk; ds := ds || jsonb_build_object(r.ak, r.bk);
  end loop;
  -- posted one day and marked Sold a few days later: once Eterna has the policy, both are that one deal
  for r in select a.k ak, o.k bk from jsonb_to_recordset(d) a(k text, keys jsonb, sold date) join jsonb_to_recordset(s) b(k text, ap numeric, c text, nn text, first text, last1 text) on b.k = ds ->> a.k
             join jsonb_to_recordset(d) o(k text, keys jsonb, sold date, ap numeric, c text, nn text, nm text) on not ds ? o.k and (left(o.k, 2) = 'w:') <> (left(a.k, 2) = 'w:') and coalesce(o.c, b.c) = b.c
                  and abs(o.ap - b.ap) <= greatest(12, b.ap * 0.02) and abs(o.sold - a.sold) <= 4 and not coalesce(o.nn <> b.nn, false) and not coalesce(lower(left(o.nm, 1)) <> lower(left(btrim(b.first), 1)) and lower(left(regexp_replace(o.nm, '^.* ', ''), 1)) <> lower(left(btrim(b.last1), 1)), false)
            where jsonb_array_length(a.keys) = 1 and jsonb_array_length(o.keys) = 1 order by abs(o.ap - b.ap), abs(o.sold - a.sold), 1, 2 loop
    if more ? r.ak or r.bk = any (into_) then continue; end if;
    into_ := into_ || r.bk; more := more || jsonb_build_object(r.ak, r.bk);
  end loop;
  return (select coalesce(jsonb_agg(z), '[]') from (
    select m.a || case when b is null then '{}'::jsonb else jsonb_build_object('k', b ->> 'k', 'keys', (m.a -> 'keys') || jsonb_build_array(b ->> 'k'), 'c', b ->> 'c', 'ap', coalesce((b ->> 'ap')::numeric, (m.a ->> 'ap')::numeric), 'first', b ->> 'first', 'last1', b ->> 'last1',
             'draft', coalesce(b ->> 'draft', m.a ->> 'draft'), 'num', coalesce(b ->> 'num', m.a ->> 'num'), 'cls', b ->> 'cls', 'word', b ->> 'word', 'on', b ->> 'on', 'src', 'eterna') end z
      from jsonb_array_elements(d) a0 left join jsonb_array_elements(d) o on o ->> 'k' = more ->> (a0 ->> 'k')
           cross join lateral (select case when o is null then a0 else a0 || jsonb_build_object('keys', (a0 -> 'keys') || (o -> 'keys'), 'prod', coalesce(a0 ->> 'prod', o ->> 'prod'), 'nm', coalesce(a0 ->> 'nm', o ->> 'nm'), 'pol', coalesce(a0 ->> 'pol', o ->> 'pol'), 'draft', coalesce(a0 ->> 'draft', o ->> 'draft'), 'num', coalesce(a0 ->> 'num', o ->> 'num')) end a) m
           left join jsonb_array_elements(s) b on b ->> 'k' = ds ->> (a0 ->> 'k')
     where a0 ->> 'k' <> all (into_)
    union all
    select (b - 'at' - 'car' - 'pol') || jsonb_build_object('keys', jsonb_build_array(b ->> 'k'), 'sold', b ->> 'at', 'pol', b ->> 'pol', 'src', 'eterna') from jsonb_array_elements(s) b where b ->> 'k' <> all (su)) q);
end $$;

-- 4. One agent's page for one month -----------------------------------------------------------------------------------------------
-- Their level on a day: the newest one that had started. Before the first one, the first.
create or replace function public.pay_level_on(p jsonb, d date) returns jsonb language sql immutable set search_path = public as $$
  select coalesce((select l from jsonb_array_elements(p) l where (l ->> 'from')::date <= d order by (l ->> 'from')::date desc limit 1), p -> 0) $$;
-- p_mine: false = a teammate's deal on their leader's page. Then nothing the teammate said here is used, and only the leader's own share is worked out.
create or replace function public.pay_item(x jsonb, me pay_people, p_mine boolean, p_who text, p_gen int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m pay_marks; car text := x ->> 'c'; prod text; draft date; sold date := (x ->> 'sold')::date; ap numeric := (x ->> 'ap')::numeric; cls text := x ->> 'cls'; word text := x ->> 'word'; st text; st_on date; lv jsonb; g jsonb; f pay_fit; why text; slip date; pay date; pol policies; bad record; pg text; pct numeric; held numeric; twice boolean := false;
begin
  if p_mine then
    -- the newest thing they said about this deal, under any of its names. "Counted twice" is about one copy, so only the name it goes by now
    select max(a.product) filter (where a.rp = 1), max(a.draft_on) filter (where a.rd = 1), max(a.state) filter (where a.rs = 1), max(a.state_on) filter (where a.rs = 1), max(a.fine_of) filter (where a.rs = 1), max(a.paid) filter (where a.ra = 1), max(a.paid_on) filter (where a.ra = 1), max(a.paid_at) filter (where a.ra = 1), bool_or(a.twice and a.key = x ->> 'k')
      into m.product, m.draft_on, m.state, m.state_on, m.fine_of, m.paid, m.paid_on, m.paid_at, twice
      from (select k.*, row_number() over (order by k.product is null, k.updated_at desc) rp, row_number() over (order by k.draft_on is null, k.updated_at desc) rd, row_number() over (order by k.state is null, k.updated_at desc) rs, row_number() over (order by k.paid_on is null, k.updated_at desc) ra
              from pay_marks k where k.agent_id = me.agent_id and k.key in (select jsonb_array_elements_text(x -> 'keys'))) a;
  else   -- a leader's own share: only whether it came in
    select k.paid, k.paid_on, k.paid_at into m.paid, m.paid_on, m.paid_at from pay_marks k where k.agent_id = me.agent_id and k.paid_on is not null and k.key in (select 'o' || jsonb_array_elements_text(x -> 'keys')) order by k.updated_at desc limit 1;
  end if;
  -- a client in Ohvara knows how it stands when Eterna doesn't, and what they said on the old-policy card (391)
  if x ->> 'pol' is not null and cls is null then
    select * into pol from policies where id = (x ->> 'pol')::uuid;
    cls := case pol.status::text when 'Not Approved' then 'declined' when 'Lapsed' then 'lapsed' when 'In Effect' then 'ok' when 'Undrafted' then 'missed' end;
    if p_mine then
      select o.bad, o.bad_on into bad from old_policies o where o.policy_id = pol.id and o.main and o.bad is not null limit 1;
      if bad.bad is not null and cls is distinct from 'ok' then cls := case bad.bad when 'declined' then 'declined' when 'missed' then 'missed' when 'lapsed' then 'lapsed' else 'canceled' end; x := x || jsonb_build_object('on', bad.bad_on); end if;
    end if;
  end if;
  prod := coalesce((select r.product from pay_rates r where r.carrier = car and r.product = m.product limit 1), (select r.product from pay_rates r where r.carrier = car and lower(r.product) = lower(x ->> 'prod') limit 1));
  draft := coalesce(m.draft_on, pay_day(x ->> 'draft'));
  -- how it stands: whoever spoke last, them or Eterna. "It's back on" only takes back the word it was tapped against, never a later one
  st := case when cls = 'lapsed' and word ~* '^\W*eff\W*rcb' then 'back' when cls = 'lapsed' and word ~* 'cancel|withdraw|not taken' then 'canceled' when cls in ('declined', 'lapsed', 'canceled') then cls when cls = 'missed' then 'risk' when cls = 'ok' then 'ok' else 'pending' end;
  st_on := case when cls is not null then pay_day(x ->> 'on') end;
  if m.state is not null and (st_on is null or m.state_on >= st_on) then
    if m.state <> 'fine' then st := m.state; st_on := m.state_on; elsif st not in ('ok', 'pending') and st = m.fine_of then st := 'pending'; st_on := m.state_on; end if;
  end if;
  slip := pay_workday(draft, coalesce(pay_rule(car, prod, 'lag', sold), 0)::int); pay := pay_workday(slip, coalesce(pay_rule(car, prod, 'bank', sold), 0)::int);
  lv := pay_level_on(me.levels, sold); pg := lv ->> 'program';
  if p_mine then
    select * into f from pay_fit where carrier = car;
    if car is null then why := 'nocar'; elsif ap is null then why := 'ap'; elsif not coalesce(f.ok, false) then why := 'carrier'; elsif coalesce(ap > f.most * 1.15, true) then why := 'big'; elsif lv is null then why := 'level'; elsif prod is null then why := 'product'; end if;
    if why is null then g := pay_guess(car, prod, (lv ->> 'level')::int, ap, me.how, sold, pay); if g is null then why := 'rate'; end if; end if;
    if g is not null then g := g || jsonb_build_object('level', (lv ->> 'level')::int, 'how', me.how, 'checked', prod = any (f.products)); end if;
  else
    select * into f from pay_fit where carrier = 'Overrides'; pct := pay_rule('*', pg || case when p_gen > 1 then ' ' || p_gen else '' end, 'override', sold);
    if ap is null then why := 'ap'; elsif lv is null then why := 'level'; elsif pct is null or not coalesce(f.ok, false) then why := 'override'; else
      held := coalesce(pay_rule(car, null, 'reserve', coalesce(pay, sold)), 0); g := jsonb_build_object('pct', pct, 'of', 'ap', 'hold_pct', held, 'gross', round(ap * pct / 100, 2)); g := g || jsonb_build_object('hold', round((g ->> 'gross')::numeric * held / 100, 2)); g := g || jsonb_build_object('net', (g ->> 'gross')::numeric - (g ->> 'hold')::numeric); end if;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('key', case when p_mine then x ->> 'k' else 'o' || (x ->> 'k') end, 'kind', case when p_mine then 'own' else 'override' end, 'who', p_who,
    'first', case when p_mine then coalesce(x ->> 'first', nullif(split_part(btrim(x ->> 'nm'), ' ', 1), '')) end, 'last1', case when p_mine then coalesce(x ->> 'last1', nullif(upper(left(split_part(btrim(x ->> 'nm'), ' ', array_length(string_to_array(btrim(x ->> 'nm'), ' '), 1)), 1)), '')) end,
    'carrier', car, 'product', case when p_mine then prod end, 'said', case when p_mine and prod is null then nullif(x ->> 'prod', '') end, 'ap', ap, 'sold', sold, 'draft', draft, 'slip', slip, 'pay', pay, 'state', case when twice then 'twice' else st end, 'on', st_on, 'word', word, 'eterna', case when x ->> 'src' = 'eterna' then true end,
    'est', g, 'no', why, 'num', case when p_mine then x ->> 'num' end, 'paid', case when m.paid_on is not null then jsonb_build_object('on', m.paid_on, 'amt', m.paid, 'at', m.paid_at) end));
end $$;
-- A deal that fell through after it paid: Eterna may take some of it back, so the payment says so.
create or replace function public.pay_fell(i jsonb) returns jsonb language sql immutable set search_path = public as $$
  select case when i ->> 'state' in ('declined', 'canceled', 'lapsed', 'back') then jsonb_strip_nulls(jsonb_build_object('state', i ->> 'state', 'on', i ->> 'on')) end $$;
create or replace function public.pay_of(p_agent uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := pay_team_of(p_agent); me pay_people; t pay_teams; m0 date := date_trunc('month', coalesce(p_month, door_today()))::date; m1 date := (date_trunc('month', coalesce(p_month, door_today())) + interval '1 month')::date; now_ date := door_today(); late date := door_today() - 5; lead boolean; person uuid;
        acc jsonb[] := '{}'; items jsonb; paid jsonb := '[]'; i jsonb; x jsonb; q record; z record; used text[] := '{}'; left_ numeric; owes numeric; owe_day date; take numeric; bal pay_balances; real boolean; how_ text;
begin
  if tid is null then return null; end if;
  select * into t from pay_teams where team_id = tid; select * into me from pay_people where agent_id = p_agent; me.agent_id := p_agent; me.levels := coalesce(me.levels, '[]'); me.how := coalesce(me.how, 'advance'); me.over := coalesce(me.over, '{}');
  lead := exists (select 1 from team_leaders(tid) l where l = p_agent); real := t.real_on and me.real_at is not null; owe_day := (me.owe_at at time zone 'America/Chicago')::date;
  select id into person from team_people where team_id = tid and agent_id = p_agent limit 1;
  for x in select * from jsonb_array_elements(pay_deals(tid, p_agent, person, m0 - 150)) loop acc := array_append(acc, pay_item(x, me, true, null, null)); end loop;
  if lead then
    for q in select pp.id, pp.agent_id, pp.name from team_people pp where pp.team_id = tid and me.over ? pp.id::text and pp.agent_id is distinct from p_agent and pay_here(pp) loop
      for x in select * from jsonb_array_elements(pay_deals(tid, q.agent_id, q.id, m0 - 150)) loop
        i := pay_item(x, me, false, team_short_name(q.name), (me.over ->> q.id::text)::int);
        -- the gap between two comp levels is never listed: next to Eterna's own line, the AP would give the teammate's level away
        if i ->> 'no' is distinct from 'override' then acc := array_append(acc, i); end if;
      end loop;
    end loop;
  end if;
  items := to_jsonb(acc); acc := '{}';
  -- what really came in: Eterna's own lines for someone who said yes, else what they tapped
  if real then
    select * into bal from pay_balances where agent_id = p_agent;
    for z in select * from pay_slips where agent_id = p_agent and day >= m0 - 150 and entry <> 'payout' order by day, id loop
      i := null;
      if z.kind = 'own' then
        select a into i from jsonb_array_elements(items) a where a ->> 'kind' = 'own' and a ->> 'state' <> 'twice' and (payment_norm_policy(a ->> 'num') = payment_norm_policy(z.num)
              or (a ->> 'num' is null or z.num is null) and a ->> 'carrier' = pay_car(z.carrier) and abs((a ->> 'ap')::numeric - z.ap) <= greatest(12, z.ap * 0.02) and abs(z.day - coalesce((a ->> 'pay')::date, (a ->> 'sold')::date)) <= 60)
          order by (payment_norm_policy(a ->> 'num') = payment_norm_policy(z.num)) desc nulls last, (a ->> 'key') = any (used), abs((a ->> 'ap')::numeric - z.ap), abs(z.day - coalesce((a ->> 'pay')::date, (a ->> 'sold')::date)), a ->> 'key' limit 1;
      elsif z.kind = 'override' and z.paid > 0 then   -- it says no deal, so: the same carrier, the amount we expected, near its day
        select a into i from jsonb_array_elements(items) a where a ->> 'kind' = 'override' and a ? 'est' and a ->> 'carrier' = pay_car(z.carrier) and not (a ->> 'key') = any (used)
               and abs((a -> 'est' ->> 'net')::numeric - z.paid) <= greatest(1, z.paid * 0.02) and abs(z.day - (a ->> 'slip')::date) <= 10
          order by abs(z.day - (a ->> 'slip')::date), abs((a -> 'est' ->> 'net')::numeric - z.paid), a ->> 'key' limit 1;
      end if;
      if i is not null and z.paid > 0 then used := used || (i ->> 'key'); end if;
      paid := paid || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id', z.id, 'on', pay_workday(z.day, 1), 'slip', z.day, 'amt', z.paid, 'held', z.reserve, 'kind', z.kind, 'entry', z.entry, 'carrier', pay_car(z.carrier), 'product', z.product, 'ap', case when z.kind = 'own' then z.ap end, 'by', 'eterna',
        'key', i ->> 'key', 'who', i ->> 'who', 'first', i ->> 'first', 'last1', i ->> 'last1', 'said', i -> 'est' -> 'net', 'fell', case when z.paid > 0 then pay_fell(i) end)));
    end loop;
  end if;
  for i in select * from jsonb_array_elements(items) loop
    if i ? 'paid' and i ->> 'state' <> 'twice' and not (i ->> 'key') = any (used) then
      paid := paid || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id', i ->> 'key', 'on', i -> 'paid' ->> 'on', 'amt', (i -> 'paid' ->> 'amt')::numeric, 'kind', i ->> 'kind', 'entry', 'advance', 'carrier', i ->> 'carrier', 'product', i ->> 'product', 'ap', case when i ->> 'kind' = 'own' then (i ->> 'ap')::numeric end, 'by', 'me', 'key', i ->> 'key', 'who', i ->> 'who', 'first', i ->> 'first', 'last1', i ->> 'last1', 'said', i -> 'est' -> 'net', 'fell', pay_fell(i))));
      used := used || (i ->> 'key');
    end if;
  end loop;
  -- What they still owe comes out of the next pay first. Eterna's balance when it's here; else what they typed, less what went to it since:
  -- a deal they said paid after that, for less than it should have
  if real and bal.agent_id is not null then left_ := greatest(0, -coalesce(bal.balance, 0)); else
    left_ := coalesce(me.owe, 0);
    select greatest(0, left_ - coalesce(sum(greatest(0, (a -> 'est' ->> 'net')::numeric - (a -> 'paid' ->> 'amt')::numeric)), 0)) into left_ from jsonb_array_elements(items) a
     where a ? 'paid' and a ? 'est' and a ->> 'state' <> 'twice' and (a -> 'paid' ->> 'at')::timestamptz > me.owe_at and (a -> 'paid' ->> 'on')::date >= owe_day;
  end if;
  owes := left_;
  -- a few days late is still on its way; after that it's asked about, not counted
  for i in select a from jsonb_array_elements(items) a order by (a ->> 'pay')::date nulls last, a ->> 'key' loop
    if i ->> 'state' = 'twice' then acc := array_append(acc, i - array['paid', 'num', 'est', 'no']); continue; end if;
    how_ := case when (i ->> 'key') = any (used) then 'paid' when i ->> 'state' in ('declined', 'canceled', 'lapsed', 'back') then 'out' when not i ? 'pay' or not i ? 'est' then 'unsure' when (i ->> 'pay')::date < late then 'late' else 'expected' end;
    i := i - array['paid', 'num'] || jsonb_build_object('how', how_);
    if i ? 'est' then
      -- one that was due before they typed what they owe is already in that number
      take := case when how_ = 'expected' or how_ = 'late' and (real or coalesce((i ->> 'pay')::date >= owe_day, true)) then least(left_, (i -> 'est' ->> 'net')::numeric) else 0 end; left_ := left_ - take;
      i := i || jsonb_build_object('amt', (i -> 'est' ->> 'net')::numeric - take) || case when take > 0 then jsonb_build_object('owed', take) else '{}'::jsonb end;
    end if;
    acc := array_append(acc, i);
  end loop;
  items := to_jsonb(acc);
  return jsonb_build_object('on', true, 'month', m0, 'today', now_, 'leader', lead,
    'me', jsonb_build_object('set', jsonb_array_length(me.levels) > 0, 'levels', me.levels, 'now', pay_level_on(me.levels, now_), 'how', me.how, 'owe', case when real and bal.agent_id is not null then coalesce(me.owe, 0) else owes end, 'owe_on', owe_day, 'over', me.over),
    -- what each step down pays on their program, from the rules. Empty = that program's overrides aren't a share of AP, so they're never worked out
    'gens', case when lead then coalesce((select jsonb_agg(jsonb_build_object('gen', g, 'pct', v) order by g) from (select g, pay_rule('*', (pay_level_on(me.levels, now_) ->> 'program') || case when g > 1 then ' ' || g else '' end, 'override', now_) v from generate_series(1, 7) g) z where v is not null), '[]'::jsonb) end,
    'people', case when lead then coalesce((select jsonb_agg(jsonb_build_object('id', pp.id, 'name', pp.name) order by pp.name) from team_people pp where pp.team_id = tid and pp.agent_id is distinct from p_agent and pay_here(pp) and (pp.agent_id is not null or cardinality(pp.sender_keys) > 0 or exists (select 1 from save_policies s where s.person_id = pp.id))), '[]'::jsonb) end,
    'real', jsonb_strip_nulls(jsonb_build_object('open', t.real_on, 'yes', me.real_at is not null, 'at', case when real then t.last_at end, 'balance', case when real then bal.balance end, 'reserve', case when real then bal.reserve end, 'debt', case when real then bal.debt end)),
    -- everything that touches the month; on this month also what still needs an answer from the last 60 days
    'items', coalesce((select jsonb_agg(a) from jsonb_array_elements(items) a where (a ->> 'sold')::date between m0 - 7 and m1 + 6 or (a ->> 'draft')::date between m0 - 7 and m1 + 6 or (a ->> 'pay')::date between m0 - 7 and m1 + 6 or (a ->> 'on')::date between m0 and m1 - 1
        or now_ >= m0 and now_ < m1 and coalesce(a ->> 'pay', a ->> 'draft', a ->> 'sold')::date >= now_ - 60 and (a ->> 'how' = 'late' or a ->> 'how' = 'unsure' and (a ->> 'no' = 'product' or a ? 'est'))), '[]'::jsonb),
    'paid', coalesce((select jsonb_agg(a order by a ->> 'on', a ->> 'id') from jsonb_array_elements(paid) a where (a ->> 'on')::date between m0 - 7 and m1 + 6), '[]'::jsonb),
    'sums', jsonb_build_object('paid', coalesce((select sum((a ->> 'amt')::numeric) from jsonb_array_elements(paid) a where (a ->> 'on')::date >= m0 and (a ->> 'on')::date < m1), 0),
      'expected', coalesce((select sum((a ->> 'amt')::numeric) from jsonb_array_elements(items) a where a ->> 'how' = 'expected' and (a ->> 'pay')::date >= m0 and (a ->> 'pay')::date < m1), 0),
      'late', (select count(*) from jsonb_array_elements(items) a where a ->> 'how' = 'late' and (a ->> 'pay')::date >= m0 and (a ->> 'pay')::date < m1),
      'unsure', (select count(*) from jsonb_array_elements(items) a where a ->> 'how' = 'unsure' and not a ? 'est' and coalesce(a ->> 'pay', a ->> 'draft', a ->> 'sold')::date >= m0 and coalesce(a ->> 'pay', a ->> 'draft', a ->> 'sold')::date < m1)),
    'fit', coalesce((select jsonb_agg(jsonb_build_object('carrier', c.name, 'ok', coalesce(f.ok, false), 'n', coalesce(f.n, 0), 'close', f.close, 'note', c.note) order by coalesce(f.ok, false) desc, f.n desc nulls last, c.name) from pay_carriers c left join pay_fit f on f.carrier = c.name where c.name <> 'Overrides'), '[]'::jsonb),
    'timing', (select jsonb_build_object('days', pay_rule('*', null, 'lag', now_), 'sure', not exists (select 1 from pay_rules where kind = 'lag' and source ~* '^guess'))),
    'looks', coalesce((select jsonb_agg(jsonb_build_object('by', l.by_name, 'why', l.why, 'at', l.at) order by l.at desc) from (select * from pay_looks where agent_id = p_agent order by at desc limit 20) l), '[]'::jsonb));
end $$;

-- 5. What the agent can do: read their own, and say things about their own -----------------------------------------------------------
create or replace function public.my_pay(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_month is not null and p_month not between door_today() - 800 and door_today() + 400 then raise exception 'Pick a month closer to now' using errcode = '22023'; end if;
  return pay_of(auth.uid(), p_month);
end $$;
create or replace function public.pay_me() returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if pay_team_of(auth.uid()) is null then raise exception 'The Pay page isn’t on for you yet' using errcode = '42501', hint = 'off'; end if;
  return auth.uid();
end $$;
create or replace function public.my_pay_products(p_carrier text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c text := pay_car(p_carrier);
begin
  perform pay_me();
  return coalesce((select jsonb_agg(x.product order by x.product) from (select distinct r.product from pay_rates r where r.carrier = c) x), '[]'::jsonb);
end $$;
create or replace function public.my_pay_set(p jsonb, p_month date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := pay_me(); r pay_people; lv int; pg text; f date; o numeric; lead boolean := exists (select 1 from team_leaders(pay_team_of(me)) l where l = me);
begin
  insert into pay_people (agent_id) values (me) on conflict do nothing; select * into r from pay_people where agent_id = me for update;
  if p ? 'level' then
    lv := case when p ->> 'level' ~ '^\d{2,3}$' then (p ->> 'level')::int end; pg := p ->> 'program'; f := coalesce(pay_day(p ->> 'from'), case when r.levels = '[]'::jsonb then '2000-01-01'::date else door_today() end);
    if lv is null or lv not between 50 and 145 or lv % 5 <> 0 then raise exception 'Pick your comp level' using errcode = '22023'; end if;
    if pg is null or pg not in ('Limitless', 'Spark', 'Spark+', 'SparkX', 'Not sure') then raise exception 'Pick your program' using errcode = '22023'; end if;
    if f > door_today() + 60 then raise exception 'Pick a day within the next 60 days' using errcode = '22023'; end if;
    r.levels := (select coalesce(jsonb_agg(l order by l ->> 'from'), '[]') from ((select l from jsonb_array_elements(r.levels) l where (l ->> 'from')::date <> f order by l ->> 'from' desc limit 39) union all select jsonb_build_object('from', f, 'level', lv, 'program', pg)) q);
  end if;
  if p ? 'how' then if coalesce(p ->> 'how', '') not in ('advance', 'monthly') then raise exception 'Pick how Eterna pays you' using errcode = '22023'; end if; r.how := p ->> 'how'; end if;
  if p ? 'owe' then
    begin o := round((p ->> 'owe')::numeric, 2); exception when others then o := null; end;
    if o is null or o not between 0 and 100000 then raise exception 'Type what you owe Eterna, or 0' using errcode = '22023'; end if;
    r.owe := o; r.owe_at := clock_timestamp();
  end if;
  if p ? 'over' then
    if not lead then raise exception 'Team Leaders only' using errcode = '42501'; end if;
    if jsonb_typeof(p -> 'over') <> 'object' or exists (select 1 from jsonb_each_text(p -> 'over') e where e.value !~ '^[1-7]$') then raise exception 'Pick how they came in' using errcode = '22023'; end if;
    r.over := (select coalesce(jsonb_object_agg(q.id, e.value::int), '{}') from jsonb_each_text(p -> 'over') e join team_people q on q.id::text = e.key and q.team_id = pay_team_of(me) and q.agent_id is distinct from me and pay_here(q));
  end if;
  update pay_people set levels = r.levels, how = r.how, owe = r.owe, owe_at = r.owe_at, over = r.over, updated_at = now() where agent_id = me;
  return pay_of(me, p_month);
end $$;
-- One deal of theirs: { product } | { draft } | { state } | { paid, on } | { unpaid }. A deal that isn't theirs is refused.
create or replace function public.my_pay_mark(p_key text, p jsonb, p_month date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := pay_me(); tid uuid := pay_team_of(me); d jsonb; dr date; am numeric; o date; share boolean := left(p_key, 1) = 'o'; names text[];
begin
  if share then   -- a leader's own share of a teammate's deal
    select x into d from pay_people y join team_people q on q.team_id = tid and y.over ? q.id::text and q.agent_id is distinct from me and pay_here(q) cross join lateral jsonb_array_elements(pay_deals(tid, q.agent_id, q.id, door_today() - 800)) x
     where y.agent_id = me and exists (select 1 from team_leaders(tid) l where l = me) and x -> 'keys' ? substr(p_key, 2) limit 1;
    if d is not null and not (p ? 'paid' or p ? 'unpaid') then raise exception 'You can only say if your share came in' using errcode = '22023'; end if;
  else
    select x into d from jsonb_array_elements(pay_deals(tid, me, (select id from team_people where team_id = tid and agent_id = me limit 1), door_today() - 800)) x where x -> 'keys' ? p_key;
  end if;
  if d is null then raise exception 'That deal isn’t on your list now' using errcode = 'P0001'; end if;
  names := array(select case when share then 'o' else '' end || k from jsonb_array_elements_text(d -> 'keys') k); p_key := case when share then 'o' else '' end || (d ->> 'k');   -- always under the name it goes by now
  insert into pay_marks (agent_id, key) values (me, p_key) on conflict do nothing;
  if p ? 'product' then
    if not exists (select 1 from pay_rates where carrier = d ->> 'c' and product = p ->> 'product') then raise exception 'Pick a product from the list' using errcode = '22023'; end if;
    update pay_marks set product = p ->> 'product', updated_at = clock_timestamp() where agent_id = me and key = p_key;
  elsif p ? 'draft' then
    dr := pay_day(p ->> 'draft'); if dr is null or dr not between (d ->> 'sold')::date - 60 and (d ->> 'sold')::date + 130 then raise exception 'Check the draft day' using errcode = '22023'; end if;
    update pay_marks set draft_on = dr, updated_at = clock_timestamp() where agent_id = me and key = p_key;
  elsif p ? 'state' then
    if coalesce(p ->> 'state', '') not in ('declined', 'canceled', 'lapsed', 'fine', 'twice') then raise exception 'Pick what happened' using errcode = '22023'; end if;
    if p ->> 'state' = 'twice' then update pay_marks set twice = true, updated_at = clock_timestamp() where agent_id = me and key = p_key;
    elsif p ->> 'state' = 'fine' and exists (select 1 from pay_marks where agent_id = me and key = p_key and twice) then update pay_marks set twice = false, updated_at = clock_timestamp() where agent_id = me and key = p_key;   -- put back, as it stood
    else update pay_marks set state = p ->> 'state', state_on = door_today(), fine_of = case when p ->> 'state' = 'fine' then pay_item(d, null::pay_people, true, null, null) ->> 'state' end, updated_at = clock_timestamp() where agent_id = me and key = p_key; end if;
  elsif p ? 'paid' then
    begin am := round((p ->> 'paid')::numeric, 2); exception when others then am := null; end; o := coalesce(pay_day(p ->> 'on'), door_today());
    -- nothing landed is an answer too, when it all went to what they owe
    if am is null or am not between 0 and 1000000 or am = 0 and not exists (select 1 from pay_people where agent_id = me and owe > 0) and not exists (select 1 from pay_balances where agent_id = me and balance < 0) then raise exception 'Type how much it paid' using errcode = '22023'; end if;
    if o > door_today() or o < (d ->> 'sold')::date - 60 then raise exception 'Pick a day that already happened' using errcode = '22023'; end if;
    update pay_marks set paid = am, paid_on = o, paid_at = clock_timestamp(), updated_at = clock_timestamp() where agent_id = me and key = p_key;
  elsif p ? 'unpaid' then update pay_marks set paid = null, paid_on = null, paid_at = null where agent_id = me and key = any (names);   -- under every name, and nothing else they said gets newer
  else raise exception 'Nothing to save' using errcode = '22023'; end if;
  return pay_of(me, p_month);
end $$;
-- Yes to Eterna's real numbers, or no: no erases everything that came in, whatever is switched off by then.
create or replace function public.my_pay_real(p_yes boolean, p_month date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := case when p_yes is true then pay_me() else auth.uid() end;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_yes is true then
    if not exists (select 1 from pay_teams where team_id = pay_team_of(me) and real_on) then raise exception 'That isn’t open for your team yet' using errcode = 'P0001'; end if;
    insert into pay_people (agent_id, real_at) values (me, now()) on conflict (agent_id) do update set real_at = excluded.real_at, updated_at = now();
  else perform pay_forget(me); end if;
  return pay_of(me, p_month);
end $$;
-- Their yes first: a drop that's being saved holds that row, so this waits for it and then erases what it kept.
create or replace function public.pay_forget(p uuid) returns void language plpgsql security definer set search_path = public as $$
begin update pay_people set real_at = null, updated_at = now() where agent_id = p; delete from pay_slips where agent_id = p; delete from pay_balances where agent_id = p; end $$;
create or replace function public.pay_erase(p uuid) returns void language plpgsql security definer set search_path = public as $$
begin perform pay_forget(p); delete from pay_marks where agent_id = p; delete from pay_people where agent_id = p; end $$;
create or replace function public.my_pay_erase(p_month date default null) returns jsonb
language plpgsql security definer set search_path = public as $$ declare me uuid := auth.uid(); begin if me is null then raise exception 'Sign in first' using errcode = '42501'; end if; perform pay_erase(me); return pay_of(me, p_month); end $$;
create or replace function public.pay_account_gone() returns trigger language plpgsql security definer set search_path = public as $$
begin perform pay_erase(new.id); delete from pay_looks where agent_id = new.id; return null; end $$;
drop trigger if exists pay_account_gone on public.profiles;
create trigger pay_account_gone after update of deleted_at on public.profiles for each row when (old.deleted_at is null and new.deleted_at is not null) execute function public.pay_account_gone();
-- Off the team: Eterna's lines about them are erased and their yes is taken back. What they typed themselves stays theirs.
create or replace function public.pay_left_team() returns trigger language plpgsql security definer set search_path = public as $$
begin if tg_op = 'DELETE' or new.team_id is distinct from old.team_id or new.agent_id is distinct from old.agent_id then perform pay_forget(old.agent_id); end if; return null; end $$;
drop trigger if exists pay_left_team on public.agent_team_members;
create trigger pay_left_team after delete or update of team_id, agent_id on public.agent_team_members for each row execute function public.pay_left_team();

-- 6. Admins ------------------------------------------------------------------------------------------------------------------------
create or replace function public.pay_admin() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform door_admin_only();
  return jsonb_build_object('owner', coalesce(is_owner(), false),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('team', t.id, 'name', t.name, 'test', coalesce(t.is_test, false), 'on', coalesce(p.is_on, false), 'real', coalesce(p.real_on, false), 'key', case when p.key_hash is not null then jsonb_build_object('ends', p.key_ends, 'at', p.key_at) end, 'last', p.last_at, 'stopped', p.stopped,
        'set', (select count(*) from agent_team_members m join pay_people x on x.agent_id = m.agent_id where m.team_id = t.id and x.levels <> '[]'::jsonb),
        'yes', coalesce((select jsonb_agg(f.full_name order by f.full_name) from agent_team_members m join pay_people x on x.agent_id = m.agent_id and x.real_at is not null join profiles f on f.id = m.agent_id where m.team_id = t.id), '[]'::jsonb),
        'members', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.full_name) order by f.full_name) from agent_team_members m join profiles f on f.id = m.agent_id and f.deleted_at is null and coalesce(f.is_active, true) and f.role::text = 'agent' where m.team_id = t.id), '[]'::jsonb),
        'runs', coalesce((select jsonb_agg(jsonb_build_object('at', r.at, 'people', r.people, 'rows', r.rows, 'fresh', r.fresh, 'left_out', r.left_out) order by r.at desc) from (select * from pay_runs where team_id = t.id order by at desc limit 6) r), '[]'::jsonb)) order by coalesce(t.is_test, false), t.created_at)
      from agent_teams t left join pay_teams p on p.team_id = t.id where t.kind = 'house' and t.active), '[]'::jsonb),
    'fit', coalesce((select jsonb_agg(jsonb_build_object('carrier', c.name, 'ok', coalesce(f.ok, false), 'n', coalesce(f.n, 0), 'close', f.close, 'most', f.most, 'need', c.need, 'note', c.note, 'products', to_jsonb(f.products), 'rates', (select count(distinct product) from pay_rates r where r.carrier = c.name)) order by coalesce(f.ok, false) desc, f.n desc nulls last, c.name) from pay_carriers c left join pay_fit f on f.carrier = c.name), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(jsonb_build_object('carrier', r.carrier, 'product', r.product, 'kind', r.kind, 'val', r.val, 'from', r.from_day, 'source', r.source) order by r.kind, r.carrier <> '*', r.carrier, r.product nulls first, r.from_day) from pay_rules r), '[]'::jsonb),
    'grids', coalesce((select jsonb_agg(jsonb_build_object('from', g.from_day, 'source', g.source, 'products', g.n) order by g.from_day desc, g.source) from (select from_day, source, count(distinct carrier || product) n from pay_rates group by 1, 2) g), '[]'::jsonb));
end $$;
create or replace function public.pay_row(p_team uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform door_admin_only();
  if not exists (select 1 from agent_teams where id = p_team and kind = 'house') then raise exception 'Not a team that has Eterna' using errcode = 'P0001'; end if;
  insert into pay_teams (team_id, updated_by) values (p_team, auth.uid()) on conflict (team_id) do update set updated_by = auth.uid(), updated_at = now();
end $$;
create or replace function public.pay_owner_only() returns void language plpgsql stable security definer set search_path = public as $$
begin if not coalesce(is_owner(), false) then raise exception 'Only the owner can do that' using errcode = '42501'; end if; end $$;
create or replace function public.pay_set(p_team uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = public as $$
begin perform pay_row(p_team); update pay_teams set is_on = p_on is true where team_id = p_team; return pay_admin(); end $$;
-- Off stops the bot, takes back the key and everyone's yes, and erases every line that came in for this team. Eterna still has them.
create or replace function public.pay_real_set(p_team uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform pay_row(p_team); perform pay_owner_only();
  update pay_teams set real_on = p_on is true, stopped = null, key_hash = case when p_on is true then key_hash end, key_ends = case when p_on is true then key_ends end, key_at = case when p_on is true then key_at end where team_id = p_team;
  if p_on is not true then
    perform pay_forget(m.agent_id) from agent_team_members m where m.team_id = p_team;
  end if;
  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values) values (auth.uid(), (select full_name from profiles where id = auth.uid()), 'pay_real_set', case when p_on is true then 'pay_real_on' else 'pay_real_off' end, 'pay_teams', p_team::text, '{}'::jsonb);
  return pay_admin();
end $$;
create or replace function public.pay_key_new(p_team uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare raw text := 'epay_' || encode(extensions.gen_random_bytes(32), 'hex');
begin
  perform pay_row(p_team); perform pay_owner_only();
  if not (select real_on from pay_teams where team_id = p_team) then raise exception 'Turn on the real numbers first' using errcode = 'P0001'; end if;
  update pay_teams set key_hash = door_hash(raw), key_ends = right(raw, 4), key_at = now(), key_by = auth.uid() where team_id = p_team; return jsonb_build_object('key', raw);
end $$;
-- An admin looks at somebody's page: why, first. It's written down here and in the audit log, and the agent sees it on their own page.
create or replace function public.pay_look(p_agent uuid, p_why text, p_month date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w text := left(btrim(regexp_replace(coalesce(p_why, ''), '\s+', ' ', 'g')), 200); nm text; r jsonb;
begin
  perform door_admin_only();
  if char_length(w) < 4 or w !~ '[[:alpha:]]{2}' then raise exception 'Say why you’re opening it. They’ll see it' using errcode = '22023'; end if;
  if pay_team_of(p_agent) is null then raise exception 'They don’t have the Pay page' using errcode = 'P0001'; end if;
  select full_name into nm from profiles where id = auth.uid();
  -- another month of the same look isn't a new one
  if not exists (select 1 from pay_looks where agent_id = p_agent and by_id = auth.uid() and why = w and at > now() - interval '30 minutes') then
    insert into pay_looks (agent_id, by_id, by_name, why) values (p_agent, auth.uid(), nm, w);
    insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values) values (auth.uid(), nm, 'pay_look', 'pay_looked', 'pay_people', p_agent::text, jsonb_build_object('why', w));
  end if;
  r := pay_of(p_agent, p_month);
  return r || jsonb_build_object('look', (select full_name from profiles where id = p_agent));
end $$;

-- 7. Eterna's real numbers: the eterna-pay function only, after it checked the key -----------------------------------------------------
-- Who it may bring: people on this team who said yes, so everyone else's rows are dropped unread.
create or replace function public.pay_open(p_hash text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('team', t.team_id, 'on', t.is_on and t.real_on and coalesce(a.active, true), 'day', door_today(),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', m.agent_id, 'name', coalesce(q.name, f.full_name), 'aliases', to_jsonb(coalesce(q.aliases, '{}') || f.full_name), 'npn', coalesce(q.npn, f.npn)))
        from agent_team_members m join pay_people x on x.agent_id = m.agent_id and x.real_at is not null join profiles f on f.id = m.agent_id left join team_people q on q.team_id = m.team_id and q.agent_id = m.agent_id where m.team_id = t.team_id and pay_team_of(m.agent_id) = t.team_id), '[]'::jsonb))
    from pay_teams t join agent_teams a on a.id = t.team_id where t.key_hash = p_hash and p_hash ~ '^[0-9a-f]{64}$' $$;
-- p: { slips: [{ agent, same, day, kind, entry, num, car, prod, ap, gross, paid, reserve }], balances: [{ agent, balance, reserve, debt }], got, left_out }
create or replace function public.pay_take(p_team uuid, p_run text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t pay_teams; rid uuid; x jsonb; n int := 0; k int; ppl uuid[] := '{}'; seen uuid[] := '{}'; y record;
begin
  select * into t from pay_teams where team_id = p_team for update;
  if t.team_id is null or not (t.is_on and t.real_on) then raise exception 'off' using errcode = 'P0001'; end if;
  insert into pay_runs (team_id, run, rows, left_out) values (p_team, p_run, coalesce((p ->> 'got')::int, 0), coalesce((p ->> 'left_out')::int, 0)) on conflict do nothing returning id into rid;
  if rid is null then return jsonb_build_object('ok', true, 'result', 'already had this run, nothing changed'); end if;
  -- asked again here: a yes can be taken back while the bot is reading. The rows are held until this is saved, so a no waits, then erases it
  for y in select z.agent_id from pay_people z where z.real_at is not null and pay_team_of(z.agent_id) = p_team order by z.agent_id for update loop ppl := ppl || y.agent_id; end loop;
  for x in select * from jsonb_array_elements(coalesce(p -> 'slips', '[]'::jsonb)) limit 3000 loop
    if not (x ->> 'agent')::uuid = any (ppl) or pay_day(x ->> 'day') is null or door_num(x, 'paid', -1000000, 1000000) is null then continue; end if;
    insert into pay_slips (agent_id, same, day, kind, entry, num, carrier, product, ap, gross, paid, reserve, run_id)
    values ((x ->> 'agent')::uuid, left(x ->> 'same', 80), pay_day(x ->> 'day'), x ->> 'kind', x ->> 'entry', case when x ->> 'kind' = 'own' then left(x ->> 'num', 30) end, left(x ->> 'car', 60), case when x ->> 'kind' = 'own' then left(x ->> 'prod', 160) end, case when x ->> 'kind' = 'own' then door_num(x, 'ap', 0, 1000000) end,
            case when x ->> 'kind' = 'own' then door_num(x, 'gross', -1000000, 1000000) end, (x ->> 'paid')::numeric, door_num(x, 'reserve', -1000000, 1000000), rid) on conflict (agent_id, same) do nothing;
    get diagnostics k = row_count; n := n + k; seen := seen || (x ->> 'agent')::uuid;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p -> 'balances', '[]'::jsonb)) limit 500 loop
    if not (x ->> 'agent')::uuid = any (ppl) then continue; end if;
    insert into pay_balances (agent_id, balance, reserve, debt) values ((x ->> 'agent')::uuid, door_num(x, 'balance', -1000000, 1000000), door_num(x, 'reserve', -1000000, 1000000), door_num(x, 'debt', -1000000, 1000000))
      on conflict (agent_id) do update set balance = excluded.balance, reserve = excluded.reserve, debt = excluded.debt, at = now();
    seen := seen || (x ->> 'agent')::uuid;
  end loop;
  -- somebody who left every team that has this keeps nothing here
  delete from pay_slips s where not exists (select 1 from agent_team_members m join pay_teams z on z.team_id = m.team_id and z.real_on where m.agent_id = s.agent_id);
  delete from pay_balances s where not exists (select 1 from agent_team_members m join pay_teams z on z.team_id = m.team_id and z.real_on where m.agent_id = s.agent_id);
  update pay_runs set fresh = n, people = (select count(distinct u) from unnest(seen) u) where id = rid; update pay_teams set last_at = now(), stopped = null where team_id = p_team;
  delete from pay_runs where team_id = p_team and at < now() - interval '60 days';
  return jsonb_build_object('ok', true, 'result', 'saved', 'new', n);
end $$;
create or replace function public.pay_stop(p_team uuid, p_why text) returns jsonb language plpgsql security definer set search_path = public as $$
declare w text := case p_why when 'signed_out' then 'Eterna signed the bot out. Open Grok and sign it in again.' when 'page_changed' then 'An Eterna page looks different, so the bot stopped.' else 'The Eterna bot stopped and couldn’t finish.' end; was text;
begin
  select stopped into was from pay_teams where team_id = p_team for update; update pay_teams set stopped = w where team_id = p_team;
  if was is null then perform door_tell(p_team, 'Eterna pay updates stopped', w, 'eterna_pay_stop:' || p_team || ':' || extract(epoch from now())::bigint); end if;
  return jsonb_build_object('ok', true, 'result', 'told an admin. Stop here and don’t try to sign in again');
end $$;

-- 8. Who may call what. Nothing else in here can be called by anyone, the service role included ------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(pay_|my_pay$|my_pay_)' loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    if f.proname in ('my_pay', 'my_pay_products', 'my_pay_set', 'my_pay_mark', 'my_pay_real', 'my_pay_erase', 'pay_admin', 'pay_set', 'pay_real_set', 'pay_key_new', 'pay_look') then execute format('grant execute on function %s to authenticated', f.sig);
    elsif f.proname in ('pay_open', 'pay_take', 'pay_stop') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;

-- 9. On for the test team only. Real numbers stay off there too --------------------------------------------------------------------------
insert into public.pay_teams (team_id, is_on) select id, true from public.agent_teams where is_test and kind = 'house' and active on conflict (team_id) do nothing;
