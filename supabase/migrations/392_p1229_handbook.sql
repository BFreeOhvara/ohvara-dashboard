-- P1229 (Brayden, Dec 22 and 25) — Athena's handbook: how a team's own agency works. OFF for every team until an admin turns it on.
--   * The words live only here, one copy per team. They are that agency's own material: never in the code, never on another team.
--   * Who may hear it is decided here, from who is signed in: active members and leaders of that team, while it is on. Everybody
--     else gets null, the same as if there were no handbook. "Leaders only" sections never leave here for anyone but a leader.
--   * A leader can correct a section (old next to new, their name and the date, Undo). The weekly check of the agency's own
--     documents only ever proposes: a leader or an admin taps OK before she uses it.
--   * What she couldn't answer goes on a list for the admins, once per question, with who asked and how often.

-- 1. Tables: no policies, no direct rights ----------------------------------------------------------------------------------
create table if not exists public.handbook_teams (
  team_id uuid primary key references public.agent_teams(id) on delete cascade,
  is_on   boolean not null default false,
  agency  text not null check (char_length(agency) between 2 and 40),     -- what the team calls it: "Eterna"
  ask_who text check (char_length(ask_who) <= 40),                         -- who she sends them to when the documents don't say
  updated_at timestamptz not null default now(), updated_by uuid references public.profiles(id) on delete set null
);
create table if not exists public.handbook_sections (
  id       uuid primary key default gen_random_uuid(),
  team_id  uuid not null references public.handbook_teams(team_id) on delete cascade,
  topic    text not null check (char_length(topic) between 1 and 60),
  title    text not null check (char_length(title) between 3 and 120),
  body     text not null check (char_length(body) between 3 and 4000),
  also     text not null default '' check (char_length(also) <= 400),      -- other words people use for it
  leaders  boolean not null default false,
  source   text check (char_length(source) <= 160), link text check (link ~ '^https://[^\s"<>]+$' and char_length(link) <= 400),
  dated    date, checked date not null default current_date,               -- the document's own date; the day it was last checked
  updated_at timestamptz not null default now(), updated_by uuid references public.profiles(id) on delete set null,
  find     tsvector generated always as (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', also), 'A') || setweight(to_tsvector('english', body), 'B')) stored
);
create unique index if not exists handbook_sections_title on public.handbook_sections (team_id, lower(title));
create index if not exists handbook_sections_find on public.handbook_sections using gin (find);
create table if not exists public.handbook_was (                           -- every change, and what Undo puts back
  id         uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.handbook_sections(id) on delete cascade,
  was        jsonb, now jsonb not null,                                    -- was null = the section was new
  how        text not null check (how in ('leader', 'admin', 'document')),
  by_id      uuid references public.profiles(id) on delete set null,
  at         timestamptz not null default clock_timestamp()
);
create index if not exists handbook_was_section on public.handbook_was (section_id, at desc);
create table if not exists public.handbook_docs (                          -- the agency's document list, as last seen
  team_id uuid not null references public.handbook_teams(team_id) on delete cascade,
  title   text not null check (char_length(title) <= 160),
  updated text check (char_length(updated) <= 40), hash text,
  asked   boolean not null default true,                                   -- new or changed, and we still need its words
  seen_at timestamptz not null default now(),
  primary key (team_id, title)
);
create table if not exists public.handbook_changes (                       -- waiting for a leader's or an admin's OK
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.handbook_teams(team_id) on delete cascade,
  doc        text not null, updated text,
  section_id uuid references public.handbook_sections(id) on delete cascade,   -- null = a new section
  title      text not null check (char_length(title) between 3 and 120), topic text, leaders boolean not null default false,
  was        text, body text not null check (char_length(body) between 3 and 4000),
  status     text not null default 'waiting' check (status in ('waiting', 'saved', 'skipped', 'replaced')),
  at         timestamptz not null default now(), settled_at timestamptz, settled_by uuid references public.profiles(id) on delete set null
);
create index if not exists handbook_changes_wait on public.handbook_changes (team_id) where status = 'waiting';
create table if not exists public.handbook_questions (
  id       uuid primary key default gen_random_uuid(),
  team_id  uuid not null references public.handbook_teams(team_id) on delete cascade,
  question text not null check (char_length(question) between 1 and 300),
  key      text not null,                                                  -- the same question in other words lands on one line
  status   text not null default 'open' check (status in ('open', 'answered', 'dropped')),
  section_id uuid references public.handbook_sections(id) on delete set null,
  at       timestamptz not null default now(), settled_at timestamptz
);
create index if not exists handbook_questions_open on public.handbook_questions (team_id) where status = 'open';
create table if not exists public.handbook_asks (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.handbook_questions(id) on delete cascade,
  agent_id    uuid not null references public.profiles(id) on delete cascade,
  message_id  uuid references public.athena_messages(id) on delete set null,   -- her answer, for a thumbs down
  why         text not null check (why in ('missing', 'thumb')),
  at          timestamptz not null default now()
);
create index if not exists handbook_asks_q on public.handbook_asks (question_id);
create index if not exists handbook_asks_agent on public.handbook_asks (agent_id);
create unique index if not exists handbook_asks_once on public.handbook_asks (agent_id, message_id) where why = 'thumb';
do $$
declare t text;
begin
  foreach t in array array['handbook_teams', 'handbook_sections', 'handbook_was', 'handbook_docs', 'handbook_changes', 'handbook_questions', 'handbook_asks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select v.type, v.roles, v.label, false, null, true, false, false, true, coalesce((select max(sort) from public.notification_types), 0) + v.n, true
  from (values ('handbook_week', array['admin'], 'What Athena couldn’t answer this week', 1), ('handbook_change', array['admin'], 'An agency document changed', 2)) as v(type, roles, label, n)
 where not exists (select 1 from public.notification_types x where x.type = v.type);

-- 2. Who may hear it. The one rule everything below asks -----------------------------------------------------------------------
create or replace function public.handbook_team(p_agent uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select t.id from handbook_teams h join agent_teams t on t.id = h.team_id join profiles p on p.id = p_agent
   where h.is_on and t.active and t.kind = 'house' and p.role::text = 'agent' and coalesce(p.is_active, true) and p.deleted_at is null
     and (t.leader_id = p_agent or exists (select 1 from agent_team_members m where m.agent_id = p_agent and m.team_id = t.id))
   order by (t.leader_id = p_agent) desc, t.created_at limit 1
$$;
create or replace function public.handbook_leads(p_agent uuid, p_team uuid) returns boolean
language sql stable security definer set search_path = public as $$ select p_team is not null and p_agent in (select team_leaders(p_team)) $$;
-- What a team's leader or an admin may change; anyone else is refused.
create or replace function public.handbook_may(p_team uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if is_admin() then return; end if;
  if auth.uid() is not null and handbook_team(auth.uid()) = p_team and handbook_leads(auth.uid(), p_team) then return; end if;
  raise exception 'Only a Team Leader can change that' using errcode = '42501';
end; $$;
create or replace function public.handbook_key(p text) returns text language sql immutable set search_path = public as $$
  select coalesce(string_agg(w, ' ' order by w), '') from (select distinct w from unnest(tsvector_to_array(to_tsvector('english', coalesce(p, '')))) w) x $$;

-- 3. Athena reads, as the person who is signed in -----------------------------------------------------------------------------
-- The list of titles. Null = nothing, for whatever reason: she is told the same either way.
create or replace function public.handbook_mine() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('team', (select name from agent_teams where id = h.team_id), 'agency', h.agency, 'ask_who', h.ask_who, 'leads', l.yes,
      'topics', coalesce((select jsonb_agg(jsonb_build_object('topic', x.topic, 'titles', x.titles) order by x.topic) from
        (select s.topic, jsonb_agg(s.title order by s.title) titles from handbook_sections s where s.team_id = h.team_id and (l.yes or not s.leaders) group by s.topic) x), '[]'::jsonb))
    from handbook_teams h cross join lateral (select handbook_leads(auth.uid(), h.team_id) yes) l where h.team_id = handbook_team(auth.uid())
$$;
-- Whole sections: the titles she picked, then the best matches for the words. held = a leaders-only section fits, and they aren't one.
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

-- The talk so far, longer than the usual 10 messages in 12 hours, so "what about the other thing" still works tomorrow. Same shape
-- as athena_say's history; what they just typed is left out.
create or replace function public.handbook_talk(p_msg uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when handbook_team(auth.uid()) is not null then coalesce((select jsonb_agg(jsonb_build_object('role', m.role, 'text', m.text, 'cards', m.cards,
           'settled', (select jsonb_object_agg(x.id, x.status) from athena_actions x where x.agent_id = auth.uid() and x.id::text in (select c ->> 'action_id' from jsonb_array_elements(m.cards) c))) order by m.at)
      from (select * from athena_messages where agent_id = auth.uid() and id is distinct from p_msg and at > now() - interval '3 days' order by at desc limit 24) m), '[]'::jsonb) end
$$;

-- 4. A leader corrects it: "that changed, it's 12 states now" -------------------------------------------------------------------
create or replace function public.handbook_put(p_section uuid, p_was text, p_body text, p_how text) returns uuid
language plpgsql security definer set search_path = public as $$
declare s handbook_sections; wid uuid; b text := btrim(coalesce(p_body, ''));
begin
  select * into s from handbook_sections where id = p_section for update;
  if s.id is null then raise exception 'That part is gone' using errcode = 'P0001'; end if;
  if p_was is not null and s.body is distinct from p_was then raise exception 'Someone changed that part a moment ago. Look at it again first' using errcode = 'P0001'; end if;
  if char_length(b) not between 3 and 4000 then raise exception 'Keep it between a few words and 4,000 characters' using errcode = 'P0001'; end if;
  insert into handbook_was (section_id, was, now, how, by_id) values (s.id, jsonb_build_object('body', s.body, 'checked', s.checked), jsonb_build_object('body', b), p_how, auth.uid()) returning id into wid;
  update handbook_sections set body = b, checked = current_date, updated_at = now(), updated_by = auth.uid() where id = s.id;
  return wid;
end; $$;
-- Read one section to change it. Leaders of that team only.
create or replace function public.handbook_one(p_title text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := handbook_team(auth.uid());
begin
  perform handbook_may(tid);
  return (select jsonb_build_object('id', id, 'title', title, 'body', body, 'leaders', leaders) from handbook_sections where team_id = tid and lower(title) = lower(btrim(p_title)));
end; $$;
create or replace function public.handbook_teach(p_section uuid, p_was text, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform handbook_may((select team_id from handbook_sections where id = p_section));
  if (select count(*) from handbook_was where by_id = auth.uid() and at > now() - interval '1 day') >= 40 then raise exception 'That’s 40 changes in a day. Tell me the rest tomorrow' using errcode = 'P0001'; end if;
  return jsonb_build_object('was', handbook_put(p_section, coalesce(p_was, ''), p_body, case when is_admin() then 'admin' else 'leader' end));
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

-- 5. What she couldn't answer -------------------------------------------------------------------------------------------------
-- Written by the athena function, for the person whose sign-in it just checked. The same question in other words is one line.
create or replace function public.handbook_miss(p_agent uuid, p_question text, p_why text default 'missing', p_message uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid := handbook_team(p_agent); q text := left(btrim(regexp_replace(coalesce(p_question, ''), '\s+', ' ', 'g')), 300); k text := handbook_key(p_question); qid uuid;
begin
  if tid is null or q = '' then return null; end if;
  perform pg_advisory_xact_lock(hashtext('handbook:' || tid));
  if (select count(*) from handbook_asks where agent_id = p_agent and at > now() - interval '1 day') >= 60 then return null; end if;
  -- the same words, or nearly: three in four of all the words in the two
  select x.id into qid from (select z.id, z.at, (select count(*) from unnest(string_to_array(z.key, ' ')) w where w = any (string_to_array(k, ' ')))::numeric n, cardinality(string_to_array(z.key, ' ')) a, cardinality(string_to_array(k, ' ')) b
     from handbook_questions z where z.team_id = tid and z.status = 'open') x where k <> '' and x.n / greatest(x.a + x.b - x.n, 1) >= 0.75 order by x.n desc, x.at limit 1;
  if qid is null then insert into handbook_questions (team_id, question, key) values (tid, q, k) returning id into qid; end if;
  insert into handbook_asks (question_id, agent_id, message_id, why) values (qid, p_agent, p_message, p_why) on conflict do nothing;
  return qid;
end; $$;
-- Thumbs down on one of her answers: the question it answered goes on the list. Tap again to take it back.
create or replace function public.handbook_thumb(p_message uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m athena_messages; q text; qid uuid;
begin
  if handbook_team(me) is null then raise exception 'Not on for you' using errcode = '42501'; end if;
  select * into m from athena_messages where id = p_message and agent_id = me and role = 'athena';
  if m.id is null then raise exception 'That message is gone' using errcode = 'P0001'; end if;
  if p_on is true then
    select text into q from athena_messages where agent_id = me and role = 'you' and at <= m.at order by at desc limit 1;
    perform handbook_miss(me, coalesce(q, 'A message from Athena'), 'thumb', m.id);
  else
    delete from handbook_asks where agent_id = me and message_id = m.id and why = 'thumb' returning question_id into qid;
    delete from handbook_questions where id = qid and status = 'open' and not exists (select 1 from handbook_asks a where a.question_id = qid);
  end if;
  return jsonb_build_object('ok', true);
end; $$;
-- For her panel: is there a thumb to show, and which of her answers have one.
create or replace function public.handbook_thumbs() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when handbook_team(auth.uid()) is not null then coalesce((select jsonb_agg(message_id) from handbook_asks where agent_id = auth.uid() and why = 'thumb' and message_id is not null and at > now() - interval '30 days'), '[]'::jsonb) end
$$;
-- A deleted account takes its questions' names with it. The question itself stays, with nobody on it.
create or replace function public.handbook_account_gone() returns trigger
language plpgsql security definer set search_path = public as $$ begin delete from handbook_asks where agent_id = new.id; return new; end; $$;
drop trigger if exists handbook_account_gone on public.profiles;
create trigger handbook_account_gone after update of deleted_at on public.profiles for each row when (old.deleted_at is null and new.deleted_at is not null) execute function public.handbook_account_gone();

-- 6. The weekly check of the agency's own documents (through the P1237 door, service role only) ----------------------------------
-- First the list: titles and dates. Back: the ones whose words we need. Then the words of those, already turned into sections.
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
-- What she has from one document now, for the one who compares.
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
-- For the leader's Agents page: what waits for an OK, or null.
create or replace function public.handbook_for_leader() returns jsonb language sql stable security definer set search_path = public as $$
  select case when handbook_leads(auth.uid(), handbook_team(auth.uid())) then handbook_waiting(handbook_team(auth.uid())) end $$;

-- 7. Admins ---------------------------------------------------------------------------------------------------------------------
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
create or replace function public.handbook_set(p_team uuid, p_on boolean, p_agency text default null, p_ask_who text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if not exists (select 1 from agent_teams where id = p_team and kind = 'house') then raise exception 'Only for our own teams' using errcode = 'P0001'; end if;
  insert into handbook_teams as h (team_id, is_on, agency, ask_who, updated_by) values (p_team, p_on is true, coalesce(nullif(btrim(p_agency), ''), 'Eterna'), nullif(btrim(p_ask_who), ''), auth.uid())
  on conflict (team_id) do update set is_on = p_on is true, agency = coalesce(nullif(btrim(p_agency), ''), h.agency), ask_who = coalesce(nullif(btrim(p_ask_who), ''), h.ask_who), updated_at = now(), updated_by = auth.uid();
  return handbook_admin();
end; $$;
-- One section: new, changed, or who may hear it. An answer to a question she couldn't answer closes that question.
create or replace function public.handbook_section_save(p_team uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid uuid := (p ->> 'id')::uuid; qid uuid := (p ->> 'question')::uuid; b text := btrim(coalesce(p ->> 'body', '')); t text := btrim(coalesce(p ->> 'title', ''));
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if char_length(t) not between 3 and 120 then raise exception 'Give it a title, 120 letters at most' using errcode = 'P0001'; end if;
  if char_length(b) not between 3 and 4000 then raise exception 'Write the answer, 4,000 characters at most' using errcode = 'P0001'; end if;
  if exists (select 1 from handbook_sections where team_id = p_team and lower(title) = lower(t) and id is distinct from sid) then raise exception 'There’s already one with that title' using errcode = 'P0001'; end if;
  if sid is null then
    insert into handbook_sections (team_id, topic, title, body, leaders, also, source, updated_by) values (p_team, coalesce(nullif(btrim(left(p ->> 'topic', 60)), ''), 'Other'), t, b, coalesce((p ->> 'leaders')::boolean, false), left(coalesce(p ->> 'also', ''), 400), 'Added by hand', auth.uid()) returning id into sid;
    insert into handbook_was (section_id, now, how, by_id) values (sid, jsonb_build_object('body', b), 'admin', auth.uid());
  else
    if not exists (select 1 from handbook_sections where id = sid and team_id = p_team) then raise exception 'That part is gone' using errcode = 'P0001'; end if;
    if (select body from handbook_sections where id = sid) is distinct from b then perform handbook_put(sid, p ->> 'was', b, 'admin'); end if;
    update handbook_sections set title = t, leaders = coalesce((p ->> 'leaders')::boolean, leaders), topic = coalesce(nullif(btrim(left(p ->> 'topic', 60)), ''), topic), updated_at = now(), updated_by = auth.uid() where id = sid;
  end if;
  if qid is not null then update handbook_questions set status = 'answered', section_id = sid, settled_at = now() where id = qid and team_id = p_team; end if;
  return handbook_admin();
end; $$;
create or replace function public.handbook_question_drop(p_question uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  update handbook_questions set status = 'dropped', settled_at = now() where id = p_question; return handbook_admin();
end; $$;
-- Monday morning: the top ones, one note for all teams. Nothing asked = nothing said.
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
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') or to_regnamespace('cron') is not null then perform cron.schedule('handbook-week', '15 15 * * 1', 'select public.handbook_week()'); end if;
end $$;

-- Out loud (P1235, off for everyone today): the same two reads, still as the person the call is with. The rest is as it was.
do $do$
declare d text := pg_get_functiondef('public.athena_call_as(uuid, text, jsonb)'::regprocedure); a text := 'if p_fn not in (''athena_facts'','; b text := 'when ''team_tracker'' then team_tracker()';
begin
  if position('handbook_mine' in d) > 0 then return; end if;
  if position(a in d) = 0 or position(b in d) = 0 then raise exception 'P1229: athena_call_as changed since this was written'; end if;
  execute replace(replace(d, a, a || ' ''handbook_mine'', ''handbook_read'','), b, b || '
    when ''handbook_mine'' then handbook_mine()
    when ''handbook_read'' then handbook_read(array(select jsonb_array_elements_text(coalesce(p_args -> ''p_titles'', ''[]''::jsonb))), p_args ->> ''p_words'')');
end $do$;

-- The bot's instructions ask for the documents only where the handbook is on. The rest of door_admin is as it was.
do $do$
declare d text := replace(pg_get_functiondef('public.door_admin()'::regprocedure), E'\r', ''); a text := '''on'', coalesce(d.is_on, false),';
begin
  if position('''documents''' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'P1229: door_admin changed since this was written'; end if;
  execute replace(d, a, a || ' ''documents'', exists (select 1 from handbook_teams hb where hb.team_id = t.id and hb.is_on),');
end $do$;

-- 8. Who may call what -------------------------------------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'handbook\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to %s', f.sig, case when f.proname in ('handbook_mine', 'handbook_read', 'handbook_talk', 'handbook_one', 'handbook_teach', 'handbook_undo', 'handbook_thumb', 'handbook_thumbs', 'handbook_change_answer', 'handbook_for_leader',
      'handbook_admin', 'handbook_set', 'handbook_section_save', 'handbook_question_drop') then 'authenticated, service_role' else 'service_role' end);
  end loop;
end $$;
