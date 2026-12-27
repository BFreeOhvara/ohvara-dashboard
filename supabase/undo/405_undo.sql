-- Undo for 405 (P1239). The forms go away: who said yes, a leader's answers, what was sent and when. Confirmation pictures stay in people's files as "Other",
-- and every tick on the Tracker stays. Turning it off for a team (form_teams.is_on) keeps everything and is the first thing to try.
begin;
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
    if (length(d) - length(replace(d, replace(c[i + 2], E'\n', nl), ''))) / greatest(length(replace(c[i + 2], E'\n', nl)), 1) <> 1 then raise exception 'P1239 undo: % isn''t what it was: %', c[i], left(c[i + 2], 60); end if;
    execute replace(d, replace(c[i + 2], E'\n', nl), replace(c[i + 1], E'\n', nl));
  end loop;
end $do$;
do $$ declare f text; begin for f in select oid::regprocedure::text from pg_proc where pronamespace = 'public'::regnamespace and proname like 'forms\_%' loop execute 'drop function ' || f; end loop; end $$;
drop table public.form_links, public.form_jobs, public.form_facts, public.form_oks, public.form_teams;
update public.team_path_files set kind = 'Other' where kind = 'Form confirmation';
alter table public.team_path_files drop constraint team_path_files_kind_check;
alter table public.team_path_files add constraint team_path_files_kind_check check (kind in ('Certificate', 'Test confirmation', 'License receipt', 'AML certificate', 'E&O certificate', 'NIPR receipt', 'Academy certificate', 'Other'));
delete from public.notifications where type = 'form_check';
delete from public.notification_types where type = 'form_check';
commit;
