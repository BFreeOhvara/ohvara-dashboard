-- 406_p1283_finish.sql — P1283: finish Saint Imperial.
--
--   * A name in Eterna that's short for (or longer than) a leader's own name is asked about too. Leaders have no row on the Agents page until somebody says
--     "that's them"; then they get one. Nobody is ever joined by a guess.
--   * Ideas from the bots: 10 a day for each bot (first word of the title), and the real reason when it's too many.
--   * The bot stopped: its own kind of alert, phone and email, that opens the bot's chat (door_teams.chat, set by hand; the address isn't in this repo).
--   * retention_team tells an admin, and only an admin, what it's waiting for.
--   Undo: supabase/undo/406_undo.sql

alter table public.door_asks add column if not exists who uuid[] not null default '{}';
comment on column public.door_asks.who is 'P1283: people on the team (profiles) with no row on the Agents page yet, offered beside options.';
alter table public.door_teams add column if not exists chat text check (chat ~ '^https://grok\.com/bot/[0-9a-f-]{36}$');
comment on column public.door_teams.chat is 'P1283: where the bot''s own chat is, so the "sign it in again" alert opens it.';
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select 'eterna_stop', array['admin'], 'The Eterna bot needs a sign-in', true, 'notify', true, true, false, true, coalesce((select max(sort) from public.notification_types), 0) + 1, false
 where not exists (select 1 from public.notification_types where type = 'eterna_stop');

create or replace function public.door_idea_bot(p_title text) returns text language sql immutable set search_path = public as $$
  select case when w in ('tester', 'checker', 'improver', 'watcher', 'eterna') then w else 'other' end from (select lower(coalesce(substring(btrim(coalesce(p_title, '')) from '^[A-Za-z]+'), '')) w) x $$;
revoke all on function public.door_idea_bot(text) from public, anon, authenticated;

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

create or replace function public.door_for(p_team uuid) returns jsonb language sql stable security definer set search_path to 'public' as $function$
  -- P1283: an option is somebody on the Agents page, or a person on the team who isn't on it yet
  with o as (select a.id ask, a.name nm, x.id, x.name from door_asks a cross join lateral (
      select p.id, p.name from team_people p where p.id = any (a.options) and p.out is null
      union all select f.id, f.full_name from profiles f where f.id = any (a.who) and coalesce(f.is_active, true) and exists (select 1 from agent_team_members m where m.agent_id = f.id and m.team_id = p_team)) x
    where a.team_id = p_team and a.status = 'open'
      and not (a.npn is null and exists (select 1 from door_asks z where z.team_id = a.team_id and z.key = a.key and z.status = 'open' and z.npn is not null)))   -- the same name with and without its license number is one question
  select case when d.is_on then jsonb_build_object('stopped', d.stopped is not null, 'asks', coalesce((select jsonb_agg(z.j order by z.nm) from (select o.nm, jsonb_build_object('id', o.ask, 'name', o.nm, 'options', jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name) order by o.name)) j
      from o group by o.ask, o.nm) z), '[]'::jsonb)) end from door_teams d where d.team_id = p_team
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

create or replace function public.door_ideas(p_team uuid, p jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare x jsonb; n int := 0; b record;
begin
  perform pg_advisory_xact_lock(hashtext('door_ideas'));
  -- P1283: each bot has its own 10 a day, so one busy bot never shuts the others out. Too many = nothing is kept and the answer says why.
  for b in select door_idea_bot(e ->> 'title') bot, count(*)::int n from jsonb_array_elements(p) e group by 1 loop
    if (select count(*) from ideas where source = 'grok' and created_at > now() - interval '1 day' and door_idea_bot(title) = b.bot) + b.n > 10 then
      return jsonb_build_object('error', case b.bot when 'other' then 'Ideas that don’t start with a bot’s name share 10 a day' else initcap(b.bot) || ' may send 10 ideas a day' end || ', and '
        || (select count(*) from ideas where source = 'grok' and created_at > now() - interval '1 day' and door_idea_bot(title) = b.bot) || ' came in over the last 24 hours. Nothing was kept from this message. Send the best ones tomorrow.');
    end if;
  end loop;
  for x in select * from jsonb_array_elements(p) loop
    if exists (select 1 from ideas where source = 'grok' and status not in ('live', 'not_now') and lower(title) = lower(x ->> 'title')) then continue; end if;
    insert into ideas (title, short, source, extra) values (left(x ->> 'title', 120), left(x ->> 'saw', 600), 'grok', jsonb_build_object('where', left(x ->> 'where', 200), 'why', left(x ->> 'why', 300), 'fix', left(x ->> 'fix', 600))); n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'result', n || ' added to the list', 'rows', jsonb_array_length(p));
end; $function$;

create or replace function public.door_stop(p_team uuid, p_why text) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare w text := case p_why when 'signed_out' then 'Eterna signed the bot out. Open Grok and sign it in again.' when 'page_changed' then 'An Eterna page looks different, so the bot stopped.' else 'The Eterna bot stopped and couldn’t finish.' end; t door_teams; test_ boolean;
begin
  select * into t from door_teams where team_id = p_team for update;
  -- P1283: the first stop since a good run rings, then once a day while it lasts. It goes to the phone and by email, and opens the bot's own chat.
  if t.stopped is null or t.alerted_at is null or t.alerted_at < now() - interval '20 hours' then
    update door_teams set stopped = w, alerted_at = now() where team_id = p_team;
    select coalesce(is_test, false) into test_ from agent_teams where id = p_team;
    if not coalesce(test_, false) then
      perform route_notify_admins('eterna_stop', case p_why when 'signed_out' then 'Sign the Eterna bot in again' else 'Eterna updates stopped' end,
        case p_why when 'signed_out' then 'Eterna signed it out, so this morning’s numbers didn’t come in. Tap to open the bot, then sign in to Eterna there.' else w end,
        coalesce(t.chat, '/admin/agents?tab=tracker&eterna=1'), 'eterna_stop:' || p_team || ':' || extract(epoch from now())::bigint);
    end if;
  else update door_teams set stopped = w where team_id = p_team; end if;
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
      'saving', coalesce((select is_on from save_teams z where z.team_id = t.id), false), 'retention', coalesce((select is_on from retention_teams z where z.team_id = t.id), false), 'hook', d.hook_url is not null and d.hook_key is not null, 'oks', coalesce(d.oks, '{}'::jsonb), 'last', coalesce(d.last, '{}'::jsonb), 'stopped', d.stopped, 'chat', d.chat, 'left', 3 - (select count(*) from unnest(d.refreshed) r where r > now() - interval '1 day'),
      'runs', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'at', r.at, 'status', r.status, 'got', r.got, 'odd', r.odd, 'notes', r.notes, 'n', jsonb_array_length(r.items),
          'items', case when r.status in ('waiting', 'odd', 'saved') then (select jsonb_agg(jsonb_build_object('name', i ->> 'name', 'words', i -> 'words')) from jsonb_array_elements(r.items) i) end,
          'undo', r.status = 'saved' and r.before is not null and jsonb_array_length(r.before) > 0 and not exists (select 1 from door_runs z where z.team_id = r.team_id and z.kind = r.kind and z.status = 'saved' and z.at > r.at)) order by r.at desc)
        from (select * from door_runs where team_id = t.id and status <> 'replaced' order by at desc limit 12) r), '[]'::jsonb),
      'others', coalesce((select jsonb_agg(jsonb_build_object('name', o.name, 'npn', nullif(o.npn, ''), 'status', o.status, 'at', o.seen_at) order by o.name) from door_others o where o.team_id = t.id), '[]'::jsonb)) order by coalesce(t.is_test, false), t.created_at)
    from agent_teams t left join door_teams d on d.team_id = t.id where t.kind = 'house' and t.active), '[]'::jsonb);
end; $function$;

create or replace function public.retention_team(p_month date default null) returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare tid uuid := team_tracker_scope(); j jsonb := retention_json(tid, p_month);
begin
  if j is null then return null; end if;
  -- P1283: only an admin is told what to do about it
  if is_admin() then j := j || jsonb_build_object('next', (select jsonb_build_object('stopped', d.stopped is not null, 'chat', d.chat, 'wait', (select count(*) from door_runs r where r.team_id = tid and r.kind in ('policies', 'calls') and r.status in ('waiting', 'odd'))) from door_teams d where d.team_id = tid)); end if;
  return j || jsonb_build_object('me', auth.uid());
end; $function$;
