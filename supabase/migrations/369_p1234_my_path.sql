-- P1234 (Brayden, Dec 22) — My Path: the recruit's own page, opened from a private link. No login.
--   * team_path: one row per person on the Tracker who was sent their page. The link, their info (once), their chapters, what they
--     ticked that the Tracker doesn't know, and which emails went out. team_people stays the one record of where they are:
--     what the recruit says is written there too, under their own name, so the Tracker, the bell and Activity all follow.
--   * The recruit never signs in: my_path_* run only from the recruit-path function (service role), which checks the link.
--     They return that person's own steps and, for the board, first name + last initial + chapter of the others. Nothing else.
--   * Team Leaders: team_path_* check team_tracker_scope(). Info shows only after the recruit agreed.
--   * NEVER stored: Social Security number, birth date, bank details, license photos, passwords. Only the 8 keys in my_path_info().
--   * On per team (team_tracker_settings.paths_on). Only the test team is on after this file. Nobody is emailed by this file.
--   * Nobody is ever removed by it. Quiet for 48 hours tells the leaders; they decide.
alter table public.team_tracker_settings add column if not exists paths_on boolean not null default false;

create table public.team_path (
  person_id  uuid primary key references public.team_people(id) on delete cascade,
  team_id    uuid not null references public.agent_teams(id) on delete cascade,
  token      text not null unique check (token ~ '^[0-9a-f]{64}$'),
  stop_code  uuid not null unique default gen_random_uuid(),      -- "stop reminders" from an email: can only stop reminders
  email      text not null check (char_length(email) between 3 and 254 and email like '%_@_%.__%'),
  made_by    uuid references public.profiles(id) on delete set null,
  made_at    timestamptz not null default now(),
  sent_at    timestamptz, opened_at timestamptz,
  expires_at timestamptz not null default now() + interval '180 days',   -- 180 days after it was made or last opened
  tz         text not null default 'America/Chicago', tz_known boolean not null default false,
  reminders  boolean not null default true,
  info       jsonb, agreed_at timestamptz, agreed_words text,
  done       jsonb not null default '{}'::jsonb,                    -- the steps the Tracker doesn't have: { key: { at } }
  course     jsonb,                                                 -- { src: 'self', at, list: [{ n, start, end }] }
  days       date[] not null default '{}',                          -- days they did something here (the streak)
  said       jsonb,                                                 -- { result, at }: their word on the test, until a leader confirms
  mails      jsonb not null default '{}'::jsonb, mail_at timestamptz -- { mail: when }, and the last one of any kind
);
create index team_path_team on public.team_path (team_id);
create table public.team_path_files (
  id        uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.team_people(id) on delete cascade,
  kind      text not null check (kind in ('Certificate', 'Test confirmation', 'License receipt', 'AML certificate', 'E&O certificate', 'NIPR receipt', 'Academy certificate')),
  name      text not null check (char_length(name) between 1 and 160),
  path      text not null unique,
  ready     boolean not null default false,
  at        timestamptz not null default now()
);
create index team_path_files_person on public.team_path_files (person_id, at desc);
alter table public.team_path enable row level security;
alter table public.team_path_files enable row level security;
revoke all on public.team_path, public.team_path_files from public, anon, authenticated;

-- Private, no policies: files go in and out only through signed links the recruit-path function makes.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recruit-files', 'recruit-files', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'])
on conflict (id) do nothing;

-- ── small helpers ────────────────────────────────────────────────────────────────────────────────────────────────────
create function public.my_path_zone(p text) returns text language plpgsql stable set search_path = public as $$
begin
  if p is null or p = '' or char_length(p) > 64 then return null; end if;
  perform now() at time zone p; return p;
exception when others then return null; end; $$;

-- The one form. Any other key is refused, so nothing private can be kept by mistake.
create function public.my_path_info(p jsonb) returns jsonb language plpgsql immutable set search_path = public as $$
declare k text; v text; r jsonb := '{}';
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Fill in your info' using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('first', 'last', 'email', 'phone', 'street', 'city', 'state', 'zip', 'npn', 'past', 'start') then raise exception 'We don''t keep that here' using errcode = 'P0001'; end if;
    v := btrim(regexp_replace(coalesce(p ->> k, ''), '\s+', ' ', 'g'));
    if char_length(v) > 160 then raise exception 'That''s too long' using errcode = 'P0001'; end if;
    if v ~ '(^|[^0-9])[0-9]{3}-[0-9]{2}-[0-9]{4}([^0-9]|$)' then raise exception 'Don''t put your Social Security number here' using errcode = 'P0001'; end if;
    r := r || jsonb_build_object(k, v);
  end loop;
  if coalesce(r ->> 'first', '') = '' or coalesce(r ->> 'last', '') = '' then raise exception 'Add your first and last name' using errcode = 'P0001'; end if;
  if coalesce(r ->> 'email', '') not like '%_@_%.__%' then raise exception 'Check your email' using errcode = 'P0001'; end if;
  if sms_e164(r ->> 'phone') is null then raise exception 'That phone number needs 10 digits' using errcode = 'P0001'; end if;
  if coalesce(r ->> 'state', '') = '' then raise exception 'Pick your state' using errcode = 'P0001'; end if;
  if coalesce(r ->> 'zip', '') <> '' and r ->> 'zip' !~ '^[0-9]{5}(-[0-9]{4})?$' then raise exception 'A ZIP code is 5 digits' using errcode = 'P0001'; end if;
  if coalesce(r ->> 'npn', '') <> '' and r ->> 'npn' !~ '^[0-9]{5,10}$' then raise exception 'An NPN is 5 to 10 digits' using errcode = 'P0001'; end if;
  return r;
end; $$;

-- Days in a row, ending today or yesterday.
create function public.my_path_streak(p_days date[], p_today date) returns int language sql immutable set search_path = public as $$
  with d as (select distinct x from unnest(p_days) x where x <= p_today), r as (select x, x + (row_number() over (order by x desc))::int g from d)
  select coalesce((select count(*)::int from r where g = (select g from r order by x desc limit 1) and (select max(x) from d) >= p_today - 1), 0)
$$;

-- "Says they passed" until a leader confirms it on the Tracker or the NPN is in.
create function public.team_path_said(p_said jsonb, p team_people) returns text language sql stable set search_path = public as $$
  select case when p_said ->> 'result' = 'passed' and p.npn is null and not p.done ? 'npn_issued'
                and not (p.confirmed_at > (p_said ->> 'at')::timestamptz and coalesce(p.confirmed_by, '') not like '%(their page)') then 'passed' end
$$;

create function public.team_path_shut(p team_people) returns boolean language sql stable security definer set search_path = public as $$
  select p.out is not null
      or exists (select 1 from team_applications a where a.id = p.application_id and a.stage = 'not_fit' and p.agent_id is null)
      or (p.agent_id is not null and not exists (select 1 from agent_team_members m where m.agent_id = p.agent_id and m.team_id = p.team_id))
$$;

-- The row behind a link, or the same answer for every link that isn't good: wrong, replaced, too old, team switched off.
create function public.my_path_row(p_token text) returns team_path language plpgsql stable security definer set search_path = public as $$
declare w team_path;
begin
  select x.* into w from team_path x join team_tracker_settings s on s.team_id = x.team_id and s.paths_on where x.token = p_token and x.expires_at > now();
  if w.person_id is null then raise exception 'This link doesn''t work anymore. Ask your leader for a new one.' using errcode = 'P0001', hint = 'bad_link'; end if;
  return w;
end; $$;

-- ── what the page shows ─────────────────────────────────────────────────────────────────────────────────────────────
create function public.my_path_me(p_person uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare w team_path; p team_people; a team_applications; t agent_teams; lead text;
begin
  select * into w from team_path where person_id = p_person;
  select * into p from team_people where id = p_person;
  select * into t from agent_teams where id = p.team_id;
  select * into a from team_applications where id = p.application_id;
  if team_path_shut(p) then return jsonb_build_object('out', true, 'team', t.name); end if;
  select split_part(btrim(full_name), ' ', 1) into lead from profiles where id = coalesce(p.handler, w.made_by, t.leader_id);
  return jsonb_build_object('id', 'me', 'name', p.name, 'team', t.name, 'leader', coalesce(lead, 'Your leader'), 'st', a.state, 'step', p.step,
    'path', coalesce(a.path, case when p.npn is not null and not p.dates ? 'course_start' then 'licensed' end),
    'past_carriers', coalesce(w.info ->> 'past', '') <> '', 'npn', p.npn, 'states', to_jsonb(p.states),
    'dates', (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(p.dates) d(k, v)
               where k in ('course_start', 'exam_at', 'exam_result', 'exam_result_at', 'retake_at', 'said_result', 'license_at', 'fingerprints_at', 'orientation_at', 'signoff_session_at')),
    'done', (select coalesce(jsonb_object_agg(k, true), '{}'::jsonb) from (select jsonb_object_keys(p.done) k union select jsonb_object_keys(w.done)) d),
    'course', w.course, 'info', w.info, 'agreed_at', w.agreed_at, 'reminders', w.reminders,
    'streak', my_path_streak(w.days, (now() at time zone w.tz)::date),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.name, 'at', f.at) order by f.at desc) from team_path_files f where f.person_id = p.id and f.ready), '[]'::jsonb));
end; $$;

create function public.my_path_view(p_token text, p_tz text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path := my_path_row(p_token); z text := my_path_zone(p_tz); me jsonb; s team_tracker_settings;
begin
  me := my_path_me(w.person_id);
  if me ? 'out' then return jsonb_build_object('me', me); end if;
  update team_path set opened_at = coalesce(opened_at, now()), expires_at = now() + interval '180 days', tz = coalesce(z, tz), tz_known = tz_known or z is not null where person_id = w.person_id;
  select * into s from team_tracker_settings where team_id = w.team_id;
  return jsonb_build_object('me', me, 'rules', jsonb_build_object('path', coalesce(s.rules -> 'path', '{}'::jsonb), 'states', coalesce(s.rules -> 'states_now', '10'::jsonb)),
    -- the board: first name, last initial, chapters. Nothing says who is slow or stuck.
    'group', coalesce((select jsonb_agg(jsonb_build_object('id', 'r' || n, 'name', nm, 'done', dn)) from (
        select row_number() over (order by p.id) n, split_part(btrim(p.name), ' ', 1) || case when btrim(p.name) like '% %' then ' ' || left(regexp_replace(btrim(p.name), '^.* ', ''), 1) || '.' else '' end nm,
               (select count(*) from jsonb_array_elements(x.course -> 'list') c where c ->> 'end' is not null) dn
          from team_path x join team_people p on p.id = x.person_id
         where x.team_id = w.team_id and x.person_id <> w.person_id and x.course is not null and p.step = 'studying' and p.dates ->> 'exam_result' is null and not team_path_shut(p) limit 100) g), '[]'::jsonb));
end; $$;

-- ── what they can save ──────────────────────────────────────────────────────────────────────────────────────────────
-- One change: { info, agree } | { chapters: 0-12 } | { recording, on } | { done, date? } | { result } | { stuck } | { reminders }.
create function public.my_path_save(p_token text, p_change jsonb, p_tz text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare c jsonb := p_change; w team_path := my_path_row(p_token); p team_people; who text; page text; today text; k text; v text; n int; i int; go text; dk text; lbl text;
        stamp jsonb; retake boolean; app uuid; old jsonb; lst jsonb := '[]'; e jsonb; at_ timestamp;
        -- the Tracker's own items a recruit may tick, with their date: [words, date key]
        item jsonb := '{"course_start":["Start the course","course_start"],"exam_booked":["Book the exam","exam_at"],"fingerprints_booked":["Book fingerprints","fingerprints_at"],
          "license":["Buy the state license","license_at"],"fingerprints_done":["Get fingerprints done"],"academy_exam":["Pass the Academy exam, 80%+"],"expectations":["Sign Expectations"],
          "crm":["Set up CRM + Dialpad"],"state_proof":["Upload state proof"],"orientation":["Register for orientation","orientation_at"],"sign_off":["Signed up for the Eterna sign off","signoff_session_at"]}';
        own jsonb := '{"course_exam":"Passed the course exam","eo":"Has E&O insurance","aml":"Finished AML training","groups":"Joined Discord and WhatsApp","contracts":"Signed their carrier contracts",
          "old_contracts":"Ended their old contracts","states":"Bought their states","no_fingerprints":"Their state doesn''t need fingerprints"}';
begin
  if jsonb_typeof(c) is distinct from 'object' then raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  select * into p from team_people where id = w.person_id for update;
  select * into w from team_path where person_id = p.id for update;
  if team_path_shut(p) then raise exception 'This page is closed' using errcode = 'P0001', hint = 'out'; end if;
  w.tz := coalesce(my_path_zone(p_tz), w.tz);
  today := to_char(now() at time zone w.tz, 'YYYY-MM-DD');
  who := split_part(btrim(p.name), ' ', 1); page := who || ' (their page)'; stamp := jsonb_build_object('at', now(), 'by', page);
  select a.id into app from team_applications a where a.id = p.application_id and a.stage <> 'not_fit';
  -- a leader confirmed since: it isn't "says" anymore
  if w.said is not null and team_path_said(w.said, p) is null then w.said := null; end if;

  if c ? 'reminders' then
    if jsonb_typeof(c -> 'reminders') <> 'boolean' then raise exception 'On or off' using errcode = 'P0001'; end if;
    update team_path set reminders = (c ->> 'reminders')::boolean where person_id = p.id;
    return my_path_view(p_token, p_tz);   -- a switch, not progress: no streak, nothing on the Tracker
  end if;

  if c ? 'info' then
    if c ->> 'agree' is distinct from 'true' then raise exception 'Tick the box to share your info' using errcode = 'P0001'; end if;
    w.info := my_path_info(c -> 'info'); w.agreed_at := now(); w.agreed_words := left(c ->> 'words', 600);
    w.done := w.done || jsonb_build_object('info', jsonb_build_object('at', now()), 'new_email', jsonb_build_object('at', now()));
    if '' not in (coalesce(w.info ->> 'street', ''), coalesce(w.info ->> 'city', ''), coalesce(w.info ->> 'zip', ''), coalesce(w.info ->> 'start', '')) then w.done := w.done || jsonb_build_object('profile', jsonb_build_object('at', now())); end if;
    p.phone := coalesce(p.phone, sms_e164(w.info ->> 'phone')); p.email := coalesce(p.email, lower(w.info ->> 'email'));
    if coalesce(w.info ->> 'npn', '') <> '' and p.npn is distinct from w.info ->> 'npn' then
      if p.npn is null then
        p.npn := w.info ->> 'npn'; p.done := p.done || jsonb_build_object('npn_issued', stamp); p.dates := p.dates || jsonb_build_object('npn_at', today);
        perform team_people_say(p.id, null, page, 'done', 'NPN issued');
      else perform team_people_say(p.id, null, page, 'note', 'Typed a different NPN: ' || (w.info ->> 'npn')); end if;
    end if;
    perform team_people_say(p.id, null, page, 'note', 'Filled in their info and agreed to share it');

  elsif c ? 'chapters' then
    if jsonb_typeof(c -> 'chapters') <> 'number' or (c ->> 'chapters')::numeric not between 0 and 12 or (c ->> 'chapters')::numeric % 1 <> 0 then raise exception 'Pick a chapter' using errcode = 'P0001'; end if;
    if p.step <> 'studying' then raise exception 'You''re past the course' using errcode = 'P0001'; end if;
    n := (c ->> 'chapters')::int; old := coalesce(w.course -> 'list', '[]'::jsonb);
    for i in 1 .. least(n + 1, 12) loop
      select x into e from jsonb_array_elements(old) x where (x ->> 'n')::int = i;
      lst := lst || jsonb_build_object('n', i, 'start', coalesce(e ->> 'start', today), 'end', case when i <= n then coalesce(e ->> 'end', today) end);
    end loop;
    w.course := jsonb_build_object('src', 'self', 'at', now(), 'list', lst);
    if not p.dates ? 'course_start' then p.dates := p.dates || jsonb_build_object('course_start', today); end if;
    if not p.done ? 'course_start' then p.done := p.done || jsonb_build_object('course_start', stamp); end if;
    p.course_pct := round(n * 100.0 / 12);
    perform team_people_say(p.id, null, page, 'note', case when n = 0 then 'On chapter 1' when n = 12 then 'Finished all 12 chapters' else 'Finished chapter ' || n end);

  -- the six recordings for Eterna's sign off: only which ones are made. The recordings go to Eterna's form, never here.
  elsif c ? 'recording' then
    k := c ->> 'recording';
    if k is null or k not in ('script', 'ssn', 'bank', 'think', 'family', 'paper') or jsonb_typeof(c -> 'on') is distinct from 'boolean' then raise exception 'Pick a recording' using errcode = 'P0001'; end if;
    n := (select count(*) from jsonb_object_keys(w.done) x where x like 'rec\_%');
    w.done := case when (c ->> 'on')::boolean then w.done || jsonb_build_object('rec_' || k, jsonb_build_object('at', now())) else w.done - ('rec_' || k) end;
    if n < 6 and (select count(*) from jsonb_object_keys(w.done) x where x like 'rec\_%') = 6 then perform team_people_say(p.id, null, page, 'note', 'Made all 6 sign off recordings'); end if;

  elsif c ? 'done' then
    k := c ->> 'done';
    if own ? k then
      w.done := w.done || jsonb_build_object(k, jsonb_build_object('at', now()));
      perform team_people_say(p.id, null, page, 'note', own ->> k);
    elsif item ? k then
      retake := k = 'exam_booked' and p.step = 'studying' and coalesce(p.dates ->> 'exam_result', '') in ('failed', 'no_show');
      dk := case when retake then 'retake_at' else item -> k ->> 1 end;
      if k in ('exam_booked', 'fingerprints_booked', 'orientation', 'sign_off') and c ->> 'date' is null then raise exception 'Pick a day and time' using errcode = 'P0001'; end if;
      if k = 'exam_booked' and team_step_no(p.step) > team_step_no('exam') then raise exception 'You already passed' using errcode = 'P0001'; end if;
      if dk is not null then
        v := team_tracker_day(coalesce(c ->> 'date', today), true);
        if c ->> 'date' is not null and (left(v, 10) < today or left(v, 10)::date > today::date + 365) then raise exception 'Pick a day from today on' using errcode = 'P0001'; end if;
        p.dates := p.dates || jsonb_build_object(dk, v);
      end if;
      if k = 'exam_booked' then p.dates := p.dates - 'said_result'; end if;
      if not retake then p.done := p.done || jsonb_build_object(k, stamp); end if;
      if k = 'fingerprints_done' then p.dates := p.dates || jsonb_build_object('fingerprints_done', today); end if;
      if k = 'course_start' and w.course is null then
        w.course := jsonb_build_object('src', 'self', 'at', now(), 'list', jsonb_build_array(jsonb_build_object('n', 1, 'start', today, 'end', null)));
      end if;
      lbl := case when retake then 'Retake booked' else item -> k ->> 0 end;
      perform team_people_say(p.id, null, page, 'done', lbl || case when dk is not null and c ->> 'date' is not null then ': ' || to_char(left(v, 10)::date, 'Dy Mon FMDD') else '' end);
      if k = 'exam_booked' and not retake and p.step = 'studying' then go := 'exam'; end if;
    else raise exception 'Your leader marks that one' using errcode = 'P0001'; end if;

  elsif c ? 'result' then
    v := c ->> 'result';
    if v is null or v not in ('passed', 'failed', 'no_show') then raise exception 'Pick how the test went' using errcode = 'P0001'; end if;
    lbl := case when p.step = 'exam' then p.dates ->> 'exam_at' when p.step = 'studying' then p.dates ->> 'retake_at' end;
    if lbl is null then raise exception 'Add your test date first' using errcode = 'P0001'; end if;
    at_ := case when lbl like '%T%' then lbl::timestamp else lbl::date::timestamp end;
    if at_ > now() at time zone w.tz then raise exception 'Your test hasn''t started yet' using errcode = 'P0001'; end if;
    p.dates := p.dates || jsonb_build_object('exam_result', v, 'exam_result_at', today, 'said_result', true);
    w.said := jsonb_build_object('result', v, 'at', now());
    if v = 'passed' then p.done := p.done || jsonb_build_object('exam_passed', stamp); go := 'passed';
      perform team_people_say(p.id, null, page, 'note', 'Says they passed the exam');
    else
      p.done := p.done - 'exam_booked'; p.dates := p.dates - 'retake_at'; go := 'studying';
      perform team_people_say(p.id, null, page, 'step', case v when 'failed' then 'Failed the exam' else 'Missed the exam' end);
    end if;

  elsif c ? 'stuck' then
    v := nullif(btrim(left(coalesce(c ->> 'stuck', ''), 460)), '');
    if v is null then raise exception 'Tell us what''s in the way' using errcode = 'P0001'; end if;
    p.blocker := stamp || jsonb_build_object('note', left(v, 120));
    perform team_people_say(p.id, null, page, 'note', 'I''m stuck: ' || v);

  else raise exception 'Nothing to change' using errcode = 'P0001'; end if;

  if go is not null and go <> p.step then
    if app is not null then perform team_people_app_stage(app, go, page);
    else perform team_people_say(p.id, null, page, 'step', team_step_word(p.step) || ' → ' || team_step_word(go)); end if;
    p.step := go; p.step_at := now(); p.step_dates := p.step_dates || jsonb_build_object(go, now());
  end if;
  if not today::date = any(w.days) then w.days := (w.days || today::date)[greatest(1, cardinality(w.days) - 58):]; end if;
  update team_people set step = p.step, step_at = p.step_at, step_dates = p.step_dates, dates = p.dates, done = p.done, course_pct = p.course_pct, blocker = p.blocker,
         phone = p.phone, email = p.email, npn = p.npn, confirmed_at = now(), confirmed_by = page, updated_at = now() where id = p.id;
  update team_path set info = w.info, agreed_at = w.agreed_at, agreed_words = w.agreed_words, done = w.done, course = w.course, days = w.days, said = w.said where person_id = p.id;
  return my_path_view(p_token, p_tz);
end; $$;

-- ── files: a row first, then the upload, then it counts ─────────────────────────────────────────────────────────────
create function public.my_path_file_new(p_token text, p_kind text, p_name text, p_ext text) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path := my_path_row(p_token); p team_people; f team_path_files; fid uuid := gen_random_uuid();
begin
  select * into p from team_people where id = w.person_id;
  if team_path_shut(p) then raise exception 'This page is closed' using errcode = 'P0001', hint = 'out'; end if;
  if p_ext is null or p_ext not in ('pdf', 'jpg', 'png', 'heic', 'webp') then raise exception 'Use a photo or a PDF' using errcode = 'P0001'; end if;
  delete from team_path_files where person_id = p.id and not ready and at < now() - interval '1 day';
  if (select count(*) from team_path_files where person_id = p.id) >= 40 then raise exception 'That''s a lot of files. Ask your leader.' using errcode = 'P0001'; end if;
  insert into team_path_files (id, person_id, kind, name, path) values (fid, p.id, p_kind, coalesce(nullif(btrim(left(p_name, 160)), ''), p_kind), p.team_id || '/' || p.id || '/' || fid || '.' || p_ext) returning * into f;
  return jsonb_build_object('id', f.id, 'path', f.path);
exception when check_violation then raise exception 'Pick what the file is' using errcode = 'P0001';
end; $$;
create function public.my_path_file_done(p_token text, p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path := my_path_row(p_token); f team_path_files;
begin
  select * into f from team_path_files where id = p_id and person_id = w.person_id for update;
  if f.id is null or not exists (select 1 from storage.objects o where o.bucket_id = 'recruit-files' and o.name = f.path) then raise exception 'That file didn''t upload. Try again.' using errcode = 'P0001'; end if;
  if not f.ready then
    update team_path_files set ready = true, at = now() where id = f.id;
    perform team_people_say(w.person_id, null, (select split_part(btrim(name), ' ', 1) from team_people where id = w.person_id) || ' (their page)', 'note', 'Added a file: ' || f.kind);
  end if;
  return my_path_view(p_token);
end; $$;
create function public.my_path_file(p_token text, p_id uuid) returns text language plpgsql stable security definer set search_path = public as $$
declare w team_path := my_path_row(p_token); r text; p team_people;
begin
  select * into p from team_people where id = w.person_id;
  if not team_path_shut(p) then select path into r from team_path_files where id = p_id and person_id = w.person_id and ready; end if;
  if r is null then raise exception 'That file isn''t here' using errcode = 'P0001'; end if;
  return r;
end; $$;

-- "Stop reminders" straight from an email. Nothing else can be done with this code.
create function public.my_path_stop(p_code uuid) returns boolean language sql security definer set search_path = public as $$
  with x as (update team_path set reminders = false where stop_code = p_code returning 1) select exists (select 1 from x)
$$;

-- ── Team Leaders ────────────────────────────────────────────────────────────────────────────────────────────────────
create function public.team_path_make(p_id uuid, p_email text default null, p_replace boolean default false) returns jsonb language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); p team_people; w team_path; em text := lower(nullif(btrim(coalesce(p_email, '')), '')); who text;
begin
  if not coalesce((select paths_on from team_tracker_settings where team_id = tid), false) then raise exception 'Their page isn''t on for this team yet' using errcode = 'P0001'; end if;
  select * into p from team_people where id = p_id and team_id = tid for update;
  if p.id is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  if team_path_shut(p) then raise exception '% isn''t on the team now', split_part(p.name, ' ', 1) using errcode = 'P0001'; end if;
  select * into w from team_path where person_id = p.id for update;
  em := coalesce(em, w.email, lower(p.email));
  if em is null or em not like '%_@_%.__%' or char_length(em) > 254 then raise exception 'Add their email first' using errcode = 'P0001', hint = 'email'; end if;
  -- another address: the old link may be in a stranger's inbox, so it stops working
  if w.person_id is null then
    insert into team_path (person_id, team_id, token, email, made_by) values (p.id, tid, encode(extensions.gen_random_bytes(32), 'hex'), em, auth.uid()) returning * into w;
  elsif p_replace or w.email <> em or w.expires_at <= now() then
    update team_path set token = encode(extensions.gen_random_bytes(32), 'hex'), stop_code = gen_random_uuid(), email = em, made_by = auth.uid(), made_at = now(), sent_at = null, opened_at = null,
           expires_at = now() + interval '180 days' where person_id = p.id returning * into w;
  end if;
  select full_name into who from profiles where id = auth.uid();
  perform team_people_say(p.id, auth.uid(), who, 'step', case when p_replace then 'Replaced their page link' else 'Sent their page' end);
  return jsonb_build_object('person_id', p.id, 'token', w.token, 'stop', w.stop_code, 'email', w.email, 'me', my_path_me(p.id));
end; $$;
create function public.team_path_file(p_id uuid) returns text language plpgsql stable security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); r text;
begin
  select f.path into r from team_path_files f join team_people p on p.id = f.person_id where f.id = p_id and f.ready and p.team_id = tid;
  if r is null then raise exception 'That file isn''t here' using errcode = 'P0001'; end if;
  return r;
end; $$;
create function public.team_path_sent(p_person uuid) returns void language sql security definer set search_path = public as $$
  update team_path set sent_at = now(), mail_at = now(), mails = mails || jsonb_build_object('page', now()) where person_id = p_person
$$;

-- What a leader sees of each page. Info only once they agreed to share it.
create function public.team_paths_json(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(w.person_id, jsonb_build_object('course', w.course, 'said', team_path_said(w.said, p), 'agreed_at', w.agreed_at, 'info', case when w.agreed_at is not null then w.info end,
      'path_link', jsonb_build_object('sent_at', coalesce(w.sent_at, w.made_at), 'opened_at', w.opened_at, 'email', w.email, 'token', case when w.expires_at > now() then w.token end, 'reminders', w.reminders),
      'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'at', f.at) order by f.at desc) from team_path_files f where f.person_id = w.person_id and f.ready), '[]'::jsonb))), '{}'::jsonb)
    from team_path w join team_people p on p.id = w.person_id where w.team_id = p_team
$$;
create or replace function public.team_tracker() returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); s team_tracker_settings;
begin
  perform team_people_sync(tid);
  select * into s from team_tracker_settings where team_id = tid;
  return jsonb_build_object('me', auth.uid(), 'admin', is_admin(), 'rules', coalesce(s.rules, '{}'::jsonb), 'imports', coalesce(s.imports, '{}'::jsonb),
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name) from profiles p where p.id in (select team_leaders(tid))), '[]'::jsonb),
    'people', team_people_json(tid)) || case when s.paths_on then jsonb_build_object('paths', team_paths_json(tid)) else '{}'::jsonb end;
end; $$;

-- The page's own limits, kept under rules.path. The Tracker's settings sheet saves them.
create function public.team_path_rules(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); k text; v jsonb; r jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Nothing to save' using errcode = 'P0001'; end if;
  insert into team_tracker_settings (team_id) values (tid) on conflict do nothing;
  select coalesce(rules -> 'path', '{}'::jsonb) into r from team_tracker_settings where team_id = tid for update;
  for k, v in select * from jsonb_each(p) loop
    if k in ('course_days', 'chapter_watch', 'chapter_off', 'behind_by', 'quiz_low', 'slow_times', 'quiet_nudge', 'quiet_leader') then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 1 and 999 or (v #>> '{}')::numeric % 1 <> 0 then raise exception 'Use whole numbers' using errcode = 'P0001'; end if;
    elsif k = 'course_link' then
      if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 300 or (v #>> '{}' <> '' and v #>> '{}' !~ '^https://[^\s"<>]+$') then raise exception 'The course link starts with https://' using errcode = 'P0001'; end if;
    else continue; end if;
    r := r || jsonb_build_object(k, v);
  end loop;
  if coalesce((r ->> 'chapter_off')::int, 3) <= coalesce((r ->> 'chapter_watch')::int, 2) then raise exception 'Off Track has to be more days than Watch' using errcode = 'P0001'; end if;
  if coalesce((r ->> 'quiet_leader')::int, 48) <= coalesce((r ->> 'quiet_nudge')::int, 24) then raise exception 'Telling the leader comes after the nudge' using errcode = 'P0001'; end if;
  update team_tracker_settings set rules = rules || jsonb_build_object('path', r), updated_at = now(), updated_by = auth.uid() where team_id = tid;
  return jsonb_build_object('ok', true);
end; $$;

-- ── emails and the quiet ones ───────────────────────────────────────────────────────────────────────────────────────
-- Everyone who might be due one, for lib/pathMails1234.js to decide. 9 AM to 8 PM on their clock, one a day at most. Until they open
-- the page we don't know their clock: 11 AM to 7 PM Central is inside 9 to 8 from Eastern to Pacific.
create function public.my_path_mail_list(p_now timestamptz default now()) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('person_id', w.person_id, 'token', w.token, 'stop', w.stop_code, 'email', w.email, 'tz', w.tz, 'mails', w.mails, 'mail_at', w.mail_at,
           'rules', s.rules, 'me', my_path_me(w.person_id))), '[]'::jsonb)
    from team_path w join team_tracker_settings s on s.team_id = w.team_id and s.paths_on join team_people p on p.id = w.person_id
   where w.reminders and w.sent_at is not null and w.expires_at > p_now and not team_path_shut(p) and p.step not in ('applied', 'call', 'selling')
     and case when w.tz_known then extract(hour from p_now at time zone w.tz) between 9 and 19 else extract(hour from p_now at time zone 'America/Chicago') between 11 and 18 end
     and (w.mail_at is null or (w.mail_at at time zone w.tz)::date < (p_now at time zone w.tz)::date)
$$;
-- Taken before it is sent, so two runs can never send two. Not sent after all: given back.
create function public.my_path_mail_take(p_person uuid, p_mail text) returns boolean language sql security definer set search_path = public as $$
  with x as (update team_path set mails = mails || jsonb_build_object(p_mail, now()), mail_at = now()
              where person_id = p_person and reminders and (mail_at is null or (mail_at at time zone tz)::date < (now() at time zone tz)::date) returning 1) select exists (select 1 from x)
$$;
create function public.my_path_mail_back(p_person uuid, p_mail text) returns void language sql security definer set search_path = public as $$
  update team_path set mails = mails - p_mail, mail_at = null where person_id = p_person
$$;

-- Quiet too long while studying: every leader is told once. Nobody is removed; a person decides.
create function public.my_path_quiet(p_now timestamptz default now()) returns int language plpgsql security definer set search_path = public as $$
declare x record; l uuid; n int := 0; first_ text;
begin
  for x in select w.*, p.name, coalesce((s.rules -> 'path' ->> 'quiet_leader')::int, 48) hrs, coalesce((w.course ->> 'at')::timestamptz, w.opened_at) last_
             from team_path w join team_tracker_settings s on s.team_id = w.team_id and s.paths_on join team_people p on p.id = w.person_id
            where p.step = 'studying' and p.dates ->> 'exam_result' is null and p.dates ? 'course_start' and not team_path_shut(p) and tracker_notes_on(w.team_id)
              and extract(hour from p_now at time zone 'America/Chicago') between 9 and 19 loop
    if x.last_ is null or x.last_ > p_now - make_interval(hours => x.hrs) then continue; end if;
    first_ := split_part(btrim(x.name), ' ', 1);
    for l in select team_leaders(x.team_id) loop
      if notify(l, 'tracker_stuck', first_ || ' has gone quiet', 'No check-in for ' || greatest(1, floor(extract(epoch from p_now - x.last_) / 86400))::int || case when p_now - x.last_ < interval '2 days' then ' day' else ' days' end || '. You decide what happens next.',
                '/agent/team?tab=tracker&person=' || x.person_id, false, 'path_quiet:' || x.person_id || ':' || extract(epoch from x.last_)::bigint, jsonb_build_object('team_id', x.team_id, 'person_id', x.person_id)) is not null then n := n + 1; end if;
    end loop;
  end loop;
  return n;
end; $$;

-- P1233's hook: these people have a page they opened, so "how did the test go?" is theirs to answer until the next morning.
create function public.my_path_first(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(w.person_id), '[]'::jsonb) from team_path w join team_tracker_settings s on s.team_id = w.team_id and s.paths_on
   where w.team_id = p_team and w.opened_at is not null and w.reminders and w.expires_at > now()
$$;

create function public.my_path_kick() returns void language plpgsql security definer set search_path = public as $$
begin
  perform my_path_quiet();
  if my_path_mail_list() <> '[]'::jsonb then perform fulfillment_cron_post('recruit-path', jsonb_build_object('action', 'sweep')); end if;
end; $$;

-- ── two records of one person joined: their page comes along (team_people_merge, migration 355) ─────────────────────
do $do$
declare d text := pg_get_functiondef('public.team_people_merge(uuid, uuid)'::regprocedure); was text := '  delete from team_people where id = d.id;';
begin
  if position('team_path' in d) > 0 then return; end if;
  if position(was in d) = 0 then raise exception 'P1234: team_people_merge changed since this was written'; end if;
  execute replace(d, was, '  update team_path set person_id = k.id where person_id = d.id and not exists (select 1 from team_path x where x.person_id = k.id);
  update team_path_files set person_id = k.id where person_id = d.id;
' || was);
end $do$;

-- ── who may call what ───────────────────────────────────────────────────────────────────────────────────────────────
do $do$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'my\_path\_%' or p.proname like 'team\_path%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;
grant execute on function public.team_path_make(uuid, text, boolean), public.team_path_file(uuid), public.team_path_rules(jsonb) to authenticated;

-- ── the test team first ─────────────────────────────────────────────────────────────────────────────────────────────
insert into public.team_tracker_settings (team_id, paths_on) select public.test_team_id(), true where public.test_team_id() is not null
on conflict (team_id) do update set paths_on = true;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'recruit-path-tick';
    perform cron.schedule('recruit-path-tick', '*/10 * * * *', 'select public.my_path_kick()');
  end if;
exception when others then raise warning 'recruit-path schedule: %', sqlerrm;
end $$;
