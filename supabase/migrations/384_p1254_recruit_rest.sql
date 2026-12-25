-- 384_p1254_recruit_rest.sql — P1254: what the recruit portal was still missing.
--   * Someone who already has a license is asked about their last agency: its name, carriers and writing numbers, the last business with
--     each, and whether they can get a release. Kept in team_path.before. Their leader sees it once they share their info.
--   * A leader can add a file for someone. It says who added it.
--   * A recruit can delete their own account (recruit-path calls recruit_delete after they type DELETE).
--   * Fix: "My info, Your files" added every file as 'Other', a kind the table refused, so nothing ever saved from there.
-- Adds only. Everything sits behind the same switch as the portal (paths_on). A signed-in recruit still has the same five calls.

alter table public.team_path add column if not exists before jsonb;      -- { had, agency, release, carriers: [{ name, number, last }], at, by }
alter table public.team_path_files add column if not exists by_name text; -- a leader added it; empty = they did
alter table public.team_path_files drop constraint team_path_files_kind_check, add constraint team_path_files_kind_check
  check (kind in ('Certificate', 'Test confirmation', 'License receipt', 'AML certificate', 'E&O certificate', 'NIPR receipt', 'Academy certificate', 'Other'));

-- ── the last agency ─────────────────────────────────────────────────────────────────────────────────────────────────
-- Only these keys, cleaned. "No" keeps nothing else.
create function public.recruit_before(p jsonb) returns jsonb language plpgsql stable set search_path = public as $$
declare a text; rel text; x jsonb; nm text; num text; lst text; list jsonb := '[]';
begin
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p -> 'had') is distinct from 'boolean' then raise exception 'Were you with another agency?' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('had', 'agency', 'release', 'carriers')) then raise exception 'We don''t keep that here' using errcode = 'P0001'; end if;
  if p::text ~ '(^|[^0-9])[0-9]{3}[- ][0-9]{2}[- ][0-9]{4}([^0-9]|$)' then raise exception 'Don''t put your Social Security number here' using errcode = 'P0001'; end if;
  if not (p ->> 'had')::boolean then return '{"had":false}'::jsonb; end if;
  a := btrim(regexp_replace(coalesce(p ->> 'agency', ''), '\s+', ' ', 'g')); rel := p ->> 'release';
  if char_length(a) not between 2 and 120 then raise exception 'Add your last agency''s name' using errcode = 'P0001'; end if;
  if rel is null or rel not in ('yes', 'no', 'unsure') then raise exception 'Can you get a release? Pick one' using errcode = 'P0001'; end if;
  if p ? 'carriers' and (jsonb_typeof(p -> 'carriers') <> 'array' or jsonb_array_length(p -> 'carriers') > 40) then raise exception 'That''s too many carriers' using errcode = 'P0001'; end if;
  for x in select * from jsonb_array_elements(coalesce(p -> 'carriers', '[]'::jsonb)) loop
    if jsonb_typeof(x) <> 'object' or exists (select 1 from jsonb_object_keys(x) k where k not in ('name', 'number', 'last')) then raise exception 'We don''t keep that here' using errcode = 'P0001'; end if;
    nm := btrim(regexp_replace(coalesce(x ->> 'name', ''), '\s+', ' ', 'g')); num := btrim(coalesce(x ->> 'number', '')); lst := x ->> 'last';
    if char_length(nm) not between 2 and 80 then raise exception 'Add the carrier''s name' using errcode = 'P0001'; end if;
    if char_length(num) > 40 then raise exception 'That writing number is too long' using errcode = 'P0001'; end if;
    if lst is null or lst !~ '^(20[0-9]{2}-(0[1-9]|1[0-2])|older|never|unsure)$' then raise exception 'Pick when you last sent % business', nm using errcode = 'P0001'; end if;
    list := list || jsonb_build_object('name', nm, 'number', num, 'last', lst);
  end loop;
  return jsonb_build_object('had', true, 'agency', a, 'release', rel, 'carriers', list);
end; $$;
-- Do they have old contracts to end? Asked: only with carriers and no sure release. Not asked yet: whether they typed any past carriers.
create function public.recruit_old_contracts(w team_path) returns boolean language sql immutable set search_path = public as $$
  select case when w.before is null then coalesce(w.info ->> 'past', '') <> ''
              else coalesce((w.before ->> 'had')::boolean and w.before ->> 'release' <> 'yes' and jsonb_array_length(w.before -> 'carriers') > 0, false) end
$$;

do $do$
declare d text; a text;
begin
  d := pg_get_functiondef('public.my_path_me(uuid)'::regprocedure);
  a := '''past_carriers'', coalesce(w.info ->> ''past'', '''') <> ''''';
  if position('recruit_old_contracts' in d) = 0 then
    if position(a in d) = 0 or position('''name'', f.name, ''at'', f.at' in d) = 0 then raise exception 'P1254: my_path_me changed since this was written'; end if;
    execute replace(replace(d, a, '''past_carriers'', recruit_old_contracts(w)'), '''name'', f.name, ''at'', f.at', '''name'', f.name, ''by'', f.by_name, ''at'', f.at');
  end if;

  -- their portal. A leader sees what they answered once they share, like the rest of their info.
  d := pg_get_functiondef('public.recruit_view(uuid,boolean)'::regprocedure);
  a := '''pace'', w.pace,';
  if position('''before''' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1254: recruit_view changed since this was written'; end if;
    execute replace(d, a, a || ' ''before'', case when p_leader and w.agreed_at is null and w.before is not null and not w.before ? ''by'' then ''{"covered":true}''::jsonb else w.before end,');
  end if;

  d := pg_get_functiondef('public.recruit_change(uuid,jsonb,text,text)'::regprocedure);
  a := '  if c ? ''said'' then';
  if position('recruit_before' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1254: recruit_change changed since this was written'; end if;
    execute replace(d, a, '  if c ? ''before'' then
    add_ := recruit_before(c -> ''before'');
    if p_by is not null and w.agreed_at is null and w.before is not null and not w.before ? ''by'' then raise exception ''% already answered this. You see it once they share it.'', split_part(btrim(p.name), '' '', 1) using errcode = ''P0001''; end if;
    update team_path set before = add_ || jsonb_build_object(''at'', now()) || case when p_by is null then ''{}''::jsonb else jsonb_build_object(''by'', split_part(btrim(p_by), '' '', 1)) end,
           done = done || jsonb_build_object(''before'', jsonb_build_object(''at'', now(), ''by'', p_by)) where person_id = p.id;
    if not w.done ? ''before'' then perform team_people_say(p.id, null, page, ''note'', ''Answered the questions about their last agency''); end if;
  end if;

' || a);
  end if;

  -- the leader's list: the answers, who added each file, and files for someone whose portal isn't sent yet
  d := pg_get_functiondef('public.team_paths_json(uuid)'::regprocedure);
  a := '''past_carriers'', coalesce(w.info ->> ''past'', '''') <> ''''';
  if position('recruit_old_contracts' in d) = 0 then
    if position(a in d) = 0 or position('''kind'', f.kind, ''at'', f.at' in d) = 0 or position('f.person_id = w.person_id' in d) = 0 then raise exception 'P1254: team_paths_json changed since this was written'; end if;
    execute replace(replace(replace(d, a, '''past_carriers'', recruit_old_contracts(w), ''before'', case when w.agreed_at is not null or w.before ? ''by'' then w.before end'),
      '''kind'', f.kind, ''at'', f.at', '''kind'', f.kind, ''by'', f.by_name, ''at'', f.at'), 'f.person_id = w.person_id', 'f.person_id = p.id');
  end if;
end $do$;

-- ── a leader adds a file ────────────────────────────────────────────────────────────────────────────────────────────
create function public.recruit_lead_file_new(p_id uuid, p_kind text, p_name text, p_ext text) returns jsonb language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); p team_people; f team_path_files; fid uuid := gen_random_uuid(); who text;
begin
  if not coalesce((select paths_on from team_tracker_settings where team_id = tid), false) then raise exception 'Their page isn''t on for this team yet' using errcode = 'P0001'; end if;
  select * into p from team_people where id = p_id and team_id = tid for update;
  if p.id is null or team_path_shut(p) then raise exception 'They aren''t on your list anymore' using errcode = 'P0001'; end if;
  if p.agent_id is not null then raise exception 'They''re an agent now, so they add their own files' using errcode = 'P0001'; end if;
  if p_ext is null or p_ext not in ('pdf', 'jpg', 'png', 'heic', 'webp') then raise exception 'Use a photo or a PDF' using errcode = 'P0001'; end if;
  delete from team_path_files where person_id = p.id and not ready and at < now() - interval '1 day';
  if (select count(*) from team_path_files where person_id = p.id) >= 40 then raise exception 'That''s a lot of files for one person' using errcode = 'P0001'; end if;
  who := (select coalesce(nullif(btrim(full_name), ''), 'Their leader') from profiles where id = auth.uid());
  insert into team_path_files (id, person_id, kind, name, path, by_name) values (fid, p.id, p_kind, coalesce(nullif(btrim(left(p_name, 160)), ''), p_kind), p.team_id || '/' || p.id || '/' || fid || '.' || p_ext, who) returning * into f;
  return jsonb_build_object('id', f.id, 'path', f.path);
exception when check_violation or not_null_violation then raise exception 'Pick what the file is' using errcode = 'P0001';
end; $$;
create function public.recruit_lead_file_done(p_id uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); f team_path_files; who text := (select full_name from profiles where id = auth.uid());
begin
  select x.* into f from team_path_files x join team_people p on p.id = x.person_id and p.team_id = tid where x.id = p_id and x.by_name is not null for update of x;
  if f.id is null or not exists (select 1 from storage.objects o where o.bucket_id = 'recruit-files' and o.name = f.path) then raise exception 'That file didn''t upload. Try again.' using errcode = 'P0001'; end if;
  if not f.ready then
    update team_path_files set ready = true, at = now() where id = f.id;
    perform team_people_say(f.person_id, auth.uid(), who, 'note', 'Added a file for them: ' || f.kind);
  end if;
  return f.person_id;
end; $$;

-- ── a recruit deletes their own account ─────────────────────────────────────────────────────────────────────────────
-- Server only: recruit-path calls these after it checked the sign-in and the typed DELETE. The files leave storage first, then this.
create function public.recruit_delete_files(p_uid uuid) returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(f.path), '{}') from team_path w join team_path_files f on f.person_id = w.person_id where w.user_id = p_uid
     and exists (select 1 from profiles where id = p_uid and role::text = 'recruit')
$$;
-- What stays: their name on the leaders' list as someone who left, and what the leaders wrote themselves. An application they sent on the
-- team's site is the team's record and isn't touched.
create function public.recruit_delete(p_uid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare u profiles; w team_path; p team_people; f text; l uuid;
begin
  select * into u from profiles where id = p_uid for update;
  if u.id is null or u.role::text <> 'recruit' then raise exception 'This account can''t be deleted from here' using errcode = '42501'; end if;
  if u.deleted_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  select * into w from team_path where user_id = p_uid for update;
  if w.person_id is not null then
    select * into p from team_people where id = w.person_id for update;
    f := split_part(btrim(p.name), ' ', 1);
    delete from team_path_files where person_id = p.id;
    delete from recruit_checkins where person_id = p.id;
    delete from recruit_links where person_id = p.id;
    delete from team_path where person_id = p.id;
    delete from team_people_log where person_id = p.id and (by_name like '%(their page)' or text like 'Typed a different NPN%');
    delete from team_tracker_news where person_id = p.id;
    update team_people set phone = null, email = null, npn = null, dates = '{}', done = '{}', states = null, course_pct = null, blocker = null, check_at = null,
           out = 'left', out_at = coalesce(out_at, now()), confirmed_at = now(), confirmed_by = 'Ohvara', updated_at = now() where id = p.id;
    perform team_people_say(p.id, null, 'Ohvara', 'step', 'Deleted their account');
    for l in select coalesce(p.handler, w.made_by, t.leader_id) from agent_teams t where t.id = p.team_id and p.out is null loop
      perform notify(l, 'tracker_move', f || ' deleted their account', 'They’re off your list. If they come back, add them again and send a new portal.', '/agent/team?tab=agents', false, 'recruit_deleted:' || p_uid, jsonb_build_object('team_id', p.team_id));
    end loop;
  end if;
  perform account_delete(p_uid);                       -- the same clean-up every account gets
  delete from auth.sessions where user_id = p_uid;     -- signed out everywhere, now
  return jsonb_build_object('ok', true);
end; $$;

do $do$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in ('recruit_before', 'recruit_old_contracts', 'recruit_lead_file_new', 'recruit_lead_file_done', 'recruit_delete_files', 'recruit_delete') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;
grant execute on function public.recruit_lead_file_new(uuid, text, text, text), public.recruit_lead_file_done(uuid) to authenticated;
