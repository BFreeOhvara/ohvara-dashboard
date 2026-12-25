-- Undo for 384 (P1254). Run whole. Put recruit-path and the site back first.
-- Loses only what 384 added: the last-agency answers and who added each file. Files themselves stay.
begin;
CREATE OR REPLACE FUNCTION public.my_path_me(p_person uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$
;
CREATE OR REPLACE FUNCTION public.recruit_view(p_person uuid, p_leader boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare w team_path; p team_people; me jsonb; s team_tracker_settings; l profiles; inf jsonb; mine text[];
begin
  select * into w from team_path where person_id = p_person;
  select * into p from team_people where id = p_person;
  me := my_path_me(p_person);
  if me ? 'out' then return jsonb_build_object('me', me); end if;
  select * into s from team_tracker_settings where team_id = w.team_id;
  select x.* into l from profiles x where x.id = coalesce(p.handler, w.made_by, (select leader_id from agent_teams where id = w.team_id));
  inf := jsonb_build_object('first', split_part(btrim(p.name), ' ', 1), 'last', btrim(substr(btrim(p.name), length(split_part(btrim(p.name), ' ', 1)) + 1)), 'phone', coalesce(p.phone, '')) || coalesce(w.info, '{}'::jsonb);
  if p_leader and w.agreed_at is null then
    mine := array(select k from jsonb_each_text(coalesce(w.info, '{}'::jsonb)) e(k, v) where v <> '' and not w.info_by ? k and k not in ('first', 'last'));
    inf := inf - mine;
  end if;
  return jsonb_build_object(
    'me', me || jsonb_build_object('leader', coalesce(l.full_name, 'Your leader'), 'leader_phone', l.phone, 'info', inf, 'info_by', w.info_by, 'covered', to_jsonb(coalesce(mine, '{}')),
      'hello', w.hello_at is null, 'pace', w.pace,
      'done', (select coalesce(jsonb_object_agg(k, jsonb_build_object('at', v ->> 'at', 'by', case when coalesce(v ->> 'by', '') not like '%(their page)' then v ->> 'by' end)), '{}'::jsonb)
                 from (select k, v from jsonb_each(w.done) a(k, v) union all select k, v from jsonb_each(p.done) b(k, v) where not w.done ? k) d),
      'checkins', coalesce((select jsonb_agg(jsonb_build_object('on', c.on_day, 'said', c.said, 'by', c.by_name) order by c.on_day) from recruit_checkins c where c.person_id = p.id), '[]'::jsonb)),
    'rules', jsonb_build_object('path', coalesce(s.rules -> 'path', '{}'::jsonb), 'plan', coalesce(s.rules -> 'plan', '{}'::jsonb), 'states', coalesce(s.rules -> 'states_now', '10'::jsonb)),
    -- first name, last initial, chapters. Nothing says who is slow or stuck.
    'group', coalesce((select jsonb_agg(jsonb_build_object('id', 'r' || n, 'name', nm, 'done', dn)) from (
        select row_number() over (order by q.id) n, split_part(btrim(q.name), ' ', 1) || case when btrim(q.name) like '% %' then ' ' || left(regexp_replace(btrim(q.name), '^.* ', ''), 1) || '.' else '' end nm,
               (select count(*) from jsonb_array_elements(x.course -> 'list') c where c ->> 'end' is not null) dn
          from team_path x join team_people q on q.id = x.person_id
         where x.team_id = w.team_id and x.person_id <> w.person_id and x.course is not null and q.step = 'studying' and q.dates ->> 'exam_result' is null and not team_path_shut(q) limit 100) g), '[]'::jsonb),
    'news', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'by', n.by_name, 'at', n.at) order by n.at desc)
                        from (select * from team_news where team_id = w.team_id and recruits and deleted_at is null and ended_at is null order by at desc limit 5) n), '[]'::jsonb));
end; $function$
;
CREATE OR REPLACE FUNCTION public.recruit_change(p_person uuid, c jsonb, p_tz text, p_by text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare w team_path; p team_people; page text; stamp jsonb; today text; k text; add_ jsonb; f text;
begin
  if jsonb_typeof(c) is distinct from 'object' or c = '{}'::jsonb then raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  perform set_config('p1246.by', coalesce(p_by, ''), true);
  select * into p from team_people where id = p_person for update;
  select * into w from team_path where person_id = p_person for update;
  if team_path_shut(p) then raise exception 'This page is closed' using errcode = 'P0001', hint = 'out'; end if;
  w.tz := coalesce(my_path_zone(p_tz), w.tz); today := to_char(now() at time zone w.tz, 'YYYY-MM-DD');
  page := coalesce(p_by, split_part(btrim(p.name), ' ', 1) || ' (their page)'); stamp := jsonb_build_object('at', now(), 'by', page);
  if c ? 'done' then c := c || jsonb_build_object('done', case c ->> 'done' when 'academy' then 'academy_exam' when 'dialpad' then 'crm' else c ->> 'done' end); end if;

  if p_by is not null and (c ? 'agree' or c ? 'reminders' or c ? 'hello' or c ->> 'done' in ('expectations', 'contracts', 'old_contracts')) then
    raise exception 'Only % can do that', split_part(btrim(p.name), ' ', 1) using errcode = '42501';
  end if;

  if c ->> 'hello' = 'true' then update team_path set hello_at = coalesce(hello_at, now()) where person_id = p.id; end if;

  if c ? 'info' then
    add_ := recruit_info(c -> 'info');
    w.info := coalesce(w.info, '{}'::jsonb) || add_;
    for f in select jsonb_object_keys(add_) loop
      w.info_by := case when p_by is null or add_ ->> f = '' then w.info_by - f else w.info_by || jsonb_build_object(f, split_part(btrim(p_by), ' ', 1)) end;
    end loop;
    if coalesce(add_ ->> 'npn', '') <> '' and p.npn is distinct from add_ ->> 'npn' then
      if p.npn is null then
        update team_people set npn = add_ ->> 'npn', done = done || jsonb_build_object('npn_issued', stamp), dates = dates || jsonb_build_object('npn_at', today), confirmed_at = now(), confirmed_by = page, updated_at = now() where id = p.id;
        perform team_people_say(p.id, null, page, 'done', 'NPN issued');
      else perform team_people_say(p.id, null, page, 'note', 'Typed a different NPN: ' || (add_ ->> 'npn')); end if;
    end if;
  end if;
  if c ? 'agree' then
    -- the name a leader already typed counts, unless he changed it
    w.info := jsonb_build_object('first', split_part(btrim(p.name), ' ', 1), 'last', btrim(substr(btrim(p.name), length(split_part(btrim(p.name), ' ', 1)) + 1)), 'phone', coalesce(p.phone, '')) || coalesce(w.info, '{}'::jsonb);
    if c ->> 'agree' is distinct from 'true' then raise exception 'Tick the box to share your info' using errcode = 'P0001'; end if;
    foreach k in array array['first', 'last', 'phone', 'email', 'state'] loop
      if coalesce(w.info ->> k, '') = '' then raise exception 'Add your % first', case k when 'first' then 'first name' when 'last' then 'last name' else k end using errcode = 'P0001', hint = k; end if;
    end loop;
    if w.agreed_at is null then perform team_people_say(p.id, null, page, 'note', 'Filled in their info and agreed to share it'); end if;
    w.agreed_at := coalesce(w.agreed_at, now()); w.agreed_words := coalesce(w.agreed_words, left(c ->> 'words', 600));
  end if;
  if c ? 'info' or c ? 'agree' then
    if w.agreed_at is not null and '' not in (coalesce(w.info ->> 'first', ''), coalesce(w.info ->> 'last', ''), coalesce(w.info ->> 'phone', ''), coalesce(w.info ->> 'email', ''), coalesce(w.info ->> 'state', '')) then
      w.done := jsonb_build_object('info', jsonb_build_object('at', now()), 'new_email', jsonb_build_object('at', now())) || w.done;
      update team_people set phone = coalesce(phone, sms_e164(w.info ->> 'phone')), email = coalesce(email, lower(w.info ->> 'email')) where id = p.id;
    end if;
    if '' not in (coalesce(w.info ->> 'street', ''), coalesce(w.info ->> 'city', ''), coalesce(w.info ->> 'zip', '')) then w.done := jsonb_build_object('profile', jsonb_build_object('at', now(), 'by', p_by)) || w.done; end if;
    update team_path set info = w.info, info_by = w.info_by, agreed_at = w.agreed_at, agreed_words = w.agreed_words, done = w.done where person_id = p.id;
  end if;

  if c ? 'said' then
    if c ->> 'said' is null or c ->> 'said' not in ('finished', 'still', 'stuck') then raise exception 'Pick one' using errcode = 'P0001'; end if;
    insert into recruit_checkins (person_id, on_day, said, by_name) values (p.id, today::date, c ->> 'said', p_by)
      on conflict (person_id, on_day) do update set said = excluded.said, by_name = excluded.by_name, at = now();
    update team_path set days = (case when today::date = any(days) then days else days || today::date end)[greatest(1, cardinality(days) - 58):] where person_id = p.id;
  end if;

  -- the rest is My Path's own engine, one thing at a time
  foreach k in array array['reminders', 'chapters', 'recording', 'done', 'result', 'stuck'] loop
    if c ? k and not (k = 'done' and c ->> 'done' = 'npn_issued') then
      perform my_path_save(w.token, jsonb_strip_nulls(jsonb_build_object(k, c -> k, 'on', case when k = 'recording' then c -> 'on' end, 'date', case when k = 'done' then c -> 'date' end)), case when p_by is null then p_tz end);
    end if;
  end loop;
  if p_by is not null then update team_path set opened_at = w.opened_at where person_id = p.id; end if;   -- a leader looking isn't him opening it
end; $function$
;
CREATE OR REPLACE FUNCTION public.team_paths_json(p_team uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_object_agg(p.id, case when p.agent_id = w.user_id then jsonb_build_object('agent_now', true, 'agent_pass', recruit_has_pass(p.id)) else '{}'::jsonb end || jsonb_build_object(
      'st', a.state, 'path', coalesce(a.path, case when p.npn is not null and not p.dates ? 'course_start' then 'licensed' end), 'past_carriers', coalesce(w.info ->> 'past', '') <> '',
      'course', w.course, 'said', team_path_said(w.said, p), 'agreed_at', w.agreed_at, 'info', case when w.agreed_at is not null then w.info end,
      'path_link', case when w.person_id is not null then jsonb_build_object('sent_at', coalesce(w.sent_at, w.made_at), 'mailed', w.sent_at is not null, 'copied', exists (select 1 from recruit_links l where l.person_id = w.person_id and l.how = 'copy'), 'opened_at', w.opened_at, 'email', w.email, 'reminders', w.reminders) end,
      'pace', w.pace, 'own_done', w.done, 'checkins', coalesce((select jsonb_agg(jsonb_build_object('on', c.on_day, 'said', c.said, 'by', c.by_name) order by c.on_day) from recruit_checkins c where c.person_id = w.person_id), '[]'::jsonb),
      'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'at', f.at) order by f.at desc) from team_path_files f where f.person_id = w.person_id and f.ready), '[]'::jsonb))), '{}'::jsonb)
    from team_people p left join team_path w on w.person_id = p.id left join team_applications a on a.id = p.application_id where p.team_id = p_team and (w.person_id is not null or p.agent_id is null)
$function$
;
drop function if exists public.recruit_before(jsonb);
drop function if exists public.recruit_lead_file_new(uuid,text,text,text);
drop function if exists public.recruit_lead_file_done(uuid);
drop function if exists public.recruit_delete_files(uuid);
drop function if exists public.recruit_delete(uuid);
drop function if exists public.recruit_old_contracts(public.team_path);
alter table public.team_path drop column if exists before;
alter table public.team_path_files drop column if exists by_name;
-- not valid: a file already saved as Other stays
alter table public.team_path_files drop constraint team_path_files_kind_check, add constraint team_path_files_kind_check
  check (kind in ('Certificate', 'Test confirmation', 'License receipt', 'AML certificate', 'E&O certificate', 'NIPR receipt', 'Academy certificate')) not valid;
commit;
