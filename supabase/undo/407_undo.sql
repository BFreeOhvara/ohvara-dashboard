-- 407_undo.sql — takes 407_p1282_submit_deal.sql back out. Every function it changed is put back as it was on live on Dec 29, 2026.
-- Deals already submitted stay as what they made: the lead marked Sold, the client, the Discord card. Only the list of deals and the
-- WhatsApp list go. A deal still waiting on the carrier would then count, so those come down first.
begin;
select cron.unschedule(jobid) from cron.job where jobname = 'deal-tick';
drop trigger if exists deal_sale_follow on public.leads;
drop trigger if exists deal_sale_follow on public.policies;
drop trigger if exists deal_typed on public.team_wins;
drop trigger if exists deal_win_gone on public.team_wins;
drop trigger if exists deals_account_gone on public.profiles;
update public.leads l set sale_ap = null from public.deals d where d.lead_id = l.id and d.status = 'waiting';
update public.policies c set sale_ap = null from public.deals d where d.policy_id = c.id and d.lead_id is null and d.status = 'waiting';
update public.team_wins w set deleted_at = now(), deleted_why = 'admin' from public.deals d where d.win_id = w.id and d.status = 'waiting' and w.deleted_at is null;
CREATE OR REPLACE FUNCTION public.team_sales_all(p_team uuid)
 RETURNS TABLE(agent uuid, at timestamp with time zone, ap numeric, carrier text, product text, sources text[], win_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  select p.agent, coalesce(w.at, p.at), p.ap, coalesce(p.carrier, w.carrier), coalesce(p.product, w.product),
         case when w.id is null then array['portal'] else array['portal', 'whatsapp'] end, w.id
    from p left join pair on pair.pid = p.pid left join w on w.id = pair.wid
  union all
  select w.agent, w.at, w.ap, w.carrier, w.product, array['whatsapp'], w.id
    from w where not exists (select 1 from pair where pair.wid = w.id)
$function$
;
CREATE OR REPLACE FUNCTION public.my_sales()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('lead_id', l.id, 'ap', l.sale_ap, 'carrier', l.sale_carrier,
                                               'product', l.sale_product, 'at', coalesce(l.outcome_at, l.created_at))), '[]'::jsonb)
    from leads l
   where auth.uid() is not null and l.assigned_rep_id = auth.uid() and l.outcome = 'sold'
$function$
;
CREATE OR REPLACE FUNCTION public.team_stats(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        'dialer', dialer_stats_for(p.id, since),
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
end; $function$
;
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
end $function$
;
CREATE OR REPLACE FUNCTION public.team_win_sync(p_team uuid, p_msg text, p_sender text, p_sender_name text, p_posted_at timestamp with time zone, p_deals jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tid uuid := team_bot_team(p_team); d jsonb; i int := 0; mid text; old team_wins; nw team_wins;
        st text; out jsonb := '[]'::jsonb; nm text := left(nullif(btrim(p_sender_name), ''), 60);
        car text; prod text; amt numeric; dr date; at timestamptz := coalesce(p_posted_at, now());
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
    dr := case when (d->>'draft') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then (d->>'draft')::date end;
    amt := case when (d->>'ap') ~ '^[0-9]+(\.[0-9]+)?$' and (d->>'ap')::numeric > 0 and (d->>'ap')::numeric < 1000000
                then round((d->>'ap')::numeric, 2) end;
    select * into old from team_wins where source = 'whatsapp' and source_msg_id = mid for update;
    if old.id is null then
      insert into team_wins (team_id, source_msg_id, sender_key, sender_name, carrier, product, ap, draft_date, posted_at)
      values (tid, mid, p_sender, nm, car, prod, amt, dr, at) returning * into nw;
      st := 'new';
    elsif old.deleted_at is not null and old.deleted_why in ('leader', 'admin') then
      nw := old; st := 'deleted';
    elsif old.deleted_at is null and old.carrier is not distinct from car and old.product is not distinct from prod and old.ap is not distinct from amt
          and old.draft_date is not distinct from dr then
      nw := old; st := 'same';
    else
      update team_wins set carrier = car, product = prod, ap = amt, draft_date = dr, sender_name = coalesce(nm, sender_name),
                           deleted_at = null, deleted_by = null, deleted_why = null, updated_at = now()
       where id = old.id returning * into nw;
      st := case when old.deleted_at is null then 'changed' else 'new' end;
      if st = 'new' and nw.discord_state = 'gone' then
        update team_wins set discord_state = 'pending', discord_message_id = null where id = nw.id returning * into nw;
      end if;
    end if;
    if nw.twin is not null and nw.discord_message_id is null then st := 'same'; end if;   -- P1241: the call sheet's card says it
    out := out || jsonb_build_array(team_win_json(nw) || jsonb_build_object('state', st));
  end loop;

  for old in select * from team_wins where source = 'whatsapp' and deleted_at is null
                and left(source_msg_id, length(p_msg) + 1) = p_msg || '#'
                and substr(source_msg_id, length(p_msg) + 2) ~ '^[0-9]{1,3}$'
                and substr(source_msg_id, length(p_msg) + 2)::int > i loop
    update team_wins set deleted_at = now(), deleted_why = 'edited', updated_at = now() where id = old.id returning * into nw;
    out := out || jsonb_build_array(team_win_json(nw) || jsonb_build_object('state', 'gone'));
  end loop;
  return out;
end; $function$
;
drop function if exists public.my_deals(), public.my_team_place(), public.deal_submit(uuid,jsonb), public.deal_approved(uuid,date), public.deal_change(uuid,jsonb), public.deal_take_back(uuid), public.deal_get(uuid),
  public.deal_wa_next(text,text,text), public.deal_wa_done(uuid,text,text,text), public.deal_tick(), public.deal_sale_follow(), public.deal_typed(), public.deal_win_gone(), public.deals_account_gone(),
  public.deal_sale(uuid,uuid,uuid), public.deal_facts(), public.deal_mine(uuid), public.deal_read(jsonb), public.deal_wa_put(public.deals), public.deal_json(public.deals), public.deal_wa_text(public.deals),
  public.deal_me(), public.deal_team(uuid), public.deal_ssn(text), public.deal_serves(uuid);
drop table if exists public.deal_wa, public.deal_tips, public.deals, public.deal_teams;
update public.team_wins set deleted_why = 'sender' where deleted_why = 'agent';
alter table public.team_wins drop constraint if exists team_wins_deleted_why_check;
alter table public.team_wins add constraint team_wins_deleted_why_check check (deleted_why is null or deleted_why in ('leader', 'admin', 'sender', 'edited'));
delete from public.team_bot_state where key = 'deal_wa_full';
delete from public.notifications where type = 'deal';
delete from public.notification_types where type = 'deal';
commit;
