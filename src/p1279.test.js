import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TESTS, SAMPLE_DONE, cardOf, secsWords, whyWords } from './lib/ownerTests1279.js'
import { ADM, admPageOf, admTitleOf } from './adminshell/paths.js'
import { admRouteOf } from './adminshell/m/admModel.js'
import { adminIndex } from './adminshell/findAdmin.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const run = r => cardOf({ key: 'real_call', cell: '0100', run: r })
const ALL = { rang: true, pressed: true, connected: true, saved: true, result: true, secs: 21 }

test('P1279: the page has an address on both sizes and can be found', () => {
  assert.equal(ADM.tests, '/admin/tests'); assert.equal(admPageOf('/admin/tests'), 'tests'); assert.equal(admTitleOf('tests'), 'Tests that need you')
  assert.deepEqual(admRouteOf('/admin/tests'), { tab: 'you', sub: 'tests', id: null })
  assert.equal(admRouteOf('/admin/settings', '?s=tests').sub, 'tests')
  assert.ok(adminIndex({}).some(e => e.to === '/admin/tests'))
})
test('P1279: each moment of the call has its own words', () => {
  assert.equal(run(null).state, 'idle')
  const heads = Object.keys(TESTS.real_call.steps).map(step => { const c = run({ open: true, step }); assert.equal(c.state, 'going'); return c.head })
  assert.equal(new Set(heads).size, 5)
})
test('P1279: it works, then the one question, then done', () => {
  const asks = run({ open: false, result: 'works', heard: null, checks: ALL })
  assert.equal(asks.head, 'It works'); assert.equal(asks.ask, 'Could you hear the robot?'); assert.ok(asks.checks.every(c => c[1])); assert.match(asks.checks[3][0], /21 seconds/)
  assert.equal(run({ open: false, result: 'works', heard: true, checks: ALL }).ask, null)
  const deaf = run({ open: false, result: 'works', heard: false, checks: ALL })
  assert.equal(deaf.state, 'broke'); assert.match(deaf.line, /couldn’t hear/)
  assert.equal(run(SAMPLE_DONE).head, 'It works')
})
test('P1279: what broke is named, and what came after it was not reached', () => {
  const c = run({ open: false, result: 'broke', why: 'client_no_answer', checks: { rang: true, pressed: true, connected: false } })
  assert.equal(c.head, 'Something broke'); assert.match(c.line, /robot never picked up/)
  assert.deepEqual(c.checks.map(x => x[1]), [true, true, false, null, null])
  const s = run({ open: false, result: 'broke', why: 'not_saved', checks: { ...ALL, saved: false } })
  assert.deepEqual(s.checks.map(x => x[1]), [true, true, true, false, true])
})
test('P1279: nobody picking up is not a bug', () => {
  const c = run({ open: false, result: 'not_done', why: 'agent_no_answer', checks: { rang: true } })
  assert.equal(c.state, 'not_done'); assert.match(c.line, /Nothing is broken/); assert.equal(c.ask, null)
})
test('P1279: every reason the server can give has words', () => {
  const plain = whyWords('broke', 'xyz')
  for (const w of ['ring_failed', 'agent_failed', 'client_dial_failed', 'client_no_answer', 'client_busy', 'client_failed', 'not_saved', 'result_not_saved', 'gone', 'predial_dnc', 'no_word_live']) assert.notEqual(whyWords('broke', w), plain, w)
  assert.equal(secsWords(65), '1 min 5 s')
})
test('P1279: no phone number or person is written in the code', () => {
  for (const p of ['../supabase/migrations/398_p1279_owner_tests.sql', '../supabase/functions/fulfillment-call/ownerTest.ts', './adminshell/Tests1279.jsx', './lib/ownerTests1279.js', './hooks/ownerTestsReal1279.js']) {
    assert.doesNotMatch(read(p), /\+?1?[2-9]\d{9}\b/, p); assert.doesNotMatch(read(p), /[0-9a-f]{8}-[0-9a-f]{4}-4/i, p)
  }
})
