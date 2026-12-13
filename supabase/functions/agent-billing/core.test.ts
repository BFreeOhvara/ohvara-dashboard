/**
 * Node unit tests for agent-billing's Policy Servicing + inbound spend. Stripe and
 * Supabase are mocked: every Stripe call is recorded, none leaves the machine.
 * Run: node --test supabase/functions/agent-billing/core.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { configure, handle } from './core.ts'
import { activeCents, aboutText, estimateCount } from '../../../src/lib/billingInbound.js'

const AGENT = '33333333-3333-4333-8333-333333333333'
const NOW = Date.parse('2026-10-30T15:00:00Z')
const SETTINGS = {
  id: 1,
  agent_billing_weekly_cents: 29900,
  inbound_est_cents_live_call: 5500,
  inbound_est_cents_booked_appt: 9000,
  inbound_min_weekly_cents: 5000,
  inbound_spend_presets: [10000, 25000, 50000],
}

// A small stand-in for the Supabase client: enough for the chains core.ts uses.
function fakeAdmin(profile: any, spend: any[] = []) {
  const db: Record<string, any[]> = {
    app_settings: [{ ...SETTINGS }],
    profiles: [profile],
    agent_inbound_spend: spend,
    agent_inbound_spend_log: [],
  }
  const writes: { table: string; op: string; row: any }[] = []
  const rpcs: { name: string; args: any }[] = []
  const from = (table: string) => {
    const filters: [string, unknown][] = []
    const rows = () => db[table].filter(r => filters.every(([k, v]) => r[k] === v))
    const q: any = {
      select() { return q },
      eq(k: string, v: unknown) { filters.push([k, v]); return q },
      order() { return q },
      limit() { return q },
      single: async () => ({ data: rows()[0] ?? null, error: rows()[0] ? null : { message: 'no row' } }),
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then(ok: any) { return Promise.resolve({ data: rows(), error: null }).then(ok) },
      insert: async (row: any) => { writes.push({ table, op: 'insert', row }); db[table].push(row); return { error: null } },
      upsert: async (row: any) => {
        writes.push({ table, op: 'upsert', row })
        const i = db[table].findIndex(r => r.agent_id === row.agent_id && r.inbound_type === row.inbound_type)
        if (i >= 0) db[table][i] = row
        else db[table].push(row)
        return { error: null }
      },
      update(patch: any) {
        writes.push({ table, op: 'update', row: patch })
        return { eq: async () => { Object.assign(db[table][0], patch); return { error: null } } }
      },
    }
    return q
  }
  return {
    db, writes, rpcs,
    client: { from, rpc: async (name: string, args: any) => { rpcs.push({ name, args }); return { error: null } }, auth: { getUser: async () => ({ data: { user: { id: AGENT, email: 'a@example.com' } } }) } } as any,
  }
}

type Call = { method: string; path: string; form: URLSearchParams; headers: Record<string, string> }

// Answers from `routes` (first matching "METHOD path" wins); anything else is a
// test failure, so an unexpected Stripe call can't pass quietly.
function fakeStripe(routes: Record<string, (call: Call) => any> = {}) {
  const calls: Call[] = []
  const fetchFn = (async (url: string, init: any) => {
    const u = new URL(url)
    const path = u.pathname.replace('/v1/', '')
    const call: Call = { method: init.method, path, form: new URLSearchParams(init.body?.toString() ?? u.search), headers: init.headers }
    calls.push(call)
    const route = routes[`${init.method} ${path}`]
    if (!route) throw new Error(`unexpected Stripe call: ${init.method} ${path}`)
    const out = route(call)
    if (out?.__error) return new Response(JSON.stringify({ error: out.__error }), { status: out.__status ?? 400 })
    return new Response(JSON.stringify(out), { status: 200 })
  }) as unknown as typeof fetch
  return { calls, fetchFn }
}

const req = (body: unknown) => new Request('https://x.test/agent-billing', {
  method: 'POST', headers: { Authorization: 'Bearer jwt' }, body: JSON.stringify(body),
})

async function call(admin: any, stripe: ReturnType<typeof fakeStripe>, body: unknown, key: string | undefined = 'sk_test_x') {
  configure({ stripeKey: key, publishableKey: 'pk_test_x', fetch: stripe.fetchFn, now: () => NOW })
  const res = await handle(req(body), admin.client)
  return { status: res.status, body: await res.json() }
}

const agent = (over: Record<string, unknown> = {}) => ({
  id: AGENT, role: 'agent', email: 'a@example.com', full_name: 'A', billing_exempt: false, billing_status: 'active',
  stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', billing_grace_until: null, ...over,
})
const comped = () => agent({ billing_exempt: true, billing_status: 'exempt', stripe_customer_id: null, stripe_subscription_id: null })

const SERVICING = { id: 'si_serv', quantity: 1, metadata: {}, price: { id: 'price_s', unit_amount: 29900, metadata: { line: 'servicing' }, product: 'ohvara_line_servicing' } }
const OLD_TIER = { id: 'si_old', quantity: 1, metadata: {}, price: { id: 'price_old', unit_amount: 35000, metadata: { tier: 'standard' }, product: 'prod_old', nickname: 'Standard' } }
const LIVE_CALL = { id: 'si_lc', quantity: 1, metadata: { line: 'live_call' }, price: { id: 'price_lc', unit_amount: 10000, metadata: {}, product: 'ohvara_line_live_call' } }

const sub = (items: any[], over: Record<string, unknown> = {}) => ({
  id: 'sub_1', customer: 'cus_1', status: 'active', cancel_at_period_end: false, current_period_end: 1793000000,
  metadata: { profile_id: AGENT }, schedule: null, items: { data: items }, ...over,
})

const spendRow = (type: string, cents: number, paused = false) => ({ agent_id: AGENT, inbound_type: type, weekly_cents: cents, paused, updated_at: '2026-10-29T00:00:00Z' })
const logs = (a: any) => a.writes.filter((w: any) => w.table === 'agent_inbound_spend_log')
const posts = (s: ReturnType<typeof fakeStripe>) => s.calls.filter(c => c.method !== 'GET')

// The Stripe routes every happy-path inbound_set needs.
function stripeFor(current: any, extra: Record<string, (c: Call) => any> = {}) {
  return fakeStripe({
    'GET subscriptions/sub_1': () => current,
    'GET products/ohvara_line_live_call': () => ({ id: 'ohvara_line_live_call', active: true }),
    'GET products/ohvara_line_booked_appointment': () => ({ id: 'ohvara_line_booked_appointment', active: true }),
    'POST subscriptions/sub_1': () => current,
    ...extra,
  })
}

// ── inbound_get ─────────────────────────────────────────────────────────────

test('inbound_get: comped gets a normal 200 with no Stripe call', async () => {
  const a = fakeAdmin(comped())
  const s = fakeStripe()
  const r = await call(a, s, { action: 'inbound_get' })
  assert.equal(r.status, 200)
  assert.equal(s.calls.length, 0)
  assert.deepEqual(r.body, {
    configured: true, comped: true, billed: false, subscribed: true, mode: 'test',
    min_weekly_cents: 5000, presets: [10000, 25000, 50000],
    estimate_cents: { live_call: 5500, booked_appointment: 9000 },
    types: [
      { type: 'live_call', label: 'Live Calls', weekly_cents: 0, paused: false, estimate_count: 0 },
      { type: 'booked_appointment', label: 'Booked Appointments', weekly_cents: 0, paused: false, estimate_count: 0 },
    ],
  })
})

test('inbound_get: billed agent reads the live subscription and floors the estimate', async () => {
  const a = fakeAdmin(agent(), [spendRow('live_call', 25000), spendRow('booked_appointment', 8999, true)])
  const s = stripeFor(sub([SERVICING]))
  const r = await call(a, s, { action: 'inbound_get' })
  assert.equal(r.status, 200)
  assert.equal(r.body.subscribed, true)
  assert.equal(r.body.billed, true)
  assert.deepEqual(r.body.types.map((t: any) => [t.weekly_cents, t.paused, t.estimate_count]), [[25000, false, 4], [8999, true, 0]])
  assert.equal(posts(s).length, 0)
})

test('inbound_get: a live key reports live and a dead subscription is not subscribed', async () => {
  const a = fakeAdmin(agent())
  const s = fakeStripe({
    'GET subscriptions/sub_1': () => sub([SERVICING], { status: 'canceled' }),
    'GET subscriptions': () => ({ data: [] }),
  })
  const r = await call(a, s, { action: 'inbound_get' }, 'sk_live_x')
  assert.equal(r.status, 200)
  assert.equal(r.body.mode, 'live')
  assert.equal(r.body.subscribed, false)
})

test('inbound_get: Stripe not configured answers configured:false', async () => {
  const a = fakeAdmin(agent())
  const s = fakeStripe()
  const r = await call(a, s, { action: 'inbound_get' }, '')
  assert.equal(r.status, 200)
  assert.equal(r.body.configured, false)
  assert.equal(r.body.mode, 'test')
  assert.equal(r.body.subscribed, false)
  assert.equal(s.calls.length, 0)
})

// ── inbound_set refusals ────────────────────────────────────────────────────

test('inbound_set: a live key refuses with 403 before any Stripe call or write', async () => {
  const a = fakeAdmin(agent())
  const s = fakeStripe()
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false }, 'sk_live_x')
  assert.equal(r.status, 403)
  assert.equal(r.body.error, 'Lead spend is test mode only for now.')
  assert.equal(s.calls.length, 0)
  assert.equal(a.writes.length, 0)
})

test('inbound_set: a restricted live key is refused too', async () => {
  const a = fakeAdmin(agent())
  const s = fakeStripe()
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false }, 'rk_live_x')
  assert.equal(r.status, 403)
  assert.equal(s.calls.length, 0)
})

test('inbound_set: comped answers 409 with no Stripe call, on a test or live key', async () => {
  for (const key of ['sk_test_x', 'sk_live_x']) {
    const a = fakeAdmin(comped())
    const s = fakeStripe()
    const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false }, key)
    assert.equal(r.status, 409)
    assert.equal(r.body.error, "Your account isn't billed.")
    assert.equal(s.calls.length, 0)
    assert.equal(a.writes.length, 0)
  }
})

test('inbound_set: bad input is 400 with no Stripe call or write', async () => {
  const bad = [
    { type: 'lead', weekly_cents: 10000, paused: false },
    { type: 'toString', weekly_cents: 10000, paused: false },
    { weekly_cents: 10000, paused: false },
    { type: 'live_call', weekly_cents: '10000', paused: false },
    { type: 'live_call', weekly_cents: 10000.5, paused: false },
    { type: 'live_call', weekly_cents: -1, paused: false },
    { type: 'live_call', weekly_cents: 1, paused: false },
    { type: 'live_call', weekly_cents: 4999, paused: false },
    { type: 'live_call', weekly_cents: 100000000, paused: false },
    { type: 'live_call', paused: false },
    { type: 'live_call', weekly_cents: 10000, paused: 'yes' },
  ]
  for (const b of bad) {
    const a = fakeAdmin(agent())
    const s = fakeStripe()
    const r = await call(a, s, { action: 'inbound_set', ...b })
    assert.equal(r.status, 400, JSON.stringify(b))
    assert.equal(typeof r.body.error, 'string')
    assert.equal(s.calls.length, 0)
    assert.equal(a.writes.length, 0)
  }
})

test('inbound_set: billed agent with no live subscription is told to start servicing', async () => {
  const a = fakeAdmin(agent({ stripe_customer_id: null, stripe_subscription_id: null }))
  const s = fakeStripe()
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false })
  assert.equal(r.status, 409)
  assert.equal(r.body.error, 'Start Policy Servicing first.')
  assert.equal(s.calls.length, 0)
  assert.equal(a.writes.length, 0)
})

test('inbound_set: Stripe not configured is the same 409, no Stripe call', async () => {
  const a = fakeAdmin(agent())
  const s = fakeStripe()
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false }, '')
  assert.equal(r.status, 409)
  assert.equal(r.body.error, 'Start Policy Servicing first.')
  assert.equal(s.calls.length, 0)
})

// ── inbound_set writes ──────────────────────────────────────────────────────

test('inbound_set: first spend adds one item with inline price_data, no proration, and logs', async () => {
  const a = fakeAdmin(agent())
  const s = stripeFor(sub([SERVICING]))
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 11000, paused: false })
  assert.equal(r.status, 200)

  const [post] = posts(s)
  assert.equal(posts(s).length, 1)
  assert.equal(post.path, 'subscriptions/sub_1')
  assert.deepEqual(Object.fromEntries(post.form), {
    'items[0][price_data][currency]': 'usd',
    'items[0][price_data][product]': 'ohvara_line_live_call',
    'items[0][price_data][unit_amount]': '11000',
    'items[0][price_data][recurring][interval]': 'week',
    'items[0][quantity]': '1',
    'items[0][metadata][line]': 'live_call',
    proration_behavior: 'none',
  })
  assert.ok(post.headers['Idempotency-Key'])

  assert.deepEqual(logs(a).map((w: any) => w.row), [{
    agent_id: AGENT, inbound_type: 'live_call', old_cents: 0, new_cents: 11000, old_paused: false, new_paused: false,
  }])
  assert.equal(a.db.agent_inbound_spend[0].weekly_cents, 11000)
  assert.deepEqual(r.body.types[0], { type: 'live_call', label: 'Live Calls', weekly_cents: 11000, paused: false, estimate_count: 2 })
  assert.equal(r.body.subscribed, true)
})

test('inbound_set: a changed amount updates the same item, never the servicing item', async () => {
  const a = fakeAdmin(agent(), [spendRow('live_call', 10000)])
  const s = stripeFor(sub([LIVE_CALL, SERVICING]))
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 25000, paused: false })
  assert.equal(r.status, 200)
  const form = posts(s)[0].form
  assert.equal(form.get('items[0][id]'), 'si_lc')
  assert.equal(form.get('items[0][price_data][unit_amount]'), '25000')
  assert.equal(form.get('proration_behavior'), 'none')
  assert.ok(![...form.values()].includes('si_serv'))
})

test('inbound_set: spend 0 removes the item and logs it', async () => {
  const a = fakeAdmin(agent(), [spendRow('live_call', 10000)])
  const s = stripeFor(sub([LIVE_CALL, SERVICING]))
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 0, paused: false })
  assert.equal(r.status, 200)
  assert.deepEqual(Object.fromEntries(posts(s)[0].form), {
    'items[0][id]': 'si_lc', 'items[0][deleted]': 'true', proration_behavior: 'none',
  })
  assert.deepEqual(logs(a).map((w: any) => [w.row.old_cents, w.row.new_cents]), [[10000, 0]])
  assert.equal(a.db.agent_inbound_spend[0].weekly_cents, 0)
})

test('inbound_set: paused removes the item but keeps the amount', async () => {
  const a = fakeAdmin(agent(), [spendRow('live_call', 10000)])
  const s = stripeFor(sub([LIVE_CALL, SERVICING]))
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: true })
  assert.equal(r.status, 200)
  assert.equal(posts(s)[0].form.get('items[0][deleted]'), 'true')
  assert.deepEqual(r.body.types[0], { type: 'live_call', label: 'Live Calls', weekly_cents: 10000, paused: true, estimate_count: 1 })
  assert.deepEqual(logs(a).map((w: any) => [w.row.old_paused, w.row.new_paused]), [[false, true]])
})

test('inbound_set: a repeat changes nothing, in Stripe or the log', async () => {
  const a = fakeAdmin(agent(), [spendRow('live_call', 10000)])
  const s = stripeFor(sub([SERVICING, LIVE_CALL]))
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false })
  assert.equal(r.status, 200)
  assert.equal(posts(s).length, 0)
  assert.equal(a.writes.length, 0)
})

test('inbound_set: zero with nothing there is a no-op', async () => {
  const a = fakeAdmin(agent())
  const s = stripeFor(sub([SERVICING]))
  const r = await call(a, s, { action: 'inbound_set', type: 'booked_appointment', weekly_cents: 0, paused: false })
  assert.equal(r.status, 200)
  assert.equal(posts(s).length, 0)
  assert.equal(a.writes.length, 0)
})

test('inbound_set: a duplicate item is removed while setting the amount', async () => {
  const dup = { ...LIVE_CALL, id: 'si_lc2' }
  const a = fakeAdmin(agent(), [spendRow('live_call', 10000)])
  const s = stripeFor(sub([SERVICING, LIVE_CALL, dup]))
  await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false })
  const form = posts(s)[0].form
  assert.equal(form.get('items[0][id]'), 'si_lc2')
  assert.equal(form.get('items[0][deleted]'), 'true')
  assert.equal(form.get('items[1][id]'), 'si_lc')
})

test('inbound_set: a pending schedule is released before items change', async () => {
  const a = fakeAdmin(agent())
  const s = stripeFor(sub([SERVICING], { schedule: 'sub_sched_1' }), {
    'GET subscription_schedules/sub_sched_1': () => ({ id: 'sub_sched_1', status: 'active' }),
    'POST subscription_schedules/sub_sched_1/release': () => ({ id: 'sub_sched_1' }),
  })
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false })
  assert.equal(r.status, 200)
  assert.deepEqual(posts(s).map(c => c.path), ['subscription_schedules/sub_sched_1/release', 'subscriptions/sub_1'])
})

test('inbound_set: no change means the schedule is left alone', async () => {
  const a = fakeAdmin(agent(), [spendRow('live_call', 10000)])
  const s = stripeFor(sub([SERVICING, LIVE_CALL], { schedule: 'sub_sched_1' }))
  await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false })
  assert.equal(s.calls.filter(c => c.path.startsWith('subscription_schedules')).length, 0)
})

test('inbound_set: if Stripe fails nothing is written', async () => {
  const a = fakeAdmin(agent())
  const s = stripeFor(sub([SERVICING]), { 'POST subscriptions/sub_1': () => ({ __error: { type: 'api_error', message: 'nope' }, __status: 500 }) })
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false })
  assert.equal(r.status, 502)
  assert.equal(a.writes.length, 0)
})

test('inbound_set: an agent on an old tier price keeps it', async () => {
  const a = fakeAdmin(agent())
  const s = stripeFor(sub([OLD_TIER]))
  await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false })
  const form = posts(s)[0].form
  assert.equal(posts(s).length, 1)
  assert.ok(![...form.values()].includes('si_old'))
  assert.ok(![...form.values()].includes('price_old'))
})

// ── overview ────────────────────────────────────────────────────────────────

const invoice = (over: Record<string, unknown> = {}) => ({
  id: 'in_1', status: 'paid', created: 1792000000, amount_paid: 51900, amount_due: 51900,
  hosted_invoice_url: 'https://h', invoice_pdf: 'https://p',
  lines: { data: [
    { amount: 22000, price: { metadata: {}, product: 'ohvara_line_live_call' }, metadata: { profile_id: AGENT } },
    { amount: 29900, price: { metadata: { line: 'servicing' }, product: 'ohvara_line_servicing' }, metadata: {} },
  ] },
  ...over,
})

function overviewStripe(current: any, invoices: any[] = [invoice()]) {
  return fakeStripe({
    'GET subscriptions/sub_1': () => current,
    'GET customers/cus_1': () => ({ id: 'cus_1', invoice_settings: { default_payment_method: 'pm_1' } }),
    'GET payment_methods/pm_1': () => ({ id: 'pm_1', customer: 'cus_1', type: 'card', card: { brand: 'visa', last4: '4242', exp_month: 1, exp_year: 2030 } }),
    'GET invoices': () => ({ data: invoices }),
  })
}

test('overview: comped gets a read-only 200 with no Stripe call', async () => {
  const a = fakeAdmin(comped(), [spendRow('live_call', 11000)])
  const s = fakeStripe()
  const r = await call(a, s, { action: 'overview' })
  assert.equal(r.status, 200)
  assert.equal(s.calls.length, 0)
  assert.equal(a.writes.length, 0)
  assert.deepEqual(r.body.servicing, { price_cents: 29900, status: 'active', next_charge_at: null, comped: true })
  assert.equal(r.body.next_charge_cents, 0)
  assert.deepEqual(r.body.invoices, [])
  assert.equal(r.body.inbound[0].estimate_count, 2)
})

test('overview: Stripe not configured answers configured:false', async () => {
  const a = fakeAdmin(agent())
  const s = fakeStripe()
  const r = await call(a, s, { action: 'overview' }, '')
  assert.equal(r.status, 200)
  assert.equal(r.body.configured, false)
  assert.equal(r.body.subscription, null)
  assert.equal(s.calls.length, 0)
})

test('overview: next charge is servicing plus unpaused inbound, whatever the item order', async () => {
  const a = fakeAdmin(agent(), [spendRow('live_call', 10000), spendRow('booked_appointment', 25000, true)])
  const s = overviewStripe(sub([LIVE_CALL, SERVICING]))
  const r = await call(a, s, { action: 'overview' })
  assert.equal(r.status, 200)
  assert.equal(r.body.configured, true)
  assert.equal(r.body.servicing.price_cents, 29900)
  assert.equal(r.body.servicing.status, 'active')
  assert.equal(r.body.servicing.comped, false)
  assert.equal(r.body.servicing.next_charge_at, new Date(1793000000 * 1000).toISOString())
  assert.equal(r.body.next_charge_cents, 39900)
  assert.equal(r.body.subscription.plan.name, 'Policy Servicing')
  assert.equal(r.body.subscription.plan.weekly_cents, 29900)
  assert.equal(r.body.subscription.scheduled, null)
  assert.equal(r.body.card.last4, '4242')
  assert.equal(r.body.publishable_key, 'pk_test_x')
})

test('overview: a set-to-cancel subscription has no next charge', async () => {
  const a = fakeAdmin(agent(), [spendRow('live_call', 10000)])
  const s = overviewStripe(sub([SERVICING, LIVE_CALL], { cancel_at_period_end: true }))
  const r = await call(a, s, { action: 'overview' })
  assert.equal(r.body.next_charge_cents, 0)
  assert.equal(r.body.servicing.next_charge_at, null)
  assert.equal(r.body.servicing.status, 'canceled')
  assert.equal(r.body.subscription.cancel_at_period_end, true)
})

test('overview: an old tier price shows as the servicing line at its own amount', async () => {
  const a = fakeAdmin(agent())
  const s = overviewStripe(sub([LIVE_CALL, OLD_TIER]))
  const r = await call(a, s, { action: 'overview' })
  assert.equal(r.body.servicing.price_cents, 35000)
  assert.equal(r.body.subscription.plan.name, 'Policy Servicing')
  assert.equal(r.body.next_charge_cents, 35000)
  assert.equal(posts(s).length, 0)
})

test('overview: invoice lines are labelled by tag or product, not position', async () => {
  const a = fakeAdmin(agent())
  const oldTier = invoice({
    id: 'in_old', amount_paid: 35000,
    lines: { data: [
      { amount: 35000, price: { metadata: { tier: 'standard' }, product: 'prod_old', nickname: 'Standard' }, metadata: {} },
      { amount: 5000, price: { metadata: {}, product: 'ohvara_line_booked_appointment' }, metadata: {} },
    ] },
  })
  const s = overviewStripe(sub([SERVICING]), [invoice(), oldTier, invoice({ id: 'in_draft', status: 'draft' })])
  const r = await call(a, s, { action: 'overview' })
  assert.deepEqual(r.body.invoices.map((i: any) => i.id), ['in_1', 'in_old'])
  const [first, second] = r.body.invoices
  assert.deepEqual(first.lines, [{ label: 'Policy Servicing', amount_cents: 29900 }, { label: 'Live Calls', amount_cents: 22000 }])
  assert.deepEqual(second.lines, [{ label: 'Policy Servicing', amount_cents: 35000 }, { label: 'Booked Appointments', amount_cents: 5000 }])
  assert.equal(first.date, new Date(1792000000 * 1000).toISOString())
  assert.equal(first.created, first.date)
  assert.equal(first.status, 'paid')
  assert.equal(first.amount_cents, 51900)
  assert.equal(first.description, 'Policy Servicing + Live Calls')
})

// ── status + webhook sync ───────────────────────────────────────────────────

test('sync: profile writes never touch billing_tier, and the period comes from the servicing item', async () => {
  const a = fakeAdmin(agent())
  const noTop = { ...sub([LIVE_CALL, { ...OLD_TIER, current_period_end: 1794000000 }]), current_period_end: undefined }
  const s = fakeStripe({ 'GET subscriptions': () => ({ data: [noTop] }) })
  const r = await call(a, s, { action: 'status' })
  assert.equal(r.status, 200)
  const [patch] = a.writes.filter(w => w.table === 'profiles')
  assert.ok(patch)
  assert.ok(!('billing_tier' in patch.row))
  assert.equal(patch.row.billing_current_period_end, new Date(1794000000 * 1000).toISOString())
})

test('sync (P884): a renewed period rolls the waiting tier; the same period does not', async () => {
  const a = fakeAdmin(agent({ billing_current_period_end: new Date(1793000000 * 1000).toISOString() }))
  await call(a, fakeStripe({ 'GET subscriptions': () => ({ data: [sub([SERVICING])] }) }), { action: 'status' })
  assert.equal(a.rpcs.length, 0)
  await call(a, fakeStripe({ 'GET subscriptions': () => ({ data: [sub([SERVICING], { current_period_end: 1795000000 })] }) }), { action: 'status' })
  assert.deepEqual(a.rpcs, [{ name: 'billing_period_rolled', args: { p_agent: AGENT } }])
})

test('sync (P884): a failed renewal starts 3 days of grace', async () => {
  const a = fakeAdmin(agent())
  await call(a, fakeStripe({ 'GET subscriptions': () => ({ data: [sub([SERVICING], { status: 'past_due' })] }) }), { action: 'status' })
  const [patch] = a.writes.filter(w => w.table === 'profiles')
  assert.equal(patch.row.billing_status, 'past_due')
  assert.equal(Date.parse(patch.row.billing_grace_until) - NOW, 72 * 3600e3)
})

// ── checkout + portal ───────────────────────────────────────────────────────

// P933: the weekly checkout is gone; sign-up is plan + card + one charge through lead-spend.
test('checkout (P933): retired, answers 410 and touches no Stripe', async () => {
  const a = fakeAdmin(agent({ billing_status: 'none', stripe_subscription_id: null }))
  const s = fakeStripe({})
  const r = await call(a, s, { action: 'checkout', tier: 'premium' })
  assert.equal(r.status, 410)
  assert.equal(r.body.code, 'checkout_retired')
  assert.equal(s.calls.length, 0)
})

test('setup_card (P933): a new agent with no Stripe customer gets one, then a SetupIntent', async () => {
  const a = fakeAdmin(agent({ billing_status: 'none', stripe_customer_id: null, stripe_subscription_id: null }))
  const s = fakeStripe({
    'POST customers': () => ({ id: 'cus_new' }),
    'POST setup_intents': () => ({ client_secret: 'seti_secret' }),
  })
  const r = await call(a, s, { action: 'setup_card' })
  assert.equal(r.status, 200)
  assert.equal(r.body.client_secret, 'seti_secret')
  assert.equal(s.calls.find(c => c.path === 'customers')!.headers['Idempotency-Key'], `ohvara_customer:${AGENT}`)
  assert.equal(s.calls.find(c => c.path === 'setup_intents')!.form.get('customer'), 'cus_new')
  assert.equal(a.writes.find((w: any) => w.table === 'profiles')!.row.stripe_customer_id, 'cus_new')
})

test('stripe_check (P933): admins only; key mode from the prefix, never the key; missing events listed', async () => {
  const no = await call(fakeAdmin(agent()), fakeStripe({}), { action: 'stripe_check' })
  assert.equal(no.status, 403)
  const a = fakeAdmin(agent({ role: 'admin' }))
  a.db.billing_settings = [{ id: true, live_charging: false, last_webhook_at: '2026-11-09T20:00:00Z', last_webhook_type: 'invoice.paid', last_webhook_live: true, catalog: null }]
  const s = fakeStripe({
    'GET webhook_endpoints': () => ({ data: [{ url: 'https://x.test/functions/v1/agent-billing/webhook', status: 'enabled', livemode: true,
      enabled_events: ['invoice.paid', 'invoice.payment_failed', 'checkout.session.completed'] }] }),
  })
  configure({ stripeKey: 'sk_live_SECRETSECRET', publishableKey: 'pk_live_x', webhookSecret: 'whsec_x', fetch: s.fetchFn, now: () => NOW,
    webhookUrl: 'https://x.test/functions/v1/agent-billing/webhook' })
  const res = await handle(req({ action: 'stripe_check' }), a.client)
  const b = await res.json()
  assert.equal(b.mode, 'live')
  assert.equal(b.key_prefix, 'sk_live_')
  assert.ok(!JSON.stringify(b).includes('SECRET'), 'nothing past the prefix')
  assert.deepEqual(b.endpoint.missing, ['payment_intent.succeeded', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'transfer.reversed'])
  assert.equal(b.last_webhook.type, 'invoice.paid')
  assert.ok(b.todo.some((t: string) => t.includes('transfer.reversed')))
})

test('stripe_catalog (P933): from the final price book; dry run creates nothing, a second apply creates nothing new', async () => {
  const a = fakeAdmin(agent({ role: 'admin' }))
  a.db.billing_price_book = [{ version: 3, status: 'final', book: {
    tiers: [{ key: 'starter', label: 'Starter', monthly_cents: 69900 }, { key: 'growth', label: 'Growth', monthly_cents: 149900 }, { key: 'pro', label: 'Pro', monthly_cents: 299900 }],
    lead_fee_rate: 0.12, servicing_only_cents: 49900, servicing_step_cents: 20000, servicing_step_clients: 100, setup: { fee_cents: 29900 } } }]
  const made: Record<string, any> = {}
  const prices: any[] = []
  const s = fakeStripe({})
  const route = (c: any) => {
    if (c.method === 'GET' && c.path.startsWith('products/')) return made[c.path.slice(9)] ?? { __error: { code: 'resource_missing' }, __status: 404 }
    if (c.method === 'GET' && c.path === 'prices') { const k = c.form.get('lookup_keys[0]'); return { data: prices.filter(p => p.lookup_key === k) } }
    if (c.method === 'POST' && c.path === 'products') { made[c.form.get('id')] = { id: c.form.get('id') }; return made[c.form.get('id')] }
    if (c.method === 'POST' && c.path === 'prices') {
      const p = { id: `price_${prices.length}`, lookup_key: c.form.get('lookup_key'), unit_amount: Number(c.form.get('unit_amount')), recurring: c.form.get('recurring[interval]') ? { interval: c.form.get('recurring[interval]') } : null }
      prices.push(p); return p
    }
    throw new Error('unexpected')
  }
  const fetchFn = (async (url: string, init: any) => {
    const u = new URL(url)
    const c = { method: init.method, path: u.pathname.replace('/v1/', ''), form: new URLSearchParams(init.body?.toString() ?? u.search) }
    s.calls.push(c as any)
    const out = route(c)
    return new Response(JSON.stringify(out?.__error ? { error: out.__error } : out), { status: out?.__status ?? 200 })
  }) as unknown as typeof fetch
  configure({ stripeKey: 'sk_test_x', publishableKey: 'pk_test_x', fetch: fetchFn, now: () => NOW })
  const dry = await (await handle(req({ action: 'stripe_catalog' }), a.client)).json()
  assert.equal(dry.apply, false)
  assert.equal(dry.to_create, 9)
  assert.equal(s.calls.filter(c => c.method === 'POST').length, 0, 'a dry run creates nothing')
  assert.deepEqual(dry.items.filter((i: any) => i.cents).map((i: any) => [i.lookup, i.cents]), [
    ['ohvara_setup_v3', 29900], ['ohvara_plan_starter_v3', 69900], ['ohvara_plan_growth_v3', 149900], ['ohvara_plan_pro_v3', 299900],
    ['ohvara_plan_servicing_v3', 49900], ['ohvara_servicing_extra_v3', 20000]])
  const first = await (await handle(req({ action: 'stripe_catalog', apply: true }), a.client)).json()
  assert.equal(first.to_create, 9)
  assert.equal(prices.length, 6)
  const again = await (await handle(req({ action: 'stripe_catalog', apply: true }), a.client)).json()
  assert.equal(again.to_create, 0, 'idempotent')
  assert.equal(prices.length, 6)
  assert.ok(a.rpcs.some(r => r.name === 'billing_catalog_saved' && r.args.p_mode === 'test'))
})

test('portal (P1160): the hosted Stripe page is gone; cards are changed in the portal', async () => {
  const s = fakeStripe({})
  const r = await call(fakeAdmin(agent()), s, { action: 'portal' })
  assert.equal(r.status, 410)
  assert.equal(r.body.code, 'portal_retired')
  assert.equal(s.calls.length, 0, 'no billing.stripe.com session is made')
})

test('the removed plan actions are unknown, and comped is still refused on the rest', async () => {
  for (const action of ['preview_change', 'change_plan', 'cancel_change']) {
    const r = await call(fakeAdmin(agent()), fakeStripe(), { action })
    assert.equal(r.status, 400)
  }
  const r = await call(fakeAdmin(comped()), fakeStripe(), { action: 'cancel' })
  assert.equal(r.status, 409)
  assert.equal(r.body.error, "Your account isn't billed.")
})

// ── group 1: the amount rules (fills the gaps in "bad input is 400") ────────

test('inbound_set: anything from 1 cent to one below the minimum is refused, naming the minimum', async () => {
  for (const cents of [1, 2500, 4999]) {
    const a = fakeAdmin(agent())
    const s = fakeStripe()
    const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: cents, paused: false })
    assert.equal(r.status, 400, `${cents} cents`)
    assert.equal(r.body.error, 'The weekly minimum is $50.00, or 0 for none.')
    assert.equal(s.calls.length, 0)
    assert.equal(a.writes.length, 0)
  }
})

test('inbound_set: exactly the minimum is accepted and sent to Stripe as that amount', async () => {
  const a = fakeAdmin(agent())
  const s = stripeFor(sub([SERVICING]))
  const r = await call(a, s, { action: 'inbound_set', type: 'booked_appointment', weekly_cents: 5000, paused: false })
  assert.equal(r.status, 200)
  assert.equal(posts(s).length, 1)
  assert.equal(posts(s)[0].form.get('items[0][price_data][unit_amount]'), '5000')
  assert.equal(a.db.agent_inbound_spend[0].weekly_cents, 5000)
})

test('inbound_set: 0 is accepted even though it is under the minimum', async () => {
  const a = fakeAdmin(agent(), [spendRow('live_call', 10000)])
  const s = stripeFor(sub([SERVICING, LIVE_CALL]))
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 0, paused: false })
  assert.equal(r.status, 200)
  assert.equal(r.body.types[0].weekly_cents, 0)
})

test('inbound_set: the minimum comes from settings, not from the code', async () => {
  const a = fakeAdmin(agent())
  a.db.app_settings[0].inbound_min_weekly_cents = 7500
  const s = stripeFor(sub([SERVICING]))
  const low = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 5000, paused: false })
  assert.equal(low.status, 400)
  assert.equal(low.body.error, 'The weekly minimum is $75.00, or 0 for none.')
  assert.equal(posts(s).length, 0)
  const ok = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 7500, paused: false })
  assert.equal(ok.status, 200)
  assert.equal(posts(s)[0].form.get('items[0][price_data][unit_amount]'), '7500')
})

test('inbound_set: each real change writes exactly one log row, a repeat writes none', async () => {
  const a = fakeAdmin(agent())
  const at250 = { ...LIVE_CALL, price: { ...LIVE_CALL.price, unit_amount: 25000 } }
  const steps: [string, any[], Record<string, unknown>, number][] = [
    ['set 110', [SERVICING], { weekly_cents: 11000, paused: false }, 1],
    ['raise to 250', [SERVICING, LIVE_CALL], { weekly_cents: 25000, paused: false }, 2],
    ['repeat 250', [SERVICING, at250], { weekly_cents: 25000, paused: false }, 2],
    ['pause', [SERVICING, at250], { weekly_cents: 25000, paused: true }, 3],
    ['clear to 0', [SERVICING], { weekly_cents: 0, paused: false }, 4],
  ]
  for (const [label, items, change, total] of steps) {
    const r = await call(a, stripeFor(sub(items)), { action: 'inbound_set', type: 'live_call', ...change })
    assert.equal(r.status, 200, label)
    assert.equal(logs(a).length, total, label)
  }
  assert.deepEqual(logs(a).map((w: any) => [w.row.old_cents, w.row.new_cents, w.row.old_paused, w.row.new_paused]), [
    [0, 11000, false, false], [11000, 25000, false, false], [25000, 25000, false, true], [25000, 0, true, false],
  ])
})

test('inbound_set: pausing one type leaves the other type and its amount alone', async () => {
  const a = fakeAdmin(agent(), [spendRow('live_call', 10000), spendRow('booked_appointment', 25000)])
  const BOOKED = { id: 'si_ba', quantity: 1, metadata: { line: 'booked_appointment' }, price: { id: 'price_ba', unit_amount: 25000, metadata: {}, product: 'ohvara_line_booked_appointment' } }
  const s = stripeFor(sub([SERVICING, LIVE_CALL, BOOKED]))
  const r = await call(a, s, { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: true })
  assert.equal(r.status, 200)
  const ids = [...posts(s)[0].form.entries()].filter(([k]) => k.endsWith('[id]')).map(([, v]) => v)
  assert.deepEqual(ids, ['si_lc'])
  assert.deepEqual(r.body.types.map((t: any) => [t.type, t.weekly_cents, t.paused]), [['live_call', 10000, true], ['booked_appointment', 25000, false]])
})

// ── group 8: the estimate and the next charge, checked against the panel helper ──

test('estimate_count is floor(weekly cents / the estimate from settings), per type', async () => {
  const table: [string, number, number][] = [
    ['live_call', 5499, 0], ['live_call', 5500, 1], ['live_call', 10999, 1], ['live_call', 11000, 2], ['live_call', 25000, 4],
    ['booked_appointment', 8999, 0], ['booked_appointment', 9000, 1], ['booked_appointment', 17999, 1], ['booked_appointment', 50000, 5],
  ]
  for (const [type, cents, want] of table) {
    const a = fakeAdmin(comped(), [spendRow(type, cents)])
    const r = await call(a, fakeStripe(), { action: 'inbound_get' })
    const row = r.body.types.find((t: any) => t.type === type)
    const estimate = r.body.estimate_cents[type]
    assert.equal(row.estimate_count, want, `${type} ${cents}`)
    assert.equal(row.estimate_count, Math.floor(cents / estimate), `${type} ${cents} floor`)
    assert.equal(row.estimate_count, estimateCount(cents, estimate), `${type} ${cents} helper agrees`)
  }
})

test('estimate_count follows the estimate in settings when it changes', async () => {
  const a = fakeAdmin(comped(), [spendRow('live_call', 25000)])
  a.db.app_settings[0].inbound_est_cents_live_call = 2000
  const r = await call(a, fakeStripe(), { action: 'inbound_get' })
  assert.equal(r.body.estimate_cents.live_call, 2000)
  assert.equal(r.body.types[0].estimate_count, 12)
  assert.equal(aboutText(r.body.types[0].estimate_count), 'about 12 a week')
})

test('the panel says "about N a week" for the server count, and "less than 1 a week" under one', async () => {
  const a = fakeAdmin(comped(), [spendRow('live_call', 25000), spendRow('booked_appointment', 5000)])
  const r = await call(a, fakeStripe(), { action: 'inbound_get' })
  assert.deepEqual(r.body.types.map((t: any) => aboutText(t.estimate_count)), ['about 4 a week', 'less than 1 a week'])
})

test('overview: next_charge_cents is servicing plus the helper\'s active (unpaused) inbound', async () => {
  const cases: [any[], number][] = [
    [[spendRow('live_call', 10000), spendRow('booked_appointment', 25000, true)], 29900 + 10000],
    [[spendRow('live_call', 10000), spendRow('booked_appointment', 25000)], 29900 + 35000],
    [[spendRow('live_call', 10000, true), spendRow('booked_appointment', 25000, true)], 29900],
    [[], 29900],
  ]
  for (const [rows, want] of cases) {
    const got = await call(fakeAdmin(agent(), rows), stripeFor(sub([SERVICING])), { action: 'inbound_get' })
    const ov = await call(fakeAdmin(agent(), rows), overviewStripe(sub([SERVICING])), { action: 'overview' })
    assert.equal(ov.body.next_charge_cents, want)
    assert.equal(ov.body.next_charge_cents, ov.body.servicing.price_cents + activeCents(got.body))
  }
})

// ── group 9 (the words the server sends back; the file scan is in sourceScan.test.ts) ──

test('wording: no answer the server gives names Meta, Google, Facebook, tiers or per-call pricing', async () => {
  const banned = /\b(Meta|Facebook)\b|Google(?! Pay)|\bper (call|appointment|booking)\b|\b(Standard|Premium) plan\b|\btier\b/i
  const seen: string[] = []
  const say = async (admin: any, s: ReturnType<typeof fakeStripe>, body: unknown, key?: string) => {
    const texts: string[] = []
    JSON.stringify((await call(admin, s, body, key)).body, (_k, v) => { if (typeof v === 'string') texts.push(v); return v })
    seen.push(texts.join(' | '))
  }
  const set = { action: 'inbound_set', type: 'live_call', weekly_cents: 10000, paused: false }
  await say(fakeAdmin(agent()), fakeStripe(), set, 'sk_live_x')
  await say(fakeAdmin(comped()), fakeStripe(), set)
  await say(fakeAdmin(agent({ stripe_customer_id: null, stripe_subscription_id: null })), fakeStripe(), set)
  await say(fakeAdmin(agent()), fakeStripe(), { ...set, weekly_cents: 100 })
  await say(fakeAdmin(agent()), fakeStripe(), { ...set, type: 'lead' })
  await say(fakeAdmin(agent()), fakeStripe(), { action: 'inbound_set', type: 'live_call', weekly_cents: 1.5 })
  await say(fakeAdmin(comped()), fakeStripe(), { action: 'inbound_get' })
  await say(fakeAdmin(agent(), [spendRow('live_call', 10000)]), overviewStripe(sub([SERVICING, LIVE_CALL])), { action: 'overview' })
  assert.equal(seen.length, 8)
  for (const text of seen) assert.doesNotMatch(text, banned, text)
})

// ── group 7: the servicing price follows app_settings, whatever the amount is ──

// P933: the two checkout-made servicing price tests went with the weekly checkout.

test('servicing price: the overview fallback and the comped line show the settings amount', async () => {
  const a = fakeAdmin(comped())
  a.db.app_settings[0].agent_billing_weekly_cents = 31900
  const r = await call(a, fakeStripe(), { action: 'overview' })
  assert.equal(r.body.servicing.price_cents, 31900)
})

// ── P1160: payment methods managed in the portal ───────────────────────────
const PM = (id: string, last4: string) => ({ id, type: 'card', customer: 'cus_1', card: { brand: 'visa', last4, exp_month: 8, exp_year: 2028 } })

test('methods (P1160): the saved cards and which one renewals use', async () => {
  const s = fakeStripe({
    'GET customers/cus_1': () => ({ id: 'cus_1', invoice_settings: { default_payment_method: 'pm_b' } }),
    'GET customers/cus_1/payment_methods': () => ({ data: [PM('pm_a', '1111'), PM('pm_b', '4242')] }),
  })
  const r = await call(fakeAdmin(agent()), s, { action: 'methods' })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body.methods.map((m: any) => [m.label, m.default]), [['Visa ending 1111', false], ['Visa ending 4242', true]])
  assert.equal(s.calls.find(c => c.path === 'customers/cus_1/payment_methods')!.form.get('type'), 'card')
})

test('method_remove (P1160): removing the default moves renewals to the other card first, then detaches', async () => {
  let def = 'pm_b'
  const s = fakeStripe({
    'GET customers/cus_1': () => ({ id: 'cus_1', invoice_settings: { default_payment_method: def } }),
    'GET customers/cus_1/payment_methods': () => ({ data: def === 'pm_a' ? [PM('pm_a', '1111')] : [PM('pm_a', '1111'), PM('pm_b', '4242')] }),
    'POST customers/cus_1': c => { def = c.form.get('invoice_settings[default_payment_method]')!; return { id: 'cus_1' } },
    'POST payment_methods/pm_b/detach': () => ({ id: 'pm_b' }),
  })
  const a = fakeAdmin(agent())
  const r = await call(a, s, { action: 'method_remove', payment_method: 'pm_b' })
  assert.equal(r.status, 200)
  assert.equal(def, 'pm_a')
  const order = s.calls.filter(c => c.method === 'POST').map(c => c.path)
  assert.deepEqual(order, ['customers/cus_1', 'payment_methods/pm_b/detach'], 'default moved before the card goes')
  assert.ok(a.rpcs.some(x => x.name === 'billing_card_saved' && x.args.p_label === 'Visa ending 1111'))
})

test('method_remove (P1160): a card on someone else\'s account is refused, nothing detached', async () => {
  const s = fakeStripe({
    'GET customers/cus_1': () => ({ id: 'cus_1', invoice_settings: { default_payment_method: 'pm_a' } }),
    'GET customers/cus_1/payment_methods': () => ({ data: [PM('pm_a', '1111')] }),
  })
  const r = await call(fakeAdmin(agent()), s, { action: 'method_remove', payment_method: 'pm_zzz' })
  assert.equal(r.status, 403)
  assert.ok(!s.calls.some(c => c.path.endsWith('/detach')))
})

test('set_default_card (P1160): the card is recorded for Billing at once', async () => {
  const s = fakeStripe({
    'GET payment_methods/pm_b': () => PM('pm_b', '4242'),
    'POST customers/cus_1': () => ({ id: 'cus_1' }),
    'GET subscriptions': () => ({ data: [] }),
    'GET subscriptions/sub_1': () => ({ __error: { message: 'No such subscription' }, __status: 404 }),
  })
  const a = fakeAdmin(agent({ stripe_subscription_id: null }))
  const r = await call(a, s, { action: 'set_default_card', payment_method: 'pm_b' })
  assert.equal(r.status, 200)
  assert.ok(a.rpcs.some(x => x.name === 'billing_card_saved' && x.args.p_label === 'Visa ending 4242'))
})
