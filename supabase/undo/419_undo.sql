-- Takes back 419_p1300_start.sql: everybody's page, emails and alerts are what they were before.
-- What people did in the meantime stays where it was before this too (their info, what's ticked, their step, who's on the team). Gone: what a leader was asked for
-- and answered, "What new people need", "I signed it" next to Eterna's word, and a way to the first sale that was made for somebody who came with a license.
begin;
set local lock_timeout = '4s';
drop trigger if exists path_follow_person on public.team_people;
drop trigger if exists path_follow_path on public.team_path;
drop trigger if exists path_follow_rules on public.team_tracker_settings;
drop trigger if exists path_proven on public.profiles;
drop trigger if exists path_proven_who on public.licensed_answers;

create temp table p1300 on commit drop as select fn, replace(was, E'\r', '') was, replace(now, E'\r', '') now, times, k from (values
    ('public.team_course_open(team_people)', 'where w.person_id = p.id and not w.done ? ''course_exam'' and w.licensed_at is null)',
      'where w.person_id = p.id and not w.done ? ''course_exam'')', 1, 1),
    ('public.eterna_proof(team_people)', 'array_remove(array[account_email(q.agent_id), (select w.mail_ok from team_path w where w.person_id = q.id)], null)',
      'array_remove(array[account_email(q.agent_id)], null)', 1, 2),
    ('public.eterna_proof(team_people)', 'case when path_typed(q) = ''all'' then coalesce(q.sender_keys, ''{}'') when q.agent_id is null then array_remove(coalesce(q.sender_keys, ''{}'')',
      'case when q.agent_id is null then array_remove(coalesce(q.sender_keys, ''{}'')', 1, 3),
    ('public.eterna_proof(team_people)', 'case when path_typed(q) = ''all'' then ''{}'' when q.agent_id is null then team_people_emails(q)',
      'case when q.agent_id is null then team_people_emails(q)', 1, 4),
    ('public.eterna_proof(team_people)', 'q.agent_id is null and path_typed(q) is null or (q.eterna_seen',
      'q.agent_id is null or (q.eterna_seen', 1, 5),
    ('public.team_people_emails(team_people)', '    select p.email e union all select w.email from team_path w where w.person_id = p.id
    union all select w.mail_ok from team_path w where w.person_id = p.id',
      '    select p.email e union all select w.email from team_path w where w.person_id = p.id', 1, 6),
    ('public.door_ctx(uuid,text,text)', 'then email else account_email(agent_id) end, ''mails'', (select jsonb_build_array(w.mail_ok) from team_path w where w.person_id = team_people.id and w.mail_ok is not null),',
      'then email else account_email(agent_id) end,', 1, 7),
    ('public.door_ctx(uuid,text,text)', '''phone'', case when path_typed(team_people) is distinct from ''all'' then phone end, ''email'', case when path_typed(team_people) = ''all'' then null when agent_id is null or',
      '''phone'', phone, ''email'', case when agent_id is null or', 1, 8),
    ('public.door_for(uuid)', 'coalesce(p.npn = q.num and not (select z.sure from eterna_proof(p) z), false) typed',
      'coalesce(p.agent_id is not null and p.npn = q.num and not (select z.sure from eterna_proof(p) z), false) typed', 1, 9),
    ('public.team_people_match(team_people,team_people)', 'if says is not null and a.npn = b.npn and path_typed(a) is null and path_typed(b) is null then return ''sure''; end if;      -- P1300: anybody can type a number on their page',
      'if says is not null and a.npn = b.npn then return ''sure''; end if;', 1, 10),
    ('public.eterna_may_be(team_people,team_people)', 'select case when p.id is not null and q.id is not null and (path_typed(p) = ''all'' or path_typed(q) = ''all'') then false      -- P1300: typed on a public page, and nobody opened a link we sent: not one with any other line yet
    when coalesce(p.out, '''') <> ''eterna'' and (coalesce(p.eterna_as, ''{}'') = ''{}'' or q.agent_id is null and path_typed(q) is null) then true',
      'select case when coalesce(p.out, '''') <> ''eterna'' and (coalesce(p.eterna_as, ''{}'') = ''{}'' or q.agent_id is null) then true', 1, 11),
    ('public.door_run_undo(uuid)', 'perform team_people_say(p.id, auth.uid(), (select full_name from profiles where id = auth.uid()), ''import'', ''Eterna’s update was undone''); end if;
      if r.kind = ''contracting'' then perform path_unmove(p.id, r.at); end if;      -- P1300: the step up it brought goes back too',
      'perform team_people_say(p.id, auth.uid(), (select full_name from profiles where id = auth.uid()), ''import'', ''Eterna’s update was undone''); end if;', 1, 12),
    ('public.my_notification_list()', '     and (t.type <> ''tracker_day'' or exists (select 1 from lead where team_own_on(id)))
     and (t.type <> ''leader_turn'' or exists (select 1 from lead d join team_tracker_settings s on s.team_id = d.id and s.paths_on))',
      '     and (t.type <> ''tracker_day'' or exists (select 1 from lead where team_own_on(id)))', 1, 13),
    ('public.notify_email_on(uuid,text)', '           when ''daily'' then coalesce((p.notification_prefs -> ''email'' ->> p_type)::boolean, t.email_default)      -- P1300: one a day, path_turns_tick() sends it
           when ''notify'' then',
      '           when ''notify'' then', 1, 14),
    ('public.account_clear_person(uuid,profiles,boolean)', '  delete from recruit_links where person_id = p.id;
  perform path_forget(p.id);      -- P1300',
      '  delete from recruit_links where person_id = p.id;', 1, 15),
    ('public.team_path_join(team_path,team_path)', '  if l.tz_known and not w.tz_known then w.tz := l.tz; w.tz_known := true; end if;
  w.auto_at := coalesce(w.auto_at, l.auto_at); w.mail_ok := coalesce(w.mail_ok, l.mail_ok); if w.sent_at is not null then w.page_due := null; end if;      -- P1300',
      '  if l.tz_known and not w.tz_known then w.tz := l.tz; w.tz_known := true; end if;', 1, 16),
    ('public.team_people_merge(uuid,uuid,boolean)', 'tz = w.tz, tz_known = w.tz_known, auto_at = w.auto_at, mail_ok = w.mail_ok, page_due = w.page_due where t.token = w.token;',
      'tz = w.tz, tz_known = w.tz_known where t.token = w.token;', 1, 17),
    ('public.team_people_merge(uuid,uuid,boolean)', '  update path_turns t set person_id = k.id where t.person_id = d.id and not exists (select 1 from path_turns o where o.person_id = k.id and o.key = t.key);      -- P1300: what rang already doesn''t ring again
  delete from team_people where id = d.id;',
      '  delete from team_people where id = d.id;', 1, 18),
    ('public.team_people_sync(uuid)', 'exists (select 1 from team_path w where w.person_id = p.id and (w.way is distinct from ''new'' or w.user_id is distinct from p.agent_id or p.agent_id is null)) po,',
      'exists (select 1 from team_path w where w.person_id = p.id) po,', 1, 19),
    ('public.team_people_match(team_people,team_people)', '  if x.person_id is not null and y.person_id is not null then if x.way = ''new'' and x.user_id = a.agent_id then x := null; elsif y.way = ''new'' and y.user_id = b.agent_id then y := null; end if; end if;      -- P1300: made for somebody who came licensed
  if (x.person_id is not null and y.person_id is not null) or x.user_id <> b.agent_id',
      '  if (x.person_id is not null and y.person_id is not null) or x.user_id <> b.agent_id', 1, 20),
    ('public.leader_link_apply(text,text,text,text,text,text,boolean,text,text,text,date)', 'return jsonb_build_object(''ok'', true, ''link'', true, ''first'', ld) || pg;',
      'return jsonb_build_object(''ok'', true, ''link'', true, ''first'', ld);', 1, 21),
    ('public.leader_link_apply(text,text,text,text,text,text,boolean,text,text,text,date)', 'recruit_when(c.starts_at) || ''. Cancel it?'' else '''' end
    || case pg ->> ''page'' when ''screen'' then '' They have their page. Nothing for you to do yet.'' when ''mail'' then '' Their page is on its way to their email. Nothing for you to do yet.''
         when ''check'' then '' They typed an email we don’t have for them. Check that it’s them, then send their page.'' else '''' end,
    ''/agent/team?tab=agents'' || case when pg ? ''page'' then ''&person='' || p.id else '''' end, c.id is not null or coalesce(pg ->> ''page'', '''') not in (''screen'', ''mail''), ''leader_link:'' || p.id || '':'' || today,',
      'recruit_when(c.starts_at) || ''. Cancel it?'' else '''' end,
    ''/agent/team?tab=agents'', true, ''leader_link:'' || p.id || '':'' || today,', 1, 22),
    ('public.leader_link_apply(text,text,text,text,text,text,boolean,text,text,text,date)', '  pg := link_page(p, p.id, known, em, ph, pth, l.leader_id, alone);      -- P1300: their page

  -- One ping, to this leader only (once a day per person, however often they press the button).',
      '  -- One ping, to this leader only (once a day per person, however often they press the button).', 1, 23),
    ('public.leader_link_apply(text,text,text,text,text,text,boolean,text,text,text,date)', 'alone boolean := false; used text; pg jsonb := ''{}''::jsonb;   -- P1264 P1300',
      'alone boolean := false; used text;   -- P1264', 1, 24),
    ('public.team_application_add(text,text,text,text,text,boolean,text,text,text,text,jsonb)', '|| case when ld is not null then '' with '' || ld || ''''''s link. They want to talk first'' else coalesce('' from '' || nullif(u ->> ''source'', ''''), '''') end || ''.'';',
      '|| coalesce('' from '' || nullif(u ->> ''source'', ''''), '''') || ''.'';', 1, 25),
    ('public.team_application_add(text,text,text,text,text,boolean,text,text,text,text,jsonb)', '          p_source, pth, u, now(), case when ld is not null then lk.leader_id end)
',
      '          p_source, pth, u, now())
', 1, 26),
    ('public.team_application_add(text,text,text,text,text,boolean,text,text,text,text,jsonb)', '  lk := leader_link_live(substring(p_source from ''^/join/([a-z0-9-]{2,60})''));      -- P1300: talk first, from a leader''s own link: still theirs
  if lk.leader_id is not null and lk.team_id = t.id then
    select split_part(btrim(full_name), '' '', 1) into ld from profiles where id = lk.leader_id; u := u || jsonb_build_object(''source'', ld || ''''''s link'', ''medium'', ''leader_link'');
  end if;
  insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source, path, utm, stage_at, assigned_to)
',
      '  insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source, path, utm, stage_at)
', 1, 27),
    ('public.team_application_add(text,text,text,text,text,boolean,text,text,text,text,jsonb)', 'detail text; l uuid; u jsonb := ''{}''::jsonb; k text; lk leader_links; ld text;',
      'detail text; l uuid; u jsonb := ''{}''::jsonb; k text;', 1, 28),
    ('public.licensed_place(uuid,uuid)', 'else ''Not licensed yet. They have their page, at '' || team_step_word(p.step) || ''. Nothing for you to do yet.'' end,',
      'else ''Not licensed yet. They have their recruit portal, at '' || team_step_word(p.step) || ''.'' end,', 1, 29),
    ('public.licensed_place(uuid,uuid)', '  perform licensed_path(p.id, u.id, lead);
  update team_path set auto_at = coalesce(auto_at, now()) where person_id = p.id;      -- P1300
  if l.how is distinct from ''settings'' then perform page_want(p.id); end if;',
      '  perform licensed_path(p.id, u.id, lead);', 1, 30),
    ('public.team_link_joined(uuid,uuid)', 'then '' They said they’re licensed.'' || case when t.kind = ''house'' and exists (select 1 from team_tracker_settings s where s.team_id = t.id and s.paths_on) then '' They have their page. Nothing for you to do yet.'' else '''' end else '''' end',
      'then '' They said they’re licensed.'' else '''' end', 1, 31),
    ('public.licensed_joined(uuid)', '''They said they’re licensed.'' || case when exists (select 1 from team_path w where w.user_id = p_user and w.way = ''new'') then '' They have their page. Nothing for you to do yet.'' else '''' end, case when p.id is not null',
      '''They said they’re licensed.'', case when p.id is not null', 1, 32),
    ('public.licensed_joined(uuid)', ''' Said they’re licensed.'');
      perform way_make(p_user);      -- P1300',
      ''' Said they’re licensed.'');', 1, 33),
    ('public.licensed_me(uuid)', 'k.how not in (''copy'', ''screen'')',
      'k.how <> ''copy''', 1, 34),
    ('public.licensed_account(uuid,uuid,text,uuid)', 'k.how not in (''copy'', ''screen'')',
      'k.how <> ''copy''', 1, 35),
    ('public.recruit_link_use(text)', '  select * into w from team_path where person_id = pid;
  -- P1300: a link we emailed to that address was opened, so it''s theirs
  if w.unproven and exists (select 1 from recruit_links k where k.hash = recruit_hash(p_raw) and k.how in (''email'', ''again'', ''mail'', ''agent'') and coalesce(k.for_email, w.email) = w.email) then update team_path set unproven = false where person_id = pid; end if;',
      '  select * into w from team_path where person_id = pid;', 1, 36),
    ('public.licensed_confirm(uuid,uuid,boolean)', '  if u.role::text = ''agent'' then perform path_turns_sync(x.id) from team_people x where x.agent_id = u.id; end if;      -- P1300: is this them?
  if u.role::text <> ''recruit'' or (pid is null and l.licensed is distinct from false)',
      '  if u.role::text <> ''recruit'' or (pid is null and l.licensed is distinct from false)', 1, 37),
    ('public.recruit_link_look(text)', '''agent'', true, ''ask'', not recruit_has_pass(pid) or licensed_unproven(p.agent_id), ''first'', split_part(btrim(p.name), '' '', 1), ''team'', t);
  end if;',
      '''agent'', true, ''ask'', not recruit_has_pass(pid), ''first'', split_part(btrim(p.name), '' '', 1), ''team'', t);
  end if;', 1, 38),
    ('public.recruit_link_look(text)', '  -- P1300: somebody licensed, before their account is there. It opens the agent portal, so they pick a password and see the terms first
  if good and exists (select 1 from team_path w where w.person_id = pid and w.way = ''new'') then return jsonb_build_object(''state'', ''good'', ''agent'', true, ''ask'', not recruit_has_pass(pid), ''terms'', true, ''first'', split_part(btrim(p.name), '' '', 1), ''team'', t); end if;
  if not good or h = ''agent'' then return coalesce(moved, jsonb_build_object(''state'', ''old'')); end if;',
      '  if not good or h = ''agent'' then return coalesce(moved, jsonb_build_object(''state'', ''old'')); end if;', 1, 39),
    ('public.recruit_back()', 'and p.agent_id = w.user_id where w.user_id = auth.uid() and w.way is distinct from ''new''',
      'and p.agent_id = w.user_id where w.user_id = auth.uid()', 1, 40),
    ('public.licensed_not_yet(uuid)', '  if exists (select 1 from team_path where user_id = u.id and way = ''new'') then return way_back(u.id, pid); end if;      -- P1300: they had their way to the first sale
  return licensed_place(u.id, pid);',
      '  return licensed_place(u.id, pid);', 1, 41),
    ('public.licensed_can(uuid)', 'if exists (select 1 from team_path where user_id = u.id and way is distinct from ''new'') then return ''portal''; end if;',
      'if exists (select 1 from team_path where user_id = u.id) then return ''portal''; end if;', 1, 42),
    ('public.recruit_reply(uuid,uuid)', 'coalesce(p_by, path_leader(p.id))',
      'coalesce(p_by, p.handler, w.made_by, t.leader_id)', 1, 43),
    ('public.recruit_agent_link(uuid,uuid)', 'coalesce(p_by, path_leader(p.id))',
      'coalesce(p_by, p.handler, w.made_by, t.leader_id)', 1, 44),
    ('public.recruit_from_agent(uuid,uuid)', '  update team_people set agent_id = null, updated_at = now() where id = p.id;
  update team_path set licensed_at = case when way = ''new'' then null else licensed_at end, way = null, page_due = null, auto_at = coalesce(auto_at, now()) where person_id = p.id;      -- P1300',
      '  update team_people set agent_id = null, updated_at = now() where id = p.id;', 1, 45),
    ('public.recruit_from_agent(uuid,uuid)', '  if w.way = ''new'' and w.user_id = p.agent_id then joined := true; end if;      -- P1300: came licensed, so it was never a recruit''s page
  if p.agent_id is distinct from w.user_id or p.agent_id in (select team_leaders(p.team_id))',
      '  if p.agent_id is distinct from w.user_id or p.agent_id in (select team_leaders(p.team_id))', 1, 46),
    ('public.recruit_to_agent(uuid,uuid,integer)', 'update team_path set token = encode(extensions.gen_random_bytes(32), ''hex''), page_due = null, unproven = false, way = case when path_sold(p.id) then null else ''after'' end where person_id = p.id;   -- P1300: their steps come along until the first sale',
      'update team_path set token = encode(extensions.gen_random_bytes(32), ''hex'') where person_id = p.id;', 1, 47),
    ('public.forms_done(uuid, text, text)', '  if j.form = ''orientation'' and not j.practice then perform path_oriented(p.id, p_when); end if;
  perform team_people_say(p.id, j.ok_by, coalesce(who, ''Ohvara''), ''done'',',
      '  perform team_people_say(p.id, j.ok_by, coalesce(who, ''Ohvara''), ''done'',', 1, 48),
    ('public.team_own_reach(team_people)', '''opened_at'', w.opened_at, ''sent_at'', case when p.agent_id is null or w.way is not null then w.sent_at end)',
      '''opened_at'', w.opened_at)', 1, 49),
    ('public.team_people_json(uuid)', '''guess'', p.confirmed_at is null and p.imported_at is null and p.application_id is null and p.step in (''studying'', ''contracting'') and p.done = ''{}''::jsonb and not exists (select 1 from team_path g where g.person_id = p.id and g.auto_at is not null)',
      '''guess'', p.confirmed_at is null and p.imported_at is null and p.application_id is null and p.step in (''studying'', ''contracting'') and p.done = ''{}''::jsonb', 1, 50),
    ('public.team_path_sent(uuid)', 'update team_path set auto_at = coalesce(auto_at, now()), page_due = null, sent_at = now(),',
      'update team_path set sent_at = now(),', 1, 51),
    ('public.team_path_make(uuid,text,boolean)', 'made_at = now(), sent_at = null, opened_at = null, page_due = null, unproven = unproven and email = em,',
      'made_at = now(), sent_at = null, opened_at = null,', 1, 52),
    ('public.team_path_make(uuid,text,boolean)', 'insert into team_path (person_id, team_id, token, email, made_by, auto_at) values (p.id, tid, encode(extensions.gen_random_bytes(32), ''hex''), em, auth.uid(), now())',
      'insert into team_path (person_id, team_id, token, email, made_by) values (p.id, tid, encode(extensions.gen_random_bytes(32), ''hex''), em, auth.uid())', 1, 53),
    ('public.my_path_kick()', 'if my_path_mail_list() <> ''[]''::jsonb or path_due_list() <> ''[]''::jsonb then',
      'if my_path_mail_list() <> ''[]''::jsonb then', 1, 54),
    ('public.my_path_kick()', '  perform my_path_quiet();
  begin perform path_turns_tick(); exception when others then raise warning ''path_turns_tick: %'', sqlerrm; end;   -- P1300',
      '  perform my_path_quiet();', 1, 55),
    ('public.my_path_mail_list(timestamptz)', '''rules'', path_team_rules(w.team_id, s.rules),',
      '''rules'', s.rules,', 1, 56),
    ('public.my_path_mail_list(timestamptz)', '''me'', my_path_me(w.person_id) || jsonb_build_object(''pace'', w.pace, ''agent'', p.agent_id is not null,',
      '''me'', my_path_me(w.person_id) || jsonb_build_object(''pace'', w.pace,', 1, 57),
    ('public.my_path_mail_list(timestamptz)', 'and (p.agent_id is null or (p.agent_id = w.user_id and w.way is not null and w.auto_at is not null and not path_sold(p.id))) and not path_held(w) and w.page_due is null and not team_path_shut(p)',
      'and p.agent_id is null and not team_path_shut(p)', 1, 58),
    ('public.my_next_step()', '''rules'', path_team_rules(p.team_id, (select s.rules from team_tracker_settings s where s.team_id = p.team_id)))',
      '''rules'', coalesce((select s.rules from team_tracker_settings s where s.team_id = p.team_id), ''{}''::jsonb))', 1, 59),
    ('public.team_ai_tick_data()', '''rules'', path_team_rules(t.team_id, (select rules from team_tracker_settings where team_id = t.team_id)),',
      '''rules'', coalesce((select rules from team_tracker_settings where team_id = t.team_id), ''{}''::jsonb),', 1, 60),
    ('public.team_tracker()', '''rules'', path_team_rules(tid, s.rules),',
      '''rules'', coalesce(s.rules, ''{}''::jsonb),', 1, 61),
    ('public.team_paths_json(uuid)', 'else ''{}''::jsonb end || case when w.mail_ok is not null then jsonb_build_object(''mail_ok'', w.mail_ok) else ''{}''::jsonb end || jsonb_build_object(',
      'else ''{}''::jsonb end || jsonb_build_object(', 1, 62),
    ('public.team_paths_json(uuid)', 'jsonb_build_object(''agent_now'', true, ''agent_pass'', recruit_has_pass(p.id), ''way'', w.way, ''first_call'', case when w.way is not null and p.step <> ''selling'' then path_first_call(p.id) end)',
      'jsonb_build_object(''agent_now'', true, ''agent_pass'', recruit_has_pass(p.id))', 1, 63),
    ('public.my_path_me(uuid)', 'case when not p.dates ? ''course_start'' and (p.npn is not null or (team_step_no(p.step) >= 7 and not p.dates ? ''exam_result'')) then ''licensed'' end',
      'case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end', 1, 64),
    ('public.team_paths_json(uuid)', 'case when not p.dates ? ''course_start'' and (p.npn is not null or (team_step_no(p.step) >= 7 and not p.dates ? ''exam_result'')) then ''licensed'' end',
      'case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end', 1, 65),
    ('public.team_own_data(uuid)', '''done'', coalesce((select jsonb_object_agg(w.person_id, w.done) from team_path w where w.team_id = p_team), ''{}''::jsonb),
      ''turns'', path_turns_open(p_team),
      ''extra'', coalesce((select jsonb_object_agg(w.person_id, jsonb_build_object(''flow'', true, ''way'', w.way, ''past_carriers'', recruit_old_contracts(w), ''path'', case when w.licensed_at is not null then ''licensed'' else coalesce(a.path, case when not p.dates ? ''course_start'' and (p.npn is not null or (team_step_no(p.step) >= 7 and not p.dates ? ''exam_result'')) then ''licensed'' end) end)) from team_path w join team_people p on p.id = w.person_id left join team_applications a on a.id = p.application_id where w.team_id = p_team and w.auto_at is not null), ''{}''::jsonb),',
      '''done'', coalesce((select jsonb_object_agg(w.person_id, w.done) from team_path w where w.team_id = p_team), ''{}''::jsonb),', 1, 66),
    ('public.team_own_answer(uuid,text,jsonb)', '"mocks":"All 8","prework":"I finished them"}',
      '"mocks":"All 8"}', 1, 67),
    ('public.team_own_facts(jsonb,team_people)', 'and c ->> ''status'' = f -> ''carrier'' ->> ''status'' and not coalesce(left(c ->> ''signed'', 10)::date > current_date - 7, false)))',
      'and c ->> ''status'' = f -> ''carrier'' ->> ''status''))', 1, 68),
    ('public.team_own_apply(uuid,jsonb,text)', 'p.carriers := contract_sign(p.carriers, c -> ''carrier'' ->> ''name'', true, today, page, path_eterna(p.team_id));',
      'p.carriers := (select jsonb_agg(case when x ->> ''name'' = c -> ''carrier'' ->> ''name'' then jsonb_build_object(''name'', x ->> ''name'', ''status'', ''Sent to Carrier'', ''at'', today, ''src'', ''self'', ''by'', page, ''on'', today) else x end order by i) from jsonb_array_elements(p.carriers) with ordinality z(x, i));', 1, 69),
    ('public.team_own_apply(uuid,jsonb,text)', '"mocks":["Pass 8 mock calls"],"prework":["Finish Academy pre-work"]}''',
      '"mocks":["Pass 8 mock calls"]}''', 1, 70),
    ('public.team_own_apply(uuid,jsonb,text)', 'p.blocker := case when v is not null then stamp || jsonb_build_object(''note'', v) || case when p.blocker ->> ''by'' like ''%(their page)'' and (p.blocker ->> ''at'')::timestamptz > now() - interval ''1 hour'' then jsonb_build_object(''at'', p.blocker -> ''at'') else ''{}''::jsonb end end;',
      'p.blocker := case when v is not null then stamp || jsonb_build_object(''note'', v) end;', 1, 71),
    ('public.my_path_save(text,jsonb,text)', 'p.blocker := stamp || jsonb_build_object(''note'', left(v, 120)) || case when p.blocker ->> ''by'' like ''%(their page)'' and (p.blocker ->> ''at'')::timestamptz > now() - interval ''1 hour'' then jsonb_build_object(''at'', p.blocker -> ''at'') else ''{}''::jsonb end;',
      'p.blocker := stamp || jsonb_build_object(''note'', left(v, 120));', 1, 72),
    ('public.recruit_save(jsonb,text)', 'perform path_after(w.person_id, st); return recruit_view(w.person_id, false);',
      'return recruit_view(w.person_id, false);', 3, 73),
    ('public.recruit_save(jsonb,text)', 'declare w team_path := recruit_row(); st text := (select step from team_people where id = w.person_id);',
      'declare w team_path := recruit_row();', 1, 74),
    ('public.my_path_save(text,jsonb,text)', '"academy_exam":["Pass the Academy exam, 80%+"],"prework":["Finish Academy pre-work"],"expectations"',
      '"academy_exam":["Pass the Academy exam, 80%+"],"expectations"', 1, 75),
    ('public.recruit_change(uuid,jsonb,text,text)', '  if c ? ''forms'' then perform forms_say(p.id, c -> ''forms'', c ->> ''words''); end if;   -- P1239
  if c ?| ''{signed,ask,remind,answer,states,mail_again,unstuck}''::text[] or c -> ''info'' ? ''npn'' then perform path_say(p.id, c, page, today); end if;   -- P1300',
      '  if c ? ''forms'' then perform forms_say(p.id, c -> ''forms'', c ->> ''words''); end if;   -- P1239', 1, 76),
    ('public.recruit_change(uuid,jsonb,text,text)', '    update team_path set info = w.info, info_by = w.info_by, agreed_at = w.agreed_at, agreed_words = w.agreed_words, done = w.done where person_id = p.id;
    if p_by is null and c ? ''info'' and add_ ? ''email'' then perform path_mail_want(p.id); end if;   -- P1300',
      '    update team_path set info = w.info, info_by = w.info_by, agreed_at = w.agreed_at, agreed_words = w.agreed_words, done = w.done where person_id = p.id;', 1, 77),
    ('public.recruit_change(uuid,jsonb,text,text)', 'if p_by is not null and (c ?| ''{signed,ask,remind,answer,mail_again,unstuck}''::text[] or c ? ''agree'' or',
      'if p_by is not null and (c ? ''agree'' or', 1, 78),
    ('public.recruit_change(uuid,jsonb,text,text)', 'when ''dialpad'' then ''crm'' when ''lessons'' then ''prework'' else c ->> ''done'' end',
      'when ''dialpad'' then ''crm'' else c ->> ''done'' end', 1, 79),
    ('public.my_path_view(text,text)', '  me := my_path_me(w.person_id) - ''{carriers,read_at,flow,turns,turn_who,held}''::text[];      -- P1300: this one opens without signing in',
      '  me := my_path_me(w.person_id);', 1, 80),
    ('public.recruit_view(uuid,boolean)', 'from (select * from team_news where (p_leader or not path_held(w)) and team_id = w.team_id and recruits',
      'from (select * from team_news where team_id = w.team_id and recruits', 1, 81),
    ('public.recruit_view(uuid,boolean)', 'where (p_leader or not path_held(w)) and x.team_id = w.team_id and x.person_id <> w.person_id and x.course is not null',
      'where x.team_id = w.team_id and x.person_id <> w.person_id and x.course is not null', 1, 82),
    ('public.recruit_view(uuid,boolean)', '''lead_states'', s.rules -> ''states'')) || path_rules(w, s.rules, p_leader),',
      '''lead_states'', s.rules -> ''states'')),', 1, 83),
    ('public.recruit_view(uuid,boolean)', '''hello'', w.hello_at is null, ''answer'', w.answer, ''first_call'', path_first_call(p.id), ''way'', w.way, ''sign_in'', coalesce((select lower(btrim(x.email)) from profiles x where x.id = w.user_id), w.email), ''held'', path_held(w), ''mail_ok'', w.mail_ok, ''mail_wait'', case when w.mail_ask is not null and not w.mail_ask ? ''ok'' then w.mail_ask ->> ''email'' end, ''agreed'', w.agreed_at is not null,',
      '''hello'', w.hello_at is null,', 1, 84),
    ('public.recruit_view(uuid,boolean)', '''leader_phone'', case when (p_leader or not path_held(w)) and (l.id in (p.handler, w.made_by) or l.id in (select team_leaders(p.team_id))) then l.phone end,',
      '''leader_phone'', l.phone,', 1, 85),
    ('public.recruit_view(uuid,boolean)', 'x.id = path_leader(p.id);',
      'x.id = coalesce(p.handler, w.made_by, (select leader_id from agent_teams where id = w.team_id));', 1, 86),
    ('public.my_path_me(uuid)', '''has_carriers'', jsonb_array_length(coalesce(p.carriers, ''[]''::jsonb)) > 0, ''carriers'', path_carriers(p.carriers), ''read_at'', coalesce((p.eterna_seen ->> ''contracting'')::timestamptz, p.imported_at), ''flow'', w.auto_at is not null, ''turns'', path_turns_json(p.id), ''turn_who'', coalesce(lead, ''Your leader''),',
      '''has_carriers'', jsonb_array_length(coalesce(p.carriers, ''[]''::jsonb)) > 0,', 1, 87),
    ('public.my_path_me(uuid)', 'id = path_leader(p.id);',
      'id = coalesce(p.handler, w.made_by, t.leader_id);', 1, 88)
  ) v(fn, was, now, times, k);
do $do$
declare f record; r record; d text; n int;
begin
  for f in select fn from p1300 group by fn order by min(k) loop
    d := pg_get_functiondef(to_regprocedure(f.fn));
    if d is null then raise exception 'P1300: % isn''t there', f.fn; end if;
    d := replace(d, E'\r', '');
    for r in select * from p1300 where fn = f.fn order by k loop
      if position(r.was in d) = 0 then continue; end if;      -- taken back already
      n := (length(d) - length(replace(d, r.was, ''))) / length(r.was);
      if n <> r.times then raise exception 'P1300: % says something else now (% found, % wanted): %', f.fn, n, r.times, left(r.was, 90); end if;
      d := replace(d, r.was, r.now);
    end loop;
    execute d;
  end loop;
end $do$;
drop table p1300;

CREATE OR REPLACE FUNCTION public.team_steps_open(p team_people)
 RETURNS text[]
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
                      when 'recordings' then me.signed or me.d ? 'sign_off' or me.d ?& array['rec_script', 'rec_ssn', 'rec_bank', 'rec_think', 'rec_family', 'rec_paper'] else false end $function$
;

drop function if exists public.contract_state(jsonb,jsonb,date), public.contract_ready(jsonb,jsonb), public.path_eterna(uuid), public.path_licensed(team_people), public.path_npn(team_people), public.team_steps_rows(team_people),
  public.path_leader(uuid), public.path_list(text[]), public.path_need_kinds(), public.path_need(uuid,text), public.path_need_over(team_people,jsonb,text), public.path_turn_words(text,text,text),
  public.path_turn_rank(text), public.path_turns_now(team_people), public.path_turns_sync(uuid,boolean), public.path_move(uuid,boolean), public.path_unmove(uuid,timestamptz), public.path_follow(),
  public.path_follow_rules(), public.path_carriers(jsonb), public.contract_sign(jsonb,text,boolean,text,text,boolean), public.path_held(team_path), public.path_typed(team_people), public.path_team_rules(uuid,jsonb),
  public.path_rules(team_path,jsonb,boolean), public.path_turns_json(uuid), public.path_turns_open(uuid), public.path_first_call(uuid), public.path_sold(uuid), public.path_after(uuid,text),
  public.path_say(uuid,jsonb,text,text), public.way_person(uuid), public.way_can(team_people,uuid), public.way_shown(team_people,uuid), public.way_mail(uuid), public.way_start(uuid,uuid),
  public.way_make(uuid), public.way_back(uuid,uuid), public.my_way(), public.my_way_save(jsonb,text), public.path_forget(uuid), public.path_oriented(uuid, text),
  public.path_turn_link(uuid,uuid), public.my_turns(), public.turn_seen(uuid,text), public.turn_answer(uuid,text,text), public.turn_who(uuid,boolean), public.team_need_rules(jsonb),
  public.path_turns_tick(timestamptz), public.path_post(), public.page_want(uuid), public.path_due_list(), public.path_due_take(uuid,text), public.path_due_done(uuid,text,boolean),
  public.path_mail_want(uuid), public.path_mail_ok(text), public.path_confirm_words(uuid), public.link_own(text,uuid), public.path_proven(), public.path_proven_who(),
  public.link_private(team_people,text,text), public.link_page(team_people,uuid,boolean,text,text,text,uuid,boolean), public.leader_link_start(jsonb,boolean), public.way_open(uuid,uuid,text), public.link_opened(uuid,uuid,text,text);

-- a page that was made for somebody licensed isn't a recruit's: without this they'd count as somebody who started as one
update public.recruit_links set used_at = coalesce(used_at, now()) where person_id in (select person_id from public.team_path where way = 'new');
delete from public.team_path w where w.way = 'new' and exists (select 1 from public.team_people p where p.id = w.person_id and p.agent_id = w.user_id);
delete from public.recruit_links where how = 'screen';
alter table public.recruit_links drop constraint if exists recruit_links_how_check;
alter table public.recruit_links add constraint recruit_links_how_check check (how in ('email', 'copy', 'again', 'mail', 'agent'));
update public.team_path_files set kind = 'Other' where kind = 'Headshot';
alter table public.team_path_files drop constraint if exists team_path_files_kind_check;
alter table public.team_path_files add constraint team_path_files_kind_check check (kind in ('Certificate', 'Test confirmation', 'License receipt', 'AML certificate', 'E&O certificate', 'NIPR receipt', 'Academy certificate', 'Other', 'Form confirmation'));
drop table if exists public.path_turns;
drop index if exists public.team_path_due_idx;
alter table public.team_path drop column if exists way, drop column if exists auto_at, drop column if exists answer, drop column if exists page_due, drop column if exists unproven, drop column if exists mail_ok, drop column if exists mail_ask;
alter table public.app_settings drop column if exists start_at;
update public.team_people set carriers = (select coalesce(jsonb_agg((case when x ? 'was' then x - 'was' else x end) - 'signed' order by i), '[]'::jsonb) from jsonb_array_elements(carriers) with ordinality z(x, i))
 where exists (select 1 from jsonb_array_elements(carriers) x where x ?| array['signed', 'was']);
update public.team_tracker_settings set rules = rules - 'need' where rules ? 'need';
delete from public.notification_emails where type = 'leader_turn';
delete from public.notification_pushes where type = 'leader_turn';
delete from public.notifications where type = 'leader_turn';
delete from public.notification_types where type = 'leader_turn';
alter table public.notification_types drop constraint if exists notification_types_email_via_check;
alter table public.notification_types add constraint notification_types_email_via_check check (email_via in ('notify', 'pay-week'));
commit;
