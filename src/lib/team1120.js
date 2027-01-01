import { logWords } from './recruit1210.js'
import { withCfg, withPrefs } from './athena1224.js'
import { withPaths } from './path1234.js'
import { withFixes } from './packet1301.js'
import { portalApi, sendFile } from './recruitApi1246.js'
import { withOwn } from './own1245.js'
// P1120 — the Team tier, as plain logic (no React). The network only goes through the `db` handed in (the supabase
// client), so node --test can fake it. Screens: template/Team1120.jsx (agent side), adminshell/screens/Teams1120.jsx.
// Migration 298 holds the rules: who is on a team, team prices (billing_book_for overlays them), team calls.

// supabase.functions.invoke with the refusal's own words (it hides the body behind error.context).
async function invoke(db, fn, body) {
  const { data, error } = await db.functions.invoke(fn, { body })
  if (!error) return data
  let payload = null
  try { payload = await error.context?.json() } catch { /* not JSON */ }
  const err = new Error(payload?.error || error.message || 'Request failed')
  err.code = payload?.code
  throw err
}
async function rpc(db, fn, args) {
  const { data, error } = await db.rpc(fn, args)
  if (error) { const e = new Error(error.message || 'Something went wrong. Try again.'); e.code = error.hint || error.code; throw e }
  return data
}

// P1224: something Athena did may have moved someone on the Tracker: an open Tracker reads itself again.
export const TRACKER_MOVED = 'ohvara:tracker-moved'
const moved = v => { globalThis.window?.dispatchEvent(new Event(TRACKER_MOVED)); return v }
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
// A question asked twice shows its buttons once, on the newest message.
export function lastAsk(messages) {
  const seen = new Set()
  const first = c => { if (c.type !== 'ask') return true; if (seen.has(c.ask_id)) return false; seen.add(c.ask_id); return true }
  return [...messages].reverse().map(m => ({ ...m, cards: (m.cards || []).filter(first) })).filter(m => m.text || m.cards.length).reverse()
}
// P1233: the Tracker's questions, answered in the bell or on the person's page. answer gives back { said, text, cards }.
const asksApi = db => ({
  home: () => rpc(db, 'team_tracker_asks', { p_tz: zone() }),
  answer: (id, picks, x = {}) => invoke(db, 'team-ai', { action: 'answer', from: 'notes', ask_id: id, picks, ...(x.text ? { text: x.text } : {}), ...(x.instead != null ? { instead: x.instead } : {}), ...(x.keep ? { keep: true } : {}) }).then(moved),
  undo: id => invoke(db, 'team-ai', { action: 'undo', ask_id: id }).then(moved),
  confirm: (id, yes) => rpc(db, 'team_ai_confirm', { p_action: id, p_yes: yes === true }).then(moved),
  prefs: p => rpc(db, 'team_ai_prefs_set', { p }),
})
const athenaApi = db => ({
  home: async () => {
    const d = await rpc(db, 'team_ai_home', { p_tz: zone() })
    return d?.on ? { ...d, cfg: withCfg(d.cfg), prefs: withPrefs(d.prefs), messages: lastAsk(d.messages || []) } : d
  },
  say: text => invoke(db, 'team-ai', { action: 'say', text, tz: zone() }).then(moved),
  answer: (id, picks, x = {}) => invoke(db, 'team-ai', { action: 'answer', ask_id: id, picks, ...(x.text ? { text: x.text } : {}), ...(x.instead != null ? { instead: x.instead } : {}), ...(x.keep ? { keep: true } : {}) }).then(moved),
  undo: id => rpc(db, 'team_ai_undo', { p_action: id }).then(moved),
  confirm: (id, yes) => rpc(db, 'team_ai_confirm', { p_action: id, p_yes: yes === true }).then(moved),
  todoDone: (id, on) => rpc(db, 'team_ai_todo_done', { p_id: id, p_on: on === true }),
  prefs: p => rpc(db, 'team_ai_prefs_set', { p }),
  // admins: { on, cap (cents a month), cfg: { name, ... } }
  settings: p => rpc(db, 'team_ai_settings', { p }),
  // P1228, her phone calls: the leader's own switch, days and time; admins: { on, cap (cents a month) }
  calls: {
    home: () => rpc(db, 'team_ai_calls_home'), set: p => rpc(db, 'team_ai_calls_set', { p }), admin: p => rpc(db, 'team_ai_calls_admin', { p }),
    card: number => `${db.supabaseUrl || import.meta.env?.VITE_SUPABASE_URL}/functions/v1/team-ai?card=${encodeURIComponent(number)}`,
  },
  // a check-in may arrive while the portal is open
  watch: f => {
    const w = globalThis.window
    if (!w) return () => {}
    const see = () => { if (w.document.visibilityState === 'visible') f() }
    const t = w.setInterval(see, 180000)
    w.document.addEventListener('visibilitychange', see)
    return () => { w.clearInterval(t); w.document.removeEventListener('visibilitychange', see) }
  },
})

// P1245: an agent's own next step (migration 390). A file goes up the way a recruit's does.
const stepApi = db => ({
  home: () => rpc(db, 'my_next_step'),
  answer: (key, pick) => rpc(db, 'my_next_answer', { p_key: key, p_pick: pick }),
  undo: key => rpc(db, 'my_next_undo', { p_key: key }),
  addFile: (kind, file) => sendFile(db, (...a) => fetch(...a), { action: 'next_file_new', kind }, file, 'next_file_done'),
})

// P1300: the way to the first sale, for somebody licensed on a team (migration 419): their own steps, saved like a recruit's.
export const STEP_MOVED = 'ohvara:step-moved' // the card and the bell ask the same question: answered in one, gone from the other
const wayApi = db => ({
  home: () => rpc(db, 'my_way'),
  save: change => rpc(db, 'my_way_save', { p_change: change, p_tz: zone() }),
  addFile: (kind, file) => sendFile(db, (...a) => fetch(...a), { action: 'next_file_new', kind }, file, 'next_file_done'),
  openFile: id => invoke(db, 'recruit-path', { action: 'back_file', id }).then(d => d.url),
  resend: () => invoke(db, 'account-email', { action: 'resend' }),
})

// P1300: what waits for a leader, and the answers new people always ask for (migration 419). Everything else on the page reads again after a save.
const turnsApi = db => ({
  home: () => rpc(db, 'my_turns'),
  seen: (id, key) => rpc(db, 'turn_seen', { p_person: id, p_key: key }).then(moved),
  answer: (id, key, text) => rpc(db, 'turn_answer', { p_person: id, p_key: key, p_text: text || null }).then(moved),
  who: (id, yes) => rpc(db, 'turn_who', { p_person: id, p_yes: yes === true }).then(moved),
  done: (id, key) => rpc(db, 'team_tracker_change', { p_id: id, p_change: { done: key } }).then(moved),
  undo: (id, key) => rpc(db, 'team_tracker_change', { p_id: id, p_change: { undo: key } }).then(moved),
})

export const teamApi = db => ({
  step: stepApi(db), way: wayApi(db), turns: turnsApi(db),
  athena: athenaApi(db), asks: asksApi(db),
  // P1224: the admin's test team (migration 361)
  testTeam: { home: () => rpc(db, 'admin_test_team'), reset: () => rpc(db, 'admin_test_team_reset'), answer: () => rpc(db, 'admin_test_team_answer') },
  mine: () => rpc(db, 'my_team'),
  // P1240: policies that need saving (migration 388). An agent's own list; a leader's team, and who tries next.
  saving: {
    mine: () => rpc(db, 'save_mine'),
    act: (id, act) => rpc(db, 'save_act', { p_id: id, p_act: act }),
    answer: (id, take) => rpc(db, 'save_offer_answer', { p_id: id, p_take: take === true }),
    team: () => rpc(db, 'save_team'),
    takers: (id, st = null) => rpc(db, 'save_takers', { p_id: id, p_state: st }),
    choose: (id, what, to = null) => rpc(db, 'save_choose', { p_id: id, p_what: what, p_to: to }),
    days: (pending, leader, decide) => rpc(db, 'save_days_set', { p_pending: pending, p_leader: leader, p_decide: decide }),
  },
  // P1270: Retention (migration 396). A leader's team, or an agent's own; month is '2026-12', none = this one.
  retention: {
    on: () => rpc(db, 'retention_on'),
    team: (month = null) => rpc(db, 'retention_team', { p_month: month ? `${month}-01` : null }),
    mine: (month = null) => rpc(db, 'retention_mine', { p_month: month ? `${month}-01` : null }),
    goals: g => rpc(db, 'retention_goals_set', { p_d30: g.d30, p_m3: g.m3, p_rcb: g.rcb }),
  },
  // P1285: what's new on Admin › Agents › Our team (migration 410): which teams have each thing, from the real switches, and the last visit.
  whatsNew: { load: () => rpc(db, 'admin_whats_new', { p_tz: zone() }), seen: () => rpc(db, 'admin_whats_new_seen', { p_tz: zone() }) },
  cancelRequest: () => rpc(db, 'team_request_cancel'),
  requests: () => rpc(db, 'team_requests'),
  decide: (id, approve) => rpc(db, 'team_decide', { p_request: id, p_approve: approve }),
  stats: days => rpc(db, 'team_stats', { p_days: days }),
  live: () => rpc(db, 'team_live_calls'),
  invite: (channel, to) => invoke(db, 'send-agent-invite', { action: 'send', channel, to, team: true }),
  line: () => rpc(db, 'my_team_line'),
  missedTo: to => rpc(db, 'team_line_missed_set', { p_to: to }),
  textsRead: () => rpc(db, 'team_texts_read'),
  voicemail: callId => invoke(db, 'fulfillment-call', { action: 'team_voicemail', call_id: callId }),
  call: target => invoke(db, 'fulfillment-call', { action: 'team_call', ...(target.kind === 'client' ? { policy_id: target.id } : { lead_id: target.id }) }),
  coach: (callId, mode, callSid) => invoke(db, 'fulfillment-call', { action: 'team_coach', call_id: callId, mode, call_sid: callSid }),
  ensureNumber: agentId => invoke(db, 'team-numbers', { action: 'ensure', ...(agentId ? { agent_id: agentId } : {}) }),
  // P1159: the Team tab's one read, and the team's pending invites (resend = invite() again to the same email/phone).
  page: () => rpc(db, 'team_page'),
  invites: () => rpc(db, 'team_invites'),
  // P1183: the members' read-only view of their own team (any agent on a team; migration 339).
  myCalls: () => rpc(db, 'my_eterna_calls'), // P1237: an agent's own inbound calls, from Eterna
  memberPage: () => rpc(db, 'team_member_page'),
  // P1188: leaders delete a wrong WhatsApp win, and link a WhatsApp number to an agent by hand (null = unlink) (migration 342).
  winDelete: id => rpc(db, 'team_win_delete', { p_win: id }),
  waLink: (senderKey, agentId) => rpc(db, 'team_wa_link', { p_sender: senderKey, p_agent: agentId ?? null }),
  // P1188: the real name a leader sets once for a WhatsApp seller ('' = back to their WhatsApp name).
  waName: (senderKey, name) => rpc(db, 'team_wa_name', { p_sender: senderKey, p_name: name }),
  inviteCancel: id => rpc(db, 'team_invite_cancel', { p_invite: id }),
  // P1210: the Recruiting tab (applications from saintimperialgroup.com) and the WhatsApp team roster (migration 350).
  recruits: () => rpc(db, 'team_recruits'),
  // P1232: they already have an Ohvara account → an offer they accept in Billing, not an emailed invite (migration 365).
  recruitOffer: id => rpc(db, 'team_recruit_offer', { p_id: id }),
  // P1211: recruitment calls (migration 351): the leaders' calendar layer, Accept, Request to take it, Accept / Deny,
  // How did it go, and each leader's recruiting hours.
  recruitCalls: (from = null, to = null) => rpc(db, 'recruit_calls', { p_from: from, p_to: to }),
  recruitClaim: id => rpc(db, 'recruit_call_claim', { p_id: id }),
  recruitAsk: id => rpc(db, 'recruit_call_request', { p_id: id }),
  recruitAnswer: (requestId, accept) => rpc(db, 'recruit_call_answer', { p_request: requestId, p_accept: accept === true }),
  recruitOutcome: (id, outcome) => rpc(db, 'recruit_call_outcome', { p_id: id, p_outcome: outcome }),
  recruitHours: () => rpc(db, 'recruit_hours_mine'),
  recruitHoursSave: (week, tz) => rpc(db, 'recruit_hours_save', { p_week: week, p_tz: tz }),
  recruitUpdate: (id, { stage = null, note = null, assign = null, unassign = false } = {}) =>
    rpc(db, 'team_recruit_update', { p_id: id, p_stage: stage, p_note: note, p_assign: assign, p_unassign: unassign === true }),
  recruitInvite: id => invoke(db, 'send-agent-invite', { action: 'application', id, approve: true }),
  waRoster: () => rpc(db, 'team_wa_roster'),
  // P1223 — the Agent Tracker (the server lets in admins and our house team's leaders only; import is admins only)
  tracker: {
    load: async () => {
      const d = await rpc(db, 'team_tracker')
      return withOwn(withPaths({ ...withFixes(d), people: (withFixes(d)?.people || []).map(p => ({ ...p, states: p.states || null, log: (p.log || []).map(g => ({ ...g, text: g.kind === 'stage' || g.kind === 'invite' ? logWords({ ...g, note: g.text }) : g.text })).filter(g => g.text) })) }))
    },
    change: (id, c) => rpc(db, 'team_tracker_change', { p_id: id, p_change: Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'handler_name')) }),
    add: ({ name, phone, step }) => rpc(db, 'team_tracker_add', { p_name: name, p_phone: phone || null, p_step: step }),
    // P1244: "Same person?" on two rows. Yes joins them (migration 372), no is remembered.
    same: (id, other, yes) => rpc(db, 'team_people_same', { p_id: id, p_other: other, p_same: yes === true }),
    // P1225: a Team Leader's own sign-up link on the Saint Imperial site, and "cancel their call?" (migration 357)
    link: () => rpc(db, 'leader_link'),
    linkSet: ({ on = null, reset = false } = {}) => rpc(db, 'leader_link_set', { p_on: on, p_reset: reset === true }),
    linkCall: (id, cancel) => rpc(db, 'leader_link_call', { p_call: id, p_cancel: cancel === true }),
    rules: r => rpc(db, 'team_tracker_rules', { p_rules: r }),
    need: r => rpc(db, 'team_need_rules', { p: r }), // P1300: What new people need
    // P1245: agents update themselves (migration 390). Only where it's on: d.own.
    own: { nudge: id => rpc(db, 'team_own_nudge', { p_id: id }), confirm: (id, key) => rpc(db, 'team_own_confirm', { p_id: id, p_key: key }), rules: r => rpc(db, 'team_own_rules', { p: r }) },
    // P1246: the recruit portal (migration 378, recruit-path). Shown only where the team has it on.
    portal: portalApi(db),
    path: {
      rules: r => rpc(db, 'team_path_rules', { p: r }),
    },
    // P1237: Eterna updates (migration 382, eterna-door). Admins only; doorAsk is a leader's answer to "Is that one of yours?"
    doorAsk: (id, person) => rpc(db, 'door_ask_answer', { p_ask: id, p_person: person }),
    uplineAnswer: (key, leader) => rpc(db, 'upline_answer', { p_key: key, p_leader: leader }), // P1301: who a name under Upline in Eterna is. null = nobody here
    // P1289: everybody Eterna has (migration 416). One person's policies and numbers, Put on the list / Take off the list, and the line leaders read once
    eterna: { person: id => rpc(db, 'eterna_person', { p_id: id }), set: (id, what) => rpc(db, 'eterna_set', { p_id: id, p_what: what }), seen: () => rpc(db, 'eterna_line_seen') },
    door: {
      home: () => rpc(db, 'door_admin'),
      set: (team, on) => rpc(db, 'door_set', { p_team: team, p_on: on === true }),
      saving: (team, on) => rpc(db, 'save_set', { p_team: team, p_on: on === true }), // P1240
      retention: (team, on) => rpc(db, 'retention_set', { p_team: team, p_on: on === true }), // P1270
      keyNew: team => rpc(db, 'door_key_new', { p_team: team }),
      hook: (team, url, key) => rpc(db, 'door_hook_set', { p_team: team, p_url: url, p_key: key }),
      answer: (id, save) => rpc(db, 'door_run_answer', { p_run: id, p_save: save === true }),
      undo: id => rpc(db, 'door_run_undo', { p_run: id }),
      refresh: team => invoke(db, 'eterna-door', { action: 'refresh', team }),
    },
    // P1239: forms fill themselves (migration p1239_forms, forms-door). Leaders check and send; admins have the switch and the bot's key.
    forms: {
      do: (id, form, what, p = {}) => rpc(db, 'forms_do', { p_person: id, p_form: form, p_do: what, p }),
      pic: job => invoke(db, 'recruit-path', { action: 'form_pic', id: job }).then(d => d.url),
      wake: () => invoke(db, 'recruit-path', { action: 'forms_wake' }),
    },
    formsAdmin: {
      home: () => rpc(db, 'forms_admin'),
      set: (team, on) => rpc(db, 'forms_set', { p_team: team, p_on: on === true }),
      keyNew: team => rpc(db, 'forms_key_new', { p_team: team }),
      keyOff: team => rpc(db, 'forms_key_off', { p_team: team }),
      auto: (team, form, on) => rpc(db, 'forms_auto', { p_team: team, p_form: form, p_on: on === true }),
      hook: (team, url, key) => rpc(db, 'forms_hook_set', { p_team: team, p_url: url, p_key: key }),
    },
    // P1229: what Athena knows about the team's agency (migration 393). Admins, except mine and answer: a leader's own team.
    book: {
      home: () => rpc(db, 'handbook_admin'),
      set: (team, on) => rpc(db, 'handbook_set', { p_team: team, p_on: on === true }),
      save: (team, p) => rpc(db, 'handbook_section_save', { p_team: team, p }),
      drop: id => rpc(db, 'handbook_question_drop', { p_question: id }),
      answer: (id, save) => rpc(db, 'handbook_change_answer', { p_change: id, p_save: save === true }),
      undo: id => rpc(db, 'handbook_undo', { p_was: id }),
      grid: (id, yes) => rpc(db, 'pay_grid_answer', { p_run: id, p_yes: yes === true }), // the comp grid: more than a few rates changed at once
      gridUndo: id => rpc(db, 'pay_grid_undo', { p_run: id }),
      mine: () => rpc(db, 'handbook_for_leader'),
    },
    importSave: (kind, items) => rpc(db, 'team_tracker_import', { p_kind: kind, p_items: items.map(x => ({ id: x.id || null, name: x.row.name, patch: x.patch })) }),
  },
  // P1184: the team's permanent sign-up link (Team Leaders only; migration 340).
  joinLink: () => rpc(db, 'team_join_link'),
  joinLinkSet: on => rpc(db, 'team_join_link_set', { p_on: on === true }),
  joinLinkNew: () => rpc(db, 'team_join_link_new'),
  // P1187: make / remove a Team Leader (any leader of the team; never the owner; migration 342).
  leaderSet: (agentId, on) => rpc(db, 'team_leader_set', { p_agent: agentId, p_on: on === true }),
  // P1184: someone signed in opens a team link: confirm false = what to ask, true = join.
  linkJoin: (code, confirm) => rpc(db, 'team_link_join', { p_code: code, p_confirm: confirm === true }),
  // P1165: each agent's live status + the call they're on (team_live); Stop listening closes the log row.
  agentsLive: () => rpc(db, 'team_live'),
  listenStop: callId => rpc(db, 'team_listen_stop', { p_call: callId }),
  // P1165: the portal is open (Available on the Team page); the agent's "<name> is listening".
  ping: () => rpc(db, 'presence_ping'),
  listening: () => rpc(db, 'dialer_listening'),
  // admin
  admin: () => rpc(db, 'admin_teams'),
  // P1155: join requests to our team; an admin can approve or decline them too.
  adminRequests: () => rpc(db, 'admin_team_requests'),
  adminDecide: (id, approve) => rpc(db, 'admin_team_decide', { p_request: id, p_approve: approve }),
  // P1164: applications from the Saint Imperial page (no account yet). Admins only (P1165).
  // Approve = the normal team invite by email, from the Team Leader, name and phone filled in on /join.
  applications: () => rpc(db, 'team_applications_open'),
  answerApplication: (id, approve) => invoke(db, 'send-agent-invite', { action: 'application', id, approve: approve === true }),
  setLeader: (userId, on, name) => rpc(db, 'admin_team_leader_set', { p_user: userId, p_on: on, p_name: name || null }),
  setMember: (agentId, teamId) => rpc(db, 'admin_team_member_set', { p_agent: agentId, p_team: teamId }),
  saveSettings: s => rpc(db, 'admin_team_settings_save', { p: s }),
  register: numberId => invoke(db, 'team-numbers', { action: 'register', number_id: numberId }),
  trust: () => invoke(db, 'team-numbers', { action: 'status' }),
})

// P1155: our main team out of my_team().teams (oldest first): the one named Saint Imperial, else the oldest. Same rule as
// agent_team_ours() on the server and adminshell/split1145.js.
export const ourTeam = (teams = []) => (teams || []).find(x => String(x.name || '').trim().toLowerCase() === 'saint imperial') || (teams || [])[0] || null

// ── Words and numbers ──────────────────────────────────────────────────────────────────────────────────────────
export const dollars = c => (c == null ? null : Number(c) / 100)
export const money = (c, cents = false) => {
  const v = dollars(c)
  return v == null ? '' : `$${v.toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}`
}
// Per-minute costs are fractions of a cent: show them to the tenth of a cent.
export const perMin = v => `$${Number(v || 0).toFixed(4).replace(/0+$/, '').replace(/\.$/, '.00')}`

export function shownPhone(e) {
  const d = String(e || '').replace(/\D/g, '').slice(-10)
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : ''
}
export const telLink = e => `tel:${String(e || '').replace(/[^\d+]/g, '')}`

export function rate(n) {
  if (n == null || Number.isNaN(Number(n))) return '—'
  return `${Math.round(Number(n) * 100)}%`
}

export function ago(at, now = Date.now()) {
  if (!at) return 'Never'
  const m = Math.max(0, Math.round((now - Date.parse(at)) / 60000))
  if (m < 2) return 'Just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'Yesterday' : `${d} days ago`
}

export function since(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - Date.parse(at)) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Team prices next to public ones (my_team().prices against the public book). Cap null = no client cap.
export function priceRows(team, pub) {
  if (!team) return []
  const cap = team.servicing_cap_clients
  return [
    { key: 'dialer', label: 'Dialer + Text campaign', team: `${money(team.dialer_cents ?? 10900)} a week`, pub: `${money(pub.dialer_cents ?? 14900)} a week` },
    { key: 'fresh', label: 'Fresh leads', team: `${money(team.leads_monthly_cents)} a month`, pub: `${money(pub.leads_monthly_cents)} a month` },
    { key: 'setup', label: 'Setup', team: team.setup_fee_cents ? money(team.setup_fee_cents) : 'Waived', pub: money(pub.setup_fee_cents) },
    { key: 'serv', label: 'Servicing', team: `${money(team.servicing_cents)} a month${cap ? ` up to ${cap} clients` : ', no client cap'}`, pub: `${money(pub.servicing_cents)} up to 100 clients` },
  ]
}

// The leader's coaching modes.
export const COACH = [
  { key: 'listen', label: 'Listen', sub: 'Nobody hears you' },
  { key: 'whisper', label: 'Whisper', sub: 'Only your agent hears you' },
  { key: 'join', label: 'Join', sub: 'Both hear you' },
]

export const CALL_STATUS = { calling_client: 'Ringing', ringing_agent: 'Ringing agent', live: 'Live' }

// Team call-through: what the sheet says while the agent's phone dials their own Kinward number.
export const TEAM_STEPS = {
  dial_wait: { title: 'Dialing your Kinward line', sub: 'Your phone app opens. Press call, and we connect {first} from your number.' },
  calling_client: { title: 'Ringing {first}', sub: 'From your Kinward number. Stay on your phone.' },
  live: { title: 'On the call with {first}', sub: 'Talk on your phone. Hang up there when you’re done.' },
}
const firstOf = name => String(name || '').trim().split(/\s+/)[0] || 'them'
export const teamStep = (status, name) => {
  const s = TEAM_STEPS[status] || TEAM_STEPS.dial_wait
  return { title: s.title.replaceAll('{first}', firstOf(name)), sub: s.sub.replaceAll('{first}', firstOf(name)) }
}

// Phones and tablets open the dialer; a desktop shows the number to dial instead.
export function canDial(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent || '')
  return /iPhone|iPad|iPod|Android|Mobile/i.test(ua) || (nav?.maxTouchPoints > 1 && /Macintosh/.test(ua))
}

// Registration layers for the admin page, in order, with plain words.
export const REG_LAYERS = [['profile', 'Business profile'], ['shaken', 'SHAKEN/STIR'], ['voice_integrity', 'Voice Integrity'], ['cnam', 'CNAM'], ['branded', 'Branded Calling']]
export const regTone = s => (s === 'done' ? 'green' : String(s || '').startsWith('error') ? 'red' : 'warn')
export const regWord = s => (s === 'done' ? 'Done' : String(s || '').startsWith('error') ? 'Error' : 'Waiting')

// Answer rate of a team number (calls the agent placed that connected).
export const answerRate = m => (m?.calls_30d ? m.answered_30d / m.calls_30d : null)

// ── P1159: the Team tab ────────────────────────────────────────────────────────────────────────────────────────
// Shown only to the Team Leader of our own team (kind 'house') or the owner of an agency that's on (kind 'agency';
// my_team().leader is only true while it's on). Everyone else, sub-team leaders included, never sees it.
export const showsTeamTab = t => !!t?.leader && (t?.team?.kind === 'house' || t?.team?.kind === 'agency')

// Dollars with no cents for AP ("$12,400").
export const ap = v => `$${Math.round(Number(v) || 0).toLocaleString('en-US')}`
// Dialer minutes as hours ("3.5 h", "0 h").
export const hrs = min => { const h = (Number(min) || 0) / 60; return `${h >= 10 || Number.isInteger(h) ? Math.round(h) : h.toFixed(1)} h` }

// The header's month totals out of team_page().agents.
// P1169: the Team page's time filter. Header stats, the Agents table and the leaderboard all read one period; live
// status stays live. AP is what agents entered when they marked a sale Sold (a sale without AP counts $0).
export const PERIODS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time']]
export const periodOf = k => (PERIODS.some(([p]) => p === k) ? k : 'month')
export const periodWord = k => ({ today: 'today', week: 'this week', month: 'this month', all: 'all time' }[periodOf(k)])
const num = v => Number(v) || 0
export function teamTotals(agents = [], period = 'month') {
  const k = periodOf(period)
  return (agents || []).reduce((t, a) => ({
    appointments: t.appointments + num(a[k]?.appointments),
    sales: t.sales + num(a[k]?.sales),
    ap: t.ap + num(a[k]?.ap),
    noAp: t.noAp + num(a[k]?.no_ap),
  }), { appointments: 0, sales: 0, ap: 0, noAp: 0 })
}

// The leaderboard: everyone ranked by AP in the period (ties: more sales, then name). Rank 1 first.
export function leaderboard(agents = [], period = 'month') {
  const k = periodOf(period)
  return (agents || []).slice()
    .sort((a, b) => num(b[k]?.ap) - num(a[k]?.ap) || num(b[k]?.sales) - num(a[k]?.sales) || String(a.name).localeCompare(String(b.name)))
    .map((a, i) => ({ ...a, rank: i + 1, ap: num(a[k]?.ap), sales: num(a[k]?.sales) }))
}
// P1169: the podium: 2nd on the left, 1st in the middle (tallest), 3rd on the right; 4th and below as a list.
export function podium(board = []) {
  const [first, second, third, ...rest] = board || []
  return { stand: [second, first, third].filter(Boolean), rest }
}
// What turning on "pay for X" costs before the owner confirms: the unit price times the agents it covers now (agents
// on the team, not the owner; Fresh leads monthly and Servicing only for agents who have them). Mirrors bill_lines (320).
export function sponsorCost(product, prices, roster = [], agentId = null) {
  const unit = { dialer: prices?.dialer_cents, leads_monthly: prices?.leads_monthly_cents, servicing: prices?.servicing_cents, leads_setup: prices?.setup_fee_cents }[product]
  const needs = product === 'leads_monthly' ? 'leads' : product === 'servicing' ? 'servicing' : null
  const covered = (roster || []).filter(r => !r.owner && (!agentId || r.agent_id === agentId) && (!needs || r.has?.[needs]))
  const per = product === 'dialer' ? 'a week' : product === 'leads_setup' ? 'once' : product === 'leads_spend' ? null : 'a month'
  return { unit: unit ?? null, count: covered.length, total: unit == null ? null : unit * covered.length, per }
}

// P1164: one line about an applicant: "TX · Licensed · 1–2 years in insurance".
const YEARS_WORD = { new: 'Brand new', lt1: 'Under 1 year in insurance', '1-2': '1–2 years in insurance', '3-5': '3–5 years in insurance', '6-10': '6–10 years in insurance', '10+': '10+ years in insurance' }
export const applicantLine = a => [a?.state, a?.licensed ? 'Licensed' : 'Not licensed yet', YEARS_WORD[a?.years]].filter(Boolean).join(' · ')

// ── P1165: the Team page's Agents tab ─────────────────────────────────────────────────────────────────────────────
// Live status from team_live (migration 328): call · dialing · available · offline.
export const LIVE = {
  call: { word: 'On a call', tone: 'green' },
  dialing: { word: 'Dialing', tone: 'violet' },
  available: { word: 'Available', tone: 'blue' },
  offline: { word: 'Offline', tone: 'mute' },
}
export const liveOf = s => LIVE[s] || LIVE.offline
// team_page rows + team_live rows, by agent. Agents on a call first, then dialing, available, offline; by name inside.
const RANK = { call: 0, dialing: 1, available: 2, offline: 3 }
export function withLive(agents = [], live = []) {
  const by = new Map((live || []).map(l => [l.agent_id, l]))
  return (agents || []).map(a => {
    const l = by.get(a.agent_id)
    return { ...a, status: l?.status || 'offline', call: l?.call || null, calls_today: l?.calls_today ?? 0 }
  }).sort((x, y) => (RANK[x.status] ?? 9) - (RANK[y.status] ?? 9) || String(x.name).localeCompare(String(y.name)))
}
// "On a call with Mary · 2:14" (since = when the call connected; now in ms).
export const clock = secs => { const s = Math.max(0, Math.floor(Number(secs) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
export const onCallLine = (call, now = Date.now()) =>
  (call ? `On a call with ${call.client || 'a lead'} · ${clock((now - Date.parse(call.since)) / 1000)}` : '')
// The Team page's tabs and where old links land: ?tab=board|billing|pays → that tab; invite → the Invite drawer;
// live → Team settings; tracker (one list since P1244), requests (retired) and anything else → Agents.
export const TEAM_TABS = [['agents', 'Agents'], ['board', 'Leaderboard'], ['retention', 'Retention'], ['recruit', 'Recruiting'], ['pays', 'What the team pays for']]
// P1187: what the team pays for is the owner's (his card); co-leaders get Agents and Leaderboard only.
// P1210: Recruiting (applications from saintimperialgroup.com) is for every leader of our house team, not agencies.
// P1270: Retention only where it's on for the team.
export const teamTabsFor = (owner, house = false, retention = false) => TEAM_TABS.filter(([k]) => (k !== 'pays' || owner) && (k !== 'recruit' || house) && (k !== 'retention' || retention))
// P1187: a team can have several Team Leaders. The owner (who owns / pays for the team) is always one; a server from
// before migration 342 sends no owner flags, so the page's leader is the owner there.
export const isOwnerView = d => d?.owner !== false
export const isOwnerRow = a => (a?.owner ?? a?.leader) === true
// What a leader can do to someone in the roster: nothing to the owner or to yourself; a co-leader can lose the role or
// be removed; anyone else can be made a Team Leader or removed.
export function leaderActions(a) {
  if (!a || a.you || isOwnerRow(a)) return { make: false, unmake: false, remove: false }
  return { make: !a.leader, unmake: !!a.leader, remove: true }
}
// The tag next to a leader's name: an agency's owner is its Owner, every other leader a Team Leader.
export const leaderWord = (a, house) => (!a?.leader ? null : isOwnerRow(a) && !house ? 'Owner' : 'Team Leader')
export function teamTabFor(q) {
  if (q === 'board' || q === 'leaderboard') return { tab: 'board' }
  if (q === 'billing' || q === 'pays') return { tab: 'pays' }
  if (q === 'retention') return { tab: 'retention' }
  if (q === 'recruiting' || q === 'recruit' || q === 'applications' || q === 'ours') return { tab: 'recruit' } // ours: an admin's bell about an application or a recruit call (P1285)
  if (q === 'invite') return { tab: 'agents', open: 'invite' }
  if (q === 'live' || q === 'settings') return { tab: 'agents', open: 'settings' }
  return { tab: 'agents' }
}
// "Lee is listening" / "Lee and Sam are listening".
export const listeningWords = names => {
  const n = (names || []).filter(Boolean)
  if (!n.length) return ''
  return `${n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`} ${n.length === 1 ? 'is' : 'are'} listening`
}
// P1165: texts and voicemails clients left on an agent's line (my_team_line), as Messages conversations: one per
// caller, newest first. No "Kinward number" anywhere on the page.
export function lineThreads(line) {
  if (!line) return []
  const by = new Map()
  const add = (from, name, m) => {
    const k = String(from || 'unknown')
    const t = by.get(k) || { id: `line:${k}`, line: true, phone: from || null, name: '', messages: [], unread: 0, last: 0 }
    if (!t.name && name) t.name = name
    t.messages.push(m)
    t.last = Math.max(t.last, Date.parse(m.iso) || 0)
    by.set(k, t)
  }
  for (const x of line.texts || []) {
    add(x.from, x.name, { id: `t${x.id}`, from: 'them', text: x.body || '', iso: x.at, unread: !x.read })
  }
  for (const v of line.voicemails || []) {
    add(v.from, v.name, { id: `v${v.call_id}`, from: 'them', vm: v.call_id, secs: v.secs || null, text: `Voicemail${v.secs ? `, ${v.secs} s` : ''}`, iso: v.at })
  }
  return [...by.values()].map(t => {
    const messages = t.messages.sort((a, b) => Date.parse(a.iso) - Date.parse(b.iso))
      .map(m => ({ ...m, at: new Date(m.iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }))
    return { ...t, name: t.name || shownPhone(t.phone) || 'Client', messages, unread: messages.filter(m => m.unread).length }
  }).sort((a, b) => b.last - a.last)
}
