/**
 * Node unit tests for Delete my account (Prompt 775). Stripe and Supabase are
 * mocked: nothing is cancelled or deleted for real.
 * Run: node --test supabase/functions/delete-account/core.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { batches, handle, stripeCancel, type Deps, type Me } from './core.ts'

const UID = '11111111-1111-4111-8111-111111111111'

function deps(me: Partial<Me> | null, over: Partial<Deps> = {}) {
  const log: string[] = []
  const d: Deps = {
    async userFromJwt(jwt) { return jwt === 'good' ? UID : null },
    async profile() {
      return me === null ? null : {
        id: UID, role: 'agent', is_demo: false, billing_exempt: false, billing_status: 'active',
        stripe_subscription_id: 'sub_1', deleted_at: null, ...me,
      }
    },
    stripeReady: true,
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
