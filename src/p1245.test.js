// P1245 — agents update themselves: the rules. The database side: supabase/tests/p1245_own_updates.sql; 14 pretend days: scripts/p1245-14days.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { HOMES, KEPT, cardOf, goneQuiet, knowOf, leaderDay, nextStepOf, ownAsks, ownPlan, ownRows, quietOf, saysOf, stillOwn, trackerOwn } from './lib/own1245.js'
import { DEFAULT_RULES, buildRows } from './lib/tracker1223.js'
import { systemFor } from './lib/athenaRun1224.js'
import { dueMail, mailKey } from './lib/pathMails1234.js'
import { mailFor } from '../supabase/functions/recruit-path/core.js'

const TZ = 'America/Chicago', NOW = new Date('2026-12-28T20:00:00Z') // Mon 2 PM
const at = (d, h = 14) => new Date(Date.UTC(2026, 11, 28 + d, h + 6)).toISOString()
const P = x => ({ id: 'p1', name: 'Marcus Dunn', step: 'exam', step_at: at(-3), dates: {}, done: {}, carriers: [], log: [], ...x })
const asks = (p, now = NOW) => ownAsks(P(p), DEFAULT_RULES, {}, now, TZ)

test('every question the engine can make has a new home, with the reason, and none is “ask a leader”', () => {
  const src = readFileSync('src/lib/athena1224.js', 'utf8'); const body = src.slice(src.indexOf('function asksIn('), src.indexOf('export const askId'))
  const kinds = new Set([...body.matchAll(/add\([^,]+, [`']([a-z0-9]+)/g)].map(m => m[1])); kinds.add('carriers'); kinds.add('nocarriers'); kinds.add('training')
  assert.ok(kinds.size >= 20, [...kinds].join())
  for (const k of kinds) assert.ok(HOMES[k], `${k} has no home`)
  for (const [k, [home, was, why]] of Object.entries(HOMES)) { assert.ok(['auto', 'tap', 'drop'].includes(home), k); assert.ok(was.endsWith('?') && why.length > 10, k) }
  assert.equal(KEPT.length, 2)
})
test('the result is asked 3 hours after the test, in their own time, and never before', () => {
  const p = { dates: { exam_at: '2026-12-28T11:30' } }
  assert.equal(asks(p, new Date('2026-12-28T20:25:00Z')).length, 0); assert.equal(asks(p, new Date('2026-12-28T20:35:00Z'))[0].kind, 'result')
  assert.deepEqual(asks({ dates: { exam_at: '2026-12-27T10:00' } })[0].answers.map(a => a.id), ['passed', 'failed', 'no_show', 'moved'])
})
test('fingerprints are asked the morning after; nothing is asked of a leader, a seller or somebody who left', () => {
  const p = { step: 'passed', dates: { exam_result: 'passed', fingerprints_at: '2026-12-27', license_at: '2026-12-27' } }
  assert.equal(asks(p)[0].kind, 'prints'); assert.ok(!asks({ ...p, dates: { ...p.dates, fingerprints_at: '2026-12-28' } }).some(a => a.kind === 'prints'))
  for (const x of [{ leader: true }, { out: 'left' }, { step: 'selling' }, { step: 'applied' }]) assert.equal(asks({ ...p, ...x }).length, 0)
})
test('a licensed person gets one next step at a time, gone when Eterna already knows or nothing is left', () => {
  const r = DEFAULT_RULES, base = P({ step: 'contracting', npn: 'yes' })
  assert.equal(nextStepOf(base, r).key, 'contracts')
  const signed = { ...base, carriers: ['Mutual of Omaha', 'Ethos', 'Americo'].map(name => ({ name, status: 'Completed' })) }
  const through = { ...signed, done: { prework: { at: 'x' }, expectations: { at: 'x' }, carrier_proof: { at: 'x' }, academy_exam: { at: 'x' } } }
  assert.equal(nextStepOf(through, r), null, 'the Academy is done: the leader moves them on')
  assert.equal(cardOf({ on: true, me: through, rules: {}, ask: null }), null, 'nothing to do = no card'); assert.equal(cardOf({ on: false }), null)
  // P1276: then the Academy's own order, and orientation only once Eterna has the leader's form
  const walk = (p, keys) => { let x = p; const out = []; for (let i = 0; i < 12; i++) { const n = nextStepOf(x, r); if (!n) break; out.push(n.key); x = n.key === 'states' ? { ...x, states: r.states } : { ...x, done: { ...x.done, [n.key]: { at: 'x' } } } } assert.deepEqual(out, keys) }
  walk(signed, ['prework', 'expectations', 'carrier_proof', 'academy_exam']); walk({ ...base, done: { contracts: { at: 'x' } } }, ['prework', 'expectations', 'carrier_proof', 'academy_exam']) // nobody moved them to Academy yet
  walk({ ...signed, step: 'academy' }, ['prework', 'expectations', 'carrier_proof', 'academy_exam'])
  walk({ ...signed, step: 'signoff' }, ['crm', 'states', 'state_proof'])   // P1300: practice calls are the leader's turn
  walk({ ...signed, step: 'signoff', done: { upline: { at: 'x' } } }, ['crm', 'orientation', 'states', 'state_proof'])
})
test('a question closes the moment what it hangs on changes', () => {
  const p = P({ dates: { exam_at: '2026-12-27T10:00' } }), [a] = ownAsks(p, DEFAULT_RULES, {}, NOW, TZ)
  assert.ok(stillOwn(a, p)); assert.ok(!stillOwn(a, { ...p, step: 'passed' })); assert.ok(!stillOwn(a, { ...p, dates: { exam_at: '2027-01-04' } }))
})

const team = (people, x = {}) => ({ team_id: 't', people, rules: {}, cfg: {}, asks: [], news: [], leaders: [{ id: 'L', name: 'Casey Rivers', prefs: { on: true, hour: 9, days: [0, 1, 2, 3, 4, 5, 6] }, tz: TZ, told: {}, muted: [] }], ...x })
const own = (o = {}, asks = []) => ({ on: true, people: { p1: { how: 'bell', tz: TZ, ask: null, last: null, seen: null, told_on: null, ...o } }, asks, done: {} })
const E = P({ dates: { exam_at: '2026-12-27T10:00' } }), KEY = 'result:2026-12-27T10:00'
test('one a day, two nudges, never at night, never twice after an answer', () => {
  const plan = (o, l, now = NOW, t = {}) => ownPlan(team([E], t), own(o, l), now).send
  assert.equal(plan({}, [])[0].n, 0); assert.equal(plan({ told_on: '2026-12-28' }, []).length, 0)
  for (const h of ['2026-12-28T14:30:00Z', '2026-12-29T02:30:00Z', '2026-12-29T08:00:00Z']) assert.equal(plan({}, [], new Date(h)).length, 0, h)
  const row = (n, status = 'open') => [{ person_id: 'p1', key: KEY, status, next: null, told: Array.from({ length: n }, (_, i) => at(-n + i)) }]
  assert.equal(plan({}, row(2))[0].n, 2); assert.equal(plan({}, row(3)).length, 0); assert.equal(plan({}, row(1, 'answered')).length, 0)
  assert.equal(plan({}, [], NOW, { asks: [{ key: `p1|${KEY}`, status: 'answered' }] }).length, 0, 'a leader already answered it')
  assert.equal(plan({ how: 'none' }, []).length, 0); assert.equal(plan({ how: 'unsent' }, []).length, 0)
})
test('gone quiet after 3 days, and not when they did something since', () => {
  const o = own({ ask: { key: KEY, text: 'How did your test go?', status: 'open', told: [at(-3), at(-2), at(-1)] } }).people.p1
  assert.equal(quietOf(E, o, {}, NOW).days, 3); assert.equal(quietOf(E, { ...o, seen: at(-1) }, {}, NOW), null); assert.equal(quietOf(E, o, { own: { quiet_days: 5 } }, NOW), null)
  const [r] = ownRows(buildRows([{ ...E, own: o }], {}, NOW), { people: { p1: o } }, {}, NOW)
  assert.equal(r.status, 'watch'); assert.equal(r.reason, 'Hasn’t answered in 3 days'); assert.equal(goneQuiet([r]).length, 1)
  assert.equal(quietOf(P({ step: 'studying', dates: { course_start: '2026-12-20' } }), own({ opened_at: at(-6), seen: at(-4) }).people.p1, {}, NOW).why, 'checkin')
})
test('the leader: one message a day, news and never a question, silent when nothing is new', () => {
  const o = { ask: { key: KEY, text: 'x', status: 'open', told: [at(-3)] } }, t = team([E], { news: [{ id: 1, person_id: 'p1', kind: 'stuck', step: 'exam', note: 'no ride', at: at(0) }] })
  t.people[0].blocker = { note: 'no ride' }
  const [post] = leaderDay(t, own(o), NOW); assert.equal(post.notes.length, 1); assert.deepEqual(post.asks, []); assert.equal(post.notes[0].title, 'Marcus has gone quiet'); assert.match(post.notes[0].detail, /stuck: no ride/); assert.doesNotMatch(post.notes[0].title + post.notes[0].detail, /\?/)
  t.leaders[0].told = Object.fromEntries(post.notes[0].keys.map(k => [k, {}])); assert.equal(leaderDay(t, own(o), NOW)[0].notes.length, 0)
  t.leaders[0].checked_on = '2026-12-28'; assert.equal(leaderDay(t, own(o), NOW).length, 0)
  delete E.blocker
})
test('how we know, and when', () => {
  const k = (o, x = {}) => knowOf(P(x), own(o).people.p1, {}, NOW)?.text
  assert.equal(k({ last: { said: 'Passed', at: at(0, 13) } }), `Marcus tapped “Passed”, ${new Date(at(0, 13)).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`)
  assert.match(k({}, { log: [{ at: at(0, 8), by: 'Eterna', kind: 'import', text: 'x' }] }), /^From Eterna, today \d/); assert.equal(k({}, { log: [{ at: at(-1), by: 'Nate Hester', kind: 'done', text: 'x' }] }), 'Nate updated it, yesterday')
  assert.match(k({ ask: { status: 'open', told: [at(-2)], key: KEY } }), /^Waiting on Marcus since /); assert.equal(k({ how: 'none' }), 'No way to reach Marcus')
})
test('big steps they told us say so until something proves it', () => {
  const by = 'Marcus (their page)', p = P({ step: 'passed', done: { exam_passed: { at: at(0), by } } })
  assert.equal(saysOf(p, {})[0].word, 'I passed the test'); assert.equal(saysOf({ ...p, files: [{ kind: 'License receipt' }] }, {}).length, 0); assert.equal(saysOf({ ...p, npn: '1' }, {}).length, 0)
  assert.equal(saysOf({ ...p, done: { exam_passed: { at: at(0), by: 'Nate Hester' } } }, {}).length, 0)
})
test('Athena can say who has gone quiet, and is told never to ask a leader', () => {
  const o = own({ ask: { key: KEY, text: 'How did your test go?', status: 'open', told: [at(-3)] } }), t = trackerOwn({ people: [E], rules: {}, own: { people: o.people } }, NOW)
  const s = systemFor({ team: 'T', people: t.people, rules: {}, cfg: {}, leaders: [{ id: 'L', name: 'Casey Rivers' }], imports: {} }, NOW, TZ)
  assert.match(s, /GONE QUIET: asked “How did your test go\?”/); assert.match(s, /never ask the leader how someone is doing/)
  assert.doesNotMatch(systemFor({ team: 'T', people: [E], rules: {}, cfg: {}, leaders: [], imports: {} }, NOW, TZ), /GONE QUIET|update themselves/, 'other teams: exactly as before')
})
test('the email: each answer is its own link, and it takes the place of the one that asks the same', () => {
  const ask = { key: KEY, text: 'How did your test go?', answers: [{ id: 'passed', label: 'Passed' }, { id: 'failed', label: 'Didn’t pass' }] }, T = 'a'.repeat(64)
  const m = mailFor('ask', { ...E, ask, n: 0 }, {}, { to: 'x@y.zz', token: T, stop: 's', site: 'https://s', fn: 'https://f', leader: 'Casey Rivers' })
  assert.equal(m.subject, ask.text); assert.ok(m.html.includes(`href="https://s/path#${T}.passed"`)); assert.ok(m.text.includes(`Didn’t pass: https://s/path#${T}.failed`)); assert.ok(m.text.includes('Stop reminders'))
  const now = new Date(2026, 11, 28, 14), p = { ...E, dates: { exam_at: '2026-12-27T10:00' } }
  assert.equal(dueMail(p, {}, { now }), 'result'); assert.equal(dueMail(p, {}, { now, own: { ask, n: 0 } }), 'ask'); assert.equal(dueMail(p, {}, { now, own: {} }), null)
  assert.equal(dueMail({ ...p, dates: { exam_at: '2026-12-29T10:00' } }, {}, { now, own: { ask, n: 0 } }), 'exam1', 'tomorrow’s test goes first'); assert.notEqual(mailKey('ask', { ask, n: 0 }), mailKey('ask', { ask, n: 1 }))
})
