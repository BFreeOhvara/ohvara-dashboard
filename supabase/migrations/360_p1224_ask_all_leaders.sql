-- P1224, second part (Brayden, Dec 22): every check-in question goes to all of the team's leaders and the first answer settles it
-- for everyone; one question for all of a person's carriers; each carrier keeps who said it and when.
--   * team_ai_asks.shown = which leaders have it, and the day; unsure = leaders who said "Not sure" (it stays open for the others).
--   * team_ai_answer: first saved wins. A different answer after that needs p_was, the answer it replaces.
--   * team_ai_undo: an answer to a check-in question is any leader's to take back. team_ai_confirm: "No, leave it" opens the question again.
--   * team_tracker_import: an Eterna file never overwrites what a leader said. It is asked about.
-- The rest of each function below is as it was in 355 / 358.
alter table public.team_ai_asks add column if not exists shown jsonb not null default '{}'::jsonb, add column if not exists unsure jsonb not null default '{}'::jsonb;
update public.team_ai_asks set shown = jsonb_build_object(for_id, asked_on) where for_id is not null and shown = '{}'::jsonb;

create or replace function public.team_ai_apply(p_team uuid, p_person uuid, p_changes jsonb, p_msg uuid, p_ask text, p_out boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare c jsonb; b jsonb; aid uuid; nm text; st text; p team_people; o jsonb; no_ text; who text; d text := to_char(now() at time zone 'America/Chicago', 'YYYY-MM-DD');
begin
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 12 then raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  select * into p from team_people where id = p_person and team_id = p_team for update;
  if p.id is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  b := team_ai_snap(p_person);
  select full_name into who from profiles where id = auth.uid();
  for c in select * from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(c) <> 'object' or exists (select 1 from jsonb_object_keys(c) k where k not in
         ('done', 'date', 'undo', 'result', 'step', 'course_pct', 'blocker', 'handler', 'handler_name', 'check_at', 'out', 'train', 'came', 'note', 'confirm', 'carrier')) then
      raise exception 'Nothing to change' using errcode = 'P0001';
    end if;
    if c ? 'out' and not coalesce(p_out, false) then raise exception 'Taking someone off needs your tap' using errcode = 'P0001'; end if;
    if c ? 'carrier' then
      nm := btrim(coalesce(c -> 'carrier' ->> 'name', '')); st := coalesce(c -> 'carrier' ->> 'status', '');
      if char_length(nm) not between 2 and 40 or st not in ('Completed', 'Partial', 'Sent to Carrier', 'Sent to Producer', 'Rejected', 'Not Started') then raise exception 'Which carrier, and is it Completed, Partial, Sent or Rejected?' using errcode = 'P0001'; end if;
      -- a leader's word: kept with who and when. The same status again keeps the day it was sent. A file that disagreed is settled (file_no).
      select x into o from team_people t, jsonb_array_elements(t.carriers) x where t.id = p_person and x ->> 'name' = nm limit 1;
      no_ := coalesce(o -> 'file' ->> 'status', o ->> 'file_no');
      perform team_tracker_change(p_person, jsonb_build_object('note', nm || ': ' || case when o ->> 'status' = st then 'still ' else '' end || st));
      update team_people set carriers = coalesce((select jsonb_agg(x) from jsonb_array_elements(carriers) x where x ->> 'name' <> nm), '[]'::jsonb)
                                        || jsonb_build_array(case when o ->> 'status' = st then o - 'file' - 'file_no' else jsonb_build_object('name', nm, 'status', st, 'at', d) end
                                           || jsonb_build_object('src', 'leader', 'by', who, 'on', d) || case when no_ <> st then jsonb_build_object('file_no', no_) else '{}'::jsonb end) where id = p_person;
    else perform team_tracker_change(p_person, c - 'handler_name'); end if;
  end loop;
  perform team_ai_tag(p_team, p_person);
  insert into team_ai_actions (team_id, leader_id, message_id, ask_key, person_id, kind, payload, before, after)
  values (p_team, auth.uid(), p_msg, p_ask, p_person, 'change', jsonb_build_object('changes', p_changes), b, team_ai_snap(p_person)) returning id into aid;
  return aid;
end; $$;

create or replace function public.team_ai_undo(p_action uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); a team_ai_actions; cur jsonb; p team_people; who text; tag text; k text; v jsonb; r jsonb;
begin
  select * into a from team_ai_actions where id = p_action and team_id = tid and (leader_id = auth.uid() or ask_key is not null) for update;   -- a check-in answer is everybody's to correct
  if a.id is null or a.status <> 'done' then raise exception 'That can''t be undone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = auth.uid();
  tag := who || ' (told ' || team_ai_name(tid) || ')';
  if a.kind = 'rule' then
    select rules into r from team_tracker_settings where team_id = tid for update;
    for k, v in select * from jsonb_each(a.payload -> 'rules') loop
      if r -> k is distinct from v then raise exception 'That rule was changed again since. Set it in the Tracker''s settings' using errcode = 'P0001'; end if;
    end loop;
    perform team_tracker_rules(a.payload -> 'before');
  else
    select * into p from team_people where id = a.person_id and team_id = tid for update;
    if p.id is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
    cur := team_ai_snap(p.id);
    if cur -> 'p' is distinct from a.after -> 'p' or cur -> 'a' is distinct from a.after -> 'a' then
      raise exception '% has changed since. Fix it on the Tracker', p.name using errcode = 'P0001', hint = 'changed';
    end if;
    if a.before is null then
      update team_people set out = 'left', out_at = now(), updated_at = now() where id = p.id;
      perform team_people_say(p.id, auth.uid(), tag, 'step', 'Added by mistake, taken back off');
    else
      update team_people t set step = b.step, step_at = b.step_at, step_dates = b.step_dates, dates = b.dates, done = b.done, carriers = b.carriers, training = b.training, course_pct = b.course_pct,
             blocker = b.blocker, handler = b.handler, check_at = b.check_at, out = b.out, out_at = b.out_at,
             confirmed_at = (a.before -> 'c' ->> 'confirmed_at')::timestamptz, confirmed_by = a.before -> 'c' ->> 'confirmed_by', updated_at = now()
        from jsonb_populate_record(null::team_people, a.before -> 'p') b where t.id = p.id;
      -- their Recruiting card goes back with them
      if a.before -> 'a' is not null and jsonb_typeof(a.before -> 'a') = 'object' and a.before -> 'a' is distinct from a.after -> 'a' then
        update team_applications set stage = a.before -> 'a' ->> 'stage', stage_at = (a.before -> 'a' ->> 'stage_at')::timestamptz, assigned_to = (a.before -> 'a' ->> 'assigned_to')::uuid
         where id = (a.before -> 'a' ->> 'id')::uuid;
        if a.before -> 'a' ->> 'stage' is distinct from a.after -> 'a' ->> 'stage' then
          insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage) values ((a.before -> 'a' ->> 'id')::uuid, auth.uid(), tag, 'stage', a.after -> 'a' ->> 'stage', a.before -> 'a' ->> 'stage');
        end if;
      end if;
      perform team_people_say(p.id, auth.uid(), tag, 'note', 'Undone: put back how it was');
    end if;
  end if;
  update team_ai_actions set status = 'undone', settled_at = now() where id = a.id;
  -- the question that led to it can be asked again
  if a.ask_key is not null then update team_ai_asks set status = 'open', said = null, said_by = null, said_at = null, next_on = null, unsure = '{}' where team_id = tid and ask_key = a.ask_key and status = 'answered'; end if;
  return jsonb_build_object('ok', true);
end; $$;

create or replace function public.team_ai_confirm(p_action uuid, p_yes boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); a team_ai_actions; b jsonb; x uuid;
begin
  select * into a from team_ai_actions where id = p_action and team_id = tid and leader_id = auth.uid() for update;
  if a.id is null or a.status <> 'waiting' then raise exception 'That one is already settled' using errcode = 'P0001'; end if;
  if p_yes is not true then
    update team_ai_actions set status = 'no', settled_at = now() where id = a.id;
    -- "No, leave it": Remove wasn't an answer after all, so the question is open again
    if a.ask_key is not null then update team_ai_asks set status = 'open', said = null, said_by = null, said_at = null, unsure = '{}' where team_id = tid and ask_key = a.ask_key and status = 'answered'; end if;
    return jsonb_build_object('ok', true);
  end if;
  if a.kind = 'rule' then
    perform team_tracker_rules(a.payload -> 'rules');
    update team_ai_actions set status = 'done', settled_at = now() where id = a.id;
  else
    if exists (select 1 from team_people where id = a.person_id and out is not null) then raise exception 'They''re already off the Tracker' using errcode = 'P0001'; end if;
    b := team_ai_snap(a.person_id);
    x := team_ai_apply(tid, a.person_id, a.payload -> 'changes', a.message_id, a.ask_key, true);
    delete from team_ai_actions where id = x;                       -- one record: the one that was waiting
    update team_ai_actions set status = 'done', settled_at = now(), before = b, after = team_ai_snap(a.person_id) where id = a.id;
  end if;
  return jsonb_build_object('ok', true);
end; $$;

drop function if exists public.team_ai_answer(text, text, text, jsonb);
create or replace function public.team_ai_answer(p_ask text, p_said text, p_next text, p_changes jsonb, p_was text default null, p_keep boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); q team_ai_asks; x jsonb; aid uuid; res jsonb := '[]'::jsonb; pid uuid;
begin
  select * into q from team_ai_asks where team_id = tid and ask_key = p_ask for update;
  if q.ask_key is null or q.status = 'closed' then raise exception 'That one is already up to date' using errcode = 'P0001'; end if;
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
  update team_ai_asks set status = case when p_next is not null then 'snoozed' else 'answered' end, next_on = team_tracker_day(coalesce(p_next, '2000-01-01'))::date,
         said = left(p_said, 300), said_by = auth.uid(), said_at = now(), times = 0 where team_id = tid and ask_key = p_ask;
  update team_ai_asks set next_on = null where team_id = tid and ask_key = p_ask and p_next is null;
  return res;
end; $$;

-- "Not sure": open for the others, not asked of this leader again. When nobody is sure, she comes back to it later.
create or replace function public.team_ai_unsure(p_ask text, p_next text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); q team_ai_asks;
begin
  update team_ai_asks set unsure = unsure || jsonb_build_object(auth.uid(), current_date) where team_id = tid and ask_key = p_ask and status in ('open', 'unconfirmed') returning * into q;
  if q.ask_key is null then raise exception 'That one is already answered' using errcode = 'P0001', hint = 'taken'; end if;
  if q.status = 'open' and not exists (select 1 from team_leaders(tid) l where not q.unsure ? l::text) then
    update team_ai_asks set status = 'snoozed', next_on = team_tracker_day(p_next)::date, said = 'Not sure', said_by = auth.uid(), said_at = now(), times = 0 where team_id = tid and ask_key = p_ask;
  end if;
  return jsonb_build_object('ok', true);
end; $$;

create or replace function public.team_ai_home(p_tz text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := team_recruit_team(); t team_ai; pr team_ai_prefs; msgs jsonb; lead boolean;
begin
  if me is null or (tid is null and not is_admin()) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  tid := coalesce(tid, agent_team_ours());
  select * into t from team_ai where team_id = tid;
  lead := exists (select 1 from team_leaders(tid) l where l = me);
  if not coalesce(t.is_on, false) or not lead then
    return jsonb_build_object('on', false, 'is_on', coalesce(t.is_on, false), 'admin', is_admin(), 'name', team_ai_name(tid), 'cap', coalesce(t.cap_cents, 1000), 'spent', round(team_ai_spent(tid) / 10000.0, 1));
  end if;
  if p_tz is not null then
    begin perform now() at time zone p_tz; exception when others then p_tz := null; end;
  end if;
  insert into team_ai_prefs (team_id, leader_id, tz) values (tid, me, coalesce(p_tz, 'America/Chicago'))
  on conflict (team_id, leader_id) do update set tz = coalesce(p_tz, team_ai_prefs.tz) returning * into pr;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'text', m.text, 'cards', m.cards, 'at', m.at) order by m.at), '[]'::jsonb) into msgs
    from (select * from team_ai_messages where team_id = tid and leader_id = me and at > now() - interval '30 days' order by at desc limit 40) m;
  return jsonb_build_object('on', true, 'is_on', true, 'admin', is_admin(), 'cfg', t.cfg, 'prefs', pr.prefs, 'tz', pr.tz, 'day', to_char(now() at time zone pr.tz, 'YYYY-MM-DD'), 'me', me, 'team_id', tid,
    'team', (select name from agent_teams where id = tid),
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name) from profiles p where p.id in (select team_leaders(tid))), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'phone', p.phone, 'handler', p.handler) order by p.name) from team_people p where p.team_id = tid and p.out is null), '[]'::jsonb),
    'messages', msgs,
    'asks', coalesce((select jsonb_object_agg(k.ask_key, k.ask || jsonb_build_object('id', k.ask_key, 'status', k.status, 'said', k.said, 'next', k.next_on, 'by', (select full_name from profiles b where b.id = k.said_by), 'by_id', k.said_by, 'unsure', k.unsure ? me::text)) from team_ai_asks k
                       where k.team_id = tid and k.ask_key in (select c ->> 'ask_id' from jsonb_array_elements(msgs) m, jsonb_array_elements(m -> 'cards') c where c ->> 'type' in ('ask', 'clash'))), '{}'::jsonb),
    'actions', coalesce((select jsonb_object_agg(a.id, a.status) from team_ai_actions a
                       where a.team_id = tid and a.id::text in (select c ->> 'action_id' from jsonb_array_elements(msgs) m, jsonb_array_elements(m -> 'cards') c where c ? 'action_id')), '{}'::jsonb),
    'todos', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'who', d.who, 'by', d.by_id, 'person_id', d.person_id, 'text', d.text, 'due', d.due, 'remind', d.remind, 'done', d.done_at is not null) order by d.done_at nulls first, d.due nulls last, d.created_at)
                         from team_ai_todos d where d.team_id = tid and (d.who = me or d.by_id = me) and (d.done_at is null or d.done_at > now() - interval '2 days')), '[]'::jsonb),
    'unconfirmed', coalesce((select jsonb_object_agg(x.person_id, true) from (select distinct person_id from team_ai_asks where team_id = tid and status = 'unconfirmed' and person_id is not null) x), '{}'::jsonb),
    'cap', t.cap_cents, 'spent', round(team_ai_spent(tid) / 10000.0, 1));
end; $$;

create or replace function public.team_ai_say(p_text text, p_tz text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_ai_scope(); me uuid := auth.uid(); t text := btrim(coalesce(p_text, '')); mid uuid; hist jsonb; cap int;
begin
  if char_length(t) not between 1 and 2000 then raise exception 'Keep it under 2,000 characters' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_ai:' || me));
  select cap_cents into cap from team_ai where team_id = tid;
  if team_ai_spent(tid) >= cap::bigint * 10000 then raise exception '% has hit your team''s limit for this month. The Tracker and the check-in buttons still work.', team_ai_name(tid) using errcode = 'P0001', hint = 'cap'; end if;
  if (select count(*) from team_ai_messages where leader_id = me and role = 'you' and at > now() - interval '1 day') >= 200 then raise exception 'That''s 200 messages in a day. Try again tomorrow' using errcode = 'P0001'; end if;
  if p_tz is not null then
    begin perform now() at time zone p_tz; update team_ai_prefs set tz = p_tz where team_id = tid and leader_id = me; exception when others then null; end;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('role', m.role, 'text', m.text, 'cards', m.cards) order by m.at), '[]'::jsonb) into hist
    from (select * from team_ai_messages where team_id = tid and leader_id = me and at > now() - interval '12 hours' order by at desc limit 10) m;
  insert into team_ai_messages (team_id, leader_id, role, text) values (tid, me, 'you', t) returning id into mid;
  return jsonb_build_object('id', mid, 'history', hist, 'team_id', tid, 'team', (select name from agent_teams where id = tid),
    'owner', (select leader_id from agent_teams where id = tid), 'cfg', (select cfg from team_ai where team_id = tid),
    'tz', coalesce((select tz from team_ai_prefs where team_id = tid and leader_id = me), 'America/Chicago'),
    'asks', coalesce((select jsonb_agg(k.ask || jsonb_build_object('id', k.ask_key, 'status', k.status) order by k.asked_on desc, (k.ask ->> 'urgent')::int) from team_ai_asks k
                       where k.team_id = tid and k.shown ? me::text and not k.unsure ? me::text and k.status in ('open', 'unconfirmed')), '[]'::jsonb));
end; $$;

create or replace function public.team_ai_post(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid := (p ->> 'team_id')::uuid; lid uuid := (p ->> 'leader_id')::uuid; mid uuid; x jsonb; d date;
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
  for x in select * from jsonb_array_elements(coalesce(p -> 'asks', '[]'::jsonb)) loop
    insert into team_ai_asks as q (team_id, ask_key, for_id, person_id, ask, asked_on, shown) values (tid, x ->> 'key', lid, (x -> 'ask' ->> 'person_id')::uuid, x -> 'ask', d, jsonb_build_object(lid, d))
    on conflict (team_id, ask_key) do update set status = 'open', ask = excluded.ask,
      -- one question for the whole team: the second leader on the same day is not a second time
      times = case when q.status = 'open' then q.times + case when q.asked_on < excluded.asked_on then 1 else 0 end else 1 end,
      asked_on = case when q.status = 'open' then greatest(q.asked_on, excluded.asked_on) else excluded.asked_on end,
      shown = case when q.status = 'open' then q.shown else '{}'::jsonb end || excluded.shown, unsure = case when q.status = 'open' then q.unsure else '{}'::jsonb end,
      next_on = null, said = null, said_by = null, said_at = null
      -- somebody answered between reading and writing: it stays answered
      where q.status in ('open', 'closed') or (q.status = 'snoozed' and coalesce(q.next_on, d) <= d);
  end loop;
  if coalesce(p ->> 'text', '') = '' and jsonb_array_length(coalesce(p -> 'cards', '[]'::jsonb)) = 0 then return null; end if;
  insert into team_ai_messages (team_id, leader_id, role, text, cards) values (tid, lid, 'athena', left(coalesce(p ->> 'text', ''), 4000), coalesce(p -> 'cards', '[]'::jsonb)) returning id into mid;
  if p ? 'notify' then
    perform notify(lid, coalesce(p -> 'notify' ->> 'type', 'team_ai'), left(p -> 'notify' ->> 'title', 120), left(p -> 'notify' ->> 'detail', 300), '/agent/team?tab=tracker&athena=1', true,
                   'team_ai:' || (p -> 'notify' ->> 'key'), '{}'::jsonb);
  end if;
  return mid;
end; $$;

drop function if exists public.team_ai_ask_set(uuid, text[], text);
create or replace function public.team_ai_ask_set(p_team uuid, p_keys text[], p_status text, p_said text default null, p_by uuid default null) returns void
language sql security definer set search_path = public as $$
  update team_ai_asks set status = p_status, said = left(p_said, 300), said_by = case when p_said is not null then p_by end, said_at = case when p_said is not null then now() end
   where team_id = p_team and ask_key = any(p_keys) and status in ('open', 'unconfirmed', 'snoozed') and p_status in ('closed', 'unconfirmed')
$$;

create or replace function public.team_ai_tick_data() returns jsonb
language plpgsql security definer set search_path = public as $$
declare t record; res jsonb := '[]'::jsonb; wk timestamptz := (date_trunc('week', now() at time zone 'America/Chicago')) at time zone 'America/Chicago';
begin
  for t in select a.*, g.name team, g.leader_id owner from team_ai a join agent_teams g on g.id = a.team_id where a.is_on and coalesce(g.active, true) loop
    perform team_people_sync(t.team_id);
    res := res || jsonb_build_object('team_id', t.team_id, 'team', t.team, 'owner', t.owner, 'cfg', t.cfg,
      'rules', coalesce((select rules from team_tracker_settings where team_id = t.team_id), '{}'::jsonb),
      'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'prefs', coalesce(f.prefs, '{}'::jsonb), 'tz', coalesce(f.tz, 'America/Chicago'), 'checked_on', f.checked_on, 'wrapped_on', f.wrapped_on))
                             from profiles p left join team_ai_prefs f on f.leader_id = p.id and f.team_id = t.team_id where p.id in (select team_leaders(t.team_id))), '[]'::jsonb),
      'people', (select coalesce(jsonb_agg(x - 'phone' - 'email' - 'npn' - 'log' || jsonb_build_object('npn', case when x ->> 'npn' is not null then 'yes' end)), '[]'::jsonb) from jsonb_array_elements(team_people_json(t.team_id)) x),
      'asks', coalesce((select jsonb_agg(jsonb_build_object('key', k.ask_key, 'for_id', k.for_id, 'person_id', k.person_id, 'ask', k.ask, 'status', k.status, 'times', k.times, 'asked_on', k.asked_on, 'next', k.next_on, 'shown', k.shown, 'unsure', k.unsure))
                          from team_ai_asks k where k.team_id = t.team_id and (k.status <> 'closed' or k.asked_on > current_date - 60)), '[]'::jsonb),
      'todos', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'who', d.who, 'text', d.text, 'due', d.due)) from team_ai_todos d
                          where d.team_id = t.team_id and d.remind and d.due is not null and d.pinged_at is null and d.done_at is null), '[]'::jsonb),
      'weeks', (select jsonb_build_object('this', coalesce(sum(s.ap) filter (where s.at >= wk), 0), 'last', coalesce(sum(s.ap) filter (where s.at < wk and s.at >= wk - interval '7 days'), 0))
                  from (select at, ap from team_sales_all(t.team_id) union all select at, ap from team_sender_deals(t.team_id)) s));
  end loop;
  return res;
end; $$;

create or replace function public.team_tracker_import(p_kind text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid; me uuid := auth.uid(); who text; x jsonb; t jsonb; pid uuid; n int; nm text; st text; n_new int := 0; n_old int := 0;
        cars jsonb; sts text[]; stat jsonb; dts jsonb; al text[]; npn_ text; word text; was jsonb; fd text; td text := to_char(now() at time zone 'America/Chicago', 'YYYY-MM-DD');
begin
  if not is_admin() then raise exception 'Only an admin can bring in a file' using errcode = '42501'; end if;
  tid := team_tracker_scope();
  if p_kind is null or p_kind not in ('contracting', 'agent360', 'sheet') then raise exception 'That file isn''t one we know' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 1000 then raise exception 'That file is too big' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  select full_name into who from profiles where id = me;
  word := case p_kind when 'contracting' then 'Eterna contracting' when 'agent360' then 'Eterna Agent 360' else 'Onboarding sheet' end;
  for x in select * from jsonb_array_elements(p_items) loop
    t := case when jsonb_typeof(x -> 'patch') = 'object' then x -> 'patch' else '{}'::jsonb end;
    nm := left(btrim(regexp_replace(coalesce(x ->> 'name', ''), '\s+', ' ', 'g')), 120);
    npn_ := nullif(left(regexp_replace(coalesce(t ->> 'npn', ''), '\D', '', 'g'), 12), '');
    cars := null; sts := null; stat := null; dts := '{}'::jsonb; st := null;
    if p_kind = 'contracting' then
      if jsonb_typeof(t -> 'carriers') = 'array' then
        select coalesce(jsonb_agg(jsonb_build_object('name', left(c ->> 'name', 40), 'status', left(c ->> 'status', 40), 'at', case when c ->> 'at' ~ '^\d{4}-\d{2}-\d{2}$' then c ->> 'at' end)), '[]'::jsonb)
          into cars from jsonb_array_elements(t -> 'carriers') c where coalesce(c ->> 'name', '') <> '' and coalesce(c ->> 'status', '') <> '';
      end if;
      if jsonb_typeof(t -> 'states') = 'array' then select coalesce(array_agg(distinct s order by s), '{}') into sts from jsonb_array_elements_text(t -> 'states') s where s ~ '^[A-Z]{2}$'; end if;
    elsif p_kind = 'agent360' then
      if jsonb_typeof(t -> 'stats') = 'object' then
        select jsonb_object_agg(k, case when jsonb_typeof(t -> 'stats' -> k) = 'number' then t -> 'stats' -> k else 'null'::jsonb end) into stat from unnest(array['close', 'calls', 'm3']) k;
      end if;
    else
      st := case when team_step_no(t ->> 'step') is not null then t ->> 'step' end;
      if t -> 'dates' ->> 'course_start' ~ '^\d{4}-\d{2}-\d{2}$' then dts := dts || jsonb_build_object('course_start', t -> 'dates' ->> 'course_start'); end if;
      if t -> 'dates' ->> 'exam_at' ~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$' then dts := dts || jsonb_build_object('exam_at', t -> 'dates' ->> 'exam_at'); end if;
    end if;
    pid := null;
    if x ->> 'id' is not null then
      select id into pid from team_people where id = (x ->> 'id')::uuid and team_id = tid;
      if pid is null then raise exception 'The list changed. Pick the file again.' using errcode = 'P0001'; end if;
    else
      if nm = '' then continue; end if;
      if npn_ is not null then select id into pid from team_people where team_id = tid and npn = npn_ order by created_at limit 1; end if;
      if pid is null then
        select count(*), min(id::text)::uuid into n, pid from team_people where team_id = tid and team_name_key(name) = team_name_key(nm) and (npn is null or npn_ is null or npn = npn_);
        if n <> 1 then pid := null; end if;
      end if;
    end if;
    if pid is null then
      st := coalesce(st, case p_kind when 'contracting' then 'contracting' when 'agent360' then 'selling' else 'studying' end);
      insert into team_people (team_id, name, step, step_dates) values (tid, nm, st, jsonb_build_object(st, now())) returning id into pid;
      n_new := n_new + 1;
      perform team_people_say(pid, me, who, 'import', 'Added from ' || word);
    else
      n_old := n_old + 1;
      perform team_people_say(pid, me, who, 'import', 'Updated from ' || word);
    end if;
    -- P1224: each carrier keeps where it came from. A leader's word is never overwritten by a file: an older file is ignored, a newer
    -- one that disagrees is kept beside it (file) and Athena asks. Once a leader overruled it (file_no), the same file isn't asked again.
    if cars is not null then
      select carriers into was from team_people where id = pid;
      fd := case when t ->> 'as_of' ~ '^\d{4}-\d{2}-\d{2}$' and t ->> 'as_of' < td then t ->> 'as_of' else td end;
      select coalesce(jsonb_agg(case
               when o.v ->> 'src' is distinct from 'leader' or o.v ->> 'status' = n.v ->> 'status' then n.v || jsonb_build_object('at', coalesce(n.v ->> 'at', o.v ->> 'at'), 'src', 'eterna', 'on', fd)
               when fd < o.v ->> 'on' or o.v ->> 'file_no' = n.v ->> 'status' then o.v
               else o.v || jsonb_build_object('file', jsonb_build_object('status', n.v ->> 'status', 'at', n.v ->> 'at', 'on', coalesce(case when o.v -> 'file' ->> 'status' = n.v ->> 'status' then o.v -> 'file' ->> 'on' end, fd))) end order by n.i), '[]'::jsonb)
             || coalesce((select jsonb_agg(w - 'file') from jsonb_array_elements(was) w where w ->> 'src' = 'leader' and not exists (select 1 from jsonb_array_elements(cars) c where c ->> 'name' = w ->> 'name')), '[]'::jsonb)
        into cars from jsonb_array_elements(cars) with ordinality n(v, i) left join lateral (select w v from jsonb_array_elements(was) w where w ->> 'name' = n.v ->> 'name' limit 1) o on true;
    end if;
    al := case when jsonb_typeof(t -> 'aliases') = 'array' then (select array_agg(left(a, 120)) from (select jsonb_array_elements_text(t -> 'aliases') a limit 10) q) end;
    update team_people p set
      npn = coalesce(npn_, p.npn), program = case when p_kind = 'contracting' then coalesce(left(nullif(btrim(t ->> 'program'), ''), 40), p.program) else p.program end,
      carriers = coalesce(cars, p.carriers), states = coalesce(sts, p.states), stats = coalesce(stat, p.stats), aliases = coalesce(al, p.aliases),
      -- the sheet only fills blanks: what a leader set here wins
      phone = case when p_kind = 'sheet' then coalesce(p.phone, sms_e164(t ->> 'phone')) else p.phone end,
      email = case when p_kind = 'sheet' then coalesce(p.email, left(nullif(btrim(t ->> 'email'), ''), 200)) else p.email end,
      course_pct = case when p_kind = 'sheet' and jsonb_typeof(t -> 'course_pct') = 'number' and (t ->> 'course_pct')::numeric between 0 and 100
                        then coalesce(p.course_pct, round((t ->> 'course_pct')::numeric)::int) else p.course_pct end,
      dates = dts || p.dates, imported_at = case when p_kind = 'sheet' then p.imported_at else now() end, updated_at = now()
     where p.id = pid;
  end loop;
  if p_kind <> 'sheet' then
    insert into team_tracker_settings (team_id, imports) values (tid, jsonb_build_object(p_kind, jsonb_build_object('at', now(), 'by', who)))
    on conflict (team_id) do update set imports = team_tracker_settings.imports || excluded.imports, updated_at = now();
  end if;
  return jsonb_build_object('ok', true, 'added', n_new, 'changed', n_old);
end; $$;

revoke all on function public.team_ai_answer(text, text, text, jsonb, text, boolean), public.team_ai_unsure(text, text), public.team_ai_ask_set(uuid, text[], text, text, uuid) from public, anon, authenticated;
grant execute on function public.team_ai_answer(text, text, text, jsonb, text, boolean), public.team_ai_unsure(text, text) to authenticated;
grant execute on function public.team_ai_ask_set(uuid, text[], text, text, uuid) to service_role;
