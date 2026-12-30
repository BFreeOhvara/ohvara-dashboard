// P1283 — somebody twice in one Eterna update, a name that's short for a leader's, Retention before it's read, Pay's one line, and
// where the "sign the bot in again" alert may go. The database half: supabase/tests/p1283_finish.sql
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planDrop, shortFor, tidyRows, whoIs } from './lib/door1237.js'
import { planPolicies } from './lib/doorPolicies1240.js'
import { coverOf, listOf } from './lib/pay1243.js'
import { nextStep, readAge, retentionFacts } from './lib/retention1270.js'
import { outLink, safeLink, toItem } from './lib/notifications.js'
import { handle } from '../supabase/functions/eterna-door/core.js'

const D = '2026-12-29', row = (name, x) => ({ name, npn: null, phone: null, email: null, ...x }), onb = (name, status, at, x) => row(name, { onb: status ? { status, at } : null, ...x })
const P = [{ id: '1', name: 'Pat Page', npn: '20010001', carriers: [], eterna: null }, { id: '2', name: 'Tia Macias', carriers: [], as: ['tia macias'] }]
const plan = (type, rows, x) => planDrop({ type, day: D, got: rows.length, total: null, rows }, { people: P, ...x })

test('onboarding: the furthest real step wins, Invalid only when there’s nothing else, in any order', () => {
  const l = [onb('Pat Page', 'Invalid', '2026-12-26', { npn: '20010001' }), onb('Pat Page', 'Onboarding Complete', '2026-12-26', { npn: '20010001' }), onb('Pat Page', 'Invalid', '2026-12-26', { npn: '20010001' })]
  for (const rows of [l, [...l].reverse(), [l[1], l[0], l[2]]]) { const p = plan('onboarding', rows); assert.deepEqual([p.items.length, p.items[0].row.onb.status, p.twice], [1, 'Onboarding Complete', 2]); assert.equal(p.items[0].row.also, undefined) }
  assert.equal(tidyRows('onboarding', [l[0], l[2]])[0].onb.status, 'Invalid')
  assert.equal(tidyRows('onboarding', [onb('A B', 'Invalid', '2026-12-28'), onb('A B', 'Deferred Agents', '2026-12-01')])[0].onb.status, 'Deferred Agents')
  assert.equal(tidyRows('onboarding', [onb('A B', null), onb('A B', 'Invalid', '2026-12-01')])[0].onb.status, 'Invalid')
})
test('contracting: per carrier the newest date wins, whichever row it’s on', () => {
  const c = (name, status, at = null) => ({ name, status, at }), [r, ...more] = tidyRows('contracting', [
    row('A B', { npn: '20010005', states: ['TX'], program: null, cars: [c('Ethos', 'Completed', '2026-12-20'), c('Americo', 'Sent to Carrier', '2026-12-01'), c('NLG', 'Partial')] }),
    row('A B', { email: 'a@b.co', states: null, program: 'Spark', cars: [c('Ethos', 'Rejected', '2026-12-10'), c('Americo', 'Completed', '2026-12-22'), c('NLG', 'Completed'), c('SBLI', 'Sent to Carrier', '2026-11-01')] })])
  assert.equal(more.length, 0); assert.deepEqual(Object.fromEntries(r.cars.map(x => [x.name, x.status])), { Ethos: 'Completed', Americo: 'Completed', NLG: 'Completed', SBLI: 'Sent to Carrier' })
  assert.deepEqual([r.npn, r.email, r.program, r.states], ['20010005', 'a@b.co', 'Spark', ['TX']])
})
test('calls: one row a person, the one with the most calls', () => {
  const c = n => row('Tia Macias', { calls: { calls: n, subs: 1 } }), p = plan('calls', [c(4), c(31), c(null)])
  assert.deepEqual([p.items.length, p.items[0].row.calls.calls], [1, 31])
})
test('the same license number under two spellings is one person, found by either', () => {
  const p = plan('onboarding', [onb('Tia MaciasTrejo', 'Approved', '2026-12-20', { npn: '20010002' }), onb('Tia Macias', 'Invalid', '2026-12-26', { npn: '20010002' })])
  assert.deepEqual([p.items.length, p.items[0]?.p, p.items[0]?.row.onb.status, p.others.length], [1, '2', 'Approved', 0])
})
test('never put together by a guess: other emails stay apart, two numbers for one person are asked', () => {
  assert.equal(tidyRows('calls', [row('A B', { email: 'a@x.co' }), row('A B', { email: 'b@x.co' })]).length, 2)
  assert.equal(tidyRows('calls', [row('A B', { npn: '20010001' }), row('A B', { npn: '20010002' }), row('A B')]).length, 3)
  const p = planDrop({ type: 'onboarding', day: D, got: 2, total: null, rows: [onb('Pat Page', 'Approved', null, { npn: '20010001' }), onb('Pat Paige', 'Invalid', null, { npn: '20019999', email: 'p@x.co' })] }, { people: [{ ...P[0], email: 'p@x.co' }] })
  assert.deepEqual([p.items.map(i => i.p), p.asks.map(a => [a.npn, a.options])], [['1'], [['20019999', ['1']]]], 'P1289: the row with their own number is them, the other one is asked')
})
test('a name short for a leader’s is asked with the leader in it, and so is their exact name while they have no row; anybody else comes in (P1289)', () => {
  assert.ok(shortFor('Roos Sainval', 'Roosens Sainval')); assert.ok(shortFor('Roosens M Sainval', 'Roos Sainval')); assert.ok(!shortFor('Roos Sainval', 'Rosa Sainval')); assert.ok(!shortFor('Roos Sainval', 'Roosens Smith')); assert.ok(!shortFor('Tyje Christmas', 'Tyje Elias')); assert.ok(!shortFor('R Sainval', 'Roos Sainval'))
  const x = { team: [{ id: 'L1', name: 'Roos Sainval' }, { id: 'L2', name: 'Nate Hester' }] }
  const p = plan('onboarding', [onb('Roosens Sainval', 'Approved', null), onb('Nate Hester', 'Approved', null), onb('Zed Zed', 'Approved', null), onb('Ivy Gone', 'Invalid', null)], x)
  assert.deepEqual([p.asks.map(a => [a.name, a.options, a.who]), p.others.map(o => o.name), p.items.map(i => i.new?.name)], [[['Roosens Sainval', [], ['L1']], ['Nate Hester', [], ['L2']]], ['Ivy Gone'], ['Zed Zed']])
  assert.deepEqual(whoIs(onb('Nate Hester', 'Approved', null, { npn: '20010077' }), P, [], { team: [{ id: 'L2', name: 'Nate Hester', npn: '20010077' }] }), { acc: 'L2' }, 'the same license number: their own row starts, nobody is asked')
  assert.equal(plan('onboarding', [onb('Roosens Sainval', 'Approved', null)], { ...x, answers: [{ key: 'roosens sainval', npn: null, person_id: null }] }).asks.length, 0, 'a leader said no once')
  const r = { agent: 'Roosens Sainval', npn: null, num: 'A100', first: 'Ann', last1: 'B', car: 'Ethos', word: 'PENDING', cls: 'pending' }, q = planPolicies({ day: D, got: 2, total: null, rows: [r, { ...r, num: 'A101' }] }, { people: P, known: [], ...x })
  assert.deepEqual([q.asks.length, q.asks[0].who, q.strangers, q.items.length, q.others.length], [1, ['L1'], 2, 0, 0])
})
test('Retention: how old it is goes by the policies, and only an admin gets a next step', () => {
  const d = { read: { policies: null, calls: '2026-12-29T13:00:00Z', list: true }, people: [], items: [], goals: {}, month: '2026-12', today: D }
  assert.equal(readAge(d).at, null); assert.equal(readAge({ read: { ...d.read, policies: '2026-12-26T13:00:00Z' } }, Date.parse('2026-12-29T14:00:00Z')).days, 3)
  assert.match(retentionFacts(d).eterna_last_read, /^never/); assert.equal(nextStep(d), null); assert.equal(nextStep({ next: { wait: 0, stopped: false } }), null)
  assert.match(nextStep({ next: { wait: 2, stopped: true } }).say, /^2 updates are waiting/); assert.equal(nextStep({ next: { wait: 0, stopped: true, chat: 'x' } }).out, 'x')
})
test('Pay: where the numbers come from is said once, while something open isn’t checked or there is no deal yet (P1284)', () => {
  const i = (carrier, x) => ({ kind: 'own', state: 'pending', how: 'expected', carrier, est: { net: 5, grid: true }, ...x }), ok = i('Birch', { est: { net: 5, checked: true } }), fit = [{ carrier: 'Birch', ok: true, grid: true }, { carrier: 'Cedar', ok: false, grid: true }]
  assert.deepEqual(coverOf({ fit, any: true, items: [i('Cedar'), ok] }), { have: ['Birch'] })
  for (const items of [[ok], [i('Cedar', { how: 'out' })], [i('Cedar', { how: 'paid' })], [i('Cedar', { kind: 'override' })], [i('Cedar', { state: 'twice' })], []]) assert.equal(coverOf({ fit, any: true, items }), null)
  // no deal yet: the first look still says it
  assert.deepEqual(coverOf({ fit, any: false, items: [] }), { have: ['Birch'] }); assert.equal(coverOf({ fit: [], any: false, items: [] }), null); assert.equal(coverOf(null), null)
  assert.deepEqual([listOf(['A']), listOf(['A', 'B']), listOf(['A', 'B', 'C'])], ['A', 'A and B', 'A, B and C'])
})
test('an alert may open a Grok bot’s chat and nothing else outside', () => {
  const chat = 'https://grok.com/bot/00000000-0000-4000-8000-000000000000'
  assert.equal(outLink(chat), chat); for (const bad of ['https://grok.com.evil.co/bot/00000000-0000-4000-8000-000000000000', `${chat}?x=1`, 'javascript:alert(1)', '//grok.com', '/agent', null]) assert.equal(outLink(bad), null)
  assert.equal(safeLink(chat), null); assert.equal(toItem({ id: 1, type: 'eterna_stop', title: 'x', link: chat, created_at: `${D}T12:00:00Z` }, 'admin').to, chat)
})
test('too many ideas: the bot hears why, not a 500', async () => {
  const send = out => handle({ rpc: async f => (f === 'door_open' ? { team: 't', on: true, day: D } : out), over: async () => false }, { auth: `Bearer edoor_${'a'.repeat(64)}`, raw: JSON.stringify({ type: 'ideas', rows: [{ title: 'Improver: x', saw: 'something' }] }), ip: '1' })
  assert.deepEqual(await send({ error: 'Improver may send 10 ideas a day' }), { status: 429, body: { error: 'Improver may send 10 ideas a day' } }); assert.equal((await send({ ok: true })).status, 200)
})
