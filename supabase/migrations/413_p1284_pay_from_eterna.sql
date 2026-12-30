-- P1284. Pay fills itself from what Eterna already has: the whole comp grid, each agent's comp level, the product on a policy, and what Eterna paid.
-- Add-only. Undo: supabase/undo/413_undo.sql
--
-- What stays true: only pay_* functions name a pay table, nobody has rights on one, and nothing here is ever on the Agents page, in Retention, in
-- Discord, in an alert, in a log or in door_runs. The door hands levels and products over next to its rows; they wait in pay_held, never in the run.
-- No rate, no limit and no product name is in this file: the repo is public. They go straight into the database.

-- 1. Room for it ---------------------------------------------------------------------------------------------------------------------------------
alter table public.pay_people add column if not exists eterna jsonb;             -- what Eterna shows: { name, level, program, since, on }
alter table public.pay_people add column if not exists eterna_no integer;        -- the level they said no to
alter table public.pay_people add column if not exists real_off timestamptz;     -- they turned Eterna's payments off. An empty real_at isn't enough: it's also empty before the first read
alter table public.pay_people add column if not exists read_on date;             -- the last day their payments were read
alter table public.pay_people drop constraint if exists pay_people_eterna_check;
alter table public.pay_people add constraint pay_people_eterna_check check (eterna is null or jsonb_typeof(eterna) = 'object');
alter table public.pay_carriers add column if not exists self boolean not null default false;   -- pays the agent itself, so it never comes through Eterna
alter table public.pay_fit add column if not exists fails text;                   -- under 90% on enough real payments: Eterna paid less, or more, than its own grid
alter table public.pay_fit drop constraint if exists pay_fit_fails_check;
alter table public.pay_fit add constraint pay_fit_fails_check check (fails in ('less', 'more'));
alter table public.pay_teams add column if not exists real_seen timestamptz;     -- the first payments were looked at by a person. Before that nobody sees one
alter table public.pay_slips add column if not exists rate numeric;               -- Eterna's own "Product %" on that line, own lines only
alter table public.pay_slips add column if not exists split numeric;              -- shared with another agent: their part, in percent
alter table public.pay_slips drop constraint if exists pay_slips_rate_check;
alter table public.pay_slips add constraint pay_slips_rate_check check (rate between 0 and 300 and split between 0 and 100);
alter table public.pay_rules drop constraint if exists pay_rules_kind_check;
alter table public.pay_rules add constraint pay_rules_kind_check check (kind in ('advance', 'reserve', 'lag', 'bank', 'override', 'limit'));   -- limit: the most that's paid up front on one policy, in dollars
alter table public.pay_rules drop constraint if exists pay_rules_val_check;
alter table public.pay_rules add constraint pay_rules_val_check check (val >= 0 and (val <= 1000 or kind = 'limit' and val <= 1000000));
create index if not exists pay_rates_product on public.pay_rates (product);

-- What a run of the bot brought for Pay, until that run is saved, and what stood before until the next one. One row a run.
create table if not exists public.pay_held (
  run_id   uuid primary key references public.door_runs(id) on delete cascade,
  team_id  uuid not null references public.agent_teams(id) on delete cascade,
  levels   jsonb not null default '[]', products jsonb not null default '[]', own jsonb not null default '[]', was jsonb not null default '[]',
  at       timestamptz not null default now());
-- The product on a policy the bot read. Next to the policy, never on it: whole rows of save_policies are copied and shown to others.
create table if not exists public.pay_products (
  item_id  uuid primary key references public.save_policies(id) on delete cascade,
  agent_id uuid not null references public.profiles(id) on delete cascade,
  product  text not null check (char_length(product) <= 160),
  at       timestamptz not null default now());
create index if not exists pay_products_agent on public.pay_products (agent_id);
-- Policies of somebody who has Pay and no row on the Agents page: the owner, or a Team Leader.
create table if not exists public.pay_policies (
  id uuid primary key default gen_random_uuid(), agent_id uuid not null references public.profiles(id) on delete cascade, team_id uuid not null references public.agent_teams(id) on delete cascade,
  key text not null check (char_length(key) <= 200), num text check (char_length(num) <= 30), first text check (char_length(first) <= 30), last1 text check (char_length(last1) <= 2),
  carrier text not null check (char_length(carrier) <= 60), product text check (char_length(product) <= 160), ap numeric check (ap between 0 and 1000000), draft_on date, sold_on date,
  word text check (char_length(word) <= 40), cls text not null, cls_on date, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (agent_id, key));
-- Eterna's name for a product on one page, and the grid's name for the same thing.
create table if not exists public.pay_names (
  carrier text not null check (char_length(carrier) <= 60), said text not null check (char_length(said) between 2 and 160), product text not null check (char_length(product) <= 160), primary key (carrier, said));
do $do$ declare t text; begin
  foreach t in array array['pay_held', 'pay_products', 'pay_policies', 'pay_names'] loop
    execute format('alter table public.%I enable row level security', t); execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
  end loop; end $do$;

-- 2. Small pieces --------------------------------------------------------------------------------------------------------------------------------
-- The owner, once he said he writes business himself. The only admin who has a Pay page, and only his own.
create or replace function public.pay_is_owner(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles f where f.id = p and f.is_owner and f.role::text = 'admin' and f.also_writes_business and coalesce(f.is_active, true) and f.deleted_at is null) $$;
create or replace function public.pay_team_of(p uuid) returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (select t.team_id from pay_teams t join agent_team_members m on m.team_id = t.team_id join agent_teams a on a.id = t.team_id and coalesce(a.active, true) join profiles p2 on p2.id = m.agent_id
      where m.agent_id = p and t.is_on and p2.role::text = 'agent' and coalesce(p2.is_active, true) and p2.deleted_at is null limit 1),
    (select t.team_id from pay_teams t where t.is_on and pay_is_owner(p) and t.team_id = agent_team_ours())) $$;
-- Everybody here who has Pay: their account, their row on the Agents page if they have one, and what Eterna calls them.
create or replace function public.pay_who(p_team uuid) returns table (id uuid, name text, npn text, person uuid, owner boolean, eterna text, real_off timestamptz, real_at timestamptz, read_on date)
language sql stable security definer set search_path = public as $$
  with w as (select m.agent_id, false own from agent_team_members m where m.team_id = p_team and pay_team_of(m.agent_id) = p_team
             union select f.id, true from profiles f where f.is_owner and pay_is_owner(f.id) and pay_team_of(f.id) = p_team)
  select f.id, btrim(f.full_name), coalesce(nullif(btrim(f.npn), ''), x.eterna ->> 'npn'), (select q.id from team_people q where q.team_id = p_team and q.agent_id = f.id and not w.own order by q.out is not null, q.created_at limit 1), w.own, x.eterna ->> 'name', x.real_off, x.real_at, x.read_on
    from w join profiles f on f.id = w.agent_id left join pay_people x on x.agent_id = f.id $$;
-- For the bot's door: accounts a row in Eterna can only belong to by license number or whole name, because they have no row on the Agents page.
create or replace function public.pay_door(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from pay_teams t where t.team_id = p_team and t.is_on) then
    jsonb_build_object('people', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'npn', w.npn, 'owner', w.owner)) from pay_who(p_team) w where w.person is null and coalesce(w.name, '') <> ''), '[]'::jsonb)) end $$;
-- What the bot's instructions have to say about Pay for a team: is the page on, and may payments come in.
create or replace function public.pay_bot(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', coalesce((select t.is_on from pay_teams t where t.team_id = p_team), false), 'real', coalesce((select t.is_on and t.real_on from pay_teams t where t.team_id = p_team), false)) $$;
-- Two ways to write one name: spaces, dashes, brackets and capitals don't count.
create or replace function public.pay_flat(p text) returns text language sql immutable set search_path = public as $$
  select btrim(regexp_replace(lower(coalesce(p, '')), '[^[:alnum:]]+', ' ', 'g')) $$;
-- Which product of the grid it is. What they picked, then the whole name (theirs, then Eterna's), then a name that means the same, then the ones that
-- start with it: one = that one, more = only those to pick from.
create or replace function public.pay_match(p_car text, p_mark text, p_deal text, p_eterna text, p_sold date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r text; n text; l text[]; pick text[];
begin
  if p_car is null then return '{}'; end if;
  foreach n in array array[p_mark, p_deal, p_eterna] loop
    if r is null and coalesce(n, '') <> '' then select x.product into r from pay_rates x where x.carrier = p_car and x.product = n limit 1; end if;
  end loop;
  if r is null and pay_flat(p_deal) || pay_flat(p_eterna) <> '' then
    foreach n in array array[pay_flat(p_deal), pay_flat(p_eterna)] loop
      if r is null and n <> '' then select g.product into r from (select distinct x.product from pay_rates x where x.carrier = p_car) g where pay_flat(g.product) = n order by 1 limit 1; end if;
    end loop;
    if r is null then select k.product into r from pay_names k where k.carrier = p_car and k.said in (pay_flat(p_eterna), pay_flat(p_deal)) and exists (select 1 from pay_rates x where x.carrier = p_car and x.product = k.product) order by k.said = pay_flat(p_eterna) desc limit 1; end if;
    if r is null then
      foreach n in array array[pay_flat(p_eterna), pay_flat(p_deal)] loop
        continue when char_length(n) < 3 or pick is not null;
        l := array(select g.product from (select distinct x.product from pay_rates x where x.carrier = p_car and coalesce(x.gone, 'infinity'::date) > coalesce(p_sold, door_today())) g where starts_with(pay_flat(g.product), n) order by 1);
        if cardinality(l) = 1 then r := l[1]; pick := '{}'; elsif cardinality(l) > 1 then pick := l; end if;
      end loop;
    end if;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('product', r, 'choices', case when r is null and cardinality(pick) > 1 then to_jsonb(pick) end));
end $$;
-- A product name from the grid can say something about somebody's health, so a team's list of sales keeps the everyday word for it.
create or replace function public.pay_plain(p_product text) returns text language sql stable security definer set search_path = public as $$
  select case when r.product is null then left(nullif(btrim(p_product), ''), 60) else case r.type when 'TL' then 'Term life' when 'TLE' then 'Term life' when 'WL' then 'Whole life' when 'CWL' then 'Whole life' when 'FE' then 'Final expense' when 'FEWL' then 'Final expense' when 'IUL' then 'IUL' end end
    from (select 1) o left join lateral (select x.product, x.type from pay_rates x where x.product = p_product order by x.type nulls last limit 1) r on true $$;

-- 3. The math -------------------------------------------------------------------------------------------------------------------------------------
-- AP x comp x what comes up front, never more than the limit, less what's held. top = it was over the limit.
create or replace function public.pay_guess(p_car text, p_prod text, p_level integer, p_ap numeric, p_how text, p_sold date, p_pay date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pct numeric := pay_rate(p_car, p_prod, p_level, p_sold); adv numeric := case when p_how = 'monthly' then 100.0 / 12 else pay_rule(p_car, p_prod, 'advance', p_sold) end;
        held numeric := coalesce(pay_rule(p_car, p_prod, 'reserve', coalesce(p_pay, p_sold)), 0); lim numeric := case when p_how is distinct from 'monthly' then pay_rule(p_car, p_prod, 'limit', p_sold) end; g numeric; h numeric; over_ boolean := false;
begin
  if pct is null or adv is null or coalesce(p_ap, 0) <= 0 then return null; end if;
  g := round(p_ap * pct / 100 * adv / 100, 2); if g > lim then g := lim; over_ := true; end if; h := round(g * held / 100, 2);
  return jsonb_build_object('pct', pct, 'adv', round(adv, 2), 'hold_pct', held, 'gross', g, 'hold', h, 'net', g - h) || case when over_ then '{"top": true}'::jsonb else '{}'::jsonb end;
end $$;
-- What Eterna really paid, next to our math, for the check. Read where it is, never copied, so Off takes it out of here too. Each payment once.
-- A line from years ago was at the level they had then. Eterna's own percent on it says if that's today's; without it only days we knew the level count.
create or replace function public.pay_fit_slips() returns table (carrier text, product text, ap numeric, gross numeric, est numeric) language sql stable security definer set search_path = public as $$
  with who as materialized (select p.agent_id, p.levels from pay_people p where p.real_off is null and p.real_at is not null and p.levels <> '[]'::jsonb
         and exists (select 1 from pay_teams t join agent_teams a on a.id = t.team_id and not coalesce(a.is_test, false) where t.team_id = pay_team_of(p.agent_id) and t.real_on and t.real_seen is not null)),
  raw as materialized (select z.day, z.entry, z.carrier, z.product, z.ap, z.gross, z.rate, w.levels from pay_slips z join who w on w.agent_id = z.agent_id
         where z.kind = 'own' and z.entry in ('advance', 'monthly') and z.product is not null and z.ap > 0 and z.gross > 0 and coalesce(z.split, 100) = 100),
  cars as materialized (select c.said, k.name from (select distinct r.carrier said from raw r) c join pay_carriers k on k.name = pay_car(c.said) and not k.self),
  prods as materialized (select d.car, d.said, pay_match(d.car, null, null, d.said, '2000-01-01') ->> 'product' prod from (select distinct c.name car, r.product said from raw r join cars c on c.said = r.carrier) d),
  s as materialized (select r.day, r.entry, r.ap, r.gross, r.rate, p.car, p.prod, pay_level_on(r.levels, r.day) lv from raw r join cars c on c.said = r.carrier join prods p on p.car = c.name and p.said = r.product and p.prod is not null),
  q as materialized (select s.*, (s.lv ->> 'level')::int lvl, pay_rate(s.car, s.prod, (s.lv ->> 'level')::int, s.day) pct,
               coalesce(coalesce((s.lv ->> 'seen')::date, nullif((s.lv ->> 'from')::date, '2000-01-01'::date)) <= s.day and (s.lv ->> 'from')::date <= s.day, false) knew from s)
  select q.car, q.prod, q.ap, q.gross, (pay_guess(q.car, q.prod, q.lvl, q.ap, q.entry, q.day, q.day) ->> 'gross')::numeric from q
   where not exists (select 1 from pay_proof o where o.kind = 'own' and o.day = q.day and o.carrier = q.car and abs(o.ap - q.ap) < 0.01 and abs(o.gross - q.gross) < 0.01)
     and (q.knew or coalesce(abs(q.rate - q.pct) < 0.01, false)
          or q.rate is not null and not exists (select 1 from pay_rates r where r.carrier = q.car and r.product = q.prod and abs(r.pct - q.rate) < 0.01)) $$;
create or replace function public.pay_fit_run() returns void language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('pay_fit'));
  delete from pay_fit where true;
  insert into pay_fit (carrier, n, close, ok, fails, most, products)
  with e as (
    select case when p.kind = 'override' then 'Overrides' else p.carrier end grp, p.product, p.ap, p.gross,
           case when p.kind = 'override' then round(p.ap * pay_rule('*', p.program, 'override', p.day) / 100, 2) else (pay_guess(p.carrier, p.product, p.level, p.ap, p.entry, p.day, p.day) ->> 'gross')::numeric end est
      from pay_proof p where p.counts and p.gross > 0 and p.entry <> 'chargeback'
    union all select z.carrier, z.product, z.ap, z.gross, z.est from pay_fit_slips() z),
  c as (select e.*, case when e.est is null then 0 else greatest(0, 1 - abs(e.est - e.gross) / e.gross) end hit from e),
  s as (select c.grp, count(*)::int n, avg(c.hit) hit, max(c.ap) filter (where c.hit >= 0.98) most, coalesce(array_agg(distinct c.product) filter (where c.hit >= 0.98 and c.product is not null), '{}') products,
               coalesce(sum(c.gross) filter (where c.est is not null) > sum(c.est), false) more, coalesce((select k.need from pay_carriers k where k.name = c.grp), 3) need from c group by c.grp)
  select s.grp, s.n, round(100 * s.hit, 1), s.n >= s.need and s.hit >= 0.95, case when s.n >= s.need and s.hit < 0.90 then case when s.more then 'more' else 'less' end end, s.most, s.products from s;
end $$;

-- 4. One deal, as Pay shows it --------------------------------------------------------------------------------------------------------------------
-- est: what it should pay. grid = straight from Eterna's comp grid, no real payment checked yet. top = over the limit, so this is the most.
-- self: a carrier that pays the agent itself. The year's amount, no reserve, no day, and never in a day or a total.
create or replace function public.pay_item(x jsonb, me pay_people, p_mine boolean, p_who text, p_gen integer) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m pay_marks; car text := x ->> 'c'; prod text; draft date; sold date := (x ->> 'sold')::date; ap numeric := (x ->> 'ap')::numeric; cls text := x ->> 'cls'; word text := x ->> 'word'; st text; st_on date; lv jsonb; g jsonb; f pay_fit; why text; slip date; pay date; pol policies; bad record; pg text; pct numeric; held numeric; twice boolean := false;
        self_ boolean := p_mine and exists (select 1 from pay_carriers k where k.name = x ->> 'c' and k.self); own_ jsonb; mt jsonb;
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
  if p_mine then mt := pay_match(car, m.product, x ->> 'prod', x ->> 'eprod', sold); prod := mt ->> 'product'; end if;
  draft := coalesce(m.draft_on, pay_day(x ->> 'draft'));
  -- how it stands: whoever spoke last, them or Eterna. "It's back on" only takes back the word it was tapped against, never a later one
  st := case when cls = 'lapsed' and word ~* '^\W*eff\W*rcb' then 'back' when cls = 'lapsed' and word ~* 'cancel|withdraw|not taken' then 'canceled' when cls in ('declined', 'lapsed', 'canceled') then cls when cls = 'missed' then 'risk' when cls = 'ok' then 'ok' else 'pending' end;
  st_on := case when cls is not null then pay_day(x ->> 'on') end;
  if m.state is not null and (st_on is null or m.state_on >= st_on) then
    if m.state <> 'fine' then st := m.state; st_on := m.state_on; elsif st not in ('ok', 'pending') and st = m.fine_of then st := 'pending'; st_on := m.state_on; end if;
  end if;
  if not self_ then slip := pay_workday(draft, coalesce(pay_rule(car, prod, 'lag', sold), 0)::int); pay := pay_workday(slip, coalesce(pay_rule(car, prod, 'bank', sold), 0)::int); end if;
  lv := pay_level_on(me.levels, sold); pg := lv ->> 'program';
  if p_mine then
    select * into f from pay_fit where carrier = car;
    why := case when car is null then 'nocar' when coalesce(ap, 0) <= 0 then 'ap' when not exists (select 1 from pay_rates r where r.carrier = car) then 'carrier' when not self_ and f.fails is not null then f.fails when lv is null then 'level' when prod is null then 'product' end;
    if why is null and self_ then
      pct := pay_rate(car, prod, (lv ->> 'level')::int, sold); if pct is null then why := 'rate'; else own_ := jsonb_build_object('year', round(ap * pct / 100, 2), 'pct', pct, 'level', (lv ->> 'level')::int); end if;
    elsif why is null then
      g := pay_guess(car, prod, (lv ->> 'level')::int, ap, me.how, sold, pay);
      if g is null then why := 'rate'; else g := g || jsonb_strip_nulls(jsonb_build_object('level', (lv ->> 'level')::int, 'how', me.how, 'checked', coalesce(prod = any (f.products), false), 'grid', case when not coalesce(f.ok, false) then true end)); end if;
    end if;
  else
    select * into f from pay_fit where carrier = 'Overrides'; pct := pay_rule('*', pg || case when p_gen > 1 then ' ' || p_gen else '' end, 'override', sold);
    if ap is null then why := 'ap'; elsif lv is null then why := 'level'; elsif pct is null or not coalesce(f.ok, false) then why := 'override'; else
      held := coalesce(pay_rule(car, null, 'reserve', coalesce(pay, sold)), 0); g := jsonb_build_object('pct', pct, 'of', 'ap', 'hold_pct', held, 'gross', round(ap * pct / 100, 2)); g := g || jsonb_build_object('hold', round((g ->> 'gross')::numeric * held / 100, 2)); g := g || jsonb_build_object('net', (g ->> 'gross')::numeric - (g ->> 'hold')::numeric); end if;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('key', case when p_mine then x ->> 'k' else 'o' || (x ->> 'k') end, 'kind', case when p_mine then 'own' else 'override' end, 'who', p_who,
    'first', case when p_mine then coalesce(x ->> 'first', nullif(split_part(btrim(x ->> 'nm'), ' ', 1), '')) end, 'last1', case when p_mine then coalesce(x ->> 'last1', nullif(upper(left(split_part(btrim(x ->> 'nm'), ' ', array_length(string_to_array(btrim(x ->> 'nm'), ' '), 1)), 1)), '')) end,
    'carrier', car, 'product', prod, 'choices', mt -> 'choices', 'said', case when p_mine and prod is null then coalesce(nullif(x ->> 'eprod', ''), nullif(x ->> 'prod', '')) end, 'said_by', case when p_mine and prod is null and nullif(x ->> 'eprod', '') is not null then 'eterna' end,
    'ap', ap, 'sold', sold, 'draft', draft, 'slip', slip, 'pay', pay, 'state', case when twice then 'twice' else st end, 'on', st_on, 'word', word, 'eterna', case when x ->> 'src' = 'eterna' then true end,
    'est', g, 'self', own_, 'no', why, 'num', case when p_mine then x ->> 'num' end, 'paid', case when m.paid_on is not null then jsonb_build_object('on', m.paid_on, 'amt', m.paid, 'at', m.paid_at) end));
end $$;
-- Their row on the Agents page. The owner is never in that list, whatever is in it.
create or replace function public.pay_person(p_team uuid, p_agent uuid) returns uuid language sql stable security definer set search_path = public as $$
  select q.id from team_people q where q.team_id = p_team and q.agent_id = p_agent and not pay_is_owner(p_agent) order by q.created_at limit 1 $$;

-- 5. Their deals: the product Eterna has on a policy, and the policies of somebody without a row on the Agents page --------------------------------
do $do$
declare d text; was text; r record;
begin
  d := replace(pg_get_functiondef('public.pay_deals(uuid, uuid, uuid, date)'::regprocedure), chr(13), '');
  for r in select * from (values
    (1, $a$'cls', nullif(x.cls, 'unknown'), 'word', x.word, 'on', x.cls_on)), '[]') into s
    from save_policies x join save_teams t on t.team_id = x.team_id and t.is_on join team_people q on q.id = x.person_id$a$,
        $b$'cls', nullif(x.cls, 'unknown'), 'word', x.word, 'on', x.cls_on, 'eprod', (select y.product from pay_products y where y.item_id = x.id and y.agent_id = p_agent))), '[]') into s
    from save_policies x join save_teams t on t.team_id = x.team_id and t.is_on join team_people q on q.id = x.person_id$b$),
    (2, $a$  -- portal and WhatsApp, oldest first$a$,
        $b$  -- P1284: no row on the Agents page (the owner, or a leader), so the bot's policies for them are kept on Pay alone
  if p_agent is not null and exists (select 1 from pay_policies y where y.agent_id = p_agent) then
    s := s || (select coalesce(jsonb_agg(jsonb_build_object('k', 's:' || y.id, 'at', coalesce(y.sold_on, save_day(y.created_at)), 'ap', y.ap, 'car', y.carrier, 'c', pay_car(y.carrier), 'first', y.first, 'last1', y.last1, 'draft', y.draft_on, 'num', y.num, 'nn', payment_norm_policy(y.num), 'pol', null,
             'cls', nullif(y.cls, 'unknown'), 'word', y.word, 'on', y.cls_on, 'eprod', y.product)), '[]') from pay_policies y join save_teams t on t.team_id = y.team_id and t.is_on where y.agent_id = p_agent and y.team_id = p_team and coalesce(y.sold_on, save_day(y.created_at)) >= p_since
              and not exists (select 1 from save_policies z where z.team_id = y.team_id and z.person_id = p_person and z.key = y.key));
  end if;
  -- portal and WhatsApp, oldest first$b$),
    (3, $a$'word', b ->> 'word', 'on', b ->> 'on', 'src', 'eterna') end z$a$, $b$'word', b ->> 'word', 'on', b ->> 'on', 'eprod', b ->> 'eprod', 'src', 'eterna') end z$b$)) v(i, a, b) order by i loop
    continue when position(r.b in d) > 0;   -- it's in already: running this file twice changes nothing
    was := d; d := replace(d, r.a, r.b); if d = was then raise exception 'pay_deals moved (%)', r.i; end if;
  end loop;
  execute d;
end $do$;

-- 6. The page -------------------------------------------------------------------------------------------------------------------------------------
create or replace function public.pay_of(p_agent uuid, p_month date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tid uuid := pay_team_of(p_agent); me pay_people; t pay_teams; m0 date := date_trunc('month', coalesce(p_month, door_today()))::date; m1 date := (date_trunc('month', coalesce(p_month, door_today())) + interval '1 month')::date; now_ date := door_today(); late date := door_today() - 5; lead boolean; person uuid;
        acc jsonb[] := '{}'; items jsonb; paid jsonb := '[]'; i jsonb; x jsonb; q record; z record; used text[] := '{}'; left_ numeric; owes numeric; owe_day date; take numeric; bal pay_balances; real boolean; how_ text; own_ boolean := pay_is_owner(p_agent); cur jsonb;
begin
  if tid is null then return null; end if;
  select * into t from pay_teams where team_id = tid; select * into me from pay_people where agent_id = p_agent; me.agent_id := p_agent; me.levels := coalesce(me.levels, '[]'); me.how := coalesce(me.how, 'advance'); me.over := coalesce(me.over, '{}');
  -- the owner's overrides are only what Eterna really paid him: never an estimate for a teammate
  lead := not own_ and exists (select 1 from team_leaders(tid) l where l = p_agent); owe_day := (me.owe_at at time zone 'America/Chicago')::date; cur := pay_level_on(me.levels, now_);
  -- Eterna's own lines: on for the team, looked at once (the owner sees his own before that), not turned off by them, and their whole page came in
  real := coalesce(t.real_on and (t.real_seen is not null or own_) and me.real_off is null and me.real_at is not null, false);
  person := pay_person(tid, p_agent);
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
  -- what really came in: Eterna's own lines, else what they tapped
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
    if i ->> 'state' = 'twice' then acc := array_append(acc, i - array['paid', 'num', 'est', 'self', 'no']); continue; end if;
    how_ := case when (i ->> 'key') = any (used) then 'paid' when i ->> 'state' in ('declined', 'canceled', 'lapsed', 'back') then 'out' when i ? 'self' then 'self' when not i ? 'pay' or not i ? 'est' then 'unsure' when (i ->> 'pay')::date < late then 'late' else 'expected' end;
    i := i - array['paid', 'num'] || jsonb_build_object('how', how_);
    if i ? 'est' then
      -- one that was due before they typed what they owe is already in that number
      take := case when how_ = 'expected' or how_ = 'late' and (real or coalesce((i ->> 'pay')::date >= owe_day, true)) then least(left_, (i -> 'est' ->> 'net')::numeric) else 0 end; left_ := left_ - take;
      i := i || jsonb_build_object('amt', (i -> 'est' ->> 'net')::numeric - take) || case when take > 0 then jsonb_build_object('owed', take) else '{}'::jsonb end;
    end if;
    acc := array_append(acc, i);
  end loop;
  items := to_jsonb(acc);
  return jsonb_build_object('on', true, 'month', m0, 'today', now_, 'leader', lead, 'owner', own_, 'any', items <> '[]'::jsonb or paid <> '[]'::jsonb,   -- any: they have a deal or a payment at all, this month or before
    'me', jsonb_strip_nulls(jsonb_build_object('set', jsonb_array_length(me.levels) > 0, 'levels', me.levels, 'now', cur, 'how', me.how, 'owe', case when real and bal.agent_id is not null then coalesce(me.owe, 0) else owes end, 'owe_on', owe_day, 'over', me.over,
      -- what Eterna shows, and if they should be asked about it: only when they picked another one, and once for each new one
      'eterna', case when me.eterna ? 'level' then jsonb_build_object('level', (me.eterna ->> 'level')::int, 'program', me.eterna ->> 'program', 'since', me.eterna ->> 'since') end,
      'ask', case when me.levels <> '[]'::jsonb and me.eterna ? 'level' and cur ->> 'by' is distinct from 'eterna' and (me.eterna ->> 'level')::int <> (cur ->> 'level')::int and (me.eterna ->> 'level')::int is distinct from me.eterna_no then true end)),
    -- what each step down pays on their program, from the rules. Empty = that program's overrides aren't a share of AP, so they're never worked out
    'gens', case when lead then coalesce((select jsonb_agg(jsonb_build_object('gen', g, 'pct', v) order by g) from (select g, pay_rule('*', (cur ->> 'program') || case when g > 1 then ' ' || g else '' end, 'override', now_) v from generate_series(1, 7) g) z where v is not null), '[]'::jsonb) end,
    'people', case when lead then coalesce((select jsonb_agg(jsonb_build_object('id', pp.id, 'name', pp.name) order by pp.name) from team_people pp where pp.team_id = tid and pp.agent_id is distinct from p_agent and pay_here(pp) and (pp.agent_id is not null or cardinality(pp.sender_keys) > 0 or exists (select 1 from save_policies s where s.person_id = pp.id))), '[]'::jsonb) end,
    -- open: Eterna can bring their payments at all. yes: they didn't turn it off. here: they're on this page
    'real', jsonb_strip_nulls(jsonb_build_object('open', t.real_on and (own_ or me.eterna ? 'name' or me.real_at is not null or me.real_off is not null), 'yes', me.real_off is null, 'here', real, 'at', case when real then t.last_at end, 'balance', case when real then bal.balance end, 'reserve', case when real then bal.reserve end, 'debt', case when real then bal.debt end)),
    -- everything that touches the month; on this month also what still needs an answer from the last 60 days
    'items', coalesce((select jsonb_agg(a) from jsonb_array_elements(items) a where (a ->> 'sold')::date between m0 - 7 and m1 + 6 or (a ->> 'draft')::date between m0 - 7 and m1 + 6 or (a ->> 'pay')::date between m0 - 7 and m1 + 6 or (a ->> 'on')::date between m0 and m1 - 1
        or now_ >= m0 and now_ < m1 and coalesce(a ->> 'pay', a ->> 'draft', a ->> 'sold')::date >= now_ - 60 and (a ->> 'how' = 'late' or a ->> 'how' = 'unsure' and (a ->> 'no' = 'product' or a ? 'est'))), '[]'::jsonb),
    'paid', coalesce((select jsonb_agg(a order by a ->> 'on', a ->> 'id') from jsonb_array_elements(paid) a where (a ->> 'on')::date between m0 - 7 and m1 + 6), '[]'::jsonb),
    'sums', jsonb_build_object('paid', coalesce((select sum((a ->> 'amt')::numeric) from jsonb_array_elements(paid) a where (a ->> 'on')::date >= m0 and (a ->> 'on')::date < m1), 0),
      'expected', coalesce((select sum((a ->> 'amt')::numeric) from jsonb_array_elements(items) a where a ->> 'how' = 'expected' and (a ->> 'pay')::date >= m0 and (a ->> 'pay')::date < m1), 0),
      'unchecked', coalesce((select sum((a ->> 'amt')::numeric) from jsonb_array_elements(items) a where a ->> 'how' = 'expected' and a -> 'est' ? 'grid' and (a ->> 'pay')::date >= m0 and (a ->> 'pay')::date < m1), 0),
      'late', (select count(*) from jsonb_array_elements(items) a where a ->> 'how' = 'late' and (a ->> 'pay')::date >= m0 and (a ->> 'pay')::date < m1),
      'unsure', (select count(*) from jsonb_array_elements(items) a where a ->> 'how' = 'unsure' and not a ? 'est' and coalesce(a ->> 'pay', a ->> 'draft', a ->> 'sold')::date >= m0 and coalesce(a ->> 'pay', a ->> 'draft', a ->> 'sold')::date < m1)),
    'fit', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('carrier', c.name, 'ok', coalesce(f.ok, false), 'n', coalesce(f.n, 0), 'close', f.close, 'note', c.note, 'fails', case when not c.self then f.fails end, 'self', case when c.self then true end, 'grid', exists (select 1 from pay_rates r where r.carrier = c.name))) order by coalesce(f.ok, false) desc, f.n desc nulls last, c.name) from pay_carriers c left join pay_fit f on f.carrier = c.name where c.name <> 'Overrides'), '[]'::jsonb),
    'timing', (select jsonb_strip_nulls(jsonb_build_object('days', pay_rule('*', null, 'lag', now_), 'sure', not exists (select 1 from pay_rules where kind = 'lag' and source ~* '^guess'), 'limit', pay_rule('*', null, 'limit', now_)))),
    'looks', coalesce((select jsonb_agg(jsonb_build_object('by', l.by_name, 'why', l.why, 'at', l.at) order by l.at desc) from (select * from pay_looks where agent_id = p_agent order by at desc limit 20) l), '[]'::jsonb));
end $$;

create or replace function public.my_pay_set(p jsonb, p_month date default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := pay_me(); r pay_people; lv int; pg text; f date; o numeric; cur jsonb; lead boolean := not pay_is_owner(me) and exists (select 1 from team_leaders(pay_team_of(me)) l where l = me);
begin
  insert into pay_people (agent_id) values (me) on conflict do nothing; select * into r from pay_people where agent_id = me for update; cur := pay_level_on(r.levels, door_today());
  if p ? 'level' then
    lv := case when p ->> 'level' ~ '^\d{2,3}$' then (p ->> 'level')::int end; pg := p ->> 'program'; f := coalesce(pay_day(p ->> 'from'), case when r.levels = '[]'::jsonb then '2000-01-01'::date else door_today() end);
    if lv is null or lv not between 50 and 145 or lv % 5 <> 0 then raise exception 'Pick your comp level' using errcode = '22023'; end if;
    if pg is null or pg not in ('Limitless', 'Spark', 'Spark+', 'SparkX', 'Not sure') then raise exception 'Pick your program' using errcode = '22023'; end if;
    if f > door_today() + 60 then raise exception 'Pick a day within the next 60 days' using errcode = '22023'; end if;
    -- the one it already has from Eterna, saved again: it keeps following Eterna
    if not coalesce(cur ->> 'by' = 'eterna' and (cur ->> 'level')::int = lv and cur ->> 'program' = pg and f >= (cur ->> 'from')::date, false) then
      r.levels := (select coalesce(jsonb_agg(l order by l ->> 'from'), '[]') from ((select l from jsonb_array_elements(r.levels) l where (l ->> 'from')::date <> f order by l ->> 'from' desc limit 39) union all select jsonb_build_object('from', f, 'level', lv, 'program', pg)) q);
      r.eterna_no := case when (r.eterna ->> 'level')::int <> lv then (r.eterna ->> 'level')::int end;   -- picked with Eterna's in sight, so that's their answer to it
    end if;
  end if;
  if p ? 'follow' then
    if r.eterna ->> 'level' is null then raise exception 'Eterna hasn’t shown a comp level for you yet' using errcode = 'P0001'; end if;
    if p ->> 'follow' = 'true' then
      f := case when r.levels = '[]'::jsonb then '2000-01-01'::date else coalesce(pay_day(r.eterna ->> 'since'), door_today()) end;
      r.levels := (select coalesce(jsonb_agg(l order by l ->> 'from'), '[]') from ((select l from jsonb_array_elements(r.levels) l where (l ->> 'from')::date < f order by l ->> 'from' desc limit 39)
                    union all select jsonb_build_object('from', f, 'level', (r.eterna ->> 'level')::int, 'program', coalesce(r.eterna ->> 'program', cur ->> 'program', 'Not sure'), 'by', 'eterna', 'seen', coalesce(r.eterna ->> 'since', f::text))) q);
      r.eterna_no := null;
    else r.eterna_no := (r.eterna ->> 'level')::int; end if;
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
  update pay_people set levels = r.levels, eterna_no = r.eterna_no, how = r.how, owe = r.owe, owe_at = r.owe_at, over = r.over, updated_at = now() where agent_id = me;
  return pay_of(me, p_month);
end $$;

-- What a carrier sells now, names only. Pay's own list, and Submit a deal's.
create or replace function public.my_pay_products(p_carrier text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c text := pay_car(p_carrier);
begin
  perform pay_me();
  return coalesce((select jsonb_agg(x.product order by x.product) from (select distinct r.product from pay_rates r where r.carrier = c and coalesce(r.gone, 'infinity'::date) > door_today()) x), '[]'::jsonb);
end $$;

do $do$
declare r record; d text; was text;
begin
  for r in select * from (values
    ('public.my_pay_mark(text, jsonb, date)', $a$(select id from team_people where team_id = tid and agent_id = me limit 1)$a$, $b$pay_person(tid, me)$b$),
    ('public.pay_look(uuid, text, date)', $a$if pay_team_of(p_agent) is null then$a$, $b$if pay_team_of(p_agent) is null or pay_is_owner(p_agent) then$b$)) v(fn, a, b) loop
    d := replace(pg_get_functiondef(r.fn::regprocedure), chr(13), ''); continue when position(r.b in d) > 0; was := d; d := replace(d, r.a, r.b); if d = was then raise exception '% moved', r.fn; end if; execute d;
  end loop;
end $do$;

-- 7. Erase, and Eterna's payments on or off --------------------------------------------------------------------------------------------------------
create or replace function public.pay_forget(p uuid) returns void language plpgsql security definer set search_path = public as $$
declare had boolean := exists (select 1 from pay_slips where agent_id = p and kind = 'own');
begin
  update pay_people set real_at = null, read_on = null, updated_at = now() where agent_id = p; delete from pay_slips where agent_id = p; delete from pay_balances where agent_id = p; delete from pay_runs where agent_id = p;
  if had then perform pay_fit_run(); end if;   -- what they paid isn't part of the check anymore
end $$;
create or replace function public.pay_erase(p uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform pay_forget(p); delete from pay_marks where agent_id = p; delete from pay_people where agent_id = p; delete from pay_products where agent_id = p; delete from pay_policies where agent_id = p;
  update pay_held h set levels = (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(h.levels) x where x ->> 'a' <> p::text), products = (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(h.products) x where x ->> 'a' <> p::text),
         own = (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(h.own) x where x ->> 'a' <> p::text), was = (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(h.was) x where x ->> 'a' <> p::text)
   where position(p::text in concat(h.levels, h.products, h.own, h.was)) > 0;
end $$;
create or replace function public.pay_left_team() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' or new.team_id is distinct from old.team_id or new.agent_id is distinct from old.agent_id then
    perform pay_forget(old.agent_id); delete from pay_policies where agent_id = old.agent_id and team_id = old.team_id; delete from pay_products where agent_id = old.agent_id;
    update pay_people set eterna = null, eterna_no = null where agent_id = old.agent_id and eterna is not null;
  end if;
  return null;
end $$;
-- On by itself. Off erases them, and it's remembered: the next read never brings them back.
create or replace function public.my_pay_real(p_yes boolean, p_month date default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := case when p_yes is true then pay_me() else auth.uid() end;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_yes is true then
    if not exists (select 1 from pay_teams where team_id = pay_team_of(me) and real_on) then raise exception 'That isn’t open for your team yet' using errcode = 'P0001'; end if;
    insert into pay_people (agent_id) values (me) on conflict (agent_id) do update set real_off = null, updated_at = now();
  else
    if pay_team_of(me) is not null then insert into pay_people (agent_id) values (me) on conflict do nothing; end if;
    update pay_people set real_off = coalesce(real_off, now()) where agent_id = me; perform pay_forget(me);
  end if;
  return pay_of(me, p_month);
end $$;
-- Start over. Their payments go too, and stay off until they turn them on again.
create or replace function public.my_pay_erase(p_month date default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); off_ boolean;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  off_ := exists (select 1 from pay_people where agent_id = me and real_off is not null) or exists (select 1 from pay_teams where team_id = pay_team_of(me) and real_on);
  perform pay_erase(me); if off_ then insert into pay_people (agent_id, real_off) values (me, now()); end if;
  return pay_of(me, p_month);
end $$;

-- 8. What the bot's door hands over ----------------------------------------------------------------------------------------------------------------
-- p: { levels: [{ p or a, name, level, program }], products: [{ p, k, prod }], own: [{ a, a policy }], gone: [the owner's name] }. p = a person on the Agents page,
-- a = an account without a row there. It waits here until its run is saved: admins read a run, so a run never holds any of this. Only for accounts that have Pay.
create or replace function public.pay_hold(p_run uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare r door_runs;
begin
  select * into r from door_runs where id = p_run;
  delete from pay_held h using door_runs z where z.id = h.run_id and z.team_id = r.team_id and z.kind = r.kind and z.status in ('replaced', 'skipped', 'undone');
  if jsonb_typeof(p) is distinct from 'object' or not exists (select 1 from pay_teams where team_id = r.team_id and is_on) then return; end if;
  -- the owner is in no list of ours, not even among the people who aren't
  delete from door_others where team_id = r.team_id and key in (select jsonb_array_elements_text(coalesce(p -> 'gone', '[]'::jsonb)));
  delete from door_asks where team_id = r.team_id and status = 'open' and key in (select jsonb_array_elements_text(coalesce(p -> 'gone', '[]'::jsonb)));
  insert into pay_held (run_id, team_id, levels, products, own)
  with w as materialized (select * from pay_who(r.team_id))
  select r.id, r.team_id,
    (select coalesce(jsonb_agg(z.j order by z.id), '[]') from (   -- one account, one level: two different ones say nothing
      select w.id, jsonb_strip_nulls(jsonb_build_object('a', w.id, 'name', case when count(distinct x ->> 'name') = 1 then left(min(x ->> 'name'), 120) end, 'npn', case when count(distinct x ->> 'npn') = 1 and min(x ->> 'npn') ~ '^[0-9]{4,10}$' then min(x ->> 'npn') end, 'program', case when count(distinct x ->> 'program') = 1 and min(x ->> 'program') in ('Limitless', 'Spark', 'Spark+', 'SparkX') then min(x ->> 'program') end,
               'level', case when count(distinct x ->> 'level') = 1 and door_num(jsonb_build_object('l', min((x ->> 'level')::numeric)), 'l', 50, 145) % 5 = 0 then min((x ->> 'level')::numeric)::int end)) j
        from jsonb_array_elements(coalesce(p -> 'levels', '[]'::jsonb)) x left join team_people q on q.id::text = x ->> 'p' and q.team_id = r.team_id
             join w on not w.owner and w.id = q.agent_id or w.person is null and w.id::text = x ->> 'a' group by w.id) z),
    (select coalesce(jsonb_agg(jsonb_build_object('a', w.id, 'k', left(x ->> 'k', 200), 'prod', left(x ->> 'prod', 160))), '[]') from jsonb_array_elements(coalesce(p -> 'products', '[]'::jsonb)) x join team_people q on q.id::text = x ->> 'p' and q.team_id = r.team_id
       join w on not w.owner and w.id = q.agent_id where coalesce(x ->> 'k', '') <> '' and coalesce(x ->> 'prod', '') <> ''),
    (select coalesce(jsonb_agg(x || jsonb_build_object('a', w.id)), '[]') from jsonb_array_elements(coalesce(p -> 'own', '[]'::jsonb)) x join w on w.person is null and w.id::text = x ->> 'a' where coalesce(x ->> 'key', '') <> '' and coalesce(x ->> 'car', '') <> '');
end $$;
create or replace function public.pay_unhold(p_run uuid) returns void language sql security definer set search_path = public as $$ delete from pay_held where run_id = p_run $$;

-- The run is saved, so Pay takes its part. A level: the first one counts for older deals too, a later one from its day. One they picked is never touched.
create or replace function public.pay_apply(p_run uuid) returns void language plpgsql security definer set search_path = public as $$
declare h pay_held; r door_runs; x jsonb; pp pay_people; cur jsonb; add_ jsonb; kept jsonb := '[]'; lv int; pg text; d text; it uuid; o jsonb; y pay_policies; z pay_policies; c text; at_ date; m record;
begin
  select * into h from pay_held where run_id = p_run for update; if h.run_id is null then return; end if;
  select * into r from door_runs where id = p_run; d := r.day::text;
  for x in select * from jsonb_array_elements(h.levels) loop
    if pay_team_of((x ->> 'a')::uuid) is distinct from r.team_id then continue; end if;   -- they left while it waited
    insert into pay_people (agent_id) values ((x ->> 'a')::uuid) on conflict do nothing;
    select * into pp from pay_people where agent_id = (x ->> 'a')::uuid for update; add_ := null; lv := (x ->> 'level')::int; pg := x ->> 'program';
    if (pp.eterna ->> 'on')::date > r.day then continue; end if;   -- a newer read was saved before this one
    o := jsonb_build_object('t', 'level', 'a', x -> 'a', 'b', jsonb_build_object('levels', pp.levels, 'eterna', pp.eterna));
    pp.eterna := jsonb_strip_nulls(jsonb_build_object('name', coalesce(x ->> 'name', pp.eterna ->> 'name'), 'npn', coalesce(x ->> 'npn', pp.eterna ->> 'npn'), 'level', coalesce(lv, (pp.eterna ->> 'level')::int), 'program', coalesce(pg, pp.eterna ->> 'program'),
                   'since', case when lv is not null and lv is distinct from (pp.eterna ->> 'level')::int then d else pp.eterna ->> 'since' end, 'on', d));
    if lv is not null then
      cur := pay_level_on(pp.levels, door_today());
      if pp.levels = '[]'::jsonb then add_ := jsonb_build_object('from', '2000-01-01', 'level', lv, 'program', coalesce(pg, pp.eterna ->> 'program', 'Not sure'), 'by', 'eterna', 'seen', d);
      elsif cur ->> 'by' = 'eterna' then
        if (cur ->> 'level')::int = lv and cur ->> 'program' = 'Not sure' and pg is not null then   -- the program came later: the same level, filled in
          pp.levels := (select jsonb_agg(case when l = cur then l || jsonb_build_object('program', pg) else l end order by l ->> 'from') from jsonb_array_elements(pp.levels) l);
        elsif (cur ->> 'level')::int <> lv or pg is not null and cur ->> 'program' <> pg then add_ := jsonb_build_object('from', d, 'level', lv, 'program', coalesce(pg, cur ->> 'program', 'Not sure'), 'by', 'eterna', 'seen', d); end if;
      end if;
    end if;
    if add_ is not null then
      pp.levels := (select jsonb_agg(l order by l ->> 'from') from ((select l from jsonb_array_elements(pp.levels) l where l ->> 'from' <> add_ ->> 'from' order by l ->> 'from' desc limit 39) union all select add_) q);
    end if;
    if pp.levels is distinct from o -> 'b' -> 'levels' or pp.eterna - 'on' is distinct from nullif(o -> 'b' -> 'eterna', 'null'::jsonb) - 'on' then kept := kept || jsonb_build_array(jsonb_strip_nulls(o || jsonb_build_object('n', jsonb_build_object('levels', pp.levels, 'eterna', pp.eterna), 'add', add_))); end if;
    update pay_people set levels = pp.levels, eterna = pp.eterna, updated_at = now() where agent_id = pp.agent_id;
  end loop;
  -- the product of every policy that came in, so one that was saved long ago gets its product too
  for x in select * from jsonb_array_elements(h.products) loop
    select s.id into it from save_policies s join team_people q on q.id = s.person_id where s.team_id = r.team_id and s.key = x ->> 'k' and q.agent_id = (x ->> 'a')::uuid;
    if it is null then continue; end if;
    select to_jsonb(t) into o from pay_products t where t.item_id = it;
    if o ->> 'product' = x ->> 'prod' and o ->> 'agent_id' = x ->> 'a' then continue; end if;
    insert into pay_products (item_id, agent_id, product) values (it, (x ->> 'a')::uuid, x ->> 'prod') on conflict (item_id) do update set agent_id = excluded.agent_id, product = excluded.product, at = now();
    kept := kept || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('t', 'product', 'a', x -> 'a', 'i', it, 'b', o, 'n', x -> 'prod')));
  end loop;
  -- policies of somebody without a row on the Agents page, kept the way save_apply keeps the others: Eterna's newest word, and nothing it left out is lost
  for x in select * from jsonb_array_elements(h.own) loop
    if pay_team_of((x ->> 'a')::uuid) is distinct from r.team_id then continue; end if;
    select * into y from pay_policies where agent_id = (x ->> 'a')::uuid and key = left(x ->> 'key', 200) for update;
    if y.id is null and x ->> 'num' is not null then   -- it had no number before
      select * into y from pay_policies p where p.agent_id = (x ->> 'a')::uuid and left(p.key, 1) = '~' and lower(p.carrier) = lower(x ->> 'car') and lower(coalesce(p.first, '')) = lower(coalesce(x ->> 'first', '')) and coalesce(p.last1, '') = coalesce(x ->> 'last1', '')
         and abs(coalesce(p.ap, 0) - coalesce(door_num(x, 'ap', 0, 1000000), 0)) < 1 and not exists (select 1 from jsonb_array_elements(h.own) q where q ->> 'a' = x ->> 'a' and q ->> 'key' = p.key) order by p.created_at, p.id limit 1 for update;
    end if;
    z := y; c := coalesce(x ->> 'cls', 'unknown'); if c = 'unknown' then c := coalesce(y.cls, c); end if; at_ := pay_day(x ->> 'at');
    if y.id is null then y.id := gen_random_uuid(); y.agent_id := (x ->> 'a')::uuid; y.team_id := r.team_id; y.created_at := now(); end if;
    y.key := left(x ->> 'key', 200); y.num := coalesce(left(x ->> 'num', 30), y.num); y.first := coalesce(left(x ->> 'first', 30), y.first); y.last1 := coalesce(left(x ->> 'last1', 2), y.last1); y.carrier := left(x ->> 'car', 60);
    y.product := coalesce(left(x ->> 'prod', 160), y.product); y.ap := coalesce(door_num(x, 'ap', 0, 1000000), y.ap); y.draft_on := coalesce(pay_day(x ->> 'draft'), y.draft_on); y.sold_on := coalesce(pay_day(x ->> 'rep'), y.sold_on); y.word := left(x ->> 'word', 40);
    if z.id is null or z.cls is distinct from c then y.cls_on := coalesce(at_, case when z.id is null and save_rank(c) between 1 and 3 then y.sold_on end, r.day); end if;
    y.cls := c; y.updated_at := coalesce(z.updated_at, now());
    if y is not distinct from z then continue; end if;
    y.updated_at := now(); delete from pay_policies where id = y.id; insert into pay_policies select y.*;
    kept := kept || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('t', 'own', 'a', x -> 'a', 'i', y.id, 'b', case when z.id is not null then to_jsonb(z) end, 'n', to_jsonb(y))));
  end loop;
  -- somebody got a row on the Agents page: their policies are kept there now, and what they said about one goes with it
  if r.kind = 'policies' then
    for m in select o.id was_, s.id now_, o.agent_id from pay_policies o join team_people q on q.agent_id = o.agent_id and q.team_id = o.team_id join save_policies s on s.team_id = o.team_id and s.person_id = q.id and s.key = o.key where o.team_id = r.team_id and not pay_is_owner(o.agent_id) loop
      update pay_marks k set key = 's:' || m.now_ where k.agent_id = m.agent_id and k.key = 's:' || m.was_ and not exists (select 1 from pay_marks n where n.agent_id = m.agent_id and n.key = 's:' || m.now_);
      delete from pay_policies where id = m.was_;
    end loop;
  end if;
  if kept = '[]'::jsonb then delete from pay_held where run_id = p_run; else update pay_held set levels = '[]', products = '[]', own = '[]', was = kept where run_id = p_run; end if;
end $$;

-- The run is undone, so Pay gives its part back. What they changed themselves since then stays: only what the run left is taken away.
create or replace function public.pay_unapply(p_run uuid) returns void language plpgsql security definer set search_path = public as $$
declare h pay_held; x jsonb; pp pay_people; y pay_policies;
begin
  select * into h from pay_held where run_id = p_run for update; if h.run_id is null then return; end if;
  for x in select v from jsonb_array_elements(h.was) with ordinality q(v, i) order by i desc loop
    if x ->> 't' = 'level' then
      select * into pp from pay_people where agent_id = (x ->> 'a')::uuid for update; if pp.agent_id is null then continue; end if;
      if pp.levels = x -> 'n' -> 'levels' then pp.levels := x -> 'b' -> 'levels';
      elsif x ? 'add' then pp.levels := (select coalesce(jsonb_agg(l order by l ->> 'from'), '[]') from jsonb_array_elements(pp.levels) l where l <> x -> 'add'); end if;
      if pp.eterna = x -> 'n' -> 'eterna' then pp.eterna := x -> 'b' -> 'eterna'; end if;
      update pay_people set levels = pp.levels, eterna = pp.eterna, updated_at = now() where agent_id = pp.agent_id;
    elsif x ->> 't' = 'product' then
      if exists (select 1 from pay_products where item_id = (x ->> 'i')::uuid and product = x ->> 'n') then
        if x ? 'b' then update pay_products t set product = x -> 'b' ->> 'product', agent_id = f.id, at = now() from profiles f where t.item_id = (x ->> 'i')::uuid and f.id = (x -> 'b' ->> 'agent_id')::uuid;
        else delete from pay_products where item_id = (x ->> 'i')::uuid; end if;
      end if;
    elsif x ->> 't' = 'own' then
      select * into y from pay_policies where id = (x ->> 'i')::uuid for update;
      if y.id is not null and jsonb_strip_nulls(to_jsonb(y)) = x -> 'n' then
        delete from pay_policies where id = y.id; if x ? 'b' then insert into pay_policies select * from jsonb_populate_record(null::pay_policies, x -> 'b'); end if;
      end if;
    end if;
  end loop;
  delete from pay_held where run_id = p_run;
end $$;

do $do$
declare r record; d text; was text;
begin
  for r in select * from (values
    ('public.door_take(uuid, text, text, date, jsonb)', $a$(status = 'odd' or (status = 'waiting' and st <> 'odd'));
$a$, $b$(status = 'odd' or (status = 'waiting' and st <> 'odd'));
  perform pay_hold(rid, p -> 'pay');   -- P1284: levels and products never go in the run
$b$),
    ('public.door_save(uuid)', $a$  if r.kind = 'calls' then perform door_week_news$a$, $b$  perform pay_apply(r.id);   -- P1284
  if r.kind = 'calls' then perform door_week_news$b$),
    ('public.door_run_undo(uuid)', $a$  update door_teams set oks = oks - r.kind where team_id = r.team_id;$a$, $b$  perform pay_unapply(r.id);   -- P1284
  update door_teams set oks = oks - r.kind where team_id = r.team_id;$b$),
    ('public.door_run_answer(uuid, boolean)', $a$settled_by = auth.uid(), items = '[]' where id = r.id; end if;$a$, $b$settled_by = auth.uid(), items = '[]' where id = r.id; perform pay_unhold(r.id); end if;$b$),
    ('public.door_admin()', $a$'documents', exists (select 1 from handbook_fed(t.id)),$a$, $b$'documents', exists (select 1 from handbook_fed(t.id)), 'pay', pay_bot(t.id),$b$),
    ('public.door_ctx(uuid, text, text)', $a$    'last', coalesce((select to_jsonb(found)$a$, $b$    'pay', pay_door(p_team),   -- P1284: who has Pay without a row on the Agents page
    'last', coalesce((select to_jsonb(found)$b$)) v(fn, a, b) loop
    d := replace(pg_get_functiondef(r.fn::regprocedure), chr(13), ''); continue when position(r.b in d) > 0; was := d; d := replace(d, r.a, r.b); if d = was then raise exception '% moved', r.fn; end if; execute d;
  end loop;
end $do$;

-- 9. What Eterna really paid: the same bot, the same key --------------------------------------------------------------------------------------------
alter table public.pay_runs add column if not exists of_run text;   -- one page may come in parts: the same run, one row a part
alter table public.pay_runs add column if not exists agent_id uuid references public.profiles(id) on delete cascade;
alter table public.pay_runs add column if not exists part integer;
create index if not exists pay_runs_of on public.pay_runs (team_id, of_run, agent_id);
-- Whose page to read, under the name Eterna itself shows. A name in Ohvara can be typed by anybody, so it's never enough to get somebody's payments: only the
-- owner goes by his own. all: the whole page, once. read: not yet today.
create or replace function public.pay_ask(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', coalesce((select t.is_on and t.real_on from pay_teams t where t.team_id = p_team), false),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', coalesce(w.eterna, w.name), 'owner', w.owner, 'all', w.real_at is null, 'read', w.read_on is distinct from door_today()) order by w.owner desc, coalesce(w.eterna, w.name))
        from pay_who(p_team) w where w.real_off is null and (w.eterna is not null or w.owner)), '[]'::jsonb)) $$;
-- p: { agent, range: all or last, part, parts, total, slips, got, left_out } for one page, or { balances, got, left_out }. A whole page is what Eterna has: a line that
-- isn't on it any more goes. Many missing at once is a page that didn't load, so then nothing goes.
create or replace function public.pay_take(p_team uuid, p_run text, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare t pay_teams; rid uuid; x jsonb; a uuid := (p ->> 'agent')::uuid; pp pay_people; ids uuid[]; n int := 0; got_ int; gone int; had int; fresh_ int; since date; name_ text := p ->> 'run'; parts_ int := greatest(1, coalesce((p ->> 'parts')::int, 1)); short boolean := false; seen uuid[] := '{}';
begin
  select * into t from pay_teams where team_id = p_team for update;
  if t.team_id is null or not (t.is_on and t.real_on) then raise exception 'off' using errcode = 'P0001'; end if;
  if a is not null then   -- asked again here: they can turn it off while the bot is reading. Off waits for this, then erases it
    perform 1 from pay_people where agent_id = a for update;
    if not exists (select 1 from pay_who(p_team) w where w.id = a and w.real_off is null and (w.eterna is not null or w.owner)) then return jsonb_build_object('ok', true, 'result', 'they turned it off, so nothing was kept'); end if;
    insert into pay_people (agent_id) values (a) on conflict do nothing; select * into pp from pay_people where agent_id = a for update;
    if pp.real_at is null and p ->> 'range' is distinct from 'all' then return jsonb_build_object('error', 'Send all time for that person first. The answer to “payments” says how much to read.'); end if;
  end if;
  insert into pay_runs (team_id, run, rows, left_out, of_run, agent_id, part) values (p_team, p_run, coalesce((p ->> 'got')::int, 0), coalesce((p ->> 'left_out')::int, 0), name_, a, coalesce((p ->> 'part')::int, 1)) on conflict do nothing returning id into rid;
  if rid is null then return jsonb_build_object('ok', true, 'result', 'already had this run, nothing changed'); end if;
  if a is not null then
    delete from pay_runs where team_id = p_team and of_run = name_ and agent_id = a and part = coalesce((p ->> 'part')::int, 1) and id <> rid;   -- the same part, sent again
    with q as (select distinct on (s.same) s.* from jsonb_to_recordset(coalesce(p -> 'slips', '[]'::jsonb)) s(same text, day text, kind text, entry text, num text, car text, prod text, ap numeric, gross numeric, paid numeric, reserve numeric, rate numeric, split numeric)
                where pay_day(s.day) is not null and s.paid between -1000000 and 1000000 order by s.same),
         i as (insert into pay_slips as z (agent_id, same, day, kind, entry, num, carrier, product, ap, gross, paid, reserve, rate, split, run_id)
               select a, left(q.same, 80), pay_day(q.day), q.kind, q.entry, case when q.kind = 'own' then left(q.num, 30) end, left(q.car, 60), case when q.kind = 'own' then left(q.prod, 160) end, case when q.kind = 'own' and q.ap between 0 and 1000000 then q.ap end,
                      case when q.kind = 'own' and abs(q.gross) <= 1000000 then q.gross end, q.paid, case when abs(q.reserve) <= 1000000 then q.reserve end, case when q.kind = 'own' and q.rate between 0 and 300 then q.rate end, case when q.kind = 'own' and q.split between 0 and 100 then q.split end, rid from q
               on conflict (agent_id, same) do update set kind = excluded.kind, entry = excluded.entry, num = excluded.num, carrier = excluded.carrier, product = excluded.product, ap = excluded.ap, rate = excluded.rate, split = excluded.split, run_id = excluded.run_id returning (z.xmax = 0) new_)
    select count(*) filter (where new_) into n from i;
    update pay_runs set fresh = n, people = 1 where id = rid;
    select array_agg(z.id), sum(z.rows), sum(z.fresh) into ids, got_, fresh_ from pay_runs z where z.team_id = p_team and z.of_run = name_ and z.agent_id = a;
    if (select count(distinct z.part) from pay_runs z where z.id = any (ids) and z.part between 1 and parts_) < parts_ then
      return jsonb_build_object('ok', true, 'result', 'part ' || coalesce(p ->> 'part', '1') || ' of ' || parts_ || ' is in. Send the rest with the same run', 'new', n);
    end if;
    if (p ->> 'total')::int is null or got_ < (p ->> 'total')::int then
      delete from pay_runs where id = rid;   -- so the same lines, sent again, are looked at again
      return jsonb_build_object('error', case when p ->> 'total' is null then 'Send total: how many lines the page has. Then send it once more.' else 'Eterna shows ' || (p ->> 'total') || ' lines and only ' || got_ || ' came in. Go through every page, then send them all once more.' end);
    end if;
    since := case when p ->> 'range' = 'all' then '-infinity'::date else door_today() - 58 end;
    select count(*), count(*) filter (where not coalesce(z.run_id = any (ids), false)) into had, gone from pay_slips z where z.agent_id = a and z.day >= since;
    if gone > 0 then
      if gone <= greatest(3, fresh_ + (had - gone) / 5) then delete from pay_slips z where z.agent_id = a and z.day >= since and not coalesce(z.run_id = any (ids), false); else short := true; end if;
    end if;
    update pay_people set real_at = case when p ->> 'range' = 'all' then coalesce(real_at, now()) else real_at end, read_on = door_today(), updated_at = now() where agent_id = a;
    if t.real_seen is null then perform door_tell(p_team, 'The first payments came in from Eterna', 'Nobody on the team sees them yet. Look at yours on your Pay page, then open Pay for the team and tap Show them.', 'eterna_pay_first:' || p_team);
    elsif n > 0 and exists (select 1 from pay_slips z where z.run_id = any (ids) and z.kind = 'own' and z.entry in ('advance', 'monthly')) then perform pay_fit_run(); end if;
  end if;
  for x in select b from jsonb_array_elements(coalesce(p -> 'balances', '[]'::jsonb)) b order by b ->> 'agent' limit 500 loop
    perform 1 from pay_people where agent_id = (x ->> 'agent')::uuid for update;
    if not exists (select 1 from pay_who(p_team) w where w.id = (x ->> 'agent')::uuid and w.real_off is null and (w.eterna is not null or w.owner)) then continue; end if;
    insert into pay_balances (agent_id, balance, reserve, debt) values ((x ->> 'agent')::uuid, door_num(x, 'balance', -1000000, 1000000), door_num(x, 'reserve', -1000000, 1000000), door_num(x, 'debt', -1000000, 1000000))
      on conflict (agent_id) do update set balance = excluded.balance, reserve = excluded.reserve, debt = excluded.debt, at = now();
    seen := seen || (x ->> 'agent')::uuid;
  end loop;
  if a is null then update pay_runs set people = (select count(distinct u) from unnest(seen) u) where id = rid; end if;
  -- somebody who left every team that has this keeps nothing here
  delete from pay_slips s where s.agent_id in (select k.agent_id from (select distinct agent_id from pay_slips) k where not pay_is_owner(k.agent_id) and not exists (select 1 from agent_team_members m join pay_teams z on z.team_id = m.team_id and z.real_on where m.agent_id = k.agent_id));
  delete from pay_balances s where not pay_is_owner(s.agent_id) and not exists (select 1 from agent_team_members m join pay_teams z on z.team_id = m.team_id and z.real_on where m.agent_id = s.agent_id);
  update pay_teams set last_at = now(), stopped = null where team_id = p_team;
  delete from pay_runs where team_id = p_team and at < now() - interval '60 days';
  return jsonb_build_object('ok', true, 'result', case when short then 'saved. ' || gone || ' lines from before weren’t on the page, so nothing was taken away' else 'saved' end, 'new', n);
end $$;
-- One door and one key now. The old door never had a key; nobody can call its functions any more.
revoke all on function public.pay_open(text), public.pay_key_new(uuid), public.pay_stop(uuid, text) from public, anon, authenticated, service_role;

-- 10. The admin's side ------------------------------------------------------------------------------------------------------------------------------
create or replace function public.pay_real_set(p_team uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform pay_row(p_team); perform pay_owner_only();
  update pay_teams set real_on = p_on is true, stopped = null, key_hash = null, key_ends = null, key_at = null where team_id = p_team;
  if p_on is not true then perform pay_forget(w.id) from (select agent_id id from agent_team_members where team_id = p_team union select f.id from profiles f where f.is_owner and p_team = agent_team_ours()) w; end if;
  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values) values (auth.uid(), (select full_name from profiles where id = auth.uid()), 'pay_real_set', case when p_on is true then 'pay_real_on' else 'pay_real_off' end, 'pay_teams', p_team::text, '{}'::jsonb);
  return pay_admin();
end $$;
-- The first payments were looked at: everybody sees their own, and they count in the check.
create or replace function public.pay_real_ok(p_team uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform pay_row(p_team); perform pay_owner_only();
  update pay_teams set real_seen = coalesce(real_seen, now()) where team_id = p_team and real_on; if not found then raise exception 'Turn on Eterna’s payments first' using errcode = 'P0001'; end if;
  perform pay_fit_run();
  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values) values (auth.uid(), (select full_name from profiles where id = auth.uid()), 'pay_real_ok', 'pay_real_shown', 'pay_teams', p_team::text, '{}'::jsonb);
  return pay_admin();
end $$;
create or replace function public.pay_admin() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform door_admin_only();
  return jsonb_build_object('owner', coalesce(is_owner(), false),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('team', t.id, 'name', t.name, 'test', coalesce(t.is_test, false), 'on', coalesce(p.is_on, false), 'real', coalesce(p.real_on, false), 'seen', p.real_seen is not null, 'last', p.last_at,
        'set', (select count(*) from agent_team_members m join pay_people x on x.agent_id = m.agent_id where m.team_id = t.id and x.levels <> '[]'::jsonb),
        'auto', (select count(*) from agent_team_members m join pay_people x on x.agent_id = m.agent_id where m.team_id = t.id and pay_level_on(x.levels, door_today()) ->> 'by' = 'eterna'),
        'yes', coalesce((select jsonb_agg(f.full_name order by f.full_name) from agent_team_members m join pay_people x on x.agent_id = m.agent_id and x.real_at is not null and x.real_off is null join profiles f on f.id = m.agent_id where m.team_id = t.id), '[]'::jsonb),
        'off', (select count(*) from agent_team_members m join pay_people x on x.agent_id = m.agent_id and x.real_off is not null where m.team_id = t.id),
        -- do somebody's lines add up to the balance and reserve Eterna shows for them? Counts only
        'sums', (select jsonb_build_object('people', count(*), 'ok', count(*) filter (where abs(coalesce(s.paid, 0) - b.balance) < 1 and abs(coalesce(s.reserve, 0) - coalesce(b.reserve, 0)) < 1), 'lines', coalesce(sum(s.n), 0)) from agent_team_members m join pay_people x on x.agent_id = m.agent_id and x.real_at is not null and x.real_off is null
                   join pay_balances b on b.agent_id = m.agent_id and b.balance is not null left join lateral (select sum(z.paid) paid, sum(z.reserve) reserve, count(*) n from pay_slips z where z.agent_id = m.agent_id) s on true where m.team_id = t.id),
        'members', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.full_name) order by f.full_name) from agent_team_members m join profiles f on f.id = m.agent_id and f.deleted_at is null and coalesce(f.is_active, true) and f.role::text = 'agent' where m.team_id = t.id), '[]'::jsonb),
        'runs', coalesce((select jsonb_agg(jsonb_build_object('at', r.at, 'people', r.people, 'rows', r.rows, 'fresh', r.fresh, 'left_out', r.left_out) order by r.at desc) from (select max(z.at) at, count(distinct z.agent_id) people, sum(z.rows) filter (where z.agent_id is not null) rows, sum(z.fresh) fresh, sum(z.left_out) filter (where z.agent_id is not null) left_out
                   from pay_runs z where z.team_id = t.id and not coalesce(pay_is_owner(z.agent_id), false) group by coalesce(z.of_run, z.run) having count(z.agent_id) > 0 order by 1 desc limit 6) r), '[]'::jsonb)) order by coalesce(t.is_test, false), t.created_at)
      from agent_teams t left join pay_teams p on p.team_id = t.id where t.kind = 'house' and t.active), '[]'::jsonb),
    'fit', coalesce((select jsonb_agg(jsonb_build_object('carrier', c.name, 'ok', coalesce(f.ok, false), 'fails', case when not c.self then f.fails end, 'self', c.self, 'n', coalesce(f.n, 0), 'close', f.close, 'most', f.most, 'need', c.need, 'note', c.note, 'rates', (select count(distinct product) from pay_rates r where r.carrier = c.name)) order by coalesce(f.ok, false) desc, f.n desc nulls last, c.name) from pay_carriers c left join pay_fit f on f.carrier = c.name), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(jsonb_build_object('carrier', r.carrier, 'product', r.product, 'kind', r.kind, 'val', r.val, 'from', r.from_day, 'source', r.source) order by r.kind, r.carrier <> '*', r.carrier, r.product nulls first, r.from_day) from pay_rules r), '[]'::jsonb),
    'grids', coalesce((select jsonb_agg(jsonb_build_object('from', g.from_day, 'source', g.source, 'products', g.n) order by g.from_day desc, g.source) from (select from_day, source, count(distinct carrier || product) n from pay_rates group by 1, 2) g), '[]'::jsonb));
end $$;

-- 11. Submit a deal keeps the whole product name, and a team's list keeps the everyday word ---------------------------------------------------------
alter table public.deals drop constraint if exists deals_product_check;
alter table public.deals add constraint deals_product_check check (length(product) <= 80);
do $do$
declare r record; d text; was text; fn_ text := ''; k int;
begin
  for r in select * from (values
    (1, 'public.deal_read(jsonb)', $a$coalesce(p ->> 'product', '')), ''), 60)$a$, $b$coalesce(p ->> 'product', '')), ''), 80)$b$, 1),
    (2, 'public.deal_submit(uuid, jsonb)', $a$me, v ->> 'carrier', v ->> 'product', n, coalesce((v ->> 'draft')::date, d.draft_date), coalesce(typed_at, now())$a$, $b$me, v ->> 'carrier', pay_plain(v ->> 'product'), n, coalesce((v ->> 'draft')::date, d.draft_date), coalesce(typed_at, now())$b$, 1),
    (3, 'public.deal_change(uuid, jsonb)', $a$carrier = d.carrier, product = d.product, draft_date$a$, $b$carrier = d.carrier, product = pay_plain(d.product), draft_date$b$, 1),
    (4, 'public.deal_change(uuid, jsonb)', $a$product = coalesce(d.product, product)$a$, $b$product = coalesce(pay_plain(d.product), product)$b$, 1),
    (5, 'public.deal_sale_follow()', $a$left(new.sale_product, 60)$a$, $b$left(new.sale_product, 80)$b$, 2),
    (6, 'public.deal_sale_follow()', $a$carrier = d.carrier, product = d.product, discord_name$a$, $b$carrier = d.carrier, product = pay_plain(d.product), discord_name$b$, 1),
    (7, 'public.deal_sale_follow()', $a$product = coalesce(d.product, product)$a$, $b$product = coalesce(pay_plain(d.product), product)$b$, 1),
    (8, 'public.call_sheet_sale_follow()', $a$product = left(coalesce(new.sale_product, w.product), 60)$a$, $b$product = left(coalesce(pay_plain(new.sale_product), w.product), 60)$b$, 1),
    (9, 'public.team_sales_all(uuid)', $a$coalesce(p.product, w.product)$a$, $b$coalesce(pay_plain(p.product), w.product)$b$, 1)) v(i, fn, a, b, n) order by i loop
    d := replace(pg_get_functiondef(r.fn::regprocedure), chr(13), ''); continue when position(r.b in d) > 0; k := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if k <> r.n then raise exception '% moved (%: % times)', r.fn, r.i, k; end if; execute replace(d, r.a, r.b);
  end loop;
end $do$;

-- 12. Who may run what ------------------------------------------------------------------------------------------------------------------------------
do $do$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('pay_is_owner', 'pay_team_of', 'pay_who', 'pay_door', 'pay_bot', 'pay_flat', 'pay_match', 'pay_plain', 'pay_person', 'pay_guess', 'pay_fit_slips', 'pay_fit_run', 'pay_item', 'pay_deals', 'pay_of',
      'pay_hold', 'pay_unhold', 'pay_apply', 'pay_unapply', 'pay_ask', 'pay_take', 'pay_forget', 'pay_erase', 'pay_left_team', 'pay_real_ok', 'pay_real_set', 'pay_admin') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  grant execute on function public.pay_ask(uuid), public.pay_take(uuid, text, jsonb) to service_role;                                    -- the bot's door
  grant execute on function public.pay_real_ok(uuid), public.pay_real_set(uuid, boolean), public.pay_admin() to authenticated;          -- each checks who asks
end $do$;
