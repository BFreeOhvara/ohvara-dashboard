// P1230 — the phone tab bar's More, the one people list, and the Tracker's two views.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitCount } from './lib/fitTabs.js'
import { apShort, findPeople, isLicensed, licensedOf, licensingOf, peopleOf, splitRows, viewSteps } from './lib/team1230.js'
import { DEFAULT_RULES, STEPS } from './lib/tracker1223.js'

const fit = (widths, avail, extra = {}) => fitCount({ widths, gap: 4, avail, more: 70, extra: 20, active: 0, ...extra })
test('all tabs fit: all show, no More', () => { assert.equal(fit([80, 80, 80], 248), 3) })
test('one pixel short: the last tab goes and More takes its place', () => {
  const n = fit([80, 80, 80], 247); assert.ok(n < 3); assert.ok(80 * n + 4 * n + 70 <= 247)
})
test('an open tab inside More counts its own name', () => {
  const w = [60, 60, 60, 160]; const a = fit(w, 260), b = fit(w, 260, { active: 3 }); assert.ok(b < a, `${b} < ${a}`)
})

const per = (ap, sales, appointments = 0) => ({ ap, sales, appointments })
const agent = (id, name, m, status = 'offline', more = {}) => ({ agent_id: id, name, month: m, status, ...more })
const wa = (key, name, m, more = {}) => ({ sender_key: key, wa_name: name, real_name: name, named: true, name, ends: key.slice(-4), agent_id: null, month: m, ...more })
test('one list: a linked WhatsApp person is one row with the agent’s own numbers', () => {
  const rows = peopleOf([agent('a', 'Ben', per(100, 1, 3))], [wa('+15550001', 'Benny', { ap: 999, deals: 9 }, { agent_id: 'a' }), wa('+15550002', 'Isa', { ap: 200, deals: 2 }, { named: false })], 'month')
  assert.deepEqual(rows.map(r => [r.name, r.ap, r.sales, r.account, r.needsName]), [['Isa', 200, 2, false, true], ['Ben', 100, 1, true, false]])
  assert.equal(rows[1].wa.sender_key, '+15550001')
})
test('someone on a call comes first; nobody is dropped; find looks at the WhatsApp name and number too', () => {
  const rows = peopleOf([agent('a', 'Ann', per(900, 9)), agent('b', 'Bo', per(0, 0), 'call')], [wa('+15557777', 'Zed', { ap: 5, deals: 1 })], 'month')
  assert.deepEqual(rows.map(r => r.name), ['Bo', 'Ann', 'Zed'])
  assert.deepEqual(findPeople(rows, '7777').map(r => r.name), ['Zed']); assert.equal(findPeople(rows, ' an ').length, 1)
})
test('a roster still loading, or none, is just the agents', () => { assert.equal(peopleOf([agent('a', 'Ann', per(1, 1))], null).length, 1); assert.deepEqual(peopleOf([], []), []) })
test('the phone line’s AP', () => { assert.deepEqual([0, 61540, 99999, 126840, 100000, 1234000].map(apShort), ['$0', '$61,540', '$99,999', '$126.8K', '$100K', '$1.2M']) })

const p = (step, x = {}) => ({ id: step, name: step, step, dates: {}, done: {}, carriers: [], ...x })
test('the two views hold every step once', () => {
  assert.deepEqual([...viewSteps('new'), ...viewSteps('lic')], STEPS)
  assert.deepEqual(viewSteps('new').map(s => s[0]), ['applied', 'call', 'studying', 'exam', 'passed', 'npn'])
  const s = splitRows(STEPS.map(([k]) => p(k))); assert.equal(s.new.length + s.lic.length, STEPS.length)
})
test('someone moves to Licensed by themselves once NPN and fingerprints are both done', () => {
  assert.equal(isLicensed(p('npn')), false)
  assert.equal(isLicensed(p('npn', { done: { npn_issued: {} } })), false)
  assert.equal(isLicensed(p('npn', { done: { fingerprints_done: {} } })), false)
  assert.equal(isLicensed(p('npn', { done: { npn_issued: {}, fingerprints_done: {} } })), true)
  assert.equal(isLicensed(p('npn', { npn: '123', dates: { fingerprints_done: '2026-12-01' } })), true)
})
test('course, exam and days to the cutoff', () => {
  const now = new Date('2026-12-22T12:00:00'), at = (d, x) => licensingOf(p('studying', { course_pct: 40, dates: { course_start: d, ...x } }), DEFAULT_RULES, now)
  assert.deepEqual(at('2026-12-20').cutoff, '12 days left'); assert.equal(at('2026-12-08').cutoff, 'Cutoff today')
  const late = at('2026-12-05'); assert.equal(late.cutoff, '3 days over'); assert.equal(late.over, true); assert.equal(late.exam, 'Not booked'); assert.equal(late.course, 40)
  assert.equal(at('2026-11-01', { exam_result: 'failed' }).exam, 'Retake not booked')
  const ex = licensingOf(p('exam', { dates: { exam_at: '2026-12-23T14:00' } }), DEFAULT_RULES, now); assert.equal(ex.exam, 'Tomorrow, 2:00 PM'); assert.equal(ex.cutoff, 'Booked')
  assert.equal(licensingOf(p('npn'), DEFAULT_RULES, now).course, 100)
})
test('carriers, training, deals and close rate', () => {
  const x = licensedOf(p('selling', { carriers: [{ name: 'Americo', status: 'Completed' }, { name: 'Ethos', status: 'Sent to Carrier' }], sales: { month: { deals: 4 }, week: { ap: 900 } }, stats: { close: 18 } }), DEFAULT_RULES)
  assert.deepEqual([x.carriers, x.training, x.deals, x.close], ['1 done, 1 waiting', 'Done', 4, '18%'])
  assert.equal(licensedOf(p('academy'), DEFAULT_RULES).carriers, 'No data yet'); assert.match(licensedOf(p('academy'), DEFAULT_RULES).training, /^\d+ left$/)
})
test('an agent with two WhatsApp numbers is one row that keeps both', () => {
  const rows = peopleOf([agent('a', 'Ben', per(1, 1))], [wa('+15550001', 'B1', { ap: 1, deals: 1 }, { agent_id: 'a' }), wa('+15550002', 'B2', { ap: 2, deals: 1 }, { agent_id: 'a' })], 'month')
  assert.equal(rows.length, 1); assert.equal(rows[0].numbers.length, 2); assert.equal(findPeople(rows, '0001').length, 1); assert.equal(findPeople(rows, 'b2').length, 1)
})
