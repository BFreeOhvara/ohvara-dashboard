-- 409_p1229_ask_eterna.sql — P1229 (Brayden, Dec 28 and 29): Eterna Watcher knows Eterna and writes it down. Athena looks in its notes, and
-- asks it when the notes don't have it. Add-only. Nothing changes for a team until its handbook is on and a bot feeds it.
--   * The notes are the handbook of 393. One bot can feed more than one team (handbook_teams.door_team); each team keeps its own copy.
--   * A question for the bot is one general question. handbook_refuse() is the last gate: a name, a client, a policy or phone number, or
--     what somebody earns never leaves Ohvara. The same question is asked once, 20 a day for a team, and the answer comes back in the chat.
--   * Every answer has its page and that page's date. No page, no answer. Leaders only unless the bot is sure it isn't.
--   * A document that changed updates the notes by itself, the old words are kept and Undo works. It waits for a person only when it's odd.
--   * The comp grid stays in pay_rates. An agent reads their own level, a leader any level. A change to more than 10 rates waits for an OK.
--   Undo: supabase/undo/409_undo.sql

-- 1. Tables ---------------------------------------------------------------------------------------------------------------------
alter table public.handbook_teams add column if not exists door_team uuid references public.agent_teams(id) on delete set null,   -- whose bot feeds it. Empty = its own
  add column if not exists gather boolean not null default false;                                                                 -- the first big read: the door only keeps the words
alter table public.handbook_docs add column if not exists kind text not null default 'document' check (kind in ('document', 'page', 'form')),
  add column if not exists link text check (link ~ '^https://[^\s"<>]+$' and char_length(link) <= 400),
  add column if not exists read_on date, add column if not exists words text check (char_length(words) <= 60000);                  -- words: only during the first big read
alter table public.handbook_changes add column if not exists why text check (char_length(why) <= 300), add column if not exists link text check (char_length(link) <= 400);
alter table public.handbook_was drop constraint if exists handbook_was_how_check;
alter table public.handbook_was add constraint handbook_was_how_check check (how in ('leader', 'admin', 'document', 'bot'));
alter table public.door_teams add column if not exists want_at timestamptz,       -- somebody asked for the newest numbers, and the bot hasn't heard it yet
  add column if not exists academy_out timestamptz;                               -- the Academy has its own sign-in
create table if not exists public.handbook_live (                                 -- what went to the bot: a question, or "bring the newest numbers"
  id       uuid primary key default gen_random_uuid(),
  door     uuid not null references public.agent_teams(id) on delete cascade,     -- whose bot
  team_id  uuid not null references public.handbook_teams(team_id) on delete cascade,
  kind     text not null default 'question' check (kind in ('question', 'refresh')),
  question text not null check (char_length(question) between 1 and 300), key text not null default '',
  status   text not null default 'waiting' check (status in ('waiting', 'sent', 'answered', 'nothing', 'failed')),
  tries    int not null default 0, at timestamptz not null default clock_timestamp(), sent_at timestamptz, done_at timestamptz,
  answer   text check (char_length(answer) <= 1500), words text check (char_length(words) <= 8000),   -- what the asker got; the page's own words it rests on
  page     text check (char_length(page) <= 160), link text check (link ~ '^https://[^\s"<>]+$' and char_length(link) <= 400), dated date,
  leaders  boolean not null default true, title text check (char_length(title) <= 120),               -- title: the note it became
  micros   bigint not null default 0                                              -- what turning it into a note cost
);
create index if not exists handbook_live_open on public.handbook_live (door, at) where status in ('waiting', 'sent');
create index if not exists handbook_live_team on public.handbook_live (team_id, at desc);
create table if not exists public.handbook_live_asks (                            -- who gets the answer
  live_id uuid not null references public.handbook_live(id) on delete cascade,
  agent_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default clock_timestamp(), late_at timestamptz,         -- late_at: they were told it takes longer
  told_at timestamptz, primary key (live_id, agent_id)
);
create index if not exists handbook_live_asks_agent on public.handbook_live_asks (agent_id, at desc);
alter table public.pay_rates add column if not exists gone date;                  -- no longer on the grid since this day
create table if not exists public.pay_grid_runs (                                 -- every look at the comp grid: nothing new, saved, or waiting for an OK
  id uuid primary key default gen_random_uuid(), team_id uuid not null references public.agent_teams(id) on delete cascade,
  day date not null, at timestamptz not null default clock_timestamp(), total int, why text check (char_length(why) <= 300),
  status text not null check (status in ('same', 'saved', 'waiting', 'no', 'undone', 'replaced')),
  items jsonb not null default '[]'::jsonb,                                        -- [{ carrier, product, type, level, was, pct, over, gone }]
  settled_at timestamptz, settled_by uuid references public.profiles(id) on delete set null
);
create index if not exists pay_grid_runs_at on public.pay_grid_runs (at desc);
do $$
declare t text;
begin
  foreach t in array array['handbook_live', 'handbook_live_asks', 'pay_grid_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on public.pay_grid_runs from service_role;
comment on table public.pay_grid_runs is 'P1229: private like the other pay tables. Read only through the pay_ functions.';
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select v.type, array['agent'], v.label, false, null, true, v.push, false, true, coalesce((select max(sort) from public.notification_types), 0) + v.n, true
  from (values ('athena_answer', 'Answers Athena went to look up for you', true, 1), ('handbook_news', 'What changed at your agency this week', false, 2)) as v(type, label, push, n)
 where not exists (select 1 from public.notification_types x where x.type = v.type);

-- 2. Whose bot, which notes -----------------------------------------------------------------------------------------------------
create or replace function public.handbook_door(p_team uuid) returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(h.door_team, h.team_id) from handbook_teams h where h.team_id = p_team $$;
-- Every handbook that is on and fed by this bot.
create or replace function public.handbook_fed(p_door uuid) returns setof uuid language sql stable security definer set search_path = public as $$
  select h.team_id from handbook_teams h join agent_teams t on t.id = h.team_id and t.active where h.is_on and coalesce(h.door_team, h.team_id) = p_door $$;
-- "Dec 15, 2026", "2026-12-15", "12/15/2026": the page's own date, or nothing.
create or replace function public.handbook_day(p text) returns date language plpgsql stable set search_path = public as $$
declare m text[]; d date;
begin
  m := regexp_match(p, '(\d{4})-(\d{1,2})-(\d{1,2})'); if m is not null then d := make_date(m[1]::int, m[2]::int, m[3]::int);
  else m := regexp_match(p, '(\d{1,2})/(\d{1,2})/(\d{4})'); if m is not null then d := make_date(m[3]::int, m[1]::int, m[2]::int);
  else m := regexp_match(lower(p), '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})');
    if m is not null then d := make_date(m[3]::int, 1 + (position(m[1] in 'janfebmaraprmayjunjulaugsepoctnovdec') - 1) / 3, m[2]::int); end if; end if; end if;
  return case when d between '2015-01-01' and current_date + 1 then d end;
exception when others then return null;
end $$;
-- How much two questions are the same words: 1 is all of them.
create or replace function public.handbook_same(a text, b text) returns numeric language sql immutable set search_path = public as $$
  select case when a = '' or b = '' then 0 else x.n / greatest(cardinality(string_to_array(a, ' ')) + cardinality(string_to_array(b, ' ')) - x.n, 1) end
    from (select count(*)::numeric n from unnest(string_to_array(a, ' ')) w where w = any (string_to_array(b, ' '))) x $$;
-- The bot looks at 8:00 AM, 12:30 PM and 6:00 PM Central on weekdays, 8:00 AM on weekends.
create or replace function public.handbook_next(p_now timestamptz default now()) returns timestamptz language sql stable set search_path = public as $$
  select min(x.nxt) from (select (((p_now at time zone 'America/Chicago')::date + d) + v.t) at time zone 'America/Chicago' as nxt, extract(isodow from (p_now at time zone 'America/Chicago')::date + d) dow, v.t
    from generate_series(0, 3) d cross join (values ('08:00'::time), ('12:30'::time), ('18:00'::time)) v(t)) x where x.nxt > p_now + interval '2 minutes' and (x.dow < 6 or x.t = '08:00') $$;
-- "today at 6:00 PM", on that person's own clock.
create or replace function public.handbook_when(p_agent uuid, p_at timestamptz) returns text language sql stable security definer set search_path = public as $$
  select case x.d - x.t when 0 then 'today' when 1 then 'tomorrow' else to_char(x.d, 'FMDay') end || ' at ' || to_char(x.w, 'FMHH12:MI AM')
    from (select (p_at at time zone athena_zone(p_agent)) w, (p_at at time zone athena_zone(p_agent))::date d, (now() at time zone athena_zone(p_agent))::date t) x $$;
-- Its page changed and wasn't read again yet, it's gone from Eterna's list, or nobody looked for 60 days.
create or replace function public.handbook_old(p_team uuid, p_source text, p_checked date) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_checked < current_date - 60, false) or exists (select 1 from handbook_docs d where d.team_id = handbook_door(p_team) and lower(d.title) = lower(p_source) and d.read_on is not null
     and (d.asked or d.seen_at < (select max(z.seen_at) from handbook_docs z where z.team_id = d.team_id) - interval '10 days')) $$;

-- 3. Athena reads ---------------------------------------------------------------------------------------------------------------
create or replace function public.handbook_mine() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('team', (select name from agent_teams where id = h.team_id), 'agency', h.agency, 'ask_who', h.ask_who, 'leads', l.yes,
      'live', coalesce(d.is_on, false), 'out', d.stopped is not null, 'numbers', coalesce(d.is_on, false) and coalesce(h.door_team, h.team_id) = h.team_id,
      'topics', coalesce((select jsonb_agg(jsonb_build_object('topic', x.topic, 'titles', x.titles) order by x.topic) from
        (select s.topic, jsonb_agg(s.title order by s.title) titles from handbook_sections s where s.team_id = h.team_id and (l.yes or not s.leaders) group by s.topic) x), '[]'::jsonb))
    from handbook_teams h cross join lateral (select handbook_leads(auth.uid(), h.team_id) yes) l left join door_teams d on d.team_id = coalesce(h.door_team, h.team_id) where h.team_id = handbook_team(auth.uid())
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
    select x.*, 1, -ts_rank(x.find, q) from (select * from handbook_sections s where q is not null and s.team_id = tid and s.find @@ q and lower(s.title) not in (select lower(btrim(t)) from unnest(coalesce(p_titles, '{}')) t) order by ts_rank(s.find, q) desc limit 5) x
  ), may as (select * from hit where led or not leaders order by rank_, ord limit 8)
  select coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('title', title, 'body', body, 'from', source, 'link', link, 'document_date', dated, 'last_checked', checked, 'leaders_only', case when leaders then true end,
           'old', case when handbook_old(tid, source, checked) then true end,
           'corrected_by_leader', (select (w.at at time zone 'America/Chicago')::date from handbook_was w where w.section_id = may.id and w.at >= all (select z.at from handbook_was z where z.section_id = may.id) and w.how in ('leader', 'admin') and w.was is not null limit 1))) order by rank_, ord) from may), '[]'::jsonb),
         (select count(*) from hit where leaders and not led and (rank_ = 0 or ord = (select min(ord) from hit where rank_ = 1))) into res, hold;
  return jsonb_build_object('sections', res, 'held', hold);
end; $$;

-- 4. The gate: what may go to the bot. Null = fine, else why not: shape, person, name, or “word X” ----------------------------------
-- p_question is what would be sent; p_text is what they typed. The bot only ever gets one general question about how the agency works.
create or replace function public.handbook_refuse(p_agent uuid, p_team uuid, p_question text, p_text text) returns text
language plpgsql stable security definer set search_path = public as $$
declare q text := btrim(coalesce(p_question, '')); bare text; dt uuid := handbook_door(p_team); m text[]; nm text[]; low text[]; terms text[]; w text; src text; t text; odd text;
  -- who or what can "make", "earn" or "owe" without being somebody
  anybody text[] := string_to_array('i we you they it this that these those who whoever someone anyone everyone nobody somebody anybody each every one ones guy person people agent agents leader leaders producer producers advisor advisors manager managers mentor mentors team teams agency agencies recruit recruits upline uplines downline member members owner owners ambassador ambassadors closer closers company companies carrier carriers policy policies sale sales deal deals client clients customer customers bonus bonuses level levels program programs product products office offices money rate rates lead leads call calls state states spark plus limitless legacy eterna to can could would should will do does did really actually usually typically normally also not even ever still only then and or so when if how much many all both most some new old top full part time day week month year max min average', ' ');
  common text[] := string_to_array('will may mark bill rose long young price day days rich white black brown green gray king bell page case cash best love hope faith joy summer winter april june august may dawn art gene frank grant guy jack pat rob sue ray dean chase chance clay cliff dale drew earl fox glen hunter jay lane lee major miles pace park parks penny pierce porter reed rice roman sandy skip sky stone story star storm wade ward west north south east wood woods field hill church banks bank bond booth bush camp castle cole cook cross early english fields first fish flowers forest fort freeman frost fuller gold good hall hand hands hard house hunt lake land last law little low lowe lynch marks mason mercy miller mills moore more mill new noble oak paul peace pool poole pope power powers pratt quick rivers rock sharp short silver small smart snow spark sparks speed spring steel street strong sun swift temple thorn trent true turner vale vance wall waters way wells wild wise wolf worth yard yates york can and the for but not you all any out one two six ten who how why what when where which this that they them have has had was were are is be been do does did get got go going pay paid make made take took give need want know sell sold call team state states level comp rate form forms page office money month week year time real own test tests exam demo sample robot blank', ' ');
  roles text[] := string_to_array('agent agents leader leaders recruit recruits producer mentor manager member owner team agency test', ' ');   -- also when somebody is called Test Agent
begin
  -- one question, in words
  if char_length(q) not between 8 and 200 or q !~ '\?$' or q ~ '\?.*\?' or q ~ '[\n\r<>{}\[\]|`]' then return 'shape'; end if;
  if q !~* '^(what|how|who|whose|when|where|which|why|can|could|does|do|did|is|are|was|were|should|must|may|if|has|have|will|on|in|for|after|before|once|at|with|under|to)\M' then return 'shape'; end if;
  foreach src in array array[q, coalesce(p_text, '')] loop
    if src ~* '(https?:|www\.|@|\.(com|net|org|io)\M)' and src = q then return 'shape'; end if;
    -- a phone, policy or id number. "$1,200,000" is money, and fine
    bare := regexp_replace(regexp_replace(src, '\$\s?\d[\d,]*(\.\d+)?', ' ', 'g'), '\m(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}/\d{1,2}/\d{2,4})\M', ' ', 'g');
    if (src = q and bare ~ '\d{6,}') or bare ~ '\d{7,}' or bare ~ '\d{3}\D{0,3}\d{2,3}\D{0,3}\d{4}' or bare ~ '\d+[-.]\d+[-.]\d+' or bare ~ '\m(?=\w*\d\w*\d\w*\d)(?=\w*[[:alpha:]])\w{6,}\M' then return 'person'; end if;
  end loop;
  if q ~* '\m(i|i[''’]m|i[''’]ve|my|me|mine|myself|he|him|his|himself|she|her|hers|herself)\M' then return 'person'; end if;
  -- what somebody makes, owes or is on, also when nobody here knows the name: "what did wes make", "marcus's level", "what level is wes on"
  foreach src in array array[lower(q), lower(coalesce(p_text, ''))] loop
    for m in select regexp_matches(src, '\m([a-z][a-z''’-]*)\s+(?:make|makes|made|making|earn|earns|earned|earning|owe|owes|owed|get paid|gets paid|got paid|bring in|brings in|brought in|take home|takes home|write|wrote|sell|sold)\M', 'g') loop
      if not m[1] = any (anybody) then return 'person'; end if; end loop;
    for m in select regexp_matches(src, '\m([a-z][a-z-]*)[''’]s\s+(?:\w+\s+){0,2}(?:level|comp|pay|paycheck|check|balance|debt|reserve|income|earnings|commission|commissions|override|overrides|numbers|contract|contracts|production|premium|status)\M', 'g') loop
      if not m[1] = any (anybody || array['what', 'that', 'it', 'there', 'here', 'let', 'who', 'where', 'how', 'today', 'month', 'week', 'year']) then return 'person'; end if; end loop;
    for m in select regexp_matches(src, '\mlevel\s+(?:is|was)\s+([a-z][a-z''’-]*)\M', 'g') loop
      if not m[1] = any (anybody || array['a', 'an', 'the', 'for', 'best', 'needed', 'my', 'in', 'on', 'at', 'required', 'right', 'highest', 'lowest', 'next']) then return 'person'; end if; end loop;
  end loop;
  -- a name somebody here has: the team, the bot's team, this agent's own leads and clients. Leads and clients are never asked about by name
  select array_agg(distinct lower(x)) into nm from (
      select name n from team_people where team_id in (p_team, dt) union all select unnest(aliases) from team_people where team_id in (p_team, dt)
      union all select p.full_name from agent_team_members a join profiles p on p.id = a.agent_id where a.team_id in (p_team, dt)
      union all select p.full_name from profiles p where p.id = p_agent or p.id in (select leader_id from agent_teams where id in (p_team, dt))
      union all select l.contact_name from leads l where l.assigned_rep_id = p_agent
      union all select concat_ws(' ', c.client_first_name, c.client_last_name) from policies c where c.agent_id = p_agent) z, regexp_split_to_table(coalesce(z.n, ''), '[^[:alpha:]''’-]+') x where char_length(x) >= 3;
  select coalesce(array_agg(distinct x) filter (where x = lower(x)), '{}'), coalesce(array_agg(distinct lower(x)), '{}') into low, terms from (
      select title || ' ' || body || ' ' || also || ' ' || coalesce(source, '') n from handbook_sections where team_id = p_team
      union all select title from handbook_docs where team_id = dt
      union all select name || ' ' || array_to_string(coalesce(aliases, '{}'), ' ') from carriers
      union all select concat_ws(' ', agency, ask_who) from handbook_teams where team_id = p_team union all select name from agent_teams where id = p_team union all select pay_grid_words()) z, regexp_split_to_table(coalesce(z.n, ''), '[^[:alpha:]''’-]+') x where x <> '';
  terms := terms || common || anybody || string_to_array('ohvara athena crm npn nipr docusign discord zoom google vtr ap rcb iul fe tl medicare id ids usa us ssn w-2 w-9 pdf llc ein e-o monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada hampshire jersey mexico york carolina dakota ohio oklahoma oregon pennsylvania rhode island tennessee texas utah vermont virginia washington wisconsin wyoming central eastern pacific mountain i ii iii', ' ');
  foreach src in array array[q, coalesce(p_text, '')] loop
    for m in select regexp_matches(src, '(^|[.?!:;"“”]\s*|[^[:alpha:]''’-]+)([[:alpha:]][[:alpha:]''’-]*)', 'g') loop
      t := regexp_replace(m[2], '[''’]s?$', ''); w := lower(t);
      if w = any (nm) and not w = any (roles) and not (w = any (low || common || anybody) and (t = w or m[1] = '' or m[1] ~ '[.?!:;"“”]\s*$' or src <> q)) then return 'name'; end if;
      -- a word with a capital that nothing here knows could be a name. She may ask again in small letters when it isn't one
      if src = q and t ~ '^[[:upper:]]' and m[1] <> '' and char_length(t) > 1 and not w = any (terms) then odd := coalesce(odd, 'word ' || left(t, 40)); end if;
    end loop;
  end loop;
  return odd;
end; $$;

-- 5. Athena asks -------------------------------------------------------------------------------------------------------------------
-- Called by the athena function for the person whose sign-in it just checked. Back: what to tell them. wake = the bot's own address and key,
-- for the function only: it never goes to the AI, a log or a screen.
create or replace function public.handbook_ask(p_agent uuid, p_question text, p_text text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := handbook_team(p_agent); dt uuid; h handbook_teams; d door_teams; x handbook_live; why text; led boolean; s handbook_sections;
  q text := left(btrim(regexp_replace(coalesce(p_question, ''), '\s+', ' ', 'g')), 300); k text := handbook_key(p_question);
begin
  if tid is null then return null; end if;
  select * into h from handbook_teams where team_id = tid; dt := coalesce(h.door_team, tid); select * into d from door_teams where team_id = dt;
  if d.team_id is null or not d.is_on then return jsonb_build_object('off', true); end if;
  why := handbook_refuse(p_agent, tid, q, p_text); if why is not null then return jsonb_strip_nulls(jsonb_build_object('refused', split_part(why, ' ', 1), 'word', case when why like 'word %' then substr(why, 6) end)); end if;
  perform pg_advisory_xact_lock(hashtext('handbook:' || dt)); led := handbook_leads(p_agent, tid);
  -- the same question is asked once: still open, answered this month, or "it doesn't say" this week
  select z.* into x from handbook_live z where z.door = dt and z.kind = 'question' and handbook_same(z.key, k) >= 0.9
     and (z.status in ('waiting', 'sent') or (z.status = 'answered' and z.done_at > now() - interval '30 days') or (z.status = 'nothing' and z.done_at > now() - interval '7 days')) order by z.status in ('waiting', 'sent') desc, z.at desc limit 1;
  if x.status = 'answered' then
    select * into s from handbook_sections where team_id = tid and lower(title) = lower(x.title);
    if coalesce(s.leaders, x.leaders) and not led then return jsonb_build_object('held', true); end if;
    return jsonb_strip_nulls(jsonb_build_object('known', true, 'title', coalesce(s.title, x.title, x.question), 'body', coalesce(s.body, x.answer), 'from', coalesce(s.source, x.page), 'link', coalesce(s.link, x.link), 'document_date', coalesce(s.dated, x.dated), 'last_checked', coalesce(s.checked, x.done_at::date)));
  elsif x.status = 'nothing' then return jsonb_build_object('nothing', true);
  elsif x.id is null then
    if (select count(*) from handbook_live where team_id = tid and kind = 'question' and at > now() - interval '1 day') >= 20 then return jsonb_build_object('full', true); end if;
    insert into handbook_live (door, team_id, question, key) values (dt, tid, q, k) returning * into x;
  end if;
  insert into handbook_live_asks as a (live_id, agent_id) values (x.id, p_agent) on conflict (live_id, agent_id) do update set at = clock_timestamp(), late_at = null, told_at = null;
  if d.stopped is not null or d.hook_url is null or d.hook_key is null then
    update handbook_live_asks set late_at = clock_timestamp() where live_id = x.id and agent_id = p_agent;   -- she says it now, so nobody says it again in 15 minutes
    return jsonb_build_object('asked', true, 'id', x.id, case when d.stopped is not null then 'out' else 'later' end, handbook_when(p_agent, handbook_next()));
  end if;
  return jsonb_build_object('asked', true, 'id', x.id, 'wake', jsonb_build_object('url', d.hook_url, 'key', d.hook_key));
end; $$;
-- The bot didn't wake: it answers on its next run. Said once.
create or replace function public.handbook_late(p_agent uuid, p_live uuid) returns text
language plpgsql security definer set search_path = public as $$
begin update handbook_live_asks set late_at = clock_timestamp() where live_id = p_live and agent_id = p_agent; return handbook_when(p_agent, handbook_next()); end; $$;
-- "Get me the newest numbers": the same 3 a day as the button, one a day for each person.
create or replace function public.handbook_refresh(p_agent uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := handbook_team(p_agent); h handbook_teams; d door_teams; x handbook_live; r jsonb;
begin
  if tid is null then return null; end if;
  select * into h from handbook_teams where team_id = tid; select * into d from door_teams where team_id = tid;
  if d.team_id is null or not d.is_on or coalesce(h.door_team, tid) <> tid then return jsonb_build_object('off', true); end if;
  if d.stopped is not null then return jsonb_build_object('out', true); end if;
  perform pg_advisory_xact_lock(hashtext('handbook:' || tid));
  select * into x from handbook_live where door = tid and kind = 'refresh' and status = 'sent' and at > now() - interval '30 minutes' order by at desc limit 1;
  if x.id is null then
    if exists (select 1 from handbook_live_asks a join handbook_live l on l.id = a.live_id where a.agent_id = p_agent and l.kind = 'refresh' and a.at > now() - interval '1 day') then return jsonb_build_object('again', handbook_when(p_agent, handbook_next())); end if;
    r := door_refresh(tid); if r ? 'error' then return jsonb_build_object('later', handbook_when(p_agent, handbook_next())); end if;
    insert into handbook_live (door, team_id, kind, question, status, sent_at) values (tid, tid, 'refresh', 'The newest numbers', 'sent', now()) returning * into x;
  end if;
  insert into handbook_live_asks (live_id, agent_id) values (x.id, p_agent) on conflict (live_id, agent_id) do nothing;
  return jsonb_build_object('asked', true, 'id', x.id, 'wake', r);
end; $$;

-- 6. What they hear back -------------------------------------------------------------------------------------------------------------
-- p_how: answer, nothing, failed (final, with a bell), late, out (only in the chat, once), fresh.
create or replace function public.handbook_tell(p_live uuid, p_how text) returns int
language plpgsql security definer set search_path = public as $$
declare x handbook_live; a record; n int := 0; ask text; msg text; card jsonb; done_ boolean := p_how in ('answer', 'nothing', 'failed', 'fresh'); h handbook_teams;
begin
  select * into x from handbook_live where id = p_live;
  for a in select z.*, handbook_team(z.agent_id) tid from handbook_live_asks z where z.live_id = p_live and z.told_at is null and (done_ or z.late_at is null) for update loop
    update handbook_live_asks set told_at = case when done_ then clock_timestamp() end, late_at = coalesce(late_at, clock_timestamp()) where live_id = a.live_id and agent_id = a.agent_id;
    if a.tid is null or handbook_door(a.tid) is distinct from x.door or not exists (select 1 from athena_people p where p.agent_id = a.agent_id and p.is_on) then continue; end if;   -- they left, or she was switched off
    select * into h from handbook_teams where team_id = a.tid; ask := 'I’d ask ' || coalesce(h.ask_who, 'your upline') || '.'; card := '[]';
    msg := case
      when p_how = 'fresh' then x.answer
      when p_how = 'failed' and x.kind = 'refresh' then 'The newest numbers didn’t come in. I’ll have them after the next check, ' || handbook_when(a.agent_id, handbook_next()) || '.'
      when p_how = 'late' and x.kind = 'refresh' then 'Still waiting on the newest numbers. I’ll tell you here when they’re in.'
      when p_how = 'out' and x.kind = 'refresh' then 'I can’t get the newest numbers right now: ' || h.agency || '’s sign-in is down. They come in by themselves when it’s back.'
      when p_how = 'late' then 'Still waiting on ' || h.agency || ' for “' || x.question || '” I’ll send it here as soon as I have it.'
      when p_how = 'out' then 'I can’t check with ' || h.agency || ' right now, its sign-in is down. I’ll ask “' || x.question || '” when it’s back and send you the answer here.'
      when p_how = 'answer' and x.leaders and not handbook_leads(a.agent_id, a.tid) then 'You asked: “' || x.question || '” That’s one for your leader to go over with you.'
      when p_how = 'answer' then 'You asked: “' || x.question || '” ' || x.answer
      when p_how = 'nothing' then 'You asked: “' || x.question || '” ' || h.agency || ' doesn’t say. ' || ask
      else 'You asked: “' || x.question || '” I couldn’t get that from ' || h.agency || '. ' || ask end;
    if p_how = 'answer' and not (x.leaders and not handbook_leads(a.agent_id, a.tid)) then card := jsonb_build_array(jsonb_build_object('type', 'book', 'from', jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('page', x.page, 'date', x.dated, 'read', (x.done_at at time zone 'America/Chicago')::date, 'link', x.link))))); end if;
    perform athena_post(jsonb_build_object('agent_id', a.agent_id, 'text', msg, 'cards', card)); n := n + 1;
    if done_ then perform notify(a.agent_id, 'athena_answer', case when x.kind = 'refresh' then case when p_how = 'fresh' then 'The newest numbers are in' else 'The newest numbers didn’t come in' end when p_how = 'answer' then h.agency || ' answered your question' else h.agency || ' had no answer' end,
        case when x.kind = 'refresh' then 'Ask Athena, or look at your page.' else left(x.question, 160) end, '/agent?athena=1', false, 'athena_answer:' || x.id || ':' || extract(epoch from a.at)::bigint, '{}'::jsonb); end if;
  end loop;
  return n;
end; $$;
-- For her panel: is an answer on its way? Then it looks again by itself.
create or replace function public.handbook_asking(p_agent uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from handbook_live_asks a join handbook_live l on l.id = a.live_id where a.agent_id = p_agent and a.told_at is null and l.status in ('waiting', 'sent') and a.at > now() - interval '45 minutes') $$;

-- 7. The bot: what does Ohvara want to know, and the answer (through the P1237 door, service role only) --------------------------------------
create or replace function public.handbook_todo(p_door uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare want boolean; l jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('handbook:' || p_door));
  select want_at is not null into want from door_teams where team_id = p_door for update; update door_teams set want_at = null where team_id = p_door and want_at is not null;
  with pick as (select id from handbook_live where door = p_door and kind = 'question' and tries < 3 and at > now() - interval '3 days' and (status = 'waiting' or (status = 'sent' and sent_at < now() - interval '20 minutes')) order by at limit 10),
    up as (update handbook_live z set status = 'sent', sent_at = clock_timestamp(), tries = z.tries + 1 from pick where z.id = pick.id returning z.id, z.question, z.at)
  select jsonb_agg(jsonb_build_object('id', id, 'question', question) order by at) into l from up;
  return jsonb_build_object('ok', true, 'refresh', coalesce(want, false), 'questions', coalesce(l, '[]'::jsonb));
end; $$;
-- One question, for the door while it checks an answer: the words, and what the notes have that comes close.
create or replace function public.handbook_todo_one(p_door uuid, p_id uuid, p_words text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare x handbook_live; tid uuid; q tsquery;
begin
  select * into x from handbook_live where id = p_id and door = p_door and kind = 'question'; if x.id is null then return null; end if;
  tid := coalesce((select f from handbook_fed(p_door) f where f = p_door), (select f from handbook_fed(p_door) f where f = x.team_id), (select f from handbook_fed(p_door) f limit 1));
  select to_tsquery('english', string_agg(quote_literal(w), ' | ')) into q from unnest(tsvector_to_array(to_tsvector('english', x.question || ' ' || left(coalesce(p_words, ''), 600)))) w;
  return jsonb_build_object('question', x.question, 'open', x.status in ('waiting', 'sent'), 'agency', (select agency from handbook_teams where team_id = tid), 'topics', (select jsonb_agg(distinct topic) from handbook_sections where team_id = tid),
    'sections', coalesce((select jsonb_agg(jsonb_build_object('title', s.title, 'body', s.body, 'leaders', s.leaders, 'from', s.source)) from (select * from handbook_sections s where s.team_id = tid and q is not null and s.find @@ q order by ts_rank(s.find, q) desc limit 8) s), '[]'::jsonb));
end; $$;
-- A first and last name somebody here has. An answer or a page's words with one in it is refused.
create or replace function public.handbook_named(p_door uuid, p_text text) returns boolean language sql stable security definer set search_path = public as $$
  with n as (select distinct btrim(regexp_replace(lower(z.n), '[^[:alpha:]''’-]+', ' ', 'g')) n from (
      select name n from team_people where team_id = p_door or team_id in (select handbook_fed(p_door)) union all select unnest(aliases) from team_people where team_id = p_door or team_id in (select handbook_fed(p_door))
      union all select p.full_name from agent_team_members a join profiles p on p.id = a.agent_id where a.team_id = p_door or a.team_id in (select handbook_fed(p_door))
      union all select concat_ws(' ', c.client_first_name, c.client_last_name) from policies c join agent_team_members a on a.agent_id = c.agent_id where a.team_id = p_door or a.team_id in (select handbook_fed(p_door))) z where z.n ~ '[[:alpha:]]\S*\s+\S*[[:alpha:]]')
  select exists (select 1 from n where char_length(n.n) > 5 and n.n ~ ' ' and position(' ' || n.n || ' ' in ' ' || regexp_replace(lower(coalesce(p_text, '')), '[^[:alpha:]''’-]+', ' ', 'g') || ' ') > 0) $$;
-- One change to the notes from a page or from the bot, for one team. Back: saved, new, waiting or same.
-- A leader's own correction is never written over: then a person looks at both.
create or replace function public.handbook_note(p_team uuid, p jsonb, p_how text, p_wait text default null) returns text
language plpgsql security definer set search_path = public as $$
declare s handbook_sections; sid uuid; b text := left(btrim(coalesce(p ->> 'body', '')), 4000); t text := left(btrim(coalesce(p ->> 'title', '')), 120); src text := left(p ->> 'source', 160); why text := p_wait; last_ text;
begin
  if char_length(b) < 3 or char_length(t) < 3 then return 'same'; end if;
  select * into s from handbook_sections where team_id = p_team and lower(title) = lower(t) for update;
  if s.id is not null then
    if s.body = b then update handbook_sections set checked = current_date, dated = coalesce((p ->> 'dated')::date, dated), link = coalesce(p ->> 'link', link) where id = s.id; return 'same'; end if;
    select how into last_ from handbook_was where section_id = s.id order by at desc limit 1;
    if last_ in ('leader', 'admin') then why := coalesce(why, 'A leader changed this part by hand. Pick which one is right.'); end if;
  end if;
  if why is not null then
    update handbook_changes set status = 'replaced', settled_at = now() where team_id = p_team and status = 'waiting' and lower(title) = lower(t);
    insert into handbook_changes (team_id, doc, updated, section_id, title, topic, leaders, was, body, why, link) values (p_team, coalesce(src, 'Eterna Watcher'), p ->> 'updated', s.id, t, left(coalesce(s.topic, nullif(btrim(p ->> 'topic'), ''), 'Other'), 60), coalesce(s.leaders, (p ->> 'leaders')::boolean, true), s.body, b, left(why, 300), p ->> 'link');
    return 'waiting';
  end if;
  if s.id is not null then
    perform handbook_put(s.id, s.body, b, p_how);
    update handbook_sections set dated = coalesce((p ->> 'dated')::date, case when lower(coalesce(source, '')) = lower(src) then dated end), source = coalesce(src, source), link = coalesce(p ->> 'link', link), also = left(coalesce(nullif(p ->> 'also', ''), also), 400), leaders = leaders or coalesce((p ->> 'leaders')::boolean, true) where id = s.id;
    return 'saved';
  end if;
  insert into handbook_sections (team_id, topic, title, body, also, leaders, source, link, dated) values (p_team, left(coalesce(nullif(btrim(p ->> 'topic'), ''), 'Other'), 60), t, b, left(coalesce(p ->> 'also', ''), 400), coalesce((p ->> 'leaders')::boolean, true), src, p ->> 'link', (p ->> 'dated')::date) returning id into sid;
  insert into handbook_was (section_id, now, how) values (sid, jsonb_build_object('body', b), p_how);
  return 'new';
end; $$;
-- p: { found, answer, words, page, link, dated, updated, leaders, note: { title, topic, body, also } or null, wait, micros, why }
create or replace function public.handbook_answer(p_door uuid, p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x handbook_live; a record; t uuid; note jsonb := p -> 'note'; got text[] := '{}'; n int;
begin
  select * into x from handbook_live where id = p_id and door = p_door and kind = 'question' for update;
  if x.id is null then return jsonb_build_object('error', 'Ohvara doesn’t know that question. Ask for the questions again.'); end if;
  if x.status not in ('waiting', 'sent') then return jsonb_build_object('ok', true, 'result', 'already answered, nothing changed'); end if;
  if (p ->> 'found')::boolean is not true then
    update handbook_live set status = case when p ->> 'why' = 'academy' then 'failed' else 'nothing' end, done_at = clock_timestamp(), micros = micros + coalesce((p ->> 'micros')::bigint, 0) where id = x.id;
    n := handbook_tell(x.id, case when p ->> 'why' = 'academy' then 'failed' else 'nothing' end);
    for a in select agent_id from handbook_live_asks where live_id = x.id loop perform handbook_miss(a.agent_id, x.question); end loop;
    return jsonb_build_object('ok', true, 'result', 'noted that Eterna doesn’t say', 'told', n);
  end if;
  update handbook_live set status = 'answered', done_at = clock_timestamp(), answer = left(p ->> 'answer', 1500), words = left(p ->> 'words', 8000), page = left(p ->> 'page', 160), link = p ->> 'link', dated = (p ->> 'dated')::date,
    leaders = coalesce((p ->> 'leaders')::boolean, true), title = left(coalesce(note ->> 'title', rtrim(x.question, '?')), 120), micros = micros + coalesce((p ->> 'micros')::bigint, 0) where id = x.id returning * into x;
  -- it becomes a note for every team this bot feeds. No note made of it (the AI was down, or two documents disagree): a person looks first
  for t in select handbook_fed(p_door) loop
    got := got || handbook_note(t, jsonb_build_object('title', x.title, 'topic', note ->> 'topic', 'body', coalesce(note ->> 'body', x.answer), 'also', note ->> 'also', 'leaders', coalesce((note ->> 'leaders')::boolean, x.leaders), 'source', x.page, 'link', x.link, 'dated', x.dated, 'updated', p ->> 'updated'), 'bot',
      coalesce(p ->> 'wait', case when note is null or jsonb_typeof(note) = 'null' then 'Eterna Watcher answered this. Read it once before Athena says it to everyone.' end));
    update handbook_questions q set status = 'answered', settled_at = now(), section_id = (select id from handbook_sections s where s.team_id = t and lower(s.title) = lower(x.title)) where q.team_id = t and q.status = 'open' and handbook_same(q.key, x.key) >= 0.9;
  end loop;
  if 'waiting' = any (got) then perform handbook_ring(p_door, x.page, (select count(*) from unnest(got) g where g = 'waiting')::int, 'live:' || x.id); end if;
  n := handbook_tell(x.id, 'answer');
  return jsonb_build_object('ok', true, 'result', case when 'waiting' = any (got) then 'saved, a person looks at it once' else 'saved' end, 'told', n);
end; $$;
-- An admin looks at what waits. One note for all the teams a bot feeds; never for a pretend team alone.
create or replace function public.handbook_ring(p_door uuid, p_doc text, p_n int, p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_n < 1 or not exists (select 1 from handbook_changes c join agent_teams t on t.id = c.team_id where c.status = 'waiting' and handbook_door(c.team_id) = p_door and not coalesce(t.is_test, false)) then return; end if;
  perform route_notify_admins('handbook_change', '“' || left(p_doc, 80) || '” needs a look', p_n || case when p_n = 1 then ' part' else ' parts' end || ' of what Eterna Watcher knows would change. Look at old and new, then tap Save.', '/admin/agents?tab=tracker&handbook=1', 'handbook:' || p_door || ':' || p_key);
end; $$;
-- The bot says it's signed out: what it was busy with waits for its next run, and whoever is waiting hears it.
create or replace function public.handbook_stopped(p_door uuid) returns int
language plpgsql security definer set search_path = public as $$
declare x handbook_live; n int := 0;
begin
  update handbook_live set status = 'waiting', tries = greatest(tries - 1, 0) where door = p_door and kind = 'question' and status = 'sent';
  for x in select * from handbook_live where door = p_door and status in ('waiting', 'sent') loop
    n := n + handbook_tell(x.id, 'out'); if x.kind = 'refresh' then update handbook_live set status = 'failed', done_at = now() where id = x.id; update handbook_live_asks set told_at = coalesce(told_at, now()) where live_id = x.id; end if;
  end loop;
  return n;
end; $$;
-- New numbers just came in: did somebody ask for them? Told once all three are newer than the ask.
create or replace function public.handbook_fresh(p_door uuid) returns int
language plpgsql security definer set search_path = public as $$
declare x handbook_live; n int := 0; l jsonb := (select last from door_teams where team_id = p_door);
begin
  for x in select * from handbook_live where door = p_door and kind = 'refresh' and status = 'sent' for update loop
    if (select count(*) from unnest(array['contracting', 'onboarding', 'calls']) k where (l ->> k)::timestamptz > x.at) < 3 then continue; end if;
    update handbook_live set status = 'answered', done_at = clock_timestamp(), answer = 'The newest numbers are in: contracting, onboarding and calls. What do you want to know?' where id = x.id; n := n + handbook_tell(x.id, 'fresh');
  end loop;
  return n;
end; $$;
-- Every 5 minutes: 15 minutes without an answer is said once; three tries or three days is the end of it.
create or replace function public.handbook_tick() returns int
language plpgsql security definer set search_path = public as $$
declare x handbook_live; a record; n int := 0; d_ uuid;
begin
  for d_ in select distinct door from handbook_live where kind = 'refresh' and status = 'sent' loop n := n + handbook_fresh(d_); end loop;
  for x in select * from handbook_live where status in ('waiting', 'sent') for update skip locked loop
    if (x.kind = 'question' and (x.at < now() - interval '3 days' or (x.tries >= 3 and x.sent_at < now() - interval '30 minutes'))) or (x.kind = 'refresh' and x.at < now() - interval '45 minutes') then
      update handbook_live set status = 'failed', done_at = clock_timestamp() where id = x.id; n := n + handbook_tell(x.id, 'failed');
      if x.kind = 'question' then for a in select agent_id from handbook_live_asks where live_id = x.id loop perform handbook_miss(a.agent_id, x.question); end loop; end if;
    elsif exists (select 1 from handbook_live_asks z where z.live_id = x.id and z.told_at is null and z.late_at is null and z.at < now() - interval '15 minutes') then
      n := n + handbook_tell(x.id, case when (select stopped is not null from door_teams where team_id = x.door) then 'out' else 'late' end);
    end if;
  end loop;
  return n;
end; $$;
-- The Academy is a sign-in of its own: only its lessons and documents wait for it.
create or replace function public.door_academy(p_team uuid, p_out boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_out is not true then update door_teams set academy_out = null where team_id = p_team and academy_out is not null; return '{"ok":true}'::jsonb; end if;
  update door_teams set academy_out = coalesce(academy_out, now()) where team_id = p_team;
  perform door_tell(p_team, 'Sign the Eterna bot in to the Academy', 'Its lessons and documents are the only part the bot can’t read. Open the bot in Grok and sign in at the Academy there.', 'eterna_academy:' || p_team || ':' || to_char(now(), 'IYYY-IW'));
  return jsonb_build_object('ok', true, 'result', 'told an admin. Go on with everything else');
end; $$;

-- 8. The documents: the list every morning, and only what changed ---------------------------------------------------------------------------
-- A row may say what it is (document, page or form) and where. A page without a date is read again after 30 days, a few at a time.
create or replace function public.handbook_list(p_team uuid, p_docs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb; o handbook_docs; n int := 0; gather_ boolean := exists (select 1 from handbook_teams where team_id = p_team and gather);
begin
  if not gather_ and (not exists (select 1 from handbook_fed(p_team)) or not exists (select 1 from handbook_teams where team_id = p_team)) then return jsonb_build_object('off', true); end if;
  for d in select * from jsonb_array_elements(p_docs) limit 500 loop
    o := null; select * into o from handbook_docs where team_id = p_team and title = d ->> 'title' for update;
    insert into handbook_docs as h (team_id, title, updated, asked, kind, link) values (p_team, d ->> 'title', d ->> 'updated', true, coalesce(d ->> 'kind', 'document'), d ->> 'link')
    on conflict (team_id, title) do update set asked = h.asked or (excluded.updated is not null and h.updated is distinct from excluded.updated), updated = coalesce(excluded.updated, h.updated), seen_at = now(), kind = case when d ? 'kind' then excluded.kind else h.kind end, link = coalesce(excluded.link, h.link);
    n := n + 1;
    -- nothing new in it: what she says from it was right as of today. Only a page with a date can say so
    if o.title is not null and not o.asked and d ->> 'updated' is not null and o.updated is not distinct from d ->> 'updated' then
      update handbook_sections set checked = current_date where (team_id = p_team or team_id in (select handbook_fed(p_team))) and lower(source) = lower(o.title); end if;
  end loop;
  if not gather_ then
    update handbook_docs set asked = true where team_id = p_team and title in (select title from handbook_docs where team_id = p_team and updated is null and not asked and read_on < current_date - 30 and seen_at > now() - interval '1 hour' order by read_on, title limit greatest(0, 5 - (select count(*) from handbook_docs where team_id = p_team and asked and updated is null and read_on is not null)::int));
  end if;
  return jsonb_build_object('got', n, 'left', (select count(*) from handbook_docs where team_id = p_team and asked and seen_at > now() - interval '1 hour'),
    'send', coalesce((select jsonb_agg(title order by title) from (select title from handbook_docs where team_id = p_team and asked and seen_at > now() - interval '1 hour' order by read_on nulls first, title limit case when gather_ then 300 else 40 end) x), '[]'::jsonb));
end; $$;
-- What the notes have from one document now, and what other documents say about the same things.
create or replace function public.handbook_from(p_team uuid, p_doc text, p_hash text, p_words text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := coalesce((select f from handbook_fed(p_team) f where f = p_team), (select f from handbook_fed(p_team) f limit 1)); q tsquery; dc handbook_docs;
begin
  select * into dc from handbook_docs where team_id = p_team and title = p_doc;
  if exists (select 1 from handbook_teams where team_id = p_team and gather) then return jsonb_build_object('known', dc.title is not null, 'gather', true); end if;
  if tid is null then return null; end if;
  select to_tsquery('english', string_agg(quote_literal(w), ' | ')) into q from (select w from unnest(tsvector_to_array(to_tsvector('english', p_doc || ' ' || left(coalesce(p_words, ''), 6000)))) w limit 120) z;
  return jsonb_build_object('known', dc.title is not null, 'same', coalesce(dc.hash = p_hash, false), 'agency', (select agency from handbook_teams where team_id = tid), 'topics', (select jsonb_agg(distinct topic) from handbook_sections where team_id = tid),
    'sections', coalesce((select jsonb_agg(jsonb_build_object('title', title, 'body', body, 'leaders', leaders)) from handbook_sections where team_id = tid and lower(source) = lower(p_doc)), '[]'::jsonb),
    'others', coalesce((select jsonb_agg(jsonb_build_object('title', s.title, 'body', s.body, 'from', s.source)) from (select * from handbook_sections s where s.team_id = tid and lower(coalesce(s.source, '')) <> lower(p_doc) and q is not null and s.find @@ q order by ts_rank(s.find, q) desc limit 10) s), '[]'::jsonb));
end; $$;
drop function if exists public.handbook_from(uuid, text, text);
-- During the first big read the door keeps the words here, out of everyone's sight, and nothing else happens with them.
create or replace function public.handbook_keep(p_team uuid, p_doc text, p_hash text, p_words text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update handbook_docs set words = p_words, hash = p_hash, asked = false, read_on = current_date, seen_at = now() where team_id = p_team and title = p_doc and exists (select 1 from handbook_teams where team_id = p_team and gather);
  if not found then return jsonb_build_object('error', 'Send the list of titles first, with this one on it.'); end if;
  return jsonb_build_object('ok', true, 'result', 'kept', 'left', (select count(*) from handbook_docs where team_id = p_team and asked));
end; $$;
-- The changed parts of one document. They save by themselves; odd ones wait: more than a third of what was there changes at once (four parts
-- or more), more than a third of everything in a day, or two documents that disagree.
create or replace function public.handbook_propose(p_team uuid, p_doc text, p_hash text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x jsonb; dc handbook_docs; t uuid; r text; m int; al int; c int; today_ int; odd text; n int := 0; w int := 0; most int := 0; day_ date;
begin
  select * into dc from handbook_docs where team_id = p_team and title = p_doc for update;
  if dc.title is null or not exists (select 1 from handbook_fed(p_team)) then raise exception 'off' using errcode = 'P0001'; end if;
  day_ := handbook_day(dc.updated);
  for t in select handbook_fed(p_team) loop
    n := 0;
    select count(*), count(*) filter (where lower(coalesce(s.source, '')) = lower(p_doc)) into al, m from handbook_sections s where s.team_id = t;
    select count(*) into c from jsonb_array_elements(p_items) i join handbook_sections s on s.team_id = t and lower(s.title) = lower(btrim(i ->> 'title')) and lower(coalesce(s.source, '')) = lower(p_doc) and s.body <> btrim(i ->> 'body');
    select count(distinct z.section_id) into today_ from handbook_was z join handbook_sections s on s.id = z.section_id and s.team_id = t where z.how = 'document' and z.was is not null and z.at > now() - interval '1 day';
    odd := case when c >= 4 and c * 3 > m then 'More than a third of this document’s parts changed at once.' when c > 0 and (c + today_) >= 4 and (c + today_) * 3 > al then 'More than a third of everything changed in one day.' end;
    update handbook_changes set status = 'replaced', settled_at = now() where team_id = t and doc = p_doc and status = 'waiting';
    for x in select * from jsonb_array_elements(p_items) limit 30 loop
      -- never touches what came from another document
      if exists (select 1 from handbook_sections s where s.team_id = t and lower(s.title) = lower(btrim(x ->> 'title')) and lower(coalesce(s.source, '')) <> lower(p_doc)) then continue; end if;
      r := handbook_note(t, x || jsonb_build_object('source', p_doc, 'link', dc.link, 'dated', day_, 'updated', dc.updated), 'document', coalesce(nullif(left(x ->> 'clash', 300), ''), odd));
      if r = 'waiting' then w := w + 1; end if; if r <> 'same' then n := n + 1; end if;
    end loop;
    most := greatest(most, n);
    -- the parts it left out are still right
    update handbook_sections s set checked = current_date, dated = coalesce(day_, s.dated), link = coalesce(dc.link, s.link) where s.team_id = t and lower(s.source) = lower(p_doc) and not exists (select 1 from handbook_changes z where z.section_id = s.id and z.status = 'waiting');
  end loop;
  update handbook_docs set hash = p_hash, asked = false, read_on = current_date, seen_at = now() where team_id = p_team and title = p_doc;
  perform handbook_ring(p_team, p_doc, w, p_doc || ':' || left(p_hash, 12));
  return jsonb_build_object('ok', true, 'changes', most, 'waiting', w);
end; $$;
-- The first big read, checked by hand and put in at once: new parts, better words for old ones, where each came from.
create or replace function public.handbook_fill(p_team uuid, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x jsonb; s handbook_sections; a int := 0; b int := 0; c int := 0;
begin
  for x in select * from jsonb_array_elements(p_items) loop
    s := null; select * into s from handbook_sections where team_id = p_team and (id = (x ->> 'id')::uuid or lower(title) = lower(btrim(coalesce(x ->> 'was_title', x ->> 'title')))) limit 1;
    if s.id is null then
      insert into handbook_sections (team_id, topic, title, body, also, leaders, source, link, dated, checked) values (p_team, x ->> 'topic', btrim(x ->> 'title'), btrim(x ->> 'body'), coalesce(x ->> 'also', ''), coalesce((x ->> 'leaders')::boolean, true), x ->> 'source', x ->> 'link', (x ->> 'dated')::date, coalesce((x ->> 'checked')::date, current_date)); a := a + 1;
    else
      if s.body <> btrim(x ->> 'body') then insert into handbook_was (section_id, was, now, how) values (s.id, jsonb_build_object('body', s.body, 'checked', s.checked), jsonb_build_object('body', btrim(x ->> 'body')), 'document'); b := b + 1; else c := c + 1; end if;
      update handbook_sections set topic = coalesce(x ->> 'topic', topic), title = btrim(x ->> 'title'), body = btrim(x ->> 'body'), also = coalesce(x ->> 'also', also), leaders = coalesce((x ->> 'leaders')::boolean, leaders), source = coalesce(x ->> 'source', source), link = coalesce(x ->> 'link', link), dated = (x ->> 'dated')::date, checked = coalesce((x ->> 'checked')::date, current_date), updated_at = now() where id = s.id;
    end if;
  end loop;
  return jsonb_build_object('new', a, 'changed', b, 'same', c);
end; $$;
-- Start or end that first read. Ending it wipes the kept words.
create or replace function public.handbook_gather(p_team uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update handbook_teams set gather = p_on is true, updated_at = now() where team_id = p_team; if p_on is not true then update handbook_docs set words = null where team_id = p_team and words is not null; end if;
  return jsonb_build_object('gather', p_on is true, 'docs', (select count(*) from handbook_docs where team_id = p_team), 'open', (select count(*) from handbook_docs where team_id = p_team and asked));
end; $$;

-- 9. People: Undo, an OK, the weekly line ------------------------------------------------------------------------------------------------------
-- A part that came by itself can be taken back too: then it's gone.
create or replace function public.handbook_undo(p_was uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w handbook_was; s handbook_sections;
begin
  select * into w from handbook_was where id = p_was; select * into s from handbook_sections where id = w.section_id for update;
  if s.id is null or (w.was is null and w.how not in ('document', 'bot')) then raise exception 'That’s already gone' using errcode = 'P0001'; end if;
  perform handbook_may(s.team_id);
  if s.body is distinct from w.now ->> 'body' or exists (select 1 from handbook_was z where z.section_id = s.id and z.at > w.at) then raise exception 'It was changed again since. Change it back by hand' using errcode = 'P0001'; end if;
  if w.how = 'bot' then update handbook_live set status = 'failed' where door = handbook_door(s.team_id) and status = 'answered' and lower(title) = lower(s.title); end if;   -- asked again next time
  if w.was is null then delete from handbook_sections where id = s.id; return jsonb_build_object('ok', true); end if;
  update handbook_sections set body = w.was ->> 'body', checked = (w.was ->> 'checked')::date, updated_at = now(), updated_by = auth.uid() where id = s.id;
  delete from handbook_was where id = w.id;
  return jsonb_build_object('ok', true);
end; $$;
create or replace function public.handbook_waiting(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'doc', c.doc, 'updated', c.updated, 'title', c.title, 'was', c.was, 'body', c.body, 'leaders', c.leaders, 'why', c.why, 'at', c.at) order by c.doc, c.title), '[]'::jsonb) from handbook_changes c where c.team_id = p_team and c.status = 'waiting' $$;
create or replace function public.handbook_change_answer(p_change uuid, p_save boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c handbook_changes; sid uuid;
begin
  select * into c from handbook_changes where id = p_change for update;
  perform handbook_may(c.team_id);
  if c.id is null or c.status <> 'waiting' then raise exception 'Someone already answered that one' using errcode = 'P0001'; end if;
  if p_save is true then
    if c.section_id is not null then perform handbook_put(c.section_id, c.was, c.body, 'document'); update handbook_sections set dated = handbook_day(c.updated), source = c.doc, link = coalesce(c.link, link) where id = c.section_id;
    else
      insert into handbook_sections (team_id, topic, title, body, leaders, source, link, dated, updated_by) values (c.team_id, coalesce(c.topic, 'Other'), c.title, c.body, c.leaders, c.doc, c.link, handbook_day(c.updated), auth.uid()) returning id into sid;
      insert into handbook_was (section_id, now, how, by_id) values (sid, jsonb_build_object('body', c.body), 'document', auth.uid());
    end if;
  end if;
  update handbook_changes set status = case when p_save is true then 'saved' else 'skipped' end, settled_at = now(), settled_by = auth.uid() where id = c.id;
  return jsonb_build_object('waiting', handbook_waiting(c.team_id));
end; $$;
create or replace function public.handbook_account_gone() returns trigger
language plpgsql security definer set search_path = public as $$ begin delete from handbook_asks where agent_id = new.id; delete from handbook_live_asks where agent_id = new.id; return new; end; $$;
-- Monday: the admins hear what nobody could answer, each leader hears what changed by itself. Nothing = nothing said.
create or replace function public.handbook_week() returns int
language plpgsql security definer set search_path = public as $$
declare n int; top text; k int := 0; wk record; l uuid;
begin
  select count(*), string_agg('“' || left(x.question, 90) || '” (' || x.c || ')', ', ' order by x.c desc, x.last desc) filter (where x.r <= 3) into n, top from
    (select q.question, count(*) c, max(a.at) last, row_number() over (order by count(*) desc, max(a.at) desc) r from handbook_questions q join handbook_asks a on a.question_id = q.id join agent_teams t on t.id = q.team_id
      where q.status = 'open' and a.at > now() - interval '7 days' and not coalesce(t.is_test, false) group by q.id, q.question) x;
  if n > 0 then k := route_notify_admins('handbook_week', 'Athena couldn’t answer ' || n || case when n = 1 then ' question' else ' questions' end || ' this week', top, '/admin/agents?tab=tracker&handbook=1', 'handbook_week:' || to_char(now(), 'IYYY-IW')); end if;
  for wk in select s.team_id, h.agency, count(*) c, string_agg(s.title, ', ' order by s.at desc) filter (where s.r <= 3) names from handbook_teams h join
        (select s.team_id, s.title, max(w.at) at, row_number() over (partition by s.team_id order by max(w.at) desc) r from handbook_was w join handbook_sections s on s.id = w.section_id where w.how in ('document', 'bot') and w.at > now() - interval '7 days' group by s.team_id, s.id, s.title) s on s.team_id = h.team_id
      where h.is_on group by s.team_id, h.agency loop
    for l in select team_leaders(wk.team_id) loop
      if handbook_team(l) = wk.team_id and notify(l, 'handbook_news', wk.agency || ' changed ' || wk.c || case when wk.c = 1 then ' thing' else ' things' end || ' this week', left(wk.names || case when wk.c > 3 then ' and ' || (wk.c - 3) || ' more' else '' end || '. Ask Athena what’s new.', 400), '/agent?athena=1', false, 'handbook_news:' || wk.team_id || ':' || to_char(now(), 'IYYY-IW'), '{}'::jsonb) is not null then k := k + 1; end if;
    end loop;
  end loop;
  return k;
end; $$;

-- 10. The comp grid: pay_rates, never the notes ------------------------------------------------------------------------------------------------
-- An agent gets the level they set on Pay, whatever was asked. A leader gets the level they name, or their own. A level is a number: nobody's name is in here.
create or replace function public.my_pay_grid(p_level int default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := pay_team_of(auth.uid()); led boolean; own int; lv int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if tid is null then return jsonb_build_object('off', true); end if;
  led := exists (select 1 from team_leaders(tid) l where l = me);
  own := (select (pay_level_on(p.levels, door_today()) ->> 'level')::int from pay_people p where p.agent_id = me and p.levels <> '[]'::jsonb);
  lv := case when led then coalesce(p_level, own) else own end;
  if lv is null then return jsonb_build_object('no_level', true, 'leads', led); end if;
  if not exists (select 1 from pay_rates r where r.level = lv) then return jsonb_build_object('bad_level', true, 'levels', (select jsonb_agg(distinct r.level) from pay_rates r)); end if;
  return jsonb_strip_nulls(jsonb_build_object('level', lv, 'own', own = lv, 'leads', led, 'not_theirs', case when p_level is not null and p_level <> lv then true end, 'read', coalesce((select max(g.day) from pay_grid_runs g where g.status in ('same', 'saved')), (select max(r.from_day) from pay_rates r where r.from_day <= door_today())),
    'carriers', (select jsonb_agg(jsonb_build_object('name', c.name, 'also', c.also)) from pay_carriers c where exists (select 1 from pay_rates r where r.carrier = c.name)),
    'rows', (select jsonb_agg(jsonb_build_object('c', x.carrier, 'p', x.product, 't', x.type, 'pct', x.pct, 'from', x.from_day) order by x.carrier, x.product)
       from (select distinct on (r.carrier, r.product) r.* from pay_rates r where r.level = lv and r.from_day <= door_today() and r.gone is null order by r.carrier, r.product, r.from_day desc) x)));
end $$;
create or replace function public.pay_grid_put(p_run uuid) returns void
language sql security definer set search_path = public as $$
  update pay_rates r set gone = g.day from pay_grid_runs g cross join jsonb_array_elements(g.items) i where g.id = p_run and (i ->> 'gone')::boolean and r.carrier = i ->> 'carrier' and r.product = i ->> 'product';
  insert into pay_rates (carrier, product, type, level, pct, from_day, source)
  select i ->> 'carrier', i ->> 'product', i ->> 'type', (i ->> 'level')::int, (i ->> 'pct')::numeric, g.day, 'The agency’s Compensation page, read ' || g.day from pay_grid_runs g cross join jsonb_array_elements(g.items) i where g.id = p_run and i ? 'pct'
  on conflict (carrier, product, level, from_day) do update set pct = excluded.pct, source = excluded.source;
  update pay_rates r set gone = null from pay_grid_runs g cross join jsonb_array_elements(g.items) i where g.id = p_run and i ? 'pct' and r.gone is not null and r.carrier = i ->> 'carrier' and r.product = i ->> 'product';
$$;
-- p: { day, total, rows: [{ carrier, product, type, level, pct }] } — only what changed. No rows: read, nothing changed.
create or replace function public.pay_grid_take(p_team uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d date := coalesce(pay_day(p ->> 'day'), door_today()); x jsonb; c text; pr text; ty text; lv int; pc numeric; was numeric; it jsonb := '[]'; bad int := 0; n int; why text; rid uuid; seen text[] := '{}'; k text; over_ boolean; got int := 0;
begin
  if not exists (select 1 from pay_teams where team_id = p_team and is_on) then raise exception 'off' using errcode = 'P0001'; end if;
  if d not between door_today() - 14 and door_today() + 60 then d := door_today(); end if;
  perform pg_advisory_xact_lock(hashtext('pay_grid'));
  for x in select * from jsonb_array_elements(coalesce(p -> 'rows', '[]'::jsonb)) limit 4500 loop
    got := got + 1; c := pay_car(x ->> 'carrier'); pr := left(btrim(regexp_replace(coalesce(x ->> 'product', ''), '\s+', ' ', 'g')), 160); ty := null;
    if c is null or pr = '' or not exists (select 1 from pay_carriers z where z.name = c) then bad := bad + 1; continue; end if;
    select coalesce(r.product, pr), r.type into pr, ty from (select 1) o left join lateral (select r.product, r.type from pay_rates r where r.carrier = c and lower(regexp_replace(r.product, '\s+', ' ', 'g')) = lower(pr) limit 1) r on true;
    if (x ->> 'gone') = 'true' then
      if exists (select 1 from pay_rates r where r.carrier = c and r.product = pr and r.gone is null) then it := it || jsonb_build_object('carrier', c, 'product', pr, 'gone', true); end if; continue;
    end if;
    lv := case when x ->> 'level' ~ '^\d{2,3}$' then (x ->> 'level')::int end; pc := case when regexp_replace(coalesce(x ->> 'pct', ''), '\s|%', '', 'g') ~ '^\d{1,3}(\.\d{1,4})?$' then regexp_replace(x ->> 'pct', '\s|%', '', 'g')::numeric end;
    if lv is null or lv not between 50 and 145 or lv % 5 <> 0 or pc is null or pc > 300 then bad := bad + 1; continue; end if;
    was := case when not exists (select 1 from pay_rates r where r.carrier = c and r.product = pr and r.gone is not null) then pay_rate(c, pr, lv, d) end; if was is not distinct from pc then continue; end if;
    k := c || '|' || pr || '|' || lv; if k = any (seen) then why := 'The same rate came twice with different numbers.'; end if; seen := seen || k;
    over_ := exists (select 1 from pay_rates r where r.carrier = c and r.product = pr and r.level = lv and r.from_day = d);
    if was is not null and abs(was - pc) > 30 then why := coalesce(why, 'A rate moved by more than 30 points.'); end if;
    it := it || jsonb_strip_nulls(jsonb_build_object('carrier', c, 'product', pr, 'type', coalesce(ty, left(x ->> 'type', 20)), 'level', lv, 'was', was, 'pct', pc, 'over', case when over_ then true end));
  end loop;
  n := jsonb_array_length(it);
  if n > 10 then why := n || ' rates changed at once.'; elsif it @> '[{"over":true}]' then why := coalesce(why, 'It changed twice on the same day.'); end if;
  if bad > 0 and n = 0 and got > 0 then return jsonb_build_object('error', 'Ohvara couldn’t read those rates. Every row needs carrier, product, level and pct, as on the page.'); end if;
  update pay_grid_runs set status = 'replaced', settled_at = now(), items = '[]' where status = 'waiting';
  insert into pay_grid_runs (team_id, day, total, status, why, items) values (p_team, d, case when p ->> 'total' ~ '^\d{1,5}$' then (p ->> 'total')::int end, case when n = 0 then 'same' when why is null then 'saved' else 'waiting' end, why, it) returning id into rid;
  if n > 0 and why is null then perform pay_grid_put(rid);
  elsif n > 0 and not exists (select 1 from agent_teams where id = p_team and is_test) then
    perform route_notify_admins('handbook_change', 'The comp grid changed: ' || n || case when n = 1 then ' rate' else ' rates' end, 'Look at old and new, then tap Save. Until then Athena gives the old ones.', '/admin/agents?tab=tracker&handbook=1', 'pay_grid:' || rid); end if;
  return jsonb_strip_nulls(jsonb_build_object('ok', true, 'result', case when n = 0 then 'nothing changed' when why is null then 'saved' else 'waiting for an OK in Ohvara' end, 'changes', n, 'left_out', nullif(bad, 0)));
end $$;
-- Carriers and products by name, no numbers: words a question to the bot may use.
create or replace function public.pay_grid_words() returns text language sql stable security definer set search_path = public as $$
  select string_agg(x.w, ' ') from (select distinct carrier || ' ' || product w from pay_rates union select name || ' ' || array_to_string(also, ' ') from pay_carriers) x $$;
-- For the admin's screen: when the grid was last read, and what waits.
create or replace function public.pay_grid_seen() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('read', coalesce((select max(g.day) from pay_grid_runs g where g.status in ('same', 'saved')), (select max(from_day) from pay_rates where from_day <= door_today())), 'products', (select count(*) from (select distinct carrier, product from pay_rates where gone is null) z),
    'waiting', (select jsonb_build_object('id', g.id, 'day', g.day, 'why', g.why, 'n', jsonb_array_length(g.items), 'items', g.items) from pay_grid_runs g where g.status = 'waiting' order by g.at desc limit 1),
    'last', (select jsonb_build_object('id', g.id, 'day', g.day, 'n', jsonb_array_length(g.items)) from pay_grid_runs g where g.status = 'saved' and g.at > now() - interval '14 days' order by g.at desc limit 1)) $$;
create or replace function public.pay_grid_answer(p_run uuid, p_yes boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g pay_grid_runs;
begin
  perform door_admin_only(); select * into g from pay_grid_runs where id = p_run for update;
  if g.id is null or g.status <> 'waiting' then raise exception 'Someone already answered that one' using errcode = 'P0001'; end if;
  update pay_grid_runs set status = case when p_yes is true then 'saved' else 'no' end, settled_at = now(), settled_by = auth.uid() where id = g.id;
  if p_yes is true then perform pay_grid_put(g.id); end if;
  return pay_grid_seen();
end $$;
create or replace function public.pay_grid_undo(p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g pay_grid_runs;
begin
  perform door_admin_only(); select * into g from pay_grid_runs where id = p_run for update;
  if g.id is null or g.status <> 'saved' or exists (select 1 from pay_grid_runs z where z.status = 'saved' and z.at > g.at) then raise exception 'Only the newest change can be undone' using errcode = 'P0001'; end if;
  update pay_rates r set pct = (i ->> 'was')::numeric from jsonb_array_elements(g.items) i where i ? 'over' and i ? 'was' and r.carrier = i ->> 'carrier' and r.product = i ->> 'product' and r.level = (i ->> 'level')::int and r.from_day = g.day;
  delete from pay_rates r using jsonb_array_elements(g.items) i where i ? 'pct' and not i ? 'over' and r.carrier = i ->> 'carrier' and r.product = i ->> 'product' and r.level = (i ->> 'level')::int and r.from_day = g.day;
  update pay_rates r set gone = null from jsonb_array_elements(g.items) i where (i ->> 'gone')::boolean and r.carrier = i ->> 'carrier' and r.product = i ->> 'product' and r.gone = g.day;
  update pay_grid_runs set status = 'undone', settled_at = now(), settled_by = auth.uid() where id = g.id;
  return pay_grid_seen();
end $$;

-- 11. An agent's own contracting, onboarding and calls, as the bot last brought them ----------------------------------------------------------------
create or replace function public.my_eterna() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object('out', case when t.stopped is not null then true end,
      'contracting', case when s.imports ? 'contracting' then jsonb_build_object('brought', s.imports #>> '{contracting,at}', 'carriers', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('carrier', c ->> 'name', 'status', c ->> 'status', 'since', c ->> 'at')) order by c ->> 'name') from jsonb_array_elements(p.carriers) c), '[]'::jsonb)) end,
      'onboarding', case when s.imports ? 'onboarding' and p.eterna ->> 'status' is not null then jsonb_build_object('brought', s.imports #>> '{onboarding,at}', 'status', p.eterna ->> 'status', 'since', p.eterna ->> 'at') end,
      'calls', case when s.imports ? 'agent360' then my_eterna_calls() end))
    from team_people p join door_teams t on t.team_id = p.team_id and t.is_on join agent_team_members m on m.team_id = p.team_id and m.agent_id = p.agent_id left join team_tracker_settings s on s.team_id = p.team_id
   where p.agent_id = auth.uid() and p.out is null limit 1 $$;

-- 12. The admin's screen: What Eterna Watcher knows ---------------------------------------------------------------------------------------------------
create or replace function public.handbook_admin() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('team', t.id, 'name', t.name, 'test', coalesce(t.is_test, false), 'set', h.team_id is not null, 'on', coalesce(h.is_on, false), 'agency', h.agency, 'ask_who', h.ask_who, 'waiting', handbook_waiting(t.id),
      'bot', d.team_id is not null and d.is_on, 'from', (select name from agent_teams z where z.id = h.door_team and z.id <> t.id), 'stopped', d.stopped is not null, 'academy', d.academy_out, 'hook', d.hook_url is not null and d.hook_key is not null,
      'docs', (select jsonb_build_object('n', count(*), 'read', count(*) filter (where x.read_on is not null), 'last', max(x.seen_at), 'open', count(*) filter (where x.asked)) from handbook_docs x where x.team_id = coalesce(h.door_team, t.id)),
      'live', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'question', l.question, 'status', l.status, 'at', l.at, 'people', (select count(*) from handbook_live_asks a where a.live_id = l.id)) order by l.at) from handbook_live l where l.team_id = t.id and l.kind = 'question' and l.status in ('waiting', 'sent')), '[]'::jsonb),
      'grid', case when h.team_id is not null and d.team_id is not null then pay_grid_seen() end,
      'sections', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'topic', s.topic, 'title', s.title, 'body', s.body, 'leaders', s.leaders, 'source', s.source, 'link', s.link, 'dated', s.dated, 'checked', s.checked, 'old', handbook_old(t.id, s.source, s.checked), 'by', p.full_name, 'at', s.updated_at,
          'undo', (select jsonb_build_object('id', w.id, 'how', w.how, 'at', w.at, 'was', w.was ->> 'body') from handbook_was w where w.section_id = s.id and w.how in ('document', 'bot') and w.now ->> 'body' = s.body and w.at > now() - interval '30 days' and not exists (select 1 from handbook_was z where z.section_id = s.id and z.at > w.at) limit 1)) order by s.topic, s.title)
        from handbook_sections s left join profiles p on p.id = s.updated_by where s.team_id = t.id), '[]'::jsonb),
      'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'question', q.question, 'times', (select count(*) from handbook_asks a where a.question_id = q.id), 'thumbs', (select count(*) from handbook_asks a where a.question_id = q.id and a.why = 'thumb'),
          'people', coalesce((select jsonb_agg(distinct p.full_name) from handbook_asks a join profiles p on p.id = a.agent_id where a.question_id = q.id), '[]'::jsonb), 'last', coalesce((select max(a.at) from handbook_asks a where a.question_id = q.id), q.at))
          order by (select count(*) from handbook_asks a where a.question_id = q.id) desc, q.at desc) from handbook_questions q where q.team_id = t.id and q.status = 'open'), '[]'::jsonb)) order by coalesce(t.is_test, false), t.created_at)
    from agent_teams t left join handbook_teams h on h.team_id = t.id left join door_teams d on d.team_id = coalesce(h.door_team, t.id) where t.kind = 'house' and t.active), '[]'::jsonb);
end; $$;

-- 13. Small changes to functions that were here already. Each stops if the line it needs has moved -------------------------------------------------------
create or replace function public.door_refresh(p_team uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t door_teams;
begin
  select * into t from door_teams where team_id = p_team for update;
  if t.team_id is null or not t.is_on or t.hook_url is null or t.hook_key is null then return jsonb_build_object('error', 'Add the bot’s webhook first'); end if;
  if (select count(*) from unnest(t.refreshed) r where r > now() - interval '1 day') >= 3 then return jsonb_build_object('error', 'That’s 3 refreshes in a day. The bot comes by itself three times on a weekday'); end if;
  update door_teams set refreshed = array(select r from unnest(t.refreshed) r where r > now() - interval '1 day') || now(), want_at = now() where team_id = p_team;   -- P1229: the bot asks what's wanted when it wakes
  return jsonb_build_object('url', t.hook_url, 'key', t.hook_key);
end; $$;
do $do$
declare d text; a text; b text;
begin
  -- the door: is this the first big read?
  d := replace(pg_get_functiondef('public.door_open(text)'::regprocedure), E'\r', ''); a := '''day'', door_today())';
  if position('''gather''' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1229: door_open changed since this was written'; end if;
    execute replace(d, a, '''day'', door_today(), ''gather'', exists (select 1 from handbook_teams g where g.team_id = d.team_id and g.gather))');
  end if;
  -- the bot's instructions have the documents part when it feeds any team's notes
  d := replace(pg_get_functiondef('public.door_admin()'::regprocedure), E'\r', ''); a := 'exists (select 1 from handbook_teams hb where hb.team_id = t.id and hb.is_on)';
  if position('handbook_fed(t.id)' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1229: door_admin changed since this was written'; end if;
    execute replace(d, a, 'exists (select 1 from handbook_fed(t.id))');
  end if;
  -- her panel: is an answer on its way
  d := replace(pg_get_functiondef('public.athena_home()'::regprocedure), E'\r', ''); a := '''capped'', athena_spent(me)';
  if position('handbook_asking' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1229: athena_home changed since this was written'; end if;
    execute replace(d, a, '''asking'', handbook_asking(me), ' || a);
  end if;
  -- out loud: the comp grid and their own Eterna numbers
  d := replace(pg_get_functiondef('public.athena_call_as(uuid, text, jsonb)'::regprocedure), E'\r', ''); a := '''handbook_mine'', ''handbook_read'','; b := 'when ''handbook_mine'' then handbook_mine()';
  if position('my_pay_grid' in d) = 0 then
    if position(a in d) = 0 or position(b in d) = 0 then raise exception 'P1229: athena_call_as changed since this was written'; end if;
    execute replace(replace(d, a, a || ' ''my_pay_grid'', ''my_eterna'','), b, b || '
    when ''my_pay_grid'' then my_pay_grid(case when p_args ->> ''p_level'' ~ ''^\d{2,3}$'' then (p_args ->> ''p_level'')::int end)
    when ''my_eterna'' then my_eterna()');
  end if;
  -- the bell's list: only where there is a handbook, the weekly line only for its leaders
  d := pg_get_functiondef('public.my_notification_list()'::regprocedure); a := 'and (t.type <> ''form_check''';
  if position('athena_answer' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1229: my_notification_list changed since this was written'; end if;
    execute replace(d, a, 'and (t.type <> ''athena_answer'' or handbook_team(p.id) is not null) and (t.type <> ''handbook_news'' or handbook_leads(p.id, handbook_team(p.id))) ' || a);
  end if;
end $do$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') or to_regnamespace('cron') is not null then perform cron.schedule('handbook-tick', '*/5 * * * *', 'select public.handbook_tick()'); end if;
end $$;

-- 14. Who may call what -------------------------------------------------------------------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'handbook\_%' or p.proname in ('my_eterna', 'door_academy', 'door_refresh')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to %s', f.sig, case when f.proname in ('handbook_mine', 'handbook_read', 'handbook_talk', 'handbook_one', 'handbook_teach', 'handbook_undo', 'handbook_thumb', 'handbook_thumbs', 'handbook_change_answer', 'handbook_for_leader',
      'handbook_admin', 'handbook_set', 'handbook_section_save', 'handbook_question_drop', 'my_eterna') then 'authenticated, service_role' else 'service_role' end);
  end loop;
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('my_pay_grid', 'pay_grid_put', 'pay_grid_take', 'pay_grid_seen', 'pay_grid_words', 'pay_grid_answer', 'pay_grid_undo') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    if f.proname in ('my_pay_grid', 'pay_grid_answer', 'pay_grid_undo') then execute format('grant execute on function %s to authenticated', f.sig);
    elsif f.proname = 'pay_grid_take' then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
