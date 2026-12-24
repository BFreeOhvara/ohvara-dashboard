-- Undo for 381. Run whole. Put recruit-path and the site back first (master 73b0eb3d).
-- Anyone already made an agent stays one: turn them back from the Agents page BEFORE running this if that was a mistake.
-- The function texts are live's own, read Dec 24 just before 381.
begin;
delete from public.recruit_links where how = 'agent';
alter table public.recruit_links drop constraint recruit_links_how_check, add constraint recruit_links_how_check check (how in ('email', 'copy', 'again', 'mail'));
CREATE OR REPLACE FUNCTION public.my_path_mail_list(p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('person_id', w.person_id, 'stop', w.stop_code, 'email', w.email, 'tz', w.tz, 'mails', w.mails, 'mail_at', w.mail_at,
           'rules', s.rules, 'me', my_path_me(w.person_id) || jsonb_build_object('pace', w.pace, 'opened_at', w.opened_at, 'checkins', coalesce((select jsonb_agg(jsonb_build_object('on', c.on_day, 'said', c.said) order by c.on_day) from recruit_checkins c where c.person_id = w.person_id), '[]'::jsonb)))), '[]'::jsonb)
    from team_path w join team_tracker_settings s on s.team_id = w.team_id and s.paths_on join team_people p on p.id = w.person_id
   where w.reminders and w.sent_at is not null and w.expires_at > p_now and not team_path_shut(p) and p.step not in ('applied', 'call', 'selling')
     and case when w.tz_known then extract(hour from p_now at time zone w.tz) between 9 and 19 else extract(hour from p_now at time zone 'America/Chicago') between 11 and 18 end
     and (w.mail_at is null or (w.mail_at at time zone w.tz)::date < (p_now at time zone w.tz)::date)
$function$
;
CREATE OR REPLACE FUNCTION public.my_path_quiet(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x record; l uuid; n int := 0; first_ text;
begin
  for x in select w.*, p.name, coalesce((s.rules -> 'path' ->> 'quiet_leader')::int, 48) hrs, greatest((w.course ->> 'at')::timestamptz, w.opened_at, (select max(c.at) from recruit_checkins c where c.person_id = w.person_id)) last_
             from team_path w join team_tracker_settings s on s.team_id = w.team_id and s.paths_on join team_people p on p.id = w.person_id
            where p.step = 'studying' and w.opened_at is not null and p.dates ->> 'exam_result' is null and p.dates ? 'course_start' and not team_path_shut(p) and tracker_notes_on(w.team_id)
              and extract(hour from p_now at time zone 'America/Chicago') between 9 and 19 loop
    if x.last_ is null or x.last_ > p_now - make_interval(hours => x.hrs) then continue; end if;
    first_ := split_part(btrim(x.name), ' ', 1);
    for l in select team_leaders(x.team_id) loop
      if notify(l, 'tracker_stuck', first_ || ' has gone quiet', 'No check-in for ' || greatest(1, floor(extract(epoch from p_now - x.last_) / 86400))::int || case when p_now - x.last_ < interval '2 days' then ' day' else ' days' end || '. You decide what happens next.',
                '/agent/team?tab=agents&person=' || x.person_id, false, 'path_quiet:' || x.person_id || ':' || extract(epoch from x.last_)::bigint, jsonb_build_object('team_id', x.team_id, 'person_id', x.person_id)) is not null then n := n + 1; end if;
    end loop;
  end loop;
  return n;
end; $function$
;
CREATE OR REPLACE FUNCTION public.recruit_account(p_person uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare w team_path;
begin
  select * into w from team_path where person_id = p_person for update;
  if w.user_id = p_user then return; end if;
  if w.user_id is not null or not exists (select 1 from profiles where id = p_user and role::text = 'recruit' and lower(email) = w.email) then raise exception 'That account isn''t theirs' using errcode = '42501'; end if;
  update team_path set user_id = p_user, opened_at = null where person_id = p_person;
  update profiles set full_name = (select name from team_people where id = p_person), is_test = (w.team_id is not distinct from test_team_id()) where id = p_user;
end; $function$
;
CREATE OR REPLACE FUNCTION public.recruit_link_again(p_raw text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pid uuid; w team_path; p team_people;
begin
  select person_id into pid from recruit_links where hash = recruit_hash(p_raw);
  if pid is null then select person_id into pid from team_path where token = p_raw; end if;
  if pid is null then return null; end if;
  select * into w from team_path where person_id = pid; select * into p from team_people where id = pid;
  if team_path_shut(p) or not exists (select 1 from team_tracker_settings where team_id = p.team_id and paths_on) then return null; end if;
  if (select count(*) from recruit_links where person_id = pid and how = 'again' and made_at > now() - interval '1 hour') >= 3 then return null; end if;
  return jsonb_build_object('person_id', pid, 'link', recruit_link_new(pid, 'again', null), 'email', w.email, 'stop', w.stop_code, 'me', my_path_me(pid));
end; $function$
;
CREATE OR REPLACE FUNCTION public.recruit_link_look(p_raw text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pid uuid; good boolean; p team_people; t text;
begin
  select l.person_id, l.used_at is null and l.expires_at > now() into pid, good from recruit_links l where l.hash = recruit_hash(p_raw);
  if pid is null then select x.person_id, x.user_id is null and x.expires_at > now() into pid, good from team_path x where x.token = p_raw; end if;
  if pid is null then return jsonb_build_object('state', 'bad'); end if;
  select * into p from team_people where id = pid; select name into t from agent_teams where id = p.team_id;
  if team_path_shut(p) or not exists (select 1 from team_tracker_settings where team_id = p.team_id and paths_on) then return jsonb_build_object('state', 'bad'); end if;
  if not good then return jsonb_build_object('state', 'old'); end if;
  return jsonb_build_object('state', 'good', 'first', split_part(btrim(p.name), ' ', 1), 'team', t, 'leader', my_path_me(pid) ->> 'leader', 'hello', (select hello_at is null from team_path where person_id = pid));
end; $function$
;
CREATE OR REPLACE FUNCTION public.recruit_link_new(p_person uuid, p_how text, p_by uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare raw text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if (select count(*) from recruit_links where person_id = p_person and made_at > now() - interval '1 day') >= 12 then raise exception 'That''s a lot of links for one day. Try again tomorrow.' using errcode = 'P0001', hint = 'limit'; end if;
  delete from recruit_links where person_id = p_person and made_at < now() - interval '200 days';
  insert into recruit_links (hash, person_id, how, made_by) values (recruit_hash(raw), p_person, p_how, p_by);
  return raw;
end; $function$
;
CREATE OR REPLACE FUNCTION public.recruit_link_use(p_raw text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pid uuid; w team_path; n int;
begin
  if recruit_link_look(p_raw) ->> 'state' <> 'good' then return null; end if;
  update recruit_links set used_at = now() where hash = recruit_hash(p_raw) and used_at is null and expires_at > now() returning person_id into pid;
  if pid is null then
    update team_path set token = encode(extensions.gen_random_bytes(32), 'hex') where token = p_raw and user_id is null and expires_at > now() returning person_id into pid;
    -- remembered as used, so the same old email can still ask for a new one
    if pid is not null then insert into recruit_links (hash, person_id, how, used_at) values (recruit_hash(p_raw), pid, 'mail', now()) on conflict do nothing; end if;
  end if;
  if pid is null then return null; end if;   -- someone was a moment faster
  select * into w from team_path where person_id = pid;
  return jsonb_build_object('person_id', pid, 'user_id', w.user_id, 'email', w.email, 'name', (select name from team_people where id = pid));
end; $function$
;
CREATE OR REPLACE FUNCTION public.team_paths_json(p_team uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_object_agg(p.id, jsonb_build_object(
      'st', a.state, 'path', coalesce(a.path, case when p.npn is not null and not p.dates ? 'course_start' then 'licensed' end), 'past_carriers', coalesce(w.info ->> 'past', '') <> '',
      'course', w.course, 'said', team_path_said(w.said, p), 'agreed_at', w.agreed_at, 'info', case when w.agreed_at is not null then w.info end,
      'path_link', case when w.person_id is not null then jsonb_build_object('sent_at', coalesce(w.sent_at, w.made_at), 'mailed', w.sent_at is not null, 'opened_at', w.opened_at, 'email', w.email, 'reminders', w.reminders) end,
      'pace', w.pace, 'own_done', w.done, 'checkins', coalesce((select jsonb_agg(jsonb_build_object('on', c.on_day, 'said', c.said, 'by', c.by_name) order by c.on_day) from recruit_checkins c where c.person_id = w.person_id), '[]'::jsonb),
      'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'at', f.at) order by f.at desc) from team_path_files f where f.person_id = w.person_id and f.ready), '[]'::jsonb))), '{}'::jsonb)
    from team_people p left join team_path w on w.person_id = p.id left join team_applications a on a.id = p.application_id where p.team_id = p_team and (w.person_id is not null or p.agent_id is null)
$function$
;
drop function public.recruit_back_file(uuid), public.recruit_back(), public.recruit_from_agent(uuid, uuid), public.recruit_to_agent(uuid, uuid, int), public.recruit_agent_look(uuid), public.recruit_dialer_cost(uuid, uuid),
  public.recruit_agent_mail(uuid, uuid), public.recruit_agent_link(uuid, uuid), public.recruit_has_pass(uuid);
alter table public.team_path drop column first_pass;
delete from supabase_migrations.schema_migrations where name = '381_p1246_make_agent';
commit;
