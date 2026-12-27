-- P1239: forms fill themselves. Off for every team until an admin turns it on; add-only.
--   form_teams   per team: the switch, the forms bot's own key (only its hash), clean ones in a row, which forms may go by themselves
--   form_oks     the agent's yes to one form, and when they took it back
--   form_facts   a leader's answer to one question a form asks
--   form_jobs    one form for one person: with the bot, waiting for a leader's look, sent. A test team only ever gets the practice pages.
--   form_links   links for one file or one picture. Each works once, for half an hour
-- What's in each form, and when it's ready: src/lib/forms1239.js. The bot's door: supabase/functions/forms-door.

-- 1. Tables ----------------------------------------------------------------------------------------------------------------
create table public.form_teams (
  team_id  uuid primary key references public.agent_teams(id) on delete cascade,
  is_on    boolean not null default false,
  key_hash text unique, key_ends text, key_at timestamptz, key_by uuid references public.profiles(id) on delete set null,
  hook_url text, hook_key text, woke timestamptz[] not null default '{}',   -- wakes the bot after a leader taps Send; never sent to a browser
  seen_at  timestamptz,                                                    -- the bot last asked for work
  clean    jsonb not null default '{}'::jsonb,                             -- { form: sent without any trouble, in a row }
  auto     jsonb not null default '{}'::jsonb,                             -- { form: true } an admin lets it go by itself
  updated_at timestamptz not null default now(), updated_by uuid references public.profiles(id) on delete set null
);
create table public.form_oks (
  person_id uuid not null references public.team_people(id) on delete cascade,
  form      text not null check (form in ('eterna', 'vtr', 'upline', 'orientation', 'state_proof')),
  v         int not null check (v between 1 and 999),
  words     text not null, at timestamptz not null default now(), off_at timestamptz,
  primary key (person_id, form)
);
create table public.form_facts (
  person_id uuid not null references public.team_people(id) on delete cascade,
  key       text not null check (key ~ '^[a-zA-Z_]{2,30}$'),
  v         text not null check (v in ('Yes', 'No', 'No outside carriers')),
  saw       text, by_id uuid references public.profiles(id) on delete set null, at timestamptz not null default now(),
  primary key (person_id, key)
);
create table public.form_jobs (
  id        uuid primary key default gen_random_uuid(),
  team_id   uuid not null references public.agent_teams(id) on delete cascade,
  person_id uuid not null references public.team_people(id) on delete cascade,
  form      text not null check (form in ('upline', 'orientation', 'state_proof')),
  practice  boolean not null,
  status    text not null default 'fill' check (status in ('fill', 'filling', 'check', 'send', 'sending', 'sent', 'hand', 'stopped')),
  v         int not null, answers jsonb not null, hash text not null,
  tries     int not null default 0, trouble boolean not null default false, lease_until timestamptz,
  pic       text, why text, said text, off jsonb, unsure boolean not null default false,
  auto      boolean not null default false, ok_by uuid references public.profiles(id) on delete set null, ok_at timestamptz,
  how       text check (how in ('bot', 'hand')), sent_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (person_id, form, practice)
);
create index form_jobs_open on public.form_jobs (team_id, status) where status in ('fill', 'filling', 'check', 'send', 'sending', 'hand');
create table public.form_links (
  hash       text primary key,
  job_id     uuid not null references public.form_jobs(id) on delete cascade,
  way        text not null check (way in ('down', 'up')),
  path       text not null, expires_at timestamptz not null default now() + interval '30 minutes', used_at timestamptz
);
create index form_links_job on public.form_links (job_id);
do $$ declare t text; begin
  foreach t in array array['form_teams', 'form_oks', 'form_facts', 'form_jobs', 'form_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select 'form_check', array['agent'], 'A form is ready for you to check', false, null, true, true, false, true, coalesce((select max(sort) from public.notification_types), 0) + 1, true
 where not exists (select 1 from public.notification_types where type = 'form_check');
alter table public.team_path_files drop constraint team_path_files_kind_check;
alter table public.team_path_files add constraint team_path_files_kind_check check (kind in ('Certificate', 'Test confirmation', 'License receipt', 'AML certificate', 'E&O certificate', 'NIPR receipt', 'Academy certificate', 'Other', 'Form confirmation'));

-- 2. What the screens and the door read ------------------------------------------------------------------------------------
create function public.forms_on(p_team uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from form_teams f join team_tracker_settings s on s.team_id = f.team_id and s.paths_on join agent_teams t on t.id = f.team_id and t.active where f.team_id = p_team and f.is_on) $$;
-- A test team fills in practice pages, always. Nothing it does can reach the real ones.
create function public.forms_practice(p_team uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_test from agent_teams where id = p_team), true) $$;
create function public.forms_json(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', true, 'practice', forms_practice(p_team), 'seen', f.seen_at, 'auto', f.auto, 'hook', f.hook_url is not null and f.hook_key is not null,
    'people', coalesce((select jsonb_object_agg(p.id, jsonb_build_object(
        'oks', coalesce((select jsonb_object_agg(o.form, jsonb_build_object('v', o.v, 'at', o.at, 'off', o.off_at)) from form_oks o where o.person_id = p.id), '{}'::jsonb),
        'facts', coalesce((select jsonb_object_agg(x.key, jsonb_build_object('v', x.v, 'saw', x.saw, 'at', x.at, 'by', q.full_name)) from form_facts x left join profiles q on q.id = x.by_id where x.person_id = p.id), '{}'::jsonb),
        'jobs', coalesce((select jsonb_object_agg(j.form, jsonb_build_object('id', j.id, 'status', j.status, 'answers', j.answers, 'hash', j.hash, 'pic', j.pic is not null, 'why', j.why, 'off', j.off, 'unsure', j.unsure, 'practice', j.practice, 'how', j.how, 'sent_at', j.sent_at, 'by', q.full_name, 'at', j.updated_at))
                            from form_jobs j left join profiles q on q.id = j.ok_by where j.person_id = p.id and j.practice = forms_practice(p_team) and j.status <> 'stopped'), '{}'::jsonb),
        'up', (select jsonb_build_object('name', u.full_name, 'email', lower(u.email)) from profiles u where u.id = coalesce(p.handler, w.made_by, t.leader_id) and u.deleted_at is null)))
      from team_people p join team_path w on w.person_id = p.id join agent_teams t on t.id = p.team_id where p.team_id = p_team and not team_path_shut(p)), '{}'::jsonb))
    from form_teams f where f.team_id = p_team $$;
-- On the agent's own page: what they said yes to, and what went out. Never a leader's answers.
create function public.forms_mine(p_person uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when forms_on(p.team_id) then jsonb_build_object('on', true, 'practice', forms_practice(p.team_id),
    'oks', coalesce((select jsonb_object_agg(o.form, jsonb_build_object('v', o.v, 'at', o.at, 'off', o.off_at)) from form_oks o where o.person_id = p.id), '{}'::jsonb),
    'sent', coalesce((select jsonb_object_agg(j.form, jsonb_build_object('at', j.sent_at, 'how', j.how)) from form_jobs j where j.person_id = p.id and j.practice = forms_practice(p.team_id) and j.status = 'sent'), '{}'::jsonb),
    'going', coalesce((select jsonb_agg(j.form) from form_jobs j where j.person_id = p.id and j.practice = forms_practice(p.team_id) and j.status = 'sending'), '[]'::jsonb)) end
    from team_people p where p.id = p_person $$;

-- 3. The agent's yes -------------------------------------------------------------------------------------------------------
-- c = { form: version, form: null }. A number is a yes to that version; null takes it back. A form that's on its way out right now can't be stopped.
create function public.forms_say(p_person uuid, c jsonb, p_words text) returns void language plpgsql security definer set search_path = public as $$
declare k text; v jsonb; p team_people; yes text[] := '{}'; no text[] := '{}'; page text;
  names constant jsonb := '{"eterna":"Eterna invite","vtr":"VTR request","upline":"New Inbound Agent Submission","orientation":"New Agent Orientation","state_proof":"State proof"}';
begin
  select * into p from team_people where id = p_person for update;
  if not forms_on(p.team_id) then raise exception 'This isn''t on for your team yet' using errcode = 'P0001'; end if;
  if jsonb_typeof(c) is distinct from 'object' or c = '{}'::jsonb then raise exception 'Pick a form' using errcode = 'P0001'; end if;
  if (select agreed_at from team_path where person_id = p.id) is null then raise exception 'Share your info with your leader first' using errcode = 'P0001'; end if;
  page := split_part(btrim(p.name), ' ', 1) || ' (their page)';
  for k, v in select * from jsonb_each(c) loop
    if not names ? k then raise exception 'Pick a form' using errcode = 'P0001'; end if;
    if jsonb_typeof(v) = 'null' then
      if exists (select 1 from form_jobs where person_id = p.id and form = k and practice = forms_practice(p.team_id) and status = 'sending') then raise exception '% is being sent right now. Ask your leader', names ->> k using errcode = 'P0001'; end if;
      insert into form_oks (person_id, form, v, words, off_at) values (p.id, k, 1, 'Said no', now()) on conflict (person_id, form) do update set off_at = coalesce(form_oks.off_at, now());
      update form_jobs set status = 'stopped', lease_until = null, updated_at = now() where person_id = p.id and form = k and status not in ('sent', 'sending', 'stopped') and not unsure;
      no := no || (names ->> k);
    else
      if jsonb_typeof(v) <> 'number' or btrim(coalesce(p_words, '')) = '' then raise exception 'Pick a form' using errcode = 'P0001'; end if;
      insert into form_oks (person_id, form, v, words) values (p.id, k, (v #>> '{}')::int, left(p_words, 1200))
        on conflict (person_id, form) do update set v = excluded.v, words = excluded.words, at = now(), off_at = null;
      yes := yes || (names ->> k);
    end if;
  end loop;
  if cardinality(yes) > 0 then perform team_people_say(p.id, null, page, 'note', 'Said yes: we can fill in and send ' || array_to_string(yes, ', ')); end if;
  if cardinality(no) > 0 then perform team_people_say(p.id, null, page, 'note', 'Said no to us sending ' || array_to_string(no, ', ')); end if;
end; $$;

-- 4. Sent ------------------------------------------------------------------------------------------------------------------
-- The step is ticked with its date, the history says who checked it, and the picture of the confirmation goes in their files.
create function public.forms_done(p_job uuid, p_how text, p_when text) returns void language plpgsql security definer set search_path = public as $$
declare j form_jobs; p team_people; who text; word text; stamp jsonb;
begin
  select * into j from form_jobs where id = p_job for update;
  select * into p from team_people where id = j.person_id for update;
  who := (select full_name from profiles where id = j.ok_by);
  word := case j.form when 'upline' then 'the upline form' when 'orientation' then 'their orientation sign-up' else 'their state proof' end;
  stamp := jsonb_build_object('at', now(), 'by', coalesce(who, 'Ohvara'));
  if j.form = 'orientation' and p_when !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d$' then raise exception 'Pick the week' using errcode = 'P0001'; end if;
  update form_jobs set status = 'sent', how = p_how, sent_at = now(), lease_until = null, unsure = false, why = null, updated_at = now() where id = j.id;
  update team_people set done = done || jsonb_build_object(j.form, stamp), dates = case when j.form = 'orientation' then dates || jsonb_build_object('orientation_at', p_when) else dates end,
         confirmed_at = now(), confirmed_by = coalesce(who, 'Ohvara'), updated_at = now() where id = p.id;
  perform team_people_say(p.id, j.ok_by, coalesce(who, 'Ohvara'), 'done', case p_how when 'bot' then 'Sent Eterna ' || word || case when who is null then '. It went by itself' else ', filled in by the forms bot' end else 'Sent Eterna ' || word || ' by hand' end || case when j.practice then ' (practice page)' else '' end);
end; $$;

-- 5. A leader --------------------------------------------------------------------------------------------------------------
-- p_do: facts { key: { v, saw } | null } · send { hash } · again { sure } · mine · sent { when }
create function public.forms_do(p_person uuid, p_form text, p_do text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); q team_people; j form_jobs; k text; x jsonb; me uuid := auth.uid();
begin
  if not forms_on(tid) then raise exception 'Forms aren''t on for this team' using errcode = 'P0001'; end if;
  select * into q from team_people where id = p_person and team_id = tid for update;
  if q.id is null or team_path_shut(q) then raise exception 'They aren''t on your list anymore' using errcode = 'P0001'; end if;
  if p_form not in ('upline', 'orientation', 'state_proof') then raise exception 'Pick a form' using errcode = 'P0001'; end if;
  select * into j from form_jobs where person_id = q.id and form = p_form and practice = forms_practice(tid) for update;
  if p_do = 'facts' then
    for k, x in select * from jsonb_each(coalesce(p, '{}'::jsonb)) loop
      if jsonb_typeof(x) = 'null' then delete from form_facts where person_id = q.id and key = k; continue; end if;
      insert into form_facts (person_id, key, v, saw, by_id) values (q.id, k, x ->> 'v', left(x ->> 'saw', 300), me)
        on conflict (person_id, key) do update set v = excluded.v, saw = excluded.saw, by_id = me, at = now();
    end loop;
  elsif p_do = 'send' then
    -- only what the leader is looking at: same answers, filled in, not sent before, and still a yes
    if j.id is null or j.status <> 'check' or j.hash is distinct from p ->> 'hash' then raise exception 'This one changed. Look again' using errcode = 'P0001'; end if;
    if not exists (select 1 from form_oks where person_id = q.id and form = p_form and off_at is null and v = j.v) then raise exception '% took back their yes', split_part(btrim(q.name), ' ', 1) using errcode = 'P0001'; end if;
    update form_jobs set status = 'send', ok_by = me, ok_at = now(), updated_at = now() where id = j.id;
  elsif p_do = 'mine' then
    if j.id is null or j.status not in ('fill', 'filling', 'check', 'send') then raise exception 'This one changed. Look again' using errcode = 'P0001'; end if;
    update form_jobs set status = 'hand', why = 'mine', lease_until = null, updated_at = now() where id = j.id;
    update form_teams set clean = clean || jsonb_build_object(p_form, 0), auto = auto - p_form where team_id = tid and p ->> 'wrong' = 'true';
  elsif p_do = 'again' then
    -- one that went out, or may have, only on a leader's word that Eterna doesn't have it
    if j.id is null or j.status not in ('hand', 'sent') or ((j.unsure or j.status = 'sent') and p ->> 'sure' is distinct from 'true') then raise exception 'Check with Eterna first' using errcode = 'P0001'; end if;
    if j.status = 'sent' then
      update team_people set done = done - p_form, dates = case when p_form = 'orientation' then dates - 'orientation_at' else dates end, updated_at = now() where id = q.id;
      perform team_people_say(q.id, me, (select full_name from profiles where id = me), 'note', 'Asked for the form to be sent again');
    end if;
    update form_jobs set status = 'stopped', tries = 0, trouble = true, unsure = false, why = null, off = null, said = null, pic = null, ok_by = null, ok_at = null, how = null, sent_at = null, updated_at = now() where id = j.id;
  elsif p_do = 'sent' then
    if j.status is not distinct from 'sent' then raise exception 'That one already went' using errcode = 'P0001'; end if;
    if j.status is not distinct from 'sending' then raise exception 'It''s being sent right now' using errcode = 'P0001'; end if;
    if j.id is null then raise exception 'This one changed. Look again' using errcode = 'P0001'; end if;
    update form_jobs set ok_by = me, ok_at = now() where id = j.id;
    perform forms_done(j.id, 'hand', p ->> 'when');
  else raise exception 'Unknown' using errcode = 'P0001'; end if;
  return forms_json(tid);
exception when check_violation or not_null_violation then raise exception 'Pick an answer' using errcode = 'P0001';
end; $$;
create function public.forms_wake_team() returns uuid language sql stable security definer set search_path = public as $$ select x from team_tracker_scope() x where forms_on(x) $$;
create function public.forms_pic(p_job uuid) returns text language plpgsql stable security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); f text;
begin
  select pic into f from form_jobs where id = p_job and team_id = tid and forms_on(tid);
  if f is null then raise exception 'That picture isn''t here anymore' using errcode = 'P0001'; end if;
  return f;
end; $$;

-- 6. The door (the server only) --------------------------------------------------------------------------------------------
create function public.forms_open(p_hash text) returns jsonb language sql volatile security definer set search_path = public as $$
  update form_teams f set seen_at = now() where f.key_hash = p_hash and p_hash ~ '^[0-9a-f]{64}$'
  returning jsonb_build_object('team', f.team_id, 'on', forms_on(f.team_id), 'practice', forms_practice(f.team_id), 'today', (now() at time zone 'America/New_York')::date, 'auto', f.auto) $$;
-- Everyone who said yes to something, as the leader's own page has them. Nobody did = nothing is read at all.
create function public.forms_ctx(p_team uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ids uuid[];
begin
  ids := array(select distinct o.person_id from form_oks o join team_people p on p.id = o.person_id and p.team_id = p_team);
  if cardinality(ids) = 0 then return jsonb_build_object('people', '[]'::jsonb, 'paths', '{}'::jsonb, 'forms', '{}'::jsonb, 'rules', '{}'::jsonb); end if;
  return jsonb_build_object('people', coalesce((select jsonb_agg(x - 'log') from jsonb_array_elements(team_people_json(p_team)) x where (x ->> 'id')::uuid = any(ids)), '[]'::jsonb),
    'paths', team_paths_json(p_team), 'forms', forms_json(p_team), 'rules', coalesce((select rules from team_tracker_settings where team_id = p_team), '{}'::jsonb),
    'tz', (select jsonb_object_agg(person_id, tz) from team_path where person_id = any(ids)));
end; $$;
-- What the rules worked out: forms whose turn it is, and ones the bot had that can't go now.
create function public.forms_plan(p_team uuid, p_new jsonb, p_stale jsonb) returns void language plpgsql security definer set search_path = public as $$
declare x jsonb; prac boolean := forms_practice(p_team);
begin
  if not forms_on(p_team) then return; end if;
  perform pg_advisory_xact_lock(hashtext('forms:' || p_team));
  -- a picture the bot never finished with, and a send it never came back from
  update form_jobs set status = case when tries < 3 then 'fill' else 'hand' end, why = 'failed', trouble = true, lease_until = null, updated_at = now() where team_id = p_team and status = 'filling' and lease_until < now();
  for x in update form_jobs set status = 'hand', why = 'lost', unsure = true, trouble = true, lease_until = null, updated_at = now() where team_id = p_team and status = 'sending' and lease_until < now() returning jsonb_build_object('id', id, 'form', form) loop
    update form_teams set clean = clean || jsonb_build_object(x ->> 'form', 0), auto = auto - (x ->> 'form') where team_id = p_team;
    perform forms_bell((x ->> 'id')::uuid);
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_stale, '[]'::jsonb)) loop
    update form_jobs set status = 'stopped', lease_until = null, updated_at = now() where team_id = p_team and person_id = (x ->> 'person')::uuid and form = x ->> 'form' and practice = prac and status in ('fill', 'filling', 'check', 'send');
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_new, '[]'::jsonb)) loop
    insert into form_jobs (team_id, person_id, form, practice, v, answers, hash)
    select p_team, p.id, x ->> 'form', prac, (x ->> 'v')::int, x -> 'answers', md5((x -> 'answers')::text) from team_people p
      join form_oks o on o.person_id = p.id and o.form = x ->> 'form' and o.off_at is null and o.v = (x ->> 'v')::int where p.id = (x ->> 'person')::uuid and p.team_id = p_team
    on conflict (person_id, form, practice) do update set status = 'fill', v = excluded.v, answers = excluded.answers, hash = excluded.hash, tries = 0, trouble = form_jobs.trouble and form_jobs.status = 'stopped', lease_until = null, pic = null, why = null, off = null, said = null,
           ok_by = null, ok_at = null, auto = false, updated_at = now()
      where form_jobs.status not in ('sent', 'sending', 'hand');
  end loop;
end; $$;
-- The next one, for this run of the bot alone. A form somebody said yes to goes first.
create function public.forms_take(p_team uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare j form_jobs; n int;
begin
  if not forms_on(p_team) then return null; end if;
  select * into j from form_jobs f where f.team_id = p_team and f.practice = forms_practice(p_team) and f.status in ('fill', 'send')
     and exists (select 1 from form_oks o where o.person_id = f.person_id and o.form = f.form and o.off_at is null and o.v = f.v)
   order by f.status = 'send' desc, f.updated_at limit 1 for update skip locked;
  if j.id is null then return null; end if;
  update form_jobs set status = case j.status when 'send' then 'sending' else 'filling' end, tries = case j.status when 'send' then tries else tries + 1 end, lease_until = now() + interval '20 minutes', updated_at = now() where id = j.id returning * into j;
  n := (select count(*) from form_jobs f where f.team_id = p_team and f.practice = j.practice and f.status in ('fill', 'send'));
  return to_jsonb(j) || jsonb_build_object('more', n, 'files', (select coalesce(jsonb_object_agg(a ->> 'k', f.path), '{}'::jsonb) from jsonb_array_elements(j.answers) a join team_path_files f on f.id::text = a ->> 'file' and f.person_id = j.person_id and f.ready));
end; $$;
create function public.forms_link(p_job uuid, p_way text, p_path text) returns text language plpgsql security definer set search_path = public as $$
declare raw text := encode(extensions.gen_random_bytes(32), 'hex'); j form_jobs;
begin
  select * into j from form_jobs where id = p_job and status in ('filling', 'sending');
  if j.id is null then return null; end if;
  delete from form_links where expires_at < now() - interval '1 day' or (job_id = j.id and way = 'up' and used_at is null);
  insert into form_links (hash, job_id, way, path) values (door_hash(raw), j.id, p_way, coalesce(p_path, j.team_id || '/' || j.person_id || '/form-' || gen_random_uuid()));
  return raw;
end; $$;
-- Used once. The path comes back only the first time.
create function public.forms_link_use(p_raw text, p_way text) returns jsonb language sql volatile security definer set search_path = public as $$
  update form_links l set used_at = now() from form_jobs j where l.hash = door_hash(p_raw) and l.way = p_way and l.used_at is null and l.expires_at > now() and j.id = l.job_id and j.status in ('filling', 'sending') and forms_on(j.team_id)
  returning jsonb_build_object('path', l.path, 'job', l.job_id) $$;
create function public.forms_link_back(p_raw text) returns void language sql security definer set search_path = public as $$ update form_links set used_at = null where hash = door_hash(p_raw) $$;
create function public.forms_pic_in(p_job uuid, p_path text) returns text language plpgsql security definer set search_path = public as $$
declare was text;
begin select pic into was from form_jobs where id = p_job for update; update form_jobs set pic = p_path, updated_at = now() where id = p_job and status in ('filling', 'sending'); return case when found then was else p_path end; end; $$;
create function public.forms_job(p_team uuid, p_job uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(j) || jsonb_build_object('tz', (select tz from team_path where person_id = j.person_id)) from form_jobs j where j.id = p_job and j.team_id = p_team $$;
-- A bell for whoever handles them, or every leader when nobody does.
create function public.forms_bell(p_job uuid) returns void language plpgsql security definer set search_path = public as $$
declare j form_jobs; p team_people; l uuid; f text; w text;
begin
  select * into j from form_jobs where id = p_job; select * into p from team_people where id = j.person_id;
  f := split_part(btrim(p.name), ' ', 1); w := case j.form when 'upline' then 'upline form' when 'orientation' then 'orientation form' else 'state proof' end;
  for l in select x from team_leaders(j.team_id) x where p.handler is null or p.handler not in (select team_leaders(j.team_id)) or x = p.handler loop
    perform notify(l, 'form_check', f || case j.status when 'check' then '’s ' || w || ' is filled in' else '’s ' || w || ' needs you' end, case j.status when 'check' then 'Look it over, then tap Send.' else case when j.unsure then 'It may have gone through. Check with Eterna first.' else 'The bot stopped. It’s ready to copy.' end end,
      '/agent/team?tab=agents&person=' || p.id, true, 'form:' || j.id || ':' || j.status || ':' || j.hash, jsonb_build_object('person_id', p.id));
  end loop;
end; $$;
-- One answer from the bot, already judged by the rules in forms1239.js. This only allows the moves that can happen.
create function public.forms_settle(p_team uuid, p_job uuid, p_was text, r jsonb) returns text language plpgsql security definer set search_path = public as $$
declare j form_jobs; go text := r ->> 'to'; bad boolean; fid uuid; n int;
begin
  select * into j from form_jobs where id = p_job and team_id = p_team for update;
  if j.id is null or j.status is distinct from p_was or j.status not in ('filling', 'sending') then return null; end if;
  if not (j.status = 'filling' and go in ('check', 'send', 'fill', 'hand') or j.status = 'sending' and go in ('sent', 'hand')) then return null; end if;
  if go = 'send' and (j.form = 'upline' or coalesce((select (auto ->> j.form)::boolean from form_teams where team_id = p_team), false) is not true or j.pic is null) then go := 'check'; end if;
  bad := go in ('fill', 'hand') or j.trouble or (go = 'sent' and j.pic is null);
  update form_jobs set status = case when go = 'sent' then status else go end, why = r ->> 'why', off = r -> 'off', said = left(r ->> 'said', 200), unsure = coalesce((r ->> 'unsure')::boolean, false), trouble = bad, auto = go = 'send', lease_until = null, updated_at = now() where id = j.id;
  if go in ('hand', 'sent') then
    n := case when bad then 0 else coalesce((select (clean ->> j.form)::int from form_teams where team_id = p_team), 0) + 1 end;
    update form_teams set clean = clean || jsonb_build_object(j.form, n), auto = case when bad then auto - j.form else auto end where team_id = p_team;
  end if;
  if go = 'sent' then
    if j.pic is not null then
      fid := gen_random_uuid();
      insert into team_path_files (id, person_id, kind, name, path, ready, by_name) values (fid, j.person_id, 'Form confirmation', case j.form when 'upline' then 'Upline form, sent' when 'orientation' then 'Orientation, signed up' else 'State proof, sent' end, j.pic, true, 'Ohvara');
      update form_jobs set pic = null where id = j.id;
    end if;
    perform forms_done(j.id, 'bot', r ->> 'when');
  elsif go in ('check', 'hand') then perform forms_bell(j.id); end if;
  return go;
end; $$;
-- After a leader's tap: wakes the bot, at most once in 5 minutes and 24 times a day. null = no webhook, or it was just woken.
create function public.forms_wake(p_team uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare f form_teams;
begin
  select * into f from form_teams where team_id = p_team for update;
  if f.hook_url is null or f.hook_key is null or not forms_on(p_team) then return null; end if;
  f.woke := array(select x from unnest(f.woke) x where x > now() - interval '1 day');
  if cardinality(f.woke) >= 24 or exists (select 1 from unnest(f.woke) x where x > now() - interval '5 minutes') then return null; end if;
  update form_teams set woke = f.woke || now() where team_id = p_team;
  return jsonb_build_object('url', f.hook_url, 'key', f.hook_key);
end; $$;

-- 7. An admin --------------------------------------------------------------------------------------------------------------
create function public.forms_admin() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform door_admin_only();
  return coalesce((select jsonb_agg(jsonb_build_object('team', t.id, 'name', t.name, 'practice', forms_practice(t.id), 'on', coalesce(f.is_on, false), 'paths', coalesce(s.paths_on, false), 'key', case when f.key_hash is not null then jsonb_build_object('ends', f.key_ends, 'at', f.key_at) end,
      'hook', f.hook_url is not null and f.hook_key is not null, 'seen', f.seen_at, 'clean', coalesce(f.clean, '{}'::jsonb), 'auto', coalesce(f.auto, '{}'::jsonb),
      'counts', (select jsonb_build_object('sent', count(*) filter (where j.status = 'sent'), 'check', count(*) filter (where j.status = 'check'), 'hand', count(*) filter (where j.status = 'hand')) from form_jobs j where j.team_id = t.id and j.practice = forms_practice(t.id))) order by coalesce(t.is_test, false), t.created_at)
    from agent_teams t left join form_teams f on f.team_id = t.id left join team_tracker_settings s on s.team_id = t.id where t.kind = 'house' and t.active), '[]'::jsonb);
end; $$;
create function public.forms_row(p_team uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform door_admin_only();
  if not exists (select 1 from agent_teams where id = p_team and kind = 'house') then raise exception 'Not a team that has Eterna' using errcode = 'P0001'; end if;
  insert into form_teams (team_id, updated_by) values (p_team, auth.uid()) on conflict (team_id) do update set updated_by = auth.uid(), updated_at = now();
end; $$;
create function public.forms_set(p_team uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform forms_row(p_team);
  if p_on is true and not coalesce((select paths_on from team_tracker_settings where team_id = p_team), false) then raise exception 'Turn on their portals first' using errcode = 'P0001'; end if;
  update form_teams set is_on = p_on is true where team_id = p_team; return forms_admin();
end; $$;
create function public.forms_key_new(p_team uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare raw text := 'fdoor_' || encode(extensions.gen_random_bytes(32), 'hex');
begin perform forms_row(p_team); update form_teams set key_hash = door_hash(raw), key_ends = right(raw, 4), key_at = now(), key_by = auth.uid() where team_id = p_team; return jsonb_build_object('key', raw); end; $$;
create function public.forms_key_off(p_team uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin perform forms_row(p_team); update form_teams set key_hash = null, key_ends = null, key_at = null where team_id = p_team; return forms_admin(); end; $$;
create function public.forms_auto(p_team uuid, p_form text, p_on boolean) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform forms_row(p_team);
  if p_form is null or p_form not in ('orientation', 'state_proof') then raise exception 'A leader always checks that one' using errcode = 'P0001'; end if;
  if p_on is true and coalesce((select (clean ->> p_form)::int from form_teams where team_id = p_team), 0) < 5 then raise exception 'It needs 5 clean ones in a row first' using errcode = 'P0001'; end if;
  update form_teams set auto = case when p_on is true then auto || jsonb_build_object(p_form, true) else auto - p_form end where team_id = p_team; return forms_admin();
end; $$;
create function public.forms_hook_set(p_team uuid, p_url text, p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare u text := nullif(btrim(coalesce(p_url, '')), ''); k text := nullif(regexp_replace(btrim(coalesce(p_key, '')), '^(authorization:\s*)?bearer\s+', '', 'i'), '');
begin
  perform forms_row(p_team);
  if u is not null and u !~ '^https://([a-z0-9-]+\.)*(grok\.com|x\.ai|cursor\.sh|cursor\.com)/[^\s"<>]+$' or char_length(u) > 500 then raise exception 'That isn’t a Grok webhook address. Copy “POST to” from the routine' using errcode = 'P0001'; end if;
  if (u is null) <> (k is null) or k !~ '^[!-~]+$' or char_length(k) not between 8 and 512 then raise exception 'Paste both the address and the key' using errcode = 'P0001'; end if;
  update form_teams set hook_url = u, hook_key = k where team_id = p_team; return forms_admin();
end; $$;

-- 8. When two rows become one, or somebody leaves --------------------------------------------------------------------------
create function public.forms_move(p_from uuid, p_to uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from form_jobs a using form_jobs b where a.person_id = p_from and b.person_id = p_to and a.form = b.form and a.practice = b.practice and (b.status = 'sent' or b.unsure or not (a.status = 'sent' or a.unsure));
  delete from form_jobs a using form_jobs b where a.person_id = p_to and b.person_id = p_from and a.form = b.form and a.practice = b.practice;
  update form_jobs set person_id = p_to where person_id = p_from;
  -- a yes only comes along when the other row never answered; a no on either one wins
  update form_oks a set off_at = coalesce(a.off_at, b.off_at) from form_oks b where a.person_id = p_to and b.person_id = p_from and a.form = b.form;
  update form_oks a set person_id = p_to where person_id = p_from and not exists (select 1 from form_oks b where b.person_id = p_to and b.form = a.form);
  update form_facts a set person_id = p_to where person_id = p_from and not exists (select 1 from form_facts b where b.person_id = p_to and b.key = a.key);
  delete from form_oks where person_id = p_from; delete from form_facts where person_id = p_from;
end; $$;
create function public.forms_forget(p_person uuid) returns void language sql security definer set search_path = public as $$
  delete from form_jobs where person_id = p_person; delete from form_oks where person_id = p_person; delete from form_facts where person_id = p_person; $$;

-- 9. The pages that were there already ------------------------------------------------------------------------------------
do $do$
declare d text; i int; nl text;
  c constant text[] := array[
    'public.recruit_change(uuid, jsonb, text, text)', 'and (c ? ''agree'' or', 'and (c ? ''agree'' or c ? ''forms'' or',
    'public.recruit_change(uuid, jsonb, text, text)', '  -- the rest is My Path''s own engine, one thing at a time', E'  if c ? ''forms'' then perform forms_say(p.id, c -> ''forms'', c ->> ''words''); end if;   -- P1239\n\n  -- the rest is My Path''s own engine, one thing at a time',
    'public.recruit_view(uuid, boolean)', '''pace'', w.pace,', '''pace'', w.pace, ''forms'', forms_mine(p.id),',
    'public.team_tracker()', 'case when s.paths_on then jsonb_build_object(''paths'', team_paths_json(tid)) else ''{}''::jsonb end;', 'case when s.paths_on then jsonb_build_object(''paths'', team_paths_json(tid)) else ''{}''::jsonb end || case when forms_on(tid) then jsonb_build_object(''forms'', forms_json(tid)) else ''{}''::jsonb end;',
    'public.team_people_merge(uuid, uuid, boolean)', 'update team_path_files set person_id = k.id where person_id = d.id;', 'update team_path_files set person_id = k.id where person_id = d.id; perform forms_move(d.id, k.id); /* form_oks form_facts form_jobs */',
    'public.account_part(uuid, profiles)', 'update team_path_files set person_id = y where person_id = p.id;', 'update team_path_files set person_id = y where person_id = p.id; perform forms_move(p.id, y);',
    'public.recruit_delete(uuid)', 'delete from team_path_files where person_id = p.id;', 'delete from team_path_files where person_id = p.id; perform forms_forget(p.id);',
    'public.recruit_delete_other(uuid)', 'delete from team_path_files where person_id = pid and g -> ''files'' ? id::text;', 'delete from team_path_files where person_id = pid and g -> ''files'' ? id::text; delete from form_oks where person_id = pid;',
    'public.account_clear_person(', 'delete from team_path_files where person_id = p.id;', 'delete from team_path_files where person_id = p.id; perform forms_forget(p.id);',
    'public.my_notification_list()', 'and (t.type <> ''team_news'' or team_news_team() is not null)', 'and (t.type <> ''team_news'' or team_news_team() is not null) and (t.type <> ''form_check'' or exists (select 1 from lead where forms_on(id)))'];
  o oid;
begin
  for i in 1 .. array_length(c, 1) by 3 loop
    o := case when right(c[i], 1) = '(' then (select oid from pg_proc where pronamespace = 'public'::regnamespace and proname = split_part(split_part(c[i], '.', 2), '(', 1)) else c[i]::regprocedure end;
    d := pg_get_functiondef(o); nl := case when position(E'\r\n' in d) > 0 then E'\r\n' else E'\n' end;
    if (length(d) - length(replace(d, replace(c[i + 1], E'\n', nl), ''))) / greatest(length(replace(c[i + 1], E'\n', nl)), 1) <> 1 then raise exception 'P1239: % isn''t what it was: %', c[i], left(c[i + 1], 60); end if;
    execute replace(d, replace(c[i + 1], E'\n', nl), replace(c[i + 2], E'\n', nl));
  end loop;
end $do$;

-- 10. Who may call what ---------------------------------------------------------------------------------------------------
do $$ declare f record; begin
  for f in select p.oid::regprocedure::text sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'forms\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to %s', f.sig, case when f.proname in ('forms_do', 'forms_pic', 'forms_wake_team', 'forms_admin', 'forms_set', 'forms_key_new', 'forms_key_off', 'forms_auto', 'forms_hook_set') then 'authenticated, service_role' else 'service_role' end);
  end loop;
end $$;
