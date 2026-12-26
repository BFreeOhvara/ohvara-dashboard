-- Undo for 400 (P1276). The functions go back to what they were, so "upline" is the last step again for Make an agent. Ticks people made meanwhile stay
-- where they are: "cleared", "vtr" and "headshot" just aren't looked at any more. Nobody loses anything.
begin;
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
  for i in reverse array_length(c, 1) / 3 .. 1 loop
    f := c[i * 3 - 2]; was := c[i * 3 - 1]; now_ := c[i * 3]; d := pg_get_functiondef(f::regprocedure);
    if position(E'\r' in d) > 0 then was := replace(was, E'\n', E'\r\n'); now_ := replace(now_, E'\n', E'\r\n'); end if;
    if position(now_ in d) = 0 then raise exception 'P1276 undo: % changed since', f; end if;
    execute replace(d, now_, was);
  end loop;
end $do$;
drop function public.team_open_words(team_people), public.team_steps_open(team_people), public.team_form_in(team_people), public.team_course_open(team_people);
commit;
