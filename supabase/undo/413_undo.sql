-- Undo for 413 (P1284). Puts every changed function back exactly as it was, and takes the new tables, columns and limits away. Levels that came from Eterna stay as
-- picked ones, so nobody's page goes empty. Eterna's payments, products and the owner's own policies go: the bot can bring them again.
begin;
set local lock_timeout = '4s';   -- a table somebody is using: stop, with nothing changed, before the portal has to wait behind this
update public.pay_people set levels = (select coalesce(jsonb_agg(l - 'by' - 'seen'), '[]') from jsonb_array_elements(levels) l) where levels::text ~ '"(by|seen)"';
delete from public.pay_slips where true; delete from public.pay_balances where true; update public.pay_people set real_at = null where real_at is not null;
delete from public.pay_rules where kind = 'limit';
update public.deals set product = left(product, 60) where length(product) > 60;
CREATE OR REPLACE FUNCTION public.pay_team_of(p uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select t.team_id from pay_teams t join agent_team_members m on m.team_id = t.team_id join agent_teams a on a.id = t.team_id and coalesce(a.active, true) join profiles p2 on p2.id = m.agent_id
   where m.agent_id = p and t.is_on and p2.role::text = 'agent' and coalesce(p2.is_active, true) and p2.deleted_at is null limit 1 $function$;
CREATE OR REPLACE FUNCTION public.pay_guess(p_car text, p_prod text, p_level integer, p_ap numeric, p_how text, p_sold date, p_pay date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pct numeric := pay_rate(p_car, p_prod, p_level, p_sold); adv numeric := case when p_how = 'monthly' then 100.0 / 12 else pay_rule(p_car, p_prod, 'advance', p_sold) end;
        held numeric := coalesce(pay_rule(p_car, p_prod, 'reserve', coalesce(p_pay, p_sold)), 0); g numeric; h numeric;
begin
  if pct is null or adv is null or coalesce(p_ap, 0) <= 0 then return null; end if;
  g := round(p_ap * pct / 100 * adv / 100, 2); h := round(g * held / 100, 2);
  return jsonb_build_object('pct', pct, 'adv', round(adv, 2), 'hold_pct', held, 'gross', g, 'hold', h, 'net', g - h);
end $function$;
CREATE OR REPLACE FUNCTION public.pay_fit_run()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    from s group by s.grp $function$;
CREATE OR REPLACE FUNCTION public.pay_item(x jsonb, me pay_people, p_mine boolean, p_who text, p_gen integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION public.pay_deals(p_team uuid, p_agent uuid, p_person uuid, p_since date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p jsonb := '[]'; w jsonb; s jsonb; d jsonb; pu text[] := '{}'; wu text[] := '{}'; su text[] := '{}'; pw jsonb := '{}'; ds jsonb := '{}'; more jsonb := '{}'; into_ text[] := '{}'; r record;
        tk text[] := array(select k.key from pay_marks k where k.agent_id = p_agent and k.twice);
begin
  if p_agent is not null then
    select coalesce(jsonb_agg(to_jsonb(q)), '[]') into p from (
      select 'l:' || l.id k, coalesce((select f.at from deal_facts() f where f.lead_id = l.id), l.outcome_at, l.created_at) at, l.sale_ap ap, nullif(btrim(l.sale_carrier), '') car, nullif(btrim(l.sale_product), '') prod, nullif(btrim(l.contact_name), '') nm,
             -- a sale sent in from a lead makes a client the lead doesn't point at: the same phone and first name, within 3 days
             coalesce(l.client_policy_id, (select c.id from policies c where c.agent_id = p_agent and c.archived_at is null and sms_e164(c.client_phone) = sms_e164(l.phone) and lower(split_part(btrim(c.client_first_name), ' ', 1)) = lower(split_part(btrim(l.contact_name), ' ', 1))
                and abs(extract(epoch from (c.created_at - coalesce(l.outcome_at, l.created_at)))) <= 259200 order by abs(extract(epoch from (c.created_at - coalesce(l.outcome_at, l.created_at)))), c.id limit 1)) pol,
             coalesce((select c.sale from call_sheets c where c.agent_id = p_agent and c.lead_id = l.id and c.status = 'sold' order by c.done_at desc limit 1), deal_sale(p_agent, l.id, null)) sale,
             -- its WhatsApp post, already known as the same deal (376): what they said about that post still counts
             (select jsonb_agg(jsonb_build_object('k', 'w:' || y.id, 'draft', y.draft_date)) from (select c.win_id from call_sheets c where c.agent_id = p_agent and c.lead_id = l.id and c.status = 'sold' union select d.win_id from deals d where d.agent_id = p_agent and d.lead_id = l.id and d.status = 'approved') c join team_wins y on y.twin = c.win_id and y.deleted_at is null) tw
        from leads l where l.assigned_rep_id = p_agent and l.outcome = 'sold' and l.lead_type <> 'cancellation' and coalesce((select f.at from deal_facts() f where f.lead_id = l.id), l.outcome_at, l.created_at) >= p_since and not exists (select 1 from deal_facts() f where f.lead_id = l.id and f.waiting)
      union all
      select 'p:' || c.id, coalesce((select f.at from deal_facts() f where f.policy_id = c.id), c.created_at), c.sale_ap, nullif(btrim(c.carrier_name), ''), nullif(btrim(coalesce(c.sale_product, c.product_name)), ''), nullif(btrim(concat_ws(' ', c.client_first_name, c.client_last_name)), ''), c.id,
             coalesce((select x.sale from call_sheets x where x.agent_id = p_agent and x.policy_id = c.id and x.status = 'sold' order by x.done_at desc limit 1), deal_sale(p_agent, null, c.id)),
             (select jsonb_agg(jsonb_build_object('k', 'w:' || y.id, 'draft', y.draft_date)) from (select x.win_id from call_sheets x where x.agent_id = p_agent and x.policy_id = c.id and x.status = 'sold' union select d.win_id from deals d where d.agent_id = p_agent and d.policy_id = c.id and d.status = 'approved') x join team_wins y on y.twin = x.win_id and y.deleted_at is null)
        from policies c where c.agent_id = p_agent and c.sale_ap is not null and c.archived_at is null and c.status::text not in ('Follow-up', 'Not Interested') and coalesce((select f.at from deal_facts() f where f.policy_id = c.id), c.created_at) >= p_since and not exists (select 1 from deal_facts() f where f.policy_id = c.id and f.waiting)) q;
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
end $function$;
CREATE OR REPLACE FUNCTION public.pay_of(p_agent uuid, p_month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION public.my_pay_set(p jsonb, p_month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION public.my_pay_products(p_carrier text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c text := pay_car(p_carrier);
begin
  perform pay_me();
  return coalesce((select jsonb_agg(x.product order by x.product) from (select distinct r.product from pay_rates r where r.carrier = c) x), '[]'::jsonb);
end $function$;
CREATE OR REPLACE FUNCTION public.my_pay_mark(p_key text, p jsonb, p_month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION public.pay_look(p_agent uuid, p_why text, p_month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION public.pay_forget(p uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin update pay_people set real_at = null, updated_at = now() where agent_id = p; delete from pay_slips where agent_id = p; delete from pay_balances where agent_id = p; end $function$;
CREATE OR REPLACE FUNCTION public.pay_erase(p uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin perform pay_forget(p); delete from pay_marks where agent_id = p; delete from pay_people where agent_id = p; end $function$;
CREATE OR REPLACE FUNCTION public.pay_left_team()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin if tg_op = 'DELETE' or new.team_id is distinct from old.team_id or new.agent_id is distinct from old.agent_id then perform pay_forget(old.agent_id); end if; return null; end $function$;
CREATE OR REPLACE FUNCTION public.pay_account_gone()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin perform pay_erase(new.id); delete from pay_looks where agent_id = new.id; return null; end $function$;
CREATE OR REPLACE FUNCTION public.my_pay_real(p_yes boolean, p_month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := case when p_yes is true then pay_me() else auth.uid() end;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_yes is true then
    if not exists (select 1 from pay_teams where team_id = pay_team_of(me) and real_on) then raise exception 'That isn’t open for your team yet' using errcode = 'P0001'; end if;
    insert into pay_people (agent_id, real_at) values (me, now()) on conflict (agent_id) do update set real_at = excluded.real_at, updated_at = now();
  else perform pay_forget(me); end if;
  return pay_of(me, p_month);
end $function$;
CREATE OR REPLACE FUNCTION public.my_pay_erase(p_month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ declare me uuid := auth.uid(); begin if me is null then raise exception 'Sign in first' using errcode = '42501'; end if; perform pay_erase(me); return pay_of(me, p_month); end $function$;
CREATE OR REPLACE FUNCTION public.door_take(p_team uuid, p_kind text, p_run text, p_day date, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t door_teams; rid uuid; n int := jsonb_array_length(p -> 'items'); st text; x jsonb; word text := case p_kind when 'contracting' then 'contracting' when 'onboarding' then 'onboarding' when 'policies' then 'policy' else 'calls' end;
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || p_team));   -- P1264
  select * into t from door_teams where team_id = p_team for update;
  if t.team_id is null or not t.is_on then raise exception 'off' using errcode = 'P0001'; end if;
  st := case when nullif(p ->> 'odd', '') is not null then 'odd' when n > 0 and coalesce((t.oks ->> p_kind)::int, 0) < 3 then 'waiting' else 'saved' end;
  insert into door_runs (team_id, kind, run, day, status, got, odd, items, found, seen, notes)
  values (p_team, p_kind, p_run, p_day, st, coalesce((p ->> 'got')::int, 0), left(nullif(p ->> 'odd', ''), 300), p -> 'items', array(select jsonb_array_elements_text(p -> 'found')::uuid), case when jsonb_typeof(p -> 'seen') = 'array' then array(select jsonb_array_elements_text(p -> 'seen')) end, coalesce(p -> 'notes', '[]'::jsonb))
  on conflict (team_id, kind, run) do nothing returning id into rid;
  if rid is null then return jsonb_build_object('ok', true, 'result', 'already had this run, nothing changed'); end if;
  -- a newer one of the same kind takes the place of one still waiting
  update door_runs set status = 'replaced', settled_at = now(), items = '[]' where team_id = p_team and kind = p_kind and id <> rid and (status = 'odd' or (status = 'waiting' and st <> 'odd'));
  if st <> 'odd' then
    for x in select * from jsonb_array_elements(coalesce(p -> 'asks', '[]'::jsonb)) limit 60 loop
      insert into door_asks as a (team_id, key, name, npn, options, who, rows) values (p_team, x ->> 'key', left(x ->> 'name', 120), x ->> 'npn', array(select jsonb_array_elements_text(x -> 'options')::uuid), array(select jsonb_array_elements_text(coalesce(x -> 'who', '[]'::jsonb))::uuid), jsonb_build_object(p_kind, jsonb_build_object('day', p_day, 'row', x -> 'row')))
      on conflict (team_id, key, coalesce(npn, '')) do update set options = excluded.options, who = excluded.who, rows = a.rows || excluded.rows, at = now() where a.status = 'open';
    end loop;
    for x in select * from jsonb_array_elements(coalesce(p -> 'others', '[]'::jsonb)) limit 500 loop
      insert into door_others as o (team_id, key, npn, name, status) values (p_team, x ->> 'key', coalesce(x ->> 'npn', ''), left(x ->> 'name', 120), left(x ->> 'status', 40))
      on conflict (team_id, key, npn) do update set name = excluded.name, status = coalesce(excluded.status, o.status), seen_at = now();
    end loop;
    -- known by name alone, and by name and license number: one line
    delete from door_others o where o.team_id = p_team and (o.seen_at < now() - interval '30 days' or (o.npn = '' and exists (select 1 from door_others z where z.team_id = p_team and z.key = o.key and z.npn <> '')));
    update door_teams set last = last || jsonb_build_object(p_kind, now()), stopped = null where team_id = p_team;
    update door_teams set alerted_at = null where team_id = p_team and not exists (select 1 from jsonb_each_text(last) e where e.value::timestamptz between now() - interval '7 days' and now() - interval '26 hours');
  end if;
  if st = 'saved' then perform door_save(rid);
  elsif st = 'waiting' then perform door_tell(p_team, 'Eterna is ready to update ' || n || case when p_kind = 'policies' then case when n = 1 then ' policy' else ' policies' end when n = 1 then ' person' else ' people' end, 'Look at the ' || word || ' changes and tap Save. After 3 it saves by itself.', 'eterna_ok:' || rid);
  else perform door_tell(p_team, 'An Eterna update looks wrong, so it’s waiting', p ->> 'odd', 'eterna_odd:' || rid); end if;
  return jsonb_build_object('ok', true, 'result', case st when 'saved' then 'saved' when 'waiting' then 'waiting for an OK in Ohvara' else 'held for a look in Ohvara: ' || (p ->> 'odd') end,
    'rows', (p ->> 'got')::int, 'changes', n, 'notes', coalesce(p -> 'notes', '[]'::jsonb));
end; $function$;
CREATE OR REPLACE FUNCTION public.door_save(p_run uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r door_runs; i jsonb; one jsonb; bef jsonb := '[]';
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || (select team_id from door_runs where id = p_run)));   -- P1264
  select * into r from door_runs where id = p_run for update;
  perform pg_advisory_xact_lock(hashtext('team_people:' || r.team_id));
  if r.kind = 'policies' then bef := save_run(r.id); r.items := '[]'; end if;
  for i in select * from jsonb_array_elements(r.items) loop
    one := door_apply(r.team_id, r.kind, r.day, (i ->> 'p')::uuid, i -> 'row', i -> 'words', r.id);
    if one is not null then bef := bef || jsonb_build_array(one); end if;
  end loop;
  update door_runs set status = 'saved', before = bef, prev_import = door_stamp(r.team_id, r.kind, r.at), settled_at = now(), settled_by = auth.uid() where id = r.id;
  if r.kind = 'calls' then perform door_week_news(r.team_id, r.day); end if;
end; $function$;
CREATE OR REPLACE FUNCTION public.door_run_undo(p_run uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r door_runs; x jsonb; p team_people; b jsonb; k text; kept int := 0; ik text; hit boolean;
begin
  perform door_admin_only();
  perform pg_advisory_xact_lock(hashtext('team_people:' || (select team_id from door_runs where id = p_run)));   -- P1264
  select * into r from door_runs where id = p_run for update;
  if r.id is null or r.status <> 'saved' then raise exception 'That one is already undone' using errcode = 'P0001'; end if;
  if exists (select 1 from door_runs z where z.team_id = r.team_id and z.kind = r.kind and z.status = 'saved' and z.at > r.at) then raise exception 'A newer update was saved after it. Undo that one first' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || r.team_id));
  for x in select * from jsonb_array_elements(coalesce(r.before, '[]'::jsonb)) loop
    if r.kind = 'policies' then kept := kept + save_undo(x, r.id)::int; continue; end if;
    select * into p from team_people where id = (x ->> 'p')::uuid for update;
    if p.id is null then continue; end if;
    b := '{}'; hit := false;
    for k in select jsonb_object_keys(x -> 'a') loop
      if to_jsonb(p) -> k is not distinct from x -> 'a' -> k then b := b || jsonb_build_object(k, x -> 'b' -> k); else hit := true; end if;
    end loop;
    if hit then kept := kept + 1; end if;
    if b <> '{}'::jsonb then
      update team_people t set npn = q.npn, email = q.email, program = q.program, states = q.states, carriers = q.carriers, eterna = nullif(q.eterna, 'null'::jsonb), stats = nullif(q.stats, 'null'::jsonb), updated_at = now()
        from jsonb_populate_record(p, b) q where t.id = p.id;
      if r.kind <> 'calls' then perform team_people_say(p.id, auth.uid(), (select full_name from profiles where id = auth.uid()), 'import', 'Eterna’s update was undone'); end if;
    end if;
    if x ? 'day' then
      delete from team_call_days where person_id = p.id and day = (x ->> 'day')::date and run_id = r.id;
      if found and jsonb_typeof(x -> 'was') = 'object' then insert into team_call_days select * from jsonb_populate_record(null::team_call_days, x -> 'was') on conflict do nothing; end if;
    end if;
  end loop;
  ik := case r.kind when 'calls' then 'agent360' else r.kind end;
  update team_tracker_settings set imports = case when r.prev_import is null or jsonb_typeof(r.prev_import) <> 'object' then imports - ik else imports || jsonb_build_object(ik, r.prev_import) end where team_id = r.team_id;
  update door_runs set status = 'undone', settled_at = now(), settled_by = auth.uid(), before = null, items = '[]' where id = r.id;
  update door_teams set oks = oks - r.kind where team_id = r.team_id;   -- something was wrong: the next 3 wait again
  return jsonb_build_object('kept', kept, 'teams', door_admin());
end; $function$;
CREATE OR REPLACE FUNCTION public.door_run_answer(p_run uuid, p_save boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r door_runs;
begin
  perform door_admin_only();
  perform pg_advisory_xact_lock(hashtext('team_people:' || (select team_id from door_runs where id = p_run)));   -- P1264
  perform 1 from door_teams where team_id = (select team_id from door_runs where id = p_run) for update;
  select * into r from door_runs where id = p_run for update;
  if r.id is null or r.status not in ('waiting', 'odd') then raise exception 'A newer update took its place' using errcode = 'P0001'; end if;
  if p_save is true then
    perform door_save(r.id);
    update door_teams set oks = oks || jsonb_build_object(r.kind, coalesce((oks ->> r.kind)::int, 0) + 1), last = last || jsonb_build_object(r.kind, greatest(r.at, (last ->> r.kind)::timestamptz)) where team_id = r.team_id;
  else update door_runs set status = 'skipped', settled_at = now(), settled_by = auth.uid(), items = '[]' where id = r.id; end if;
  return door_admin();
end; $function$;
CREATE OR REPLACE FUNCTION public.door_ask_answer(p_ask uuid, p_person uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tid uuid := team_tracker_scope(); a door_asks; b door_asks; k text; v jsonb; who text; me uuid := p_person;
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));   -- P1264
  select * into a from door_asks where id = p_ask and team_id = tid for update;
  if a.id is null or a.status <> 'open' then raise exception 'Someone already answered that' using errcode = 'P0001'; end if;
  if p_person is not null and p_person = any (a.who) then
    -- P1283: on the team in Ohvara but not on the Agents page. Their row starts now, so what Eterna says about them has a place.
    select id into me from team_people where team_id = tid and agent_id = p_person and out is null order by created_at limit 1;
    if me is null then
      insert into team_people (team_id, agent_id, name, phone, email, npn, step, step_at, step_dates, confirmed_at, confirmed_by)
      select tid, p.id, left(btrim(p.full_name), 120), p.phone, p.email, coalesce(nullif(btrim(p.npn), ''), a.npn), 'selling', m.joined_at, jsonb_build_object('selling', m.joined_at), now(), (select full_name from profiles where id = auth.uid())
        from profiles p join agent_team_members m on m.agent_id = p.id and m.team_id = tid where p.id = p_person and coalesce(p.is_active, true) returning id into me;
    end if;
    if me is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  elsif p_person is not null and not (p_person = any (a.options) and exists (select 1 from team_people where id = p_person and team_id = tid and out is null)) then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = auth.uid();
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  update door_asks set status = 'answered', person_id = me, by_id = auth.uid(), answered_at = now(), rows = '{}' where id = a.id;
  -- P1283: one part of Eterna has the license number, another only the name. The same name is asked once and settled once.
  for b in select * from door_asks where team_id = tid and key = a.key and status = 'open' and (npn is null or a.npn is null) for update loop
    a.rows := b.rows || a.rows;
    update door_asks set status = 'answered', person_id = me, by_id = auth.uid(), answered_at = now(), rows = '{}' where id = b.id;
    if p_person is null then insert into door_others (team_id, key, npn, name) values (tid, b.key, coalesce(b.npn, ''), b.name) on conflict do nothing;
    else delete from door_others where team_id = tid and key = b.key and npn = coalesce(b.npn, ''); end if;
  end loop;
  if p_person is null then
    insert into door_others (team_id, key, npn, name) values (tid, a.key, coalesce(a.npn, ''), a.name) on conflict do nothing;
  else
    delete from door_others where team_id = tid and key = a.key and npn = coalesce(a.npn, '');
    perform team_people_say(me, auth.uid(), who, 'note', 'Is ' || a.name || ' in Eterna');
    -- what Eterna said about that name, saved now (only a kind that already saves by itself; the rest comes with the next OK)
    for k, v in select * from jsonb_each(a.rows) loop
      if k in ('contracting', 'onboarding', 'calls') and coalesce((select (oks ->> k)::int from door_teams where team_id = tid), 0) >= 3 then perform door_apply(tid, k, (v ->> 'day')::date, me, v -> 'row', jsonb_build_array('From Eterna'), null); end if;
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end; $function$;
CREATE OR REPLACE FUNCTION public.door_ctx(p_team uuid, p_kind text, p_run text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('again', exists (select 1 from door_runs where team_id = p_team and kind = p_kind and run = p_run),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'aliases', to_jsonb(aliases), 'npn', npn, 'phone', phone, 'email', email, 'program', program, 'states', to_jsonb(states), 'carriers', carriers, 'eterna', eterna, 'out', out)) from team_people where team_id = p_team), '[]'::jsonb),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'npn', npn, 'person_id', person_id)) from door_asks where team_id = p_team and status = 'answered'), '[]'::jsonb),
    'leaders', coalesce((select jsonb_agg(full_name) from profiles where id in (select team_leaders(p_team))), '[]'::jsonb),
    -- P1283: on the team in Ohvara, but no row on the Agents page (a leader can be one): only ever offered in a question
    'team', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name)) from agent_team_members m join profiles p on p.id = m.agent_id and coalesce(p.is_active, true) and p.deleted_at is null
                       where m.team_id = p_team and coalesce(btrim(p.full_name), '') <> '' and not exists (select 1 from team_people x where x.team_id = p_team and x.agent_id = p.id)), '[]'::jsonb),
    'last', coalesce((select to_jsonb(found) from door_runs where team_id = p_team and kind = p_kind and status = 'saved' order by at desc limit 1), '[]'::jsonb))
$function$;
CREATE OR REPLACE FUNCTION public.door_admin()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform door_admin_only();
  return coalesce((select jsonb_agg(jsonb_build_object('team', t.id, 'name', t.name, 'test', coalesce(t.is_test, false), 'on', coalesce(d.is_on, false), 'documents', exists (select 1 from handbook_fed(t.id)), 'key', case when d.key_hash is not null then jsonb_build_object('ends', d.key_ends, 'at', d.key_at) end,
      'saving', coalesce((select is_on from save_teams z where z.team_id = t.id), false), 'retention', coalesce((select is_on from retention_teams z where z.team_id = t.id), false), 'hook', d.hook_url is not null and d.hook_key is not null, 'oks', coalesce(d.oks, '{}'::jsonb), 'last', coalesce(d.last, '{}'::jsonb), 'stopped', d.stopped, 'chat', d.chat, 'left', 3 - (select count(*) from unnest(d.refreshed) r where r > now() - interval '1 day'),
      'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'at', r.at, 'status', r.status, 'got', r.got, 'odd', r.odd, 'notes', r.notes, 'n', jsonb_array_length(r.items),
          'items', case when r.status in ('waiting', 'odd', 'saved') then (select jsonb_agg(jsonb_build_object('name', i ->> 'name', 'words', i -> 'words')) from jsonb_array_elements(r.items) i) end,
          'undo', r.status = 'saved' and r.before is not null and jsonb_array_length(r.before) > 0 and not exists (select 1 from door_runs z where z.team_id = r.team_id and z.kind = r.kind and z.status = 'saved' and z.at > r.at)) order by r.at desc)
        from (select * from door_runs where team_id = t.id and status <> 'replaced' order by at desc limit 12) r), '[]'::jsonb),
      'others', coalesce((select jsonb_agg(jsonb_build_object('name', o.name, 'npn', nullif(o.npn, ''), 'status', o.status, 'at', o.seen_at) order by o.name) from door_others o where o.team_id = t.id), '[]'::jsonb)) order by coalesce(t.is_test, false), t.created_at)
    from agent_teams t left join door_teams d on d.team_id = t.id where t.kind = 'house' and t.active), '[]'::jsonb);
end; $function$;
CREATE OR REPLACE FUNCTION public.pay_take(p_team uuid, p_run text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION public.pay_real_set(p_team uuid, p_on boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform pay_row(p_team); perform pay_owner_only();
  update pay_teams set real_on = p_on is true, stopped = null, key_hash = case when p_on is true then key_hash end, key_ends = case when p_on is true then key_ends end, key_at = case when p_on is true then key_at end where team_id = p_team;
  if p_on is not true then
    perform pay_forget(m.agent_id) from agent_team_members m where m.team_id = p_team;
  end if;
  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values) values (auth.uid(), (select full_name from profiles where id = auth.uid()), 'pay_real_set', case when p_on is true then 'pay_real_on' else 'pay_real_off' end, 'pay_teams', p_team::text, '{}'::jsonb);
  return pay_admin();
end $function$;
CREATE OR REPLACE FUNCTION public.pay_admin()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION public.deal_read(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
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
end; $function$;
CREATE OR REPLACE FUNCTION public.deal_submit(p_id uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$;
CREATE OR REPLACE FUNCTION public.deal_change(p_id uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$;
CREATE OR REPLACE FUNCTION public.deal_sale_follow()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$;
CREATE OR REPLACE FUNCTION public.call_sheet_sale_follow()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$;
CREATE OR REPLACE FUNCTION public.team_sales_all(p_team uuid)
 RETURNS TABLE(agent uuid, at timestamp with time zone, ap numeric, carrier text, product text, sources text[], win_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with f as materialized (select * from deal_facts()),   -- P1282
  p as (
    select 'L' || l.id pid, l.assigned_rep_id agent, coalesce(f.at, l.outcome_at, l.created_at) at, l.sale_ap ap,
           nullif(btrim(l.sale_carrier), '') carrier, nullif(btrim(l.sale_product), '') product
      from leads l join agent_team_members m on m.agent_id = l.assigned_rep_id and m.team_id = p_team left join f on f.lead_id = l.id
     where l.outcome = 'sold' and l.lead_type <> 'cancellation' and f.waiting is not true
    union all
    select 'P' || c.id, c.agent_id, coalesce(f.at, c.created_at), c.sale_ap, nullif(btrim(c.carrier_name), ''), nullif(btrim(coalesce(c.sale_product, c.product_name)), '')
      from policies c join agent_team_members m on m.agent_id = c.agent_id and m.team_id = p_team left join f on f.policy_id = c.id
     where c.sale_ap is not null and f.waiting is not true and c.archived_at is null and c.status::text not in ('Follow-up', 'Not Interested', 'Not Approved')),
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
  select p.agent, coalesce(w.at, p.at), p.ap, coalesce(p.carrier, w.carrier), coalesce(p.product, w.product),
         case when w.id is null then array['portal'] else array['portal', 'whatsapp'] end, w.id
    from p left join pair on pair.pid = p.pid left join w on w.id = pair.wid
  union all
  select w.agent, w.at, w.ap, w.carrier, w.product, array['whatsapp'], w.id
    from w where not exists (select 1 from pair where pair.wid = w.id)
$function$;
grant execute on function public.pay_open(text), public.pay_stop(uuid, text) to service_role; grant execute on function public.pay_key_new(uuid) to authenticated;
drop index if exists public.pay_rates_flat;
drop function if exists public.pay_hold(uuid, jsonb), public.pay_unhold(uuid), public.pay_apply(uuid), public.pay_unapply(uuid), public.pay_ask(uuid), public.pay_real_ok(uuid), public.pay_door(uuid), public.pay_bot(uuid), public.pay_fit_slips(), public.pay_match(text, text, text, text, date), public.pay_flat(text), public.pay_plain(text), public.pay_person(uuid, uuid), public.pay_who(uuid), public.pay_is_owner(uuid), public.pay_untie(uuid),
  public.pay_ran(uuid), public.pay_tell(uuid, text, text, text), public.pay_level_in(uuid, date, integer, text), public.pay_tie_yes(uuid, text, uuid, uuid), public.pay_tie_in(uuid, jsonb), public.pay_spellings(text[], jsonb), public.pay_readable(uuid), public.pay_said(uuid, uuid, text, text, text), public.pay_who_set(uuid, boolean);
drop table if exists public.pay_held, public.pay_products, public.pay_policies, public.pay_names, public.pay_ties;
alter table public.pay_people drop constraint if exists pay_people_eterna_check, drop column if exists eterna, drop column if exists eterna_no, drop column if exists read_on;
-- who turned Eterna's payments off is never forgotten: a mark that's on no deal, which 413 reads when it's put in again
insert into public.pay_marks (agent_id, key, fine_of, updated_at) select agent_id, 's:00000000-0000-0000-0000-000000000000', 'real_off', real_off from public.pay_people where real_off is not null on conflict (agent_id, key) do update set fine_of = 'real_off', updated_at = excluded.updated_at;
alter table public.pay_people drop column if exists real_off;
alter table public.pay_carriers drop column if exists self;
alter table public.pay_fit drop constraint if exists pay_fit_fails_check, drop column if exists fails;
alter table public.pay_teams drop column if exists real_seen;
alter table public.pay_slips drop constraint if exists pay_slips_rate_check, drop column if exists rate, drop column if exists split;
drop index if exists public.pay_runs_of; alter table public.pay_runs drop column if exists of_run, drop column if exists agent_id, drop column if exists part, drop column if exists wait, drop column if exists sure;
drop index if exists public.pay_rates_flat;
alter table public.pay_rules drop constraint if exists pay_rules_kind_check, drop constraint if exists pay_rules_val_check;
alter table public.pay_rules add constraint pay_rules_kind_check check (kind in ('advance', 'reserve', 'lag', 'bank', 'override')), add constraint pay_rules_val_check check (val between 0 and 1000);
alter table public.deals drop constraint if exists deals_product_check; alter table public.deals add constraint deals_product_check check (length(product) <= 60);
select public.pay_fit_run();
commit;
