-- Undo for 414 (P1289: everybody in Eterna is on the Agents page). Run whole. Put the server function eterna-door of before P1289 back first
-- (git show <the commit before P1289>:supabase/functions/eterna-door, deployed with --no-verify-jwt), then this, then the page (git revert).
--
-- After it nobody comes in from Eterna by themselves any more, and the page's data, the questions, Pay's check for two people with one name and Activity are what they were.
-- Nothing is deleted: whoever came in stays, set aside. No list, count, alert or search of the team has them (the few lines in save_open, save_json, retention_json,
-- team_people_json, team_paths_json, team_people_found, team_people_sync, team_people_merge, team_people_news, team_tracker_import, leader_link_apply, licensed_place, account_people,
-- account_name_alone and account_clear_person that keep it so stay as well), and running 414 again brings everything back. Somebody a leader followed or who signed up by then is on the team, and stays on it.
begin;
set local lock_timeout = '4s';
do $do$
declare r record; d text;
begin
  for r in select * from (values
    (1, 'public.door_apply(uuid, text, date, uuid, jsonb, jsonb, uuid)', $b$eterna = n.eterna, stats = n.stats, eterna_seen = case when n.npn = p_row ->> 'npn' then eterna_seen || '{"npn":true}'::jsonb else eterna_seen end,$b$, $a$eterna = n.eterna, stats = n.stats,$a$),
    (2, 'public.door_run_undo(uuid)', $b$stats = nullif(q.stats, 'null'::jsonb), eterna_seen = case when q.npn is null then t.eterna_seen - 'npn' else t.eterna_seen end, updated_at = now()$b$, $a$stats = nullif(q.stats, 'null'::jsonb), updated_at = now()$a$),
    (3, 'public.door_ctx(uuid, text, text)', $b$'phone', phone, 'email', case when agent_id is null or exists (select 1 from profiles f where f.id = agent_id and lower(btrim(f.email)) is distinct from lower(btrim(team_people.email))) then email else account_email(agent_id) end, 'typed', (select not x.sure from eterna_proof(team_people) x), 'program', program$b$, $a$'phone', phone, 'email', email, 'program', program$a$),
    (4, 'public.door_take(uuid, text, text, date, jsonb)', $b$rows = case when a.status = 'open' then a.rows else '{}'::jsonb end || excluded.rows, at = now(), status = 'open', person_id = null, by_id = null, answered_at = null, unsure = false
        where a.status = 'open' or coalesce((x ->> 'again')::boolean, false);$b$, $a$rows = a.rows || excluded.rows, at = now() where a.status = 'open';$a$),
    (5, 'public.team_people_json(uuid)', $b$'deals', s.mo_n), 'last', s.last_at)
                  when p.step = 'selling' and exists (select 1 from door_teams e join team_tracker_settings g on g.team_id = e.team_id where e.team_id = p_team and e.is_on and (g.imports -> 'policies' ->> 'at')::timestamptz > now() - interval '3 days') then
                    (select jsonb_build_object('week', '{"ap":0,"deals":0}'::jsonb, 'month', '{"ap":0,"deals":0}'::jsonb, 'last', (max(z.sold_on) + time '12:00') at time zone 'America/Chicago', 'from', 'eterna') from save_policies z where z.person_id = p.id having max(z.sold_on) is not null) end,$b$, $a$'deals', s.mo_n), 'last', s.last_at) end,$a$),
    (6, 'public.door_ctx(uuid, text, text)', $b$    'owner', door_owner(p_team), 'whole', (select w.whole from door_teams w where w.team_id = p_team),   -- P1289
    'open', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'npn', npn, 'of', to_jsonb(options), 'who', to_jsonb(who))) from door_asks where team_id = p_team and status = 'open'), '[]'::jsonb),
    'others', coalesce((select jsonb_agg(jsonb_build_object('key', o.key, 'npn', o.npn)) from door_others o where o.team_id = p_team and o.npn <> '' and exists (select 1 from team_people t where t.team_id = p_team and o.key = any (t.eterna_as) and t.npn <> o.npn)), '[]'::jsonb),
    'leaders', coalesce((select$b$, $a$    'leaders', coalesce((select$a$),
    (7, 'public.activity_take(text, jsonb, jsonb)', $b$    if k = 'import' and n ->> 'by_name' = 'Eterna' then
      select count(distinct z.person_id) filter (where p.out is null and z.text <> 'Added from Eterna'), count(distinct z.person_id) filter (where z.text = 'Added from Eterna') into num, num2
        from team_people_log z join team_people p on p.id = z.person_id where p.team_id = per.team_id and z.kind = 'import' and z.by_name = 'Eterna' and z.at = at_;
      if num + num2 > 0 then perform activity_add('tracker_file', 'file:' || per.team_id || ':' || extract(epoch from at_), at_, 'Eterna', concat_ws(', ', case when num2 > 0 then num2 || ' came in' end, case when num > 0 then num || ' updated' end), p_team => per.team_id, p_meta => '{"link":"team:tracker"}'); end if;
      return;
    end if;
    if k = 'import' then
      select count(*) filter (where z.text like 'Updated%')$b$, $a$    if k = 'import' then
      select count(*) filter (where z.text like 'Updated%')$a$),
    (8, 'public.pay_door(uuid)', $b$jsonb_agg(jsonb_build_array(o.key, o.npn, o.a) order by o.key, o.npn) from (select key, npn, null::uuid a from door_others where team_id = p_team and npn <> '' union select v, q.npn, q.agent_id from team_people q, unnest(q.eterna_as) v where q.team_id = p_team and q.npn is not null and (q.eterna_gone is null or q.eterna_gone > door_today() - 30)) o)$b$, $a$jsonb_agg(jsonb_build_array(o.key, o.npn) order by o.key, o.npn) from door_others o where o.team_id = p_team and o.npn <> '')$a$),
    (9, 'public.team_tracker()', $b$'door', door_for(tid), 'eterna', eterna_people_json(tid)) ||$b$, $a$'door', door_for(tid)) ||$a$),
    (10, 'public.save_ctx(uuid)', $b$'st', st, 'prod', product, 'gone',$b$, $a$'st', st, 'gone',$a$),
    (11, 'public.save_undo(jsonb, uuid)', $b$w.last1, w.carrier, w.product, w.st, w.ap,$b$, $a$w.last1, w.carrier, w.st, w.ap,$a$),
    (12, 'public.save_undo(jsonb, uuid)', $b$first, last1, carrier, product, st, ap,$b$, $a$first, last1, carrier, st, ap,$a$),
    (13, 'public.save_apply(uuid, date, uuid, jsonb, uuid)', $b$s.last1, s.carrier, s.product, s.st, s.ap,$b$, $a$s.last1, s.carrier, s.st, s.ap,$a$),
    (14, 'public.save_apply(uuid, date, uuid, jsonb, uuid)', $b$first, last1, carrier, product, st, ap,$b$, $a$first, last1, carrier, st, ap,$a$),
    (15, 'public.save_apply(uuid, date, uuid, jsonb, uuid)', $b$s.carrier := left(r ->> 'car', 60); s.product := coalesce(left(r ->> 'prod', 160), s.product);$b$, $a$s.carrier := left(r ->> 'car', 60);$a$),
    (16, 'public.door_run_undo(uuid)', $b$  if r.kind = 'policies' then   -- P1289: they were only selling because of what just went
    update team_people q set step = 'contracting', step_at = coalesce((q.step_dates ->> 'contracting')::timestamptz, q.eterna_new, q.step_at), step_dates = (q.step_dates - 'selling') || jsonb_build_object('contracting', coalesce(q.step_dates -> 'contracting', to_jsonb(coalesce(q.eterna_new, q.step_at))))
     where q.team_id = r.team_id and q.out = 'eterna' and q.step = 'selling' and not exists (select 1 from save_policies s where s.person_id = q.id);
  end if;
  with left_ as (delete from team_people q using jsonb_array_elements(coalesce(r.before, '[]'::jsonb)) z where z ? 'new' and q.id = (z ->> 'p')::uuid and q.out = 'eterna' and q.agent_id is null and q.application_id is null
     and not exists (select 1 from save_policies s where s.person_id = q.id) and not exists (select 1 from jsonb_object_keys(q.eterna_seen) e where e not in (r.kind, 'npn')) returning q.id, q.name, q.npn, q.eterna_as),
  -- back on the list of who's in Eterna and not here, which also remembers that there are two people with one name
  out_ as (insert into door_others (team_id, key, npn, name) select distinct on (u.v, coalesce(l.npn, '')) r.team_id, u.v, coalesce(l.npn, ''), left(l.name, 120) from left_ l cross join unnest(l.eterna_as) u(v) order by u.v, coalesce(l.npn, '') on conflict do nothing)
  -- one of two people with the same name went: the name alone doesn't say it's the other one, so that's asked until Eterna has both again
  update team_people o set eterna_as = array(select v from unnest(o.eterna_as) v where v <> all (array(select unnest(eterna_as) from left_))) where o.team_id = r.team_id and o.id <> all (array(select id from left_)) and exists (select 1 from left_ l where l.eterna_as && o.eterna_as);
  update team_people set eterna_gone = null where team_id = r.team_id and eterna_gone >= r.day; update door_teams set whole = whole - r.kind where team_id = r.team_id;
  ik := case r.kind when 'calls'$b$, $a$  ik := case r.kind when 'calls'$a$),
    (17, 'public.door_run_undo(uuid)', $b$    if x ? 'new' then continue; end if;   -- P1289
    if r.kind = 'policies' then kept := kept + save_undo(x, r.id)::int; continue; end if;$b$, $a$    if r.kind = 'policies' then kept := kept + save_undo(x, r.id)::int; continue; end if;$a$),
    (18, 'public.door_apply(uuid, text, date, uuid, jsonb, jsonb, uuid)', $b$then p_row -> 'onb' ->> 'at' end, d), 'on', d);
    elsif p.eterna ->> 'at' is null and p_row -> 'onb' ->> 'at' ~ '^\d{4}-\d{2}-\d{2}$' then n.eterna := p.eterna || jsonb_build_object('at', p_row -> 'onb' ->> 'at');   -- P1289: they came in before that date did
    end if;$b$, $a$then p_row -> 'onb' ->> 'at' end, d), 'on', d);
    end if;$a$),
    (19, 'public.door_apply(uuid, text, date, uuid, jsonb, jsonb, uuid)', $b$where id = p_person and team_id = p_team for update;
  if p.id is null then return null; end if;
  -- P1289: somebody who left stays as they were. Only their license number is kept, so two people with one name aren't mixed up
  if p.out = 'left' then p_row := jsonb_build_object('npn', p_row -> 'npn'); r := null; p_words := null; end if;$b$, $a$where id = p_person and team_id = p_team and out is null for update;
  if p.id is null then return null; end if;$a$),
    (20, 'public.door_save(uuid)', $b$  end loop;
  perform team_people_sync(r.team_id);   -- P1289: whoever signed up goes on the row Eterna has for them
  update door_runs set status = 'saved', before = bef || came,$b$, $a$  end loop;
  update door_runs set status = 'saved', before = bef,$a$),
    (21, 'public.door_save(uuid)', $b$i -> 'row', case when not i ? 'new' then i -> 'words' when not came @> jsonb_build_array(jsonb_build_object('p', i ->> 'p')) then (i -> 'words') - 'New from Eterna' end, r.id);$b$, $a$i -> 'row', i -> 'words', r.id);$a$),
    (22, 'public.door_save(uuid)', $b$  came := door_new(r.id); select * into r from door_runs where id = p_run;   -- P1289
  if r.kind = 'policies' then bef := save_run(r.id); r.items := '[]';
    update team_people q set step = 'selling', step_at = now(), step_dates = q.step_dates || jsonb_build_object('selling', now()), updated_at = now() where q.team_id = r.team_id and q.out = 'eterna' and q.step <> 'selling' and exists (select 1 from save_policies s where s.person_id = q.id);
  end if;$b$, $a$  if r.kind = 'policies' then bef := save_run(r.id); r.items := '[]'; end if;$a$),
    (23, 'public.door_save(uuid)', $b$bef jsonb := '[]'; came jsonb;
begin$b$, $a$bef jsonb := '[]';
begin$a$),
    (24, 'public.door_take(uuid, text, text, date, jsonb)', $b$    perform eterna_tags(p_team, p_kind, p);   -- P1289
    update door_teams set last = last || jsonb_build_object(p_kind, now()), stopped = null$b$, $a$    update door_teams set last = last || jsonb_build_object(p_kind, now()), stopped = null$a$),
    (25, 'public.door_ctx(uuid, text, text)', $b$jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'npn', case when p.npn_status = 'verified' then nullif(btrim(p.npn), '') end, 'mail', account_email(p.id))) from agent_team_members$b$, $a$jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name)) from agent_team_members$a$),
    (26, 'public.door_ctx(uuid, text, text)', $b$jsonb_agg(jsonb_build_object('key', key, 'npn', npn, 'person_id', person_id) || jsonb_build_object('of', to_jsonb(options)) || case when unsure then '{"unsure":true}'::jsonb else '{}'::jsonb end) from door_asks$b$, $a$jsonb_agg(jsonb_build_object('key', key, 'npn', npn, 'person_id', person_id)) from door_asks$a$),
    (27, 'public.door_ctx(uuid, text, text)', $b$'eterna', eterna, 'as', to_jsonb(eterna_as), 'seen', eterna_seen, 'out', out)) from team_people$b$, $a$'eterna', eterna, 'out', out)) from team_people$a$)) v(i, fn, a, b) order by i loop
    d := replace(pg_get_functiondef(r.fn::regprocedure), chr(13), '');
    if position(r.a in d) = 0 then raise exception 'P1289 undo: % changed since (%)', r.fn, r.i; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $do$;
CREATE OR REPLACE FUNCTION public.door_for(p_team uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- P1283: an option is somebody on the Agents page, or a person on the team who isn't on it yet
  with o as (select a.id ask, a.name nm, x.id, x.name from door_asks a cross join lateral (
      select p.id, p.name from team_people p where p.id = any (a.options) and p.out is null
      union all select f.id, f.full_name from profiles f where f.id = any (a.who) and coalesce(f.is_active, true) and exists (select 1 from agent_team_members m where m.agent_id = f.id and m.team_id = p_team)) x
    where a.team_id = p_team and a.status = 'open'
      and not (a.npn is null and exists (select 1 from door_asks z where z.team_id = a.team_id and z.key = a.key and z.status = 'open' and z.npn is not null)))   -- the same name with and without its license number is one question
  select case when d.is_on then jsonb_build_object('stopped', d.stopped is not null, 'asks', coalesce((select jsonb_agg(z.j order by z.nm) from (select o.nm, jsonb_build_object('id', o.ask, 'name', o.nm, 'options', jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name) order by o.name)) j
      from o group by o.ask, o.nm) z), '[]'::jsonb)) end from door_teams d where d.team_id = p_team
$function$;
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
  if p_person = any (a.who) then perform pay_said(tid, p_person, a.key, a.name, a.npn); end if;   -- P1284: an admin picked the account, so Pay knows it too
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
-- P1288: an account that only looks still answers nothing
do $do$
declare s text;
begin
  if to_regprocedure('public.ghost_guard()') is null then return; end if;
  select prosrc into s from pg_proc where oid = 'public.door_ask_answer(uuid,uuid)'::regprocedure;
  execute replace(pg_get_functiondef('public.door_ask_answer(uuid,uuid)'::regprocedure), s, regexp_replace(s, '^(\s*declare)\M', '\1 ghost_ boolean := public.ghost_guard();', 'i'));
end $do$;
-- whoever comes in from now on is left out again, the way it was: the page says who
insert into public.door_others (team_id, key, npn, name, status, seen_at)
select p.team_id, k.key, coalesce(p.npn, ''), p.name, p.eterna ->> 'status', now() from public.team_people p cross join lateral (select key from unnest(p.eterna_as) key order by 1 limit 1) k where p.out = 'eterna' on conflict do nothing;
commit;
