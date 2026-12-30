-- Undo for 409 (P1229: Athena asks Eterna Watcher). Run whole, after the athena and eterna-door functions are put back. The notes stay as
-- they are now, also the ones the bot added; the comp grid keeps every rate it has. Questions and who asked them go.
begin;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') or to_regnamespace('cron') is not null then perform cron.unschedule('handbook-tick'); end if;
end $$;
-- 1. The lines put into functions that were here already, taken out again
do $do$
begin
  execute replace(replace(pg_get_functiondef('public.door_open(text)'::regprocedure), E'\r', ''), ', ''gather'', exists (select 1 from handbook_teams g where g.team_id = d.team_id and g.gather)', '');
  execute replace(replace(pg_get_functiondef('public.door_admin()'::regprocedure), E'\r', ''), 'exists (select 1 from handbook_fed(t.id))', 'exists (select 1 from handbook_teams hb where hb.team_id = t.id and hb.is_on)');
  execute replace(replace(pg_get_functiondef('public.athena_home()'::regprocedure), E'\r', ''), '''asking'', handbook_asking(me), ', '');
  execute replace(replace(replace(pg_get_functiondef('public.athena_call_as(uuid, text, jsonb)'::regprocedure), E'\r', ''), ' ''my_pay_grid'', ''my_eterna'',', ''), '
    when ''my_pay_grid'' then my_pay_grid(case when p_args ->> ''p_level'' ~ ''^\d{2,3}$'' then (p_args ->> ''p_level'')::int end)
    when ''my_eterna'' then my_eterna()', '');
  execute replace(pg_get_functiondef('public.my_notification_list()'::regprocedure), 'and (t.type <> ''athena_answer'' or handbook_team(p.id) is not null) and (t.type <> ''handbook_news'' or handbook_leads(p.id, handbook_team(p.id))) ', '');
end $do$;
-- 2. The functions as 393 and 382 had them
drop function if exists public.handbook_from(uuid, text, text, text);
create or replace function public.handbook_mine() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('team', (select name from agent_teams where id = h.team_id), 'agency', h.agency, 'ask_who', h.ask_who, 'leads', l.yes,
      'topics', coalesce((select jsonb_agg(jsonb_build_object('topic', x.topic, 'titles', x.titles) order by x.topic) from
        (select s.topic, jsonb_agg(s.title order by s.title) titles from handbook_sections s where s.team_id = h.team_id and (l.yes or not s.leaders) group by s.topic) x), '[]'::jsonb))
    from handbook_teams h cross join lateral (select handbook_leads(auth.uid(), h.team_id) yes) l where h.team_id = handbook_team(auth.uid())
$$;
create or replace function public.handbook_read(p_titles text[], p_words text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := handbook_team(auth.uid()); led boolean := handbook_leads(auth.uid(), tid); q tsquery; res jsonb; hold int := 0;
begin
  if tid is null then return null; end if;
  -- any of the words, best first
  select to_tsquery('english', string_agg(quote_literal(w), ' | ')) into q from unnest(tsvector_to_array(to_tsvector('english', left(coalesce(p_words, ''), 400)))) w;
  with hit as (
    select s.*, 0 as rank_, array_position(array(select lower(btrim(t)) from unnest(coalesce(p_titles, '{}')) t), lower(s.title))::real as ord from handbook_sections s
     where s.team_id = tid and lower(s.title) in (select lower(btrim(t)) from unnest(coalesce(p_titles, '{}')) t)
    union all
    select x.*, 1, -ts_rank(x.find, q) from (select * from handbook_sections s where q is not null and s.team_id = tid and s.find @@ q and lower(s.title) not in (select lower(btrim(t)) from unnest(coalesce(p_titles, '{}')) t) order by ts_rank(s.find, q) desc limit 3) x
  ), may as (select * from hit where led or not leaders order by rank_, ord limit 6)
  select coalesce((select jsonb_agg(jsonb_build_object('title', title, 'body', body, 'from', source, 'link', link, 'document_date', dated, 'last_checked', checked, 'leaders_only', case when leaders then true end) order by rank_, ord) from may), '[]'::jsonb),
         (select count(*) from hit where leaders and not led and (rank_ = 0 or ord = (select min(ord) from hit where rank_ = 1))) into res, hold;
  return jsonb_build_object('sections', res, 'held', hold);
end; $$;
create or replace function public.handbook_undo(p_was uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w handbook_was; s handbook_sections;
begin
  select * into w from handbook_was where id = p_was; select * into s from handbook_sections where id = w.section_id for update;
  if s.id is null or w.was is null then raise exception 'That’s already gone' using errcode = 'P0001'; end if;
  perform handbook_may(s.team_id);
  if s.body is distinct from w.now ->> 'body' or exists (select 1 from handbook_was z where z.section_id = s.id and z.at > w.at) then raise exception 'It was changed again since. Change it back by hand' using errcode = 'P0001'; end if;
  update handbook_sections set body = w.was ->> 'body', checked = (w.was ->> 'checked')::date, updated_at = now(), updated_by = auth.uid() where id = s.id;
  delete from handbook_was where id = w.id;
  return jsonb_build_object('ok', true);
end; $$;
create or replace function public.handbook_account_gone() returns trigger
language plpgsql security definer set search_path = public as $$ begin delete from handbook_asks where agent_id = new.id; return new; end; $$;
create or replace function public.handbook_list(p_team uuid, p_docs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb; o handbook_docs; n int := 0;
begin
  if not exists (select 1 from handbook_teams where team_id = p_team and is_on) then return jsonb_build_object('off', true); end if;
  for d in select * from jsonb_array_elements(p_docs) limit 200 loop
    select * into o from handbook_docs where team_id = p_team and title = d ->> 'title' for update;
    insert into handbook_docs as h (team_id, title, updated, asked) values (p_team, d ->> 'title', d ->> 'updated', true)
    on conflict (team_id, title) do update set asked = h.asked or h.updated is distinct from excluded.updated, updated = excluded.updated, seen_at = now();
    n := n + 1;
    -- nothing new in it: what she says from it was right as of today
    if o.title is not null and not o.asked and o.updated is not distinct from d ->> 'updated' then update handbook_sections set checked = current_date where team_id = p_team and lower(source) = lower(o.title); end if;
  end loop;
  return jsonb_build_object('got', n, 'send', coalesce((select jsonb_agg(title order by title) from (select title from handbook_docs where team_id = p_team and asked and seen_at > now() - interval '1 hour' order by title limit 40) x), '[]'::jsonb));
end; $$;
create or replace function public.handbook_from(p_team uuid, p_doc text, p_hash text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when h.is_on then jsonb_build_object('known', exists (select 1 from handbook_docs where team_id = p_team and title = p_doc), 'same', exists (select 1 from handbook_docs where team_id = p_team and title = p_doc and hash = p_hash),
      'agency', h.agency, 'topics', (select jsonb_agg(distinct topic) from handbook_sections where team_id = p_team),
      'sections', coalesce((select jsonb_agg(jsonb_build_object('title', title, 'body', body, 'leaders', leaders)) from handbook_sections where team_id = p_team and lower(source) = lower(p_doc)), '[]'::jsonb)) end
    from handbook_teams h where h.team_id = p_team
$$;
create or replace function public.handbook_propose(p_team uuid, p_doc text, p_hash text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x jsonb; s handbook_sections; n int := 0; dc handbook_docs;
begin
  select * into dc from handbook_docs where team_id = p_team and title = p_doc for update;
  if dc.title is null or not exists (select 1 from handbook_teams where team_id = p_team and is_on) then raise exception 'off' using errcode = 'P0001'; end if;
  update handbook_changes set status = 'replaced', settled_at = now() where team_id = p_team and doc = p_doc and status = 'waiting';
  for x in select * from jsonb_array_elements(p_items) limit 30 loop
    s := null; select * into s from handbook_sections where team_id = p_team and lower(title) = lower(btrim(x ->> 'title'));
    if s.id is not null and (lower(coalesce(s.source, '')) <> lower(p_doc) or s.body = btrim(x ->> 'body')) then continue; end if;   -- never touches what came from another document
    insert into handbook_changes (team_id, doc, updated, section_id, title, topic, leaders, was, body)
    values (p_team, p_doc, dc.updated, s.id, left(btrim(x ->> 'title'), 120), left(coalesce(s.topic, nullif(btrim(x ->> 'topic'), ''), 'Other'), 60), coalesce(s.leaders, (x ->> 'leaders')::boolean, true), s.body, left(btrim(x ->> 'body'), 4000));
    n := n + 1;
  end loop;
  update handbook_docs set hash = p_hash, asked = false, seen_at = now() where team_id = p_team and title = p_doc;
  if n = 0 then update handbook_sections set checked = current_date where team_id = p_team and lower(source) = lower(p_doc);
  elsif not exists (select 1 from agent_teams where id = p_team and is_test) then
    perform route_notify_admins('handbook_change', '“' || left(p_doc, 80) || '” changed', n || case when n = 1 then ' part' else ' parts' end || ' of what Athena knows would change. Look at old and new, then tap Save.', '/admin/agents?tab=tracker&handbook=1', 'handbook:' || p_team || ':' || p_doc || ':' || left(p_hash, 12));
  end if;
  return jsonb_build_object('ok', true, 'changes', n);
end; $$;
create or replace function public.handbook_waiting(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'doc', c.doc, 'updated', c.updated, 'title', c.title, 'was', c.was, 'body', c.body, 'leaders', c.leaders, 'at', c.at) order by c.doc, c.title), '[]'::jsonb) from handbook_changes c where c.team_id = p_team and c.status = 'waiting' $$;
create or replace function public.handbook_change_answer(p_change uuid, p_save boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c handbook_changes; sid uuid;
begin
  select * into c from handbook_changes where id = p_change for update;
  perform handbook_may(c.team_id);
  if c.id is null or c.status <> 'waiting' then raise exception 'Someone already answered that one' using errcode = 'P0001'; end if;
  if p_save is true then
    if c.section_id is not null then perform handbook_put(c.section_id, c.was, c.body, 'document'); update handbook_sections set dated = current_date where id = c.section_id;
    else
      insert into handbook_sections (team_id, topic, title, body, leaders, source, dated, updated_by) values (c.team_id, coalesce(c.topic, 'Other'), c.title, c.body, c.leaders, c.doc, current_date, auth.uid()) returning id into sid;
      insert into handbook_was (section_id, now, how, by_id) values (sid, jsonb_build_object('body', c.body), 'document', auth.uid());
    end if;
  end if;
  update handbook_changes set status = case when p_save is true then 'saved' else 'skipped' end, settled_at = now(), settled_by = auth.uid() where id = c.id;
  return jsonb_build_object('waiting', handbook_waiting(c.team_id));
end; $$;
create or replace function public.handbook_admin() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('team', t.id, 'name', t.name, 'test', coalesce(t.is_test, false), 'set', h.team_id is not null, 'on', coalesce(h.is_on, false), 'agency', h.agency, 'ask_who', h.ask_who, 'waiting', handbook_waiting(t.id),
      'sections', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'topic', s.topic, 'title', s.title, 'body', s.body, 'leaders', s.leaders, 'source', s.source, 'link', s.link, 'dated', s.dated, 'checked', s.checked, 'by', p.full_name, 'at', s.updated_at) order by s.topic, s.title)
        from handbook_sections s left join profiles p on p.id = s.updated_by where s.team_id = t.id), '[]'::jsonb),
      'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'question', q.question, 'times', (select count(*) from handbook_asks a where a.question_id = q.id), 'thumbs', (select count(*) from handbook_asks a where a.question_id = q.id and a.why = 'thumb'),
          'people', coalesce((select jsonb_agg(distinct p.full_name) from handbook_asks a join profiles p on p.id = a.agent_id where a.question_id = q.id), '[]'::jsonb), 'last', coalesce((select max(a.at) from handbook_asks a where a.question_id = q.id), q.at))
          order by (select count(*) from handbook_asks a where a.question_id = q.id) desc, q.at desc) from handbook_questions q where q.team_id = t.id and q.status = 'open'), '[]'::jsonb)) order by coalesce(t.is_test, false), t.created_at)
    from agent_teams t left join handbook_teams h on h.team_id = t.id where t.kind = 'house' and t.active), '[]'::jsonb);
end; $$;
create or replace function public.handbook_week() returns int
language plpgsql security definer set search_path = public as $$
declare n int; top text;
begin
  select count(*), string_agg('“' || left(x.question, 90) || '” (' || x.c || ')', ', ' order by x.c desc, x.last desc) filter (where x.r <= 3) into n, top from
    (select q.question, count(*) c, max(a.at) last, row_number() over (order by count(*) desc, max(a.at) desc) r from handbook_questions q join handbook_asks a on a.question_id = q.id join agent_teams t on t.id = q.team_id
      where q.status = 'open' and a.at > now() - interval '7 days' and not coalesce(t.is_test, false) group by q.id, q.question) x;
  if n = 0 then return 0; end if;
  return route_notify_admins('handbook_week', 'Athena couldn’t answer ' || n || case when n = 1 then ' question' else ' questions' end || ' this week', top, '/admin/agents?tab=tracker&handbook=1', 'handbook_week:' || to_char(now(), 'IYYY-IW'));
end; $$;
create or replace function public.door_refresh(p_team uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t door_teams;
begin
  select * into t from door_teams where team_id = p_team for update;
  if t.team_id is null or not t.is_on or t.hook_url is null or t.hook_key is null then return jsonb_build_object('error', 'Add the bot’s webhook first'); end if;
  if (select count(*) from unnest(t.refreshed) r where r > now() - interval '1 day') >= 3 then return jsonb_build_object('error', 'That’s 3 refreshes in a day. The bot comes by itself each morning'); end if;
  update door_teams set refreshed = array(select r from unnest(t.refreshed) r where r > now() - interval '1 day') || now() where team_id = p_team;
  return jsonb_build_object('url', t.hook_url, 'key', t.hook_key);
end; $$;
revoke all on function public.handbook_from(uuid, text, text) from public, anon, authenticated;
grant execute on function public.handbook_from(uuid, text, text) to service_role;
-- 3. What 409 added
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('door_academy', 'handbook_answer', 'handbook_ask', 'handbook_asking', 'handbook_day', 'handbook_door', 'handbook_fed', 'handbook_fill', 'handbook_fresh', 'handbook_gather', 'handbook_keep', 'handbook_late', 'handbook_named', 'handbook_next', 'handbook_note', 'handbook_old', 'handbook_refresh', 'handbook_refuse', 'handbook_ring', 'handbook_same', 'handbook_stopped', 'handbook_tell', 'handbook_tick', 'handbook_todo', 'handbook_todo_one', 'handbook_when', 'my_eterna', 'my_pay_grid', 'pay_grid_answer', 'pay_grid_put', 'pay_grid_seen', 'pay_grid_take', 'pay_grid_undo', 'pay_grid_words') loop execute format('drop function %s', f); end loop;
end $$;
drop table if exists public.handbook_live_asks, public.handbook_live, public.pay_grid_runs;
alter table public.handbook_teams drop column if exists door_team, drop column if exists gather;
alter table public.handbook_docs drop column if exists kind, drop column if exists link, drop column if exists read_on, drop column if exists words;
alter table public.handbook_changes drop column if exists why, drop column if exists link;
alter table public.door_teams drop column if exists want_at, drop column if exists academy_out;
alter table public.pay_rates drop column if exists gone;
update public.handbook_was set how = 'document' where how = 'bot';
alter table public.handbook_was drop constraint if exists handbook_was_how_check;
alter table public.handbook_was add constraint handbook_was_how_check check (how in ('leader', 'admin', 'document'));
delete from public.notifications where type in ('athena_answer', 'handbook_news');
delete from public.notification_types where type in ('athena_answer', 'handbook_news');
commit;
