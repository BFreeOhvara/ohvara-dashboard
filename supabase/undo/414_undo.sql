-- Undo for 414 (P1288). Every function goes back word for word, then the flag, its table, its triggers and its rules on files go.
-- The account itself stays a made-up one (is_test), so it sees sample numbers only. Its old password doesn't come back.
begin;
set local lock_timeout = '4s';

-- 1. The guard out of every function that writes
do $$
declare fn text; own boolean; s text; call_ text; new_ text; oid_ oid;
  guard constant text := $l$
    accept_signup_terms(text) | add_inbound_note(uuid,text) | add_servicing_note(uuid,text) | admin_add_client(uuid,jsonb,boolean) | admin_agency_set(uuid,text) | admin_agency_settings_save(jsonb) | admin_ai_caller_save(jsonb)
    admin_assign_lead(uuid,uuid) | admin_bank_number_set(uuid,text,boolean,text) | admin_bank_settings_save(jsonb) | admin_bank_suggestion_dismiss(uuid) | admin_billing_max_daily_set(uuid,integer)
    admin_billing_plan_set(uuid,text,text) | admin_billing_settings_save(jsonb) | admin_billing_setup_set(uuid,text,integer,integer) | admin_coverage_type_order(text[]) | admin_coverage_type_popular(text)
    admin_coverage_type_save(text,text,text,text,boolean) | admin_creative_save(jsonb) | admin_creative_status(uuid,text) | admin_deedstone_number_save(uuid,text,text,text,text,boolean,text) | admin_deedstone_settings(integer,integer)
    admin_dialer_save(jsonb) | admin_fresh_leads_open(boolean) | admin_give_call(uuid,uuid) | admin_give_old_policy(uuid,uuid) | admin_lead_spend_adjust(uuid,integer,text) | admin_lead_split_lock(uuid,boolean,integer,text)
    admin_lead_split_rules_save(jsonb) | admin_licence_review_decide(uuid,boolean,jsonb,text) | admin_map_campaign(text,uuid,text) | admin_mark_live(uuid) | admin_meta_live_set(boolean) | admin_meta_retry(uuid)
    admin_meta_settings_save(jsonb) | admin_number_bank() | admin_place_test_call(uuid) | admin_price_book_save(jsonb,date,text) | admin_reactivation_pause(uuid,boolean)
    admin_reactivation_settings_save(integer,integer,numeric,integer,integer,integer,integer,integer,integer,integer,integer) | admin_reactivation_waive(uuid) | admin_servicing_open(boolean)
    admin_set_check_settings(integer,integer,integer) | admin_set_desk(boolean) | admin_set_hold_line(jsonb) | admin_set_invite_role(uuid,text) | admin_set_number_pod(uuid,uuid[])
    admin_set_state_rule(text,time without time zone,time without time zone,time without time zone,time without time zone,integer,text,boolean,text) | admin_set_user_access(uuid,boolean,boolean)
    admin_set_user_role(uuid,text,boolean) | admin_setup_tick(uuid,text,boolean) | admin_sms_engine_save(integer,boolean,integer,integer,integer) | admin_swap_decide(bigint,boolean) | admin_team_decide(uuid,boolean)
    admin_team_leader_set(uuid,boolean,text) | admin_team_member_set(uuid,uuid) | admin_team_settings_save(jsonb) | admin_test_team_answer() | admin_test_team_reset() | admin_turn_campaign_on(uuid) | admin_upgrade_nudge_set(integer)
    admin_upload_type_texts(text,boolean) | admin_whats_new_seen(text) | advance_policy_lapse_check(uuid) | agency_cancel() | agency_keep() | agency_retry() | agency_sponsor_set(text,uuid,boolean)
    agency_start(text,text,text,boolean,text) | agent_accept_transfer(uuid) | agent_add_client_note(uuid,text) | agent_add_clients(jsonb,boolean) | agent_block_day(date,uuid[])
    agent_book_client_call(uuid,timestamp with time zone,text) | agent_book_lead(uuid,timestamp with time zone) | agent_books_check(date,uuid[],uuid[]) | agent_cant_make_it(uuid)
    agent_change_booking(uuid,text,text,text,text,text,text,uuid,timestamp with time zone) | agent_confirm_recovery_number(uuid,text) | agent_mark_lapsed(uuid) | agent_missed_transfer(uuid) | agent_move_appointments(uuid[],text)
    agent_policy_details(uuid,integer,numeric,text,text,text,integer) | agent_rebook_call(uuid,timestamp with time zone) | agent_servicing_clear_sent(uuid,text) | agent_set_booking_carrier(uuid,uuid)
    agent_set_sms_consent(uuid,boolean) | agent_submit_deal(text,text,text,text,text,text,uuid,text,boolean,uuid,timestamp with time zone,text,boolean,date) | agent_submit_service_request(uuid,text,text,text) | agent_unblock_day(date)
    athena_set(uuid,jsonb) | athena_team_set(uuid,boolean) | athena_todo_add(text,text,boolean) | athena_todo_done(uuid,boolean) | athena_todo_drop(uuid) | billing_accept_paid(text,text) | billing_cancel_plan(text)
    billing_keep_plan() | billing_plan_change(text,integer,uuid) | billing_product_keep(text,uuid) | billing_product_remove(text,uuid) | book_link_pick(text,timestamp with time zone) | call_sheet_approved(uuid,date)
    call_sheet_health_delete(uuid) | call_sheet_not_sold(uuid,text,timestamp with time zone) | call_sheet_save(uuid,jsonb) | call_sheet_sold(uuid,jsonb) | call_sheet_wrong(uuid) | carrier_add(text)
    carrier_docs_update(uuid,text,text,text,text[],text) | coverage_type_set(text[]) | deal_approved(uuid,date) | deal_change(uuid,jsonb) | deal_submit(uuid,jsonb) | deal_take_back(uuid) | deedstone_code_confirm(text)
    deedstone_phone_disconnect() | dialer_cancel() | dialer_subscribe() | doc_new_link(uuid) | doc_register_upload(uuid,text,text,text,text,date,uuid,boolean) | doc_request_upload(uuid,text,text,text,uuid)
    doc_send_confirm(uuid,boolean,text) | doc_send_request(uuid,text,text,uuid) | doc_send_result(uuid,text,text,jsonb,text,integer) | doc_start_signing(uuid,text,text,jsonb,uuid,text,uuid,uuid) | doc_void(uuid,text)
    door_ask_answer(uuid,uuid) | door_hook_set(uuid,text,text) | door_key_new(uuid) | door_key_off(uuid) | door_run_answer(uuid,boolean) | door_run_undo(uuid) | door_set(uuid,boolean) | forms_auto(uuid,text,boolean)
    forms_do(uuid,text,text,jsonb) | forms_hook_set(uuid,text,text) | forms_key_new(uuid) | forms_key_off(uuid) | forms_set(uuid,boolean) | fulfillment_assign_unassigned() | fulfillment_correct_result(uuid,text,text)
    fulfillment_end_call(uuid,text,text) | fulfillment_finish_request(uuid,text,text) | fulfillment_mark_cancelled(uuid,text,boolean,boolean,text,date,boolean) | fulfillment_pass_on(uuid) | fulfillment_save_notes(uuid,text)
    fulfillment_schedule_request(uuid,timestamp with time zone) | fulfillment_set_reschedule_reason(uuid,text) | fulfillment_start_call(uuid) | handbook_change_answer(uuid,boolean) | handbook_question_drop(uuid)
    handbook_section_save(uuid,jsonb) | handbook_set(uuid,boolean,text,text) | handbook_teach(uuid,text,text) | handbook_thumb(uuid,boolean) | handbook_undo(uuid) | idea_add_undo(uuid) | idea_bug_undo(uuid) | idea_want(uuid,boolean)
    ideas_team_set(uuid,boolean) | interview_answer(uuid,text,text) | interview_questions_save(jsonb) | join_team_accept() | join_team_apply(jsonb) | join_team_withdraw() | lead_call_back(uuid) | lead_mark_no_show(uuid)
    lead_mark_sold(uuid,numeric,text,text,text) | lead_pause_resume() | lead_pause_set(date) | lead_product_set(integer,text,jsonb,text,uuid) | lead_sale_set(uuid,numeric,text,text) | lead_spend_pause(boolean,uuid)
    lead_spend_retry(uuid) | lead_spend_set(integer,integer,uuid) | lead_undo_no_show(uuid) | leader_link_call(uuid,boolean) | leader_link_set(boolean,boolean) | licence_review_request(text,text[],text,text)
    log_unknown_carrier(text,text) | mark_do_not_call(text,uuid,uuid,text) | my_call_outcome(uuid,text) | my_call_undo(uuid) | my_next_answer(text,jsonb) | my_next_file_done(uuid) | my_next_file_new(text,text,text)
    my_next_undo(text) | my_pay_erase(date) | my_pay_mark(text,jsonb,date) | my_pay_real(boolean,date) | my_pay_set(jsonb,date) | notify_live_room() | old_policy_act(uuid,text,jsonb) | owner_test_heard(uuid,boolean) | owner_tests()
    pay_grid_answer(uuid,boolean) | pay_grid_undo(uuid) | pay_look(uuid,text,date) | pay_real_ok(uuid) | pay_real_set(uuid,boolean) | pay_set(uuid,boolean) | pay_who_set(uuid,boolean) | playbook_save(text,text,jsonb,text)
    policy_sale_set(uuid,numeric,text) | raven_idea_set(uuid,text,text,text,text) | raven_ideas(boolean) | raven_ideas_live(text,uuid[],text) | reactivate_lapsed_policy(uuid) | reactivation_create(text,jsonb,boolean,text,text,uuid)
    reactivation_discard(uuid) | reactivation_hot_called(uuid) | reactivation_hot_no_answer(uuid) | reactivation_hot_no_answer_undo(uuid) | reactivation_hot_unreached(uuid) | reactivation_merge(uuid,uuid[])
    reactivation_set_mode(uuid,text) | recruit_call_answer(uuid,boolean) | recruit_call_claim(uuid) | recruit_call_outcome(uuid,text) | recruit_call_request(uuid) | recruit_fill(uuid,jsonb) | recruit_hours_save(jsonb,text)
    recruit_lead_file_done(uuid) | recruit_lead_file_new(uuid,text,text,text) | recruit_link(uuid,text,text,boolean) | recruit_news(uuid,boolean) | recruit_nudge(uuid) | recruit_of_app(uuid) | recruit_pace(uuid,boolean)
    replacement_mark(uuid,text,date,text) | replacement_override(uuid,text) | report_payment_missed(uuid,date,text) | retention_goals_set(integer,integer,integer) | retention_set(uuid,boolean) | rotate_my_payment_intake_address()
    route_accept(uuid) | route_pass(uuid) | save_act(uuid,text) | save_choose(uuid,text,uuid) | save_days_set(integer,integer,integer) | save_offer_answer(uuid,boolean) | save_set(uuid,boolean) | save_signup_details(jsonb)
    save_training_video(text,text,real,real,smallint[],boolean) | save_va_training(jsonb) | set_inbound_outcome(uuid,text,text,timestamp with time zone,text) | set_live_transfers(boolean,integer) | set_my_notice_carriers(jsonb)
    start_my_carrier_email_test() | team_ai_add(uuid,text,text,text,text) | team_ai_answer(text,text,text,jsonb,text,boolean) | team_ai_calls_admin(jsonb,uuid) | team_ai_calls_set(jsonb) | team_ai_confirm(uuid,boolean)
    team_ai_do(uuid,uuid,jsonb) | team_ai_prefs_set(jsonb) | team_ai_propose(uuid,text,text,uuid,jsonb,text) | team_ai_say(text,text) | team_ai_settings(jsonb,uuid) | team_ai_todo_add(uuid,uuid,text,text,boolean)
    team_ai_todo_done(uuid,boolean) | team_ai_undo(uuid) | team_ai_unsure(text,text) | team_invite_cancel(uuid) | team_join_link_new() | team_join_link_set(boolean) | team_leader_set(uuid,boolean) | team_leave()
    team_line_missed_set(text) | team_link_join(text,boolean) | team_listen_stop(uuid) | team_news_delete(uuid) | team_news_end(uuid) | team_news_save(uuid,jsonb) | team_own_confirm(uuid,text) | team_own_nudge(uuid)
    team_own_rules(jsonb) | team_path_make(uuid,text,boolean) | team_path_rules(jsonb) | team_people_same(uuid,uuid,boolean) | team_recruit_offer(uuid) | team_recruit_update(uuid,text,text,uuid,boolean) | team_remove_member(uuid)
    team_request_cancel() | team_tracker_add(text,text,text) | team_tracker_ask_undo(text) | team_tracker_change(uuid,jsonb) | team_tracker_import(text,jsonb) | team_tracker_rules(jsonb) | team_wa_link(text,uuid)
    team_wa_name(text,text) | team_win_delete(uuid) | va_beat(text,jsonb) | va_cancel_day_off(date) | va_claim(uuid) | va_decide_day_off(uuid,boolean) | va_mark_reply_handled(uuid) | va_need_help(uuid)
    va_overtime_request(uuid,integer) | va_payment_intake_dismiss(uuid) | va_payment_intake_match(uuid,uuid,date) | va_portal_check_done(uuid,text,text,jsonb,text) | va_release(uuid) | va_request_day_off(date,text)
    va_save_policy_help_lead(text,text,text,text,text,jsonb,text,uuid) | va_servicing_cancel(uuid,text) | va_servicing_claim(uuid) | va_servicing_done(uuid) | va_servicing_outcome(uuid,text,text) | va_servicing_release(uuid)
    va_servicing_schedule(uuid,timestamp with time zone) | va_servicing_send_to_agent(uuid,text,text) | va_set_lead_outcome(uuid,uuid,text,timestamp with time zone,uuid,jsonb) | va_welcome_text_consent(uuid,boolean)
    va_wrap_done(text) | va_wrap_more()
  $l$;
  mine constant text := $l$
    device_sign_in(text,text,text) | save_my_profile(jsonb) | save_my_agent_settings(jsonb) | set_my_data_view(text) | notifications_mark_read(uuid[]) | set_notification_email(text,boolean) | set_notification_mute(text,boolean)
    set_push_enabled(boolean) | push_register(text,text,text) | push_report(text,text,text) | push_unregister(text) | mark_agent_intro(text) | mark_app_arrival(text) | dismiss_upgrade_nudge() | athena_voice_set(boolean)
    athena_say(text) | team_texts_read()
  $l$;
begin
  for fn, own in select btrim(x, E' \r\n'), false from regexp_split_to_table(guard, '\||\n') x union all select btrim(x, E' \r\n'), true from regexp_split_to_table(mine, '\||\n') x loop
    if fn = '' then continue; end if;
    oid_ := to_regprocedure('public.' || fn);
    if oid_ is null then raise exception 'P1288 undo: % is missing', fn; end if;
    select prosrc into s from pg_proc where oid = oid_;
    call_ := case when own then 'public.ghost_own()' else 'public.ghost_guard()' end;
    if position(call_ in s) = 0 then continue; end if;
    new_ := replace(replace(replace(s, 'declare ghost_ boolean := ' || call_ || E';\nbegin', 'begin'), ' ghost_ boolean := ' || call_ || ';', ''), E'\n  select ' || call_ || E';\n  ', E'\n  ');
    if position(call_ in new_) > 0 then raise exception 'P1288 undo: % changed since, put it back by hand', fn; end if;
    execute replace(pg_get_functiondef(oid_), s, new_);
  end loop;
end $$;

-- 2. The reads, one by one
do $$
declare f record; r record; d text; n int;
begin
  create temp table p1288 on commit drop as select * from (values
    ('public.admin_test_team_answer()', 'where email = ''test-leader-2@ohvara.internal'';', 'where id = coalesce((select id from profiles where email = ''test-leader-2@ohvara.internal'' and id <> own), own);', 1),
    ('public.admin_test_team()', '  select id into two from profiles where email = ''test-leader-2@ohvara.internal'';', '  select id into two from profiles where email = ''test-leader-2@ohvara.internal'' and id <> (select leader_id from agent_teams where id = tid);', 2),
    ('public.test_team_fill()', 'insert into team_ai_prefs (team_id, leader_id, prefs, tz) values (tid, own, prefs, tz), (tid, two, prefs, tz);', 'insert into team_ai_prefs (team_id, leader_id, prefs, tz) select tid, v.a, prefs, tz from (values (own), (two)) v(a) where v.a is not null;', 3),
    ('public.test_team_fill()', 'case x ->> ''h'' when ''2'' then two_name else own_name end,', 'case x ->> ''h'' when ''2'' then coalesce(two_name, own_name) else own_name end,', 4),
    ('public.test_team_fill()', 'case x ->> ''h'' when ''1'' then own when ''2'' then two end,', 'case x ->> ''h'' when ''1'' then own when ''2'' then coalesce(two, own) end,', 5),
    ('public.test_team_fill()', 'values (own, tid, ''leader'', own, ''leader''), (two, tid, ''admin'', own, ''leader'')', 'select v.a, tid, v.h, own, ''leader'' from (values (own, ''leader''), (two, ''admin'')) v(a, h) where v.a is not null', 6),
    ('public.test_team_fill()', '  select id into two from profiles where email = ''test-leader-2@ohvara.internal'';', '  select id into two from profiles where email = ''test-leader-2@ohvara.internal'' and id <> own;   -- none: the team has one leader', 7),
    ('public.admin_launch_view()', 'and p.deleted_at is null), ''[]''::jsonb);', 'and p.deleted_at is null and not p.ghost), ''[]''::jsonb);', 8),
    ('public.admin_device_stats()', 'where limited and (', 'where limited and not is_ghost(user_id) and (', 9),
    ('public.admin_agent_bills()', 'where p.role = ''agent''), ''[]''::jsonb);', 'where p.role = ''agent'' and not p.ghost), ''[]''::jsonb);', 10),
    ('public.profiles_demo_locks()', 'new.billing_status := ''exempt'';', 'if not new.ghost then new.billing_status := ''exempt''; end if;', 11),
    ('public.profiles_demo_locks()', 'new.billing_exempt := true;', 'if not new.ghost then new.billing_exempt := true; end if;', 12),
    ('public.athena_call_as(uuid,text,jsonb)', 'jsonb_build_object(''sub'', c.agent_id, ''role'', ''authenticated'')::text, true)', 'jsonb_build_object(''sub'', c.agent_id, ''role'', ''authenticated'', ''iat'', floor(extract(epoch from c.at))::bigint)::text, true)', 13),
    ('public.set_my_data_view(text)', 'if not public.is_admin() then', 'if not public.is_admin() and not exists (select 1 from public.profiles where id = auth.uid() and ghost and ghost_real_at is not null) then', 14),
    ('public.presence_ping()', 'where id = me and role::text = ''agent'') then return; end if;', 'where id = me and role::text = ''agent'' and not ghost) then return; end if;', 15),
    ('public.team_news_read(uuid)', 'insert into team_news_reads (', 'if is_ghost() then return; end if; insert into team_news_reads (', 16),
    ('public.team_news_mine()', 'where r.news_id = n.id and r.profile_id = me),', 'where r.news_id = n.id and r.profile_id = me) or is_ghost(me),', 17),
    ('public.my_payment_intake_address()', '  return payment_intake_address_for(auth.uid());', '  return case when not is_ghost() or exists (select 1 from payment_intake_addresses where agent_id = auth.uid()) then payment_intake_address_for(auth.uid()) end;', 18),
    ('public.my_carrier_emails()', '  v_addr := public.payment_intake_address_for(auth.uid());', '  if not is_ghost() or exists (select 1 from payment_intake_addresses where agent_id = auth.uid()) then v_addr := public.payment_intake_address_for(auth.uid()); end if;', 19),
    ('public.team_join_link()', '  if not exists (select 1 from team_join_links where team_id = tid and retired_at is null) then', '  if not is_ghost(me) and not exists (select 1 from team_join_links where team_id = tid and retired_at is null) then', 20),
    ('public.leader_link()', '  if lead then l := leader_link_ensure(tid, me); end if;', '  if lead then l := leader_link_ensure(tid, me); elsif ghost_on(me, tid) then lead := true; l.slug := lower(split_part(btrim((select full_name from profiles where id = me)), '' '', 1)); l.is_on := false; l.uses := 0; end if;', 21),
    ('public.save_takers(uuid,text)', 'then update save_policies set st = p_state where id = s.id returning * into s; end if;', 'then if is_ghost() then s.st := p_state; else update save_policies set st = p_state where id = s.id returning * into s; end if; end if;', 22),
    ('public.save_takers(uuid,text)', 'select * into s from save_policies where id = p_id and team_id = tid for update;', 'if is_ghost() then select * into s from save_policies where id = p_id and team_id = tid; else select * into s from save_policies where id = p_id and team_id = tid for update; end if;', 23),
    ('public.team_tracker_asks(text)', 'if is_admin() then pr.tz := coalesce(p_tz, ''America/Chicago'');', 'if is_admin() or is_ghost(me) then pr.tz := coalesce(p_tz, ''America/Chicago'');', 24),
    ('public.team_ai_home(text)', 'do update set tz = coalesce(p_tz, team_ai_prefs.tz) returning * into pr;', 'do update set tz = coalesce(p_tz, team_ai_prefs.tz) returning * into pr; end if;', 25),
    ('public.team_ai_home(text)', '  insert into team_ai_prefs (team_id, leader_id, tz) values (tid, me,', '  if is_ghost(me) then pr.tz := coalesce(p_tz, ''America/Chicago''); pr.prefs := ''{}''::jsonb; else insert into team_ai_prefs (team_id, leader_id, tz) values (tid, me,', 26),
    ('public.team_tracker()', '  perform team_people_sync(tid);', '  if not is_ghost() then perform team_people_sync(tid); end if;', 27),
    ('public.team_member_page()', 'tz := coalesce(nullif(btrim(pr.timezone), ''''), ''America/Chicago'');', 'tz := coalesce(nullif(btrim(case when ghost_real() then (select f.timezone from profiles f where f.id = t.leader_id) else pr.timezone end), ''''), ''America/Chicago'');', 28),
    ('public.team_live()', 'case when is_admin() then (select leader_id', 'case when is_admin() or ghost_real() then (select leader_id', 29),
    ('public.team_page()', 'case when is_admin() then (select leader_id', 'case when is_admin() or ghost_real() then (select leader_id', 30),
    ('public.save_mine()', 'if t.team_id is null or not save_active(me) then return null; end if;', 'if ghost_real() then select * into t from save_teams where team_id = agent_team_ours() and is_on; elsif not save_active(me) then return null; end if; if t.team_id is null then return null; end if;', 31),
    ('public.save_mine()', 'declare me uuid := auth.uid();', 'declare me uuid := real_me();', 32),
    ('public.retention_mine(date)', 'and x.out is null and save_active(me) limit 1;', 'and x.out is null and (m.agent_id is not null and save_active(me) or ghost_real()) limit 1;', 33),
    ('public.retention_mine(date)', 'from team_people x join agent_team_members m on', 'from team_people x left join agent_team_members m on', 34),
    ('public.retention_mine(date)', 'declare me uuid := auth.uid();', 'declare me uuid := real_me();', 35),
    ('public.my_eterna_calls()', 'where p.agent_id = auth.uid() and p.out is null', 'where p.agent_id = real_me() and (m.agent_id is not null or ghost_real()) and p.out is null', 36),
    ('public.my_eterna_calls()', 't.is_on join agent_team_members m on', 't.is_on left join agent_team_members m on', 37),
    ('public.my_eterna()', 'where p.agent_id = auth.uid() and p.out is null', 'where p.agent_id = real_me() and (m.agent_id is not null or ghost_real()) and p.out is null', 38),
    ('public.my_eterna()', 't.is_on join agent_team_members m on', 't.is_on left join agent_team_members m on', 39),
    ('public.my_pay_products(text)', 'perform pay_me();', 'if pay_team_of(real_me()) is null then perform pay_me(); end if;', 40),
    ('public.my_pay_grid(integer)', 'led := exists (select 1 from team_leaders(tid) l where l = me);', 'led := team_leads(auth.uid(), tid);', 41),
    ('public.my_pay_grid(integer)', 'me uuid := auth.uid(); tid uuid := pay_team_of(auth.uid());', 'me uuid := real_me(); tid uuid := pay_team_of(real_me());', 42),
    ('public.my_pay(date)', 'return pay_of(auth.uid(), p_month);', 'return pay_of(real_me(), p_month);', 43),
    ('public.join_team_view()', 'ok := not coalesce(p.is_demo, false) and not coalesce(p.is_test, false);', 'ok := not coalesce(p.is_demo, false) and not coalesce(p.is_test, false) or ghost_real();', 44),
    ('public.handbook_team(uuid)', 'or exists (select 1 from agent_team_members m where m.agent_id = p_agent and m.team_id = t.id))', 'or exists (select 1 from agent_team_members m where m.agent_id = p_agent and m.team_id = t.id) or ghost_on(p_agent, t.id))', 45),
    ('public.call_sheet_is_on(uuid)', 'or exists (select 1 from agent_team_members m where m.team_id = t.id and m.agent_id = p_user))', 'or exists (select 1 from agent_team_members m where m.team_id = t.id and m.agent_id = p_user) or ghost_on(p_user, t.id))', 46),
    ('public.deal_team(uuid)', 'or exists (select 1 from agent_team_members m where m.team_id = t.id and m.agent_id = p_user))', 'or exists (select 1 from agent_team_members m where m.team_id = t.id and m.agent_id = p_user) or ghost_on(p_user, t.id))', 47),
    ('public.handbook_leads(uuid,uuid)', 'p_agent in (select team_leaders(p_team))', 'team_leads(p_agent, p_team)', 48),
    ('public.team_news_leads(uuid)', 'auth.uid() in (select team_leaders(p_team))', 'team_leads(auth.uid(), p_team)', 49),
    ('public.team_tracker_asks(text)', 'exists (select 1 from team_leaders(tid) l where l = me)', 'team_leads(me, tid)', 50),
    ('public.team_ai_scope(boolean)', 'not exists (select 1 from team_leaders(tid) l where l = auth.uid())', 'not team_leads(auth.uid(), tid)', 51),
    ('public.team_ai_home(text)', 'lead := exists (select 1 from team_leaders(tid) l where l = me);', 'lead := team_leads(me, tid);', 52),
    ('public.team_ai_calls_home()', 'lead := exists (select 1 from team_leaders(tid) l where l = me);', 'lead := team_leads(me, tid);', 53),
    ('public.athena_facts()', '''on_team'', exists (select 1 from agent_team_members m where m.agent_id = me));', '''on_team'', exists (select 1 from agent_team_members m where m.agent_id = me) or ghost_real()) || case when is_ghost(me) then jsonb_build_object(''ghost'', true) else ''{}''::jsonb end;', 54),
    ('public.athena_facts()', 'me in (select team_leaders(t.id))', 'team_leads(me, t.id)', 55),
    ('public.my_notification_list()', 'exists (select 1 from team_leaders(t.id) l where l = auth.uid())', 'team_leads(auth.uid(), t.id)', 56)
  ) x(fn, was, now, k);
  for f in select fn from p1288 group by fn order by min(k) loop
    d := pg_get_functiondef(to_regprocedure(f.fn));
    if d is null then raise exception 'P1288 undo: % is missing', f.fn; end if;
    for r in select * from p1288 where fn = f.fn order by k loop
      n := (length(d) - length(replace(d, r.now, ''))) / length(r.now);
      if n <> 1 then raise exception 'P1288 undo: % changed since, put it back by hand: %', r.fn, left(r.now, 80); end if;
      d := replace(d, r.now, r.was);
    end loop;
    execute d;
  end loop;
  drop table p1288;
end $$;

-- 3. The questions every team page starts with, and whose view is sample
create or replace function public.agent_team_led_by(p_user uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select t.id from agent_teams t join profiles p on p.id = p_user
   where t.active and p.role::text = 'agent' and coalesce(p.is_active, true)
     and (t.leader_id = p_user
          or exists (select 1 from agent_team_members m where m.agent_id = p_user and m.team_id = t.id and m.role = 'leader'))
   order by (t.leader_id = p_user) desc, t.created_at
   limit 1
$$;
create or replace function public.agent_team_of(p_agent uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select m.team_id from agent_team_members m join agent_teams t on t.id = m.team_id and t.active where m.agent_id = p_agent
$$;
create or replace function public.agent_team_kind(p_agent uuid) returns text
language sql stable security definer set search_path = public as $$
  select t.kind from agent_team_members m join agent_teams t on t.id = m.team_id and t.active where m.agent_id = p_agent
$$;
create or replace function public.profile_sees_sample(p public.profiles) returns boolean
language sql stable set search_path = public as $$
  select p.deleted_at is null and (coalesce(p.is_test, false) or (p.role = 'admin' and coalesce(p.data_view = 'sample', false)));
$$;

-- 4. Everything new goes
do $$ declare r record; begin
  for r in select c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid where t.tgname = 'ghost_stop' loop execute format('drop trigger ghost_stop on public.%I', r.relname); end loop;
end $$;
drop policy if exists ghost_no_new_files on storage.objects;
drop policy if exists ghost_no_file_changes on storage.objects;
drop policy if exists ghost_no_file_deletes on storage.objects;
drop trigger if exists profiles_guard_ghost on public.profiles;
update public.profiles set updated_at = now() where ghost;   -- the demo rule makes it free of charge again
alter table public.profiles drop constraint if exists profiles_ghost_is_test;
alter table public.profiles drop column if exists ghost, drop column if exists ghost_real_at;
drop table if exists public.ghost_keys;
drop function if exists public.ghost_stop(), public.ghost_open(), public.ghost_arm(uuid), public.real_me(), public.team_leads(uuid, uuid), public.ghost_on(uuid, uuid), public.ghost_real(), public.ghost_own(),
  public.ghost_guard(), public.ghost_me(), public.is_ghost(uuid), public.profiles_guard_ghost();
commit;
