-- Undo for 397 (P1260). Put delete-account and recruit-path back first (they ask for account_files and account_also). Run whole.
-- Loses nothing. What a delete already cleared stays cleared.
begin;
drop trigger if exists account_gone_clear on public.profiles;
drop trigger if exists account_quotes_gone on public.direct_messages;
drop trigger if exists account_quotes_gone on public.policy_messages;
drop trigger if exists account_quotes_gone on public.bug_reports;
drop trigger if exists account_quotes_gone on public.team_messages;
CREATE OR REPLACE FUNCTION public.recruit_delete(p_uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare u profiles; w team_path; p team_people; f text; l uuid; also uuid[] := '{}';   -- P1264
begin
  select * into u from profiles where id = p_uid for update;
  if u.id is null or u.role::text <> 'recruit' then raise exception 'This account can''t be deleted from here' using errcode = '42501'; end if;
  if u.deleted_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || z.t)) from (select distinct team_id t from team_path where user_id = p_uid or was @> jsonb_build_array(jsonb_build_object('user_id', p_uid)) order by 1) z;
  select * into w from team_path where user_id = p_uid for update;
  if w.person_id is not null then
    select * into p from team_people where id = w.person_id for update;
    f := split_part(btrim(p.name), ' ', 1);
    delete from team_path_files where person_id = p.id;
    delete from recruit_checkins where person_id = p.id;
    delete from recruit_links where person_id = p.id;
    delete from team_path where person_id = p.id;
    delete from team_people_log where person_id = p.id and (by_name like '%(their page)' or text like 'Typed a different NPN%' or text like 'Two rows became one.%');
    delete from team_tracker_news where person_id = p.id;
    update team_people set phone = null, email = null, npn = null, dates = '{}', done = '{}', states = null, course_pct = null, blocker = null, check_at = null,
           out = 'left', out_at = coalesce(out_at, now()), confirmed_at = now(), confirmed_by = 'Ohvara', updated_at = now() where id = p.id;
    perform team_people_say(p.id, null, 'Ohvara', 'step', 'Deleted their account');
    for l in select coalesce(p.handler, w.made_by, t.leader_id) from agent_teams t where t.id = p.team_id and p.out is null loop
      perform notify(l, 'tracker_move', f || ' deleted their account', 'They’re off your list. If they come back, add them again and send a new portal.', '/agent/team?tab=agents', false, 'recruit_deleted:' || p_uid, jsonb_build_object('team_id', p.team_id));
    end loop;
  end if;
  perform recruit_delete_other(p_uid);
  perform account_delete(p_uid);                       -- the same clean-up every account gets
  delete from auth.sessions where user_id = p_uid;     -- signed out everywhere, now
  for l in select o.id from profiles o where o.id::text in (select e ->> 'user_id' from jsonb_array_elements(w.was) e) and o.role::text = 'recruit' and o.deleted_at is null and not exists (select 1 from team_path x where x.user_id = o.id) loop
    perform recruit_delete_other(l); perform account_delete(l); delete from auth.sessions where user_id = l; also := also || l;
  end loop;
  return jsonb_build_object('ok', true, 'also', to_jsonb(also));
end; $function$;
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
    'past_carriers', recruit_old_contracts(w), 'npn', p.npn, 'states', to_jsonb(p.states),
    'dates', (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(p.dates) d(k, v)
               where k in ('course_start', 'exam_at', 'exam_result', 'exam_result_at', 'retake_at', 'said_result', 'license_at', 'fingerprints_at', 'orientation_at', 'signoff_session_at')),
    'done', (select coalesce(jsonb_object_agg(k, true), '{}'::jsonb) from (select jsonb_object_keys(p.done) k union select jsonb_object_keys(w.done)) d),
    'course', w.course, 'info', w.info, 'agreed_at', w.agreed_at, 'reminders', w.reminders,
    'streak', my_path_streak(w.days, (now() at time zone w.tz)::date),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.name, 'by', f.by_name, 'at', f.at) order by f.at desc) from team_path_files f where f.person_id = p.id and f.ready), '[]'::jsonb));
end; $function$;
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
  return case when s.own_updates and not p_leader then jsonb_build_object('own', team_own_card(p)) else '{}'::jsonb end || jsonb_build_object(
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
end; $function$;
CREATE OR REPLACE FUNCTION public.log_append_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if tg_level = 'ROW' and tg_nargs > 0 and tg_argv[0] = 'cascade_ok' then
    if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
      return old;
    end if;
    if tg_op = 'UPDATE' and old.at = now() then
      return new;
    end if;
  end if;
  raise exception '% is a permanent record and can''t be changed', tg_table_name using errcode = '42501';
end;
$function$;
CREATE OR REPLACE FUNCTION public.audit_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  hide text[] := array['token', 'password', 'encrypted_value'];
  o    jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) - hide end;
  n    jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) - hide end;
  b    jsonb := '{}';
  a    jsonb := '{}';
  k    text;
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(n) loop
      if (tg_nargs = 0 or k = any(tg_argv)) and k not in ('updated_at', 'updated_by')
         and (o->k) is distinct from (n->k) then
        b := b || jsonb_build_object(k, o->k);
        a := a || jsonb_build_object(k, n->k);
      end if;
    end loop;
    if a = '{}' then return null; end if;
  else
    b := o;
    a := n;
  end if;
  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, old_values, new_values)
  values (auth.uid(),
          (select full_name from profiles where id = auth.uid()),
          coalesce(v_claims->>'role', current_user),
          lower(tg_op), tg_table_name,
          coalesce(n->>'id', o->>'id', n->>'profile_id', o->>'profile_id', n->>'key', o->>'key'),
          b, a);
  return null;
end;
$function$;
CREATE OR REPLACE FUNCTION public.team_people_sync(p_team uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; nu team_people; cur team_people; oth team_people; pid uuid; n int; say text; plain boolean; only_ boolean; tz text := 'America/Chicago';
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || p_team));
  -- a. applicants (not the closed ones)
  for r in select a.*, btrim(a.first_name || ' ' || a.last_name) nm, team_step_of(a.stage, a.path) st from team_applications a
            where a.team_id = p_team and a.stage <> 'not_fit' and not exists (select 1 from team_people p where p.application_id = a.id)
            order by a.created_at loop
    nu := team_people_as(p_team, r.nm, r.phone, r.email);
    -- applied again, or on the list already: the same record follows the newer application
    select p.id into pid from team_people p left join team_applications o on o.id = p.application_id
     where p.team_id = p_team and (o.id is null or o.stage = 'not_fit')
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone) or sms_e164(r.phone) = any (p.sender_keys) or exists (select 1 from team_path w where w.person_id = p.id and w.email = lower(r.email)))
       and team_people_match(p, nu) = 'sure' order by lower(p.email) = lower(r.email) desc nulls last, p.out is null desc, p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.application_id is null and team_name_same(p.name, r.nm);
      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in ('sure', 'maybe')) then pid := null; end if;
    end if;
    if pid is not null then
      -- somebody who left and applied since is back
      update team_people set application_id = r.id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email),
             out = case when out_at >= r.created_at then out end, out_at = case when out_at >= r.created_at then out_at end, updated_at = now() where id = pid;
      select p.step into r.st from team_people p where p.id = pid and team_step_no(p.step) > team_step_no(r.st);
      if r.st is not null and r.st is distinct from team_step_of(r.stage, r.path) then perform team_people_app_stage(r.id, r.st, 'Same person, already further on'); end if;
    else
      insert into team_people (team_id, application_id, name, phone, email, step, step_at, step_dates, handler)
      values (p_team, r.id, r.nm, r.phone, r.email, r.st, coalesce(r.stage_at, r.created_at), jsonb_build_object(r.st, coalesce(r.stage_at, r.created_at)), r.assigned_to);
    end if;
  end loop;
  -- b. people on the team in Ohvara (members)
  for r in select m.agent_id, m.joined_at, m.role, p.full_name nm, p.phone, p.email, nullif(btrim(p.npn), '') npn from agent_team_members m join profiles p on p.id = m.agent_id
            where m.team_id = p_team and coalesce(btrim(p.full_name), '') <> ''
              and not exists (select 1 from team_people x where x.team_id = p_team and x.agent_id = m.agent_id) order by m.joined_at loop
    nu := team_people_as(p_team, btrim(r.nm), r.phone, r.email, r.npn, r.agent_id);
    select p.id into pid from team_people p where p.team_id = p_team and p.agent_id is null
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone) or sms_e164(r.phone) = any (p.sender_keys) or exists (select 1 from team_path w where w.person_id = p.id and w.email = lower(r.email)))
       and team_people_match(p, nu) = 'sure' order by lower(p.email) = lower(r.email) desc nulls last, p.out is null desc, p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_same(p.name, r.nm) and not r.agent_id = any (p.not_same);
      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in ('sure', 'maybe')) then pid := null; end if;
    end if;
    if pid is not null then
      update team_people set agent_id = r.agent_id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email), npn = coalesce(npn, r.npn),
             out = case when out_at >= r.joined_at then out end, out_at = case when out_at >= r.joined_at then out_at end, updated_at = now() where id = pid;
    elsif r.role <> 'leader' then
      -- P1244: licensed as far as we know = Contracting, else Studying. Either is a guess until a leader says so ("Check this").
      insert into team_people (team_id, agent_id, name, phone, email, npn, step, step_at, step_dates)
      select p_team, r.agent_id, btrim(r.nm), r.phone, r.email, r.npn, x.st, r.joined_at, jsonb_build_object(x.st, r.joined_at)
        from (select case when r.npn is not null then 'contracting' else 'studying' end st) x;
    end if;
  end loop;
  -- c. WhatsApp numbers with a name or a deal
  for r in select s.sender_key, s.first_at, nullif(btrim(s.real_name), '') real_name, coalesce(nullif(btrim(s.real_name), ''), nullif(btrim(s.wa_name), '')) nm, s.agent_id linked,
                  team_sender_agent(p_team, s.sender_key) agent
             from team_wa_senders s where s.team_id = p_team
              and (nullif(btrim(s.real_name), '') is not null or exists (select 1 from team_wins w where w.team_id = p_team and w.sender_key = s.sender_key and w.deleted_at is null))
            order by s.first_at loop
    select * into cur from team_people p where p.team_id = p_team and r.sender_key = any (p.sender_keys) limit 1;   -- who has this number
    if r.agent is not null then
      -- it's someone with an account: their sales already count under it. A row that is only this number, or surely them, goes with it.
      -- Anyone else just shares the phone: they stay, and the number comes off them. (A number a leader gave another name keeps its row, and the page asks.)
      if cur.id is not null and cur.agent_id is distinct from r.agent then
        select * into oth from team_people p where p.team_id = p_team and p.agent_id = r.agent;
        if oth.id is null then select y.* into oth from profiles f, team_people_as(p_team, f.full_name, f.phone, f.email, nullif(btrim(f.npn), ''), f.id) y where f.id = r.agent; end if;
        oth.sender_keys := oth.sender_keys || r.sender_key;
        say := team_people_match(oth, cur);
        if say = 'sure' or (say <> 'no' and team_people_number(cur) is not null and (r.linked is not null or (r.real_name is null and not team_names_apart(team_people_names(oth), team_people_names(cur)))
             or coalesce(team_names_agree(team_people_names(oth), array[r.real_name]) in ('same', 'full', 'first'), false))) then
          if oth.id is not null then perform team_people_merge(oth.id, cur.id);
          else update team_people set agent_id = r.agent, updated_at = now() where id = cur.id; end if;
        elsif team_people_number(cur) is null then update team_people set sender_keys = array_remove(sender_keys, r.sender_key), updated_at = now() where id = cur.id; end if;
      end if;
      continue;
    end if;
    if cur.id is null and r.sender_key like '+%' then
      select * into cur from team_people p where p.team_id = p_team and sms_e164(p.phone) = r.sender_key and team_people_match(p, team_people_as(p_team, r.nm, r.sender_key, p_keys => array[r.sender_key])) = 'sure'
       order by p.out is null desc, team_names_say(p.name, r.nm) is not null desc, p.created_at limit 1;
    end if;
    if cur.id is null and r.real_name is not null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_same(p.name, r.real_name);
      if n = 1 then select * into cur from team_people p where p.id = pid; end if;
    end if;
    -- A leader gave the number another name than the row has that holds it.
    if cur.id is not null and r.real_name is not null and not team_name_same(cur.name, r.real_name) then
      say := team_names_agree(team_people_names(cur), array[r.real_name]); only_ := team_people_number(cur) is not null; plain := cur.application_id is null and cur.agent_id is null;
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.id <> cur.id and team_name_same(p.name, r.real_name) and not cur.id = any (p.not_same);
      if n = 1 and (plain or not coalesce(say = any ('{same,full,first,near}'), false)) then
        -- somebody here has exactly that name, and it's their second number: a row that's only that number is them too. Else only the number is theirs.
        select * into oth from team_people p where p.id = pid;
        if plain and (only_ or coalesce(say = any ('{same,full,first}'), false)) and team_people_match(oth, cur) in ('sure', 'maybe') then perform team_people_merge(oth.id, cur.id);
        else
          update team_people set sender_keys = array_remove(sender_keys, r.sender_key), updated_at = now() where id = cur.id;
          update team_people set sender_keys = array_append(sender_keys, r.sender_key), updated_at = now() where id = oth.id and not r.sender_key = any (sender_keys);
        end if;
        continue;
      end if;
      if not only_ and not coalesce(say = any ('{same,full,first,near}'), false)
         -- after a leader joined somebody with another name to them, one of the names they go by is enough to keep it, or all of them with that first name
         and not exists (select 1 from unnest(team_people_names(cur)) v where team_names_agree(array[v], array[r.real_name]) in ('same', 'full'))
         and not coalesce(team_names_agree(array(select v from unnest(team_people_names(cur)) v, lateral (select (team_name_parts(v))[1] a, (team_name_parts(r.real_name))[1] b) f
                                                  where f.a = f.b or (f.a <> '' and f.b <> '' and (starts_with(f.a, f.b) or starts_with(f.b, f.a)))), array[r.real_name]) = any ('{same,full,first,near}'), false) then
        -- two people share the phone: whoever had the number keeps their name and everything else, and the one it's named after gets a row
        update team_people set sender_keys = array_remove(sender_keys, r.sender_key), updated_at = now() where id = cur.id;
        cur := null;
      end if;
    end if;
    -- a leader's own second number isn't a new person
    if cur.id is null and exists (select 1 from profiles f where f.id in (select team_leaders(p_team)) and team_name_same(f.full_name, r.real_name)) then continue; end if;
    if cur.id is not null then
      update team_people set sender_keys = array_append(sender_keys, r.sender_key), updated_at = now() where id = cur.id and not r.sender_key = any (sender_keys);
      -- named since: only for someone we know from WhatsApp alone
      if r.real_name is not null and cur.name <> r.real_name and team_people_number(cur) is not null then
        update team_people set name = r.real_name, updated_at = now() where id = cur.id and sender_keys = array[r.sender_key] and confirmed_at is null;
      end if;
    else
      insert into team_people (team_id, sender_keys, name, phone, step, step_at, step_dates)
      values (p_team, array[r.sender_key], left(coalesce(r.nm, 'WhatsApp number'), 120), case when r.sender_key like '+%' then r.sender_key end,
              'studying', r.first_at, jsonb_build_object('studying', r.first_at));   -- a deal moves them to Selling just below
    end if;
  end loop;
  -- P1244: the same license number, email or phone on two rows. The one with the account stays, then the one who applied, then the older one.
  -- P1264: only when team_people_match is sure, asked right before each join: the join before it may have changed one of them. The first names are looked at
  -- first, once per person, so it stays quick. A phone more than a dozen people have is an office's: it says nothing about who's who.
  for r in with t as materialized (select p.id, p.npn, lower(p.email) em, sms_e164(p.phone) ph, p.agent_id is not null ag, p.application_id is not null ap, exists (select 1 from team_path w where w.person_id = p.id) po, p.not_same ns, count(*) over (partition by sms_e164(p.phone)) np,
                                          row_number() over (order by p.agent_id is not null desc, p.application_id is not null desc, p.created_at, p.id::text desc) i
                                     from team_people p where p.team_id = p_team and p.out is null),
                z as materialized (select a.id keep, b.id drop_, s.a x, s.b y from (select a.i a, b.i b from t a join t b on b.npn = a.npn and b.i > a.i union select a.i, b.i from t a join t b on b.em = a.em and b.i > a.i
                                                                                     union select a.i, b.i from t a join t b on b.ph = a.ph and b.i > a.i where a.np <= 12) s join t a on a.i = s.a join t b on b.i = s.b
                                    where not (a.ag and b.ag) and not (a.ap and b.ap) and not (a.po and b.po) and not b.id = any (a.ns) and not a.id = any (b.ns)),
                f as materialized (select p.id, array(select distinct (team_name_parts(v))[1] from unnest(team_people_names(p)) v) n from team_people p where p.id in (select keep from z union select drop_ from z))
           select z.keep, z.drop_ from z join f a on a.id = z.keep join f b on b.id = z.drop_
            where exists (select 1 from unnest(a.n) u, unnest(b.n) v where u = v or (u <> '' and v <> '' and (starts_with(u, v) or starts_with(v, u)))) order by z.x, z.y loop
    select * into cur from team_people p where p.id = r.keep; select * into oth from team_people p where p.id = r.drop_;
    if cur.id is not null and oth.id is not null and team_people_match(cur, oth) = 'sure' then perform team_people_merge(cur.id, oth.id); end if;
  end loop;
  -- d. Recruiting is the truth for an applicant's step and who has them. "Joined" never moves anyone back.
  update team_people p set step = x.st, step_at = x.at, step_dates = p.step_dates || jsonb_build_object(x.st, x.at), updated_at = now()
    from (select a.id, team_step_of(a.stage, a.path) st, coalesce(a.stage_at, a.created_at) at, a.stage from team_applications a where a.team_id = p_team and a.stage <> 'not_fit') x
   where p.application_id = x.id and p.step <> x.st and not (x.stage = 'joined' and team_step_no(p.step) >= team_step_no('studying'));
  update team_people p set handler = a.assigned_to, updated_at = now() from team_applications a
   where a.id = p.application_id and a.stage <> 'not_fit' and p.team_id = p_team and p.handler is distinct from a.assigned_to;
  -- e. An approved deal since they reached this step (or on someone nobody has touched yet): they're selling.
  for r in select p.id, p.application_id, p.step, s.first_at, s.last_at from team_people p join team_people_sales(p_team) s on s.person = p.id
            where p.team_id = p_team and p.step <> 'selling' and (s.last_at > p.step_at or p.confirmed_at is null) loop
    update team_people set step = 'selling', step_at = case when application_id is null and confirmed_at is null then r.first_at else r.last_at end,
           step_dates = step_dates || jsonb_build_object('selling', r.first_at),
           dates = jsonb_build_object('live_at', (r.first_at at time zone tz)::date) || dates, updated_at = now() where id = r.id;
    if r.application_id is not null then perform team_people_app_stage(r.application_id, 'selling', 'Deal posted');
    else perform team_people_say(r.id, null, 'Deal posted', 'step', 'Moved to Selling'); end if;
  end loop;
end; $function$;
CREATE OR REPLACE FUNCTION public.device_sign_in(p_kind text, p_label text DEFAULT NULL::text, p_place text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  me    uuid := auth.uid();
  sid   uuid := public.jwt_session_id();
  r     text;
  tst   boolean;
  mine  account_devices;
  kicked uuid[];
  n_use int := 0;
  zone  text;
  word  text;
  link  text;
  title text;
  detail text;
begin
  if me is null or sid is null then return jsonb_build_object('ok', false, 'reason', 'no_session'); end if;
  if p_kind not in ('web', 'phone') then raise exception 'bad kind' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('account_devices:' || me::text, 0));

  select * into mine from account_devices where session_id = sid;
  if found then
    if mine.revoked_at is not null then
      return jsonb_build_object('ok', false, 'revoked', true, 'reason', mine.revoked_reason);
    end if;
    if mine.last_seen_at < now() - interval '2 minutes' then
      update account_devices set last_seen_at = now() where id = mine.id;
    end if;
    return jsonb_build_object('ok', true, 'new', false, 'replaced', 0);
  end if;

  select role::text, coalesce(is_test, false) into r, tst from profiles where id = me;
  insert into account_devices (user_id, session_id, kind, label, place, limited)
  values (me, sid, p_kind, left(nullif(btrim(p_label), ''), 80), left(nullif(btrim(p_place), ''), 80), r is distinct from 'admin' and not coalesce(tst, false))
  returning * into mine;
  if not mine.limited then return jsonb_build_object('ok', true, 'new', true, 'replaced', 0); end if;

  -- Rows whose session already ended (signed out, expired) close quietly.
  update account_devices d set revoked_at = now(), revoked_reason = 'gone', replaced_by = mine.id
   where d.user_id = me and d.kind = p_kind and d.revoked_at is null and d.id <> mine.id
     and not exists (select 1 from auth.sessions s where s.id = d.session_id);
  -- The rest are still signed in: sign them out.
  with k as (
    update account_devices d
       set revoked_at = now(), replaced_by = mine.id,
           revoked_reason = case when d.last_seen_at > now() - interval '7 days' then 'replaced' else 'replaced_idle' end
     where d.user_id = me and d.kind = p_kind and d.revoked_at is null and d.id <> mine.id
    returning d.session_id, d.revoked_reason
  )
  select array_agg(session_id), count(*) filter (where revoked_reason = 'replaced') into kicked, n_use from k;
  if kicked is not null then
    delete from auth.sessions where id = any(kicked) and user_id = me;
  end if;

  if n_use > 0 then
    zone := case when p_place is not null and exists (select 1 from pg_timezone_names where name = p_place) then p_place else 'America/Chicago' end;
    word := case when p_kind = 'phone' then 'phone' else 'computer' end;
    link := case when r = 'fulfillment' then '/fulfillment/settings' else '/settings?tab=profile&open=password' end;
    title := 'Your account was signed in on another ' || word;
    detail := 'New sign-in: ' || coalesce(mine.label, case when p_kind = 'phone' then 'the Ohvara app' else 'a web browser' end)
           || coalesce(', ' || replace(regexp_replace(mine.place, '^.*/', ''), '_', ' ') || ' time zone', '')
           || ', ' || to_char(now() at time zone zone, 'Mon FMDD at FMHH12:MI AM') || '. Your other ' || word
           || ' was signed out. Wasn''t you? Change your password.';
    perform public.notify(me, 'new_device_sign_in', title, detail, link, false, 'device:' || mine.id::text,
                          jsonb_build_object('device', mine.id, 'kind', p_kind));
  end if;
  return jsonb_build_object('ok', true, 'new', true, 'replaced', coalesce(array_length(kicked, 1), 0), 'notified', n_use > 0);
end;
$function$;
CREATE OR REPLACE FUNCTION public.team_short_name(p_name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case when w[2] is null then coalesce(w[1], 'Agent')
              else w[1] || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.' end
    from (select regexp_split_to_array(nullif(btrim(coalesce(p_name, '')), ''), '\s+') w) s
$function$;
drop function if exists public.account_gone_clear(), public.account_quotes_gone(), public.account_forget(public.profiles), public.account_forget_also(uuid), public.account_clear(public.profiles), public.account_clear_logs(uuid), public.log_unnamed(text, jsonb), public.account_number_back(uuid),
  public.account_clear_application(uuid, uuid), public.account_clear_person(uuid, public.profiles, boolean), public.account_part(uuid, public.profiles), public.account_let_go(uuid, public.profiles, uuid[], text[], text[], text[]),
  public.account_hide_numbers(uuid, text[], text[]), public.account_sweep(uuid[], text), public.account_near(uuid[]), public.account_drop_bells(uuid[]), public.account_files(uuid), public.account_name_alone(text, uuid, uuid[], uuid[]),
  public.account_unby(jsonb, text, text[]), public.account_unname(jsonb, text), public.account_unname(text, text), public.account_words(text[]), public.account_also(uuid), public.account_teams(public.profiles, uuid[]), public.account_people(public.profiles),
  public.account_applications(public.profiles), public.account_line_names(public.team_people), public.account_full(text, text), public.account_same(text, text[]), public.account_same(text, text), public.account_first(text),
  public.account_names(public.profiles), public.account_cells(uuid), public.account_emails(uuid), public.account_email(uuid), public.account_gone_at(uuid), public.account_gone(text), public.account_gone(uuid), public.account_clear_on(uuid);
alter table public.app_settings drop column if exists delete_clears_all;
commit;
