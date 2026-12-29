-- Undo 406_p1283_finish: the functions as they were on Dec 29, 2026, and everything it added taken out again. Questions about a leader still open are closed;
-- a row a leader's yes made on the Agents page stays (somebody said it's them). Answers already given stay too.
delete from public.door_asks where status = 'open' and options = '{}';
update public.notifications set type = 'eterna_door', link = '/admin/agents?tab=tracker&eterna=1' where type = 'eterna_stop';
update public.notification_emails set type = 'eterna_door', link = '/admin/agents?tab=tracker&eterna=1' where type = 'eterna_stop';
delete from public.notification_types where type = 'eterna_stop';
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
    'last', coalesce((select to_jsonb(found) from door_runs where team_id = p_team and kind = p_kind and status = 'saved' order by at desc limit 1), '[]'::jsonb))
$function$;

CREATE OR REPLACE FUNCTION public.door_for(p_team uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when d.is_on then jsonb_build_object('stopped', d.stopped is not null, 'asks', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
      'options', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name) from team_people p where p.id = any (a.options) and p.out is null)) order by a.name) from door_asks a
      where a.team_id = p_team and a.status = 'open' and exists (select 1 from team_people p where p.id = any (a.options) and p.out is null)), '[]'::jsonb)) end from door_teams d where d.team_id = p_team
$function$;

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
      insert into door_asks as a (team_id, key, name, npn, options, rows) values (p_team, x ->> 'key', left(x ->> 'name', 120), x ->> 'npn', array(select jsonb_array_elements_text(x -> 'options')::uuid), jsonb_build_object(p_kind, jsonb_build_object('day', p_day, 'row', x -> 'row')))
      on conflict (team_id, key, coalesce(npn, '')) do update set options = excluded.options, rows = a.rows || excluded.rows, at = now() where a.status = 'open';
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

CREATE OR REPLACE FUNCTION public.door_ask_answer(p_ask uuid, p_person uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tid uuid := team_tracker_scope(); a door_asks; k text; v jsonb; who text;
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));   -- P1264
  select * into a from door_asks where id = p_ask and team_id = tid for update;
  if a.id is null or a.status <> 'open' then raise exception 'Someone already answered that' using errcode = 'P0001'; end if;
  if p_person is not null and not (p_person = any (a.options) and exists (select 1 from team_people where id = p_person and team_id = tid and out is null)) then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = auth.uid();
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  update door_asks set status = 'answered', person_id = p_person, by_id = auth.uid(), answered_at = now(), rows = '{}' where id = a.id;
  if p_person is null then
    insert into door_others (team_id, key, npn, name) values (tid, a.key, coalesce(a.npn, ''), a.name) on conflict do nothing;
  else
    perform team_people_say(p_person, auth.uid(), who, 'note', 'Is ' || a.name || ' in Eterna');
    -- what Eterna said about that name, saved now (only a kind that already saves by itself; the rest comes with the next OK)
    for k, v in select * from jsonb_each(a.rows) loop
      if k in ('contracting', 'onboarding', 'calls') and coalesce((select (oks ->> k)::int from door_teams where team_id = tid), 0) >= 3 then perform door_apply(tid, k, (v ->> 'day')::date, p_person, v -> 'row', jsonb_build_array('From Eterna'), null); end if;
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end; $function$;

CREATE OR REPLACE FUNCTION public.door_ideas(p_team uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x jsonb; n int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('door_ideas'));
  if (select count(*) from ideas where source = 'grok' and created_at > now() - interval '1 day') + jsonb_array_length(p) > 20 then raise exception '20 ideas a day at most' using errcode = 'P0001'; end if;
  for x in select * from jsonb_array_elements(p) loop
    if exists (select 1 from ideas where source = 'grok' and status not in ('live', 'not_now') and lower(title) = lower(x ->> 'title')) then continue; end if;
    insert into ideas (title, short, source, extra) values (left(x ->> 'title', 120), left(x ->> 'saw', 600), 'grok', jsonb_build_object('where', left(x ->> 'where', 200), 'why', left(x ->> 'why', 300), 'fix', left(x ->> 'fix', 600))); n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'result', n || ' added to the list', 'rows', jsonb_array_length(p));
end; $function$;

CREATE OR REPLACE FUNCTION public.door_stop(p_team uuid, p_why text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare w text := case p_why when 'signed_out' then 'Eterna signed the bot out. Open Grok and sign it in again.' when 'page_changed' then 'An Eterna page looks different, so the bot stopped.' else 'The Eterna bot stopped and couldn’t finish.' end; t door_teams;
begin
  select * into t from door_teams where team_id = p_team for update;
  update door_teams set stopped = w, alerted_at = coalesce(alerted_at, now()) where team_id = p_team;
  if t.alerted_at is null then perform door_tell(p_team, 'Eterna updates stopped', w, 'eterna_stop:' || p_team || ':' || extract(epoch from now())::bigint); end if;
  return jsonb_build_object('ok', true, 'result', 'told an admin. Stop here and don’t try to sign in again');
end; $function$;

CREATE OR REPLACE FUNCTION public.door_admin()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform door_admin_only();
  return coalesce((select jsonb_agg(jsonb_build_object('team', t.id, 'name', t.name, 'test', coalesce(t.is_test, false), 'on', coalesce(d.is_on, false), 'documents', exists (select 1 from handbook_teams hb where hb.team_id = t.id and hb.is_on), 'key', case when d.key_hash is not null then jsonb_build_object('ends', d.key_ends, 'at', d.key_at) end,
      'saving', coalesce((select is_on from save_teams z where z.team_id = t.id), false), 'retention', coalesce((select is_on from retention_teams z where z.team_id = t.id), false), 'hook', d.hook_url is not null and d.hook_key is not null, 'oks', coalesce(d.oks, '{}'::jsonb), 'last', coalesce(d.last, '{}'::jsonb), 'stopped', d.stopped, 'left', 3 - (select count(*) from unnest(d.refreshed) r where r > now() - interval '1 day'),
      'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'at', r.at, 'status', r.status, 'got', r.got, 'odd', r.odd, 'notes', r.notes, 'n', jsonb_array_length(r.items),
          'items', case when r.status in ('waiting', 'odd', 'saved') then (select jsonb_agg(jsonb_build_object('name', i ->> 'name', 'words', i -> 'words')) from jsonb_array_elements(r.items) i) end,
          'undo', r.status = 'saved' and r.before is not null and jsonb_array_length(r.before) > 0 and not exists (select 1 from door_runs z where z.team_id = r.team_id and z.kind = r.kind and z.status = 'saved' and z.at > r.at)) order by r.at desc)
        from (select * from door_runs where team_id = t.id and status <> 'replaced' order by at desc limit 12) r), '[]'::jsonb),
      'others', coalesce((select jsonb_agg(jsonb_build_object('name', o.name, 'npn', nullif(o.npn, ''), 'status', o.status, 'at', o.seen_at) order by o.name) from door_others o where o.team_id = t.id), '[]'::jsonb)) order by coalesce(t.is_test, false), t.created_at)
    from agent_teams t left join door_teams d on d.team_id = t.id where t.kind = 'house' and t.active), '[]'::jsonb);
end; $function$;

CREATE OR REPLACE FUNCTION public.retention_team(p_month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tid uuid := team_tracker_scope();
begin return retention_json(tid, p_month) || jsonb_build_object('me', auth.uid()); end; $function$;

drop function if exists public.door_idea_bot(text);
alter table public.door_asks drop column if exists who;
alter table public.door_teams drop column if exists chat;
