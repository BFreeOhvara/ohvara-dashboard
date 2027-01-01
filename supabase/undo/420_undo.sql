-- Takes back 420_p1301_packet.sql: every step is ticked the way it was before, and the door reads what it read before.
-- Stays: who Eterna put on the list, who has them, and what people ticked. Gone: what Eterna wanted fixed, who invited them, the carriers somewhere else, and the leader's three new lines.
begin;
set local lock_timeout = '4s';
drop trigger if exists path_follow_person on public.team_people;

create temp table p1301 on commit drop as select fn, replace(was, E'\r', '') was, replace(now, E'\r', '') now, times, k from (values
    ('public.account_let_go(uuid, profiles, uuid[], text[], text[], text[])', 'eterna = case when npn_ then null else p.eterna end, fixed_at = case when npn_ then null else p.fixed_at end, eterna_kept = case when npn_ then ''{}''::jsonb else p.eterna_kept end, eterna_more = case when npn_ then ''{}''::jsonb else p.eterna_more end where id = p.id;',
      'eterna = case when npn_ then null else p.eterna end where id = p.id;', 1, 1),
    ('public.account_clear_person(uuid,profiles,boolean)', 'eterna = null, fixed_at = null, eterna_kept = ''{}'', eterna_more = ''{}'', eterna_as = ''{}'', eterna_seen = ''{}'',',
      'eterna = null, eterna_as = ''{}'', eterna_seen = ''{}'',', 1, 2),
    ('public.my_path_mail_back(uuid,text)', 'set mails = mails - string_to_array(p_mail, '' ''), mail_at = null',
      'set mails = mails - p_mail, mail_at = null', 1, 3),
    ('public.my_path_mail_take(uuid,text)', 'set mails = mails || (select jsonb_object_agg(k, now()) from unnest(string_to_array(p_mail, '' '')) k), mail_at = now()      -- P1301: more than one thing in it',
      'set mails = mails || jsonb_build_object(p_mail, now()), mail_at = now()', 1, 4),
    ('public.team_people_merge(uuid,uuid,boolean)', '    -- P1301: the later word of each
    fixed_at = greatest(k.fixed_at, d.fixed_at),
    eterna_kept = coalesce((select jsonb_object_agg(z.key, z.at) from (select e.key, max((e.value #>> ''{}'')::timestamptz) at from (select * from jsonb_each(k.eterna_kept) union all select * from jsonb_each(d.eterna_kept)) e group by e.key) z), ''{}''::jsonb),
    eterna_more = d.eterna_more || k.eterna_more || case when d.eterna_more ->> ''out_at'' > coalesce(k.eterna_more ->> ''out_at'', '''') then jsonb_build_object(''outside'', d.eterna_more -> ''outside'', ''out_at'', d.eterna_more -> ''out_at'') else ''{}''::jsonb end,
    eterna_as = array(select distinct v from unnest(k.eterna_as || d.eterna_as) v),',
      '    eterna_as = array(select distinct v from unnest(k.eterna_as || d.eterna_as) v),', 1, 5),
    ('public.my_way_save(jsonb,text)', '  if p_change ? ''fixed'' and not exists (select 1 from team_path x where x.person_id = p.id and x.user_id = p.agent_id and x.way is not null) then      -- P1301: no list on their Overview
    select q.* into p from team_people q where q.id = (fix_mine(auth.uid()) #>> ''{fix,me,id}'')::uuid;
    if p.id is null then raise exception ''Eterna isn''''t waiting for that anymore'' using errcode = ''P0001'', hint = ''again''; end if;
    perform path_say(p.id, jsonb_build_object(''fixed'', p_change -> ''fixed''), split_part(btrim(p.name), '' '', 1) || '' (their page)'', door_today()::text);
    return my_way();
  end if;
  if p.id is null then raise exception ''This is closed now. Open the page again.'' using errcode = ''P0001'', hint = ''out''; end if;',
      '  if p.id is null then raise exception ''This is closed now. Open the page again.'' using errcode = ''P0001'', hint = ''out''; end if;', 1, 6),
    ('public.my_way()', '  if p.id is null then return ''{"on":false}''::jsonb || coalesce(fix_mine(auth.uid()), ''{}''::jsonb); end if;      -- P1301: they sell already, and Eterna wants something fixed',
      '  if p.id is null then return ''{"on":false}''::jsonb; end if;', 1, 7),
    ('public.my_way()', '    if not way_can(p, p.agent_id) then return ''{"on":false}''::jsonb || coalesce(fix_mine(auth.uid()), ''{}''::jsonb); end if;      -- P1301: on the list as selling, and no sale yet',
      '    if not way_can(p, p.agent_id) then return ''{"on":false}''::jsonb; end if;', 1, 8),
    ('public.door_run_undo(uuid)', '  -- P1301: back to the last one that was kept before it
  if r.kind in (''onboarding'', ''contracting'') then
    update team_people q set eterna_kept = case when z.at is null then q.eterna_kept - r.kind else q.eterna_kept || jsonb_build_object(r.kind, z.at) end
      from (select f.id, (select max(o.at) from door_runs o where o.team_id = r.team_id and o.kind = r.kind and o.status = ''saved'' and f.id = any (o.found)) at from unnest(r.found) f(id)) z where q.id = z.id;
  end if;
  perform pay_unapply(r.id);   -- P1284',
      '  perform pay_unapply(r.id);   -- P1284', 1, 9),
    ('public.door_run_undo(uuid)', 'if r.kind in (''contracting'', ''onboarding'') then perform path_unmove(p.id, r.at); end if;',
      'if r.kind = ''contracting'' then perform path_unmove(p.id, r.at); end if;', 1, 10),
    ('public.door_run_undo(uuid)', 'stats = nullif(q.stats, ''null''::jsonb), eterna_more = q.eterna_more, handler = q.handler, eterna_seen =',
      'stats = nullif(q.stats, ''null''::jsonb), eterna_seen =', 1, 11),
    ('public.door_run_undo(uuid)', '    if x ? ''new'' then continue; end if;   -- P1289
    if x ? ''put'' then if not packet_unput(x) then kept := kept + 1; end if; continue; end if;   -- P1301',
      '    if x ? ''new'' then continue; end if;   -- P1289', 1, 12),
    ('public.door_save(uuid)', '  -- P1301: this one is kept, so from here on it''s Eterna''s word about their steps
  if r.kind in (''onboarding'', ''contracting'') then
    update team_people q set eterna_kept = q.eterna_kept || jsonb_build_object(r.kind, r.at) where q.team_id = r.team_id and q.id = any (r.found) and coalesce((q.eterna_kept ->> r.kind)::timestamptz < r.at, true);
  end if;
  -- signed, and not on the contracting page: nothing of theirs changed, so this is what makes their leader''s line look again (path_follow_person)
  if r.kind = ''contracting'' then
    update team_people q set updated_at = now() where q.team_id = r.team_id and q.out is null and q.step <> ''selling'' and q.id <> all (r.found) and packet_stage(q.eterna ->> ''status'') in (''look'', ''ok'') and not contract_moved(q.carriers);
  end if;
  perform team_people_sync(r.team_id);   -- P1289: whoever signed up goes on the row Eterna has for them
  if r.kind = ''onboarding'' then bef := bef || packet_put(r.team_id, r.found); end if;   -- P1301: open and moved lately: on the list',
      '  perform team_people_sync(r.team_id);   -- P1289: whoever signed up goes on the row Eterna has for them', 1, 13),
    ('public.door_apply(uuid,text,date,uuid,jsonb,jsonb,uuid)', 'eterna = n.eterna, stats = n.stats, eterna_more = n.eterna_more, handler = n.handler, eterna_seen =',
      'eterna = n.eterna, stats = n.stats, eterna_seen =', 1, 14),
    ('public.door_apply(uuid,text,date,uuid,jsonb,jsonb,uuid)', 'array[''npn'', ''email'', ''program'', ''states'', ''carriers'', ''eterna'', ''stats'', ''eterna_more'', ''handler'']',
      'array[''npn'', ''email'', ''program'', ''states'', ''carriers'', ''eterna'', ''stats'']', 1, 15),
    ('public.door_apply(uuid,text,date,uuid,jsonb,jsonb,uuid)', 'n.eterna := p.eterna || jsonb_build_object(''at'', p_row -> ''onb'' ->> ''at'');   -- P1289: they came in before that date did
    end if;
    -- P1301: the first day it was signed, and what Eterna wants fixed. The note comes once, when it changed: a run without one leaves the last one as it is.
    st := n.eterna ->> ''status'';
    n.eterna := (n.eterna - ''signed'') || jsonb_strip_nulls(jsonb_build_object(''signed'', case when packet_stage(st) in (''look'', ''ok'') then
      coalesce(p.eterna ->> ''signed'', case when packet_stage(p.eterna ->> ''status'') in (''look'', ''ok'') then p.eterna ->> ''at'' end, n.eterna ->> ''at'') end));
    if st = ''Needs Agent Correction'' then
      fx := case when p_row ->> ''fix'' !~ ''@|\d{7}'' then nullif(left(btrim(p_row ->> ''fix''), 700), '''') end;
      if p.eterna ->> ''status'' is distinct from st then      -- sent back just now. Somebody seen here for the first time: since the day Eterna says
        n.eterna := n.eterna || jsonb_strip_nulls(jsonb_build_object(''fix'', fx, ''asked'', case when p.eterna is null and (n.eterna ->> ''at'')::date < (at_ at time zone ''America/Chicago'')::date then ((n.eterna ->> ''at'')::date + time ''12:00'') at time zone ''America/Chicago'' else at_ end));
      elsif fx is not null and fx is distinct from p.eterna ->> ''fix'' then      -- other words: Eterna asks again. The first words we get for somebody it waits for already aren''t new
        n.eterna := n.eterna || jsonb_build_object(''fix'', fx) || case when p.eterna ? ''fix'' then jsonb_build_object(''asked'', at_) else ''{}''::jsonb end;
      elsif fx is null and p_row ? ''noFix'' and p.eterna ? ''fix'' then n.eterna := (n.eterna - ''fix'') || jsonb_build_object(''asked'', at_); end if;      -- other words, with something in them that stays out
    end if;
    if btrim(p_row ->> ''upline'') ~ ''^[^<>"@]{2,120}$'' and btrim(p_row ->> ''upline'') is distinct from p.eterna_more ->> ''upline'' then
      n.eterna_more := n.eterna_more || jsonb_build_object(''upline'', btrim(p_row ->> ''upline''));
      if upline_free(p) then n.handler := upline_run(p_run, p_team, n.eterna_more ->> ''upline''); end if;      -- who invited them is their leader, when it''s clear who that is
    end if;',
      'n.eterna := p.eterna || jsonb_build_object(''at'', p_row -> ''onb'' ->> ''at'');   -- P1289: they came in before that date did
    end if;', 1, 16),
    ('public.door_apply(uuid,text,date,uuid,jsonb,jsonb,uuid)', '    n.carriers := cars;
    if p_row ->> ''outside'' ~ ''^\d{1,2}$'' and (p.eterna_more ->> ''outside'')::int is distinct from (p_row ->> ''outside'')::int then n.eterna_more := n.eterna_more || jsonb_build_object(''outside'', (p_row ->> ''outside'')::int, ''out_at'', at_) || case when (p_row ->> ''outside'')::int > 0 then ''{"had":true}''::jsonb else ''{}''::jsonb end; end if;      -- P1301: carriers they still have somewhere else',
      '    n.carriers := cars;', 1, 17),
    ('public.door_apply(uuid,text,date,uuid,jsonb,jsonb,uuid)', 'b jsonb := ''{}''; a jsonb := ''{}''; k text; fx text; at_ timestamptz := coalesce((select z.at from door_runs z where z.id = p_run), now());      -- P1301
       ',
      'b jsonb := ''{}''; a jsonb := ''{}''; k text;', 1, 18),
    ('public.eterna_set(uuid,text)', 'update team_people set out = ''eterna'', out_at = null, followed_at = null, eterna_more = eterna_more || ''{"stay":true}''::jsonb, updated_at = now() where id = p.id;      -- P1301: and Eterna doesn''t put them back on',
      'update team_people set out = ''eterna'', out_at = null, followed_at = null, updated_at = now() where id = p.id;', 1, 19),
    ('public.path_say(uuid,jsonb,text,text)', '  -- P1301: they changed what Eterna sent back. It''s Eterna''s turn then; still there three days later, and it asks again
  if c ? ''fixed'' then
    if jsonb_typeof(c -> ''fixed'') is distinct from ''boolean'' then raise exception ''Nothing to change'' using errcode = ''P0001''; end if;
    if p.eterna ->> ''status'' is distinct from ''Needs Agent Correction'' then raise exception ''Eterna isn''''t waiting for that anymore'' using errcode = ''P0001'', hint = ''again''; end if;
    update team_people set fixed_at = case when (c ->> ''fixed'')::boolean then now() end, updated_at = now() where id = p.id;
    perform team_people_say(p.id, null, p_page, ''note'', case when (c ->> ''fixed'')::boolean then ''Fixed what Eterna asked for'' else ''Didn’t fix what Eterna asked for yet'' end);
  end if;
  if c ? ''mail_again'' then',
      '  if c ? ''mail_again'' then', 1, 20),
    ('public.recruit_change(uuid,jsonb,text,text)', '''{signed,ask,remind,answer,states,mail_again,unstuck,fixed}''::text[]',
      '''{signed,ask,remind,answer,states,mail_again,unstuck}''::text[]', 1, 21),
    ('public.recruit_change(uuid,jsonb,text,text)', 'in (''expectations'', ''contracts'', ''old_contracts'', ''eterna_form'', ''eterna_sign''))',
      'in (''expectations'', ''contracts'', ''old_contracts''))', 1, 22),
    ('public.recruit_change(uuid,jsonb,text,text)', '''{signed,ask,remind,answer,mail_again,unstuck,fixed}''::text[]',
      '''{signed,ask,remind,answer,mail_again,unstuck}''::text[]', 1, 23),
    ('public.team_tracker_change(uuid,jsonb)', '"signoff":["Final sign-off","signoff_at"],"eterna_form":["Fill in Eterna’s form"],"eterna_sign":["Sign Eterna’s agreement"]}'';',
      '"signoff":["Final sign-off","signoff_at"]}'';', 1, 24),
    ('public.my_path_save(text,jsonb,text)', '"sign_off":["Signed up for the Eterna sign off","signoff_session_at"],"eterna_form":["Fill in Eterna’s form"],"eterna_sign":["Sign Eterna’s agreement"]}'';',
      '"sign_off":["Signed up for the Eterna sign off","signoff_session_at"]}'';', 1, 25),
    ('public.door_for(uuid)', 'from o group by o.ask, o.nm, o.which, o.pages) z), ''[]''::jsonb), ''uplines'', upline_asks(p_team)) end from door_teams d',
      'from o group by o.ask, o.nm, o.which, o.pages) z), ''[]''::jsonb)) end from door_teams d', 1, 26),
    ('public.door_ctx(uuid,text,text)', '''eterna'', eterna, ''more'', eterna_more, ''as'', to_jsonb(eterna_as),',
      '''eterna'', eterna, ''as'', to_jsonb(eterna_as),', 1, 27),
    ('public.my_eterna()', '''status'', p.eterna ->> ''status'', ''since'', p.eterna ->> ''at'', ''fix'', case when p.eterna ->> ''status'' = ''Needs Agent Correction'' then p.eterna ->> ''fix'' end) end,',
      '''status'', p.eterna ->> ''status'', ''since'', p.eterna ->> ''at'') end,', 1, 28),
    ('public.eterna_people_json(uuid)', '''gone'', q.eterna_gone, ''upline'', q.eterna_more ->> ''upline'', ''lead'', (select u.full_name from profiles u where u.id = q.handler and u.deleted_at is null), ''only'',',
      '''gone'', q.eterna_gone, ''only'',', 1, 29),
    ('public.eterna_person(uuid)', '''eterna'', p.eterna - ''{fix,asked,signed}''::text[], ''packet'', packet_json(p), ''upline'', p.eterna_more ->> ''upline'', ''calls'',',
      '''eterna'', p.eterna, ''calls'',', 1, 30),
    ('public.team_tracker()', '''people'', team_people_json(tid),
    -- P1301: what Eterna wants fixed, in its own words. Only here, for their leaders
    ''fixes'', coalesce((select jsonb_object_agg(p.id, p.eterna ->> ''fix'') from team_people p where p.team_id = tid and p.out is null and p.eterna ->> ''status'' = ''Needs Agent Correction'' and p.eterna ? ''fix''), ''{}''::jsonb), ''door'', door_for(tid),',
      '''people'', team_people_json(tid), ''door'', door_for(tid),', 1, 31),
    ('public.team_people_json(uuid)', '''imported_at'', p.imported_at, ''eterna'', p.eterna - ''{fix,asked,signed}''::text[], ''packet'', packet_json(p, (select path_eterna(p_team))) - ''fix'', ''calls'', door_calls_json(p.id),',
      '''imported_at'', p.imported_at, ''eterna'', p.eterna, ''calls'', door_calls_json(p.id),', 1, 32),
    ('public.my_path_mail_list(timestamptz)', 'my_path_me(w.person_id) || jsonb_build_object(''done'', (select coalesce(jsonb_object_agg(e.k, jsonb_build_object(''at'', e.v ->> ''at'')), ''{}''::jsonb) from jsonb_each(coalesce(w.done, ''{}''::jsonb) || p.done) e(k, v)),      -- P1301: with the day, so a step that''s open again is open in the email too
           ''fix_new'', coalesce(p.eterna ->> ''status'' = ''Needs Agent Correction'' and (p.eterna ->> ''asked'')::timestamptz >= (select x.packet_at from app_settings x where x.id = 1), false), ''pace'', w.pace,',
      'my_path_me(w.person_id) || jsonb_build_object(''pace'', w.pace,', 1, 33),
    ('public.my_path_view(text,text)', '''{carriers,read_at,flow,turns,turn_who,held,packet}''::text[]',
      '''{carriers,read_at,flow,turns,turn_who,held}''::text[]', 1, 34),
    ('public.my_path_me(uuid)', '''flow'', w.auto_at is not null, ''packet'', packet_json(p), ''turns'', path_turns_json(p.id),',
      '''flow'', w.auto_at is not null, ''turns'', path_turns_json(p.id),', 1, 35),
    ('public.path_turns_sync(uuid,boolean)', 'when top.key = ''vtr'' then ''It’s your turn. VTR needs it 7 days before training.'' when top.key = ''fix'' then ''What they want changed is under Needs you.'' when top.key = ''relink'' then ''They’ve been on Eterna’s form for 10 days or more.'' when top.key = ''late'' or top.key = ''sign'' and path_eterna(p.team_id) then ''Bring them to Eterna’s contracting call.''',
      'when top.key = ''vtr'' then ''It’s your turn. VTR needs it 7 days before training.''', 1, 36),
    ('public.path_turns_now(team_people)', '  d := coalesce(w.done, ''{}''::jsonb) || p.done;
  -- P1301: Eterna sent their form back, its link may have run out, or they signed and no carrier moves. Also for somebody who has no page yet
  select t.key, t.note, t.since into key, note, since from packet_turn(p, packet_json(p), d, (s.imports -> ''contracting'' ->> ''at'')::timestamptz) t;
  if key is not null then return next; end if;
  note := null; since := null;
  if w.person_id is null then return; end if;',
      '  if w.person_id is null then return; end if;
  d := coalesce(w.done, ''{}''::jsonb) || p.done;', 1, 37)
  ) v(fn, was, now, times, k);
do $do$
declare f record; r record; d text; n int; crlf boolean;
begin
  for f in select fn from p1301 group by fn order by min(k) loop
    d := pg_get_functiondef(to_regprocedure(f.fn));
    if d is null then raise exception 'P1301: % isn''t there', f.fn; end if;
    crlf := position(E'\r\n' in d) > 0;      -- one of them has the line ends of Windows: it keeps them, so the undo gives back the very same text
    d := replace(d, E'\r', '');
    for r in select * from p1301 where fn = f.fn order by k loop
      n := (length(d) - length(replace(d, r.was, ''))) / length(r.was);
      if n = 0 and position(r.now in d) > 0 then continue; end if;      -- back already
      if n <> r.times then raise exception 'P1301: % says something else now (% found, % wanted): %', f.fn, n, r.times, left(r.was, 90); end if;
      d := replace(d, r.was, r.now);
    end loop;
    execute case when crlf then replace(d, E'\n', E'\r\n') else d end;
  end loop;
end $do$;
drop table p1301;

CREATE OR REPLACE FUNCTION public.team_steps_rows(p team_people)
 RETURNS TABLE(i integer, k text, words text, leader boolean, waits boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with steps (i, k, words, who, portal, tracker, day) as (values
    (1, 'info', 'Your info', null, 99, null, null),
    (2, 'new_email', 'A new email just for insurance', null, 99, null, null),
    (3, 'course_start', 'Start the course', 'new', 3, 3, 'course_start'),
    (4, 'chapters', '12 chapters', 'new', 3, null, null),
    (5, 'course_exam', 'Course exam and certificate', 'new', 3, null, null),
    (6, 'exam_booked', 'Book the exam', 'new', 4, 3, 'exam_at'),
    (7, 'exam_passed', 'Pass the exam', 'new', 4, 4, null),
    (8, 'fingerprints_booked', 'Book fingerprints', null, null, 5, 'fingerprints_at'),
    (9, 'license', 'Buy the state license', 'new', 6, 5, 'license_at'),
    (10, 'npn_applied', 'Apply for the NPN', null, null, 5, 'npn_applied_at'),
    (11, 'fingerprints_done', 'Get fingerprints done', null, null, 6, null),
    (12, 'npn_issued', 'NPN issued', null, 99, 6, 'npn_at'),
    (13, 'eo', 'E&O insurance', null, 99, null, null),
    (14, 'aml', 'AML training', null, 99, null, null),
    (15, 'profile', 'Finish your profile', null, 99, null, null),
    (16, 'before', 'Your last agency', 'licensed', 7, null, null),
    (17, 'groups', 'Join Discord and WhatsApp', null, 99, null, null),
    (18, 'eterna', 'Onboard in Eterna', null, 7, 7, 'eterna_at'),
    (19, 'vtr', 'Fill out VTR’s form', null, 7, 7, null),
    (20, 'contracts', 'Sign your carrier contracts', null, 7, null, null),
    (21, 'old_contracts', 'End your old contracts', 'past', 7, null, null),
    (22, 'prework', 'Finish Academy pre-work', null, 9, 8, null),
    (23, 'expectations', 'Sign Expectations', null, 9, 8, null),
    (24, 'carrier_proof', 'Upload carrier proof', null, 9, 8, null),
    (25, 'academy_exam', 'Pass the Academy exam, 80%+', null, 9, 8, null),
    (26, 'roleplay', 'Roleplay: 3 to 5 short a day, 2 recordings reviewed', null, null, 8, null),
    (27, 'crm', 'Set up CRM + Dialpad', null, 9, 9, null),
    (28, 'upline', 'Send Eterna the upline form', null, 9, 9, null),
    (29, 'orientation', 'Register for orientation (by Mon 9 AM ET)', null, 9, 9, 'orientation_at'),
    (30, 'states', 'Get your states', null, 9, 9, null),
    (31, 'state_proof', 'Upload state proof', null, 9, 9, null),
    (32, 'mocks', 'Pass 8 mock calls (80+ on 1 to 7, 70+ on 8)', null, 9, 9, null),
    (33, 'recordings', '6 practice recordings', null, 9, null, null),
    (34, 'sign_off', 'New Agent Sign Off', null, 9, null, null),
    (35, 'signoff', 'Final sign-off', null, null, 9, 'signoff_at')),
  me as (select w.person_id is not null portal, coalesce(w.done, '{}'::jsonb) || p.done d, team_step_no(p.step) n, coalesce(recruit_old_contracts(w), false) past,
                w.person_id is not null and path_licensed(p) licensed,
                (select count(*) from jsonb_array_elements(case when jsonb_typeof(w.course -> 'list') = 'array' then w.course -> 'list' else '[]'::jsonb end) c where c ->> 'end' is not null) chapters,
                jsonb_array_length(coalesce(p.carriers, '[]'::jsonb)) > 0 carriers, coalesce(p.done ? 'signoff' or p.dates ->> 'signoff_at' is not null, false) signed,
                contract_state(p.carriers, t.rules, (now() at time zone coalesce(w.tz, 'America/Chicago'))::date) cs, contract_ready(p.carriers, t.rules) ready, path_eterna(p.team_id) eterna,
                (select count(distinct x) from unnest(p.states) x where case when jsonb_typeof(t.rules -> 'states') = 'array' then t.rules -> 'states' ? x else x = any ('{AL,AZ,CO,FL,GA,MD,MI,MS,NV,NM,NC,OH,PA,SC,TN,TX,VA}') end)
                  >= coalesce((t.rules ->> 'states_now')::int, 10) states
           from (select 1) one left join team_path w on w.person_id = p.id left join team_tracker_settings t on t.team_id = p.team_id),
  o as (select s.i, s.k, case when me.portal and s.k = 'npn_issued' then 'NPN on file' when s.k = 'eterna' and not me.eterna then 'Start their carrier contracts' else s.words end words, me.cs, me.ready
          from steps s, me
         where me.n <= case when me.portal then s.portal else s.tracker end
           and case s.who when 'new' then not me.licensed when 'licensed' then me.licensed when 'past' then me.past else true end
           -- only for a team that has Eterna
           and (me.eterna or s.k <> all ('{vtr,prework,expectations,carrier_proof,academy_exam,crm,upline,orientation,state_proof,recordings,sign_off}'::text[]))
           -- ticked or dated. With a portal "NPN issued" isn't enough: contracts and Make an agent need the number itself. What Eterna says about their contracts beats a tick.
           and not (not (me.portal and s.k = 'npn_issued') and s.k <> 'contracts' and (me.d ? s.k or p.dates ->> s.day is not null and not (me.portal and s.k = 'course_start')))
           and not case s.k when 'chapters' then me.chapters >= 12 when 'npn_issued' then p.npn is not null when 'eterna' then me.carriers when 'vtr' then me.carriers when 'states' then me.states
                            when 'contracts' then case me.cs when 'hand' then me.d ? 'contracts' else me.cs in ('signed', 'met') end
                            when 'prework' then me.d ?| array['expectations', 'carrier_proof', 'academy_exam'] when 'carrier_proof' then me.d ? 'academy_exam' when 'upline' then team_form_in(p) when 'sign_off' then me.signed
                            when 'recordings' then me.signed or me.d ? 'sign_off' or me.d ?& array['rec_script', 'rec_ssn', 'rec_bank', 'rec_think', 'rec_family', 'rec_paper'] else false end)
  select o.i, o.k, o.words, o.k in ('eterna', 'vtr', 'upline', 'mocks'),
         case o.k when 'contracts' then o.cs = 'soon' when 'carrier_proof' then not o.ready when 'academy_exam' then not o.ready and exists (select 1 from o x where x.k = 'carrier_proof')
                  when 'upline' then exists (select 1 from o x where x.k = 'academy_exam') when 'orientation' then exists (select 1 from o x where x.k = 'upline') else false end
    from o $function$
;

CREATE OR REPLACE FUNCTION public.path_turn_words(p_key text, p_note text, p_name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case when p_key = 'stuck' then n || ' is stuck: ' || coalesce(p_note, 'something’s in the way')
              when p_key like 'need:%' then n || ' asks for ' || coalesce(path_need_kinds() -> substr(p_key, 6) ->> 1, 'something')
              when p_key like 'no:%' then substr(p_key, 4) || ' said no to ' || n || coalesce(': ' || p_note, '')
              when p_key = 'who' then 'Is this ' || n || '? They signed up with ' || coalesce(p_note, 'another email')
              when p_key = 'sign' then n || ' still hasn’t signed ' || coalesce(p_note, 'a carrier contract')
              when p_key = 'eterna' then 'Start ' || n || '’s carrier contracts' when p_key = 'vtr' then 'Fill out VTR’s form for ' || n when p_key = 'upline' then 'Send Eterna your form for ' || n
              when p_key = 'mocks' then n || ' is ready for the 8 practice calls' when p_key = 'cleared' then n || ' is ready to be cleared for calls' when p_key = 'agent' then 'Make ' || n || ' an agent' end
    from (select coalesce(nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), ''), 'They') n) x $function$
;

CREATE OR REPLACE FUNCTION public.path_turn_rank(p_key text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case when p_key = 'stuck' then 0 when p_key like 'need:%' or p_key = 'who' then 1 when p_key like 'no:%' then 2 when p_key = 'sign' then 4 else 3 end $function$
;

CREATE OR REPLACE FUNCTION public.path_turns_json(p_person uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_object_agg(t.key, jsonb_strip_nulls(jsonb_build_object('since', t.since, 'asked_at', t.asked_at, 'note', case when t.key = 'stuck' then t.note end))), '{}'::jsonb) from path_turns t
   where t.person_id = p_person and t.seen_at is null and t.key <> 'sign' and t.key not like 'no:%' $function$
;

CREATE OR REPLACE FUNCTION public.turn_seen(p_person uuid, p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare ghost_ boolean := public.ghost_guard(); tid uuid := team_tracker_scope();
begin
  update path_turns set seen_at = now() where person_id = p_person and team_id = tid and key = p_key and seen_at is null and (key like 'no:%' or key = 'sign');
  return my_turns();
end $function$
;

CREATE OR REPLACE FUNCTION public.my_turns()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when t.id is null or not coalesce((select s.paths_on from team_tracker_settings s where s.team_id = t.id), false) then '{"on":false}'::jsonb
              else jsonb_build_object('on', true, 'eterna', path_eterna(t.id), 'rows', coalesce((select jsonb_agg((r - 'leader_id') || jsonb_build_object('mine', coalesce((r ->> 'leader_id')::uuid = real_me(), false)) order by i) from jsonb_array_elements(path_turns_open(t.id)) with ordinality z(r, i)), '[]'::jsonb)) end
    from (select coalesce(team_recruit_team(), case when is_admin() then agent_team_ours() end) id) t $function$
;

CREATE OR REPLACE FUNCTION public.path_move(p_person uuid, p_up boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p team_people; w team_path; s team_tracker_settings; d jsonb; to_ text; why text; at_ timestamptz; up boolean := coalesce(p_up, false); i int; z text; snap jsonb; eod interval;
begin
  for i in 1 .. 4 loop
    select * into p from team_people where id = p_person;
    if p.id is null or p.out is not null or team_path_shut(p) or p.step not in ('passed', 'npn', 'contracting', 'academy') then return; end if;
    select * into s from team_tracker_settings where team_id = p.team_id;
    if not coalesce(s.paths_on, false) then return; end if;
    select * into w from team_path where person_id = p.id;
    d := coalesce(w.done, '{}'::jsonb) || p.done; to_ := null; at_ := null; z := coalesce(my_path_zone(w.tz), 'America/Chicago');
    if p.step in ('passed', 'npn') and nullif(btrim(p.npn), '') is not null then
      to_ := 'contracting'; why := 'their license number is in'; eod := case when p.step_dates ? to_ then '0' else '23:59' end;
      at_ := greatest((d -> 'npn_issued' ->> 'at')::timestamptz, (left(p.dates ->> 'npn_at', 10)::date + eod) at time zone z);
    elsif p.step = 'passed' and d ? 'license' then
      to_ := 'npn'; why := 'they bought their license'; at_ := (d -> 'license' ->> 'at')::timestamptz;
    elsif p.step = 'contracting' and (d ? 'eterna' or p.dates ->> 'eterna_at' is not null or jsonb_array_length(coalesce(p.carriers, '[]'::jsonb)) > 0) and not (coalesce(recruit_old_contracts(w), false) and not d ? 'old_contracts') and path_eterna(p.team_id)
          and (case contract_state(p.carriers, s.rules, (now() at time zone z)::date) when 'hand' then d ? 'contracts' when 'signed' then true when 'met' then true else false end) then
      to_ := 'academy'; why := 'nothing is left for them to sign'; eod := case when p.step_dates ? to_ then '0' else '23:59' end;
      at_ := greatest((d -> 'contracts' ->> 'at')::timestamptz, (d -> 'old_contracts' ->> 'at')::timestamptz, (d -> 'eterna' ->> 'at')::timestamptz,
                      (select max((left(greatest(x ->> 'at', x ->> 'on', x ->> 'signed'), 10)::date + eod) at time zone z) from jsonb_array_elements(coalesce(p.carriers, '[]'::jsonb)) x));
    elsif p.step = 'academy' and d ? 'academy_exam' then
      to_ := 'signoff'; why := 'they passed the Academy exam'; at_ := (d -> 'academy_exam' ->> 'at')::timestamptz;
    end if;
    if to_ is null or not (up or coalesce(at_ >= p.step_at, false)) then return; end if;
    -- with an application, Recruiting's own line says the step (licensed_step)
    if p.application_id is not null then perform team_people_say(p.id, null, 'Ohvara', 'note', 'Moved by itself: ' || why);
    else perform team_people_say(p.id, null, 'Ohvara', 'step', team_step_word(p.step) || ' → ' || team_step_word(to_) || '. Moved by itself: ' || why); end if;
    snap := team_own_snap(p.id) - 'c';
    perform licensed_step(p.id, to_, 'Ohvara');
    -- their own answer brought this on: taking the answer back takes the step back too (team_own_undo compares with what it left behind)
    update team_own_asks set back = jsonb_set(back, '{after}', team_own_snap(p.id)) where person_id = p.id and back is not null and (back -> 'after') - 'c' = snap;
    up := true;
  end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.path_unmove(p_person uuid, p_since timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p team_people; d jsonb; was timestamptz;
begin
  select * into p from team_people where id = p_person;
  if p.step is distinct from 'academy' or p.step_at < p_since or not exists (select 1 from team_people_log l where l.person_id = p.id and l.text like '%Moved by itself: nothing is left for them to sign' and l.at between p.step_at - interval '2 seconds' and p.step_at + interval '2 seconds') then return; end if;
  d := coalesce((select w.done from team_path w where w.person_id = p.id), '{}'::jsonb) || p.done;
  if (case contract_state(p.carriers, (select s.rules from team_tracker_settings s where s.team_id = p.team_id), (now() at time zone 'America/Chicago')::date) when 'hand' then d ? 'contracts' when 'signed' then true when 'met' then true else false end) then return; end if;
  was := coalesce((p.step_dates ->> 'contracting')::timestamptz, p.step_at);
  perform licensed_step(p.id, 'contracting', 'Ohvara');
  update team_people set step_at = was, step_dates = (step_dates - 'academy') || jsonb_build_object('contracting', coalesce(p.step_dates -> 'contracting', to_jsonb(was))) where id = p.id;
end $function$
;

CREATE OR REPLACE FUNCTION public.path_follow()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare id_ uuid; up boolean := false;
begin
  begin
    if tg_table_name = 'team_people' then
      id_ := new.id;
      if tg_op = 'UPDATE' then up := coalesce(team_step_no(new.step) > team_step_no(old.step), false); end if;
    else id_ := new.person_id; end if;
    perform path_move(id_, up); perform path_turns_sync(id_);
  exception when others then raise warning 'path_follow %: %', id_, sqlerrm; end;
  return null;
end $function$
;

drop function if exists public.fix_mine(uuid), public.packet_signed(team_people,team_path,jsonb,jsonb,date), public.packet_turn(team_people,jsonb,jsonb,timestamptz), public.packet_put(uuid,uuid[]), public.packet_unput(jsonb), public.upline_answer(text,uuid), public.upline_asks(uuid), public.upline_free(team_people), public.upline_run(uuid,uuid,text), public.upline_one(uuid,text), public.upline_who(uuid,text), public.upline_key(text),
  public.packet_done(jsonb,jsonb,jsonb,text), public.packet_no(jsonb,jsonb,jsonb,text), public.packet_says(jsonb,jsonb,text), public.packet_json(team_people,boolean), public.contract_moved(jsonb), public.packet_stage(text);
delete from public.path_turns where key in ('fix', 'relink', 'late');
-- the words Eterna wrote go too: what reads this from here on would show them to more people than their leaders
update public.team_people set eterna = eterna - '{fix,asked,signed}'::text[] where eterna ?| array['fix', 'asked', 'signed'];
alter table public.team_people drop column if exists fixed_at, drop column if exists eterna_kept, drop column if exists eterna_more;
alter table public.door_teams drop column if exists uplines;
alter table public.app_settings drop column if exists packet_at;
create constraint trigger path_follow_person after insert or update on public.team_people deferrable initially deferred for each row execute function public.path_follow();
commit;
