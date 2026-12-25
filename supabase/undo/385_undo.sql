-- Undo for 385 (P1260). Put delete-account back first (it asks for account_files). Run whole. Loses nothing: 385 added no data.
begin;
drop trigger if exists account_gone_clear on public.profiles;
CREATE OR REPLACE FUNCTION public.recruit_delete(p_uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$
;
CREATE OR REPLACE FUNCTION public.recruit_delete_files(p_uid uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(array_agg(f.path), '{}') from team_path w join team_path_files f on f.person_id = w.person_id where w.user_id = p_uid
     and exists (select 1 from profiles where id = p_uid and role::text = 'recruit')
$function$
;
drop function if exists public.account_gone_clear(), public.account_clear(public.profiles), public.account_clear_application(uuid, uuid), public.account_clear_person(uuid, boolean),
  public.account_drop_bells(uuid[]), public.account_unname(jsonb, text), public.account_unname(text, text), public.account_words(text[]), public.account_files(uuid), public.account_recruit_files(uuid), public.account_people(uuid), public.account_clear_on(uuid);
alter table public.app_settings drop column if exists delete_clears_all;
commit;
