-- P1245 (Brayden, Dec 23) — agents update themselves, leaders just look.
--   * team_own_asks: one row per person and question. The person answers it: in the bell, on Overview, or from their portal's email.
--     What gets asked and when is lib/own1245.js (the ten-minute run). The database keeps the promises: never twice in one day,
--     only their own row, only the answers that were offered, and a question closes by itself once anybody or anything settles it.
--   * On per team: team_tracker_settings.own_updates (team_own_switch). Only the test team is on after this file. Every other team works
--     exactly as before.
--   * While it's on, no question for a leader can be made at all (team_ai_ask_put), whoever tries: the run, Athena or a phone call.
--   * Nobody is emailed by this file. Undo: supabase/undo/390_undo.sql.
alter table public.team_tracker_settings add column if not exists own_updates boolean not null default false;

create table public.team_own_asks (
  person_id uuid not null references public.team_people(id) on delete cascade,
  ask_key   text not null check (char_length(ask_key) between 1 and 200),
  team_id   uuid not null references public.agent_teams(id) on delete cascade,
  ask       jsonb not null,                       -- { key, kind, text, short, facts, answers }
  status    text not null default 'open' check (status in ('open', 'answered', 'later', 'closed')),
  told      timestamptz[] not null default '{}',  -- each time it really went out
  said      text, said_at timestamptz,            -- the words of the answer they tapped
  next_on   date,                                 -- "Not yet": not before this day
  back      jsonb,                                -- what Undo puts back
  made_at   timestamptz not null default now(),
  primary key (person_id, ask_key)
);
create index team_own_asks_team on public.team_own_asks (team_id, status);
alter table public.team_own_asks enable row level security;
revoke all on public.team_own_asks from public, anon, authenticated;

create function public.team_own_on(p_team uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select own_updates from team_tracker_settings where team_id = p_team), false) $$;

insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
values ('my_step', array['agent'], 'Your next step', false, null, false, true, false, true, 171, true),
       ('my_step_nudge', array['agent'], 'A reminder about your next step', false, null, false, true, false, true, 172, true),
       ('tracker_day', array['agent'], 'Your team, once a day', false, null, true, true, false, true, 163, true)
on conflict (type) do nothing;

-- ── 1. what a question hangs on ──────────────────────────────────────────────────────────────────────────────────────
-- The same check as stillOwn() in lib/own1245.js.
create function public.team_own_facts(p_ask jsonb, p team_people) returns boolean language sql stable set search_path = public as $$
  select p.out is null and (not f ? 'step' or f ->> 'step' = p.step)
     and not exists (select 1 from jsonb_each(coalesce(f -> 'dates', '{}'::jsonb)) d(k, v) where (d.v #>> '{}') is distinct from (p.dates ->> d.k))
     and not exists (select 1 from jsonb_array_elements_text(coalesce(f -> 'done', '[]'::jsonb)) k where p.done ? k)
     and not (coalesce(f ->> 'npn', '') = 'true' and p.npn is not null)
     and (not f ? 'blocker' or p.blocker ->> 'note' is not distinct from f ->> 'blocker')
     and (not f ? 'carrier' or exists (select 1 from jsonb_array_elements(p.carriers) c where c ->> 'name' = f -> 'carrier' ->> 'name' and c ->> 'status' = f -> 'carrier' ->> 'status'))
    from (select coalesce(p_ask -> 'facts', '{}'::jsonb) f) x $$;

create function public.team_own_settle() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update team_own_asks a set status = 'closed' where a.person_id = new.id and a.status in ('open', 'later') and not team_own_facts(a.ask, new);
  return null;
end; $$;
create trigger team_own_settle after update on public.team_people for each row
  when (old.step is distinct from new.step or old.dates is distinct from new.dates or old.done is distinct from new.done or old.npn is distinct from new.npn
     or old.blocker is distinct from new.blocker or old.carriers is distinct from new.carriers or old.out is distinct from new.out)
  execute function public.team_own_settle();

-- ── 2. where they can be reached, and the last time they did something themselves ───────────────────────────────────
-- bell = an account · mail = their portal · unsent = an email but no portal yet · off = turned emails off · none.
create function public.team_own_reach(p team_people) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare w team_path; u profiles; z text; how text; d date; seen timestamptz;
begin
  select * into w from team_path where person_id = p.id;
  if p.agent_id is not null then select * into u from profiles where id = p.agent_id and role::text = 'agent' and deleted_at is null and coalesce(is_active, true); end if;
  z := coalesce(case when u.id is not null then my_path_zone(u.timezone) end, my_path_zone(w.tz), 'America/Chicago');
  how := case when u.id is not null then 'bell'
              when w.person_id is null then case when nullif(btrim(p.email), '') is not null then 'unsent' else 'none' end
              when not w.reminders then 'off'
              when w.sent_at is not null or exists (select 1 from recruit_links l where l.person_id = p.id and l.how = 'copy') then 'mail' else 'unsent' end;
  select max((t at time zone z)::date) into d from team_own_asks a, unnest(a.told) t where a.person_id = p.id;
  if w.mail_at is not null then d := greatest(d, (w.mail_at at time zone z)::date); end if;
  seen := greatest((select max(a.said_at) from team_own_asks a where a.person_id = p.id), (w.course ->> 'at')::timestamptz,
                   (select max(c.at) from recruit_checkins c where c.person_id = p.id and c.by_name is null), case when p.confirmed_by like '%(their page)' then p.confirmed_at end);
  return jsonb_build_object('how', how, 'tz', z, 'told_on', d, 'seen', seen, 'opened_at', w.opened_at);
end; $$;

create function public.team_own_json(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('people', coalesce(jsonb_object_agg(p.id, (team_own_reach(p) - 'told_on') || jsonb_build_object(
      'ask', (select jsonb_build_object('key', a.ask_key, 'text', a.ask ->> 'text', 'short', a.ask ->> 'short', 'status', a.status, 'told', to_jsonb(a.told)) from team_own_asks a
               where a.person_id = p.id and a.status = 'open' and cardinality(a.told) > 0 order by a.told[1] limit 1),
      'last', (select jsonb_build_object('said', a.said, 'at', a.said_at) from team_own_asks a where a.person_id = p.id and a.said_at is not null order by a.said_at desc limit 1))), '{}'::jsonb))
    from team_people p where p.team_id = p_team and p.out is null $$;

-- What the ten-minute run reads on top of team_ai_tick_data().
create function public.team_own_data(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when team_own_on(p_team) then team_own_json(p_team) || jsonb_build_object('on', true,
      'told_on', coalesce((select jsonb_object_agg(p.id, team_own_reach(p) -> 'told_on') from team_people p where p.team_id = p_team and p.out is null), '{}'::jsonb),
      'done', coalesce((select jsonb_object_agg(w.person_id, w.done) from team_path w where w.team_id = p_team), '{}'::jsonb),
      'asks', coalesce((select jsonb_agg(jsonb_build_object('person_id', a.person_id, 'key', a.ask_key, 'status', a.status, 'next', a.next_on, 'told', to_jsonb(a.told))) from team_own_asks a
                         where a.team_id = p_team and (a.status <> 'closed' or a.made_at > now() - interval '60 days')), '[]'::jsonb)) else '{"on":false}'::jsonb end $$;

-- ── 3. asking ────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Opens the question. Somebody with an account hears it now (bell and phone alert); somebody with a portal gets it from the email run.
-- Never a second thing on the same day of their own clock, whatever it was.
create function public.team_own_send(p_team uuid, p_person uuid, p_ask jsonb, p_title text, p_detail text) returns text language plpgsql security definer set search_path = public as $$
declare p team_people; r jsonb; a team_own_asks; today date; nid uuid; k text := p_ask ->> 'key';
begin
  if not team_own_on(p_team) then return null; end if;
  select * into p from team_people where id = p_person and team_id = p_team for update;
  if p.id is null or team_path_shut(p) or not team_own_facts(p_ask, p) then return null; end if;
  r := team_own_reach(p); today := (now() at time zone (r ->> 'tz'))::date;
  if r ->> 'how' not in ('bell', 'mail') or (r ->> 'told_on')::date >= today then return null; end if;
  insert into team_own_asks as q (person_id, ask_key, team_id, ask) values (p.id, k, p_team, p_ask)
  on conflict (person_id, ask_key) do update set ask = excluded.ask, status = 'open', next_on = null, told = case when q.status = 'open' then q.told else '{}' end
    where q.status in ('open', 'closed') or (q.status = 'later' and coalesce(q.next_on, today) <= today)
  returning * into a;
  if a.person_id is null then return null; end if;               -- answered a moment ago
  if r ->> 'how' = 'mail' then return 'mail'; end if;
  nid := notify(p.agent_id, case when cardinality(a.told) = 0 then 'my_step' else 'my_step_nudge' end, left(p_title, 120), left(p_detail, 300), '/agent?step=1', false,
                left('own:' || p.id || ':' || today || ':' || k, 200), jsonb_build_object('team_id', p_team, 'person_id', p.id, 'ask', k));
  if nid is null then return null; end if;
  update notification_pushes set send_after = now() where notification_id = nid and status = 'queued';
  update team_own_asks set told = told || now() where person_id = p.id and ask_key = k;
  return 'bell';
end; $$;
-- The email went out.
create function public.team_own_told(p_person uuid, p_key text) returns void language sql security definer set search_path = public as $$
  update team_own_asks set told = told || now() where person_id = p_person and ask_key = p_key and status = 'open' $$;
create function public.team_own_close(p_team uuid, p_list jsonb) returns int language sql security definer set search_path = public as $$
  with x as (update team_own_asks a set status = 'closed' from jsonb_array_elements(p_list) j
              where a.team_id = p_team and a.person_id = (j ->> 'person_id')::uuid and a.ask_key = j ->> 'key' and a.status in ('open', 'later') returning 1) select count(*)::int from x $$;

-- ── 4. answering ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- What an answer changes: their own step, date or tick, written under their own name like everything else from their page.
create function public.team_own_apply(p_person uuid, c jsonb, p_tz text) returns void language plpgsql security definer set search_path = public as $$
declare p team_people; who text; page text; stamp jsonb; today text := to_char(now() at time zone p_tz, 'YYYY-MM-DD'); k text; v text; dk text; go text; app uuid; retake boolean; lbl text;
        -- what somebody may say about themselves: [words, date key]
        item jsonb := '{"course_start":["Start the course","course_start"],"exam_booked":["Book the exam","exam_at"],"fingerprints_booked":["Book fingerprints","fingerprints_at"],"license":["Buy the state license","license_at"],
          "fingerprints_done":["Get fingerprints done"],"contracts":["Signed their carrier contracts"],"states":["Bought their states"],"state_proof":["Upload state proof"],"academy_exam":["Pass the Academy exam, 80%+"],
          "expectations":["Sign Expectations"],"crm":["Set up CRM + Dialpad"],"orientation":["Register for orientation","orientation_at"],"mocks":["Pass 8 mock calls"]}';
begin
  select * into p from team_people where id = p_person for update;
  who := split_part(btrim(p.name), ' ', 1); page := who || ' (their page)'; stamp := jsonb_build_object('at', now(), 'by', page);
  select a.id into app from team_applications a where a.id = p.application_id and a.stage <> 'not_fit';
  if c ? 'done' then
    k := c ->> 'done';
    if k is null or not item ? k then raise exception 'Your leader marks that one' using errcode = 'P0001'; end if;
    retake := k = 'exam_booked' and p.step = 'studying' and coalesce(p.dates ->> 'exam_result', '') in ('failed', 'no_show');
    dk := case when retake then 'retake_at' else item -> k ->> 1 end;
    if k in ('exam_booked', 'fingerprints_booked', 'orientation') and c ->> 'date' is null then raise exception 'Pick a day' using errcode = 'P0001'; end if;
    if k = 'exam_booked' and team_step_no(p.step) > team_step_no('exam') then raise exception 'You already passed' using errcode = 'P0001'; end if;
    if dk is not null then
      v := team_tracker_day(coalesce(c ->> 'date', today), k = 'exam_booked');
      if c ->> 'date' is not null and (left(v, 10) < today or left(v, 10)::date > today::date + 365) then raise exception 'Pick a day from today on' using errcode = 'P0001'; end if;
      p.dates := p.dates || jsonb_build_object(dk, v);
    end if;
    if k = 'exam_booked' then p.dates := p.dates - 'said_result'; end if;
    if not retake then p.done := p.done || jsonb_build_object(k, stamp); end if;
    if k = 'fingerprints_done' then p.dates := p.dates || jsonb_build_object('fingerprints_done', today); end if;
    lbl := case when retake then 'Retake booked' else item -> k ->> 0 end;
    perform team_people_say(p.id, null, page, 'done', lbl || case when dk is not null and c ->> 'date' is not null then ': ' || to_char(left(v, 10)::date, 'Dy Mon FMDD') else '' end);
    if k = 'exam_booked' and not retake and p.step = 'studying' then go := 'exam'; end if;
  elsif c ? 'result' then
    v := c ->> 'result';
    if v is null or v not in ('passed', 'failed', 'no_show') then raise exception 'Pick how the test went' using errcode = 'P0001'; end if;
    p.dates := p.dates || jsonb_build_object('exam_result', v, 'exam_result_at', today, 'said_result', true);
    update team_path set said = jsonb_build_object('result', v, 'at', now()) where person_id = p.id;
    if v = 'passed' then p.done := p.done || jsonb_build_object('exam_passed', stamp); go := 'passed'; perform team_people_say(p.id, null, page, 'note', 'Says they passed the exam');
    else p.done := p.done - 'exam_booked'; p.dates := p.dates - 'retake_at'; go := 'studying'; perform team_people_say(p.id, null, page, 'step', case v when 'failed' then 'Failed the exam' else 'Missed the exam' end); end if;
  elsif c ? 'npn' then
    v := btrim(coalesce(c ->> 'npn', ''));
    if v !~ '^[0-9]{5,10}$' then raise exception 'An NPN is 5 to 10 digits' using errcode = 'P0001'; end if;
    p.npn := v; p.done := p.done || jsonb_build_object('npn_issued', stamp); p.dates := p.dates || jsonb_build_object('npn_at', today);
    perform team_people_say(p.id, null, page, 'done', 'NPN issued');
  elsif c ? 'carrier' then
    if not exists (select 1 from jsonb_array_elements(p.carriers) x where x ->> 'name' = c -> 'carrier' ->> 'name' and x ->> 'status' = 'Sent to Producer') then raise exception 'That contract isn''t waiting on you' using errcode = 'P0001'; end if;
    p.carriers := (select jsonb_agg(case when x ->> 'name' = c -> 'carrier' ->> 'name' then jsonb_build_object('name', x ->> 'name', 'status', 'Sent to Carrier', 'at', today, 'src', 'self', 'by', page, 'on', today) else x end order by i) from jsonb_array_elements(p.carriers) with ordinality z(x, i));
    perform team_people_say(p.id, null, page, 'note', 'Signed the ' || (c -> 'carrier' ->> 'name') || ' contract');
  elsif c ? 'blocker' then
    v := nullif(btrim(left(coalesce(c ->> 'blocker', ''), 120)), '');
    p.blocker := case when v is not null then stamp || jsonb_build_object('note', v) end;
    perform team_people_say(p.id, null, page, 'note', coalesce('I''m stuck: ' || v, 'All clear now'));
  elsif c ? 'confirm' then perform team_people_say(p.id, null, page, 'confirm', 'Says they''re still in');
  else raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  if go is not null and go <> p.step then
    if app is not null then perform team_people_app_stage(app, go, page); else perform team_people_say(p.id, null, page, 'step', team_step_word(p.step) || ' → ' || team_step_word(go)); end if;
    p.step := go; p.step_at := now(); p.step_dates := p.step_dates || jsonb_build_object(go, now());
  end if;
  update team_people set step = p.step, step_at = p.step_at, step_dates = p.step_dates, dates = p.dates, done = p.done, npn = p.npn, carriers = p.carriers, blocker = p.blocker,
         confirmed_at = now(), confirmed_by = page, updated_at = now() where id = p.id;
end; $$;

create function public.team_own_snap(p_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select team_ai_snap(p_id) || jsonb_build_object('npn', p.npn, 'said', w.said) from team_people p left join team_path w on w.person_id = p.id where p.id = p_id $$;

-- One tap. p_key null = the one they were asked last (an email's link). p_pick = { id, date?, text?, npn? }: the answer has to be one that was offered.
create function public.team_own_answer(p_person uuid, p_key text, p_pick jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare p team_people; q team_own_asks; a jsonb; c jsonb; z text; today date; b jsonb; word text; nxt date; k text; first_ boolean := true;
        -- the next step on their card, when nothing was asked: what it saves, the button's words, and whether it needs a day
        steps jsonb := '{"contracts":"I signed them all","states":"I bought them","state_proof":"I sent it","academy_exam":"I passed","expectations":"I signed it","crm":"I have it","orientation":"Signed up","mocks":"All 8"}';
begin
  select * into p from team_people where id = p_person for update;
  if p.id is null or team_path_shut(p) then raise exception 'This page is closed' using errcode = 'P0001', hint = 'out'; end if;
  if not team_own_on(p.team_id) then raise exception 'This isn''t on for your team yet' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_pick) is distinct from 'object' then raise exception 'Pick an answer' using errcode = 'P0001'; end if;
  z := team_own_reach(p) ->> 'tz'; today := (now() at time zone z)::date;
  if p_key like 'step:%' then
    k := substr(p_key, 6);
    if not steps ? k then raise exception 'Your leader marks that one' using errcode = 'P0001'; end if;
    insert into team_own_asks as x (person_id, ask_key, team_id, ask) values (p.id, p_key, p.team_id, jsonb_build_object('key', p_key, 'kind', 'step', 'text', steps ->> k, 'answers', jsonb_build_array(
        jsonb_build_object('id', 'yes', 'label', steps ->> k) || case when k = 'orientation' then jsonb_build_object('date', k) else jsonb_build_object('changes', jsonb_build_array(jsonb_build_object('done', k))) end)))
      on conflict (person_id, ask_key) do update set status = 'open', said = null, said_at = null, back = null where x.status <> 'open';
  end if;
  select * into q from team_own_asks x where x.person_id = p.id and (x.ask_key = p_key or (p_key is null and x.status in ('open', 'later') and cardinality(x.told) > 0
     and exists (select 1 from jsonb_array_elements(x.ask -> 'answers') e where e ->> 'id' = p_pick ->> 'id'))) order by x.told[cardinality(x.told)] desc nulls last limit 1 for update;
  if q.person_id is null or q.status = 'closed' then raise exception 'That one is already up to date' using errcode = 'P0001', hint = 'done'; end if;
  if q.status = 'answered' then raise exception 'You already answered that. Tap Undo to change it.' using errcode = 'P0001', hint = 'done'; end if;
  select e into a from jsonb_array_elements(q.ask -> 'answers') e where e ->> 'id' = p_pick ->> 'id' limit 1;
  if a is null then raise exception 'That answer is gone' using errcode = 'P0001'; end if;
  word := a ->> 'label'; b := team_own_snap(p.id);
  -- settled first, so the change itself doesn't close it as "somebody else did"
  if a ? 'again' then nxt := today + least(greatest((a ->> 'again')::int, 1), 30); end if;
  if a ? 'words' then nxt := today + 3; end if;                     -- something's in the way: ask again in a few days
  update team_own_asks set status = case when nxt is null then 'answered' else 'later' end, next_on = nxt, told = case when nxt is null then told else '{}' end where person_id = p.id and ask_key = q.ask_key;
  if a ? 'date' then
    if p_pick ->> 'date' is null then raise exception 'Pick a day' using errcode = 'P0001'; end if;
    perform team_own_apply(p.id, jsonb_build_object('done', a ->> 'date', 'date', p_pick ->> 'date'), z);
    word := case when a ->> 'label' like 'Pick%' then 'Booked' else a ->> 'label' end || ', ' || to_char(left(p_pick ->> 'date', 10)::date, 'Dy Mon FMDD');
  elsif a ? 'npn' then perform team_own_apply(p.id, jsonb_build_object('npn', p_pick ->> 'npn'), z); word := 'My license is back';
  elsif a ? 'words' then
    if nullif(btrim(coalesce(p_pick ->> 'text', '')), '') is null then raise exception 'Tell us what''s in the way' using errcode = 'P0001'; end if;
    perform team_own_apply(p.id, jsonb_build_object('blocker', p_pick ->> 'text'), z);
  else for c in select * from jsonb_array_elements(coalesce(a -> 'changes', '[]'::jsonb)) loop perform team_own_apply(p.id, c, z); end loop; end if;
  if nxt is not null and not a ? 'words' then perform team_people_say(p.id, null, split_part(btrim(p.name), ' ', 1) || ' (their page)', 'note', (q.ask ->> 'text') || ' ' || word); end if;
  update team_own_asks set said = left(word, 160), said_at = now(), back = jsonb_build_object('before', b, 'after', team_own_snap(p.id)) where person_id = p.id and ask_key = q.ask_key;
  -- an alert about it that hasn't gone out yet is dropped
  delete from notification_pushes g using notifications n where n.id = g.notification_id and g.status = 'queued' and n.type in ('my_step', 'my_step_nudge') and n.data ->> 'person_id' = p.id::text;
  return jsonb_build_object('ok', true, 'key', q.ask_key, 'said', word);
end; $$;

-- Take it back: everything as it was, and the question is open again. Not once something else has changed since.
create function public.team_own_undo(p_person uuid, p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare q team_own_asks; b jsonb; page text; p team_people;
begin
  select * into p from team_people where id = p_person for update;
  if p.id is null or team_path_shut(p) then raise exception 'This page is closed' using errcode = 'P0001', hint = 'out'; end if;
  select * into q from team_own_asks where person_id = p.id and ask_key = p_key for update;
  if q.back is null or q.said_at < now() - interval '2 days' or q.said_at < (select max(x.said_at) from team_own_asks x where x.person_id = p.id) then raise exception 'That can''t be undone now' using errcode = 'P0001'; end if;
  if team_own_snap(p.id) - 'c' is distinct from (q.back -> 'after') - 'c' then raise exception 'Something changed since. Ask your leader to fix it.' using errcode = 'P0001', hint = 'changed'; end if;
  b := q.back -> 'before'; page := split_part(btrim(p.name), ' ', 1) || ' (their page)';
  update team_people t set step = x.step, step_at = x.step_at, step_dates = x.step_dates, dates = x.dates, done = x.done, carriers = x.carriers, blocker = x.blocker, npn = b ->> 'npn',
         confirmed_at = (b -> 'c' ->> 'confirmed_at')::timestamptz, confirmed_by = b -> 'c' ->> 'confirmed_by', updated_at = now()
    from jsonb_populate_record(null::team_people, b -> 'p') x where t.id = p.id;
  update team_path set said = nullif(b -> 'said', 'null'::jsonb) where person_id = p.id;
  if jsonb_typeof(b -> 'a') = 'object' and b -> 'a' is distinct from q.back -> 'after' -> 'a' then
    update team_applications set stage = b -> 'a' ->> 'stage', stage_at = (b -> 'a' ->> 'stage_at')::timestamptz where id = (b -> 'a' ->> 'id')::uuid;
    insert into team_application_log (application_id, by_name, kind, from_stage, to_stage) values ((b -> 'a' ->> 'id')::uuid, page, 'stage', q.back -> 'after' -> 'a' ->> 'stage', b -> 'a' ->> 'stage');
  end if;
  perform team_people_say(p.id, null, page, 'note', 'Took back: ' || q.said);
  update team_own_asks set status = case when ask_key like 'step:%' then 'closed' else 'open' end, said = null, said_at = null, next_on = null, back = null where person_id = p.id and ask_key = p_key;
  return jsonb_build_object('ok', true);
end; $$;

-- The card, the bell and the portal read this. ask = the open one that matters most, asked or not yet.
create function public.team_own_card(p team_people) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'ask', (select (a.ask - 'urgent') || jsonb_build_object('status', a.status) from team_own_asks a where a.person_id = p.id and a.status = 'open' and a.ask_key not like 'step:%' and cardinality(a.told) > 0 and team_own_facts(a.ask, p)
             order by (a.ask ->> 'urgent')::int, a.told[1] limit 1),
    'last', (select jsonb_build_object('key', a.ask_key, 'said', a.said, 'at', a.said_at) from team_own_asks a where a.person_id = p.id and a.said_at > now() - interval '1 day' and a.back is not null order by a.said_at desc limit 1)) $$;

-- ── 5. an agent's own calls ──────────────────────────────────────────────────────────────────────────────────────────
create function public.my_own_person() returns team_people language sql stable security definer set search_path = public as $$
  select p.* from team_people p join profiles u on u.id = p.agent_id and u.role::text = 'agent' and u.deleted_at is null and coalesce(u.is_active, true)
   where p.agent_id = auth.uid() and p.out is null and team_own_on(p.team_id) and not team_path_shut(p) and not exists (select 1 from team_leaders(p.team_id) l where l = p.agent_id) order by p.created_at limit 1 $$;
create function public.my_next_step() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p team_people := my_own_person();
begin
  if p.id is null then return '{"on":false}'::jsonb; end if;
  return jsonb_build_object('on', true, 'me', jsonb_build_object('id', p.id, 'step', p.step, 'step_at', p.step_at, 'dates', p.dates, 'carriers', p.carriers, 'states', to_jsonb(p.states), 'npn', p.npn is not null, 'blocker', p.blocker,
      'done', coalesce((select w.done from team_path w where w.person_id = p.id), '{}'::jsonb) || p.done),
    'rules', coalesce((select s.rules from team_tracker_settings s where s.team_id = p.team_id), '{}'::jsonb)) || team_own_card(p);
end; $$;
create function public.my_next_answer(p_key text, p_pick jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare p team_people := my_own_person(); r jsonb;
begin
  if p.id is null then raise exception 'Nothing to answer right now' using errcode = 'P0001'; end if;
  r := team_own_answer(p.id, p_key, p_pick); return my_next_step() || jsonb_build_object('said', r ->> 'said');
end; $$;
create function public.my_next_undo(p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare p team_people := my_own_person();
begin
  if p.id is null then raise exception 'Nothing to undo' using errcode = 'P0001'; end if;
  perform team_own_undo(p.id, p_key); return my_next_step();
end; $$;
-- A receipt or certificate for the step they're on. The file itself goes through the recruit-path function, like a recruit's.
create function public.my_next_file_new(p_kind text, p_name text, p_ext text) returns jsonb language plpgsql security definer set search_path = public as $$
declare p team_people := my_own_person(); f team_path_files; fid uuid := gen_random_uuid();
begin
  if p.id is null then raise exception 'This page is closed' using errcode = 'P0001'; end if;
  if p_ext is null or p_ext not in ('pdf', 'jpg', 'png', 'heic', 'webp') then raise exception 'Use a photo or a PDF' using errcode = 'P0001'; end if;
  delete from team_path_files where person_id = p.id and not ready and at < now() - interval '1 day';
  if (select count(*) from team_path_files where person_id = p.id) >= 40 then raise exception 'That''s a lot of files. Ask your leader.' using errcode = 'P0001'; end if;
  insert into team_path_files (id, person_id, kind, name, path) values (fid, p.id, p_kind, coalesce(nullif(btrim(left(p_name, 160)), ''), p_kind), p.team_id || '/' || p.id || '/' || fid || '.' || p_ext) returning * into f;
  return jsonb_build_object('id', f.id, 'path', f.path);
exception when check_violation or not_null_violation then raise exception 'Pick what the file is' using errcode = 'P0001';
end; $$;
create function public.my_next_file_done(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare p team_people := my_own_person(); f team_path_files;
begin
  select * into f from team_path_files where id = p_id and person_id = p.id for update;
  if f.id is null or not exists (select 1 from storage.objects o where o.bucket_id = 'recruit-files' and o.name = f.path) then raise exception 'That file didn''t upload. Try again.' using errcode = 'P0001'; end if;
  if not f.ready then update team_path_files set ready = true, at = now() where id = f.id; perform team_people_say(p.id, null, split_part(btrim(p.name), ' ', 1) || ' (their page)', 'note', 'Added a file: ' || f.kind); end if;
end; $$;

-- ── 6. a Team Leader's calls ─────────────────────────────────────────────────────────────────────────────────────────
create function public.team_own_lead(p_id uuid) returns team_people language plpgsql stable security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); p team_people;
begin
  select * into p from team_people where id = p_id and team_id = tid;
  if p.id is null or team_path_shut(p) then raise exception 'They aren''t on your list anymore' using errcode = 'P0001'; end if;
  if not team_own_on(tid) then raise exception 'This isn''t on for your team yet' using errcode = 'P0001'; end if;
  return p;
end; $$;
-- Nudge: one more friendly reminder, never a second thing on the same day. Somebody with a portal gets it by email (recruit_nudge).
create function public.team_own_nudge(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare p team_people := team_own_lead(p_id); r jsonb := team_own_reach(p); a team_own_asks; today date; nid uuid; f text := split_part(btrim(p.name), ' ', 1); who text := (select split_part(btrim(full_name), ' ', 1) from profiles where id = auth.uid());
begin
  perform 1 from team_people where id = p.id for update;
  today := (now() at time zone (r ->> 'tz'))::date;
  if r ->> 'how' = 'mail' then return jsonb_build_object('how', 'mail'); end if;
  if r ->> 'how' <> 'bell' then raise exception 'There''s no way to message % yet. Call or text instead.', f using errcode = 'P0001'; end if;
  if (r ->> 'told_on')::date >= today or exists (select 1 from notifications n where n.profile_id = p.agent_id and n.type = 'my_step_nudge' and (n.created_at at time zone (r ->> 'tz'))::date = today) then
    raise exception '% already got one today. Call or text if it can''t wait.', f using errcode = 'P0001'; end if;
  select * into a from team_own_asks where person_id = p.id and status = 'open' and cardinality(told) > 0 order by told[1] limit 1;
  nid := notify(p.agent_id, 'my_step_nudge', coalesce(a.ask ->> 'text', 'Checking in'), who || ' is checking in. One tap is all it takes.', '/agent?step=1', false, 'own:' || p.id || ':' || today || ':nudge',
                jsonb_build_object('team_id', p.team_id, 'person_id', p.id, 'ask', a.ask_key));
  if nid is null then raise exception 'That didn''t go out. Call or text instead.' using errcode = 'P0001'; end if;
  update notification_pushes set send_after = now() where notification_id = nid and status = 'queued';
  update team_own_asks set told = told || now() where person_id = p.id and ask_key = a.ask_key;
  perform team_people_say(p.id, auth.uid(), (select full_name from profiles where id = auth.uid()), 'note', 'Sent a nudge');
  return jsonb_build_object('how', 'bell');
end; $$;
-- "Marcus says passed": the leader knows it's true.
create function public.team_own_confirm(p_id uuid, p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare p team_people := team_own_lead(p_id); who text := (select full_name from profiles where id = auth.uid()); w jsonb := '{"exam_passed":"passed the test","license":"bought the license","npn_issued":"has the NPN","contracts":"signed the contracts"}';
begin
  if p_key is null or not w ? p_key or not (p.done ? p_key or exists (select 1 from team_path x where x.person_id = p.id and x.done ? p_key)) then raise exception 'Nothing to confirm' using errcode = 'P0001'; end if;
  update team_people set done = done || jsonb_build_object(p_key, jsonb_build_object('at', now(), 'by', who)), confirmed_at = now(), confirmed_by = who, updated_at = now() where id = p.id;
  perform team_people_say(p.id, auth.uid(), who, 'confirm', 'Confirmed: ' || (w ->> p_key));
  return jsonb_build_object('ok', true);
end; $$;
create function public.team_own_rules(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); r jsonb; k text; v jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Nothing to save' using errcode = 'P0001'; end if;
  select coalesce(rules -> 'own', '{}'::jsonb) into r from team_tracker_settings where team_id = tid for update;
  for k, v in select * from jsonb_each(p) loop
    if k not in ('nudges', 'quiet_days', 'from', 'to') then continue; end if;
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric % 1 <> 0 then raise exception 'Use whole numbers' using errcode = 'P0001'; end if;
    if k = 'nudges' and (v #>> '{}')::int not between 0 and 5 then raise exception 'Reminders: 0 to 5' using errcode = 'P0001'; end if;
    if k = 'quiet_days' and (v #>> '{}')::int not between 1 and 30 then raise exception 'Gone quiet: 1 to 30 days' using errcode = 'P0001'; end if;
    if k in ('from', 'to') and (v #>> '{}')::int not between 7 and 21 then raise exception 'Ask between 7 AM and 9 PM' using errcode = 'P0001'; end if;
    r := r || jsonb_build_object(k, v);
  end loop;
  if coalesce((r ->> 'to')::int, 20) <= coalesce((r ->> 'from')::int, 9) then raise exception 'The last hour comes after the first' using errcode = 'P0001'; end if;
  update team_tracker_settings set rules = rules || jsonb_build_object('own', r), updated_at = now(), updated_by = auth.uid() where team_id = tid;
  return jsonb_build_object('ok', true);
end; $$;

-- ── 7. the switch ────────────────────────────────────────────────────────────────────────────────────────────────────
-- On: open questions to leaders close (the run asks the person instead); what a leader already answered stays answered. Off: the other way.
create function public.team_own_switch(p_team uuid, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into team_tracker_settings (team_id, own_updates) values (p_team, p_on) on conflict (team_id) do update set own_updates = excluded.own_updates;
  if p_on then update team_ai_asks set status = 'closed' where team_id = p_team and status in ('open', 'unconfirmed');
  else update team_own_asks set status = 'closed' where team_id = p_team and status in ('open', 'later'); end if;
end; $$;

-- ── 8. small additions to what's there ───────────────────────────────────────────────────────────────────────────────
do $do$
declare d text; a text; n int;
begin
  -- the one wall: while it's on, nothing can make a question for a leader
  d := pg_get_functiondef('public.team_ai_ask_put(uuid, uuid, date, jsonb)'::regprocedure); a := '  for x in select * from jsonb_array_elements(coalesce(p_asks,';
  if position('team_own_on' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1245: team_ai_ask_put changed since this was written'; end if;
    execute replace(d, a, '  if team_own_on(p_team) then return; end if;' || chr(10) || a);
  end if;
  -- the leader's page and bell
  d := pg_get_functiondef('public.team_tracker()'::regprocedure); a := '''door'', door_for(tid))';
  if position('team_own_json' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1245: team_tracker changed since this was written'; end if;
    execute replace(d, a, a || ' || case when s.own_updates then jsonb_build_object(''own'', team_own_json(tid)) else ''{}''::jsonb end');
  end if;
  d := pg_get_functiondef('public.team_tracker_asks(text)'::regprocedure); a := 'return jsonb_build_object(''on'', true, ';
  if position('team_own_on' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1245: team_tracker_asks changed since this was written'; end if;
    execute replace(d, a, a || '''own'', team_own_on(tid), ');
  end if;
  -- "has gone quiet" is part of the one message a day
  d := pg_get_functiondef('public.my_path_quiet(timestamptz)'::regprocedure); a := 'and tracker_notes_on(w.team_id)';
  if position('team_own_on' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1245: my_path_quiet changed since this was written'; end if;
    execute replace(d, a, a || ' and not team_own_on(w.team_id)');
  end if;
  -- the email run: what they're being asked, if it's due today
  d := pg_get_functiondef('public.my_path_mail_list(timestamptz)'::regprocedure); a := '''rules'', s.rules, ''me'',';
  if position('team_own' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1245: my_path_mail_list changed since this was written'; end if;
    execute replace(d, a, '''rules'', s.rules, ''own'', case when s.own_updates then coalesce((select jsonb_build_object(''ask'', q.ask, ''n'', cardinality(q.told)) from team_own_asks q where q.person_id = w.person_id and q.status = ''open'' and team_own_facts(q.ask, p)
      and cardinality(q.told) <= coalesce((s.rules -> ''own'' ->> ''nudges'')::int, 2) and not exists (select 1 from unnest(q.told) t where (t at time zone w.tz)::date >= (p_now at time zone w.tz)::date) order by (q.ask ->> ''urgent'')::int limit 1), ''{}''::jsonb) end, ''me'',');
  end if;
  -- a leader's Nudge is that day's one email
  d := pg_get_functiondef('public.recruit_nudge(uuid)'::regprocedure); a := '  update team_path set mails = mails || jsonb_build_object(''nudge'', now()) where person_id = w.person_id;';
  if position('team_own_on' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1245: recruit_nudge changed since this was written'; end if;
    execute replace(d, a, '  if team_own_on(w.team_id) then
    if (w.mail_at at time zone w.tz)::date >= (now() at time zone w.tz)::date then raise exception ''They already got an email today. Call or text if it can''''t wait.'' using errcode = ''P0001''; end if;
    update team_path set mail_at = now() where person_id = w.person_id;
  end if;' || chr(10) || a);
  end if;
  -- the recruit's portal: the same question, and one tap to answer it or take it back
  d := pg_get_functiondef('public.recruit_view(uuid, boolean)'::regprocedure); a := '  return jsonb_build_object(' || chr(10) || '    ''me'', me ||';
  if position('team_own_card' in d) = 0 then
    d := replace(d, chr(13), '');
    if position(a in d) = 0 then raise exception 'P1245: recruit_view changed since this was written'; end if;
    execute replace(d, a, '  return case when s.own_updates and not p_leader then jsonb_build_object(''own'', team_own_card(p)) else ''{}''::jsonb end || jsonb_build_object(' || chr(10) || '    ''me'', me ||');
  end if;
  d := pg_get_functiondef('public.recruit_save(jsonb, text)'::regprocedure); a := '  perform recruit_change(w.person_id, p_change, p_tz, null);';
  if position('team_own_answer' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1245: recruit_save changed since this was written'; end if;
    execute replace(d, a, '  if p_change ? ''own'' then perform team_own_answer(w.person_id, p_change -> ''own'' ->> ''key'', p_change -> ''own'' -> ''pick''); return recruit_view(w.person_id, false); end if;
  if p_change ? ''own_undo'' then perform team_own_undo(w.person_id, p_change ->> ''own_undo''); return recruit_view(w.person_id, false); end if;' || chr(10) || a);
  end if;
  -- Settings › Notifications: each person sees only the rows that can reach them
  d := pg_get_functiondef('public.my_notification_list()'::regprocedure); a := 'and (t.type <> ''team_news'' or team_news_team() is not null)';
  if position('my_step' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1245: my_notification_list changed since this was written'; end if;
    execute replace(d, a, a || '
     and (t.type not like ''my\_step%'' or (my_own_person()).id is not null)
     and (t.type <> ''tracker_day'' or exists (select 1 from lead where team_own_on(id)))
     and (t.type <> ''tracker_question'' or not exists (select 1 from lead where team_own_on(id)))');
  end if;
end $do$;

-- ── 9. who may call what ─────────────────────────────────────────────────────────────────────────────────────────────
do $do$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'team\_own\_%' or proname in ('my_own_person', 'my_next_step', 'my_next_answer', 'my_next_undo', 'my_next_file_new', 'my_next_file_done')) loop
    execute format('revoke all on function %s from public, anon, authenticated, recruit', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;
grant execute on function public.my_next_step(), public.my_next_answer(text, jsonb), public.my_next_undo(text), public.my_next_file_new(text, text, text), public.my_next_file_done(uuid),
  public.team_own_nudge(uuid), public.team_own_confirm(uuid, text), public.team_own_rules(jsonb) to authenticated;

-- ── 10. the test team, nobody else ───────────────────────────────────────────────────────────────────────────────────
select public.team_own_switch(public.test_team_id(), true) where public.test_team_id() is not null;
