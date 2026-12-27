// P1275: a VA's phone has the buttons, the pay and the training the computer has.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { scheduleOf } from './lib/fulReal.js'
import { toVa } from './lib/admReal.js'
import { mergeProgress, sameProgress, emptyProgress, recordAttempt, recordTry, recordPractice, summary, endsInQuiz } from './fulshell/training/model.js'
import { LESSONS } from './fulshell/training/lessons.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const finish = (ids, at) => ids.reduce((p, id) => {
  const q = recordPractice(p, id, at)
  return endsInQuiz(LESSONS.find(l => l.id === id)) ? recordAttempt(q, id, { correct: 3, total: 3, pass: true }, at) : recordTry(q, id, at)
}, emptyProgress)

test('a booked call on the calendar carries what the phone’s buttons read', () => {
  const call = { id: 'c1', client_id: 'c1', status: 'booked', iso: '2026-12-28T16:00:00Z', day: 28, time: '10:00 AM', name: 'Nat Lee', agent: 'Ann Ray', old_carrier: 'A', carrier: 'B' }
  const [it] = scheduleOf({ calls: [call] })
  assert.equal(it.row.status, 'booked')
  assert.equal(it.row.client_id, 'c1')
  assert.equal(it.agent, 'Ann Ray')
})

test('training: half done on a computer and half in another browser is all done, whichever way they meet', () => {
  const ids = LESSONS.map(l => l.id), half = Math.ceil(ids.length / 2)
  const a = finish(ids.slice(0, half), '2026-12-20T10:00:00Z'), b = finish(ids.slice(half), '2026-12-21T10:00:00Z')
  assert.equal(summary(a).complete, false)
  assert.equal(summary(mergeProgress(a, b)).complete, true)
  assert.equal(summary(mergeProgress(b, a)).complete, true)
  assert.ok(sameProgress(mergeProgress(a, a), a))
  assert.ok(sameProgress(mergeProgress({}, null), emptyProgress))
})

test('training: a later fail never takes a pass away, and an empty browser changes nothing', () => {
  const pass = { results: { desk: { pass: true, correct: 3, total: 3, at: '2026-12-01' } } }, fail = { results: { desk: { pass: false, correct: 1, total: 3, at: '2026-12-09' } } }
  assert.equal(mergeProgress(pass, fail).results.desk.pass, true)
  assert.equal(mergeProgress(fail, pass).results.desk.pass, true)
  assert.ok(sameProgress(mergeProgress(pass, null), pass))
  assert.ok(sameProgress({ results: { a: { x: 1, y: undefined } } }, { results: { a: { x: 1 } } }))
})

test('an admin sees a real VA’s lessons from the account', () => {
  const va = toVa({ id: 'v', full_name: 'Val Kit', created_at: '2026-12-01T12:00:00Z' }, { training: [{ rep_id: 'v', va_lessons: { results: { desk: { pass: true } } } }] })
  assert.equal(va.training.results.desk.pass, true)
  assert.deepEqual(toVa({ id: 'w', full_name: 'W', created_at: '2026-12-01T12:00:00Z' }).training, { results: {}, practised: {}, assigned: [] })
})

test('the small screen faults stay fixed', () => {
  assert.doesNotMatch(read('./adminshell/screens/Team.jsx'), /week\.(verified|checking)/)
  assert.doesNotMatch(read('./template/flow.css'), /button\.fx-kind:hover/)
  assert.match(read('./template/m/va/VMe.jsx'), /pay\.pending/)
})
