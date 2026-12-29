/**
 * Node unit tests for Delete my account (Prompt 775). Stripe and Supabase are
 * mocked: nothing is cancelled or deleted for real.
 * Run: node --test supabase/functions/delete-account/core.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { batches, handle, stripeCancel, type Deps, type Me } from './core.ts'
import { stopCharges } from '../_shared/stopCharges.ts'
import { stripeStandIn, type World } from '../_shared/stripeStandIn.ts'

const UID = '11111111-1111-4111-8111-111111111111'

function deps(me: Partial<Me> | null, over: Partial<Deps> = {}) {
  const log: string[] = []
  const d: Deps = {
    async userFromJwt(jwt) { return jwt === 'good' ? UID : null },
    async profile() {
      return me === null ? null : {
        id: UID, role: 'agent', is_demo: false, billing_exempt: false, billing_status: 'active',
        stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', deleted_at: null, ...me,
      }
    },
    stripeReady: true,
    // Off unless a test says so: everything above the P1272 tests is today's way, unchanged.
    async stops() { return false },
    async stopCharges() { log.push('stop'); return { plans: 0, cards: 0, payments: 0 } },
    async cancelSubscription(id) { log.push(`stripe:${id}`); return 'cancelled' },
    async also() { return [] },
    async files() { return [] },
    async removeFiles(files) { log.push(`files:${files.length}`) },
    async deleteData(id) { log.push(`data:${id}`); return { deleted: true } },
    async removePhoto(id) { log.push(`photo:${id}`) },
    async deleteLogin(id) { log.push(`login:${id}`) },
    ...over,
  }
  return { d, log }
}

const req = (body: unknown, jwt = 'good', method = 'POST') =>
  new Request('https://x/functions/v1/delete-account', {
    method, headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  })

test('signed out, wrong method and no DELETE are refused; nothing runs', async () => {
  const { d, log } = deps({})
  assert.equal((await handle(req({ confirm: 'DELETE' }, 'bad'), d)).status, 401)
  assert.equal((await handle(req({}, 'good', 'GET'), d)).status, 405)
  assert.equal((await handle(req({ confirm: 'delete' }), d)).status, 400)
  assert.equal((await handle(req({}), d)).status, 400)
  assert.deepEqual(log, [])
})

test('the owner can’t delete their account; nothing runs', async () => {
  const { d, log } = deps({ role: 'admin', is_owner: true })
  const res = await handle(req({ confirm: 'DELETE' }), d)
  assert.equal(res.status, 403)
  assert.deepEqual(log, [])
})

test('P1017: an admin who isn’t the owner deletes their account (no Stripe)', async () => {
  const { d, log } = deps({ role: 'admin', is_owner: false, stripe_subscription_id: null, billing_status: 'none' })
  const res = await handle(req({ confirm: 'DELETE' }), d)
  assert.equal(res.status, 200)
  assert.deepEqual(log, [`data:${UID}`, `photo:${UID}`, `login:${UID}`])
})

test('P1017: the last admin is refused with a clear message', async () => {
  const { d } = deps({ role: 'admin', is_owner: false, stripe_subscription_id: null }, {
    async deleteData() { throw new Error('This is the last admin, so it can\'t be deleted') },
  })
  const res = await handle(req({ confirm: 'DELETE' }), d)
  assert.equal(res.status, 409)
  assert.match((await res.json()).error, /last admin/)
})

test('P1017: the login delete (which frees the email) is tried twice', async () => {
  let n = 0
  const { d } = deps({ role: 'fulfillment', stripe_subscription_id: null }, {
    async deleteLogin() { n += 1; if (n === 1) throw new Error('blip') },
  })
  assert.equal((await handle(req({ confirm: 'DELETE' }), d)).status, 200)
  assert.equal(n, 2)
})

test('billed agent: plan cancelled first, then data, photo, login', async () => {
  const { d, log } = deps({})
  const res = await handle(req({ confirm: 'DELETE' }), d)
  assert.equal(res.status, 200)
  assert.equal((await res.json()).plan, 'cancelled')
  assert.deepEqual(log, [`stripe:sub_1`, `data:${UID}`, `photo:${UID}`, `login:${UID}`])
})

test('P1260: their files leave storage before the rows that say where they are', async () => {
  const { d, log } = deps({}, { async files(id) { assert.equal(id, UID); return [{ bucket: 'recruit-files', path: 'a/b/c.pdf' }, { bucket: 'licence-docs', path: 'x/y.jpg' }] } })
  assert.equal((await handle(req({ confirm: 'DELETE' }), d)).status, 200)
  assert.deepEqual(log, ['stripe:sub_1', 'files:2', `data:${UID}`, `photo:${UID}`, `login:${UID}`])
})

test('P1260: files that can’t be listed or removed stop the delete: nothing is left without its address', async () => {
  for (const over of [
    { async files() { throw new Error('down') } },
    { async also() { throw new Error('down') } },
    { async files() { return [{ bucket: 'recruit-files', path: 'a' }] }, async removeFiles() { throw new Error('down') } },
  ] as Partial<Deps>[]) {
    const { d, log } = deps({ role: 'fulfillment' }, over)
    const res = await handle(req({ confirm: 'DELETE' }), d)
    assert.equal(res.status, 502)
    assert.match((await res.json()).error, /Try again in a minute/)
    assert.deepEqual(log, [])
  }
})

test('P1264: the other sign-in of two joined portals goes too, and a hiccup on one doesn’t keep the other', async () => {
  const two = '22222222-2222-4222-8222-222222222222'
  const { d, log } = deps({ role: 'agent', stripe_subscription_id: null }, { async also(id) { assert.equal(id, UID); return [two] } })
  assert.equal((await handle(req({ confirm: 'DELETE' }), d)).status, 200)
  assert.deepEqual(log, [`data:${UID}`, `photo:${UID}`, `login:${UID}`, `login:${two}`])
  const gone: string[] = []
  const stuck = deps({ role: 'agent', stripe_subscription_id: null }, { async also() { return [two] }, async deleteLogin(id) { if (id === UID) throw new Error('auth'); gone.push(id) } })
  assert.equal((await handle(req({ confirm: 'DELETE' }), stuck.d)).status, 200)
  assert.deepEqual(gone, [two])
})

test('P1260: one bucket at a time, 100 files at most', () => {
  const many = Array.from({ length: 205 }, (_, i) => ({ bucket: 'recruit-files', path: `p${i}` }))
  const got = batches([...many, { bucket: 'licence-docs', path: 'l' }])
  assert.deepEqual(got.map(([b, p]) => [b, p.length]), [['recruit-files', 100], ['recruit-files', 100], ['recruit-files', 5], ['licence-docs', 1]])
  assert.deepEqual(batches([]), [])
})

test('Stripe failing means nothing is deleted', async () => {
  const { d, log } = deps({}, { async cancelSubscription() { throw new Error('boom') } })
  const res = await handle(req({ confirm: 'DELETE' }), d)
  assert.equal(res.status, 502)
  assert.deepEqual(log, [])
  const off = deps({}, { stripeReady: false })
  assert.equal((await handle(req({ confirm: 'DELETE' }), off.d)).status, 503)
  assert.deepEqual(off.log, [])
})

test('Fulfillment, comped, sample and plan-less agents skip Stripe', async () => {
  for (const me of [
    { role: 'fulfillment' }, { billing_exempt: true }, { billing_status: 'exempt' },
    { is_demo: true }, { stripe_subscription_id: null }, { billing_status: 'none' },
  ]) {
    const { d, log } = deps(me)
    const res = await handle(req({ confirm: 'DELETE' }), d)
    assert.equal(res.status, 200, JSON.stringify(me))
    assert.ok(!log.some(l => l.startsWith('stripe:')), JSON.stringify(me))
    assert.ok(log.includes(`data:${UID}`) && log.includes(`login:${UID}`))
  }
})

test('already deleted is fine and does nothing again', async () => {
  const { d, log } = deps({ deleted_at: '2026-10-17T00:00:00Z' })
  const res = await handle(req({ confirm: 'DELETE' }), d)
  assert.equal(res.status, 200)
  assert.equal((await res.json()).already, true)
  assert.deepEqual(log, [])
})

test('a photo or login hiccup after the data is gone still answers ok', async () => {
  const { d, log } = deps({ role: 'fulfillment' }, {
    async removePhoto() { throw new Error('storage') },
    async deleteLogin() { throw new Error('auth') },
  })
  assert.equal((await handle(req({ confirm: 'DELETE' }), d)).status, 200)
  assert.deepEqual(log, [`data:${UID}`])
  const bad = deps({ role: 'fulfillment' }, { async deleteData() { throw new Error('db') } })
  assert.equal((await handle(req({ confirm: 'DELETE' }), bad.d)).status, 500)
  assert.ok(!bad.log.some(l => l.startsWith('login:')))
})

test('stripeCancel: DELETE now; missing or already-cancelled counts as gone', async () => {
  const seen: { url: string; method?: string; auth?: string }[] = []
  const mk = (status: number, body: unknown) => (async (url: any, init: any) => {
    seen.push({ url: String(url), method: init?.method, auth: init?.headers?.Authorization })
    return new Response(JSON.stringify(body), { status })
  }) as typeof fetch
  assert.equal(await stripeCancel('sk_test', 'sub_9', mk(200, { status: 'canceled' })), 'cancelled')
  assert.equal(seen[0].url, 'https://api.stripe.com/v1/subscriptions/sub_9')
  assert.equal(seen[0].method, 'DELETE')
  assert.equal(seen[0].auth, 'Bearer sk_test')
  assert.equal(await stripeCancel('k', 's', mk(404, { error: { code: 'resource_missing' } })), 'gone')
  assert.equal(await stripeCancel('k', 's', mk(400, { error: { message: 'This subscription is already canceled.' } })), 'gone')
  await assert.rejects(stripeCancel('k', 's', mk(500, { error: { type: 'api_error' } })))
})

// ── P1272: nobody is charged after they delete ──────────────────────────────────────────────────────────────────────
// The switch on (407), run against the stand-in Stripe: what's left there is what could still be charged.
const now = () => Math.floor(Date.now() / 1000)
function live(me: Partial<Me>, w: World, over: Partial<Deps> = {}) {
  const x = stripeStandIn(w)
  const { d, log } = deps(me, {
    async stops() { return true },
    async stopCharges(at) { log.push('stop'); return stopCharges(x.stripe, at) },
    ...over,
  })
  const left = () => ({
    plans: (w.subscriptions ?? []).filter(s => !['canceled', 'incomplete_expired'].includes(s.status)).length + (w.schedules ?? []).filter(s => ['not_started', 'active'].includes(s.status)).length,
    cards: (w.cards ?? []).filter(c => c.customer).length,
    waiting: (w.payments ?? []).filter(p => /^requires_/.test(p.status)).length,
  })
  return { d, log, x, left }
}
const NOTHING = { plans: 0, cards: 0, waiting: 0 }
const cus = 'cus_1'
const DONE = [`data:${UID}`, 'stop', `photo:${UID}`, `login:${UID}`]
// Each way somebody pays us, as Stripe holds it. Only the old plan is a Stripe subscription: the rest are our own timers
// charging the saved card, so for them the card is what has to come off.
const PLANS: [string, Partial<Me>, () => World][] = [
  ['the old monthly plan', { stripe_subscription_id: 'sub_1' }, () => ({ subscriptions: [{ id: 'sub_1', customer: cus, status: 'active' }], cards: [{ id: 'pm_1', customer: cus }] })],
  ['the old plan, changing to a smaller one next month', { stripe_subscription_id: 'sub_1' }, () => ({ subscriptions: [{ id: 'sub_1', customer: cus, status: 'active' }], schedules: [{ id: 'sched_1', customer: cus, status: 'active', subscription: 'sub_1' }], cards: [{ id: 'pm_1', customer: cus }] })],
  ['the old plan, behind on it', { stripe_subscription_id: 'sub_1', billing_status: 'past_due' }, () => ({ subscriptions: [{ id: 'sub_1', customer: cus, status: 'past_due' }], cards: [{ id: 'pm_1', customer: cus }] })],
  ['the Dialer', { stripe_subscription_id: null, billing_status: 'none' }, () => ({ cards: [{ id: 'pm_1', customer: cus }], payments: [{ id: 'pi_1', customer: cus, status: 'succeeded', created: now() - 86400 }] })],
  ['fresh leads, the card declined last night', { stripe_subscription_id: null }, () => ({ cards: [{ id: 'pm_1', customer: cus }], payments: [{ id: 'pi_1', customer: cus, status: 'requires_payment_method', created: now() - 40000 }] })],
  ['a team they run', { stripe_subscription_id: null, billing_status: 'none' }, () => ({ cards: [{ id: 'pm_1', customer: cus }, { id: 'pm_2', customer: cus }] })],
  ['a sign-up window left open', { stripe_subscription_id: null, billing_status: 'none' }, () => ({ payments: [{ id: 'pi_1', customer: cus, status: 'requires_payment_method', created: now() - 60 }] })],
  ['a plan on an account we made free later', { billing_exempt: true, stripe_subscription_id: 'sub_1' }, () => ({ subscriptions: [{ id: 'sub_1', customer: cus, status: 'active' }], cards: [{ id: 'pm_1', customer: cus }] })],
]

test('P1272: whatever they pay for, nothing is left at Stripe to charge before their data goes', async () => {
  for (const [what, me, w] of PLANS) {
    const t = live(me, w())
    let atData: any = null
    const wipe = t.d.deleteData
    t.d.deleteData = async id => { atData = t.left(); return wipe(id) }
    const res = await handle(req({ confirm: 'DELETE' }), t.d)
    assert.equal(res.status, 200, what)
    assert.deepEqual(atData, NOTHING, what)
    assert.deepEqual(t.log, ['stop', ...DONE], what)
    assert.equal((await res.json()).plan, w().subscriptions ? 'cancelled' : 'none', what)
    assert.deepEqual(t.x.billed, [], what)
  }
})

test('P1272: no plan and no card means no call to Stripe at all, even with Stripe not set up', async () => {
  for (const role of ['agent', 'fulfillment']) {
    const t = live({ role, stripe_customer_id: null, stripe_subscription_id: null, billing_status: 'none' }, {}, { stripeReady: false })
    assert.equal((await handle(req({ confirm: 'DELETE' }), t.d)).status, 200)
    assert.deepEqual(t.log, [`data:${UID}`, `photo:${UID}`, `login:${UID}`])
    assert.deepEqual(t.x.calls, [])
  }
})

test('P1272: Stripe failing at any single call means nothing is deleted, it says so, and trying again works', async () => {
  for (const [what, me, w] of PLANS) {
    const clean = live(me, w())
    await stopCharges(clean.x.stripe, { customer: cus, subscription: me.stripe_subscription_id ?? null })
    const calls = [...clean.x.calls]
    for (let n = 1; n <= calls.length; n++) {
      let down = true
      const t = live(me, { ...w(), before: c => { if (down && c.n === n) throw new TypeError('fetch failed') } })
      const res = await handle(req({ confirm: 'DELETE' }), t.d)
      assert.equal(res.status, 502, `${what}, call ${n}: ${calls[n - 1]}`)
      assert.match((await res.json()).error, /^Couldn’t stop your charges, so nothing was deleted\. Try again in a minute\.$/)
      assert.deepEqual(t.log, ['stop'], `${what}, call ${n}: nothing after it ran`)
      down = false
      assert.equal((await handle(req({ confirm: 'DELETE' }), t.d)).status, 200)
      assert.deepEqual(t.left(), NOTHING, `${what}, second try`)
    }
  }
})

test('P1272: no Stripe key, or not knowing whether it’s on for them: nothing is deleted', async () => {
  const off = live({}, {}, { stripeReady: false })
  const res = await handle(req({ confirm: 'DELETE' }), off.d)
  assert.equal(res.status, 503)
  assert.match((await res.json()).error, /nothing was deleted/)
  assert.deepEqual(off.log, [])
  const lost = live({}, {}, { async stops() { throw new Error('down') } })
  assert.equal((await handle(req({ confirm: 'DELETE' }), lost.d)).status, 502)
  assert.deepEqual(lost.log, [])
})

test('P1272: a payment that started between Stripe and the delete is stopped by the look after it', async () => {
  const w: World = { cards: [{ id: 'pm_1', customer: cus }], payments: [] }
  const t = live({ stripe_subscription_id: null }, w)
  const wipe = t.d.deleteData
  t.d.deleteData = async id => { w.cards!.push({ id: 'pm_new', customer: cus }); w.payments!.push({ id: 'pi_new', customer: cus, status: 'requires_action', created: now() }); return wipe(id) }
  assert.equal((await handle(req({ confirm: 'DELETE' }), t.d)).status, 200)
  assert.deepEqual(t.left(), NOTHING)
  // Stripe going down for that look changes nothing for them: the database already refuses every new charge.
  let gone = false
  const u = live({ stripe_subscription_id: null }, { cards: [{ id: 'pm_1', customer: cus }], before: () => { if (gone) throw new TypeError('fetch failed') } })
  const wipe2 = u.d.deleteData
  u.d.deleteData = async id => { gone = true; return wipe2(id) }
  assert.equal((await handle(req({ confirm: 'DELETE' }), u.d)).status, 200)
  assert.deepEqual(u.log, ['stop', ...DONE])
})

test('P1272: charges stopped but the delete itself failed: it says which half is done', async () => {
  for (const over of [{ async files() { throw new Error('down') } }, { async deleteData() { throw new Error('db') } }] as Partial<Deps>[]) {
    const t = live({ stripe_subscription_id: null }, { cards: [{ id: 'pm_1', customer: cus }] }, over)
    const res = await handle(req({ confirm: 'DELETE' }), t.d)
    assert.ok(res.status >= 500)
    assert.equal((await res.json()).error, 'Your charges are stopped, but your account isn’t deleted yet. Try again in a minute.')
    assert.ok(!t.log.some(l => l.startsWith('login:')))
  }
})

test('P1272: the last admin is refused before anything at Stripe is touched; any other admin’s card goes after', async () => {
  const last = live({ role: 'admin', stripe_subscription_id: null }, { cards: [{ id: 'pm_1', customer: cus }] }, { async deleteData() { throw new Error('This is the last admin, so it can\'t be deleted') } })
  assert.equal((await handle(req({ confirm: 'DELETE' }), last.d)).status, 409)
  assert.deepEqual([last.log, last.left().cards], [[], 1])
  const other = live({ role: 'admin', stripe_subscription_id: null }, { cards: [{ id: 'pm_1', customer: cus }] })
  assert.equal((await handle(req({ confirm: 'DELETE' }), other.d)).status, 200)
  assert.deepEqual([other.log, other.left().cards], [DONE, 0])
})

test('P1272: the switch off is today’s way: the card stays and only the plan ends', async () => {
  const t = live({}, { subscriptions: [{ id: 'sub_1', customer: cus, status: 'active' }], cards: [{ id: 'pm_1', customer: cus }] }, { async stops() { return false } })
  assert.equal((await handle(req({ confirm: 'DELETE' }), t.d)).status, 200)
  assert.deepEqual(t.log, ['stripe:sub_1', `data:${UID}`, `photo:${UID}`, `login:${UID}`])
  assert.deepEqual(t.x.calls, [])
})
