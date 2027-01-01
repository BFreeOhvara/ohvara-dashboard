// P1260 — what deleting an account does to every table that points at a person. THE RULE (brain/Gotchas.md in the vault): a new table that
// points at a profile, a person on a team's list or an application gets a line here. Clear it in account_clear (newest migration that has it),
// or write why it stays. src/p1260.test.js fails until it does.
//
// Each line: [decision, 'table table …'].
//   gone            their rows are deleted
//   name off: what  the row stays for someone else; who it was comes off, with what's named here
//   kept: why       it only holds their id, which now reads "Deleted user", unless the line says otherwise
const DECISIONS = [
  // ── what they gave us, wrote or uploaded ──
  ['gone', 'team_path team_path_files recruit_checkins recruit_links recruit_answers team_tracker_news team_call_days team_own_asks form_oks form_facts form_jobs licensed_answers path_turns'], // the recruit they were (files leave storage first), what they said about their license (P1278), and what waited on their leader (P1300)
  ['gone', 'athena_messages athena_actions athena_todos athena_people team_ai_messages team_ai_prefs team_ai_call_prefs team_ai_todos team_ai_asks'],
  ['gone', 'direct_messages direct_message_reads policy_messages policy_message_reads team_messages messages team_news_reads bug_reports idea_notes'],
  ['gone', 'notifications notification_emails notification_pushes push_devices'],
  ['gone', 'account_devices app_arrival agent_intro_seen email_confirm_tokens agent_presence va_presence training_progress va_training_video agent_upgrade_nudge agent_setup_ticks rep_credentials'],
  ['gone', 'agent_licenses licence_reviews agent_carrier_appointments agent_monthly_goals payment_intake_addresses payment_intake_emails agent_sms_senders'],
  ['gone', 'pay_people pay_persons pay_marks pay_slips pay_balances pay_products pay_policies pay_ties pay_runs handbook_asks handbook_live_asks'],                                                                         // their Pay page (P1243) and what they asked the handbook (P1229) clear themselves. A question stays on the team’s list, with nobody on it
  ['gone', 'deals'],   // the deals they submitted, with the client's name (P1282): they clear themselves. What the team's leaderboard counted stays with nobody's client on it
  ['gone', 'owner_test_setup owner_test_runs'],   // an admin's one-tap tests (P1279), with their own cell: they clear themselves
  ['gone', 'agent_working_hours agent_blocked_days agent_calendar_calls closer_followups call_sheets recruit_hours leader_links agent_team_requests va_day_off_requests'],

  // ── the row stays, who it was doesn't ──
  ['name off: name, email, phone, photo, license number and every setting. The code in their ad link (DS- and four letters) stays, so an old ad never reaches someone new', 'profiles'],
  ['name off: the team keeps a "Deleted user" who left, and notes its leaders typed', 'team_people team_people_log'],
  ['name off: the team’s recruiting numbers keep the row, without the name, contact details or answers', 'team_applications team_application_log recruit_calls recruit_call_requests'],
  ['name off: other people’s Activity', 'activity_log'],
  ['name off: the email, phone and name an invite was sent to. One texted to a number nobody ever confirmed can’t be tied to anyone, and stays', 'rep_invites'],
  ['name off: what they did on a lead or a client’s cancel', 'inbound_events fulfillment_cancels'],
  ['name off: a team keeps its announcement', 'team_news'],
  ['name off: what Athena cost stays, without a word of the chat', 'athena_calls team_ai_calls'],
  ['name off: what a leader changed through Athena stays the team’s, with its Undo; about them it’s emptied', 'team_ai_actions'],
  ['name off: a WhatsApp deal stays in the team’s totals as "Deleted user"; the number, the WhatsApp name and the post’s words go. A number they only typed, under a name we don’t know, keeps both until a leader unlinks it or it’s used again', 'team_wins team_wa_senders team_win_posts team_bot_state'],
  ['name off: an idea stays without their words (P1238)', 'idea_people'],
  ['name off: their cell comes off the call; the call stays', 'deedstone_agent_lines deedstone_calls deedstone_numbers'],
  ['name off: card and bank names; what was paid stays', 'agent_billing_plans reactivation_cards fulfillment_payout_accounts lead_spend_charges'],
  ['name off: an ad campaign is named for its agent. Ours loses it; Meta’s own copy keeps it', 'ghl_campaign_agents meta_ads_log'],
  ['name off: what a run of the Eterna bot brought for somebody’s Pay. Theirs comes out of it (P1284)', 'pay_held'],
  ['name off: who opened a Pay page. Looks at theirs are gone; a look they took at someone else’s says "Deleted user"', 'pay_looks'],
  ['name off: who imported a list, and Eterna’s row about them', 'team_tracker_settings door_asks door_runs'],
  ['name off: a client they took on to save goes back to the leader', 'save_policies save_log'],
  ['name off: a client between two policies keeps the "don’t cancel the old one yet", and an admin gives them another agent (P1272). One with no client behind it goes, and so does one our team finished', 'old_policies'],
  ['name off: the team stays, with everyone on it. An agency’s license number goes unless it’s a different one from theirs', 'agent_teams'],
  ['name off: permanent records. Who did what and when stays; a deleted person’s name and contact details are the only thing that can come off', 'policy_events admin_audit_log'],

  // ── kept ──
  ['kept: money. Tax forms, refunds and what we were charged need it. A payout says which bank it went to', 'agent_lead_ledger agent_lead_spend agent_inbound_spend agent_inbound_spend_log lead_spend_delivered lead_spend_ledger lead_spend_weeks dialer_subscriptions agency_sponsorships reactivation_deliveries commission_payouts commissions subscriptions fulfillment_payouts fulfillment_pay fulfillment_time_entries fulfillment_hour_fixes fulfillment_missed_calls fulfillment_cancel_events athena_usage team_ai_usage ad_insights_daily ad_spend_daily number_bank_log'],
  ['kept: they agreed to be charged. The date, the card’s last four digits and the browser are our proof in a card dispute', 'agent_billing_events'],
  ['kept: a signed agreement or a recorded yes, with the number Athena may call. It’s our proof', 'agency_owner_agreements team_ai_call_consents client_text_consents ai_consent_versions'],
  ['kept: calls and texts to leads and clients. The law can ask about them for years. A text keeps its exact words, the agent’s name included', 'leads lead_intake lead_numbers lead_sms_replies calls call_attempts call_queue ai_calls deedstone_inbound deedstone_number_use dialer_calls dialer_sessions fulfillment_recordings front_desk_calls help_calls transfer_checks va_lines team_listens team_number_texts sms_outbox recovery_sms_log dnc_numbers reactivation_lists reactivation_contacts reactivation_replies reactivation_texts'],
  ['kept: a client’s policy (P775: the work was done for the client)', 'policies policy_documents payment_missed_events servicing_tasks servicing_task_notes carrier_portal_checks client_import_batches doc_sends clients follow_up_queue'],
  ['kept: ads and lead settings. States, budgets and hours; the ads need them to stay switched off', 'agent_campaign_control agent_coverage agent_duty agent_launch agent_lead_pause agent_lead_pause_log agent_lead_product agent_lead_settings agent_lead_split agent_lead_split_log agent_targeting_states creative_runs meta_campaigns meta_swaps ghl_control_log number_list_plans number_suggestions transfer_readiness'],
  ['kept: the team they were on, so its sales totals don’t move', 'agent_team_members agent_team_log team_join_links team_conversations'],
  ['kept: hours worked, for pay', 'va_shifts presence_log'],
  ['kept: only when an admin last looked at What’s new (P1285)', 'whats_new_visits'],
  ['kept: only an id, of who last changed a setting', 'pay_grid_runs ai_caller_settings billing_price_book billing_settings carrier_playbook carrier_playbook_log carrier_review carriers coverage_types doc_templates door_teams ghl_settings hold_line_settings athena_teams idea_teams lead_split_rules reactivation_settings save_teams sms_engine_settings state_call_rules team_ai team_news_settings training_videos upload_lead_types deedstone_number_vas handbook_teams handbook_sections handbook_was handbook_changes pay_teams retention_teams form_teams'],
  // these have no link the test can see; they're here so the list is whole
  ['gone', 'pending_signups invite_oauth_holds'],
  ['kept: "don’t text me" has to be honoured for good', 'sms_opt_outs'],
  ['kept: "don’t read my payments" has to be honoured too: Eterna still has them, so they come in again without an account. Eterna’s license number and that it’s off, never who it was. The same for somebody who was off the team already when they deleted: the number, and that they’re off it, or their old leaders would see their pay again. With their payments on and still on the team nothing stays (P1286)', 'pay_left'],
  ['kept: a scrambled code nobody can read back', 'signup_attempts'],
  ['kept: the few Eterna has that aren’t on the Agents page (Invalid ones, or somebody only on the calls list), for admins. It clears 30 days after Eterna drops them. Somebody who deleted and is still in Eterna comes in again as a quiet row there, with only what Eterna has (P1289)', 'door_others'],
  ['kept: the old sales pipeline, empty since July', 'appointments batch_assignments closer_rotation no_answer_queue'],
]
export const DECIDED = {}
export const TWICE = []
for (const [what, tables] of DECISIONS) for (const t of tables.split(' ')) { if (t in DECIDED) TWICE.push(t); DECIDED[t] = what }

// Every table in the migrations with a column that points at a person.
import { readFileSync, readdirSync } from 'node:fs'
const DIR = new URL('../supabase/migrations/', import.meta.url)
const WHO = /references\s+(?:public\.)?(?:profiles|team_people|team_applications)\b|references\s+auth\.users\b/i
export function personTables() {
  const out = new Set()
  for (const f of readdirSync(DIR).filter(x => x.endsWith('.sql')).sort()) {
    const sql = readFileSync(new URL(f, DIR), 'utf8').replace(/--[^\n]*/g, '')
    for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z0-9_]+)\s*\(([\s\S]*?)\n\s*\)\s*;/gi)) if (WHO.test(m[2])) out.add(m[1].toLowerCase())
    for (const m of sql.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:public\.)?([a-z0-9_]+)([^;]*);/gi)) if (WHO.test(m[2])) out.add(m[1].toLowerCase())
    for (const m of sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?([a-z0-9_]+)/gi)) out.delete(m[1].toLowerCase())
  }
  return [...out].sort()
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const left = personTables().filter(t => !(t in DECIDED))
  console.log(left.length ? `${left.length} with no decision:\n${left.join('\n')}` : `Every one of ${personTables().length} tables has a decision.`)
}
