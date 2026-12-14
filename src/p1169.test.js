// P1169 — AP on every sale, the Team page's time filter + podium, one avatar colour per person, and the wiring
// (Sold asks for AP, native selects gone, Import leads "+", Add servicing price, Agency fee words, Settings role).
// Database checks: supabase/tests/p1169_sale_ap.sql.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apOf, apWords, saleOf, blankSale } from './template/saleAp1169.js'
import { teamTotals, leaderboard, podium, trendFor, sparkPoints, periodOf } from './lib/team1120.js'
import { avatarHue, rememberPerson, forgetPeople } from './template/avatarHue.js'
import { servicingPrice, tierOf, roleWord } from './template/tierWords1169.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')

test('apOf reads dollars and refuses non-amounts', () => {
  assert.equal(apOf('$1,800'), 1800)
  assert.equal(apOf('1800.456'), 1800.46)
  assert.equal(apOf('2.4k'), 2400)
  for (const bad of ['', '0', '-5', 'abc', '20000000', null]) assert.equal(apOf(bad), null)
  assert.equal(apWords(1800.5), '$1,801')
  assert.deepEqual(saleOf({ ap: '1,200', carrier: '', product: 'IUL' }), { ap: 1200, carrier: null, product: 'IUL' })
  assert.equal(saleOf(blankSale()), null)
  assert.deepEqual(blankSale({ ap: 900, carrier: 'Aflac' }), { ap: '900', carrier: 'Aflac', product: '' })
})

const agents = [
  { agent_id: 'a', name: 'Ana', today: { ap: 0, sales: 0 }, week: { ap: 500, sales: 1, appointments: 2 }, month: { ap: 3000, sales: 2, appointments: 5, no_ap: 1 }, all: { ap: 9000, sales: 6 } },
  { agent_id: 'b', name: 'Ben', today: { ap: 900, sales: 1 }, week: { ap: 900, sales: 1, appointments: 1 }, month: { ap: 3000, sales: 3, appointments: 4 }, all: { ap: 3000, sales: 3 } },
  { agent_id: 'c', name: 'Cy', month: { ap: 100, sales: 1 } },
  { agent_id: 'd', name: 'Di', month: { ap: 4000, sales: 1 } },
  { agent_id: 'e', name: 'Ed', month: { ap: 0, sales: 0 } },
]

test('the time filter picks the period everywhere', () => {
  assert.deepEqual(teamTotals(agents, 'week'), { appointments: 3, sales: 2, ap: 1400, noAp: 0 })
  assert.equal(teamTotals(agents, 'month').noAp, 1)
  assert.equal(leaderboard(agents, 'today')[0].name, 'Ben')
  assert.equal(leaderboard(agents, 'all')[0].name, 'Ana')
  assert.equal(periodOf('nope'), 'month')
})

test('podium: 2nd left, 1st middle, 3rd right, the rest below; ties go to more sales', () => {
  const b = leaderboard(agents, 'month')
  assert.deepEqual(b.map(a => a.name), ['Di', 'Ben', 'Ana', 'Cy', 'Ed'])  // Ben and Ana tie on $3,000: Ben has 3 sales
  const p = podium(b)
  assert.deepEqual(p.stand.map(a => a.rank), [2, 1, 3])
  assert.deepEqual(p.rest.map(a => a.rank), [4, 5])
  assert.deepEqual(podium(b.slice(0, 1)).stand.map(a => a.rank), [1])
  assert.deepEqual(podium(b.slice(0, 2)).stand.map(a => a.rank), [2, 1])
})

test('the sparkline: 7 days, 30 days or 12 months', () => {
  const trend = { days: Array.from({ length: 30 }, (_, i) => i), months: Array(12).fill(5) }
  assert.equal(trendFor(trend, 'today').length, 7)
  assert.equal(trendFor(trend, 'week').length, 7)
  assert.equal(trendFor(trend, 'month').length, 30)
  assert.equal(trendFor(trend, 'all').length, 12)
  assert.equal(sparkPoints([]).split(' ').length, 2)
  assert.equal(sparkPoints([1, 2, 3]).split(' ').length, 3)
})

test('one avatar colour per person: the saved colour wins, by id and by name', () => {
  forgetPeople()
  rememberPerson('u-nate', 'Nate Hester', 'blue')
  assert.equal(avatarHue('Nate Hester'), 'sky')
  assert.equal(avatarHue('nate hester'), 'sky')
  assert.equal(avatarHue('Anything', 'u-nate'), 'sky')
  rememberPerson('u-ana', 'Ana Ruiz', 'green')
  assert.equal(avatarHue('Ana Ruiz'), 'sage')
  rememberPerson('u-cy', 'Cy', 'red'); rememberPerson('u-di', 'Di', 'yellow')
  assert.deepEqual([avatarHue('Cy'), avatarHue('Di')], ['apricot', 'butter'])
  forgetPeople()
})

test('wiring', () => {
  const outcome = read('./template/LeadOutcome.jsx')
  assert.match(outcome, /SaleFields/, 'the Sold sheet asks for AP')
  assert.match(read('./template/m/AppKit.jsx'), /if \(k === 'sold'\) \{ app\.soldFor\(lead\); return true \}/, 'phone: Sold asks AP first')
  const real = read('./hooks/agentRealData.js')
  assert.match(real, /lead_mark_sold/); assert.match(real, /lead_sale_set/); assert.match(real, /policy_sale_set/); assert.match(real, /my_sales/)
  assert.match(read('./template/screens/Submit.jsx'), /Annual premium \(AP\)/)
  assert.match(read('./template/Team1159.jsx'), /t69-podium/)
  assert.match(read('./template/screens/Leads.jsx'), /<Plus size=\{15\} aria-hidden="true" \/>Import leads/)
  assert.match(read('./template/Products955.jsx'), /Add servicing · /)
  assert.match(read('./template/billing1148.js'), /label: 'Agency fee'/)
  assert.match(read('./template/Agency1131.jsx'), /No team fee/)
  assert.match(read('./template/screens/Settings.jsx'), /useRoleWord/)
  assert.match(read('./template/TemplateFrame.jsx'), /fx-av av-\$\{avatarHue/)
  for (const f of ['./template/Reactivate.jsx', './adminshell/NoticeDrawer1027.jsx', './components/fulfillment/PortalPhone.jsx', './components/fulfillment/VaDesk.jsx', './template/ful/Playbook932.jsx', './template/m/va/VSlots.jsx', './pages/admin/Carriers.jsx']) {
    assert.doesNotMatch(read(f), /<select[\s>]/, `${f}: no native select`)
  }
})

test('Add servicing price and the role word, per tier', () => {
  assert.deepEqual(servicingPrice('public'), { main: '$499/mo', extra: '+ $299 per extra 100 clients' })
  assert.deepEqual(servicingPrice('agency'), { main: '$429/mo', extra: '+ $249 per extra 100 clients' })
  assert.deepEqual(servicingPrice('house'), { main: '$399/mo', extra: 'Flat, any number of clients' })
  assert.equal(tierOf({ team: { kind: 'house' }, leader: true }), 'house')
  assert.equal(tierOf({ team: { kind: 'agency' } }), 'agency')
  assert.equal(tierOf({ own_agency: true }), 'agency')
  assert.equal(tierOf(null), 'public')
  assert.equal(roleWord({ team: { kind: 'house' }, leader: true }), 'Team Leader')
  assert.equal(roleWord({ own_agency: true }), 'Agency owner')
  assert.equal(roleWord({ team: { kind: 'agency' } }), 'Agent')
  assert.equal(roleWord(null), 'Agent')
})
