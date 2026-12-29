/**
 * Node unit tests for lead-spend with a mocked Stripe and an in-memory store. No real Stripe calls.
 * Run: node --test supabase/functions/lead-spend/core.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle, outcomeOf, runCharges, words, cardOf, suffixOf, productOf, type Charge, type Store } from './core.ts'
import { StripeError, type Stripe } from '../_shared/fulfillmentPayouts.ts'
import { stripeStandIn } from '../_shared/stripeStandIn.ts'

const AGENT = 'a8840000-0000-4000-8000-00000000000a'

const charge = (over: Partial<Charge> = {}): Charge => ({
  id: 'ch1', agent_id: AGENT, key: 'weekly:a:2026-11-16', kind: 'weekly', amount_cents: 47500, attempts: 1,
  stripe_pi: null, week_start: '2026-11-16', note: null, customer: 'cus_a', recheck: false, ...over,
})

function world(claims: Charge[] = [charge()], over: { rpcError?: any; setResult?: any; changeResult?: any; changeError?: any; live?: boolean; signupError?: any; missing?: string[] } = {}) {
  const rpcs: { name: string; args: any }[] = []
  const store: Store = {
    userFromJwt: async jwt => (jwt === 'good' ? AGENT : null),
    cronOk: async s => s === 'cron-secret',
    isAdmin: async id => id === 'admin-1',
    rpc: async (name, args) => {
      rpcs.push({ name, args })
      if (over.rpcError && name === 'lead_spend_set') throw over.rpcError
      if (name === 'lead_spend_claim_charges') return claims.splice(0)
      if (name === 'lead_spend_set') return over.setResult ?? { from: '2026-11-12', charge_id: 'ch1', extra_cents: 30000 }
      if (name === 'lead_spend_retry') return 1
      if (name === 'billing_plan_change') { if (over.changeError) throw over.changeError; return over.changeResult ?? { direction: 'down', next_bill: '2026-12-01' } }
      if (name === 'billing_customer_of') return 'cus_a'
      if (name === 'billing_card_saved') return null
      if (name === 'billing_live_charging') return over.live === true
      if (name === 'billing_signup_start') { if (over.signupError) throw over.signupError; return over.signupResult ?? { charge_id: 'ch1', total_cents: 202200, status: 'due' } }
      if (name === 'billing_product_add') return over.addResult ?? { charge_id: 'pa1', total_cents: 79800, status: 'due' }
      if (name === 'billing_signup_quote') return { total_cents: 202200, fee_cents: 2400 }
      if (name === 'signup_details_missing') return over.missing ?? []
      if (name === 'billing_live_check_start') return { charge_id: 'lc1' }
      if (name === 'billing_charge_refunded') return { refunded_cents: 100 }
      return { status: args.p_status }
    },
  }
  return { store, rpcs, results: () => rpcs.filter(r => r.name === 'lead_spend_charge_result').map(r => r.args) }
}

function fakeStripe(routes: Record<string, (params: any, opts: any) => any>) {
  const calls: { method: string; path: string; params?: any; opts?: any }[] = []
  const stripe: Stripe = async (method, path, params, opts) => {
    calls.push({ method, path, params, opts })
    const r = routes[`${method} ${path}`]
    if (!r) throw new Error(`unexpected Stripe call ${method} ${path}`)
    return r(params, opts)
  }
  return { stripe, calls }
}
const withCard = (pi: any) => fakeStripe({
  'GET customers/cus_a': () => ({ id: 'cus_a', invoice_settings: { default_payment_method: 'pm_1' } }),
  'POST payment_intents': () => pi,
})

const cronReq = (body: any, secret = 'cron-secret') => new Request('https://x.test/lead-spend', {
  method: 'POST', headers: { 'x-ohvara-cron': secret }, body: JSON.stringify(body),
})
const userReq = (body: any, jwt = 'good') => new Request('https://x.test/lead-spend', {
  method: 'POST', headers: { Authorization: `Bearer ${jwt}` }, body: JSON.stringify(body),
})

test('P933: a live key with Live charging off, or no key, charges nothing and touches no Stripe', async () => {
  for (const key of [undefined, 'sk_live_x', 'rk_live_x']) {
    const w = world(); const s = withCard({ id: 'pi_1', status: 'succeeded' })
    const r = await runCharges(w.store, s.stripe, key)
    assert.equal(r.skipped, key ? 'live charging is off' : 'no Stripe key')
    assert.equal(s.calls.length, 0)
    assert.equal(w.rpcs.filter(x => x.name === 'lead_spend_claim_charges').length, 0, 'charges are not even claimed')
  }
})

test('P933: a live key with Live charging on charges, and a livemode PaymentIntent counts as paid', async () => {
  const w = world([charge()], { live: true }); const s = withCard({ id: 'pi_1', status: 'succeeded', livemode: true })
  const r: any = await runCharges(w.store, s.stripe, 'sk_live_x')
  assert.equal(r.charged, 1)
  assert.equal(w.results()[0].p_status, 'paid')
})

test('P933: with Live charging off a stray livemode PaymentIntent is never accepted', () => {
  assert.equal(outcomeOf({ status: 'succeeded', livemode: true }, false).status, 'failed')
  assert.equal(outcomeOf({ status: 'succeeded', livemode: true }, true).status, 'paid')
})

test('P933: sign-up makes the charge and runs it straight away; the answer says paid', async () => {
  const w = world([charge({ id: 'ch1', kind: 'signup', amount_cents: 202200, note: 'Sign-up: setup $299.00 · Growth plan', tier_to: 'growth', setup_cents: 29900, plan_cents: 149900, spend_cents: 20000, fee_cents: 2400 })])
  const s = withCard({ id: 'pi_s', status: 'succeeded' })
  const res = await handle(userReq({ action: 'signup', tier: 'growth', daily_cents: 10000 }), w.store, s.stripe, 'sk_test_x')
  const b = await res.json()
  assert.equal(res.status, 200)
  assert.equal(b.status, 'paid')
  assert.deepEqual(w.rpcs.find(x => x.name === 'billing_signup_start')!.args, { p_tier: 'growth', p_daily_cents: 10000, p_agent: AGENT, p_products: null })
  const pi = s.calls.find(c => c.path === 'payment_intents')!.params
  assert.equal(pi.amount, 202200)
  assert.equal(pi.statement_descriptor_suffix, 'LEADS')
  assert.equal(pi.metadata.product, 'ohvara_signup')
})

test('P933: sign-up refusals come back as codes (test account, no card, already paid)', async () => {
  for (const hint of ['test_account', 'no_card', 'already_paid']) {
    const w = world([], { signupError: { message: 'no', hint } })
    const res = await handle(userReq({ action: 'signup', tier: 'starter', daily_cents: 5000 }), w.store, withCard({}).stripe, 'sk_test_x')
    assert.equal(res.status, 409)
    assert.equal((await res.json()).code, hint)
  }
  const bad = await handle(userReq({ action: 'signup', tier: 'Gold plan!', daily_cents: 5000 }), world([]).store, null, 'sk_test_x')
  assert.equal(bad.status, 400)
})

test('P941: a lead plan is never charged while sign-up details are missing; Servicing only skips the check', async () => {
  const w = world([], { missing: ['states', 'hours'] })
  const res = await handle(userReq({ action: 'signup', tier: 'growth', daily_cents: 10000 }), w.store, withCard({}).stripe, 'sk_test_x')
  assert.equal(res.status, 400)
  const body = await res.json()
  assert.equal(body.code, 'details_missing')
  assert.deepEqual(body.missing, ['states', 'hours'])
  assert.ok(!w.rpcs.some(r => r.name === 'billing_signup_start'))
  assert.deepEqual(w.rpcs.find(r => r.name === 'signup_details_missing')!.args, { p_agent: AGENT })
  const s = world([], { missing: ['states'] })
  await handle(userReq({ action: 'signup', tier: 'servicing' }), s.store, withCard({}).stripe, 'sk_test_x')
  assert.ok(!s.rpcs.some(r => r.name === 'signup_details_missing'))
  assert.ok(s.rpcs.some(r => r.name === 'billing_signup_start'))
})

test('P933: the booking desk is named on every receipt line; never a bare + 12%', () => {
  const w = words(charge({ kind: 'nightly', for_day: '2026-11-10', spend_cents: 10000, fee_cents: 1200 }))
  assert.equal(w, 'Lead spend for 2026-11-10: $100.00 to your ads + $12.00 booking desk')
  assert.ok(!w.includes('12%'))
})

test('P933: the live check is admins only, charges $1 and refunds it', async () => {
  const no = await handle(userReq({ action: 'live_check' }), world([]).store, withCard({}).stripe, 'sk_live_x')
  assert.equal(no.status, 403)
  const w = world([charge({ id: 'lc1', agent_id: 'admin-1', kind: 'live_check', amount_cents: 100, customer: 'cus_a' })])
  w.store.userFromJwt = async () => 'admin-1'
  const s = fakeStripe({
    'GET customers/cus_a': () => ({ id: 'cus_a', invoice_settings: { default_payment_method: 'pm_1' } }),
    'POST payment_intents': () => ({ id: 'pi_lc', status: 'succeeded', livemode: true }),
    'POST refunds': () => ({ id: 're_1', status: 'succeeded' }),
  })
  const res = await handle(userReq({ action: 'live_check' }), w.store, s.stripe, 'sk_live_x')
  const b = await res.json()
  assert.equal(b.status, 'paid')
  assert.equal(b.refunded, true)
  assert.equal(b.mode, 'live')
  assert.equal(s.calls.find(c => c.path === 'refunds')!.params.payment_intent, 'pi_lc')
})

test('a paid charge: off-session PaymentIntent on the default method, idempotent key, reported paid', async () => {
  const w = world(); const s = withCard({ id: 'pi_1', status: 'succeeded', livemode: false })
  const r = await runCharges(w.store, s.stripe, 'sk_test_x')
  assert.equal(r.charged, 1)
  const post = s.calls.find(c => c.method === 'POST')!
  assert.equal(post.params.amount, 47500)
  assert.equal(post.params.payment_method, 'pm_1')
  assert.equal(post.params.off_session, true)
  assert.equal(post.params.confirm, true)
  assert.equal(post.params.statement_descriptor_suffix, 'LEADS')
  assert.deepEqual(post.params.payment_method_types, ['card'])
  assert.equal(post.params.metadata.ohvara, 'lead_spend')
  assert.equal(post.opts.idempotencyKey, 'lead_spend:weekly:a:2026-11-16:1')
  assert.deepEqual(w.results(), [{ p_id: 'ch1', p_status: 'paid', p_pi: 'pi_1', p_failure: null }])
})

test('no saved method: failed with a plain reason, no PaymentIntent', async () => {
  const w = world()
  const s = fakeStripe({ 'GET customers/cus_a': () => ({ id: 'cus_a', invoice_settings: { default_payment_method: null } }) })
  await runCharges(w.store, s.stripe, 'sk_test_x')
  assert.equal(w.results()[0].p_status, 'failed')
  assert.match(w.results()[0].p_failure, /No card on file/)
  assert.ok(!s.calls.some(c => c.method === 'POST'))
})

test('no Stripe customer at all: failed without a Stripe call', async () => {
  const w = world([charge({ customer: null })]); const s = fakeStripe({})
  await runCharges(w.store, s.stripe, 'sk_test_x')
  assert.equal(w.results()[0].p_status, 'failed')
  assert.equal(s.calls.length, 0)
})

test('a decline is failed with Stripe\'s message and the PaymentIntent id', async () => {
  const w = world()
  const s = fakeStripe({
    'GET customers/cus_a': () => ({ invoice_settings: { default_payment_method: 'pm_1' } }),
    'POST payment_intents': () => { throw new StripeError({ message: 'Your card was declined.', code: 'card_declined', payment_intent: { id: 'pi_dec' } }, 402, 'x') },
  })
  await runCharges(w.store, s.stripe, 'sk_test_x')
  assert.deepEqual(w.results(), [{ p_id: 'ch1', p_status: 'failed', p_pi: 'pi_dec', p_failure: 'Your card was declined.' }])
})

test('a network error leaves the charge processing (retried later with the same key)', async () => {
  const w = world()
  const s = fakeStripe({
    'GET customers/cus_a': () => ({ invoice_settings: { default_payment_method: 'pm_1' } }),
    'POST payment_intents': () => { throw new TypeError('fetch failed') },
  })
  const r: any = await runCharges(w.store, s.stripe, 'sk_test_x')
  assert.equal(w.results().length, 0)
  assert.equal(r.results[0].result.left, 'ch1')
})

test('a slow payment: processing now, re-checked by id later and then paid', async () => {
  const w = world(); const s = withCard({ id: 'pi_ach', status: 'processing' })
  await runCharges(w.store, s.stripe, 'sk_test_x')
  assert.equal(w.results()[0].p_status, 'processing')
  const w2 = world([charge({ stripe_pi: 'pi_ach', recheck: true })])
  const s2 = fakeStripe({ 'GET payment_intents/pi_ach': () => ({ id: 'pi_ach', status: 'succeeded' }) })
  await runCharges(w2.store, s2.stripe, 'sk_test_x')
  assert.equal(w2.results()[0].p_status, 'paid')
  assert.ok(!s2.calls.some(c => c.method === 'POST'), 'a re-check never creates a second payment')
})

test('outcomes: livemode and 3-D Secure are failures; succeeded is paid', () => {
  assert.equal(outcomeOf({ status: 'succeeded', livemode: true }).status, 'failed')
  assert.equal(outcomeOf({ status: 'requires_action' }).status, 'failed')
  assert.equal(outcomeOf({ status: 'requires_payment_method', last_payment_error: { message: 'Insufficient funds' } }).failure, 'Insufficient funds')
  assert.equal(outcomeOf({ status: 'succeeded' }).status, 'paid')
})

test('cron: wrong secret is 401; run charges everything due', async () => {
  const w = world(); const s = withCard({ id: 'pi_1', status: 'succeeded' })
  assert.equal((await handle(cronReq({ action: 'run' }, 'nope'), w.store, s.stripe, 'sk_test_x')).status, 401)
  const res = await handle(cronReq({ action: 'run' }), w.store, s.stripe, 'sk_test_x')
  assert.equal(res.status, 200)
  assert.equal((await res.json()).charged, 1)
  assert.equal(w.rpcs.find(r => r.name === 'lead_spend_claim_charges')!.args.p_agent, null)
})

test('set_spend: signed out is 401; bad amounts are 400 before any write', async () => {
  const w = world(); const s = withCard({})
  assert.equal((await handle(userReq({ action: 'set_spend', appts_cents: 5000, live_cents: 0 }, 'bad'), w.store, s.stripe, 'sk_test_x')).status, 401)
  for (const bad of [{ appts_cents: -1, live_cents: 0 }, { appts_cents: 10.5, live_cents: 0 }, { appts_cents: 100001, live_cents: 0 }, { appts_cents: '50', live_cents: 0 }]) {
    assert.equal((await handle(userReq({ action: 'set_spend', ...bad }), w.store, s.stripe, 'sk_test_x')).status, 400)
  }
  assert.equal(w.rpcs.length, 0)
})

test('set_spend: sets for the caller only and charges the raise straight away, for that agent', async () => {
  const w = world(); const s = withCard({ id: 'pi_1', status: 'succeeded' })
  const res = await handle(userReq({ action: 'set_spend', appts_cents: 5000, live_cents: 2500, agent_id: 'someone-else' }), w.store, s.stripe, 'sk_test_x')
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.deepEqual(w.rpcs[0], { name: 'lead_spend_set', args: { p_appts_cents: 5000, p_live_cents: 2500, p_agent: AGENT } })
  assert.equal(w.rpcs[1].args.p_agent, AGENT)
  assert.equal(body.charged.charged, 1)
})

test('set_spend: a cut makes no charge and no Stripe call', async () => {
  const w = world([], { setResult: { from: '2026-11-12', charge_id: null, extra_cents: 0 } }); const s = fakeStripe({})
  const res = await handle(userReq({ action: 'set_spend', appts_cents: 5000, live_cents: 0 }), w.store, s.stripe, 'sk_test_x')
  assert.equal((await res.json()).charged, null)
  assert.equal(s.calls.length, 0)
})

test('set_spend: under the paid minimum says Pause instead (code min_daily)', async () => {
  const w = world([], { rpcError: { message: 'Paid plans need at least $50 a day. Pause instead?', hint: 'min_daily' } })
  const res = await handle(userReq({ action: 'set_spend', appts_cents: 3000, live_cents: 0 }), w.store, null, 'sk_test_x')
  assert.equal(res.status, 400)
  assert.equal((await res.json()).code, 'min_daily')
})

test('pay_now: failed charges go back to due and are charged now', async () => {
  const w = world(); const s = withCard({ id: 'pi_2', status: 'succeeded' })
  const body = await (await handle(userReq({ action: 'pay_now' }), w.store, s.stripe, 'sk_test_x')).json()
  assert.equal(w.rpcs[0].name, 'lead_spend_retry')
  assert.equal(body.charged.charged, 1)
})

test('pause: needs a boolean', async () => {
  const w = world()
  assert.equal((await handle(userReq({ action: 'pause', paused: 'yes' }), w.store, null, 'sk_test_x')).status, 400)
  assert.equal((await handle(userReq({ action: 'pause', paused: true }), w.store, null, 'sk_test_x')).status, 200)
  assert.deepEqual(w.rpcs.at(-1), { name: 'lead_spend_pause', args: { p_paused: true, p_agent: AGENT } })
})

// P909: nightly charges, the card check, the max.
test('a nightly charge: says the day and the 12%, card only, OHVARA LEADS', async () => {
  const w = world([charge({ kind: 'nightly', key: 'nightly:a:2026-11-10', amount_cents: 11200, for_day: '2026-11-10', spend_cents: 10000, fee_cents: 1200 })])
  const s = withCard({ id: 'pi_n', status: 'succeeded', livemode: false })
  await runCharges(w.store, s.stripe, 'sk_test_x')
  const post = s.calls.find(c => c.method === 'POST')!
  assert.equal(post.params.amount, 11200)
  assert.equal(post.params.description, 'Lead spend for 2026-11-10: $100.00 to your ads + $12.00 booking desk')
  assert.equal(post.params.statement_descriptor_suffix, 'LEADS')
  assert.equal(post.params.metadata.fee_cents, '1200')
  assert.equal(post.opts.idempotencyKey, 'lead_spend:nightly:a:2026-11-10:1')
  assert.deepEqual(w.results()[0], { p_id: 'ch1', p_status: 'paid', p_pi: 'pi_n', p_failure: null })
  assert.equal(words(charge({ kind: 'nightly', for_day: '2026-11-10', fee_cents: 0 })), 'Lead spend for 2026-11-10: $0.00 to your ads')
})

test('card_check: records the default card as words, never the number', async () => {
  const w = world([])
  const s = fakeStripe({
    'GET customers/cus_a': () => ({ invoice_settings: { default_payment_method: 'pm_1' } }),
    'GET payment_methods/pm_1': () => ({ type: 'card', card: { brand: 'visa', last4: '4242' } }),
  })
  const res = await handle(userReq({ action: 'card_check' }), w.store, s.stripe, 'sk_test_x')
  assert.equal((await res.json()).card, 'Visa ending 4242')
  assert.deepEqual(w.rpcs.find(r => r.name === 'billing_card_saved')!.args, { p_agent: AGENT, p_label: 'Visa ending 4242' })
  const none = fakeStripe({ 'GET customers/cus_a': () => ({ invoice_settings: { default_payment_method: null } }) })
  assert.equal(await cardOf(none.stripe, 'cus_a'), null)
  assert.equal(await cardOf(none.stripe, null), null)
})

test('set_spend: over the max says so (code max_daily)', async () => {
  const w = world([], { rpcError: { message: 'Daily lead spend can be up to $500 a day', hint: 'max_daily' } })
  const res = await handle(userReq({ action: 'set_spend', appts_cents: 60000, live_cents: 0 }), w.store, null, 'sk_test_x')
  assert.equal(res.status, 400)
  assert.equal((await res.json()).code, 'max_daily')
})

// P921: plan changes. Up: the prorated difference is charged straight away, for that agent, as OHVARA PLAN.
const UP = { direction: 'up', amount_cents: 75000, days_left: 15, days_in_month: 30, next_bill: '2026-12-01', charge_id: 'up1' }
const upCharge = () => charge({ id: 'up1', kind: 'plan_upgrade', key: 'plan_upgrade:a:pro:x', amount_cents: 75000, note: 'Upgrade to Pro, 15 days', tier_to: 'pro' })

test('plan_change up: billing_plan_change for the caller, then the upgrade is charged now as OHVARA PLAN', async () => {
  const w = world([upCharge()], { changeResult: UP })
  const s = withCard({ id: 'pi_up', status: 'succeeded', livemode: false })
  const res = await handle(userReq({ action: 'plan_change', tier: 'pro', daily_cents: 25000 }), w.store, s.stripe, 'sk_test_x')
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.deepEqual(w.rpcs.find(r => r.name === 'billing_plan_change')!.args, { p_tier: 'pro', p_daily_cents: 25000, p_agent: AGENT })
  assert.equal(w.rpcs.find(r => r.name === 'lead_spend_claim_charges')!.args.p_agent, AGENT)
  const post = s.calls.find(c => c.method === 'POST')!
  assert.equal(post.params.amount, 75000)
  assert.equal(post.params.description, 'Upgrade to Pro, 15 days')
  assert.equal(post.params.statement_descriptor_suffix, 'PLAN')
  assert.equal(body.result, 'paid')
})

test('plan_change up, declined: reported failed (the database keeps the old plan)', async () => {
  const w = world([upCharge()], { changeResult: UP })
  const s = fakeStripe({
    'GET customers/cus_a': () => ({ invoice_settings: { default_payment_method: 'pm_1' } }),
    'POST payment_intents': () => { throw new StripeError({ message: 'Your card was declined.', code: 'card_declined', payment_intent: { id: 'pi_d' } }, 402, 'x') },
  })
  const res = await handle(userReq({ action: 'plan_change', tier: 'pro' }), w.store, s.stripe, 'sk_test_x')
  assert.equal((await res.json()).result, 'failed')
  assert.equal(w.results()[0].p_status, 'failed')
})

test('plan_change down or undo: nothing charged, no Stripe call', async () => {
  const w = world([upCharge()])
  const s = withCard({ id: 'pi_x', status: 'succeeded' })
  const res = await handle(userReq({ action: 'plan_change', tier: 'starter' }), w.store, s.stripe, 'sk_test_x')
  assert.equal((await res.json()).direction, 'down')
  assert.equal(s.calls.length, 0)
  assert.ok(!w.rpcs.some(r => r.name === 'lead_spend_claim_charges'))
})

// P1116: the function checks a plan key's shape (isTierKey); the database checks it against the book (bad_tier).
test('plan_change: a bad plan is 400; busy is 409; over the band says over_plan', async () => {
  const w = world([])
  assert.equal((await handle(userReq({ action: 'plan_change', tier: 'servicing' }), w.store, null, 'sk_test_x')).status, 400)
  assert.equal((await handle(userReq({ action: 'plan_change', tier: 'pro', daily_cents: -5 }), w.store, null, 'sk_test_x')).status, 400)
  const busy = world([], { changeError: { message: 'Your last plan change is still going through.', hint: 'busy' } })
  const r = await handle(userReq({ action: 'plan_change', tier: 'pro' }), busy.store, null, 'sk_test_x')
  assert.equal(r.status, 409)
  assert.equal((await r.json()).code, 'busy')
  const over = world([], { rpcError: { message: 'Your Growth plan goes up to $200 a day. Switch plan to spend more.', hint: 'over_plan' } })
  const o = await handle(userReq({ action: 'set_spend', appts_cents: 30000, live_cents: 0 }), over.store, null, 'sk_test_x')
  assert.equal(o.status, 400)
  assert.equal((await o.json()).code, 'over_plan')
})

// ── P952: reactivation lists ─────────────────────────────────────────────────────────────────────────────────────
const LIST = '6a1f0b52-0000-4000-8000-0000000000aa'
const agentReq = (body: any) => new Request('https://x.test/lead-spend', { method: 'POST', headers: { Authorization: 'Bearer good' }, body: JSON.stringify(body) })
function reactWorld(live = false) {
  const w = world([charge({ id: 'rc1', kind: 'reactivation', key: `reactivation:${LIST}:1`, amount_cents: 96000, note: 'Reactivation · 480 leads · $960' })])
  const base = w.store.rpc
  w.store.rpc = async (name, args) => {
    if (name === 'reactivation_is_live') { w.rpcs.push({ name, args }); return live }
    if (name === 'reactivation_charge_start') { w.rpcs.push({ name, args }); return { charge_id: 'rc1', amount_cents: 96000 } }
    if (name === 'reactivation_refunds_due') { w.rpcs.push({ name, args }); return [{ list_id: LIST, charge_id: 'rc1', pi: 'pi_r', cents: 2400, key: `reactivation_refund:${LIST}:2400` }] }
    if (name === 'reactivation_refunded') { w.rpcs.push({ name, args }); return { refunded_cents: 2400 } }
    return base(name, args)
  }
  return w
}

test('P957: paying for a list is retired (410), nothing runs', async () => {
  const w = reactWorld()
  const s = withCard({ id: 'pi_r', status: 'succeeded' })
  const res = await handle(agentReq({ action: 'reactivation_pay', list_id: LIST }), w.store, s.stripe, 'sk_test_x')
  assert.equal(res.status, 410)
  assert.equal((await res.json()).code, 'retired')
  assert.equal(s.calls.length, 0)
})

// P957: the card check before a list starts.
const card = (over: any = {}) => ({ id: 'pm_1', type: 'card', card: { brand: 'visa', last4: '4242', funding: 'credit', fingerprint: 'fp_1', ...over } })
function startWorld(o: { shared?: boolean; live?: boolean; reactLive?: boolean; planOff?: boolean } = {}) {
  const w = world([], { live: o.live })
  const base = w.store.rpc
  w.store.rpc = async (name, args) => {
    if (name === 'dialer_plan_on') { w.rpcs.push({ name, args }); return o.planOff !== true }
    if (name === 'reactivation_is_live') { w.rpcs.push({ name, args }); return o.reactLive === true }
    if (name === 'reactivation_card_shared') { w.rpcs.push({ name, args }); return o.shared === true }
    if (name === 'reactivation_card_record') { w.rpcs.push({ name, args }); return { ok: args.p_status === 'ok', code: args.p_status } }
    if (name === 'reactivation_start_list') { w.rpcs.push({ name, args }); return { status: 'waiting_scrub', list_id: args.p_list, callable: 300 } }
    return base(name, args)
  }
  return w
}
const cardStripe = (pm: any, pi: (p: any) => any) => fakeStripe({
  'GET customers/cus_a': () => ({ id: 'cus_a', invoice_settings: { default_payment_method: 'pm_1' } }),
  'GET payment_methods/pm_1': () => pm,
  'POST payment_intents': pi,
  'POST payment_intents/pi_c/cancel': () => ({ id: 'pi_c', status: 'canceled' }),
  'GET payment_intents/pi_c': () => ({ id: 'pi_c', status: 'requires_capture', metadata: { ohvara: 'reactivation_card_check', agent_id: AGENT } }),
})
const recorded = (w: any) => w.rpcs.filter((r: any) => r.name === 'reactivation_card_record').map((r: any) => r.args.p_status)

test('P957: a good card: a $1 hold (3-D Secure on request), released, then the list starts free', async () => {
  const w = startWorld()
  const s = cardStripe(card(), () => ({ id: 'pi_c', status: 'requires_capture' }))
  const res = await handle(agentReq({ action: 'reactivation_start', list_id: LIST }), w.store, s.stripe, 'sk_test_x')
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.equal(body.status, 'waiting_scrub')
  assert.equal(body.card, 'Visa ending 4242')
  const hold = s.calls.find(c => c.method === 'POST' && c.path === 'payment_intents')!
  assert.equal(hold.params.amount, 100)
  assert.equal(hold.params.capture_method, 'manual')
  assert.equal(hold.params.payment_method_options.card.request_three_d_secure, 'automatic')
  assert.ok(s.calls.some(c => c.path === 'payment_intents/pi_c/cancel'), 'the hold is released')
  assert.deepEqual(recorded(w), ['ok'])
  assert.deepEqual(w.rpcs.find(r => r.name === 'reactivation_start_list')?.args, { p_list: LIST, p_agent: AGENT })
})

test('P957: a prepaid card is refused before any hold; the list does not start', async () => {
  const w = startWorld()
  const s = cardStripe(card({ funding: 'prepaid' }), () => { throw new Error('no hold for prepaid') })
  const res = await handle(agentReq({ action: 'reactivation_start', list_id: LIST }), w.store, s.stripe, 'sk_test_x')
  assert.equal(res.status, 402)
  assert.equal((await res.json()).code, 'prepaid')
  assert.deepEqual(recorded(w), ['prepaid'])
  assert.equal(w.rpcs.some(r => r.name === 'reactivation_start_list'), false)
})

test('P957: a card already on another account is refused (and recorded for the admins)', async () => {
  const w = startWorld({ shared: true })
  const s = cardStripe(card(), () => { throw new Error('no hold') })
  const res = await handle(agentReq({ action: 'reactivation_start', list_id: LIST }), w.store, s.stripe, 'sk_test_x')
  assert.equal((await res.json()).code, 'shared_card')
  assert.deepEqual(recorded(w), ['shared'])
})

test('P957: a declining card is refused', async () => {
  const w = startWorld()
  const s = cardStripe(card(), () => { throw new StripeError({ message: 'Your card was declined.', type: 'card_error', code: 'card_declined' }, 402, 'declined') })
  const res = await handle(agentReq({ action: 'reactivation_start', list_id: LIST }), w.store, s.stripe, 'sk_test_x')
  const body = await res.json()
  assert.equal(body.code, 'declined')
  assert.match(body.error, /declined/)
  assert.equal(w.rpcs.some(r => r.name === 'reactivation_start_list'), false)
})

test('P957: 3-D Secure: needs_action with the client secret, then the same hold read back starts the list', async () => {
  const w = startWorld()
  const s = cardStripe(card(), () => ({ id: 'pi_c', status: 'requires_action', client_secret: 'pi_c_secret' }))
  const r1 = await handle(agentReq({ action: 'reactivation_start', list_id: LIST }), w.store, s.stripe, 'sk_test_x')
  const b1 = await r1.json()
  assert.equal(r1.status, 202)
  assert.deepEqual([b1.code, b1.client_secret, b1.pi], ['needs_action', 'pi_c_secret', 'pi_c'])
  const r2 = await handle(agentReq({ action: 'reactivation_start', list_id: LIST, pi: 'pi_c' }), w.store, s.stripe, 'sk_test_x')
  assert.equal((await r2.json()).status, 'waiting_scrub')
  assert.deepEqual(recorded(w), ['needs_action', 'ok'])
})

test('P957: someone else\'s hold can\'t be used', async () => {
  const w = startWorld()
  const s = fakeStripe({
    'GET customers/cus_a': () => ({ id: 'cus_a', invoice_settings: { default_payment_method: card() } }),
    'GET payment_intents/pi_x': () => ({ id: 'pi_x', status: 'requires_capture', metadata: { ohvara: 'reactivation_card_check', agent_id: 'someone-else' } }),
  })
  const res = await handle(agentReq({ action: 'reactivation_start', list_id: LIST, pi: 'pi_x' }), w.store, s.stripe, 'sk_test_x')
  assert.equal((await res.json()).code, 'bad_check')
})

test('P957: on a live key nothing touches Stripe until live charging AND reactivation are on', async () => {
  for (const o of [{ live: false, reactLive: true }, { live: true, reactLive: false }]) {
    const w = startWorld(o)
    const s = cardStripe(card(), () => ({ id: 'pi_c', status: 'requires_capture' }))
    const res = await handle(agentReq({ action: 'reactivation_start', list_id: LIST }), w.store, s.stripe, 'sk_live_x')
    assert.equal(res.status, 409)
    assert.equal(s.calls.length, 0)
  }
})

test('P957: a delivered appointment charges straight away (cron reactivation_charge, that agent only)', async () => {
  const w = world([charge({ id: 'rd1', kind: 'reactivation_delivery', key: 'reactivation_delivery:d1:1', amount_cents: 2000, note: 'Reactivation · appointment booked · $20.00' })])
  const s = withCard({ id: 'pi_d', status: 'succeeded' })
  const res = await handle(cronReq({ action: 'reactivation_charge', agent_id: AGENT }), w.store, s.stripe, 'sk_test_x')
  assert.equal((await res.json()).charged, 1)
  assert.deepEqual(w.rpcs.find(r => r.name === 'lead_spend_claim_charges')?.args, { p_limit: 25, p_agent: AGENT })
  const pi = s.calls.find(c => c.path === 'payment_intents')!
  assert.equal(pi.params.amount, 2000)
  assert.equal(pi.params.statement_descriptor_suffix, 'LEADS')
  assert.equal(pi.params.description, 'Reactivation · appointment booked · $20.00')
  assert.equal(pi.params.metadata.product, 'ohvara_reactivation')
  assert.deepEqual(w.results()[0], { p_id: 'rd1', p_status: 'paid', p_pi: 'pi_d', p_failure: null })
  const bad = await handle(cronReq({ action: 'reactivation_charge', agent_id: 'x' }), w.store, s.stripe, 'sk_test_x')
  assert.equal(bad.status, 400)
})

test('P957: a live call under 30 s that was already charged is paid back', async () => {
  const w = world([])
  const base = w.store.rpc
  w.store.rpc = async (name, args) => {
    if (name === 'reactivation_refunds_due') { w.rpcs.push({ name, args }); return [{ delivery_id: 'd9', charge_id: 'rd9', pi: 'pi_d9', cents: 2000, key: 'reactivation_delivery_refund:d9:2000' }] }
    if (name === 'reactivation_delivery_refunded') { w.rpcs.push({ name, args }); return { refunded_cents: 2000 } }
    return base(name, args)
  }
  const s = fakeStripe({ 'POST refunds': () => ({ id: 're_9' }) })
  const body = await (await handle(cronReq({ action: 'run' }), w.store, s.stripe, 'sk_test_x')).json()
  assert.equal(body.refunds.refunded, 1)
  assert.deepEqual(s.calls[0].params.metadata, { ohvara: 'reactivation_short_transfer', delivery_id: 'd9', charge_id: 'rd9' })
  assert.deepEqual(w.rpcs.find(r => r.name === 'reactivation_delivery_refunded')?.args, { p_delivery: 'd9', p_cents: 2000 })
})

test('P952: the cron run pays back what the scrub took off, on the same PaymentIntent, idempotent', async () => {
  const w = reactWorld()
  w.store.rpc = (orig => async (name: string, args: any) => (name === 'lead_spend_claim_charges' ? [] : orig(name, args)))(w.store.rpc)
  const s = fakeStripe({ 'POST refunds': () => ({ id: 're_1' }) })
  const res = await handle(cronReq({ action: 'run' }), w.store, s.stripe, 'sk_test_x')
  const body = await res.json()
  assert.equal(body.refunds.refunded, 1)
  assert.deepEqual(s.calls[0].params, { payment_intent: 'pi_r', amount: 2400, metadata: { ohvara: 'reactivation_scrub', list_id: LIST, charge_id: 'rc1' } })
  assert.equal(s.calls[0].opts.idempotencyKey, `reactivation_refund:${LIST}:2400`)
  assert.deepEqual(w.rpcs.find(r => r.name === 'reactivation_refunded')?.args, { p_list: LIST, p_cents: 2400 })
})

test('P955: sign-up takes products; reactivation only is free (no Stripe call, no details check)', async () => {
  const w = world([], { signupResult: { status: 'paid', free: true, total_cents: 0 }, missing: ['states'] })
  const s = withCard({ id: 'pi_x', status: 'succeeded' })
  const res = await handle(userReq({ action: 'signup', products: ['reactivation'] }), w.store, s.stripe, 'sk_test_x')
  const b = await res.json()
  assert.equal(res.status, 200)
  assert.equal(b.status, 'paid')
  assert.equal(s.calls.length, 0)
  assert.deepEqual(w.rpcs.find(x => x.name === 'billing_signup_start')!.args, { p_tier: 'servicing', p_daily_cents: null, p_agent: AGENT, p_products: ['reactivation'] })
  const bad = await handle(userReq({ action: 'signup', products: ['crm'] }), world([]).store, null, 'sk_test_x')
  assert.equal(bad.status, 400)
  const leadsNoTier = await handle(userReq({ action: 'signup', products: ['leads', 'servicing'] }), world([]).store, null, 'sk_test_x')
  assert.equal(leadsNoTier.status, 400)
})

test('P955: Leads + Servicing still checks the sign-up details before charging', async () => {
  const w = world([], { missing: ['hours'] })
  const res = await handle(userReq({ action: 'signup', products: ['leads', 'servicing'], tier: 'growth', daily_cents: 10000 }), w.store, withCard({}).stripe, 'sk_test_x')
  assert.equal(res.status, 400)
  assert.equal((await res.json()).code, 'details_missing')
  assert.equal(w.rpcs.filter(x => x.name === 'billing_signup_start').length, 0)
})

test('P955: product_add charges straight away; reactivation is added with no charge; Leads needs details', async () => {
  const w = world([charge({ id: 'pa1', kind: 'product_add', amount_cents: 79800, note: 'Added Servicing · setup $299.00 · first month $499.00', tier_to: 'servicing', setup_cents: 29900, plan_cents: 49900 })])
  const s = withCard({ id: 'pi_p', status: 'succeeded' })
  const res = await handle(userReq({ action: 'product_add', product: 'servicing' }), w.store, s.stripe, 'sk_test_x')
  const b = await res.json()
  assert.equal(b.status, 'paid')
  assert.equal(s.calls.find(c => c.path === 'payment_intents')!.params.amount, 79800)
  const r = world([], { addResult: { status: 'added', product: 'reactivation' } })
  const rs = withCard({})
  const rr = await handle(userReq({ action: 'product_add', product: 'reactivation' }), r.store, rs.stripe, 'sk_test_x')
  assert.equal((await rr.json()).status, 'paid')
  assert.equal(rs.calls.length, 0)
  const m = world([], { missing: ['states'] })
  const mr = await handle(userReq({ action: 'product_add', product: 'leads', tier: 'starter', daily_cents: 6000 }), m.store, withCard({}).stripe, 'sk_test_x')
  assert.equal(mr.status, 400)
  assert.equal(m.rpcs.filter(x => x.name === 'billing_product_add').length, 0)
  const bad = await handle(userReq({ action: 'product_add', product: 'crm' }), world([]).store, null, 'sk_test_x')
  assert.equal(bad.status, 400)
})

test('P1131: the Agency plan and what an owner pays for his team read OHVARA TEAM', () => {
  const c = (kind: string, note: string | null = null) => ({ kind, note } as unknown as Charge)
  assert.equal(suffixOf(c('agency_month')), 'TEAM')
  assert.equal(suffixOf(c('agency_sponsor')), 'TEAM')
  assert.equal(words(c('agency_month')), 'Ohvara Agency plan, one month')
  assert.equal(words(c('agency_sponsor', 'Team dialer for Cara')), 'Team dialer for Cara')
  assert.equal(productOf(c('agency_month')), 'ohvara_agency')
  assert.equal(productOf(c('agency_sponsor')), 'ohvara_agency_team')
})

// ── P1135: the start payment records when the money lands (Stripe available_on), before it reports paid ──────────
test('P1135 a paid sign-up with lead spend records available_on (UTC date) before the result', async () => {
  const w = world([charge({ id: 'su1', kind: 'signup', key: 'signup:a', spend_cents: 40000, amount_cents: 143800 })])
  const s = fakeStripe({
    'GET customers/cus_a': () => ({ id: 'cus_a', invoice_settings: { default_payment_method: 'pm_1' } }),
    'POST payment_intents': () => ({ id: 'pi_1', status: 'succeeded', latest_charge: 'ch_1' }),
    'GET charges/ch_1': () => ({ id: 'ch_1', balance_transaction: { available_on: Date.UTC(2026, 11, 10) / 1000 } }),
  })
  await runCharges(w.store, s.stripe, 'sk_test_x')
  const names = w.rpcs.map(r => r.name)
  const i = names.indexOf('lead_spend_funds_landing')
  assert.ok(i >= 0 && i < names.indexOf('lead_spend_charge_result'), 'landing recorded first')
  assert.deepEqual(w.rpcs[i].args, { p_id: 'su1', p_available_on: '2026-12-10' })
  assert.deepEqual(s.calls.find(c => c.path === 'charges/ch_1')?.params, { 'expand[]': 'balance_transaction' })
})

test('P1135 Stripe trouble reading the date never blocks the paid result (the database estimates)', async () => {
  const w = world([charge({ id: 'su2', kind: 'signup', key: 'signup:b', spend_cents: 40000 })])
  const s = fakeStripe({
    'GET customers/cus_a': () => ({ id: 'cus_a', invoice_settings: { default_payment_method: 'pm_1' } }),
    'POST payment_intents': () => ({ id: 'pi_2', status: 'succeeded', latest_charge: 'ch_2' }),
  })
  await runCharges(w.store, s.stripe, 'sk_test_x')
  assert.ok(!w.rpcs.some(r => r.name === 'lead_spend_funds_landing'))
  assert.equal(w.results()[0].p_status, 'paid')
})

test('P1135 nightly and Servicing-only charges never look up the date', async () => {
  for (const c of [charge({ kind: 'nightly', key: 'n:1', spend_cents: 10000 }), charge({ kind: 'signup', key: 's:1', spend_cents: 0 })]) {
    const w = world([c])
    const s = withCard({ id: 'pi_3', status: 'succeeded', latest_charge: 'ch_3' })
    await runCharges(w.store, s.stripe, 'sk_test_x')
    assert.ok(!s.calls.some(x => x.path.startsWith('charges/')))
    assert.ok(!w.rpcs.some(r => r.name === 'lead_spend_funds_landing'))
  }
})

// P1157: a campaign runs on the weekly Dialer + Text campaign. Without it: refused before any card check or start.
test('P1157: reactivation_start without the weekly plan → 409 no_weekly, no card check, nothing started', async () => {
  const w = startWorld({ planOff: true })
  const s = cardStripe(card(), () => ({ id: 'pi_x', status: 'requires_capture' }))
  const res = await handle(agentReq({ action: 'reactivation_start', list_id: LIST }), w.store, s.stripe, 'sk_test_x')
  assert.equal(res.status, 409)
  assert.equal((await res.json()).code, 'no_weekly')
  assert.equal(s.calls.length, 0)
  assert.equal(w.rpcs.some(r => r.name === 'reactivation_start_list'), false)
})

// ── P1160: paid inside the portal's window ─────────────────────────────────
const CH = 'c1160000-0000-4000-8000-000000000001'
function payWorld(row: any, over: { live?: boolean } = {}) {
  const rpcs: { name: string; args: any }[] = []
  let c = { id: CH, agent_id: AGENT, payer: AGENT, key: 'dialer_start:a:1', kind: 'dialer_month', amount_cents: 14900, attempts: 0,
    stripe_pi: null, week_start: '2026-12-14', note: 'Dialer + Text campaign, Dec 15 to Dec 22', customer: 'cus_a', status: 'awaiting',
    save: true, email: 'a@example.com', name: 'A', ...row }
  const store: Store = {
    userFromJwt: async jwt => (jwt === 'good' ? AGENT : null),
    cronOk: async s => s === 'cron-secret', isAdmin: async () => false,
    rpc: async (name, args) => {
      rpcs.push({ name, args })
      if (name === 'billing_pay_get') return args.p_agent === c.payer && args.p_charge === c.id ? c : null
      if (name === 'billing_pay_pi') { c = { ...c, stripe_pi: args.p_pi }; return null }
      if (name === 'billing_pay_cancel') { c = { ...c, status: 'cancelled' }; return c.stripe_pi }
      if (name === 'billing_live_charging') return over.live === true
      if (name === 'lead_spend_charge_result') { c = { ...c, status: args.p_status }; return { status: args.p_status } }
      if (name === 'billing_pay_awaiting') return [{ id: CH, pi: c.stripe_pi, payer: AGENT, expired: true }]
      if (name === 'lead_spend_claim_charges') return []
      if (name === 'reactivation_refunds_due') return []
      return null
    },
  }
  return { store, rpcs, row: () => c }
}
const payReq = (body: any) => new Request('https://x.test/lead-spend', { method: 'POST', headers: { Authorization: 'Bearer good' }, body: JSON.stringify(body) })

test('pay_open (P1160): an on-session PaymentIntent for exactly that charge, card saved for renewals, no redirect', async () => {
  const w = payWorld({})
  const s = fakeStripe({ 'POST payment_intents': p => ({ id: 'pi_w', client_secret: 'pi_w_secret', status: 'requires_payment_method', amount: p.amount, customer: p.customer, livemode: false }) })
  const r = await handle(payReq({ action: 'pay_open', charge_id: CH }), w.store, s.stripe, 'sk_test_x', 'pk_test_x')
  const b = await r.json()
  assert.equal(r.status, 200)
  assert.equal(b.client_secret, 'pi_w_secret')
  assert.equal(b.publishable_key, 'pk_test_x')
  const p = s.calls[0].params
  assert.equal(p.amount, 14900)
  assert.equal(p.setup_future_usage, 'off_session')
  assert.equal(p.off_session, undefined, 'on-session: the agent is there')
  assert.equal(p.confirm, undefined, 'the page confirms it in Stripe\'s fields')
  assert.deepEqual(p.payment_method_types, ['card'])
  assert.equal(p.metadata.pay_here, '1')
  assert.equal(p.metadata.charge_id, CH)
  assert.equal(w.row().stripe_pi, 'pi_w')
})

test('pay_open (P1160): someone else\'s charge is gone (410), nothing made', async () => {
  const w = payWorld({ payer: 'someone-else' })
  const s = fakeStripe({})
  const r = await handle(payReq({ action: 'pay_open', charge_id: CH }), w.store, s.stripe, 'sk_test_x', 'pk_test_x')
  assert.equal(r.status, 410)
  assert.equal(s.calls.length, 0)
})

test('pay_open (P1160): a live key with Live charging off opens nothing', async () => {
  const w = payWorld({})
  const s = fakeStripe({})
  const r = await handle(payReq({ action: 'pay_open', charge_id: CH }), w.store, s.stripe, 'sk_live_x', 'pk_live_x')
  assert.equal(r.status, 503)
  assert.equal(s.calls.length, 0)
})

test('pay_check (P1160): Stripe says succeeded → paid, the card becomes the default and is recorded', async () => {
  const w = payWorld({ stripe_pi: 'pi_w' })
  let def: string | null = null
  const s = fakeStripe({
    'GET payment_intents/pi_w': () => ({ id: 'pi_w', status: 'succeeded', payment_method: 'pm_new', setup_future_usage: 'off_session', livemode: false, metadata: { charge_id: CH } }),
    'GET customers/cus_a': () => ({ id: 'cus_a', invoice_settings: { default_payment_method: def } }),
    'POST customers/cus_a': p => { def = p.invoice_settings.default_payment_method; return { id: 'cus_a' } },
    'GET payment_methods/pm_new': () => ({ id: 'pm_new', type: 'card', card: { brand: 'visa', last4: '4242' } }),
  })
  const r = await handle(payReq({ action: 'pay_check', charge_id: CH }), w.store, s.stripe, 'sk_test_x', 'pk_test_x')
  const b = await r.json()
  assert.equal(b.status, 'paid')
  assert.ok(w.rpcs.some(x => x.name === 'lead_spend_charge_result' && x.args.p_status === 'paid' && x.args.p_pi === 'pi_w'))
  assert.equal(s.calls.find(c => c.method === 'POST' && c.path === 'customers/cus_a')!.params.invoice_settings.default_payment_method, 'pm_new')
  assert.ok(w.rpcs.some(x => x.name === 'billing_card_saved' && x.args.p_label === 'Visa ending 4242'))
})

test('pay_check (P1160): declined in the window → still open with Stripe\'s reason, nothing recorded', async () => {
  const w = payWorld({ stripe_pi: 'pi_w' })
  const s = fakeStripe({ 'GET payment_intents/pi_w': () => ({ id: 'pi_w', status: 'requires_payment_method', metadata: { charge_id: CH }, last_payment_error: { message: 'Your card was declined.' } }) })
  const b = await (await handle(payReq({ action: 'pay_check', charge_id: CH }), w.store, s.stripe, 'sk_test_x', 'pk_test_x')).json()
  assert.equal(b.status, 'open')
  assert.equal(b.failure, 'Your card was declined.')
  assert.ok(!w.rpcs.some(x => x.name === 'lead_spend_charge_result'))
})

test('pay_check (P1160): a PaymentIntent made for another charge never counts', async () => {
  const w = payWorld({ stripe_pi: 'pi_w' })
  const s = fakeStripe({ 'GET payment_intents/pi_w': () => ({ id: 'pi_w', status: 'succeeded', metadata: { charge_id: 'other' } }) })
  const b = await (await handle(payReq({ action: 'pay_check', charge_id: CH }), w.store, s.stripe, 'sk_test_x', 'pk_test_x')).json()
  assert.equal(b.status, 'open')
  assert.ok(!w.rpcs.some(x => x.name === 'lead_spend_charge_result'))
})

test('pay_cancel (P1160): closed unpaid → PaymentIntent and charge cancelled; paid after all → recorded paid instead', async () => {
  const w = payWorld({ stripe_pi: 'pi_w' })
  const s = fakeStripe({
    'GET payment_intents/pi_w': () => ({ id: 'pi_w', status: 'requires_payment_method', metadata: { charge_id: CH } }),
    'POST payment_intents/pi_w/cancel': () => ({ id: 'pi_w', status: 'canceled' }),
  })
  const b = await (await handle(payReq({ action: 'pay_cancel', charge_id: CH }), w.store, s.stripe, 'sk_test_x', 'pk_test_x')).json()
  assert.equal(b.status, 'cancelled')
  assert.ok(w.rpcs.some(x => x.name === 'billing_pay_cancel'))

  const w2 = payWorld({ stripe_pi: 'pi_w' })
  const s2 = fakeStripe({
    'GET payment_intents/pi_w': () => ({ id: 'pi_w', status: 'succeeded', livemode: false, metadata: { charge_id: CH } }),
  })
  const b2 = await (await handle(payReq({ action: 'pay_cancel', charge_id: CH }), w2.store, s2.stripe, 'sk_test_x', 'pk_test_x')).json()
  assert.equal(b2.status, 'paid')
  assert.ok(!w2.rpcs.some(x => x.name === 'billing_pay_cancel'), 'a payment that went through is never thrown away')
})

test('signup / product_add (P1160): a charge waiting for the window answers pay, nothing charged off-session', async () => {
  const w = world([], { })
  const st = { ...w.store, rpc: async (n: string, a: any) => (n === 'billing_product_add' ? { charge_id: 'pa1', total_cents: 79800, status: 'awaiting' } : w.store.rpc(n, a)) }
  const s = fakeStripe({})
  const b = await (await handle(payReq({ action: 'product_add', product: 'servicing' }), st as Store, s.stripe, 'sk_test_x')).json()
  assert.equal(b.status, 'pay')
  assert.equal(b.charge_id, 'pa1')
  assert.ok(!w.rpcs.some(x => x.name === 'lead_spend_claim_charges'))
  assert.equal(s.calls.length, 0)
})

test('cron (P1160): an expired window is re-read once; unpaid → cancelled', async () => {
  const w = payWorld({ stripe_pi: 'pi_w' })
  const s = fakeStripe({
    'GET payment_intents/pi_w': () => ({ id: 'pi_w', status: 'requires_payment_method', metadata: { charge_id: CH } }),
    'POST payment_intents/pi_w/cancel': () => ({ id: 'pi_w', status: 'canceled' }),
  })
  const r = await handle(new Request('https://x.test/lead-spend', { method: 'POST', headers: { 'x-ohvara-cron': 'cron-secret' }, body: JSON.stringify({ action: 'run' }) }),
    w.store, s.stripe, 'sk_test_x')
  const b = await r.json()
  assert.equal(b.windows.cancelled, 1)
  assert.equal(w.row().status, 'cancelled')
})

// ── P1272: whoever pays it deleted their account ─────────────────────────────────────────────────────────────────────
const goneCharge = (over: Partial<Charge> = {}) => charge({ id: 'g1', gone: true, kind: 'dialer_month', key: 'dialer:a:2026-12-29', amount_cents: 14900, ...over })
const pays = (status: string, over: any = {}) => ({ id: 'pi_g', customer: 'cus_a', status, created: 1, metadata: { charge_id: 'g1' }, ...over })

test('P1272: a charge for somebody gone never makes a payment, whatever Stripe has', async () => {
  for (const c of [goneCharge(), goneCharge({ stripe_pi: 'pi_g', recheck: true }), goneCharge({ customer: null })]) {
    for (const status of ['succeeded', 'processing', 'requires_action', 'requires_payment_method', 'canceled']) {
      const w = world([{ ...c }]), x = stripeStandIn({ payments: [pays(status)], cards: [{ id: 'pm_1', customer: 'cus_a' }] })
      await runCharges(w.store, x.stripe, 'sk_test_x')
      assert.ok(!x.calls.some(q => q === 'POST payment_intents' || q.startsWith('GET customers/')), `${status}: ${x.calls}`)
    }
  }
})

test('P1272: one that was on its way: through → paid; still going → read again next run; waiting → cancelled at Stripe, then here', async () => {
  for (const by of [{ stripe_pi: 'pi_g', recheck: true }, { stripe_pi: null }]) {   // known by its id, or only by our mark on it
    const run = async (status: string) => {
      const w = world([goneCharge(by)]), x = stripeStandIn({ payments: [pays('succeeded', { id: 'pi_other', metadata: { charge_id: 'someone-else' } }), pays(status)] })
      const r: any = await runCharges(w.store, x.stripe, 'sk_test_x')
      return { res: w.results(), left: r.results[0].result.left, pi: x.w.payments![1].status }
    }
    assert.deepEqual(await run('succeeded'), { res: [{ p_id: 'g1', p_status: 'paid', p_pi: 'pi_g', p_failure: null }], left: undefined, pi: 'succeeded' })
    assert.deepEqual(await run('processing'), { res: [], left: 'g1', pi: 'processing' })
    for (const s of ['requires_action', 'requires_payment_method']) {
      assert.deepEqual(await run(s), { res: [{ p_id: 'g1', p_status: 'failed', p_pi: 'pi_g', p_failure: 'Account deleted' }], left: undefined, pi: 'canceled' })
    }
  }
})

test('P1272: never made at Stripe → cancelled here; Stripe down → left for the next run, nothing written', async () => {
  const w = world([goneCharge()]), x = stripeStandIn({})
  await runCharges(w.store, x.stripe, 'sk_test_x')
  assert.deepEqual(w.results(), [{ p_id: 'g1', p_status: 'failed', p_pi: null, p_failure: 'Account deleted' }])
  const lost = world([goneCharge({ stripe_pi: 'pi_nowhere', recheck: true })])
  await runCharges(lost.store, x.stripe, 'sk_test_x')
  assert.equal(lost.results()[0].p_status, 'failed')
  const w2 = world([goneCharge()]), down = stripeStandIn({ before: () => { throw new TypeError('fetch failed') } })
  const r: any = await runCharges(w2.store, down.stripe, 'sk_test_x')
  assert.equal(r.results[0].result.left, 'g1')
  assert.deepEqual(w2.results(), [])
})

test('P1272: everybody else is charged exactly as before (gone: false)', async () => {
  const w = world([charge({ gone: false })]), s = withCard({ id: 'pi_1', status: 'succeeded' })
  await runCharges(w.store, s.stripe, 'sk_test_x')
  assert.deepEqual(s.calls.map(c => `${c.method} ${c.path}`), ['GET customers/cus_a', 'POST payment_intents'])
  assert.equal(w.results()[0].p_status, 'paid')
})
