-- UNDO for 378_p1246_recruit_portal.sql, made Dec 23 2026 from live's own functions as they were just before it. Run it whole.
--   npx supabase db query --remote=jjextitmbptoaolacocs --yes -f supabase/undo/378_undo.sql     (from a folder that isn't the vault)
-- Puts back: sign-in and sign-up as they were, the 9 functions 378 changed, and who may call what.
-- Recruits are signed out and can't get back in. Keeps (harmless, closed to everyone): the new tables and columns with what recruits
-- saved, and the 'recruit' value from 377 (Postgres can't take one back). Running 378 again after this needs "if not exists" on them.
begin;
set local lock_timeout = '5s';
drop trigger if exists profiles_guard_recruit on public.profiles;
drop trigger if exists profiles_recruit_auth on public.profiles;
drop trigger if exists recruit_auth_role on auth.users;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  colors text[] := array['red', 'blue', 'green', 'yellow'];
  v_role text := new.raw_app_meta_data->>'role';
  v_provider text := new.raw_app_meta_data->>'provider';
  v_pending_role text;
  v_source text;
  v_terms_version text;
  v_terms_accepted_at timestamptz;
  v_hold uuid;
begin
  delete from pending_signups where created_at < now() - interval '1 hour';

  delete from pending_signups where email = lower(new.email)
    returning role, source, terms_version, terms_accepted_at
    into v_pending_role, v_source, v_terms_version, v_terms_accepted_at;
  v_role := coalesce(v_role, v_pending_role);

  -- P1162: Google / Apple from an invite (/join held a spot first). Always a plain agent; the invite's team comes
  -- after, when the page claims it by token as this person (claim-invite claim_oauth).
  -- P1170: a hold made for an email-locked invite goes only to that email (and is taken first); never to another.
  if v_role is null and v_provider in ('google', 'apple') then
    update invite_oauth_holds set used_by = new.id, used_at = now()
     where id = (select id from invite_oauth_holds
                  where used_by is null and expires_at > now()
                    and (email is null or email = lower(new.email))
                  order by (email is null), created_at limit 1 for update skip locked)
    returning id into v_hold;
    if v_hold is not null then
      v_role := 'agent';
      v_source := 'invite';
    end if;
  end if;

  -- P999: Google / Apple, while sign-up is open. Same rules as a sign-up-page account.
  if v_role is null and v_provider in ('google', 'apple')
     and coalesce((select self_signup_open from app_settings where id = 1), false) then
    v_role := 'agent';
    v_source := 'self';
  end if;

  -- P1004: 'admin' only from an owner's admin invite (claim-invite, service role).
  if v_role is null or v_role not in ('agent', 'fulfillment', 'admin') then
    raise exception 'Accounts are made from an invite only' using errcode = '42501';
  end if;
  insert into profiles (id, email, full_name, role, username, avatar_color,
                        signup_source, terms_version, terms_accepted_at)
  values (
    new.id,
    new.email,
    -- P1024: never the email. No name given = 'New user' until the person types theirs.
    coalesce(
      nullif(case when new.raw_user_meta_data->>'full_name' like '%@%' then '' else btrim(new.raw_user_meta_data->>'full_name') end, ''),
      nullif(case when new.raw_user_meta_data->>'name' like '%@%' then '' else btrim(new.raw_user_meta_data->>'name') end, ''),
      'New user'),
    v_role::user_role,
    new.raw_user_meta_data->>'username',
    colors[floor(random() * array_length(colors, 1) + 1)::int],
    coalesce(v_source, 'invite'),
    v_terms_version,
    v_terms_accepted_at
  );
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_path_mail_list(p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('person_id', w.person_id, 'token', w.token, 'stop', w.stop_code, 'email', w.email, 'tz', w.tz, 'mails', w.mails, 'mail_at', w.mail_at,
           'rules', s.rules, 'me', my_path_me(w.person_id))), '[]'::jsonb)
    from team_path w join team_tracker_settings s on s.team_id = w.team_id and s.paths_on join team_people p on p.id = w.person_id
   where w.reminders and w.sent_at is not null and w.expires_at > p_now and not team_path_shut(p) and p.step not in ('applied', 'call', 'selling')
     and case when w.tz_known then extract(hour from p_now at time zone w.tz) between 9 and 19 else extract(hour from p_now at time zone 'America/Chicago') between 11 and 18 end
     and (w.mail_at is null or (w.mail_at at time zone w.tz)::date < (p_now at time zone w.tz)::date)
$function$;

CREATE OR REPLACE FUNCTION public.my_path_quiet(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
                '/agent/team?tab=agents&person=' || x.person_id, false, 'path_quiet:' || x.person_id || ':' || extract(epoch from x.last_)::bigint, jsonb_build_object('team_id', x.team_id, 'person_id', x.person_id)) is not null then n := n + 1; end if;
    end loop;
  end loop;
  return n;
end; $function$;

CREATE OR REPLACE FUNCTION public.my_path_save(p_token text, p_change jsonb, p_tz text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$;

CREATE OR REPLACE FUNCTION public.session_guard()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare sid uuid; hit boolean := false;
begin
  begin
    sid := nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'session_id', '')::uuid;
    if sid is not null then
      hit := exists (select 1 from public.account_devices where session_id = sid and revoked_at is not null);
    end if;
  exception when others then
    hit := false;
  end;
  if hit then
    raise exception 'signed_out_elsewhere'
      using errcode = 'PT401', detail = 'This account was signed in on another device.', hint = 'signed_out_elsewhere';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.team_news_mine()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := auth.uid(); tid uuid := team_news_team(); lead boolean; s team_news_settings; n_people int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if tid is null then return jsonb_build_object('on', false); end if;
  lead := team_news_leads(tid);
  select * into s from team_news_settings where team_id = tid;
  select count(*)::int into n_people from agent_team_members m join profiles p on p.id = m.agent_id and coalesce(p.is_active, true)
   where m.team_id = tid and m.agent_id not in (select team_leaders(tid));
  return jsonb_build_object('on', true, 'leader', lead, 'now', now()) ||
    case when lead then jsonb_build_object('team', tid, 'alerts_left', team_news_alerts_left(tid),
      'discord', s.discord_on and exists (select 1 from agent_teams where id = tid and not is_test)) else '{}'::jsonb end ||
    jsonb_build_object('rows', coalesce((select jsonb_agg(x.j order by x.at desc) from (
      select n.at, jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'picture', n.picture, 'goal', n.goal, 'prize', n.prize, 'by', n.by_name,
               'at', n.at, 'count_from', n.count_from, 'ends_at', n.ends_at, 'ended_at', n.ended_at,
               'read', exists (select 1 from team_news_reads r where r.news_id = n.id and r.profile_id = me),
               'board', case when n.goal is not null then team_news_board(n, me) else '[]'::jsonb end)
             || case when lead then jsonb_build_object('people', n_people, 'discord', n.discord, 'reads', (
                  select count(*) from team_news_reads r join agent_team_members m on m.agent_id = r.profile_id and m.team_id = tid join profiles p on p.id = m.agent_id and coalesce(p.is_active, true)
                   where r.news_id = n.id and r.profile_id not in (select team_leaders(tid)))) else '{}'::jsonb end j
        from team_news n where n.team_id = tid and n.deleted_at is null and n.at > now() - interval '1 year'
       order by n.at desc limit 20) x), '[]'::jsonb));
end; $function$;

CREATE OR REPLACE FUNCTION public.team_path_make(p_id uuid, p_email text DEFAULT NULL::text, p_replace boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$;

CREATE OR REPLACE FUNCTION public.team_path_sent(p_person uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  update team_path set sent_at = now(), mail_at = now(), mails = mails || jsonb_build_object('page', now()) where person_id = p_person
$function$;

CREATE OR REPLACE FUNCTION public.team_paths_json(p_team uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_object_agg(w.person_id, jsonb_build_object('course', w.course, 'said', team_path_said(w.said, p), 'agreed_at', w.agreed_at, 'info', case when w.agreed_at is not null then w.info end,
      'path_link', jsonb_build_object('sent_at', coalesce(w.sent_at, w.made_at), 'mailed', w.sent_at is not null, 'opened_at', w.opened_at, 'email', w.email, 'token', case when w.expires_at > now() then w.token end, 'reminders', w.reminders),
      'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'at', f.at) order by f.at desc) from team_path_files f where f.person_id = w.person_id and f.ready), '[]'::jsonb))), '{}'::jsonb)
    from team_path w join team_people p on p.id = w.person_id where w.team_id = p_team
$function$;

delete from auth.sessions s using public.profiles p where p.id = s.user_id and p.role::text = 'recruit';

do $undo$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in ('recruit_account', 'recruit_auth_role', 'recruit_change', 'recruit_file', 'recruit_file_done', 'recruit_file_new', 'recruit_fill', 'recruit_guard_role', 'recruit_hash', 'recruit_home', 'recruit_info', 'recruit_lead_row', 'recruit_link', 'recruit_link_again', 'recruit_link_back', 'recruit_link_look', 'recruit_link_new', 'recruit_link_use', 'recruit_mail_failed', 'recruit_news', 'recruit_nudge', 'recruit_of_app', 'recruit_open', 'recruit_pace', 'recruit_profile_role', 'recruit_reply', 'recruit_row', 'recruit_save', 'recruit_unclaimed', 'recruit_view') loop execute format('drop function %s', f); end loop;
end $undo$;

grant execute on function public.agency_is_on(text) to public; revoke execute on function public.agency_is_on(text) from anon;

grant execute on function public.agency_product_words(text) to public; revoke execute on function public.agency_product_words(text) from anon;

grant execute on function public.lead_spend_charge_zz_team_pays() to public; revoke execute on function public.lead_spend_charge_zz_team_pays() from anon;

grant execute on function public.agency_member_changed() to public; revoke execute on function public.agency_member_changed() from anon;

do $undo$ begin
  if exists (select 1 from pg_roles where rolname = 'recruit') then
    revoke execute on function public.session_guard() from recruit; revoke usage on schema public from recruit; revoke recruit from authenticator; drop role recruit;
  end if;
end $undo$;
delete from supabase_migrations.schema_migrations where name = '378_p1246_recruit_portal';
notify pgrst, 'reload schema';
commit;
