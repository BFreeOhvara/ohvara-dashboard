-- Undo for 387 (P1245). Run whole. Put team-ai, recruit-path, athena and the site back first.
-- What people answered stays on their own record. Lost: which questions were open or answered. Questions to leaders start again by themselves.
begin;
drop trigger if exists team_own_settle on public.team_people;
CREATE OR REPLACE FUNCTION public.team_ai_ask_put(p_team uuid, p_leader uuid, p_day date, p_asks jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x jsonb;
begin
  for x in select * from jsonb_array_elements(coalesce(p_asks, '[]'::jsonb)) loop
    insert into team_ai_asks as q (team_id, ask_key, for_id, person_id, ask, asked_on, shown) values (p_team, x ->> 'key', p_leader, (x -> 'ask' ->> 'person_id')::uuid, x -> 'ask', p_day, jsonb_build_object(p_leader, p_day))
    on conflict (team_id, ask_key) do update set status = 'open', ask = excluded.ask,
      -- one question for the whole team: the second leader on the same day is not a second time
      times = case when q.status = 'open' then q.times + case when q.asked_on < excluded.asked_on then 1 else 0 end else 1 end,
      asked_on = case when q.status = 'open' then greatest(q.asked_on, excluded.asked_on) else excluded.asked_on end,
      shown = case when q.status = 'open' then q.shown else '{}'::jsonb end || excluded.shown, unsure = case when q.status = 'open' then q.unsure else '{}'::jsonb end,
      next_on = null, said = null, said_by = null, said_at = null
      -- somebody answered between reading and writing: it stays answered
      where q.status in ('open', 'closed') or (q.status = 'snoozed' and coalesce(q.next_on, p_day) <= p_day);
  end loop;
end; $function$
;
CREATE OR REPLACE FUNCTION public.team_tracker()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tid uuid := team_tracker_scope(); s team_tracker_settings;
begin
  perform team_people_sync(tid);
  select * into s from team_tracker_settings where team_id = tid;
  return jsonb_build_object('me', auth.uid(), 'admin', is_admin(), 'rules', coalesce(s.rules, '{}'::jsonb), 'imports', coalesce(s.imports, '{}'::jsonb),
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name) from profiles p where p.id in (select team_leaders(tid))), '[]'::jsonb),
    'people', team_people_json(tid), 'door', door_for(tid)) || case when s.paths_on then jsonb_build_object('paths', team_paths_json(tid)) else '{}'::jsonb end;
end; $function$
;
CREATE OR REPLACE FUNCTION public.team_tracker_asks(p_tz text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := auth.uid(); tid uuid := team_recruit_team(); pr team_ai_prefs; today text; c jsonb;
begin
  if me is null or tid is null or not tracker_notes_on(tid) or not exists (select 1 from team_leaders(tid) l where l = me) then return jsonb_build_object('on', false); end if;
  if p_tz is not null then begin perform now() at time zone p_tz; exception when others then p_tz := null; end; end if;
  select * into pr from team_ai_prefs where team_id = tid and leader_id = me;
  if pr.leader_id is null or (p_tz is not null and pr.tz is distinct from p_tz) then   -- asked every few seconds: only write when it changed
    insert into team_ai_prefs (team_id, leader_id, tz) values (tid, me, coalesce(p_tz, 'America/Chicago')) on conflict (team_id, leader_id) do update set tz = coalesce(p_tz, team_ai_prefs.tz) returning * into pr;
  end if;
  select cfg into c from team_ai where team_id = tid;
  today := to_char(now() at time zone pr.tz, 'YYYY-MM-DD');
  return jsonb_build_object('on', true, 'me', me, 'team_id', tid, 'day', today, 'tz', pr.tz, 'prefs', pr.prefs, 'cfg', c, 'name', team_ai_name(tid),
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name) from profiles p where p.id in (select team_leaders(tid))), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'handler', p.handler) order by p.name) from team_people p
                         where p.team_id = tid and p.id in (select k.person_id from team_ai_asks k where k.team_id = tid and k.status in ('open', 'unconfirmed'))), '[]'::jsonb),
    'asks', coalesce((select jsonb_agg(k.ask || jsonb_build_object('id', k.ask_key, 'status', k.status, 'said', k.said, 'next', k.next_on, 'by', b.full_name, 'by_id', k.said_by, 'said_at', k.said_at,
                         'unsure', coalesce(k.unsure ->> me::text >= today, false),
                         'waiting', (select jsonb_build_object('id', a.id, 'title', a.title, 'mine', a.leader_id = me) from team_ai_actions a where a.team_id = tid and a.ask_key = k.ask_key and a.status = 'waiting' order by a.at desc limit 1))
                        order by k.asked_on desc, k.ask_key)
                       from (select * from team_ai_asks q where q.team_id = tid and (q.status in ('open', 'unconfirmed') or (q.status in ('answered', 'snoozed') and q.said_by is not null and q.said_at > now() - interval '7 days'))
                              order by q.status in ('open', 'unconfirmed') desc, q.said_at desc nulls last limit 200) k left join profiles b on b.id = k.said_by), '[]'::jsonb));
end; $function$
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
            where p.step = 'studying' and w.opened_at is not null and p.dates ->> 'exam_result' is null and p.dates ? 'course_start' and p.agent_id is null and not team_path_shut(p) and tracker_notes_on(w.team_id)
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
CREATE OR REPLACE FUNCTION public.my_path_mail_list(p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('person_id', w.person_id, 'stop', w.stop_code, 'email', w.email, 'tz', w.tz, 'mails', w.mails, 'mail_at', w.mail_at,
           'rules', s.rules, 'me', my_path_me(w.person_id) || jsonb_build_object('pace', w.pace, 'opened_at', w.opened_at, 'checkins', coalesce((select jsonb_agg(jsonb_build_object('on', c.on_day, 'said', c.said) order by c.on_day) from recruit_checkins c where c.person_id = w.person_id), '[]'::jsonb)))), '[]'::jsonb)
    from team_path w join team_tracker_settings s on s.team_id = w.team_id and s.paths_on join team_people p on p.id = w.person_id
   where w.reminders and (w.sent_at is not null or exists (select 1 from recruit_links l where l.person_id = w.person_id and l.how = 'copy' and (l.made_at at time zone w.tz)::date < (p_now at time zone w.tz)::date)) and w.expires_at > p_now and p.agent_id is null and not team_path_shut(p) and p.step not in ('applied', 'call', 'selling')
     and case when w.tz_known then extract(hour from p_now at time zone w.tz) between 9 and 19 else extract(hour from p_now at time zone 'America/Chicago') between 11 and 18 end
     and (w.mail_at is null or (w.mail_at at time zone w.tz)::date < (p_now at time zone w.tz)::date)
$function$
;
CREATE OR REPLACE FUNCTION public.recruit_nudge(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare w team_path := recruit_lead_row(p_id); who text := (select full_name from profiles where id = auth.uid());
begin
  if not w.reminders then raise exception 'They turned emails off. Call or text instead.' using errcode = 'P0001'; end if;
  if (w.mails ->> 'nudge')::timestamptz > now() - interval '20 hours' then raise exception 'You already nudged them today' using errcode = 'P0001'; end if;
  update team_path set mails = mails || jsonb_build_object('nudge', now()) where person_id = w.person_id;
  perform team_people_say(w.person_id, auth.uid(), who, 'note', 'Sent a nudge');
  return jsonb_build_object('person_id', w.person_id, 'email', w.email, 'stop', w.stop_code, 'leader', split_part(btrim(who), ' ', 1), 'me', my_path_me(w.person_id));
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
      'hello', w.hello_at is null, 'pace', w.pace, 'before', case when p_leader and w.agreed_at is null and w.before is not null and not w.before ? 'by' then '{"covered":true}'::jsonb else w.before end,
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
CREATE OR REPLACE FUNCTION public.recruit_save(p_change jsonb, p_tz text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare w team_path := recruit_row();
begin
  update team_path set expires_at = greatest(expires_at, now() + interval '1 day') where person_id = w.person_id;
  perform recruit_change(w.person_id, p_change, p_tz, null);
  return recruit_view(w.person_id, false);
end; $function$
;
CREATE OR REPLACE FUNCTION public.my_notification_list()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with lead as (select t.id, coalesce((select is_on from team_ai a where a.team_id = t.id), false) ai, tracker_notes_on(t.id) notes
                  from (select team_recruit_team() id) t where t.id is not null and exists (select 1 from team_leaders(t.id) l where l = auth.uid()))
  select coalesce(jsonb_agg(jsonb_build_object(
           'type', t.type, 'label', case when t.type = 'team_ai' and exists (select 1 from lead where notes) then team_ai_name((select id from lead)) || '’s Sunday wrap-up' else t.label end,
           'push', t.push, 'bell', t.in_bell,
           'email', t.email_via is not null, 'email_on', coalesce(public.notify_email_on(p.id, t.type), false),
           'can_mute', t.can_mute, 'muted', public.notify_muted(p.id, t.type)) order by t.sort), '[]'::jsonb)
    from notification_types t join profiles p on p.id = auth.uid()
   where p.role::text = any (t.roles) and t.fires
     and (t.type not like 'tracker\_%' or exists (select 1 from lead where notes))
     and (t.type not like 'team\_ai%' or exists (select 1 from lead where ai))
     and (t.type <> 'team_news' or team_news_team() is not null)
$function$
;
drop table if exists public.team_own_asks;
drop function if exists public.team_own_on(uuid);
drop function if exists public.team_own_facts(jsonb, team_people);
drop function if exists public.team_own_settle();
drop function if exists public.team_own_reach(team_people);
drop function if exists public.team_own_json(uuid);
drop function if exists public.team_own_data(uuid);
drop function if exists public.team_own_send(uuid, uuid, jsonb, text, text);
drop function if exists public.team_own_told(uuid, text);
drop function if exists public.team_own_close(uuid, jsonb);
drop function if exists public.team_own_apply(uuid, jsonb, text);
drop function if exists public.team_own_snap(uuid);
drop function if exists public.team_own_answer(uuid, text, jsonb);
drop function if exists public.team_own_undo(uuid, text);
drop function if exists public.team_own_card(team_people);
drop function if exists public.my_own_person();
drop function if exists public.my_next_step();
drop function if exists public.my_next_answer(text, jsonb);
drop function if exists public.my_next_undo(text);
drop function if exists public.my_next_file_new(text, text, text);
drop function if exists public.my_next_file_done(uuid);
drop function if exists public.team_own_lead(uuid);
drop function if exists public.team_own_nudge(uuid);
drop function if exists public.team_own_confirm(uuid, text);
drop function if exists public.team_own_rules(jsonb);
drop function if exists public.team_own_switch(uuid, boolean);
delete from public.notification_pushes where notification_id in (select id from public.notifications where type in ('my_step', 'my_step_nudge', 'tracker_day'));
delete from public.notifications where type in ('my_step', 'my_step_nudge', 'tracker_day');
delete from public.notification_types where type in ('my_step', 'my_step_nudge', 'tracker_day');
update public.team_tracker_settings set rules = rules - 'own' where rules ? 'own';
alter table public.team_tracker_settings drop column if exists own_updates;
commit;
