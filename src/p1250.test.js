// P1250 — don't cancel the old policy too early: the words people see. The rules, with the database: node scripts/p1250-old.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { callWords, forClient, lineOf, split, wordsFor } from './lib/oldPolicy1250.js'

const X = o => ({ id: '1', first: 'Rosa', last: 'Marin', old_car: 'Globe Life', state: 'wait', ...o })
const say = o => { const w = wordsFor(X(o)); return `${w.title}. ${w.sub || ''}` }
test('every state says one plain thing', () => {
  assert.equal(say(), 'Old policy: don’t cancel yet. Waiting for the new one to be paid.')
  assert.match(say({ issued: '2026-12-20' }), /Issued Dec 20\. Waiting for the first payment\./); assert.match(say({ paid: '2026-12-22' }), /cleared Dec 22\. Is the new one issued\?/)
  assert.equal(say({ state: 'ok', issued: '2026-12-20', paid: '2026-12-22' }), 'Old policy: OK to cancel now. The new one was issued Dec 20 and paid Dec 22.')
  for (const [bad, w] of [['declined', 'was declined'], ['withdrawn', 'was withdrawn'], ['missed', 'missed a payment'], ['lapsed', 'lapsed']]) assert.equal(say({ state: 'bad', bad, bad_on: '2026-12-23' }), `Old policy: don’t cancel. The new one ${w} Dec 23. They still need the old one.`)
  assert.match(say({ state: 'done', done: '2026-12-24', done_by: 'vas' }), /cancelled Dec 24\. Our team made the call/); assert.match(say({ state: 'kept' }), /Rosa changed their mind/)
  for (const state of ['wait', 'ok', 'bad', 'kept']) assert.ok(!/undefined|null|Invalid/.test(wordsFor({ state, issued: '2026-12-20', paid: '2026-12-22' }).title))
})
test('who calls: them with the client, or our team, never both', () => {
  assert.equal(callWords(X({ state: 'ok' })), 'Call Globe Life with your client on the line.'); assert.match(callWords(X({ old_car: null })), /the old carrier/)
  assert.match(callWords(X({ ours: true })), /^Our team makes this call/); assert.equal(callWords(X({ ours: true, booked: 'x' }), () => 'Thu at 2 PM'), 'Our team calls Thu at 2 PM.'); assert.match(callWords(X({ ours: true, on_it: true, booked: 'x' })), /on it now/)
})
test('hours only when we really know them', () => {
  assert.deepEqual(lineOf(X({ line: { phone: '(800) 1', hours: { mon: { open: '07:30', close: '16:30' } }, tz: 'America/Chicago' } })), { phone: '(800) 1', hours: 'Mon 7:30 AM–4:30 PM CT' })
  assert.deepEqual(lineOf(X({ line: { phone: null, hours: null } })), { phone: null, hours: null }); assert.deepEqual(lineOf(X()), { phone: null, hours: null })
})
test('Clients: theirs first, waiting and ours folded, settled ones only on the client', () => {
  const l = [X({ id: 'a' }), X({ id: 'b', state: 'bad' }), X({ id: 'c', state: 'ok' }), X({ id: 'd', state: 'ok', ours: true }), X({ id: 'e', state: 'done', client: 'k' }), X({ id: 'f', state: 'kept' })], s = split(l)
  assert.deepEqual([s.now, s.waiting, s.ours].map(g => g.map(x => x.id)), [['c', 'b'], ['a'], ['d']]); assert.deepEqual(split(null).now, []); assert.deepEqual(forClient(l, 'k').map(x => x.id), ['e']); assert.deepEqual(forClient(l, undefined), [])
})
