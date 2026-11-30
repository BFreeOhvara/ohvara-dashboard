// P1106 — skip "Still on the books?" for policies whose carrier emails are connected (per carrier), keep it for the
// rest, and when it asks, a quiet tip to connect carrier emails. Server side: supabase/tests/p1106_email_covered_checks.sql.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkLists, dueCheck, nextCheck, clientStatusOf, withEmailCover, carrierKey, tipKey, TIP_TEXT, CHECK_DEFAULTS } from './lib/clientCheck.js'
import { SAMPLE_CLIENTS } from './template/data/index.js'
import { clientCards } from './template/agentView.js'
import { SAMPLE_NOW } from './template/leadLifecycle.js'
import { SAMPLE_CONNECTED } from './template/carrierEmails.js'

const src = p => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const today = '2026-11-20'
// On the books since June, drafts on the 2nd, never answered: owes the Nov 2 check.
const pol = (id, carrier) => ({ id, client_first_name: id, client_last_name: 'T', carrier_name: carrier, draft_day: 2, check_from: '2026-06-01', checked_through: null, stage: 'protected' })
const asked = cs => checkLists(cs, today).flatMap(l => l.clients.map(c => c.id)).sort()

test('P1106: connected carrier → no ask', () => {
  const [c] = withEmailCover([pol('a', 'Ethos')], { carriers: [{ name: 'ethos ' }] })
  assert.equal(c.email_covered, true)
  assert.equal(dueCheck(c, today), null)
  assert.equal(nextCheck(c, today), null, 'no "Next check" line either')
  assert.equal(clientStatusOf(c, today), 'protected')
  assert.deepEqual(asked([c]), [])
})

test('P1106: unconnected carrier → asked, unchanged', () => {
  const c = pol('b', 'Americo')
  assert.deepEqual(withEmailCover([c], { carriers: ['Ethos'] })[0], c)
  assert.equal(dueCheck(c, today).draft, '2026-11-02')
  assert.equal(clientStatusOf(c, today), 'needs_attention')
  assert.deepEqual(asked([c]), ['b'])
})

test('P1106: mixed day → only the unconnected policies are asked', () => {
  const book = [pol('a', 'Ethos'), pol('b', 'Americo'), pol('c', 'Ethos'), pol('d', 'Lone Carrier')]
  assert.deepEqual(asked(book), ['a', 'b', 'c', 'd'])
  assert.deepEqual(asked(withEmailCover(book, { carriers: ['ETHOS'] })), ['b', 'd'], 'by carrier name, any case')
  assert.deepEqual(asked(withEmailCover(book, { covered: ['a', 'd'] })), ['b', 'c'], 'by the server\'s covered policy ids (real)')
  assert.equal(withEmailCover(book, {}), book, 'nothing connected: the same list back')
  assert.equal(carrierKey('  Harborline Life '), 'harborline life')
})

test('P1106: sample book shows a mixed day (Harborline Life connected)', () => {
  const day = SAMPLE_NOW.slice(0, 10)
  const all = clientCards(SAMPLE_CLIENTS)
  const before = checkLists(all, day, CHECK_DEFAULTS).flatMap(l => l.clients)
  const after = checkLists(withEmailCover(all, { carriers: SAMPLE_CONNECTED }), day, CHECK_DEFAULTS).flatMap(l => l.clients)
  assert.ok(before.some(c => c.carrier_name === 'Harborline Life'))
  assert.ok(after.length > 0 && after.length < before.length)
  assert.ok(!after.some(c => c.carrier_name === 'Harborline Life'))
  assert.match(src('./template/data/index.js'), /withEmailCover\(clientCards\(s\.clients\), \{ carriers: SAMPLE_CONNECTED \}\)/)
})

test('P1106: real clients read my_notice_carriers, and a failure never blocks the list', () => {
  const s = src('./hooks/agentRealData.js')
  assert.match(s, /supabase\.rpc\('my_notice_carriers'\)\.then\(r => \(r\.error \? null : r\.data\), \(\) => null\)/)
  assert.match(s, /withEmailCover\(.*\{ covered: notices\?\.covered \|\| \[\] \}\)/)
})

test('P1106: the tip under an ask: once per ask, dismissable, links to carrier-email setup', () => {
  assert.equal(TIP_TEXT, 'Tip: connect your carrier emails and we’ll catch this for you, so we won’t need to ask.')
  assert.equal(tipKey(['2026-11-02', '2026-10-27']), tipKey(['2026-10-27', '2026-11-02']), 'same ask, same key')
  assert.notEqual(tipKey(['2026-11-02']), tipKey(['2026-12-02']), 'next ask shows it again')
  const tip = src('./template/CheckTip.jsx')
  assert.match(tip, /localStorage\.setItem\(key, '1'\)/)
  assert.match(tip, /aria-label="Hide this tip"/)
  assert.match(src('./template/screens/Clients.jsx'), /<CheckTip drafts=\{m\.drafts\} to=\{`\$\{paths\.settings\(\)\}\?tab=email`\} \/>/)
  const phone = src('./template/m/MClients.jsx')
  assert.match(phone, /<CheckTip drafts=\{m\.drafts\} to=\{`\$\{mp\.settings\(\)\}\?tab=email`\} onOpen=\{app \? \(\) => app\.open\(`\$\{mp\.settings\(\)\}\?set=email`\)/)
})

test('P1106: setup card shows connected carriers (✓, last notice) and the ones not yet', () => {
  const s = src('./template/PaymentIntake.jsx')
  assert.match(s, /Connected\{liveOf\(c\.name\)\.last_notice_at \? ` · last notice \$\{dayOf/)
  assert.match(s, /Not connected yet/)
  assert.match(s, /const known = Array\.isArray\(d\.connected\)/, 'no status before migration 289 is live')
  assert.match(s, /Also in your book, not connected yet:/)
  const sql = src('../supabase/migrations/289_p1106_email_covered_checks.sql')
  assert.match(sql, /public\.client_checkable\(p\) and not public\.client_email_covered\(p\)/)
  assert.match(sql, /'connected', public\.my_notice_carriers\(\)->'carriers'/)
  assert.match(sql, /e\.status <> 'not_a_notice'/)
})
