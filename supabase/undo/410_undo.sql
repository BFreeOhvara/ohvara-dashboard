-- Undo of 410_p1285_admin_team. Put the older send-agent-invite back FIRST: the new one writes rep_invites.sent_by.
-- Every function goes back to the words it had, and each one has to read exactly as 410 left it.
begin;
do $$
declare r record; d text; n int;
begin
  for r in select * from (values
    ('public.team_page()', 'tid := agent_team_led_by(me);', 'tid := team_run_by(me);'),
    ('public.team_live()', 'tid := agent_team_led_by(me);', 'tid := team_run_by(me);'),
    ('public.team_live_calls()', 'tid uuid := agent_team_led_by(auth.uid());', 'tid uuid := team_run_by(auth.uid());'),
    ('public.team_page()', 'into tz from profiles where id = me;', 'into tz from profiles where id = case when is_admin() then (select leader_id from agent_teams where id = tid) else me end;'),
    ('public.team_live()', 'into tz from profiles where id = me;', 'into tz from profiles where id = case when is_admin() then (select leader_id from agent_teams where id = tid) else me end;'),
    ('public.team_coach_check(uuid,uuid)', 'tid uuid := agent_team_led_by(p_user);', 'tid uuid := team_run_by(p_user);'),
    ('public.team_listen_start(uuid,uuid,text,text)', 'tid uuid := agent_team_led_by(p_user);', 'tid uuid := team_run_by(p_user);'),
    ('public.team_leader_set(uuid,boolean)', 'tid := agent_team_led_by(me);', 'tid := team_run_by(me);'),
    ('public.team_remove_member(uuid)', 'tid uuid := agent_team_led_by(me);', 'tid uuid := team_run_by(me);'),
    ('public.team_invites()', 'tid uuid := agent_team_led_by(auth.uid());', 'tid uuid := team_run_by(auth.uid());'),
    ('public.team_invite_cancel(uuid)', 'tid uuid := agent_team_led_by(auth.uid());', 'tid uuid := team_run_by(auth.uid());'),
    ('public.team_join_link()', 'tid uuid := agent_team_led_by(me);', 'tid uuid := team_run_by(me);'),
    ('public.team_join_link_set(boolean)', 'tid uuid := agent_team_led_by(me);', 'tid uuid := team_run_by(me);'),
    ('public.team_join_link_new()', 'tid uuid := agent_team_led_by(me);', 'tid uuid := team_run_by(me);'),
    ('public.team_wa_link(text,uuid)', 'tid := agent_team_led_by(me);', 'tid := team_run_by(me);'),
    ('public.team_wa_name(text,text)', 'tid := agent_team_led_by(me);', 'tid := team_run_by(me);'),
    ('public.retention_on()', 'team_id = team_recruit_team() and is_on', 'team_id = coalesce(team_recruit_team(), case when is_admin() then agent_team_ours() end) and is_on'),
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
    ('public.activity_take(text,jsonb,jsonb)', 'by_ := (n ->> ''created_by'')::uuid;', 'by_ := coalesce((n ->> ''sent_by'')::uuid, (n ->> ''created_by'')::uuid);')
  ) x(fn, was, now) loop
    d := pg_get_functiondef(to_regprocedure(r.fn));
    if d is null then raise exception 'P1285 undo: % is missing', r.fn; end if;
    n := (length(d) - length(replace(d, r.now, ''))) / length(r.now);
    if n <> 1 then raise exception 'P1285 undo: % changed since, put it back by hand', r.fn; end if;
    execute replace(d, r.now, r.was);
  end loop;
end $$;
drop function if exists public.admin_whats_new_seen(text);
drop function if exists public.admin_whats_new(text);
drop function if exists public.whats_new_day(timestamptz, text);
drop table if exists public.whats_new_visits;
alter table public.rep_invites drop column if exists sent_by;
drop function if exists public.team_ask_scope();
drop function if exists public.team_run_by(uuid);
commit;
