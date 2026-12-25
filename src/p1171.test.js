// P1171 — search finds everything: pages, tabs, actions, cards and a Team Leader's numbers, per role, forgiving words.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { rank, scoreRecord, typoDistance, addRecent, queryWords } from './lib/finder.js'
import { agentIndex, teamAnswers, vaIndex, suggestions } from './template/findIndex.js'
import { adminIndex, adminAnswers } from './adminshell/findAdmin.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const NAV = ['overview', 'leads', 'clients', 'calendar', 'activity', 'billing']
const agent = (o = {}) => agentIndex({ nav: new Set(NAV), serve: true, freshOpen: false, ...o })
const leader = () => [...teamAnswers({ month: { ap: 12400, sales: 9, appointments: 30 }, week: { ap: 3100, sales: 2, appointments: 6 }, today: { ap: 0, sales: 0, appointments: 1 }, top: { name: 'Ana Ruiz', ap: 5200, sales: 4 } }), ...agent({ team: true, invite: true })]
const top = (entries, q) => rank(entries, q)[0]
const ids = (entries, q) => rank(entries, q).map(e => e.id)

test('the spec cases: import leads, dialer, next up, submitted AP, fresh leads', () => {
  const imp = top(agent(), 'import leads')
  assert.equal(imp.id, 'a-import'); assert.equal(imp.act, 'import') // opens the Import drawer
  const dial = top(agent(), 'dialer')
  assert.equal(dial.id, 'p-dialer'); assert.equal(dial.to, '/agent/leads?tab=outreach&show=calls') // P1212
  const next = top(agent(), 'next up')
  assert.equal(next.kind, 'section'); assert.equal(next.find, '.fx-ovl-next'); assert.equal(next.to, '/agent')
  const ap = top(leader(), 'submitted AP')
  assert.equal(ap.id, 'n-ap-month'); assert.equal(ap.value, '$12,400'); assert.equal(ap.to, '/agent/team?tab=agents&period=month')
  // an agent without Fresh leads, while it's closed: listed, tagged Coming soon, going to Billing's Add a product
  const fresh = top(agentIndex({ nav: new Set(['overview', 'clients', 'calendar', 'activity', 'billing']), serve: true, freshOpen: false }), 'fresh leads')
  assert.equal(fresh.id, 'a-fresh'); assert.equal(fresh.soon, true); assert.equal(fresh.find, '.b48-add')
  assert.equal(agentIndex({ nav: new Set(['overview', 'billing']), freshOpen: true }).find(e => e.id === 'a-fresh').soon, false)
})

test('an agent never finds admin or Team Leader things', () => {
  for (const q of ['compliance', 'number bank', 'kinward numbers', 'audit log', 'invite a va', 'creatives', 'payouts']) {
    assert.deepEqual(rank(agent(), q), [], q)
  }
  const plain = agent()
  assert.ok(!plain.some(e => e.id.startsWith('p-team') || e.id === 'a-invite' || e.id.startsWith('s-t-')))
  assert.ok(leader().some(e => e.id === 'p-team-board') && leader().some(e => e.id === 'a-invite'))
  // the plan decides: no Leads tabs without Leads, no Carrier emails or Add a client without servicing
  const svcOnly = agentIndex({ nav: new Set(['overview', 'clients', 'calendar', 'activity', 'billing']), serve: true })
  assert.ok(!svcOnly.some(e => e.id.startsWith('p-leads')))
  assert.equal(svcOnly.find(e => e.id === 'p-dialer').to, '/agent/leads?tab=outreach&show=calls')
  const noSvc = agentIndex({ nav: new Set(NAV), serve: false })
  assert.ok(!noSvc.some(e => e.id === 'a-client' || e.id === 'p-set-email'))
  assert.ok(noSvc.some(e => e.id === 'a-servicing' && e.to === '/agent/billing?add=servicing'))
})

test('forgiving words: synonyms, typos, partial words', () => {
  const idx = agent()
  assert.equal(top(idx, 'upload').id, 'a-import')
  assert.equal(top(idx, 'uplaod').id, 'a-import')
  assert.deepEqual(rank(adminIndex(), 'next up'), []) // "next" is not a typo of "text"
  assert.equal(top(idx, 'improt').id, 'a-import')
  assert.equal(top(idx, 'imp').id, 'a-import')
  assert.equal(top(idx, 'dialr').id, 'p-dialer')
  assert.ok(ids(idx, 'calls').slice(0, 2).includes('p-dialer'))
  assert.ok(ids(idx, 'texts').includes('p-texts')) // P1212: Outreach › Texts
  assert.equal(top(idx, 'money').id, 'p-billing')
  assert.equal(top(idx, 'help').id, 'a-help')
  assert.equal(top(idx, 'support').id, 'a-help')
  assert.equal(top(idx, 'license').id, 'p-set-licence')
  assert.equal(top(idx, 'log out').id, 'a-signout')
  assert.equal(top(idx, 'dark').id, 'a-theme')
  assert.equal(top(idx, 'password').id, 'a-password')
  assert.equal(top(idx, 'password').to, '/settings?tab=profile&open=password')
  assert.equal(top(idx, 'hot leads').id, 'p-leads-hot')
  assert.equal(top(leader(), 'leaderbord').id, 'p-team-board')
  assert.equal(top(leader(), 'premium').kind, 'answer')
  assert.equal(top(leader(), 'ap this week').id, 'n-ap-week')
  assert.equal(top(leader(), 'invite').id, 'a-invite')
  assert.equal(typoDistance('dialr', 'dialer'), 1)
  assert.equal(typoDistance('improt', 'import'), 1) // a swapped pair is one typo
  assert.deepEqual(queryWords('open the dialer'), ['dialer'])
})

test('people: names, partial names, phone digits, one typo', () => {
  const dana = { name: 'Dana Whitfield', hay: 'Dana Whitfield (512) 555-0142 Austin' }
  assert.ok(scoreRecord(dana, 'dana') > scoreRecord(dana, 'whit'))
  assert.ok(scoreRecord(dana, 'whit') > 0)
  assert.ok(scoreRecord(dana, '0142') > 0)
  assert.ok(scoreRecord(dana, 'whitfeild') > 0)
  assert.equal(scoreRecord(dana, 'zed'), 0)
})

test('empty search: suggestions per role; recent searches newest first, no repeats', () => {
  assert.deepEqual(suggestions(agent()).map(e => e.suggestTitle || e.title), ['Import leads', 'Open the Dialer', 'Hot leads & live transfers', 'Book a call'])
  assert.ok(suggestions(adminIndex()).some(e => e.title === 'Invite an agent'))
  assert.ok(suggestions(vaIndex()).some(e => e.title === 'Next call'))
  assert.deepEqual(addRecent(['dialer', 'AP'], 'Dialer'), ['Dialer', 'AP'])
  assert.deepEqual(addRecent(['a1', 'a2', 'a3', 'a4', 'a5'], 'new'), ['new', 'a1', 'a2', 'a3', 'a4'])
  assert.deepEqual(addRecent(['x'], ' '), ['x'])
})

test('admin and VA indexes: their own pages and tabs, nobody else\'s', () => {
  const adm = adminIndex({ owner: false })
  assert.equal(top(adm, 'number bank').to, '/admin/fulfillment?tab=bank')
  assert.equal(top(adm, 'payouts').to, '/admin/billing?tab=payouts')
  assert.equal(top(adm, 'invite va').act, 'invite-va')
  assert.ok(!adm.some(e => e.act === 'invite-admin'))
  assert.ok(adminIndex({ owner: true }).some(e => e.act === 'invite-admin'))
  assert.equal(top(adminAnswers({ revenue: 4200, profit: 900, sold: 7, leadsIn: 40, unmatched: 2, failed: 1 }), 'revenue').value, '$4,200')
  const va = vaIndex()
  assert.equal(top(va, 'day off').act, 'dayoff')
  assert.ok(ids(va, 'shift').includes('p-schedule'))
  assert.equal(top(va, 'rota').to, '/fulfillment/schedule')
  for (const q of ['import leads', 'leaderboard', 'compliance', 'billing']) assert.ok(!rank(va, q).some(e => e.kind === 'action' && e.act === 'import'), q)
  assert.deepEqual(rank(va, 'compliance'), [])
  // phone builds leave out what only the desktop has (drawers the phone doesn't open, cards on a desktop page)
  assert.ok(!vaIndex({ phone: true }).some(e => e.act === 'next' || e.kind === 'section'))
  assert.ok(!agent({ phone: true }).some(e => e.kind === 'section' || e.act === 'bug'))
})

test('the palette runs actions after it closes, and pages follow ?tab= / ?open= / ?period=', () => {
  const p = read('./template/Palette.jsx')
  assert.match(p, /if \(run\) \{ onClose\(\(\) => run\(r\)\); return \}/)
  assert.match(p, /if \(r\.find\) jumpTo\(r\.find, r\.to\)/)
  assert.match(read('./template/TemplateFrame.jsx'), /<AgentFind onClose=\{close\} theme=\{theme\} acts=\{findActs\} \/>/)
  assert.match(read('./adminshell/AdminFrame.jsx'), /<AdminFind onClose=\{close\} acts=\{findActs\}/)
  assert.match(read('./template/ful/FulFrame.jsx'), /index=\{vaIndex\(\{ theme \}\)\} acts=\{findActs\}/)
  assert.match(read('./template/screens/Settings.jsx'), /get\('open'\) === 'password'/)
  assert.match(read('./template/Team1159.jsx'), /useState\(askedPeriod \|\| 'month'\)/)
  assert.match(read('./template/ful/screens/Settings.jsx'), /useState\(\(\) => asked\(\) \|\| 'profile'\)/)
})
