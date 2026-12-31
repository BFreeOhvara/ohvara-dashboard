-- Undo for 417 (P1286: Team Leaders see an agent's pay). Run whole. Put the page back first (git revert), so nobody has a Team tab that opens nothing, and the server
-- functions eterna-door and athena of before P1286 (git show <the commit before P1286>:supabase/functions/…; eterna-door is deployed with --no-verify-jwt).
--
-- After it a leader sees only their own pay again, and only an account's payments are read. What was read for somebody without an account goes with it: their level and
-- their payments. Eterna still has both, and running 417 again brings them back with the next read. An account's own level, fixes and payments aren't touched.
-- The bell that said their leaders can see the page goes too: it isn't true any more.
begin;
set local lock_timeout = '4s';
lock table public.team_people, public.pay_slips, public.pay_runs, public.pay_held in access exclusive mode;   -- all at once, so it can't get stuck halfway
do $do$
declare r record; d text;
begin
  for r in select * from (values
    (20, 'public.pay_account_gone()', $b$begin perform pay_left_note(new.id, null, true); perform pay_erase(new.id);$b$, $a$begin perform pay_erase(new.id);$a$),
    (19, 'public.pay_left_team()', $b$    perform pay_left_note(old.agent_id, old.team_id, false);   -- P1286
    perform pay_forget(old.agent_id); delete from pay_policies$b$, $a$    perform pay_forget(old.agent_id); delete from pay_policies$a$),
    (18, 'public.pay_deals(uuid, uuid, uuid, date)', $b$or x.sender_key = any (array(select unnest(b_.sender_keys) from team_people b_ where b_.team_id = p_team and (p_agent is null and b_.id = p_person or p_agent is not null and p_person is not null and b_.id in (select z_.person from pay_tied(p_team) z_ where z_.agent = p_agent)))) and team_sender_agent(p_team, x.sender_key) is null))$b$, $a$or p_agent is null and team_sender_agent(p_team, x.sender_key) is null and x.sender_key in (select unnest(sender_keys) from team_people where id = p_person and team_id = p_team)))$a$),
    (17, 'public.pay_erase(uuid)', $b$jsonb_array_elements(h.was) x where x ->> 'a' is distinct from p::text)$b$, $a$jsonb_array_elements(h.was) x where x ->> 'a' <> p::text)$a$),
    (16, 'public.pay_deals(uuid, uuid, uuid, date)', $b$z.team_id = y.team_id and (z.person_id = p_person or p_person is not null and z.person_id in (select b_.person from pay_tied(p_team) b_ where b_.agent = p_agent)) and z.key = y.key)$b$, $a$z.team_id = y.team_id and z.person_id = p_person and z.key = y.key)$a$),
    (15, 'public.pay_deals(uuid, uuid, uuid, date)', $b$y.key = x.key and y.agent_id is distinct from coalesce(q.agent_id, p_agent))$b$, $a$y.key = x.key and y.agent_id is distinct from q.agent_id)$a$),
    (14, 'public.pay_deals(uuid, uuid, uuid, date)', $b$(p_agent is not null and (q.agent_id = p_agent or p_person is not null and q.id in (select b_.person from pay_tied(p_team) b_ where b_.agent = p_agent)) or p_agent is null and q.id = p_person)$b$, $a$(p_agent is not null and q.agent_id = p_agent or p_agent is null and q.id = p_person)$a$),
    (13, 'public.pay_admin()', $b$        'more', (select jsonb_build_object('levels', count(*) filter (where y.levels <> '[]'::jsonb), 'read', count(*) filter (where y.real_at is not null)) from pay_lead_people(t.id) l join pay_persons y on y.person_id = l.person where l.agent is null),   -- P1286: without an account
        'off', (select count(*) from agent_team_members m$b$, $a$        'off', (select count(*) from agent_team_members m$a$),
    (12, 'public.pay_admin()', $b$having count(z.who) > 0$b$, $a$having count(z.agent_id) > 0$a$),
    (11, 'public.pay_admin()', $b$count(distinct z.who) people, sum(z.rows) filter (where z.who is not null) rows, sum(z.fresh) fresh, sum(z.left_out) filter (where z.who is not null) left_out$b$, $a$count(distinct z.agent_id) people, sum(z.rows) filter (where z.agent_id is not null) rows, sum(z.fresh) fresh, sum(z.left_out) filter (where z.agent_id is not null) left_out$a$),
    (10, 'public.account_clear_person(uuid, profiles, boolean)', $b$  delete from team_call_days where person_id = p.id;
  perform pay_person_gone(p.id);   -- P1286$b$, $a$  delete from team_call_days where person_id = p.id;$a$),
    (9, 'public.pay_real_set(uuid, boolean)', $b$and p_team = agent_team_ours()) w; perform pay_person_forget(q.id) from team_people q where q.team_id = p_team; end if;$b$, $a$and p_team = agent_team_ours()) w; end if;$a$),
    (8, 'public.pay_forget(uuid)', $b$delete from pay_runs where agent_id = p;
  perform pay_person_forget(q.id) from team_people q where q.agent_id = p or q.agent_id is null and exists (select 1 from pay_ties k where k.agent_id = p and k.team_id = q.team_id and k.status <> 'no' and k.npn = q.npn);   -- P1286, also a second row that is them$b$, $a$delete from pay_runs where agent_id = p;$a$),
    (7, 'public.pay_unapply(uuid)', $b$    elsif x ->> 't' = 'person' then perform pay_person_back(x);   -- P1286
    elsif x ->> 't' = 'tie' then$b$, $a$    elsif x ->> 't' = 'tie' then$a$),
    (6, 'public.pay_apply(uuid)', $b$set who = '[]', products = '[]', own = '[]', levels = '[]', was$b$, $a$set who = '[]', products = '[]', own = '[]', was$a$),
    (5, 'public.pay_apply(uuid)', $b$loop kept := kept || pay_tie_in(p_run, x); end loop;
  for x in select * from jsonb_array_elements(h.levels) loop o := pay_person_in(p_run, x); if o is not null then kept := kept || jsonb_build_array(o); end if; end loop;   -- P1286$b$, $a$loop kept := kept || pay_tie_in(p_run, x); end loop;$a$),
    (4, 'public.pay_apply(uuid)', $b$  perform pay_persons_tidy((select run_.team_id from door_runs run_ where run_.id = p_run));   -- P1286: whoever isn't on the team or in Eterna any more
  select * into h from pay_held where run_id = p_run for update; if h.run_id is null then return; end if;$b$, $a$  select * into h from pay_held where run_id = p_run for update; if h.run_id is null then return; end if;$a$),
    (3, 'public.pay_hold(uuid, jsonb)', $b$coalesce(x ->> 'car', '') <> '');
  perform pay_hold_levels(r.id, p -> 'levels');   -- P1286$b$, $a$coalesce(x ->> 'car', '') <> '');$a$),
    (2, 'public.pay_deals(uuid, uuid, uuid, date)', $b$'eprod', b ->> 'eprod', 'tprod', b ->> 'tprod', 'sh', b -> 'sh',$b$, $a$'eprod', b ->> 'eprod', 'sh', b -> 'sh',$a$),
    (1, 'public.pay_deals(uuid, uuid, uuid, date)', $b$where y.item_id = x.id and y.agent_id = p_agent), 'tprod', x.product, 'sh',$b$, $a$where y.item_id = x.id and y.agent_id = p_agent), 'sh',$a$)) v(i, fn, a, b) order by i desc loop
    r.a := replace(r.a, chr(13), ''); r.b := replace(r.b, chr(13), '');   -- git writes this file with Windows line endings on some computers: without this it would skip what it can't find, and say nothing
    d := replace(pg_get_functiondef(r.fn::regprocedure), chr(13), ''); continue when position(r.a in d) = 0 and position(r.b in d) > 0;
    if position(r.a in d) = 0 then raise exception 'P1286 undo: % changed since (%)', r.fn, r.i; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $do$;
CREATE OR REPLACE FUNCTION public.pay_ask(p_team uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('on', coalesce((select t.is_on and t.real_on from pay_teams t where t.team_id = p_team), false),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'aliases', to_jsonb(r.names), 'owner', r.owner, 'all', r.whole, 'read', r.today) order by r.owner desc, r.name) from pay_readable(p_team) r), '[]'::jsonb)) $function$
;
CREATE OR REPLACE FUNCTION public.pay_take(p_team uuid, p_run text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t pay_teams; rid uuid; x jsonb; a uuid := (p ->> 'agent')::uuid; w record; real_ timestamptz; ids uuid[]; parts_ int := greatest(1, coalesce((p ->> 'parts')::int, 1)); part_ int := coalesce((p ->> 'part')::int, 1); total_ int := (p ->> 'total')::int; name_ text := p ->> 'run';
        n int := 0; in_ int; got_ int; bad_ int; twice_ int; gone int; had int; since date; sure_ boolean; why text; short text; seen uuid[] := '{}';
begin
  select * into t from pay_teams where team_id = p_team for update;
  if t.team_id is null or not (t.is_on and t.real_on) then raise exception 'off' using errcode = 'P0001'; end if;
  if a is not null then   -- asked again here: they can turn it off while the bot is reading. Off waits for this, then erases it
    perform 1 from pay_people where agent_id = a for update;
    select * into w from pay_readable(p_team) r where r.id = a; if w.id is null then return jsonb_build_object('ok', true, 'result', 'they turned it off, so nothing was kept'); end if;
    insert into pay_people (agent_id) values (a) on conflict do nothing; select real_at into real_ from pay_people where agent_id = a for update;
    if real_ is null and p ->> 'range' is distinct from 'all' then return jsonb_build_object('error', 'Send all time for that person first. The answer to “payments” says how much to read.'); end if;
  end if;
  update pay_runs set wait = null where team_id = p_team and wait is not null and at < now() - interval '1 day';
  insert into pay_runs (team_id, run, rows, left_out, of_run, agent_id, part, wait, sure) values (p_team, p_run, coalesce((p ->> 'got')::int, 0), coalesce((p ->> 'left_out')::int, 0), name_, a, part_, case when a is not null then coalesce(p -> 'slips', '[]'::jsonb) end, coalesce((p ->> 'sure')::boolean, false)) on conflict do nothing returning id into rid;
  if rid is null then return jsonb_build_object('ok', true, 'result', 'already had this run, nothing changed'); end if;
  if a is not null then
    delete from pay_runs where team_id = p_team and of_run = name_ and agent_id = a and id <> rid and (part = part_ or part > parts_ or wait is null);   -- the same part, sent again
    select array_agg(r.id), count(distinct r.part), sum(r.rows), sum(r.left_out), bool_or(r.sure) into ids, in_, got_, bad_, sure_ from pay_runs r where r.team_id = p_team and r.of_run = name_ and r.agent_id = a;
    if in_ < parts_ then return jsonb_build_object('ok', true, 'result', 'part ' || part_ || ' of ' || parts_ || ' is in. Send the rest with the same run'); end if;
    with l as (select r.part, e.v ->> 'same' same from pay_runs r cross join lateral jsonb_array_elements(r.wait) e(v) where r.id = any (ids)), d as (select distinct part, same from l)
      select (select count(*) - count(distinct same) from l), case
        when total_ is null then 'Send total: how many lines the page has. Then send it once more.'
        when got_ < total_ then 'Eterna shows ' || total_ || ' lines and only ' || got_ || ' came in. Go through every page, then send them all once more.'
        when got_ > total_ then 'Eterna shows ' || total_ || ' lines and ' || got_ || ' came in, so some came in twice. Send every line once.'
        when exists (select 1 from (select distinct part from d) p1 join (select distinct part from d) p2 on p1.part <> p2.part where not exists (select 1 from d where d.part = p1.part and d.same not in (select y.same from d y where y.part = p2.part))) then 'Two parts have the same lines in them. Send every line once, all in one message if they fit.'
        when got_ > 0 and not sure_ and not w.owner and not exists (select 1 from l join pay_slips z on z.agent_id = a and z.same = l.same) then 'Nothing was kept: no line on that page says it’s theirs. Check that it’s the page of the person you named.' end into twice_, why;
    if why is null and twice_ > greatest(1, got_ / 10) then why := twice_ || ' lines came in more than once. Send every line once, all in one message if they fit.'; end if;
    if why is not null then delete from pay_runs where id = any (ids); return jsonb_build_object('error', why); end if;   -- all of it goes, so the same lines sent again are looked at again
    -- an empty page is a page that didn't load as often as it's an empty one: read today, and nothing else changes
    if got_ = 0 then update pay_people set read_on = door_today(), updated_at = now() where agent_id = a;
    else
      with l as (select r.part, e.i, e.v from pay_runs r cross join lateral jsonb_array_elements(r.wait) with ordinality e(v, i) where r.id = any (ids)),
           q as (select s.*, row_number() over (partition by s.same order by l.part, l.i) k   -- two equal lines on one page stay two
                   from l cross join lateral jsonb_to_record(l.v) s(same text, day text, kind text, entry text, num text, car text, prod text, ap numeric, gross numeric, paid numeric, reserve numeric, rate numeric, split numeric) where pay_day(s.day) is not null and s.paid between -1000000 and 1000000),
           i as (insert into pay_slips as z (agent_id, same, day, kind, entry, num, carrier, product, ap, gross, paid, reserve, rate, split, run_id)
                 select a, left(q.same, 70) || case when q.k > 1 then '#' || q.k else '' end, pay_day(q.day), q.kind, q.entry, case when q.kind = 'own' then left(q.num, 30) end, left(q.car, 60), case when q.kind = 'own' then left(q.prod, 160) end, case when q.kind = 'own' and q.ap between 0 and 1000000 then q.ap end,
                        case when q.kind = 'own' and abs(q.gross) <= 1000000 then q.gross end, q.paid, case when abs(q.reserve) <= 1000000 then q.reserve end, case when q.kind = 'own' and q.rate between 0 and 300 then q.rate end, case when q.kind = 'own' and q.split between 0 and 100 then q.split end, rid from q
                 on conflict (agent_id, same) do update set kind = excluded.kind, entry = excluded.entry, num = excluded.num, carrier = excluded.carrier, product = excluded.product, ap = excluded.ap, rate = excluded.rate, split = excluded.split, run_id = excluded.run_id returning (z.xmax = 0) new_)
      select count(*) filter (where new_) into n from i;
      since := case when p ->> 'range' = 'all' then '-infinity'::date else door_today() - 58 end;
      select count(*), count(*) filter (where z.run_id is distinct from rid) into had, gone from pay_slips z where z.agent_id = a and z.day >= since;
      if bad_ > 0 then short := bad_ || ' lines couldn’t be read' || case when gone > 0 then ', so nothing was taken away' else '' end;
      elsif gone > greatest(3, n + (had - gone) / 5) then short := gone || ' lines from before weren’t on the page, so nothing was taken away';
      elsif gone > 0 then delete from pay_slips z where z.agent_id = a and z.day >= since and z.run_id is distinct from rid; end if;
      update pay_runs set wait = null, fresh = case when id = rid then n else 0 end, people = 1 where id = any (ids);   -- the lines are on their page now, so they don't wait here any more
      update pay_people set real_at = case when p ->> 'range' = 'all' then coalesce(real_at, now()) else real_at end, read_on = door_today(), updated_at = now() where agent_id = a;
      if t.real_seen is null then perform pay_tell(p_team, 'The first payments came in from Eterna', 'Nobody on the team sees them yet. Look at yours on your Pay page, then open Pay for the team and tap Show them.', 'eterna_pay_first:' || p_team); else perform pay_fit_run(); end if;
    end if;
  end if;
  for x in select b from jsonb_array_elements(coalesce(p -> 'balances', '[]'::jsonb)) b order by b ->> 'agent' limit 500 loop
    perform 1 from pay_people where agent_id = (x ->> 'agent')::uuid for update;
    if not exists (select 1 from pay_readable(p_team) r where r.id = (x ->> 'agent')::uuid) then continue; end if;
    insert into pay_balances (agent_id, balance, reserve, debt) values ((x ->> 'agent')::uuid, door_num(x, 'balance', -1000000, 1000000), door_num(x, 'reserve', -1000000, 1000000), door_num(x, 'debt', -1000000, 1000000))
      on conflict (agent_id) do update set balance = excluded.balance, reserve = excluded.reserve, debt = excluded.debt, at = now();
    seen := seen || (x ->> 'agent')::uuid;
  end loop;
  if a is null then update pay_runs set people = (select count(distinct u) from unnest(seen) u) where id = rid; end if;
  -- somebody who left every team that has this keeps nothing here
  perform pay_forget(k.agent_id) from (select agent_id from pay_slips union select agent_id from pay_balances) k where not pay_is_owner(k.agent_id) and not exists (select 1 from agent_team_members m join pay_teams z on z.team_id = m.team_id and z.real_on where m.agent_id = k.agent_id);
  update pay_teams set last_at = now(), stopped = null where team_id = p_team;
  delete from pay_runs where team_id = p_team and at < now() - interval '60 days';
  return jsonb_build_object('ok', true, 'result', 'saved' || coalesce('. ' || short, ''), 'new', n);
end $function$
;
CREATE OR REPLACE FUNCTION public.pay_level_in(p_agent uuid, p_day date, p_level integer, p_program text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pp pay_people; cur jsonb; add_ jsonb; o jsonb; d text := p_day::text;
begin
  insert into pay_people (agent_id) values (p_agent) on conflict do nothing; select * into pp from pay_people where agent_id = p_agent for update;
  if (pp.eterna ->> 'on')::date > p_day then return null; end if;   -- a newer read was saved before this one
  o := jsonb_build_object('levels', pp.levels, 'eterna', pp.eterna);
  pp.eterna := jsonb_strip_nulls(jsonb_build_object('level', coalesce(p_level, (pp.eterna ->> 'level')::int), 'program', coalesce(p_program, pp.eterna ->> 'program'),
                 'since', case when p_level is not null and p_level is distinct from (pp.eterna ->> 'level')::int then d else pp.eterna ->> 'since' end, 'on', d));
  if p_level is not null then
    cur := pay_level_on(pp.levels, door_today());
    if pp.levels = '[]'::jsonb then add_ := jsonb_build_object('from', '2000-01-01', 'level', p_level, 'program', coalesce(p_program, pp.eterna ->> 'program', 'Not sure'), 'by', 'eterna', 'seen', d);
    elsif cur ->> 'by' = 'eterna' then
      if (cur ->> 'level')::int = p_level and cur ->> 'program' = 'Not sure' and p_program is not null then   -- the program came later: the same level, filled in
        pp.levels := (select jsonb_agg(case when l = cur then l || jsonb_build_object('program', p_program) else l end order by l ->> 'from') from jsonb_array_elements(pp.levels) l);
      elsif (cur ->> 'level')::int <> p_level or p_program is not null and cur ->> 'program' <> p_program then add_ := jsonb_build_object('from', d, 'level', p_level, 'program', coalesce(p_program, cur ->> 'program', 'Not sure'), 'by', 'eterna', 'seen', d); end if;
    end if;
  end if;
  if add_ is not null then
    pp.levels := (select jsonb_agg(l order by l ->> 'from') from ((select l from jsonb_array_elements(pp.levels) l where l ->> 'from' <> add_ ->> 'from' order by l ->> 'from' desc limit 39) union all select add_) q);
  end if;
  update pay_people set levels = pp.levels, eterna = pp.eterna, updated_at = now() where agent_id = p_agent;
  if pp.levels = o -> 'levels' and pp.eterna - 'on' is not distinct from nullif(o -> 'eterna', 'null'::jsonb) - 'on' then return null; end if;
  if exists (select 1 from pay_slips where agent_id = p_agent and kind = 'own') then perform pay_fit_run(); end if;   -- their payments are checked at this level now
  return jsonb_strip_nulls(jsonb_build_object('t', 'level', 'a', p_agent, 'b', o, 'n', jsonb_build_object('levels', pp.levels, 'eterna', pp.eterna), 'add', add_));
end $function$
;
CREATE OR REPLACE FUNCTION public.pay_person_joined(p_keep uuid, p_drop uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  update pay_people set over = (over - p_drop::text) || case when over ? p_keep::text then '{}'::jsonb else jsonb_build_object(p_keep::text, over -> p_drop::text) end where over ? p_drop::text
$function$
;
CREATE OR REPLACE FUNCTION public.pay_of(p_agent uuid, p_month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tid uuid := pay_team_of(p_agent); me pay_people; t pay_teams; m0 date := date_trunc('month', coalesce(p_month, door_today()))::date; m1 date := (date_trunc('month', coalesce(p_month, door_today())) + interval '1 month')::date; now_ date := door_today(); late date := door_today() - 5; lead boolean; person uuid;
        acc jsonb[] := '{}'; items jsonb; paid jsonb := '[]'; lines jsonb[] := '{}'; i jsonb; x jsonb; q record; z record; used text[] := '{}'; got boolean[] := '{}'; k int; by_ record; left_ numeric; owes numeric; owe_day date; take numeric; bal pay_balances; real boolean; how_ text; own_ boolean := pay_is_owner(p_agent); cur jsonb; tie pay_ties;
begin
  if tid is null then return null; end if;
  select * into t from pay_teams where team_id = tid; select * into me from pay_people where agent_id = p_agent; me.agent_id := p_agent; me.levels := coalesce(me.levels, '[]'); me.how := coalesce(me.how, 'advance'); me.over := coalesce(me.over, '{}');
  select * into tie from pay_ties where agent_id = p_agent and team_id = tid and status = 'yes';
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
  -- what really came in: Eterna's own lines, else what they tapped
  if real then
    select * into bal from pay_balances where agent_id = p_agent;
    -- what a line is held against, worked out once: a page can have thousands of lines
    select coalesce(array_agg(a ->> 'kind' = 'own' and a ->> 'state' <> 'twice' order by o), '{}') own, array_agg(payment_norm_policy(a ->> 'num') order by o) num, array_agg(a ->> 'carrier' order by o) car, array_agg((a ->> 'ap')::numeric order by o) ap,
           array_agg(coalesce((a ->> 'pay')::date, (a ->> 'sold')::date) order by o) due, array_agg((a ->> 'slip')::date order by o) slip, array_agg(case when a ->> 'kind' = 'override' then (a -> 'est' ->> 'net')::numeric end order by o) share, array_agg((a -> 'est' ->> 'gross')::numeric order by o) gross,
           array_agg((a -> 'paid' ->> 'amt')::numeric order by o) said, array_agg((a -> 'paid' ->> 'on')::date order by o) said_on, coalesce(array_agg(o::int order by o) filter (where a ->> 'kind' = 'own' and a ->> 'state' <> 'twice' and payment_norm_policy(a ->> 'num') is null), '{}') bare,
           coalesce(array_agg(o::int order by o) filter (where a ->> 'kind' = 'own' and a ->> 'state' <> 'twice'), '{}') every, coalesce(array_agg(o::int order by o) filter (where a ->> 'kind' = 'override' and a ? 'est'), '{}') shares, coalesce(array_agg(o::int order by o) filter (where a ? 'paid' and a ->> 'state' <> 'twice'), '{}') tapped
      into by_ from unnest(acc) with ordinality v(a, o);
    got := array_fill(false, array[greatest(1, cardinality(acc))]);
    for z in with c as materialized (select d.carrier, pay_car(d.carrier) car from (select distinct carrier from pay_slips where agent_id = p_agent and carrier is not null) d)
             select s.*, payment_norm_policy(s.num) nn, c.car, pay_workday(s.day, 1) lands from pay_slips s left join c on c.carrier = s.carrier where s.agent_id = p_agent and s.day >= m0 - 150 and s.entry <> 'payout' order by s.day, s.id loop
      k := null;
      if z.kind = 'own' then
        -- the policy number; no number on one of the two: the same carrier, nearly the same AP, near its day
        if z.nn is not null then select o into k from unnest(array_positions(by_.num, z.nn)) o where by_.own[o] order by got[o], abs(by_.ap[o] - z.ap), abs(z.day - by_.due[o]), acc[o] ->> 'key' limit 1; end if;
        if k is null then select o into k from unnest(case when z.nn is null then by_.every else by_.bare end) o where by_.car[o] = z.car and abs(by_.ap[o] - z.ap) <= greatest(12, z.ap * 0.02) and abs(z.day - by_.due[o]) <= 60 order by got[o], abs(by_.ap[o] - z.ap), abs(z.day - by_.due[o]), acc[o] ->> 'key' limit 1; end if;
      elsif z.kind = 'override' and z.paid > 0 then   -- it says no deal, so: the same carrier, the amount we expected, near its day
        select o into k from unnest(by_.shares) o where not got[o] and by_.car[o] = z.car and abs(by_.share[o] - z.paid) <= greatest(1, z.paid * 0.02) and abs(z.day - by_.slip[o]) <= 10 order by abs(z.day - by_.slip[o]), abs(by_.share[o] - z.paid), acc[o] ->> 'key' limit 1;
      end if;
      -- they tapped it paid before Eterna's line came in: the same money, never counted twice
      if k is null and z.kind in ('own', 'override') and z.paid > 0 then
        select o into k from unnest(by_.tapped) o where not got[o] and acc[o] ->> 'kind' = z.kind and by_.car[o] = z.car and abs(by_.said_on[o] - z.lands) <= 7 and abs(by_.said[o] - z.paid) <= greatest(5, by_.said[o] * 0.05) order by abs(by_.said[o] - z.paid), abs(by_.said_on[o] - z.lands), acc[o] ->> 'key' limit 1;
      end if;
      i := case when k is not null then acc[k] end;
      -- paid: its advance or its month, also when all of it went to the reserve. A few dollars later on (a bonus, a renewal) aren't the deal being paid
      if k is not null and (z.kind = 'override' or z.entry in ('advance', 'monthly')) and greatest(z.paid, z.gross) > 0 and coalesce(greatest(z.paid, z.gross) >= by_.gross[k] * 0.1, true) and not got[k] then got[k] := true; used := array_append(used, i ->> 'key'); end if;
      lines := array_append(lines, jsonb_strip_nulls(jsonb_build_object('id', z.id, 'on', z.lands, 'slip', z.day, 'amt', z.paid, 'held', z.reserve, 'kind', z.kind, 'entry', z.entry, 'carrier', z.car, 'product', z.product, 'ap', case when z.kind = 'own' then z.ap end, 'by', 'eterna',
        'key', i ->> 'key', 'who', i ->> 'who', 'first', i ->> 'first', 'last1', i ->> 'last1', 'said', i -> 'est' -> 'net', 'fell', case when z.paid > 0 then pay_fell(i) end)));
    end loop;
  end if;
  items := to_jsonb(acc); acc := '{}';
  for i in select * from jsonb_array_elements(items) loop
    if i ? 'paid' and i ->> 'state' <> 'twice' and not (i ->> 'key') = any (used) then
      lines := array_append(lines, jsonb_strip_nulls(jsonb_build_object('id', i ->> 'key', 'on', i -> 'paid' ->> 'on', 'amt', (i -> 'paid' ->> 'amt')::numeric, 'kind', i ->> 'kind', 'entry', 'advance', 'carrier', i ->> 'carrier', 'product', i ->> 'product', 'ap', case when i ->> 'kind' = 'own' then (i ->> 'ap')::numeric end, 'by', 'me', 'key', i ->> 'key', 'who', i ->> 'who', 'first', i ->> 'first', 'last1', i ->> 'last1', 'said', i -> 'est' -> 'net', 'fell', pay_fell(i))));
      used := array_append(used, i ->> 'key');
    end if;
  end loop;
  paid := to_jsonb(lines);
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
    'real', jsonb_strip_nulls(jsonb_build_object('open', t.real_on and (own_ or tie.id is not null and tie.twin is false or me.real_at is not null or me.real_off is not null), 'yes', me.real_off is null, 'here', real, 'at', case when real then t.last_at end, 'balance', case when real then bal.balance end, 'reserve', case when real then bal.reserve end, 'debt', case when real then bal.debt end)),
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
end $function$
;
delete from public.pay_slips where agent_id is null; delete from public.pay_runs where person_id is not null;
drop index if exists public.pay_slips_who, public.pay_slips_person, public.pay_runs_person;
alter table public.pay_slips drop constraint if exists pay_slips_one, drop column if exists who, drop column if exists person_id;
alter table public.pay_slips alter column agent_id set not null;
alter table public.pay_runs drop column if exists who, drop column if exists person_id;
alter table public.pay_held drop column if exists levels;
drop function if exists public.pay_team(date), public.pay_agent(uuid, date), public.pay_page(uuid, uuid, uuid, date, boolean, boolean), public.pay_lead_team(), public.pay_lead_people(uuid), public.pay_never(uuid), public.pay_tied(uuid), public.pay_alike(text[], text[], boolean), public.pay_eterna(uuid, uuid, uuid), public.pay_person_off(uuid, public.pay_persons), public.pay_level_step(jsonb, jsonb, date, integer, text), public.pay_person_in(uuid, jsonb), public.pay_person_back(jsonb),
  public.pay_hold_levels(uuid, jsonb), public.pay_left_note(uuid, uuid, boolean), public.pay_left_key(text, text), public.pay_person_forget(uuid), public.pay_person_gone(uuid), public.pay_persons_tidy(uuid), public.pay_to_read(uuid), public.pay_read_list(uuid), public.pay_tell_agents();
drop table if exists public.pay_persons, public.pay_left;
delete from public.notifications where type = 'pay_seen'; delete from public.notification_types where type = 'pay_seen';
do $do$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('pay_ask', 'pay_take', 'pay_level_in', 'pay_person_joined', 'pay_of') loop execute format('revoke all on function %s from public, anon, authenticated, service_role', f); end loop;
end $do$;
grant execute on function public.pay_ask(uuid), public.pay_take(uuid, text, jsonb) to service_role;
commit;
