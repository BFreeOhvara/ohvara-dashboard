/**
 * P1272 — nothing at Stripe can charge somebody who deleted their account. Run against a small stand-in Stripe that
 * follows its docs (stripeStandIn.ts): no real Stripe, no real card.
 * Run: node --test supabase/functions/_shared/stopCharges.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { endPayment, stopCharges } from './stopCharges.ts'
import { stripeStandIn, type World } from './stripeStandIn.ts'

const NOW = Date.parse('2026-12-29T12:00:00Z')
const DAY = 86400
const s = NOW / 1000
const C = 'cus_1'
const at = { customer: C, subscription: null }
const running = (w: World) => ({
  plans: (w.subscriptions ?? []).filter(x => x.customer === C && x.status !== 'canceled').length + (w.schedules ?? []).filter(x => ['not_started', 'active'].includes(x.status)).length,
  cards: (w.cards ?? []).filter(x => x.customer === C).length,
  waiting: (w.payments ?? []).filter(x => x.customer === C && /^requires_/.test(x.status) && !x.invoice).length,
})
const full = (): World => ({
  schedules: [{ id: 'sched_1', customer: C, status: 'active', subscription: 'sub_2' }, { id: 'sched_2', customer: C, status: 'not_started', subscription: null }, { id: 'sched_old', customer: C, status: 'released', subscription: null }],
  subscriptions: [{ id: 'sub_1', customer: C, status: 'active' }, { id: 'sub_2', customer: C, status: 'active' }, { id: 'sub_3', customer: C, status: 'past_due' }, { id: 'sub_4', customer: C, status: 'incomplete_expired' }, { id: 'sub_other', customer: 'cus_2', status: 'active' }],
  cards: [{ id: 'pm_1', customer: C }, { id: 'pm_2', customer: C }, { id: 'pm_other', customer: 'cus_2' }],
  payments: [
    { id: 'pi_wait', customer: C, status: 'requires_action', created: s - DAY },
    { id: 'pi_declined', customer: C, status: 'requires_payment_method', created: s - 3 * DAY },
    { id: 'pi_hold', customer: C, status: 'requires_capture', created: s - 60 },
    { id: 'pi_paid', customer: C, status: 'succeeded', created: s - 2 * DAY },
    { id: 'pi_going', customer: C, status: 'processing', created: s - 30 },
    { id: 'pi_bill', customer: C, status: 'requires_payment_method', created: s - DAY, invoice: 'in_1' },
    { id: 'pi_old', customer: C, status: 'requires_payment_method', created: s - 90 * DAY },
    { id: 'pi_other', customer: 'cus_2', status: 'requires_action', created: s - DAY },
  ],
})

test('every plan ends, every card comes off, every waiting payment is cancelled; nobody else’s is touched', async () => {
  const x = stripeStandIn(full())
  const done = await stopCharges(x.stripe, at, NOW)
  assert.deepEqual(done, { plans: 4, cards: 2, payments: 3 })
  assert.deepEqual(running(x.w), { plans: 1, cards: 0, waiting: 1 })   // sub_4 ran out by itself; pi_old is 90 days old
  assert.equal(x.w.subscriptions!.find(q => q.id === 'sub_4').status, 'incomplete_expired')
  assert.equal(x.w.subscriptions!.find(q => q.id === 'sub_other').status, 'active')
  assert.equal(x.w.cards!.find(q => q.id === 'pm_other').customer, 'cus_2')
  assert.equal(x.w.payments!.find(q => q.id === 'pi_other').status, 'requires_action')
  assert.equal(x.w.payments!.find(q => q.id === 'pi_paid').status, 'succeeded', 'no refund for time already paid')
  assert.deepEqual(x.billed, [], 'no last bill and no credit for ending a plan')
})

test('cards come off after the plans and before the payments, so nothing new can start behind it', async () => {
  const x = stripeStandIn(full())
  await stopCharges(x.stripe, at, NOW)
  const first = (p: RegExp) => x.calls.findIndex(c => p.test(c)), last = (p: RegExp) => x.calls.length - 1 - [...x.calls].reverse().findIndex(c => p.test(c))
  assert.ok(last(/DELETE subscriptions/) < first(/detach/))
  assert.ok(last(/detach/) < first(/GET payment_intents/))
})

test('twice is fine: the second time there’s nothing left to stop', async () => {
  const x = stripeStandIn(full())
  await stopCharges(x.stripe, at, NOW)
  assert.deepEqual(await stopCharges(x.stripe, at, NOW), { plans: 0, cards: 0, payments: 0 })
})

test('the plan we have on file ends even when there’s no customer, and one that’s over already is fine', async () => {
  const x = stripeStandIn({ subscriptions: [{ id: 'sub_9', customer: 'cus_9', status: 'active' }] })
  assert.deepEqual(await stopCharges(x.stripe, { customer: null, subscription: 'sub_9' }, NOW), { plans: 1, cards: 0, payments: 0 })
  assert.deepEqual(await stopCharges(x.stripe, { customer: null, subscription: 'sub_9' }, NOW), { plans: 0, cards: 0, payments: 0 })
  assert.deepEqual(x.calls, ['DELETE subscriptions/sub_9', 'DELETE subscriptions/sub_9'])
})

test('a customer Stripe doesn’t know has nothing to stop', async () => {
  const x = stripeStandIn({})
  assert.deepEqual(await stopCharges(async (method, path) => { const e: any = await x.stripe(method, 'nothing/here').catch(q => q); e.code = 'resource_missing'; e.status = 400; throw e }, { customer: 'cus_gone', subscription: 'sub_gone' }, NOW), { plans: 0, cards: 0, payments: 0 })
})

test('hundreds of payments: every page is read', async () => {
  const payments = Array.from({ length: 250 }, (_, i) => ({ id: `pi_${i}`, customer: C, status: i % 50 === 49 ? 'requires_action' : 'succeeded', created: s - i * 60 }))
  const x = stripeStandIn({ payments, cards: Array.from({ length: 7 }, (_, i) => ({ id: `pm_${i}`, customer: C })), pageSize: 100 })
  assert.deepEqual(await stopCharges(x.stripe, at, NOW), { plans: 0, cards: 7, payments: 5 })
  assert.equal(x.calls.filter(c => c === 'GET payment_intents').length, 3)
})

test('Stripe down at any single step: it throws, and running it again finishes the job', async () => {
  const clean = stripeStandIn(full())
  await stopCharges(clean.stripe, at, NOW)
  for (let n = 1; n <= clean.calls.length; n++) {
    let down = true
    const x = stripeStandIn({ ...full(), before: c => { if (down && c.n === n) throw new TypeError('fetch failed') } })
    await assert.rejects(stopCharges(x.stripe, at, NOW), /fetch failed/, `step ${n}: ${clean.calls[n - 1]}`)
    down = false
    await stopCharges(x.stripe, at, NOW)
    assert.deepEqual(running(x.w), { plans: 1, cards: 0, waiting: 1 }, `step ${n}`)
  }
})

test('Stripe says no: what’s really going on is read back, never guessed from its words', async () => {
  // The words have "cancel" in them, but the plan is still running: the delete has to wait.
  const x = stripeStandIn({ subscriptions: [{ id: 'sub_1', customer: C, status: 'active' }] })
  const says = (status: string) => async (method: string, path: string, params?: any) => {
    if (method === 'DELETE') { x.w.subscriptions![0].status = status; const e: any = await x.stripe('GET', 'nope').catch(q => q); e.status = 400; e.code = 'x'; e.message = 'You can’t cancel this right now'; throw e }
    return x.stripe(method as any, path, params)
  }
  await assert.rejects(stopCharges(says('active') as any, at, NOW), /can’t cancel/)
  x.w.subscriptions![0].status = 'active'
  assert.deepEqual(await stopCharges(says('canceled') as any, at, NOW), { plans: 0, cards: 0, payments: 0 })
})

test('a payment that goes through in the same second is left alone and reported as it is', async () => {
  for (const became of ['succeeded', 'processing']) {
    const x = stripeStandIn({ payments: [{ id: 'pi_1', customer: C, status: 'requires_action', created: s }], before: (c, w) => { if (/cancel$/.test(c.path)) w.payments![0].status = became } })
    assert.equal(await endPayment(x.stripe, { id: 'pi_1', status: 'requires_action' }), became)
    const y = stripeStandIn({ payments: [{ id: 'pi_1', customer: C, status: 'requires_action', created: s }], before: (c, w) => { if (/cancel$/.test(c.path)) w.payments![0].status = became } })
    assert.deepEqual(await stopCharges(y.stripe, at, NOW), { plans: 0, cards: 0, payments: 0 })
  }
})
