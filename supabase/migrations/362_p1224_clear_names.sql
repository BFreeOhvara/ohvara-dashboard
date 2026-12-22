-- 362_p1224_clear_names — two people who could be mixed up (Brayden, Dec 22): Athena names them in full, and when that isn't
-- enough she adds their step or the last 4 of their phone. The check-in never got phones; it now gets those 4 digits and
-- nothing more. The live function with only 'tail' added. Rules: src/lib/athenaWho1224.js named().
CREATE OR REPLACE FUNCTION public.team_ai_tick_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t record; res jsonb := '[]'::jsonb; wk timestamptz := (date_trunc('week', now() at time zone 'America/Chicago')) at time zone 'America/Chicago';
begin
  for t in select a.*, g.name team, g.leader_id owner from team_ai a join agent_teams g on g.id = a.team_id where a.is_on and coalesce(g.active, true) loop
    perform team_people_sync(t.team_id);
    res := res || jsonb_build_object('team_id', t.team_id, 'team', t.team, 'owner', t.owner, 'cfg', t.cfg,
      'rules', coalesce((select rules from team_tracker_settings where team_id = t.team_id), '{}'::jsonb),
      'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'prefs', coalesce(f.prefs, '{}'::jsonb), 'tz', coalesce(f.tz, 'America/Chicago'), 'checked_on', f.checked_on, 'wrapped_on', f.wrapped_on))
                             from profiles p left join team_ai_prefs f on f.leader_id = p.id and f.team_id = t.team_id where p.id in (select team_leaders(t.team_id))), '[]'::jsonb),
      'people', (select coalesce(jsonb_agg(x - 'phone' - 'email' - 'npn' - 'log' || jsonb_build_object('npn', case when x ->> 'npn' is not null then 'yes' end, 'tail', substring(regexp_replace(coalesce(x ->> 'phone', ''), '\D', '', 'g') from '\d{4}$'))), '[]'::jsonb) from jsonb_array_elements(team_people_json(t.team_id)) x),
      'asks', coalesce((select jsonb_agg(jsonb_build_object('key', k.ask_key, 'for_id', k.for_id, 'person_id', k.person_id, 'ask', k.ask, 'status', k.status, 'times', k.times, 'asked_on', k.asked_on, 'next', k.next_on, 'shown', k.shown, 'unsure', k.unsure))
                          from team_ai_asks k where k.team_id = t.team_id and (k.status <> 'closed' or k.asked_on > current_date - 60)), '[]'::jsonb),
      'todos', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'who', d.who, 'text', d.text, 'due', d.due)) from team_ai_todos d
                          where d.team_id = t.team_id and d.remind and d.due is not null and d.pinged_at is null and d.done_at is null), '[]'::jsonb),
      'weeks', (select jsonb_build_object('this', coalesce(sum(s.ap) filter (where s.at >= wk), 0), 'last', coalesce(sum(s.ap) filter (where s.at < wk and s.at >= wk - interval '7 days'), 0))
                  from (select at, ap from team_sales_all(t.team_id) union all select at, ap from team_sender_deals(t.team_id)) s));
  end loop;
  return res;
end; $function$;
revoke execute on function public.team_ai_tick_data() from public, anon, authenticated;
grant execute on function public.team_ai_tick_data() to service_role;

-- The test team's 12 now hold names that sound alike and one with no last name: Kiana Pryor / Kiani Nolan, Josian Stroud / Josiah
-- (no last name). The same function as 361 with those four names changed.
create or replace function public.test_team_fill()
returns void language plpgsql security definer set search_path = public as $$
declare
  tid uuid := test_team_id(); own uuid; two uuid; own_name text; two_name text; tz text := 'America/Chicago';
  d date := (now() at time zone 'America/Chicago')::date; h int := extract(hour from now() at time zone 'America/Chicago');
  dow int := extract(dow from now() at time zone 'America/Chicago'); x jsonb; ago int; at0 timestamptz; prefs jsonb;
  lead_states text[] := array['AL','AZ','CO','FL','GA','MD','MI','MS','NV','NM','NC','OH','PA','SC','TN','TX','VA'];
  ok3 jsonb; ok4 jsonb;
begin
  if tid is null then raise exception 'No test team yet' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  select leader_id into own from agent_teams where id = tid;
  select id into two from profiles where email = 'test-leader-2@ohvara.internal';
  select full_name into own_name from profiles where id = own; select full_name into two_name from profiles where id = two;

  update agent_teams set active = true where id = tid and not active;
  insert into agent_team_members (agent_id, team_id, how, added_by, role) values (own, tid, 'leader', own, 'leader'), (two, tid, 'admin', own, 'leader')
  on conflict (agent_id) do update set team_id = excluded.team_id, role = 'leader';
  update agent_team_members set role = 'leader' where team_id = tid and agent_id = two and role <> 'leader';   -- moving teams makes someone a member first
  insert into team_ai (team_id, is_on, cap_cents) values (tid, true, 500) on conflict (team_id) do update set is_on = true;

  -- what she spent this month stays: the cap has to keep counting
  delete from team_ai_messages where team_id = tid; delete from team_ai_actions where team_id = tid; delete from team_ai_asks where team_id = tid;
  delete from team_ai_todos where team_id = tid; delete from team_ai_prefs where team_id = tid;
  delete from team_people where team_id = tid; delete from team_wins where team_id = tid; delete from team_wa_senders where team_id = tid;
  insert into team_tracker_settings (team_id, rules, imports) values (tid, '{}', jsonb_build_object(
    'contracting', jsonb_build_object('at', now() - interval '1 day', 'by', own_name), 'agent360', jsonb_build_object('at', now() - interval '1 day', 'by', own_name)))
  on conflict (team_id) do update set rules = excluded.rules, imports = excluded.imports, updated_at = now();

  ok3 := jsonb_build_array(jsonb_build_object('name', 'Americo', 'status', 'Completed', 'at', d - 20), jsonb_build_object('name', 'Corebridge', 'status', 'Completed', 'at', d - 18),
                           jsonb_build_object('name', 'Mutual of Omaha', 'status', 'Partial', 'at', d - 20));
  ok4 := ok3 || jsonb_build_array(jsonb_build_object('name', 'Foresters', 'status', 'Completed', 'at', d - 15));

  -- [who, step, days in it, handler (1 = Test Agent, 2 = the second leader), the rest]
  for x in select * from jsonb_array_elements(jsonb_build_array(
    jsonb_build_object('n', 'Tasha Monroe', 'p', 31, 's', 'applied', 'a', 0),
    jsonb_build_object('n', 'Kiana Pryor', 'p', 32, 's', 'call', 'a', 1, 'h', 1),
    -- past the week-2 cutoff, no exam; shares a first name with the one testing today
    jsonb_build_object('n', 'Marcus Dunn', 'p', 33, 's', 'studying', 'a', 17, 'h', 2, 'pct', 35, 'dates', jsonb_build_object('course_start', d - 17), 'did', array['course_start']),
    jsonb_build_object('n', 'Marcus Bell', 'p', 34, 's', 'exam', 'a', 5, 'h', 1, 'pct', 100,
      'dates', jsonb_build_object('course_start', d - 13, 'exam_at', d || 'T09:00'), 'did', array['course_start', 'exam_booked']),
    jsonb_build_object('n', 'Kiani Nolan', 'p', 35, 's', 'exam', 'a', 3, 'h', 2, 'pct', 100,
      'dates', jsonb_build_object('course_start', d - 11, 'exam_at', (d + 1) || 'T14:00'), 'did', array['course_start', 'exam_booked']),
    jsonb_build_object('n', 'Josian Stroud', 'p', 36, 's', 'passed', 'a', 1, 'h', 1, 'pct', 100,
      'dates', jsonb_build_object('course_start', d - 15, 'exam_at', (d - 1) || 'T10:00', 'exam_result', 'passed', 'exam_result_at', d - 1), 'did', array['course_start', 'exam_booked', 'exam_passed']),
    jsonb_build_object('n', 'Simone Hartley', 'p', 37, 's', 'npn', 'a', 6, 'h', 2, 'pct', 100,
      'dates', jsonb_build_object('exam_result', 'passed', 'exam_result_at', d - 9, 'fingerprints_at', d - 7, 'fingerprints_done', d - 7, 'license_at', d - 7, 'npn_applied_at', d - 6),
      'did', array['exam_passed', 'fingerprints_booked', 'fingerprints_done', 'license', 'npn_applied']),
    -- stuck on carriers
    jsonb_build_object('n', 'Josiah', 'p', 38, 's', 'contracting', 'a', 20, 'h', 1, 'npn', '99900038', 'st', 7,
      'dates', jsonb_build_object('npn_at', d - 21, 'eterna_at', d - 20), 'cars', jsonb_build_array(
        jsonb_build_object('name', 'Americo', 'status', 'Sent to Carrier', 'at', d - 16), jsonb_build_object('name', 'Mutual of Omaha', 'status', 'Partial', 'at', d - 18),
        jsonb_build_object('name', 'Corebridge', 'status', 'Sent to Producer', 'at', d - 9), jsonb_build_object('name', 'Ethos', 'status', 'Not Started', 'at', null))),
    jsonb_build_object('n', 'Nadia Voss', 'p', 39, 's', 'academy', 'a', 5, 'h', 2, 'npn', '99900039', 'st', 12, 'cars', ok3,
      'dates', jsonb_build_object('npn_at', d - 24, 'eterna_at', d - 22), 'did', array['state_proof', 'prework', 'expectations'], 'train', array[(d - 3)::text, (d - 4)::text]),
    jsonb_build_object('n', 'Victor Lang', 'p', 40, 's', 'signoff', 'a', 3, 'h', 1, 'npn', '99900040', 'st', 15, 'cars', ok4,
      'dates', jsonb_build_object('npn_at', d - 30, 'eterna_at', d - 28, 'orientation_at', d + 6), 'did', array['crm', 'state_proof', 'prework', 'expectations'], 'train', array[(d - 1)::text, (d - 2)::text, (d - 3)::text, (d - 4)::text, (d - 5)::text]),
    -- selling, and gone quiet
    jsonb_build_object('n', 'Jada Whitfield', 'p', 41, 's', 'selling', 'a', 60, 'h', 2, 'npn', '99900041', 'st', 17, 'cars', ok4,
      'dates', jsonb_build_object('live_at', d - 58), 'stats', jsonb_build_object('close', 19, 'calls', 140, 'm3', 84)),
    jsonb_build_object('n', 'Owen Pratt', 'p', 42, 's', 'selling', 'a', 70, 'h', 1, 'npn', '99900042', 'st', 14, 'cars', ok4,
      'dates', jsonb_build_object('live_at', d - 66), 'stats', jsonb_build_object('close', 11, 'calls', 72, 'm3', 71)))) loop
    ago := (x ->> 'a')::int; at0 := now() - make_interval(days => ago);
    insert into team_people (team_id, name, phone, email, npn, program, step, step_at, step_dates, dates, done, carriers, states, stats, training, course_pct, handler,
                             sender_keys, confirmed_at, confirmed_by, imported_at, created_at)
    values (tid, x ->> 'n', '+151255501' || (x ->> 'p'), lower(replace(x ->> 'n', ' ', '.')) || '@example.com', x ->> 'npn', case when x ? 'npn' then 'Spark' end,
            x ->> 's', at0, jsonb_build_object(x ->> 's', at0), coalesce(x -> 'dates', '{}'),
            coalesce((select jsonb_object_agg(k, jsonb_build_object('at', at0, 'by', own_name)) from jsonb_array_elements_text(x -> 'did') k), '{}'),
            coalesce(x -> 'cars', '[]'), lead_states[1:(x ->> 'st')::int], x -> 'stats', coalesce((select array_agg(k) from jsonb_array_elements_text(x -> 'train') k), '{}'), (x ->> 'pct')::int,
            case x ->> 'h' when '1' then own when '2' then two end,
            case when x ->> 's' = 'selling' then array['+151255501' || (x ->> 'p')] else '{}' end,
            at0, case x ->> 'h' when '2' then two_name else own_name end, case when x ? 'cars' then now() - interval '1 day' end, at0);
  end loop;
  insert into team_people_log (person_id, at, by_name, kind, text)
  select id, step_at, confirmed_by, 'step', 'Moved to ' || team_step_word(step) from team_people where team_id = tid;

  -- sales, on their WhatsApp numbers; already "gone" for Discord, so nothing could post them
  insert into team_wa_senders (team_id, sender_key, real_name, named_via, first_at, last_at)
  select tid, sender_keys[1], name, 'self', step_at, now() from team_people where team_id = tid and step = 'selling';
  insert into team_wins (team_id, source_msg_id, sender_key, sender_name, carrier, ap, posted_at, discord_state)
  select tid, 'TEST-' || gen_random_uuid(), k, w, c, a, now() - make_interval(hours => hrs), 'gone'
    from (values ('+15125550141', 'Jada Whitfield', 'Americo', 1284.00, 2), ('+15125550141', 'Jada Whitfield', 'Mutual of Omaha', 1920.00, 26), ('+15125550141', 'Jada Whitfield', 'Corebridge', 1104.00, 124),
                 ('+15125550141', 'Jada Whitfield', 'Americo', 1560.00, 270), ('+15125550142', 'Owen Pratt', 'Americo', 980.00, 388), ('+15125550142', 'Owen Pratt', 'Foresters', 1340.00, 560)) v(k, w, c, a, hrs);

  -- Her check-in comes right after a reset. Outside her normal hours the test leaders get no quiet time, so that still holds.
  prefs := case when h between 9 and 20 and dow <> 0 then '{}'::jsonb else '{"hour":0,"quiet_from":0,"quiet_to":0,"days":[0,1,2,3,4,5,6]}'::jsonb end;
  insert into team_ai_prefs (team_id, leader_id, prefs, tz) values (tid, own, prefs, tz), (tid, two, prefs, tz);
end; $$;
