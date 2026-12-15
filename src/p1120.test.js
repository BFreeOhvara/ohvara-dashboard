// P1120 — the Team tier, portal side: team prices next to public ones, costs, the call-through words, the API bodies,
// and that the pieces are wired (route, menus, Billing, Settings, Messages, admin page, sign-up code).
// Run: node --test src/p1120.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { teamApi, priceRows, money, perMin, teamStep, canDial, regTone, regWord, answerRate, rate, ago } from './lib/team1120.js'
import { pricesOf, BOOK, TEAM_PRICES } from './lib/priceBook.js'
import { SHELL_ROUTES, isShellPath } from './template/paths.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const TEAM = { delivered_cents: 1000, leads_monthly_cents: 49900, setup_fee_cents: 0, servicing_cents: 39900, servicing_cap_clients: null }
const PUB = { delivered_cents: 1500, leads_monthly_cents: 69900, setup_fee_cents: 29900, servicing_cents: 49900 }

test('team prices sit next to the public ones: $10 / $499 / setup waived / $399 with no cap', () => {
  const r = Object.fromEntries(priceRows(TEAM, PUB).map(x => [x.key, x]))
  assert.equal(r.own, undefined, 'P1157: no per-appointment price')
  assert.equal(r.dialer.team, '$109 a week')
  assert.equal(r.fresh.team, '$499 a month')
  assert.equal(r.fresh.pub, '$699 a month')
  assert.equal(r.setup.team, 'Waived')
  assert.equal(r.setup.pub, '$299')
  assert.equal(r.serv.team, '$399 a month, no client cap')
  assert.equal(priceRows({ ...TEAM, servicing_cap_clients: 150 }, PUB).find(x => x.key === 'serv').team, '$399 a month up to 150 clients')
})

test('a team book is flagged; the public one is not', () => {
  assert.equal(pricesOf(BOOK).team, false)
  const team = pricesOf({ ...BOOK, team: true, tiers: [{ ...BOOK.tiers[0], monthly_cents: 49900 }], setup: { ...BOOK.setup, fee_cents: 0 } })
  assert.equal(team.team, true)
  assert.equal(team.tiers[0].monthly, 499)
  assert.equal(team.setupFee, 0)
})

test('costs: per-minute to the tenth of a cent, money in dollars', () => {
  assert.equal(perMin(0.0261), '$0.0261')
  assert.equal(perMin(0.0103), '$0.0103')
  assert.equal(money(115, true), '$1.15')
  assert.equal(money(49900), '$499')
})

test('call-through words follow the call row', () => {
  assert.match(teamStep('dial_wait', 'Carl Client').sub, /Press call, and we connect Carl/)
  assert.equal(teamStep('calling_client', 'Carl Client').title, 'Ringing Carl')
  assert.equal(teamStep('live', 'Carl Client').title, 'On the call with Carl')
})

test('phones open the dialer; desktops show the number', () => {
  assert.equal(canDial({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)' }), true)
  assert.equal(canDial({ userAgent: 'Mozilla/5.0 (Linux; Android 15) Mobile' }), true)
  assert.equal(canDial({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 }), false)
})

test('the API sends what the server expects (team invite, team call, coaching, missed calls)', async () => {
  const sent = []
  const db = {
    rpc: async (fn, args) => { sent.push(['rpc', fn, args]); return { data: { ok: true }, error: null } },
    functions: { invoke: async (fn, { body }) => { sent.push(['fn', fn, body]); return { data: { ok: true }, error: null } } },
  }
  const api = teamApi(db)
  await api.invite('sms', '+15125550199')
  await api.call({ kind: 'lead', id: 'L1' })
  await api.call({ kind: 'client', id: 'P1' })
  await api.coach('C1', 'whisper', 'CA1')
  await api.missedTo('servicing')
  await api.decide('R1', true)
  assert.deepEqual(sent[0], ['fn', 'send-agent-invite', { action: 'send', channel: 'sms', to: '+15125550199', team: true }])
  assert.deepEqual(sent[1], ['fn', 'fulfillment-call', { action: 'team_call', lead_id: 'L1' }])
  assert.deepEqual(sent[2], ['fn', 'fulfillment-call', { action: 'team_call', policy_id: 'P1' }])
  assert.deepEqual(sent[3], ['fn', 'fulfillment-call', { action: 'team_coach', call_id: 'C1', mode: 'whisper', call_sid: 'CA1' }])
  assert.deepEqual(sent[4], ['rpc', 'team_line_missed_set', { p_to: 'servicing' }])
  assert.deepEqual(sent[5], ['rpc', 'team_decide', { p_request: 'R1', p_approve: true }])
})

test('a refusal keeps the server\'s words and code (so Call falls back for a non-team agent)', async () => {
  const db = { functions: { invoke: async () => ({ data: null, error: { message: 'x', context: { json: async () => ({ error: 'Not on a team.', code: 'not_team' }) } } }) } }
  await assert.rejects(teamApi(db).call({ kind: 'lead', id: 'L' }), e => e.code === 'not_team' && e.message === 'Not on a team.')
})

test('admin words: registration, answer rate, last active', () => {
  assert.equal(regTone('done'), 'green')
  assert.equal(regTone('error 20001'), 'red')
  assert.equal(regWord(undefined), 'Waiting')
  assert.equal(rate(answerRate({ calls_30d: 8, answered_30d: 6 })), '75%')
  assert.equal(rate(answerRate({ calls_30d: 0 })), '—')
  assert.equal(ago(null), 'Never')
  assert.equal(ago(new Date(Date.now() - 3 * 3600e3).toISOString()), '3 h ago')
})

test('wired: the Team page route, the leader menus, Billing, Settings, Messages, admin, the invite code', () => {
  assert.equal(SHELL_ROUTES.team, '/agent/team')
  assert.ok(isShellPath('/agent/team'))
  assert.match(read('./template/AgentShell.jsx'), /team: TeamPage/)
  // P1159: Team is a top tab now (TemplateFrame TABS), shown by useTeamTab; phone More/Account rows too.
  assert.match(read('./template/TemplateFrame.jsx'), /key: 'team', label: 'Team'/)
  assert.match(read('./template/m/MMore.jsx'), /teamTab\.visible && <MoreRow to=\{paths\.team\(\)\}/)
  assert.match(read('./template/screens/Billing.jsx'), /<TeamCard \/>/)
  assert.match(read('./template/screens/Settings.jsx'), /<KinwardLineCard \/>/)
  // P1165: no "Kinward number" box on Messages; the line's texts and voicemails are conversations in the list.
  assert.doesNotMatch(read('./template/screens/Messages.jsx'), /KinwardInbox|Kinward number/)
  assert.match(read('./template/screens/Messages.jsx'), /lineThreads\(line\)/)
  assert.match(read('./adminshell/routes.jsx'), /teams: toTab\('agents', 'teams'\)/) // P1129: a tab of Agents
  assert.match(read('./adminshell/screens/Agents.jsx'), /<AgentTeams \/>/)
  // P1162: the texted join code is retired; a text invite's phone comes filled in and locked instead.
  assert.doesNotMatch(read('./pages/Join.jsx'), /action: 'code', token/)
  assert.match(read('./pages/Join.jsx'), /locked={!!invite\.phone}/)
  // The leader gets no notification for live calls: the list is pulled, never pushed.
  assert.doesNotMatch(read('../supabase/migrations/298_p1120_team_tier.sql'), /notify\([^;]*team_call/)
  // Notifications land on real shell pages.
  const sql = read('../supabase/migrations/298_p1120_team_tier.sql')
  for (const link of sql.matchAll(/'(\/[a-z][a-z/?=_-]*)'/g)) {
    if (/^\/(agent|messages|settings)/.test(link[1])) assert.ok(isShellPath(link[1].split('?')[0]), link[1])
  }
})

test('the site team prices match what migration 298 seeds', () => {
  assert.deepEqual([TEAM_PRICES.setup_fee_cents, TEAM_PRICES.servicing_cents, TEAM_PRICES.leads_monthly_cents], [0, 39900, 49900], 'every team price is present (the site reads them)')
  const sql = read('../supabase/migrations/298_p1120_team_tier.sql')
  const sql320 = read('../supabase/migrations/320_p1157_weekly_one_bill.sql')   // P1157: our team's Servicing is flat
  for (const [k, v] of Object.entries(TEAM_PRICES)) {
    if (v == null) continue
    const later = sql320.match(new RegExp(`agent_team_settings alter column ${k} set default (\\d+)`))
    if (later) { assert.equal(Number(later[1]), v, k); continue }
    assert.match(sql, new RegExp(k + String.raw`\s+int not null default ` + v + String.raw`\b`), k)
  }
})
