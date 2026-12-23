-- P1233 — the Tracker's own notifications for Team Leaders. They replace the check-in questions in Athena's chat.
--   * A question stays one shared row in team_ai_asks (first answer wins, Undo, "Not sure"). It is shown in the bell and on the
--     person's page instead of in the chat. News is one row per leader in notifications.
--   * tracker_notes_on(team): switched per team (team_ai.cfg.tracker_notes). Only the test team is on after this file.
--   * Only Team Leaders of that team get or can read any of it.
--   * team_ai_asks.recruit: for P1234 (ask the recruit first). Nothing writes it yet.
alter table public.team_ai_asks add column if not exists recruit jsonb;

create or replace function public.tracker_notes_on(p_team uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_on and coalesce((cfg ->> 'tracker_notes')::boolean, false) from team_ai where team_id = p_team), false)
$$;

-- 1. The types. A question can't be muted and isn't a bell row of its own (the bell shows the question itself).
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
values ('tracker_question', array['agent'], 'Questions about your people', false, null, false, true, false, true, 164, false),
       ('tracker_exam', array['agent'], 'Exam days and results', false, null, true, true, false, true, 165, true),
       ('tracker_stuck', array['agent'], 'Someone is stuck or behind', false, null, true, false, false, true, 166, true),
       ('tracker_move', array['agent'], 'Someone moves forward', false, null, true, false, false, true, 167, true)
on conflict (type) do nothing;

-- The settings list: Tracker and Athena rows only for the Team Leaders who get them.
create or replace function public.my_notification_list()
returns jsonb language sql stable security definer set search_path = public as $$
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
$$;

-- 2. What somebody changed, kept until every leader's bell has it ---------------------------------------------------------------
create table if not exists public.team_tracker_news (
  id        bigint generated always as identity primary key,
  team_id   uuid not null references public.agent_teams(id) on delete cascade,
  person_id uuid not null references public.team_people(id) on delete cascade,
  kind      text not null check (kind in ('result', 'exam', 'step', 'stuck', 'out')),
  step      text, was text,             -- the step now, and before
  note      text, old_note text,        -- the result, the exam day or what's in the way
  by_id     uuid references public.profiles(id) on delete set null,
  at        timestamptz not null default now()
);
create index if not exists team_tracker_news_team on public.team_tracker_news (team_id, at);
create index if not exists team_tracker_news_person on public.team_tracker_news (person_id);
alter table public.team_tracker_news enable row level security;
revoke all on public.team_tracker_news from public, anon, authenticated;

create or replace function public.team_people_news() returns trigger
language plpgsql security definer set search_path = public as $$
declare who uuid; a jsonb := coalesce(old.dates, '{}'); b jsonb := coalesce(new.dates, '{}'); ex text; k text; nt text; ol text;
begin
  -- an answer to a question: every leader already sees it on the question
  if coalesce(current_setting('ohvara.ask', true), '') <> '' or not tracker_notes_on(new.team_id) then return null; end if;
  if new.confirmed_at is distinct from old.confirmed_at or new.confirmed_at = now() then who := auth.uid();                        -- a leader, on the Tracker or through Athena
  elsif new.application_id is not null and new.step is distinct from old.step and new.step <> 'selling' then   -- Recruiting moved them; whoever opens the page isn't who did it
    select l.by_id into who from team_application_log l where l.application_id = new.application_id and l.kind = 'stage' order by l.at desc, l.id desc limit 1;
  end if;
  if new.out is not null then
    if old.out is null then insert into team_tracker_news (team_id, person_id, kind, step, was, by_id) values (new.team_id, new.id, 'out', new.step, old.step, who); end if;
    return null;
  end if;
  ex := case when b ->> 'exam_at' is distinct from a ->> 'exam_at' then 'exam_at' when b ->> 'retake_at' is distinct from a ->> 'retake_at' then 'retake_at' end;
  if b ->> 'exam_result' is not null and (b ->> 'exam_result' is distinct from a ->> 'exam_result' or b ->> 'exam_result_at' is distinct from a ->> 'exam_result_at') then k := 'result'; nt := b ->> 'exam_result';
  elsif ex is not null and b ->> ex is not null and new.step in ('studying', 'exam') then k := 'exam'; nt := b ->> ex; ol := a ->> ex;
  elsif new.step is distinct from old.step then k := 'step'; end if;
  if k is not null then insert into team_tracker_news (team_id, person_id, kind, step, was, note, old_note, by_id) values (new.team_id, new.id, k, new.step, old.step, nt, ol, who); end if;
  if new.blocker ->> 'note' is not null and new.blocker ->> 'note' is distinct from old.blocker ->> 'note' then
    insert into team_tracker_news (team_id, person_id, kind, step, was, note, by_id) values (new.team_id, new.id, 'stuck', new.step, old.step, new.blocker ->> 'note', who);
  end if;
  return null;
end; $$;
drop trigger if exists team_people_news on public.team_people;
create trigger team_people_news after update on public.team_people for each row
  when (old.step is distinct from new.step or old.dates is distinct from new.dates or old.blocker is distinct from new.blocker or old.out is distinct from new.out)
  execute function public.team_people_news();

-- 3. Writing: the questions (shared with Athena's own post) and one leader's notifications -----------------------------------------
create or replace function public.team_ai_ask_put(p_team uuid, p_leader uuid, p_day date, p_asks jsonb) returns void
language plpgsql security definer set search_path = public as $$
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
end; $$;

create or replace function public.team_ai_post(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid := (p ->> 'team_id')::uuid; lid uuid := (p ->> 'leader_id')::uuid; mid uuid; d date;
begin
  if not exists (select 1 from team_leaders(tid) l where l = lid) then return null; end if;
  if p ? 'usage' then
    insert into team_ai_usage (team_id, leader_id, model, tokens, micros) values (tid, lid, p -> 'usage' ->> 'model', coalesce(p -> 'usage' -> 'tokens', '{}'::jsonb), (p -> 'usage' ->> 'micros')::bigint);
  end if;
  insert into team_ai_prefs (team_id, leader_id) values (tid, lid) on conflict do nothing;
  -- one check-in and one wrap-up a day, even if two runs overlap
  if p ? 'checked' then update team_ai_prefs set checked_on = (p ->> 'checked')::date where team_id = tid and leader_id = lid and checked_on is distinct from (p ->> 'checked')::date; if not found then return null; end if; end if;
  if p ? 'wrapped' then update team_ai_prefs set wrapped_on = (p ->> 'wrapped')::date where team_id = tid and leader_id = lid and wrapped_on is distinct from (p ->> 'wrapped')::date; if not found then return null; end if; end if;
  select (now() at time zone tz)::date into d from team_ai_prefs where team_id = tid and leader_id = lid;
  perform team_ai_ask_put(tid, lid, d, p -> 'asks');
  if coalesce(p ->> 'text', '') = '' and jsonb_array_length(coalesce(p -> 'cards', '[]'::jsonb)) = 0 then return null; end if;
  insert into team_ai_messages (team_id, leader_id, role, text, cards) values (tid, lid, 'athena', left(coalesce(p ->> 'text', ''), 4000), coalesce(p -> 'cards', '[]'::jsonb)) returning id into mid;
  if p ? 'notify' then
    perform notify(lid, coalesce(p -> 'notify' ->> 'type', 'team_ai'), left(p -> 'notify' ->> 'title', 120), left(p -> 'notify' ->> 'detail', 300), '/agent/team?tab=tracker&athena=1', true,
                   'team_ai:' || (p -> 'notify' ->> 'key'), '{}'::jsonb);
  end if;
  return mid;
end; $$;

-- One leader's share of a run: the questions, then the bell rows. push = also on the phone, now: the run already kept to the
-- leader's own quiet hours. A question somebody answered a moment ago is never sent.
create or replace function public.team_tracker_post(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare tid uuid := (p ->> 'team_id')::uuid; lid uuid := (p ->> 'leader_id')::uuid; d date; x jsonb; nid uuid; n int := 0;
begin
  if not tracker_notes_on(tid) or not exists (select 1 from team_leaders(tid) l where l = lid) then return 0; end if;
  insert into team_ai_prefs (team_id, leader_id) values (tid, lid) on conflict do nothing;
  if p ? 'checked' then update team_ai_prefs set checked_on = (p ->> 'checked')::date where team_id = tid and leader_id = lid and checked_on is distinct from (p ->> 'checked')::date; if not found then return 0; end if; end if;
  select (now() at time zone tz)::date into d from team_ai_prefs where team_id = tid and leader_id = lid;
  perform team_ai_ask_put(tid, lid, d, p -> 'asks');
  for x in select * from jsonb_array_elements(coalesce(p -> 'notes', '[]'::jsonb)) loop
    if x ->> 'type' not like 'tracker\_%' then continue; end if;
    if jsonb_array_length(coalesce(x -> 'asks', '[]'::jsonb)) > 0 and not exists (select 1 from team_ai_asks k where k.team_id = tid and k.status = 'open' and x -> 'asks' ? k.ask_key) then continue; end if;
    nid := notify(lid, x ->> 'type', left(x ->> 'title', 120), nullif(left(coalesce(x ->> 'detail', ''), 300), ''), left(x ->> 'link', 300), false, left('trk:' || (x ->> 'key'), 200),
                  jsonb_strip_nulls(jsonb_build_object('team_id', tid, 'person_id', x -> 'person_id', 'keys', x -> 'keys', 'asks', x -> 'asks', 'push', x -> 'push')));
    if nid is null then continue; end if;
    n := n + 1;
    if (x ->> 'push')::boolean then update notification_pushes set send_after = now() where notification_id = nid and status = 'queued';
    else delete from notification_pushes where notification_id = nid; end if;
  end loop;
  return n;
end; $$;

-- The count in an open question keeps up with the calendar.
create or replace function public.team_ai_ask_text(p_team uuid, p_key text, p_ask jsonb) returns void
language sql security definer set search_path = public as $$
  update team_ai_asks set ask = p_ask where team_id = p_team and ask_key = p_key and status in ('open', 'unconfirmed') and ask ->> 'key' = p_ask ->> 'key'
$$;

-- 4. What the ten-minute run reads: + notes, news, and per leader what they were told and muted ------------------------------------
create or replace function public.team_ai_tick_data() returns jsonb
language plpgsql security definer set search_path = public as $$
declare t record; res jsonb := '[]'::jsonb; wk timestamptz := (date_trunc('week', now() at time zone 'America/Chicago')) at time zone 'America/Chicago'; nts boolean;
begin
  for t in select a.*, g.name team, g.leader_id owner from team_ai a join agent_teams g on g.id = a.team_id where a.is_on and coalesce(g.active, true) loop
    perform team_people_sync(t.team_id);
    nts := tracker_notes_on(t.team_id);
    delete from team_tracker_news where team_id = t.team_id and at < now() - interval '4 days';
    res := res || jsonb_build_object('team_id', t.team_id, 'team', t.team, 'owner', t.owner, 'cfg', t.cfg, 'notes', nts,
      'rules', coalesce((select rules from team_tracker_settings where team_id = t.team_id), '{}'::jsonb),
      'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'prefs', coalesce(f.prefs, '{}'::jsonb), 'tz', coalesce(f.tz, 'America/Chicago'), 'checked_on', f.checked_on, 'wrapped_on', f.wrapped_on)
                              || case when nts then jsonb_build_object(
                                   'muted', coalesce((select jsonb_agg(y.type) from notification_types y where y.type like 'tracker\_%' and notify_muted(p.id, y.type)), '[]'::jsonb),
                                   'told', coalesce((select jsonb_object_agg(k, jsonb_build_object('at', n.created_at, 'read', n.read, 'type', n.type, 'title', n.title, 'push', coalesce((n.data ->> 'push')::boolean, false)))
                                                       from notifications n cross join lateral jsonb_array_elements_text(coalesce(n.data -> 'keys', '[]'::jsonb)) k
                                                      where n.profile_id = p.id and n.type like 'tracker\_%' and n.created_at > now() - interval '60 days'), '{}'::jsonb)) else '{}'::jsonb end)
                             from profiles p left join team_ai_prefs f on f.leader_id = p.id and f.team_id = t.team_id where p.id in (select team_leaders(t.team_id))), '[]'::jsonb),
      'people', (select coalesce(jsonb_agg(x - 'phone' - 'email' - 'npn' - 'log' || jsonb_build_object('npn', case when x ->> 'npn' is not null then 'yes' end, 'tail', substring(regexp_replace(coalesce(x ->> 'phone', ''), '\D', '', 'g') from '\d{4}$'))), '[]'::jsonb) from jsonb_array_elements(team_people_json(t.team_id)) x),
      'asks', coalesce((select jsonb_agg(jsonb_build_object('key', k.ask_key, 'for_id', k.for_id, 'person_id', k.person_id, 'ask', k.ask, 'status', k.status, 'times', k.times, 'asked_on', k.asked_on, 'next', k.next_on, 'shown', k.shown, 'unsure', k.unsure))
                          from team_ai_asks k where k.team_id = t.team_id and (k.status <> 'closed' or k.asked_on > current_date - 60)), '[]'::jsonb),
      'news', case when nts then coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'person_id', w.person_id, 'kind', w.kind, 'step', w.step, 'was', w.was, 'note', w.note, 'old', w.old_note, 'by_id', w.by_id, 'at', w.at) order by w.id)
                                             from team_tracker_news w where w.team_id = t.team_id), '[]'::jsonb) else '[]'::jsonb end,
      'todos', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'who', d.who, 'text', d.text, 'due', d.due)) from team_ai_todos d
                          where d.team_id = t.team_id and d.remind and d.due is not null and d.pinged_at is null and d.done_at is null), '[]'::jsonb),
      'weeks', (select jsonb_build_object('this', coalesce(sum(s.ap) filter (where s.at >= wk), 0), 'last', coalesce(sum(s.ap) filter (where s.at < wk and s.at >= wk - interval '7 days'), 0))
                  from (select at, ap from team_sales_all(t.team_id) union all select at, ap from team_sender_deals(t.team_id)) s));
  end loop;
  return res;
end; $$;

-- 5. The leader's side --------------------------------------------------------------------------------------------------------------
-- Every question of the team that is open, plus the last week's answers, whoever gave them. Anyone else gets { on: false }.
create or replace function public.team_tracker_asks(p_tz text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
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
end; $$;

-- Take an answer back: whatever it changed is put back, and the question is open again for everyone.
create or replace function public.team_tracker_ask_undo(p_ask text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); q team_ai_asks; a uuid;
begin
  if not tracker_notes_on(tid) then raise exception 'This isn''t on for your team yet' using errcode = 'P0001'; end if;
  select * into q from team_ai_asks where team_id = tid and ask_key = p_ask for update;
  if q.ask_key is null or q.status not in ('answered', 'snoozed') then raise exception 'That one is open already' using errcode = 'P0001'; end if;
  perform set_config('ohvara.ask', p_ask, true);
  for a in select id from team_ai_actions where team_id = tid and ask_key = p_ask and status = 'done' order by at desc loop perform team_ai_undo(a); end loop;
  perform set_config('ohvara.ask', '', true);
  update team_ai_actions set status = 'no', settled_at = now() where team_id = tid and ask_key = p_ask and status = 'waiting';
  update team_ai_asks set status = 'open', said = null, said_by = null, said_at = null, next_on = null, unsure = '{}' where team_id = tid and ask_key = p_ask;
  return jsonb_build_object('ok', true, 'team_id', tid, 'person_id', q.person_id);
end; $$;

-- "Not sure" counts for that leader's day where they are, not the server's.
create or replace function public.team_ai_unsure(p_ask text, p_next text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); q team_ai_asks; d date;
begin
  d := (now() at time zone coalesce((select tz from team_ai_prefs where team_id = tid and leader_id = auth.uid()), 'America/Chicago'))::date;
  update team_ai_asks set unsure = unsure || jsonb_build_object(auth.uid(), d) where team_id = tid and ask_key = p_ask and status in ('open', 'unconfirmed') returning * into q;
  if q.ask_key is null then raise exception 'That one is already answered' using errcode = 'P0001', hint = 'taken'; end if;
  if q.status = 'open' and not exists (select 1 from team_leaders(tid) l where not q.unsure ? l::text) then
    update team_ai_asks set status = 'snoozed', next_on = team_tracker_day(p_next)::date, said = 'Not sure', said_by = auth.uid(), said_at = now(), times = 0 where team_id = tid and ask_key = p_ask;
  end if;
  return jsonb_build_object('ok', true);
end; $$;

-- As in 360, plus: an answer isn't news on top of the question, and an alert about it that hasn't gone out yet is dropped.
create or replace function public.team_ai_answer(p_ask text, p_said text, p_next text, p_changes jsonb, p_was text default null, p_keep boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); q team_ai_asks; x jsonb; aid uuid; res jsonb := '[]'::jsonb; pid uuid;
begin
  select * into q from team_ai_asks where team_id = tid and ask_key = p_ask for update;
  if q.ask_key is null or q.status = 'closed' then raise exception 'That one is already up to date' using errcode = 'P0001'; end if;
  perform set_config('ohvara.ask', p_ask, true);
  -- first saved wins. Changing it takes seeing it: p_was = the answer they saw. p_keep adds to it, otherwise it is put back first.
  if q.status in ('answered', 'snoozed') then
    if p_was is null or p_was is distinct from q.said then raise exception 'That one is already answered' using errcode = 'P0001', hint = 'taken'; end if;
    if not coalesce(p_keep, false) then
      for pid in select id from team_ai_actions where team_id = tid and ask_key = p_ask and status = 'done' order by at desc loop perform team_ai_undo(pid); end loop;
      update team_ai_actions set status = 'no', settled_at = now() where team_id = tid and ask_key = p_ask and status = 'waiting';   -- a Remove nobody tapped yet
    end if;
  end if;
  if jsonb_typeof(coalesce(p_changes, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_changes, '[]'::jsonb)) > 80 then raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) loop
    pid := (x ->> 'person_id')::uuid;
    if q.person_id is not null and pid <> q.person_id then raise exception 'That person is gone' using errcode = 'P0001'; end if;
    aid := team_ai_apply(tid, pid, x -> 'changes', null, p_ask, false);
    res := res || jsonb_build_object('id', aid, 'person_id', pid);
  end loop;
  perform set_config('ohvara.ask', '', true);
  update team_ai_asks set status = case when p_next is not null then 'snoozed' else 'answered' end, next_on = team_tracker_day(coalesce(p_next, '2000-01-01'))::date,
         said = left(p_said, 300), said_by = auth.uid(), said_at = now(), times = 0 where team_id = tid and ask_key = p_ask;
  update team_ai_asks set next_on = null where team_id = tid and ask_key = p_ask and p_next is null;
  delete from notification_pushes g using notifications n where n.id = g.notification_id and g.status = 'queued' and n.type = 'tracker_question' and n.data ->> 'team_id' = tid::text and n.data -> 'asks' = jsonb_build_array(p_ask);
  return res;
end; $$;

-- 6. The test team's two buttons ----------------------------------------------------------------------------------------------------
create or replace function public.admin_test_team_reset()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  -- a fresh start tells them everything again (only the two test leaders' own Tracker rows)
  delete from notifications where type like 'tracker\_%' and profile_id in (select team_leaders(test_team_id()));
  perform test_team_fill();
  insert into agent_team_log (team_id, what, by_id) values (test_team_id(), 'test_reset', auth.uid());
  perform team_ai_kick();
  return admin_test_team();
end; $$;

create or replace function public.admin_test_team_answer()
returns jsonb language plpgsql security definer set search_path = public as $$
declare tid uuid := test_team_id(); own uuid; two uuid; two_name text; q team_ai_asks; a jsonb; r jsonb; said text; nxt text; chg jsonb := '[]'; was text := current_setting('request.jwt.claims', true);
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select leader_id into own from agent_teams where id = tid;
  select id, full_name into two, two_name from profiles where email = 'test-leader-2@ohvara.internal';
  -- the first open question as Test Agent sees them: in the bell, or in the chat before P1233
  if tracker_notes_on(tid) then
    select k.* into q from team_ai_asks k where k.team_id = tid and k.status = 'open' and not k.unsure ? own::text order by (k.ask ->> 'urgent')::int, k.ask ->> 'name' limit 1;
  else
    select k.* into q from team_ai_messages m cross join lateral jsonb_array_elements(m.cards) with ordinality c(card, n)
      join team_ai_asks k on k.team_id = tid and k.ask_key = c.card ->> 'ask_id' and k.status = 'open'
     where m.team_id = tid and m.leader_id = own order by m.at desc, c.n limit 1;
  end if;
  if q.ask_key is null then raise exception 'No open question right now. Reset the test team, then try again in a minute.' using errcode = 'P0001'; end if;
  if jsonb_typeof(q.ask -> 'rows') = 'array' then
    r := q.ask -> 'rows' -> 0; said := (r ->> 'label') || ': Done';
    chg := jsonb_build_array(jsonb_build_object('carrier', jsonb_build_object('name', r ->> 'id', 'status', 'Completed')));
  else
    select x into a from jsonb_array_elements(q.ask -> 'answers') with ordinality z(x, n) where jsonb_typeof(x -> 'changes') = 'array' and x ->> 'id' <> 'remove' order by n limit 1;
    if a is null then select x into a from jsonb_array_elements(q.ask -> 'answers') with ordinality z(x, n) where x ? 'again' and not x ? 'unsure' order by n limit 1; end if;
    if a is null then select x into a from jsonb_array_elements(q.ask -> 'answers') with ordinality z(x, n) where not x ? 'date' and not x ? 'words' and not x ? 'draft' and not x ? 'unsure' and x ->> 'id' <> 'remove' order by n limit 1; end if;
    if a is null then raise exception '% needs a day picked for this one. Answer it yourself, then try the next.', two_name using errcode = 'P0001'; end if;
    said := a ->> 'label'; chg := coalesce(a -> 'changes', '[]');
    nxt := case when a ? 'again' then ((now() at time zone 'America/Chicago')::date + (a ->> 'again')::int)::text end;
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', two, 'role', 'authenticated')::text, true);
  perform team_ai_answer(q.ask_key, said, nxt, case when jsonb_array_length(chg) > 0
    then jsonb_build_array(jsonb_build_object('person_id', coalesce(a ->> 'person_id', q.person_id::text), 'changes', chg)) else '[]'::jsonb end);
  perform set_config('request.jwt.claims', coalesce(was, ''), true);
  return admin_test_team() || jsonb_build_object('answered', jsonb_build_object('ask', q.ask ->> 'text', 'said', said, 'by', two_name));
end; $$;

-- 7. Rights --------------------------------------------------------------------------------------------------------------------------
revoke all on function public.tracker_notes_on(uuid), public.team_people_news(), public.team_ai_ask_put(uuid, uuid, date, jsonb), public.team_tracker_post(jsonb), public.team_ai_ask_text(uuid, text, jsonb),
  public.team_tracker_asks(text), public.team_tracker_ask_undo(text) from public, anon, authenticated;
grant execute on function public.team_tracker_asks(text), public.team_tracker_ask_undo(text) to authenticated;
grant execute on function public.team_tracker_post(jsonb), public.team_ai_ask_text(uuid, text, jsonb), public.tracker_notes_on(uuid) to service_role;

-- 8. The test team first. Saint Imperial is one line, after Brayden's yes. -------------------------------------------------------------
update public.team_ai set cfg = cfg || '{"tracker_notes": true}'::jsonb where team_id = public.test_team_id();
