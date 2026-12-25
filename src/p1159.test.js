// P1159 — the Team tab: who sees it, the header totals, the leaderboard, the cost before paying for something, and
// the wiring (top nav, phone, Billing keeps only money lines). Database checks: supabase/tests/p1159_team_page.sql.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { showsTeamTab, teamTotals, leaderboard, sponsorCost, ap, hrs } from './lib/team1120.js'
import { tabOf, titleOf } from './template/paths.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8').replaceAll('\r\n', '\n') // P1255: a Windows checkout's line ends

test('who sees the Team tab: our Team Leader or an agency owner, nobody else', () => {
  assert.equal(showsTeamTab({ leader: true, team: { kind: 'house' } }), true)
  assert.equal(showsTeamTab({ leader: true, team: { kind: 'agency' } }), true)
  assert.equal(showsTeamTab({ leader: false, team: { kind: 'house' } }), false, 'an agent on our team')
  assert.equal(showsTeamTab({ leader: false, team: { kind: 'agency' } }), false, 'an agent on an agency')
  assert.equal(showsTeamTab({ leader: true, team: { kind: 'team' } }), false, 'a sub-team leader')
  assert.equal(showsTeamTab({ leader: false, team: null }), false, 'a solo agent')
  assert.equal(showsTeamTab(null), false, 'a VA (no my_team)')
})

test('header totals and leaderboard by AP this month', () => {
  const agents = [
    { agent_id: 'a', name: 'Ana', month: { appointments: 5, sales: 2, ap: 4000 } },
    { agent_id: 'b', name: 'Ben', month: { appointments: 3, sales: 3, ap: 9000 } },
    { agent_id: 'c', name: 'Cy', month: { appointments: 0, sales: 0, ap: 0 } },
    { agent_id: 'd', name: 'Di', month: { appointments: 1, sales: 1, ap: 4000 } },
  ]
  assert.deepEqual(teamTotals(agents), { appointments: 9, sales: 6, ap: 17000, noAp: 0 })
  assert.deepEqual(leaderboard(agents).map(a => [a.rank, a.name]), [[1, 'Ben'], [2, 'Ana'], [3, 'Di'], [4, 'Cy']])
  assert.equal(ap(12400.5), '$12,401')
  assert.equal(hrs(0), '0 h')
  assert.equal(hrs(90), '1.5 h')
  assert.equal(hrs(600), '10 h')
})

test('the cost before paying: unit × agents it covers (not the owner; leads/servicing only if they have it)', () => {
  const roster = [
    { agent_id: 'own', owner: true, has: { leads: true, servicing: true } },
    { agent_id: 'a', has: { leads: true, servicing: false } },
    { agent_id: 'b', has: { leads: false, servicing: true } },
    { agent_id: 'c', has: { leads: true, servicing: true } },
  ]
  const prices = { dialer_cents: 10900, leads_monthly_cents: 49900, servicing_cents: 39900, setup_fee_cents: 0 }
  assert.deepEqual(sponsorCost('dialer', prices, roster), { unit: 10900, count: 3, total: 32700, per: 'a week' })
  assert.deepEqual(sponsorCost('leads_monthly', prices, roster), { unit: 49900, count: 2, total: 99800, per: 'a month' })
  assert.deepEqual(sponsorCost('servicing', prices, roster, 'b'), { unit: 39900, count: 1, total: 39900, per: 'a month' })
  assert.equal(sponsorCost('leads_spend', prices, roster).total, null)
})

test('Team is a top tab, lit on its page', () => {
  assert.equal(tabOf('/agent/team'), 'team')
  assert.equal(tabOf('/team'), 'team')
  assert.equal(titleOf('/agent/team'), 'Team')
})

test('wiring: top nav, phone, routes, Billing money lines, sections, cost confirm, no names', () => {
  const frame = read('./template/TemplateFrame.jsx')
  // P1165: Team sits between Clients and Calendar.
  assert.match(frame, /\{ to: paths\.clients, key: 'clients'.*\n.*\n\s*\{ to: paths\.team, key: 'team', label: 'Team'.*\n\s*\{ to: paths\.calendar, key: 'calendar'/)
  assert.match(frame, /t\.key === 'team' && teamTab\.visible/) // P1183: members too
  assert.doesNotMatch(frame, /links\.unshift\(\[paths\.team/) // no second Team row in the account menu
  assert.match(read('./template/AgentShell.jsx'), /import TeamPage from '\.\/Team1159'/)
  assert.match(read('./template/TemplateApp.jsx'), /import TeamPage from '\.\/Team1159'/)
  assert.match(read('./template/m/appModel.js'), /'submit', 'team', 'pay'\]/)
  assert.match(read('./template/m/MobileFrame.jsx'), /<SubPage big title="Team" line=\{tab\.show/)
  assert.match(read('./template/m/AAccount.jsx'), /teamTab\.visible && <Row onClick=\{\(\) => app\.open\(paths\.team\(\)\)\}/)
  const billing = read('./template/screens/Billing.jsx')
  assert.match(billing, /teamTab\.show\s*\n\s*\? <TeamMoneyLines \/>/)
  const page = read('./template/Team1159.jsx') + read('./template/Agents1244.jsx') + read('./template/Person1244.jsx') // P1244: the Agents list and a person's page
  // P1165: tabs (Agents, Leaderboard, What the team pays for), Invite drawer, Team settings drawer; no join requests.
  for (const k of ['agents', 'board', 'pays']) assert.match(page, new RegExp(`data-tab="${k}"`))
  for (const k of ['data-invite-drawer', 'data-settings-drawer']) assert.match(page, new RegExp(k))
  assert.doesNotMatch(page, /<Requests|<Applications|tm-requests/)
  // P1255: P1244 rebuilt the drawer as a person's page. Its top line says their step and when they were last active; the old
  // "Active · Nothing on yet" (have they bought a product) went with the drawer.
  assert.match(page, /last active \$\{a\.last_active \? ago\(a\.last_active\)/)
  assert.match(page, /data-confirm-remove/)
  const ag = read('./template/Agency1131.jsx')
  assert.match(ag, /v \? setAsk\(\{ product: p\.key, agent: null \}\)/) // turning one on asks first, with the cost
  assert.match(ag, /function PayConfirm/)
  for (const f of ['./template/Team1159.jsx', './template/useTeamPage.js', './template/Agency1131.jsx']) assert.doesNotMatch(read(f).replace(/^\s*\/\/.*$/gm, ''), /Brayden|Jordan(?!', 'Ellis')/) // on screen: comments don't count, nor the made-up recruit Jordan Ellis
})
