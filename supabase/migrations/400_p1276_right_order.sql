-- P1276 — One order for every step, and a chapter a day. Only functions change, plus one tick for anyone who already has all the others.
--   * The leader's old last step was two things. "upline" is now only "Eterna has your form": it comes before orientation. "cleared" is new and
--     comes last: it's the one Make an agent looks at, and nobody can tick it while something before it is open.
--   * Orientation can't be picked before that form is in, and its Monday can still be picked while its week runs.
--   * Somebody with their own portal can book the state test early and go on with the course: they stay in Studying until the course exam is done.
--   * New ticks: carrier proof, VTR's form, a headshot (never holds anyone up), and "I have 15 states".
-- The order itself is in src/lib/tracker1223.js (CHECKLIST) and path1234.js (PATH). src/p1276.test.js compares the list below with them.
do $$ begin if to_regprocedure('public.team_own_facts(jsonb, team_people)') is null or to_regprocedure('public.recruit_to_agent(uuid, uuid, integer)') is null then raise exception 'P1276: needs 381 and 390 first'; end if; end $$;

-- Still on the course: they have a portal, they weren't licensed before, and the course exam isn't done (courseOpen).
create or replace function public.team_course_open(p team_people) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_path w where w.person_id = p.id and not w.done ? 'course_exam')
     and coalesce((select a.path from team_applications a where a.id = p.application_id), case when p.npn is not null and not p.dates ? 'course_start' then 'licensed' end, '') <> 'licensed' $$;

-- Eterna has the leader's form. Orientation proves it too, and a leader's own last steps (SHOWN_BY). Never a tap the recruit can make first.
create or replace function public.team_form_in(p team_people) returns boolean language sql immutable set search_path = public as $$
  select p.done ?| array['upline', 'orientation', 'signoff', 'cleared'] or coalesce(p.dates ->> 'orientation_at', p.dates ->> 'signoff_at') is not null $$;

-- What's still open before somebody can be cleared for calls, in order. Whoever has a portal goes by its steps, everybody else by the Tracker's
-- list. portal and tracker = the last Tracker step it's still asked at (99 = always, null = not on that list).
-- Not in here: daily roleplay and the headshot (they never hold up anyone with a portal), and what only the page can tell: whether their state
-- wants fingerprints, and which carriers count. The page and recruit-path check those too, so Make an agent never skips one.
create or replace function public.team_steps_open(p team_people) returns text[] language sql stable security definer set search_path = public as $$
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
    (22, 'prework', 'Finish Academy pre-work', null, null, 8, null),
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
                w.person_id is not null and coalesce((select a.path from team_applications a where a.id = p.application_id), case when p.npn is not null and not p.dates ? 'course_start' then 'licensed' end, '') = 'licensed' licensed,
                (select count(*) from jsonb_array_elements(case when jsonb_typeof(w.course -> 'list') = 'array' then w.course -> 'list' else '[]'::jsonb end) c where c ->> 'end' is not null) chapters,
                jsonb_array_length(coalesce(p.carriers, '[]'::jsonb)) > 0 carriers, coalesce(p.done ? 'signoff' or p.dates ->> 'signoff_at' is not null, false) signed,
                (select count(distinct x) from unnest(p.states) x where case when jsonb_typeof(t.rules -> 'states') = 'array' then t.rules -> 'states' ? x else x = any ('{AL,AZ,CO,FL,GA,MD,MI,MS,NV,NM,NC,OH,PA,SC,TN,TX,VA}') end)
                  >= coalesce((t.rules ->> 'states_now')::int, 10) states
           from (select 1) one left join team_path w on w.person_id = p.id left join team_tracker_settings t on t.team_id = p.team_id)
  select coalesce(array_agg(case when me.portal and s.k = 'npn_issued' then 'NPN on file' else s.words end order by s.i), '{}')
    from steps s, me
   where me.n <= case when me.portal then s.portal else s.tracker end
     and case s.who when 'new' then not me.licensed when 'licensed' then me.licensed when 'past' then me.past else true end
     -- ticked or dated. With a portal "NPN issued" isn't enough: contracts and Make an agent need the number itself.
     and not (not (me.portal and s.k = 'npn_issued') and (me.d ? s.k or p.dates ->> s.day is not null and not (me.portal and s.k = 'course_start')))
     and not case s.k when 'chapters' then me.chapters >= 12 when 'npn_issued' then p.npn is not null when 'eterna' then me.carriers when 'vtr' then me.carriers when 'states' then me.states
                      when 'prework' then me.d ? 'academy_exam' when 'carrier_proof' then me.d ? 'academy_exam' when 'upline' then team_form_in(p) when 'sign_off' then me.signed
                      when 'recordings' then me.signed or me.d ? 'sign_off' or me.d ?& array['rec_script', 'rec_ssn', 'rec_bank', 'rec_think', 'rec_family', 'rec_paper'] else false end $$;
-- "Pass 8 mock calls and Final sign-off", or the first three and how many more.
create or replace function public.team_open_words(p team_people) returns text language sql stable security definer set search_path = public as $$
  select case when n > 4 then array_to_string(o[1:3], ', ') || ' and ' || (n - 3) || ' more' when n > 1 then array_to_string(o[1:n - 1], ', ') || ' and ' || o[n] else o[1] end
    from (select o, cardinality(o) n from (select array(select split_part(split_part(x, ' (', 1), ':', 1) from unnest(team_steps_open(p)) x) o) a) b $$;

do $do$
declare d text; was text; now_ text; f text; i int;
  c constant text[] := array[
    -- a leader's own change, and Athena's
    'public.team_tracker_change(uuid, jsonb)', '"roleplay":["Roleplay done"],"upline":["Upline submission"],', '"roleplay":["Roleplay done"],"vtr":["Send VTR their form"],"upline":["Send Eterna their form"],"cleared":["Cleared for calls"],',
    'public.team_tracker_change(uuid, jsonb)', E'    retake := k = ''exam_booked'' and failed;', E'    if k = ''cleared'' and cardinality(team_steps_open(p)) > 0 then raise exception ''Not yet. Still to do: %'', team_open_words(p) using errcode = ''P0001'', hint = ''missing''; end if;\n    if k = ''exam_booked'' then p.dates := p.dates - ''said_result''; end if;   -- a new date: their page asks how that one went\n    retake := k = ''exam_booked'' and failed;',
    'public.team_tracker_change(uuid, jsonb)', 'if k = ''exam_booked'' and not retake and p.step = ''studying'' then go := ''exam''; end if;', 'if k = ''exam_booked'' and not retake and p.step = ''studying'' and not team_course_open(p) then go := ''exam''; end if;',
    -- the recruit's own page, and what their leader fills in for them there
    'public.my_path_save(text, jsonb, text)', '"expectations":["Sign Expectations"],', '"expectations":["Sign Expectations"],"carrier_proof":["Upload carrier proof"],',
    'public.my_path_save(text, jsonb, text)', '"states":"Bought their states","no_fingerprints"', '"states":"Bought their states","headshot":"Sent their headshot","no_fingerprints"',
    'public.my_path_save(text, jsonb, text)', E'      perform team_people_say(p.id, null, page, ''note'', own ->> k);\n', E'      perform team_people_say(p.id, null, page, ''note'', own ->> k);\n      -- they booked the test while they studied: with the course behind them, the test is what''s next\n      if k = ''course_exam'' and p.step = ''studying'' and p.dates ->> ''exam_at'' is not null and coalesce(p.dates ->> ''exam_result'', '''') = '''' then go := ''exam''; end if;\n',
    'public.my_path_save(text, jsonb, text)', E'      retake := k = ''exam_booked'' and p.step = ''studying''', E'      if k = ''orientation'' and not team_form_in(p) then raise exception ''%'', case when coalesce(current_setting(''p1246.by'', true), '''') = '''' then ''Your leader sends one form first'' else ''Send Eterna their form first'' end using errcode = ''P0001''; end if;\n      retake := k = ''exam_booked'' and p.step = ''studying''',
    'public.my_path_save(text, jsonb, text)', 'and (left(v, 10) < today or left(v, 10)::date > today::date + 365)', 'and (left(v, 10)::date < today::date - case when k = ''orientation'' then 3 else 0 end or left(v, 10)::date > today::date + 365)',
    'public.my_path_save(text, jsonb, text)', 'if k = ''exam_booked'' and not retake and p.step = ''studying'' then go := ''exam''; end if;', 'if k = ''exam_booked'' and not retake and p.step = ''studying'' and not team_course_open(p) then go := ''exam''; end if;',
    'public.my_path_save(text, jsonb, text)', 'when p.step = ''studying'' then p.dates ->> ''retake_at'' end;', 'when p.step = ''studying'' then p.dates ->> case when coalesce(p.dates ->> ''exam_result'', '''') = '''' then ''exam_at'' else ''retake_at'' end end;',
    -- what the page needs to say the same as the leader's list
    'public.my_path_me(uuid)', '''states'', to_jsonb(p.states),', '''states'', to_jsonb(p.states), ''tz'', w.tz, ''has_carriers'', jsonb_array_length(coalesce(p.carriers, ''[]''::jsonb)) > 0,',
    'public.my_path_me(uuid)', '''orientation_at'', ''signoff_session_at'')', '''orientation_at'', ''signoff_session_at'', ''npn_applied_at'', ''npn_at'', ''eterna_at'', ''signoff_at'')',
    'public.recruit_view(uuid, boolean)', '''states'', coalesce(s.rules -> ''states_now'', ''10''::jsonb)),', '''states'', coalesce(s.rules -> ''states_now'', ''10''::jsonb)) || jsonb_strip_nulls(jsonb_build_object(''states_later'', s.rules -> ''states_later'', ''lead_states'', s.rules -> ''states'')),',
    'public.my_path_view(text, text)', '''states'', coalesce(s.rules -> ''states_now'', ''10''::jsonb)),', '''states'', coalesce(s.rules -> ''states_now'', ''10''::jsonb)) || jsonb_strip_nulls(jsonb_build_object(''states_later'', s.rules -> ''states_later'', ''lead_states'', s.rules -> ''states'')),',
    'public.recruit_link_look(text)', '''leader'', my_path_me(pid) ->> ''leader'', ''hello'',', '''leader'', my_path_me(pid) ->> ''leader'', ''licensed'', coalesce(my_path_me(pid) ->> ''path'' = ''licensed'', false), ''hello'',',
    -- Make an agent looks at the last step, not at the form
    'public.recruit_to_agent(uuid, uuid, integer)', 'if not p.done ? ''upline'' then raise exception', 'if not p.done ? ''cleared'' and p.step <> ''selling'' then raise exception',
    -- an agent's own answers
    'public.team_own_apply(uuid, jsonb, text)', '"expectations":["Sign Expectations"],', '"expectations":["Sign Expectations"],"carrier_proof":["Upload carrier proof"],"states_more":["Has all their states"],',
    'public.team_own_apply(uuid, jsonb, text)', E'    retake := k = ''exam_booked'' and p.step = ''studying''', E'    if k = ''orientation'' and not team_form_in(p) then raise exception ''Your leader sends one form first'' using errcode = ''P0001''; end if;\n    retake := k = ''exam_booked'' and p.step = ''studying''',
    'public.team_own_apply(uuid, jsonb, text)', 'and (left(v, 10) < today or left(v, 10)::date > today::date + 365)', 'and (left(v, 10)::date < today::date - case when k = ''orientation'' then 3 else 0 end or left(v, 10)::date > today::date + 365)',
    'public.team_own_apply(uuid, jsonb, text)', 'if k = ''exam_booked'' and not retake and p.step = ''studying'' then go := ''exam''; end if;', 'if k = ''exam_booked'' and not retake and p.step = ''studying'' and not team_course_open(p) then go := ''exam''; end if;',
    'public.team_own_answer(uuid, text, jsonb)', '"expectations":"I signed it",', '"expectations":"I signed it","carrier_proof":"I sent it",'];
begin
  for i in 1 .. array_length(c, 1) / 3 loop
    f := c[i * 3 - 2]; was := c[i * 3 - 1]; now_ := c[i * 3]; d := pg_get_functiondef(f::regprocedure);
    -- some were saved with Windows line endings: they keep them, so the undo puts back exactly what was there
    if position(E'\r' in d) > 0 then was := replace(was, E'\n', E'\r\n'); now_ := replace(now_, E'\n', E'\r\n'); end if;
    continue when position(now_ in d) > 0;
    if position(was in d) = 0 then raise exception 'P1276: % changed since this was written: %', f, was; end if;
    execute replace(d, was, now_);
  end loop;
end $do$;

-- Whoever had the old last step ticked: Eterna has their form. They're cleared too only when every other step is done.
update public.team_people p set done = p.done || jsonb_build_object('cleared', p.done -> 'upline'), updated_at = now()
 where p.done ? 'upline' and not p.done ? 'cleared' and p.agent_id is null and p.out is null and exists (select 1 from public.team_path w where w.person_id = p.id) and cardinality(public.team_steps_open(p)) = 0;

revoke all on function public.team_course_open(team_people), public.team_form_in(team_people), public.team_steps_open(team_people), public.team_open_words(team_people) from public, anon, authenticated;
grant execute on function public.team_course_open(team_people), public.team_form_in(team_people), public.team_steps_open(team_people), public.team_open_words(team_people) to service_role;
