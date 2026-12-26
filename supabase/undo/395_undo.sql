-- 395_undo.sql — takes 395_p1264_one_phone.sql back out: every function as it was on live on Dec 25, 2026, and nothing left behind.
-- People joined meanwhile stay joined, and what a second portal held (team_path.was) is gone with the column. node scripts/p1264-undo.mjs checks it's exact.
drop function if exists public.team_people_merge(uuid,uuid,boolean);
CREATE OR REPLACE FUNCTION public.team_people_merge(p_keep uuid, p_drop uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k team_people; d team_people; ahead boolean;
begin
  if p_keep = p_drop then return; end if;
  select * into k from team_people where id = p_keep for update;
  select * into d from team_people where id = p_drop for update;
  if k.id is null or d.id is null or k.team_id <> d.team_id then return; end if;
  if k.application_id is not null and d.application_id is not null then return; end if;   -- two applications: a leader sorts it out
  if k.agent_id is not null and d.agent_id is not null then return; end if;
  ahead := team_step_no(d.step) > team_step_no(k.step);
  update team_people_log set person_id = k.id where person_id = d.id;
  update team_path set person_id = k.id where person_id = d.id and not exists (select 1 from team_path x where x.person_id = k.id);
  update team_path_files set person_id = k.id where person_id = d.id;
  update activity_log set person_id = k.id where person_id = d.id;
  update team_tracker_news set person_id = k.id where person_id = d.id;
  update team_ai_actions set person_id = k.id where person_id = d.id;
  update team_ai_todos set person_id = k.id where person_id = d.id;
  update team_call_days c set person_id = k.id where c.person_id = d.id and not exists (select 1 from team_call_days z where z.person_id = k.id and z.day = c.day);
  update door_asks set person_id = k.id where person_id = d.id;
  update door_asks set options = array_replace(options, d.id, k.id) where d.id = any (options);
  update save_policies set person_id = k.id where person_id = d.id;
  update save_policies set also = array_replace(also, d.id, k.id) where d.id = any (also);
  delete from team_people where id = d.id;
  update team_people set eterna = coalesce(eterna, d.eterna) where id = k.id;
  update team_people set not_same = (select coalesce(array_agg(distinct x), '{}') from unnest(k.not_same || d.not_same) x where x not in (k.id, d.id)) where id = k.id;
  update team_people set
    application_id = coalesce(k.application_id, d.application_id), agent_id = coalesce(k.agent_id, d.agent_id),
    sender_keys = (select coalesce(array_agg(distinct x), '{}') from unnest(k.sender_keys || d.sender_keys) x),
    aliases = (select coalesce(array_agg(distinct x), '{}') from unnest(k.aliases || d.aliases || d.name) x where team_name_key(x) <> team_name_key(k.name)),
    phone = coalesce(k.phone, d.phone), email = coalesce(k.email, d.email), npn = coalesce(k.npn, d.npn), program = coalesce(k.program, d.program),
    step = case when ahead then d.step else k.step end, step_at = case when ahead then d.step_at else k.step_at end,
    step_dates = d.step_dates || k.step_dates, dates = d.dates || k.dates, done = d.done || k.done,
    carriers = case when k.carriers = '[]'::jsonb then d.carriers else k.carriers end, states = coalesce(k.states, d.states), stats = coalesce(k.stats, d.stats),
    training = (select coalesce(array_agg(distinct x order by x), '{}') from unnest(k.training || d.training) x),
    course_pct = coalesce(k.course_pct, d.course_pct), blocker = coalesce(k.blocker, d.blocker), handler = coalesce(k.handler, d.handler),
    check_at = coalesce(k.check_at, d.check_at), imported_at = greatest(k.imported_at, d.imported_at),
    confirmed_at = greatest(k.confirmed_at, d.confirmed_at), confirmed_by = case when d.confirmed_at > coalesce(k.confirmed_at, '-infinity') then d.confirmed_by else k.confirmed_by end,
    out = case when k.out is not null and d.out is not null then k.out end, updated_at = now()
   where id = k.id;
  -- the application's stage is the step: bring it along
  if ahead and coalesce(k.application_id, d.application_id) is not null then
    perform team_people_app_stage(coalesce(k.application_id, d.application_id), d.step, 'Same person, already further on');
  end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.door_ask_answer(p_ask uuid, p_person uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tid uuid := team_tracker_scope(); a door_asks; k text; v jsonb; who text;
begin
  select * into a from door_asks where id = p_ask and team_id = tid for update;
  if a.id is null or a.status <> 'open' then raise exception 'Someone already answered that' using errcode = 'P0001'; end if;
  if p_person is not null and not (p_person = any (a.options) and exists (select 1 from team_people where id = p_person and team_id = tid and out is null)) then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = auth.uid();
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  update door_asks set status = 'answered', person_id = p_person, by_id = auth.uid(), answered_at = now(), rows = '{}' where id = a.id;
  if p_person is null then
    insert into door_others (team_id, key, npn, name) values (tid, a.key, coalesce(a.npn, ''), a.name) on conflict do nothing;
  else
    perform team_people_say(p_person, auth.uid(), who, 'note', 'Is ' || a.name || ' in Eterna');
    -- what Eterna said about that name, saved now (only a kind that already saves by itself; the rest comes with the next OK)
    for k, v in select * from jsonb_each(a.rows) loop
      if k in ('contracting', 'onboarding', 'calls') and coalesce((select (oks ->> k)::int from door_teams where team_id = tid), 0) >= 3 then perform door_apply(tid, k, (v ->> 'day')::date, p_person, v -> 'row', jsonb_build_array('From Eterna'), null); end if;
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end; $function$;

CREATE OR REPLACE FUNCTION public.door_run_answer(p_run uuid, p_save boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r door_runs;
begin
  perform door_admin_only();
  perform 1 from door_teams where team_id = (select team_id from door_runs where id = p_run) for update;
  select * into r from door_runs where id = p_run for update;
  if r.id is null or r.status not in ('waiting', 'odd') then raise exception 'A newer update took its place' using errcode = 'P0001'; end if;
  if p_save is true then
    perform door_save(r.id);
    update door_teams set oks = oks || jsonb_build_object(r.kind, coalesce((oks ->> r.kind)::int, 0) + 1), last = last || jsonb_build_object(r.kind, greatest(r.at, (last ->> r.kind)::timestamptz)) where team_id = r.team_id;
  else update door_runs set status = 'skipped', settled_at = now(), settled_by = auth.uid(), items = '[]' where id = r.id; end if;
  return door_admin();
end; $function$;

CREATE OR REPLACE FUNCTION public.door_run_undo(p_run uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r door_runs; x jsonb; p team_people; b jsonb; k text; kept int := 0; ik text; hit boolean;
begin
  perform door_admin_only();
  select * into r from door_runs where id = p_run for update;
  if r.id is null or r.status <> 'saved' then raise exception 'That one is already undone' using errcode = 'P0001'; end if;
  if exists (select 1 from door_runs z where z.team_id = r.team_id and z.kind = r.kind and z.status = 'saved' and z.at > r.at) then raise exception 'A newer update was saved after it. Undo that one first' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || r.team_id));
  for x in select * from jsonb_array_elements(coalesce(r.before, '[]'::jsonb)) loop
    if r.kind = 'policies' then kept := kept + save_undo(x, r.id)::int; continue; end if;
    select * into p from team_people where id = (x ->> 'p')::uuid for update;
    if p.id is null then continue; end if;
    b := '{}'; hit := false;
    for k in select jsonb_object_keys(x -> 'a') loop
      if to_jsonb(p) -> k is not distinct from x -> 'a' -> k then b := b || jsonb_build_object(k, x -> 'b' -> k); else hit := true; end if;
    end loop;
    if hit then kept := kept + 1; end if;
    if b <> '{}'::jsonb then
      update team_people t set npn = q.npn, email = q.email, program = q.program, states = q.states, carriers = q.carriers, eterna = nullif(q.eterna, 'null'::jsonb), stats = nullif(q.stats, 'null'::jsonb), updated_at = now()
        from jsonb_populate_record(p, b) q where t.id = p.id;
      if r.kind <> 'calls' then perform team_people_say(p.id, auth.uid(), (select full_name from profiles where id = auth.uid()), 'import', 'Eterna’s update was undone'); end if;
    end if;
    if x ? 'day' then
      delete from team_call_days where person_id = p.id and day = (x ->> 'day')::date and run_id = r.id;
      if found and jsonb_typeof(x -> 'was') = 'object' then insert into team_call_days select * from jsonb_populate_record(null::team_call_days, x -> 'was') on conflict do nothing; end if;
    end if;
  end loop;
  ik := case r.kind when 'calls' then 'agent360' else r.kind end;
  update team_tracker_settings set imports = case when r.prev_import is null or jsonb_typeof(r.prev_import) <> 'object' then imports - ik else imports || jsonb_build_object(ik, r.prev_import) end where team_id = r.team_id;
  update door_runs set status = 'undone', settled_at = now(), settled_by = auth.uid(), before = null, items = '[]' where id = r.id;
  update door_teams set oks = oks - r.kind where team_id = r.team_id;   -- something was wrong: the next 3 wait again
  return jsonb_build_object('kept', kept, 'teams', door_admin());
end; $function$;

CREATE OR REPLACE FUNCTION public.door_save(p_run uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r door_runs; i jsonb; one jsonb; bef jsonb := '[]';
begin
  select * into r from door_runs where id = p_run for update;
  perform pg_advisory_xact_lock(hashtext('team_people:' || r.team_id));
  if r.kind = 'policies' then bef := save_run(r.id); r.items := '[]'; end if;
  for i in select * from jsonb_array_elements(r.items) loop
    one := door_apply(r.team_id, r.kind, r.day, (i ->> 'p')::uuid, i -> 'row', i -> 'words', r.id);
    if one is not null then bef := bef || jsonb_build_array(one); end if;
  end loop;
  update door_runs set status = 'saved', before = bef, prev_import = door_stamp(r.team_id, r.kind, r.at), settled_at = now(), settled_by = auth.uid() where id = r.id;
  if r.kind = 'calls' then perform door_week_news(r.team_id, r.day); end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.door_take(p_team uuid, p_kind text, p_run text, p_day date, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t door_teams; rid uuid; n int := jsonb_array_length(p -> 'items'); st text; x jsonb; word text := case p_kind when 'contracting' then 'contracting' when 'onboarding' then 'onboarding' when 'policies' then 'policy' else 'calls' end;
begin
  select * into t from door_teams where team_id = p_team for update;
  if t.team_id is null or not t.is_on then raise exception 'off' using errcode = 'P0001'; end if;
  st := case when nullif(p ->> 'odd', '') is not null then 'odd' when n > 0 and coalesce((t.oks ->> p_kind)::int, 0) < 3 then 'waiting' else 'saved' end;
  insert into door_runs (team_id, kind, run, day, status, got, odd, items, found, seen, notes)
  values (p_team, p_kind, p_run, p_day, st, coalesce((p ->> 'got')::int, 0), left(nullif(p ->> 'odd', ''), 300), p -> 'items', array(select jsonb_array_elements_text(p -> 'found')::uuid), case when jsonb_typeof(p -> 'seen') = 'array' then array(select jsonb_array_elements_text(p -> 'seen')) end, coalesce(p -> 'notes', '[]'::jsonb))
  on conflict (team_id, kind, run) do nothing returning id into rid;
  if rid is null then return jsonb_build_object('ok', true, 'result', 'already had this run, nothing changed'); end if;
  -- a newer one of the same kind takes the place of one still waiting
  update door_runs set status = 'replaced', settled_at = now(), items = '[]' where team_id = p_team and kind = p_kind and id <> rid and (status = 'odd' or (status = 'waiting' and st <> 'odd'));
  if st <> 'odd' then
    for x in select * from jsonb_array_elements(coalesce(p -> 'asks', '[]'::jsonb)) limit 60 loop
      insert into door_asks as a (team_id, key, name, npn, options, rows) values (p_team, x ->> 'key', left(x ->> 'name', 120), x ->> 'npn', array(select jsonb_array_elements_text(x -> 'options')::uuid), jsonb_build_object(p_kind, jsonb_build_object('day', p_day, 'row', x -> 'row')))
      on conflict (team_id, key, coalesce(npn, '')) do update set options = excluded.options, rows = a.rows || excluded.rows, at = now() where a.status = 'open';
    end loop;
    for x in select * from jsonb_array_elements(coalesce(p -> 'others', '[]'::jsonb)) limit 500 loop
      insert into door_others as o (team_id, key, npn, name, status) values (p_team, x ->> 'key', coalesce(x ->> 'npn', ''), left(x ->> 'name', 120), left(x ->> 'status', 40))
      on conflict (team_id, key, npn) do update set name = excluded.name, status = coalesce(excluded.status, o.status), seen_at = now();
    end loop;
    -- known by name alone, and by name and license number: one line
    delete from door_others o where o.team_id = p_team and (o.seen_at < now() - interval '30 days' or (o.npn = '' and exists (select 1 from door_others z where z.team_id = p_team and z.key = o.key and z.npn <> '')));
    update door_teams set last = last || jsonb_build_object(p_kind, now()), stopped = null where team_id = p_team;
    update door_teams set alerted_at = null where team_id = p_team and not exists (select 1 from jsonb_each_text(last) e where e.value::timestamptz between now() - interval '7 days' and now() - interval '26 hours');
  end if;
  if st = 'saved' then perform door_save(rid);
  elsif st = 'waiting' then perform door_tell(p_team, 'Eterna is ready to update ' || n || case when p_kind = 'policies' then case when n = 1 then ' policy' else ' policies' end when n = 1 then ' person' else ' people' end, 'Look at the ' || word || ' changes and tap Save. After 3 it saves by itself.', 'eterna_ok:' || rid);
  else perform door_tell(p_team, 'An Eterna update looks wrong, so it’s waiting', p ->> 'odd', 'eterna_odd:' || rid); end if;
  return jsonb_build_object('ok', true, 'result', case st when 'saved' then 'saved' when 'waiting' then 'waiting for an OK in Ohvara' else 'held for a look in Ohvara: ' || (p ->> 'odd') end,
    'rows', (p ->> 'got')::int, 'changes', n, 'notes', coalesce(p -> 'notes', '[]'::jsonb));
end; $function$;

CREATE OR REPLACE FUNCTION public.leader_link_apply(p_slug text, p_first text, p_last text, p_email text, p_phone text, p_state text, p_licensed boolean, p_years text, p_note text DEFAULT NULL::text, p_path text DEFAULT NULL::text, p_course_start date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare l leader_links; ld text; src text; p team_people; a team_applications; c recruit_calls; em text := lower(btrim(p_email)); ph text := p_phone;
        nm text; pth text; want text; st text; body text; n int; pid uuid; today date := (now() at time zone 'America/Chicago')::date; move boolean := true;
        crs date := case when not p_licensed then p_course_start end; known boolean := false; other text;
begin
  l := leader_link_live(p_slug);
  if l.slug is null then return jsonb_build_object('ok', false, 'link', false); end if;
  if crs is not null and crs not between today - 180 and today + 180 then crs := null; end if;
  select split_part(btrim(full_name), ' ', 1) into ld from profiles where id = l.leader_id;
  src := ld || '''s link';
  pth := case when p_path in ('licensed', 'getting_licensed', 'team') then p_path when p_licensed then 'licensed' else 'getting_licensed' end;
  want := case when p_licensed then 'contracting' else 'studying' end;
  nm := btrim(coalesce(nullif(name_case(btrim(p_first)), ''), p_first)) || ' ' || btrim(coalesce(nullif(name_case(btrim(p_last)), ''), p_last));

  -- Everyone already here (applicants, members, WhatsApp numbers) is in team_people after this; it also takes the lock.
  perform team_people_sync(l.team_id);
  select x.* into p from team_people x left join profiles f on f.id = x.agent_id
   where x.team_id = l.team_id and (lower(x.email) = em or lower(f.email) = em or sms_e164(x.phone) = ph or sms_e164(f.phone) = ph or ph = any(x.sender_keys))
   order by (lower(x.email) = em or lower(f.email) = em) desc nulls last, (x.out is null) desc, x.created_at limit 1;
  if p.id is null then
    -- the Tracker's own rule: the exact full name joins, when only one person has it and we have no number for them
    select count(*), min(x.id::text)::uuid into n, pid from team_people x
     where x.team_id = l.team_id and x.application_id is null and x.agent_id is null and x.phone is null and team_name_key(x.name) = team_name_key(nm);
    if n = 1 then select * into p from team_people where id = pid; end if;
  end if;
  known := p.id is not null;
  if p.application_id is not null then select * into a from team_applications where id = p.application_id and stage <> 'not_fit' for update; end if;

  if known then
    move := p.out is not null or team_step_no(p.step) < team_step_no('studying');
    st := case when move then want else p.step end;
    if p.handler is not null and p.handler <> l.leader_id then select split_part(btrim(full_name), ' ', 1) into other from profiles where id = p.handler; end if;
  else st := want; end if;

  if a.id is null and p.agent_id is null then
    -- No open application: this one is it. Discord is marked done, so the bot never posts it to the other leaders.
    -- A leftover open row with this email that no record points at (two people merged) is reused, not doubled.
    select * into a from team_applications where team_id = l.team_id and lower(email) = em and status = 'pending' for update;
    if a.id is null then
      insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source, path, utm, stage, stage_at, assigned_to, discord_at)
      values (l.team_id, p_first, p_last, em, ph, upper(btrim(p_state)), p_licensed, p_years, nullif(btrim(coalesce(p_note, '')), ''), '/join/' || l.slug, pth,
              jsonb_build_object('source', src, 'medium', 'leader_link', 'landing', '/join/' || l.slug), st, now(), coalesce(p.handler, l.leader_id), now())
      returning * into a;
    end if;
    if known then update team_people set application_id = a.id where id = p.id and application_id is distinct from a.id;
    else
      insert into team_people (team_id, application_id, name, phone, email, step, step_at, step_dates, handler)
      values (l.team_id, a.id, a.first_name || ' ' || a.last_name, ph, em, st, now(), jsonb_build_object(st, now()), l.leader_id) returning * into p;
    end if;
  elsif a.id is not null then
    if move and a.stage <> st then
      insert into team_application_log (application_id, by_name, kind, from_stage, to_stage) values (a.id, src, 'stage', a.stage, st);
    end if;
    update team_applications set stage = case when move then st else stage end, stage_at = case when move and stage <> st then now() else stage_at end,
           licensed = case when move then p_licensed else licensed end, path = case when move then pth else path end,
           assigned_to = coalesce(assigned_to, l.leader_id), discord_at = coalesce(discord_at, now()) where id = a.id;
  end if;

  update team_people x set
    phone = coalesce(x.phone, ph), email = coalesce(x.email, em), handler = coalesce(x.handler, l.leader_id),
    step = case when move then st else x.step end, step_at = case when move and x.step <> st then now() else x.step_at end,
    step_dates = case when move and x.step <> st then x.step_dates || jsonb_build_object(st, now()) else x.step_dates end,
    dates = case when crs is not null and not x.dates ? 'course_start' then x.dates || jsonb_build_object('course_start', crs) else x.dates end,
    out = null, out_at = null, updated_at = now()
   where x.id = p.id;

  -- What the history says. Anything they typed that differs from what we have is written down, not saved over it.
  body := 'Signed up with ' || src
          || case when known and team_name_key(p.name) <> team_name_key(nm) then '. Typed the name ' || nm else '' end
          || case when known and p.email is not null and lower(p.email) <> em then '. Typed the email ' || em else '' end
          || case when known and sms_e164(p.phone) is not null and sms_e164(p.phone) <> ph then '. Typed the phone ' || ph else '' end;
  if a.id is not null then insert into team_application_log (application_id, by_name, kind, note) values (a.id, nm, 'note', left(body, 1000));
  else perform team_people_say(p.id, null, nm, 'note', body); end if;
  update leader_links set uses = uses + 1 where slug = l.slug;

  -- A call they booked before meeting him: ask him, don't touch it.
  if a.id is not null then
    update recruit_calls set met_by = l.leader_id where application_id = a.id and status = 'booked' and starts_at > now() and met_answer is null returning * into c;
  end if;

  -- One ping, to this leader only (once a day per person, however often they press the button).
  perform notify(l.leader_id, 'team_application', nm || ' signed up with your link',
    case when known then 'Already on your team' || case when team_name_key(p.name) <> team_name_key(nm) then ' as ' || p.name else '' end
                         || ', ' || team_step_word(st) || coalesce(', and ' || other || ' is handling them', '') || '.'
         else upper(btrim(p_state)) || ', ' || team_recruit_path_word(pth) || '. Now at ' || team_step_word(st) || '.' end
    || case when crs > today then ' Course starts ' || to_char(crs, 'Dy, Mon FMDD') || '.' when crs is not null then ' Course started ' || to_char(crs, 'Mon FMDD') || '.' else '' end
    || case when c.id is not null then ' They still have a call booked ' || recruit_when(c.starts_at) || '. Cancel it?' else '' end,
    '/agent/team?tab=agents', true, 'leader_link:' || p.id || ':' || today, jsonb_build_object('person_id', p.id));
  return jsonb_build_object('ok', true, 'link', true, 'first', ld);
end; $function$;

CREATE OR REPLACE FUNCTION public.my_path_stop(p_code uuid)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with x as (update team_path set reminders = false where stop_code = p_code returning 1) select exists (select 1 from x)
$function$;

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
end; $function$;

CREATE OR REPLACE FUNCTION public.recruit_delete_files(p_uid uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(array_agg(f.path), '{}') from team_path w join team_path_files f on f.person_id = w.person_id where w.user_id = p_uid
     and exists (select 1 from profiles where id = p_uid and role::text = 'recruit')
$function$;

CREATE OR REPLACE FUNCTION public.recruit_home(p_tz text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare w team_path := recruit_row(); z text := my_path_zone(p_tz);
begin
  update team_path set opened_at = coalesce(opened_at, now()), expires_at = now() + interval '180 days', tz = coalesce(z, tz), tz_known = tz_known or z is not null where person_id = w.person_id;
  return recruit_view(w.person_id, false);
end; $function$;

CREATE OR REPLACE FUNCTION public.recruit_link(p_id uuid, p_email text DEFAULT NULL::text, p_how text DEFAULT 'email'::text, p_replace boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m jsonb; w team_path; was team_path; raw text; moved boolean; taken uuid;
begin
  if p_how is null or p_how not in ('email', 'copy') then raise exception 'Email or copy' using errcode = 'P0001'; end if;
  select x.* into was from team_path x where x.person_id = p_id and x.team_id = team_tracker_scope();
  if exists (select 1 from team_people p join profiles u on u.id = p.agent_id where p.id = p_id and p.team_id = team_tracker_scope() and u.deleted_at is null) then
    raise exception 'They already sign in to Ohvara as an agent' using errcode = 'P0001', hint = 'agent'; end if;
  m := team_path_make(p_id, p_email, coalesce(p_replace, false));
  select * into w from team_path where person_id = p_id;
  select u.id into taken from profiles u where lower(u.email) = w.email and u.id is distinct from w.user_id and u.deleted_at is null
     and not (u.role::text = 'recruit' and not exists (select 1 from team_path x where x.user_id = u.id)) limit 1;   -- a half-made one of theirs is picked up again
  if taken is not null then raise exception 'Someone already has an account with that email' using errcode = 'P0001', hint = 'email'; end if;
  moved := was.person_id is not null and was.email <> w.email;
  if moved or p_replace then
    -- the old address may be a stranger's: its links stop, and whoever used them is signed out now
    delete from recruit_links where person_id = p_id;
    if w.user_id is not null then delete from auth.sessions where user_id = w.user_id; end if;
  end if;
  update team_path set made_by = auth.uid() where person_id = p_id;
  raw := recruit_link_new(p_id, p_how, auth.uid());
  if p_how = 'copy' then perform team_people_say(p_id, auth.uid(), (select full_name from profiles where id = auth.uid()), 'note', 'Copied their link'); end if;
  return (m - 'token') || jsonb_build_object('link', raw, 'user_id', w.user_id, 'moved', moved, 'leader', (select split_part(btrim(full_name), ' ', 1) from profiles where id = auth.uid()));
end; $function$;

CREATE OR REPLACE FUNCTION public.recruit_link_look(p_raw text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pid uuid; good boolean; h text; p team_people; t text;
begin
  select l.person_id, l.used_at is null and l.expires_at > now(), l.how into pid, good, h from recruit_links l where l.hash = recruit_hash(p_raw);
  if pid is null then select x.person_id, x.user_id is null and x.expires_at > now() into pid, good from team_path x where x.token = p_raw; end if;
  if pid is null then return jsonb_build_object('state', 'bad'); end if;
  select * into p from team_people where id = pid; select name into t from agent_teams where id = p.team_id;
  if team_path_shut(p) or not exists (select 1 from team_tracker_settings where team_id = p.team_id and paths_on) then return jsonb_build_object('state', 'bad'); end if;
  if p.agent_id is not null then
    if not exists (select 1 from team_path w join profiles u on u.id = w.user_id where w.person_id = pid and u.id = p.agent_id and u.role::text = 'agent' and u.is_active and u.deleted_at is null) then return jsonb_build_object('state', 'bad'); end if;
    -- a recruit's link never opens an agent's account; it can still ask for the right one
    if h is distinct from 'agent' or not good then return jsonb_build_object('state', case when recruit_has_pass(pid) then 'signin' else 'old' end); end if;
    return jsonb_build_object('state', 'good', 'agent', true, 'ask', not recruit_has_pass(pid), 'first', split_part(btrim(p.name), ' ', 1), 'team', t);
  end if;
  if not good or h = 'agent' then return jsonb_build_object('state', 'old'); end if;
  return jsonb_build_object('state', 'good', 'first', split_part(btrim(p.name), ' ', 1), 'team', t, 'leader', my_path_me(pid) ->> 'leader', 'hello', (select hello_at is null from team_path where person_id = pid));
end; $function$;

CREATE OR REPLACE FUNCTION public.team_ai_add(p_msg uuid, p_name text, p_phone text DEFAULT NULL::text, p_step text DEFAULT 'studying'::text, p_start text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tid uuid := team_ai_scope(); r jsonb; pid uuid; aid uuid; was jsonb; lim int;
begin
  perform team_ai_mine(tid, p_msg);
  perform pg_advisory_xact_lock(hashtext('team_ai_do:' || p_msg));
  select coalesce((cfg ->> 'bulk_over')::int, 5) into lim from team_ai where team_id = tid;
  if (select count(distinct person_id) from team_ai_actions where message_id = p_msg and status = 'done') >= lim then
    raise exception 'Add them a few at a time: % in one message', lim using errcode = 'P0001', hint = 'bulk';
  end if;
  -- someone who left and comes back: Undo puts them back to "left"
  select team_ai_snap(x.id) into was from team_people x where x.team_id = tid and x.out is not null and (team_name_key(x.name) = team_name_key(p_name) or sms_e164(x.phone) = sms_e164(p_phone)) limit 1;
  r := team_tracker_add(p_name, p_phone, p_step);
  pid := (r ->> 'id')::uuid;
  if p_start is not null then update team_people set dates = dates || jsonb_build_object('course_start', team_tracker_day(p_start)) where id = pid; end if;
  perform team_ai_tag(tid, pid);
  insert into team_ai_actions (team_id, leader_id, message_id, person_id, kind, payload, before, after)
  values (tid, auth.uid(), p_msg, pid, 'add', jsonb_build_object('name', left(p_name, 120)), case when (r ->> 'back')::boolean then was end, team_ai_snap(pid)) returning id into aid;
  return jsonb_build_object('id', aid, 'person', team_ai_person(tid, pid));
end; $function$;

CREATE OR REPLACE FUNCTION public.team_people_same(p_id uuid, p_other uuid, p_same boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tid uuid := team_tracker_scope(); me uuid := auth.uid(); who text; a team_people; b team_people; acct uuid;
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  select * into a from team_people where id = p_id and team_id = tid;
  if a.id is null then raise exception 'That person is already joined' using errcode = 'P0001'; end if;
  select * into b from team_people where team_id = tid and id <> a.id and (id = p_other or agent_id = p_other) order by (id = p_other) desc limit 1;
  if b.id is null then select m.agent_id into acct from agent_team_members m where m.team_id = tid and m.agent_id = p_other; end if;
  if b.id is null and acct is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  if p_same is not true then
    update team_people set not_same = array_append(not_same, coalesce(b.id, acct)), updated_at = now() where id = a.id and not coalesce(b.id, acct) = any(not_same);
    update team_people set not_same = array_append(not_same, a.id), updated_at = now() where id = b.id and not a.id = any(not_same);
    return jsonb_build_object('ok', true, 'same', false);
  end if;
  select full_name into who from profiles where id = me;
  if a.agent_id is not null and coalesce(b.agent_id, acct) is not null then raise exception 'They each have their own account' using errcode = 'P0001'; end if;
  if b.id is null then
    update team_people set agent_id = acct, updated_at = now() where id = a.id;
    perform team_people_say(a.id, me, who, 'note', 'Same person as their Ohvara account');
  else
    if a.application_id is not null and b.application_id is not null then raise exception 'They both applied. Close one of them in Recruiting first' using errcode = 'P0001'; end if;
    perform team_people_merge(b.id, a.id);
    perform team_people_say(b.id, me, who, 'note', 'Same person as ' || a.name);
  end if;
  -- their WhatsApp deals count for the account from now on
  acct := coalesce(b.agent_id, acct, a.agent_id);
  if acct is not null then
    update team_wa_senders set agent_id = acct, linked_by = me, linked_at = now()
     where team_id = tid and sender_key = any(coalesce(a.sender_keys, '{}') || coalesce(b.sender_keys, '{}')) and agent_id is distinct from acct;
  end if;
  return jsonb_build_object('ok', true, 'same', true, 'id', coalesce(b.id, a.id));
end; $function$;

CREATE OR REPLACE FUNCTION public.team_people_sync(p_team uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; pid uuid; oth uuid; n int; tz text := 'America/Chicago';
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || p_team));
  -- a. applicants (not the closed ones)
  for r in select a.*, btrim(a.first_name || ' ' || a.last_name) nm, team_step_of(a.stage, a.path) st from team_applications a
            where a.team_id = p_team and a.stage <> 'not_fit' and not exists (select 1 from team_people p where p.application_id = a.id)
            order by a.created_at loop
    pid := null;
    -- applied again: the same record follows the newer application
    select p.id into pid from team_people p left join team_applications o on o.id = p.application_id
     where p.team_id = p_team and (o.id is null or o.stage = 'not_fit')
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone)) order by p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.application_id is null and team_name_key(p.name) = team_name_key(r.nm);
      if n <> 1 then pid := null; end if;
    end if;
    if pid is not null then
      update team_people set application_id = r.id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email), updated_at = now() where id = pid;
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
    pid := null;
    select p.id into pid from team_people p where p.team_id = p_team and p.agent_id is null
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone) or sms_e164(r.phone) = any(p.sender_keys))
       and not r.agent_id = any(p.not_same) order by p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_key(p.name) = team_name_key(r.nm) and not r.agent_id = any(p.not_same);
      if n <> 1 then pid := null; end if;
    end if;
    if pid is not null then
      update team_people set agent_id = r.agent_id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email), npn = coalesce(npn, r.npn), updated_at = now() where id = pid;
    elsif r.role <> 'leader' then
      -- P1244: licensed as far as we know = Contracting, else Studying. Either is a guess until a leader says so ("Check this").
      insert into team_people (team_id, agent_id, name, phone, email, npn, step, step_at, step_dates)
      select p_team, r.agent_id, btrim(r.nm), r.phone, r.email, r.npn, x.st, r.joined_at, jsonb_build_object(x.st, r.joined_at)
        from (select case when r.npn is not null then 'contracting' else 'studying' end st) x;
    end if;
  end loop;
  -- c. WhatsApp numbers with a name or a deal
  for r in select s.sender_key, s.first_at, nullif(btrim(s.real_name), '') real_name, coalesce(nullif(btrim(s.real_name), ''), nullif(btrim(s.wa_name), '')) nm,
                  team_sender_agent(p_team, s.sender_key) agent
             from team_wa_senders s where s.team_id = p_team
              and (nullif(btrim(s.real_name), '') is not null or exists (select 1 from team_wins w where w.team_id = p_team and w.sender_key = s.sender_key and w.deleted_at is null))
            order by s.first_at loop
    select p.id into pid from team_people p where p.team_id = p_team and r.sender_key = any(p.sender_keys) limit 1;
    if r.agent is not null then
      -- it's someone with an account: their sales already count under it
      if pid is not null and exists (select 1 from team_people x where x.team_id = p_team and x.agent_id = r.agent and x.id <> pid) then
        perform team_people_merge((select x.id from team_people x where x.team_id = p_team and x.agent_id = r.agent), pid);
      elsif pid is not null then update team_people set agent_id = r.agent where id = pid and agent_id is null and not r.agent = any(not_same);
      end if;
      continue;
    end if;
    if pid is null and r.sender_key like '+%' then
      select p.id into pid from team_people p where p.team_id = p_team and sms_e164(p.phone) = r.sender_key order by p.created_at limit 1;
    end if;
    if pid is null and r.real_name is not null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_key(p.name) = team_name_key(r.real_name);
      if n <> 1 then pid := null; end if;
      -- a leader's own second number isn't a new person
      if pid is null and exists (select 1 from profiles f where f.id in (select team_leaders(p_team)) and team_name_key(f.full_name) = team_name_key(r.real_name)) then continue; end if;
    end if;
    -- a WhatsApp-only record was given the exact name of someone already here (a second number): one person
    if pid is not null and r.real_name is not null and exists (select 1 from team_people p where p.id = pid and p.application_id is null and p.agent_id is null and team_name_key(p.name) <> team_name_key(r.real_name)) then
      select count(*), min(p.id::text)::uuid into n, oth from team_people p where p.team_id = p_team and p.id <> pid and team_name_key(p.name) = team_name_key(r.real_name) and not pid = any(p.not_same);
      if n = 1 then perform team_people_merge(oth, pid); continue; end if;
    end if;
    if pid is not null then
      update team_people set sender_keys = array_append(sender_keys, r.sender_key), updated_at = now() where id = pid and not r.sender_key = any(sender_keys);
      -- named since: only for someone we know from WhatsApp alone
      update team_people set name = r.real_name, updated_at = now() where id = pid and application_id is null and agent_id is null and npn is null
         and sender_keys = array[r.sender_key] and r.real_name is not null and confirmed_at is null and name <> r.real_name;
    else
      insert into team_people (team_id, sender_keys, name, phone, step, step_at, step_dates)
      values (p_team, array[r.sender_key], left(coalesce(r.nm, 'WhatsApp number'), 120), case when r.sender_key like '+%' then r.sender_key end,
              'studying', r.first_at, jsonb_build_object('studying', r.first_at));   -- a deal moves them to Selling just below
    end if;
  end loop;
  -- P1244: the same license number, email or phone on two records is one person when the first names
  -- agree too (Ben / Benny), unless a leader said it isn't. A couple can share a phone: other names are left for "Same person?",
  -- because joining can't be undone. The one with the
  -- account stays, then the one who applied, then the older one. Two accounts or two applications are left for a leader.
  for r in select k.id keep, d.id drop_ from team_people k join team_people d on d.team_id = k.team_id and d.id <> k.id
            where k.team_id = p_team and k.out is null and d.out is null
              and (k.npn = d.npn or lower(k.email) = lower(d.email) or sms_e164(k.phone) = sms_e164(d.phone))
              and least(length(split_part(team_name_key(k.name), ' ', 1)), length(split_part(team_name_key(d.name), ' ', 1))) >= 2
              and (starts_with(split_part(team_name_key(k.name), ' ', 1), split_part(team_name_key(d.name), ' ', 1))
                or starts_with(split_part(team_name_key(d.name), ' ', 1), split_part(team_name_key(k.name), ' ', 1)))
              and not d.id = any(k.not_same) and not k.id = any(d.not_same)
              and (k.agent_id is null or d.agent_id is null) and (k.application_id is null or d.application_id is null)
              and ((k.agent_id is not null)::int, (k.application_id is not null)::int, -extract(epoch from k.created_at), k.id::text)
                > ((d.agent_id is not null)::int, (d.application_id is not null)::int, -extract(epoch from d.created_at), d.id::text)
            order by k.created_at loop
    perform team_people_merge(r.keep, r.drop_);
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

CREATE OR REPLACE FUNCTION public.team_tracker_add(p_name text, p_phone text DEFAULT NULL::text, p_step text DEFAULT 'studying'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tid uuid := team_tracker_scope(); me uuid := auth.uid(); who text; nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); p team_people; pid uuid; lead uuid;
begin
  if char_length(nm) not between 2 and 80 then raise exception 'Type their name' using errcode = 'P0001'; end if;
  if team_step_no(p_step) is null then raise exception 'Pick a step' using errcode = 'P0001'; end if;
  if nullif(btrim(coalesce(p_phone, '')), '') is not null and sms_e164(p_phone) is null then raise exception 'That phone number needs 10 digits' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  select full_name into who from profiles where id = me;
  select * into p from team_people x where x.team_id = tid and (team_name_key(x.name) = team_name_key(nm) or sms_e164(x.phone) = sms_e164(p_phone)) order by (x.out is null) desc limit 1;
  if p.id is not null and p.out is null then raise exception '% is already on the Agents list', p.name using errcode = 'P0001'; end if;
  if p.id is not null then
    perform team_tracker_change(p.id, jsonb_build_object('out', null, 'step', p_step));
    return jsonb_build_object('ok', true, 'id', p.id, 'back', true);
  end if;
  select x into lead from team_leaders(tid) x where x = me;
  insert into team_people (team_id, name, phone, step, step_dates, dates, handler, confirmed_at, confirmed_by)
  values (tid, nm, sms_e164(p_phone), p_step, jsonb_build_object(p_step, now()),
          case p_step when 'studying' then jsonb_build_object('course_start', (now() at time zone 'America/Chicago')::date)
                      when 'selling' then jsonb_build_object('live_at', (now() at time zone 'America/Chicago')::date) else '{}'::jsonb end, lead, now(), who) returning id into pid;
  perform team_people_say(pid, me, who, 'step', 'Added at ' || team_step_word(p_step));
  return jsonb_build_object('ok', true, 'id', pid);
end; $function$;
revoke all on function public.team_people_merge(uuid,uuid) from public, anon, authenticated;
grant execute on function public.team_people_merge(uuid,uuid) to service_role;
drop function if exists public.pay_person_joined(uuid,uuid);
drop function if exists public.recruit_delete_other(uuid);
drop function if exists public.recruit_no_portal();
drop function if exists public.team_carrier_join(jsonb,jsonb);
drop function if exists public.team_last_same(text[],text[]);
drop function if exists public.team_name_parts(text);
drop function if exists public.team_name_whole(text);
drop function if exists public.team_names_agree(text[],text[]);
drop function if exists public.team_names_apart(text[],text[]);
drop function if exists public.team_names_both(text[],text[],text[],text[]);
drop function if exists public.team_names_first(text[],text[]);
drop function if exists public.team_names_say(text,text);
drop function if exists public.team_parts_say(text[],text[],boolean);
drop function if exists public.team_path_covered(team_path);
drop function if exists public.team_path_join(team_path,team_path);
drop function if exists public.team_path_own(team_path);
drop function if exists public.team_path_state(team_path);
drop function if exists public.team_people_as(uuid,text,text,text,text,uuid,text[]);
drop function if exists public.team_people_emails(team_people);
drop function if exists public.team_people_found(uuid,text,text);
drop function if exists public.team_people_match(team_people,team_people);
drop function if exists public.team_people_names(team_people);
drop function if exists public.team_people_number(team_people);
drop function if exists public.team_people_typed(team_people);
drop function if exists public.team_phone_office(uuid,text);
drop function if exists public.team_was_by(jsonb);
drop function if exists public.team_was_cut(jsonb,jsonb,boolean);
drop function if exists public.team_was_over(jsonb,jsonb);
drop function if exists public.team_was_settle(jsonb,jsonb);
drop function if exists public.team_name_same(text,text);
drop function if exists public.team_name_letters(text);
alter table public.team_path drop column if exists was;
alter table public.recruit_links drop column if exists for_email;
