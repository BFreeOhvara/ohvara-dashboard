-- P1285 — an admin sees and can do what our own team's leaders can, and one list of what's new. Add-only.
--   * Our team only (agent_team_ours): never another agency's, never the test team's.
--   * Every action is opened by name below. What isn't named stays a leader's own: taking a recruit call and its hours (P1211),
--     their own sign-up link, Athena's chat, her calls and her daily alert.
--   * It saves as the admin. A leader's and an agent's answers don't change by a word.

-- 1. Which team somebody runs: the one they lead, or for an admin our own -----------------------------------------------------------
-- agent_team_led_by stays as it is: signing up, news and Athena ask it who LEADS a team, and an admin doesn't.
create or replace function public.team_run_by(p_user uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(agent_team_led_by(p_user),
    case when exists (select 1 from profiles p where p.id = p_user and p.role::text = 'admin' and p.is_active) then agent_team_ours() end) $$;
revoke all on function public.team_run_by(uuid) from public, anon, authenticated;
grant execute on function public.team_run_by(uuid) to service_role;

-- The same for the questions about people's steps: who may answer one. team_ai_scope stays Athena's own (leaders only).
create or replace function public.team_ask_scope() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare tid uuid;
begin
  if not is_admin() then return team_ai_scope(); end if;
  tid := agent_team_ours();
  if tid is null then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if not coalesce((select is_on from team_ai where team_id = tid), false) then raise exception 'This isn''t on for your team yet' using errcode = 'P0001'; end if;
  return tid;
end; $$;
revoke all on function public.team_ask_scope() from public, anon, authenticated;

-- 2. The leader actions an admin can do, one by one ----------------------------------------------------------------------------------
-- Each line: the function, the words it has today, the words it gets. A function that reads any other way stops the whole change.
do $$
declare r record; d text; n int;
begin
  for r in select * from (values
    -- the page itself, who's on a call, and calls going on now
    ('public.team_page()', 'tid := agent_team_led_by(me);', 'tid := team_run_by(me);'),
    ('public.team_live()', 'tid := agent_team_led_by(me);', 'tid := team_run_by(me);'),
    ('public.team_live_calls()', 'tid uuid := agent_team_led_by(auth.uid());', 'tid uuid := team_run_by(auth.uid());'),
    -- today, this week and this month start when they do for the team's owner, so both read the same numbers
    ('public.team_page()', 'into tz from profiles where id = me;', 'into tz from profiles where id = case when is_admin() then (select leader_id from agent_teams where id = tid) else me end;'),
    ('public.team_live()', 'into tz from profiles where id = me;', 'into tz from profiles where id = case when is_admin() then (select leader_id from agent_teams where id = tid) else me end;'),
    -- listen in, whisper, join. The agent still sees who is listening
    ('public.team_coach_check(uuid,uuid)', 'tid uuid := agent_team_led_by(p_user);', 'tid uuid := team_run_by(p_user);'),
    ('public.team_listen_start(uuid,uuid,text,text)', 'tid uuid := agent_team_led_by(p_user);', 'tid uuid := team_run_by(p_user);'),
    -- people: make somebody a Team Leader, take somebody off
    ('public.team_leader_set(uuid,boolean)', 'tid := agent_team_led_by(me);', 'tid := team_run_by(me);'),
    ('public.team_remove_member(uuid)', 'tid uuid := agent_team_led_by(me);', 'tid uuid := team_run_by(me);'),
    -- invites and the team's sign-up link
    ('public.team_invites()', 'tid uuid := agent_team_led_by(auth.uid());', 'tid uuid := team_run_by(auth.uid());'),
    ('public.team_invite_cancel(uuid)', 'tid uuid := agent_team_led_by(auth.uid());', 'tid uuid := team_run_by(auth.uid());'),
    ('public.team_join_link()', 'tid uuid := agent_team_led_by(me);', 'tid uuid := team_run_by(me);'),
    ('public.team_join_link_set(boolean)', 'tid uuid := agent_team_led_by(me);', 'tid uuid := team_run_by(me);'),
    ('public.team_join_link_new()', 'tid uuid := agent_team_led_by(me);', 'tid uuid := team_run_by(me);'),
    -- who a WhatsApp number is
    ('public.team_wa_link(text,uuid)', 'tid := agent_team_led_by(me);', 'tid := team_run_by(me);'),
    ('public.team_wa_name(text,text)', 'tid := agent_team_led_by(me);', 'tid := team_run_by(me);'),
    -- the Retention tab shows (its numbers and goals already let an admin in)
    ('public.retention_on()', 'team_id = team_recruit_team() and is_on', 'team_id = coalesce(team_recruit_team(), case when is_admin() then agent_team_ours() end) and is_on'),
    -- the questions about somebody's steps. An admin has no reminder settings, so none are made
    ('public.team_tracker_asks(text)', 'tid uuid := team_recruit_team(); pr team_ai_prefs;', 'tid uuid := coalesce(team_recruit_team(), case when is_admin() then agent_team_ours() end); pr team_ai_prefs;'),
    ('public.team_tracker_asks(text)', 'or not exists (select 1 from team_leaders(tid) l where l = me) then return', 'or not (is_admin() or exists (select 1 from team_leaders(tid) l where l = me)) then return'),
    ('public.team_tracker_asks(text)', 'if pr.leader_id is null or (p_tz is not null', 'if is_admin() then pr.tz := coalesce(p_tz, ''America/Chicago''); pr.prefs := ''{}''::jsonb;
  elsif pr.leader_id is null or (p_tz is not null'),
    ('public.team_ai_answer(text,text,text,jsonb,text,boolean)', 'tid uuid := team_ai_scope();', 'tid uuid := team_ask_scope();'),
    ('public.team_ai_confirm(uuid,boolean)', 'tid uuid := team_ai_scope();', 'tid uuid := team_ask_scope();'),
    ('public.team_ai_undo(uuid)', 'tid uuid := team_ai_scope();', 'tid uuid := team_ask_scope();'),
    ('public.team_ai_unsure(text,text)', 'tid uuid := team_ai_scope();', 'tid uuid := team_ask_scope();'),
    ('public.team_ai_propose(uuid,text,text,uuid,jsonb,text)', 'tid uuid := team_ai_scope();', 'tid uuid := team_ask_scope();'),
    ('public.team_tracker_ask_undo(text)', 'tid uuid := team_ai_scope();', 'tid uuid := team_ask_scope();'),
    -- an invite an admin sends to our team goes out from its owner, like one they approve (P1165). Activity says who pressed Send
    ('public.activity_take(text,jsonb,jsonb)', 'by_ := (n ->> ''created_by'')::uuid;', 'by_ := coalesce((n ->> ''sent_by'')::uuid, (n ->> ''created_by'')::uuid);')
  ) x(fn, was, now) loop
    d := pg_get_functiondef(to_regprocedure(r.fn));
    if d is null then raise exception 'P1285: % is missing', r.fn; end if;
    if position(r.now in d) > 0 then continue; end if;
    n := (length(d) - length(replace(d, r.was, ''))) / length(r.was);
    if n <> 1 then raise exception 'P1285: % changed, re-check before applying', r.fn; end if;
    execute replace(d, r.was, r.now);
  end loop;
end $$;

-- Who pressed Send, when it isn't who the invite is from. Null = the sender is created_by, as always.
alter table public.rep_invites add column if not exists sent_by uuid references public.profiles(id) on delete set null;

-- 3. What's new ----------------------------------------------------------------------------------------------------------------------
-- The names and sentences live in the code (src/lib/whatsNew1285.js). Here: when an admin last looked, and who really has what.
create table if not exists public.whats_new_visits (
  admin_id uuid primary key references public.profiles(id) on delete cascade,
  seen_at  timestamptz not null default now(),   -- the last time it was in front of them
  since    timestamptz                           -- what counts as new: anything after their visit on an earlier day. Null = their first day here
);
alter table public.whats_new_visits enable row level security;
revoke all on public.whats_new_visits from public, anon, authenticated;

create or replace function public.whats_new_day(p_at timestamptz, p_tz text) returns date
language plpgsql stable set search_path = public as $$
begin return (p_at at time zone coalesce(nullif(p_tz, ''), 'America/Chicago'))::date;
exception when others then return (p_at at time zone 'America/Chicago')::date; end; $$;
revoke all on function public.whats_new_day(timestamptz, text) from public, anon, authenticated;

-- Every switch as it is right now, by team, plus the ones that are the same for everybody. Nothing is written.
create or replace function public.admin_whats_new(p_tz text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v whats_new_visits; s app_settings;
begin
  perform door_admin_only();
  select * into v from whats_new_visits where admin_id = auth.uid();
  select * into s from app_settings where id = 1;
  return jsonb_build_object(
    'since', case when whats_new_day(v.seen_at, p_tz) < whats_new_day(now(), p_tz) then v.seen_at else v.since end,
    'ours', agent_team_ours(),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'test', t.is_test) order by t.is_test desc, t.created_at) from agent_teams t where t.active), '[]'::jsonb),
    'on', coalesce((select jsonb_object_agg(q.k, q.ids) from (
      select x.k, coalesce(jsonb_agg(t.id order by t.is_test desc, t.created_at) filter (where x.yes), '[]'::jsonb) ids
        from agent_teams t cross join lateral (values
          ('ours', t.kind = 'house'),                                              -- our own teams' pages: no switch, every one of ours has them
          ('sheet', t.call_sheets_on),
          ('pay', exists (select 1 from pay_teams z where z.team_id = t.id and z.is_on)),
          ('retention', exists (select 1 from retention_teams z where z.team_id = t.id and z.is_on)),
          ('saving', exists (select 1 from save_teams z where z.team_id = t.id and z.is_on)),
          ('deals', exists (select 1 from deal_teams z where z.team_id = t.id and z.form_on)),
          ('eterna', exists (select 1 from door_teams z where z.team_id = t.id and z.is_on)),
          ('forms', forms_on(t.id)),
          ('handbook', exists (select 1 from handbook_teams z where z.team_id = t.id and z.is_on)),
          ('ideas', exists (select 1 from idea_teams z where z.team_id = t.id and z.is_on)),
          ('athena', exists (select 1 from athena_teams z where z.team_id = t.id and z.is_on)),
          ('leads', exists (select 1 from team_ai z where z.team_id = t.id and z.is_on)),    -- Athena for Team Leaders
          ('asks', tracker_notes_on(t.id)),
          ('path', exists (select 1 from team_tracker_settings z where z.team_id = t.id and z.paths_on)),
          ('own', team_own_on(t.id)),
          ('news', exists (select 1 from team_news_settings z where z.team_id = t.id and z.is_on)),
          ('licensed', s.licensed_ask = 'test' and t.is_test),
          ('charges', not coalesce(s.delete_stops_charges, false) and t.is_test)             -- off = the test team only (account_stops, P1272)
        ) x(k, yes) where t.active group by x.k) q), '{}'::jsonb),
    'all', jsonb_build_object('sheet', coalesce(s.call_sheets_all, false), 'licensed', coalesce(s.licensed_ask = 'all', false), 'delete', coalesce(s.delete_clears_all, false), 'charges', coalesce(s.delete_stops_charges, false)));
end; $$;
revoke all on function public.admin_whats_new(text) from public, anon;
grant execute on function public.admin_whats_new(text) to authenticated;

-- They looked. "New" only moves on to the last visit when a new day starts for them, so "3 new since Sunday" stays put all day.
create or replace function public.admin_whats_new_seen(p_tz text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform door_admin_only();
  insert into whats_new_visits as v (admin_id) values (auth.uid())
  on conflict (admin_id) do update set
    since = case when whats_new_day(v.seen_at, p_tz) < whats_new_day(now(), p_tz) then v.seen_at else v.since end, seen_at = now();
  return jsonb_build_object('ok', true);
end; $$;
revoke all on function public.admin_whats_new_seen(text) from public, anon;
grant execute on function public.admin_whats_new_seen(text) to authenticated;
