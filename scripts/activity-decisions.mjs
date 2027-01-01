// P1231 — the Activity decision for every action the app can take. THE RULE (brain/Gotchas.md): a new feature that adds an
// action either records it (public.activity_add, or a source table that already has the zz_activity trigger) and is listed
// here with its kind, or is listed here with the reason not to. src/lib/activity1231.test.js fails until it is.
//
// Each line: [decision, 'action action …']. Decision = the kind(s) it shows as (src/lib/activity1231.js KINDS), or 'no: why'.
// What counts as an action: scripts/activity-actions.mjs (run it to see what has no decision).
const DECISIONS = [
  // ── leads, calls, texts ──
  ['lead_in', 'admin_assign_lead edge kinward-lead edge submit-mp-lead edge meta-ads'],
  ['booked moved', 'agent_change_booking agent_rebook_call book_link_pick edge recovery-reschedule'],
  ['outcome sold no_show callback', 'set_inbound_outcome lead_mark_no_show lead_mark_sold my_call_outcome my_call_undo reactivation_hot_no_answer reactivation_hot_no_answer_undo reactivation_hot_unreached'],
  ['dnc', 'mark_do_not_call'],
  ['note', 'add_inbound_note agent_add_client_note'],
  ['transfer', 'agent_accept_transfer agent_missed_transfer edge transfer-voice edge help-transfer'],
  ['va_call', 'va_set_lead_outcome edge ai-caller edge create-lead-call edge fulfillment-call edge fulfillment-voice'],
  ['dialer', 'edge dialer-call edge dialer-voice'],
  ['agent_call call_in voicemail', 'edge team-numbers edge help-voice'],
  ['coached', 'team_listen_stop'],
  ['text_auto', 'edge lead-followup-sms edge lead-workflow-sms edge recovery-sms edge process-reminders'],
  ['text_reply text_in hot', 'edge twilio-sms-webhook'],
  ['list_added campaign', 'reactivation_create reactivation_set_mode reactivation_merge edge reactivation'],
  // ── clients ──
  ['servicing', 'agent_submit_deal agent_mark_lapsed fulfillment_mark_cancelled fulfillment_correct_result fulfillment_start_call fulfillment_end_call fulfillment_pass_on fulfillment_assign_unassigned fulfillment_schedule_request fulfillment_finish_request reactivate_lapsed_policy va_servicing_done va_servicing_outcome va_servicing_schedule va_servicing_cancel va_servicing_send_to_agent va_portal_check_done table policies.insert table policies.update'],
  ['request', 'agent_submit_service_request'],
  ['lapsed', 'advance_policy_lapse_check report_payment_missed edge payment-intake va_payment_intake_match'],
  ['clients_added', 'agent_add_clients admin_add_client'],
  ['form', 'doc_send_confirm doc_send_result doc_send_request doc_request_upload doc_register_upload edge doc-send edge doc-sign'],
  // ── plans and billing: never an amount ──
  ['plan', 'dialer_subscribe dialer_cancel agency_start agency_cancel agency_keep agency_retry admin_agency_set billing_accept_paid billing_product_keep billing_product_remove'],
  ['paid pay_failed refund', 'edge agent-billing edge lead-spend'],
  ['spend', 'lead_pause_set lead_pause_resume'],
  ['day_off spend', 'save_my_agent_settings'],
  // ── team, recruiting, the Tracker, Athena ──
  ['joined', 'join_team_accept team_link_join admin_team_decide admin_team_member_set edge claim-invite edge self-signup'],
  ['left', 'team_leave team_remove_member'],
  ['leader', 'team_leader_set admin_team_leader_set'],
  ['invite', 'team_invite_cancel edge send-agent-invite table rep_invites.insert table rep_invites.delete'],
  ['linked', 'team_wa_link team_wa_name'],
  ['deal deal_fixed', 'team_win_delete'],
  ['applied stage', 'join_team_apply join_team_withdraw edge team-apply'],
  ['recruit_call', 'recruit_call_claim recruit_call_outcome edge recruit-call'],
  ['stage assigned', 'team_recruit_update team_recruit_offer'],
  ['tracker_added tracker_step carrier assigned', 'team_tracker_add team_tracker_change'],
  ['tracker_file', 'team_tracker_import'],
  ['tracker_rules', 'team_tracker_rules team_path_rules team_need_rules'],
  // P1234: every step the recruit finishes on their own page, and a leader sending it (team_people_log). A file or "I'm stuck" stays on the person's page.
  // P1246: the same, now through the recruit's own sign-in, their leader filling in for them, and a hired applicant getting their portal.
  // P1300: the same for a licensed agent on the way to the first sale, from the card on their Overview.
  ['tracker_step', 'edge recruit-path recruit_save recruit_fill recruit_of_app my_way_save'],
  ['athena', 'team_ai_answer team_ai_confirm team_ai_undo team_tracker_ask_undo edge team-ai'],
  // ── admin ──
  ['admin', 'admin_set_user_access admin_swap_decide admin_set_user_role admin_billing_settings_save admin_meta_settings_save edge delete-account table profiles.update'],

  // ── not on Activity, and why ──
  ['no: a note our team writes for itself', 'add_servicing_note fulfillment_save_notes fulfillment_set_reschedule_reason va_save_policy_help_lead'],
  ['no: it only takes, hands back or closes a task on our side; the result shows', 'admin_give_call va_claim va_release va_servicing_claim va_servicing_release va_mark_reply_handled va_payment_intake_dismiss va_beat va_wrap_done va_wrap_more route_pass route_accept agent_books_check agent_servicing_clear_sent'],
  ['no: our team’s own schedule', 'va_request_day_off va_cancel_day_off va_decide_day_off va_overtime_request va_need_help table va_shifts.delete table va_shifts.upsert table fulfillment_pay.upsert'],
  ['no: settings changes stay off for now (Brayden, Dec 22)', 'agent_confirm_recovery_number agent_set_booking_carrier agent_set_sms_consent coverage_type_set deedstone_phone_disconnect lead_product_set recruit_hours_save rotate_my_payment_intake_address my_payment_intake_address my_carrier_emails start_my_carrier_email_test save_my_profile save_signup_details accept_signup_terms set_live_transfers set_my_data_view set_my_notice_carriers set_notification_email set_notification_mute set_push_enabled team_ai_prefs_set team_ai_calls_set team_line_missed_set team_join_link team_join_link_new team_join_link_set leader_link leader_link_set licence_review_request va_welcome_text_consent edge account-email edge cell-verify edge username-sign-in edge team-name table agent_lead_settings.update table agent_lead_settings.upsert'],
  ['no: a person’s own answer, a leader’s nudge or OK shows on their page and in its History, with who and when; the limits are a setting (P1245)', 'my_next_answer my_next_undo team_own_nudge team_own_confirm team_own_rules'],
  ['no: a leader’s answer, “Got it” or “That’s them” on somebody’s page; it’s in that person’s History, with who and when (P1300)', 'turn_answer turn_seen turn_who'],
  ['no: a VA’s own lessons, kept with their account; an admin sees them on the VA’s page (P1275)', 'save_va_training'],
  ['no: how fast one recruit’s course plan goes; it shows on their page and History (P1246)', 'recruit_pace'],
  ['no: an admin’s own test on a made-up lead; the call itself shows on that lead, and how it went on the page (P1279)', 'owner_tests owner_test_heard'],
  ['no: two records of one person become one row; History on their page says who joined them (P1244)', 'team_people_same'],
  ['no: opening, reading or closing something on screen', 'ghost_open edge look-only-mail recruit_home admin_whats_new admin_whats_new_seen device_sign_in dismiss_upgrade_nudge doc_new_link doc_start_signing join_team_view leader_link_call mark_agent_intro mark_app_arrival notifications_mark_read notify_live_room presence_ping push_register push_report push_unregister team_ai_home team_texts_read team_tracker team_tracker_asks table direct_message_reads.upsert table policy_message_reads.upsert'],
  ['no: Messages has its own page (P694)', 'table direct_messages.insert table policy_messages.insert'],
  ['no: an announcement is its own record: the list behind Overview says who posted it and when (P1242)', 'recruit_news team_news_save team_news_end team_news_delete team_news_read'],
  ['no: a leader’s notes on an applicant, private to the team’s leaders and kept on the applicant (P1242)', 'interview_answer interview_questions_save'],
  ['no: a question or a chat; nothing changed (Brayden, Dec 22)', 'team_ai_unsure team_ai_todo_done recruit_call_request recruit_call_answer team_request_cancel request_rep_leads'],
  ['no: the hot lead’s own row already says it', 'reactivation_hot_called'],
  ['no: a draft thrown away', 'reactivation_discard doc_void'],
  ['no: the sale already shows; this fills in its numbers', 'lead_sale_set policy_sale_set agent_policy_details replacement_override replacement_mark carrier_add log_unknown_carrier carrier_docs_update table carriers.insert table carriers.update table carriers.delete table policy_fulfillment_details.insert table leads.update'],
  ['no: who pays for what is on the Team page', 'agency_sponsor_set'],
  ['no: Athena writes her own row for each thing she does (athena_log); a to-do and a setting are the person’s own', 'edge athena athena_home athena_todo_add athena_todo_done athena_todo_drop athena_voice_set'],
  ['no: Athena writes the row for an idea, an answer or a bug she takes down; a tap on “I want this too” and Undo are the person’s own (P1238)', 'idea_want idea_add_undo idea_bug_undo ideas_mine'],
  ['no: what Athena knows about a team’s agency: every change is kept with its own history (handbook_was, and pay_grid_runs for the comp grid), a thumbs down is the person’s own (P1229)', 'handbook_set handbook_section_save handbook_question_drop handbook_change_answer handbook_undo pay_grid_answer pay_grid_undo handbook_thumb handbook_thumbs handbook_mine'],
  ['no: deleting a wrong record takes its rows with it', 'table policies.delete'],
  ['no: admin settings and tools; money and access changes are in the audit log', 'admin_agency_settings_save admin_ai_caller_save admin_bank_number_set admin_bank_settings_save admin_bank_suggestion_dismiss admin_billing_max_daily_set admin_billing_setup_set admin_coverage_type_order admin_coverage_type_popular admin_coverage_type_save admin_creative_save admin_creative_status admin_deedstone_number_save admin_deedstone_settings admin_dialer_save admin_fresh_leads_open admin_lead_spend_adjust admin_lead_split_lock admin_lead_split_rules_save admin_licence_review_decide admin_map_campaign admin_mark_live admin_meta_live_set admin_meta_retry admin_number_bank admin_place_test_call admin_price_book_save admin_reactivation_pause admin_reactivation_settings_save admin_reactivation_waive admin_servicing_open admin_set_check_settings admin_set_hold_line admin_set_invite_role admin_set_number_pod admin_setup_tick admin_sms_engine_save admin_team_settings_save admin_test_team_answer admin_test_team_reset admin_turn_campaign_on admin_upgrade_nudge_set admin_upload_type_texts playbook_save save_training_video team_ai_calls_admin team_ai_settings table app_settings.update table recovery_config.update table bug_reports.insert table bug_reports.update edge admin-create-user edge admin-delete-user edge admin-toggle-user edge number-bank edge app-review-logins'],
  ['no: a call sheet is private to the agent (P1241): its Sold or follow-up is on the lead’s own row, health answers never are', 'call_sheet_save call_sheet_sold call_sheet_approved call_sheet_not_sold call_sheet_wrong call_sheet_health_delete'],
  ['no: works behind the scenes, or tells people about something that has its own row', 'edge carrier-hours edge nipr-check edge notify-email edge notify-push edge twilio-token edge fetch-secrets edge fulfillment-cancel-check edge fulfillment-connect-session edge fulfillment-pay-week edge fulfillment-recording edge fulfillment-stripe-balance'],
  ['no: Eterna’s updates (P1237) show on the person’s own History and in the admin’s Eterna updates; the switch, key and webhook are admin settings', 'edge eterna-door door_admin door_set door_key_new door_key_off door_hook_set door_run_answer door_run_undo door_ask_answer my_eterna_calls'],
  ['no: following somebody who came in from Eterna, or taking them off (P1289), is on that person’s own History; closing the “came in from Eterna” line is only for that leader', 'eterna_set eterna_line_seen'],
  ['no: which leader a name in Eterna is (P1301) is on the History of everybody that name invited, with who said it', 'upline_answer'],
  ['no: forms that fill themselves (P1239) show on the person’s own History and ring the leader’s bell; the switch, key and webhook are admin settings', 'edge forms-door forms_do forms_set forms_key_new forms_key_off forms_auto forms_hook_set'],
  ['no: policies that need saving (P1240) keep their own history on the policy, which the agent and their leader see on the list; the switch and the days are settings', 'save_act save_offer_answer save_choose save_takers save_days_set save_set'],
  ['no: Retention (P1270) is a screen to read; its switch and goals are settings, kept with who changed them', 'retention_on retention_team retention_mine retention_for_me retention_goals_set retention_set'],
  ['no: Athena for everyone on a team (P1280) is a setting an admin makes; what she does for a person gets its own rows', 'athena_team_set'],
  ['no: what somebody is paid is theirs alone (P1243): never in Activity, not even their own; an admin’s look at a page and the owner’s switch are in the audit log, and the agent sees the look on the page', 'my_pay my_pay_set my_pay_mark my_pay_real my_pay_erase my_pay_products pay_admin pay_set pay_real_set pay_real_ok pay_who_set pay_look pay_team pay_agent'],
  ['no: from the business before July 2026, not in use', 'edge assign-closer edge assign-daily-batch edge build-agent edge cleanup-lost-demo edge create-checkout-session edge create-commission-payout edge create-payment-link edge create-roleplay-call edge enrich-business-info edge generate-ai-script edge generate-stripe-links edge get-demo-preview edge ghl-ad-spend edge ghl-push edge ghl-webhook edge grade-call edge indeed-scraper edge maps-scraper edge provision-client edge provision-demo-client edge recommend-stack edge redistribute-no-answers edge run-migration-034 edge schedule-reminders edge score-roleplay edge send-appointment-reminders edge stripe-connect-onboard edge stripe-pay-commission edge trigger-re-engagement edge twilio-voice-webhook'],
]

export const DECIDED = {}
export const TWICE = []
for (const [why, list] of DECISIONS) {
  for (const name of list.match(/(?:edge|table) \S+|\S+/g)) { if (DECIDED[name]) TWICE.push(name); DECIDED[name] = why }
}
