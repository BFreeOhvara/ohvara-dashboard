// Who gets into the agent portal. These fail if someone brings back a lock screen or loosens the servicing rule.
// Run: npm run test:unit   (or: node --test src/lib/portalAccess.test.js)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { billingAccess, portalState, gateView, billedAgent, oldSubscriber } from './portalAccess.js'

const NOW = Date.parse('2026-10-30T18:00:00Z')
const HOUR = 3600e3
const past = new Date(NOW - HOUR).toISOString()
const soon = new Date(NOW + 48 * HOUR).toISOString()

const agent = (over = {}) => ({ role: 'agent', billing_exempt: false, billing_status: 'none', signup_source: 'invite', ...over })
const selfAgent = (over = {}) => agent({ signup_source: 'self', ...over })
const on = { agent_billing_enforced: true }
const off = { agent_billing_enforced: false }

// What agent_portal_access returns for a self-signup (migration 190), by plan.
const nothing = { self: true, servicing: false, leads: false, unlocked: false }
const servicing = { self: true, servicing: true, leads: false, unlocked: true }
const leadsOnly = { self: true, servicing: false, leads: true, unlocked: true }
const both = { self: true, servicing: true, leads: true, unlocked: true }

// ── Invited agent (P1153): the self-signup rules. Never locked out, whatever the flag or the billing status ──
test('invited agent: never locked, flag on or off, whatever the billing status', () => {
  for (const settings of [on, off, undefined]) {
    for (const billing_status of ['none', 'lapsed', 'past_due', 'canceled', 'unpaid', '', null, undefined]) {
      const s = portalState(agent({ billing_status, billing_grace_until: past, billing_current_period_end: past }), nothing, settings, NOW)
      assert.equal(s.locked, false, `${billing_status} ${JSON.stringify(settings)}`)
      assert.equal(s.self, false)
      for (const p of ['/agent', '/agent/leads', '/agent/billing', '/settings', '/agent/more', '/agent/activity', '/agent/calendar', '/agent/dialer', '/messages']) {
        assert.equal(gateView(s, p), 'open', p)
      }
    }
  }
})

test('Nate (P1153): invited, billing_status none, flag on, nothing bought = no lock, Start Servicing on Book, Submit, Clients', () => {
  const s = portalState(agent({ billing_status: 'none' }), nothing, on, NOW)
  assert.equal(s.locked, false)
  assert.equal(s.servicing, false)
  assert.equal(s.needsServicing, true)
  assert.equal(gateView(s, '/agent'), 'open')
  for (const p of ['/agent/book', '/agent/submit', '/agent/clients', '/agent/clients/abc']) assert.equal(gateView(s, p), 'servicing', p)
})

test('invited agent: what they paid for comes from agent_portal_access, like a self-signup', () => {
  const s = portalState(agent({ billing_status: 'active' }), servicing, on, NOW)
  assert.equal(s.servicing, true)
  assert.equal(s.needsServicing, false)
  assert.equal(gateView(s, '/agent/submit'), 'open')
  assert.equal(portalState(agent(), leadsOnly, on, NOW).leads, true)
})

test('invited agent: a failed renewal inside the grace period shows the banner, never a lock', () => {
  const s = portalState(agent({ billing_status: 'past_due', billing_grace_until: soon }), servicing, on, NOW)
  assert.equal(s.grace, true)
  assert.equal(s.locked, false)
  const after = portalState(agent({ billing_status: 'past_due', billing_grace_until: past }), nothing, on, NOW)
  assert.equal(after.grace, false)
  assert.equal(after.locked, false)
})

test('invited agent: the access answer unread (RPC missing) reads as nothing on, still no lock', () => {
  const s = portalState(agent(), 'unknown', on, NOW)
  assert.equal(s.locked, false)
  assert.equal(s.unknown, true)
  assert.equal(gateView(s, '/agent'), 'open')
})

test('billingAccess keeps its grace answer (the banner reads it)', () => {
  assert.deepEqual(billingAccess(agent({ billing_status: 'past_due', billing_grace_until: soon }), true, NOW), { locked: false, grace: true })
  assert.deepEqual(billingAccess(agent({ billing_status: 'active' }), true, NOW), { locked: false, grace: false })
})

test('gateView never answers paused (P1153: the old lock screen is gone)', () => {
  for (const s of [portalState(agent(), nothing, on, NOW), portalState(selfAgent(), nothing, on, NOW), { locked: true, needsServicing: false }]) {
    for (const p of ['/agent', '/agent/book', '/settings', '/agent/billing']) assert.notEqual(gateView(s, p), 'paused', p)
  }
})

test('oldSubscriber: only an invited agent still on an old weekly subscription keeps the old products', () => {
  assert.equal(oldSubscriber(agent({ billing_status: 'none' })), false, 'Nate')
  assert.equal(oldSubscriber(agent({ billing_status: 'active' })), true)
  assert.equal(oldSubscriber(agent({ billing_status: 'none', stripe_subscription_id: 'sub_1' })), true)
  assert.equal(oldSubscriber(selfAgent({ billing_status: 'active' })), false)
  assert.equal(oldSubscriber(agent({ billing_exempt: true, billing_status: 'active' })), false)
  assert.equal(billedAgent(agent({ billing_exempt: true })), false)
  assert.equal(billedAgent({ role: 'fulfillment' }), false)
})

// ── Self-signup (P1114): never locked out; what's paid decides Submit and Clients ──
test('self-signup: nothing paid is open on the real portal, with nothing on', () => {
  const s = portalState(selfAgent({ billing_status: 'none' }), nothing, on, NOW)
  assert.deepEqual(s, { locked: false, grace: false, servicing: false, leads: false, needsServicing: true, self: true, unknown: false })
})

test('self-signup: the billing flag does not matter', () => {
  for (const settings of [on, off, undefined]) assert.equal(portalState(selfAgent(), nothing, settings, NOW).locked, false)
})

test('self-signup: a lapsed payer (past_due after grace) or canceled after the period is open, without servicing', () => {
  for (const over of [{ billing_status: 'past_due', billing_grace_until: past }, { billing_status: 'canceled', billing_current_period_end: past }]) {
    const s = portalState(selfAgent(over), nothing, on, NOW)
    assert.equal(s.locked, false)
    assert.equal(s.grace, false)
    assert.equal(s.needsServicing, true)
  }
})

test('self-signup: access unknown (missing, errored, or odd answer) reads as nothing on, not locked', () => {
  for (const access of [null, undefined, 'unknown']) {
    const s = portalState(selfAgent({ billing_status: 'active' }), access, off, NOW)
    assert.equal(s.locked, false, JSON.stringify(access))
    assert.equal(s.unknown, true, JSON.stringify(access))
    assert.equal(s.servicing, false)
    assert.equal(s.leads, false)
    assert.equal(s.needsServicing, true)
    assert.equal(s.self, true)
  }
})

test('self-signup: a profile that looks paid gets no servicing when the database says no', () => {
  const s = portalState(selfAgent({ billing_status: 'active' }), nothing, off, NOW)
  assert.equal(s.servicing, false)
  assert.equal(s.needsServicing, true)
})

test('self-signup: active is open with Servicing', () => {
  const s = portalState(selfAgent({ billing_status: 'active' }), servicing, on, NOW)
  assert.deepEqual(s, { locked: false, grace: false, servicing: true, leads: false, needsServicing: false, self: true, unknown: false })
})

test('self-signup: past_due inside the grace period is open with the grace banner', () => {
  const s = portalState(selfAgent({ billing_status: 'past_due', billing_grace_until: soon }), servicing, on, NOW)
  assert.equal(s.locked, false)
  assert.equal(s.grace, true)
})

test('self-signup: canceled inside the paid period is open, with no grace banner', () => {
  const s = portalState(selfAgent({ billing_status: 'canceled', billing_current_period_end: soon }), servicing, on, NOW)
  assert.equal(s.locked, false)
  assert.equal(s.grace, false)
})

test('self-signup: billing_exempt is open, even if the access answer is missing', () => {
  for (const access of [nothing, null, 'unknown']) {
    const s = portalState(selfAgent({ billing_exempt: true }), access, on, NOW)
    assert.equal(s.locked, false)
    assert.equal(s.servicing, true)
  }
})

test('self-signup: leads active (with Servicing too) is open', () => {
  const s = portalState(selfAgent({ billing_status: 'active' }), both, on, NOW)
  assert.equal(s.locked, false)
  assert.equal(s.leads, true)
  assert.equal(s.needsServicing, false)
})

test('self-signup: a Leads-only payer is open but needsServicing', () => {
  const s = portalState(selfAgent({ billing_status: 'none' }), leadsOnly, on, NOW)
  assert.equal(s.locked, false)
  assert.equal(s.leads, true)
  assert.equal(s.servicing, false)
  assert.equal(s.needsServicing, true)
})


// ── Everyone else is never locked ───────────────────────────────────────────
test('fulfillment is never locked', () => {
  for (const signup_source of ['invite', 'self', undefined]) {
    const s = portalState({ role: 'fulfillment', billing_status: 'none', signup_source }, nothing, on, NOW)
    assert.equal(s.locked, false, String(signup_source))
    assert.equal(s.servicing, true)
  }
  assert.equal(billingAccess({ role: 'fulfillment', billing_status: 'none' }, true, NOW).locked, false)
})

test('admin is never locked', () => {
  for (const signup_source of ['invite', 'self', undefined]) {
    const s = portalState({ role: 'admin', billing_status: 'none', signup_source }, null, on, NOW)
    assert.equal(s.locked, false, String(signup_source))
  }
  assert.equal(billingAccess({ role: 'admin', billing_status: 'none' }, true, NOW).locked, false)
})

test('no profile (not loaded yet) is not locked', () => {
  assert.equal(portalState(null, null, on, NOW).locked, false)
  assert.equal(portalState(undefined, 'unknown', on, NOW).locked, false)
})

test('a comped agent (billing_exempt) is never locked', () => {
  assert.equal(portalState(agent({ billing_exempt: true }), null, on, NOW).locked, false)
})

// ── What each page shows ────────────────────────────────────────────────────
test('gateView: a new self-signup (nothing on) sees every page, with Start Servicing on Book, Submit and Clients', () => {
  const s = portalState(selfAgent(), nothing, on, NOW)
  for (const p of ['/agent', '/agent/activity', '/messages', '/settings', '/agent/billing', '/agent/leads', '/agent/more', '/agent/calendar']) {
    assert.equal(gateView(s, p), 'open', p)
  }
  for (const p of ['/agent/book', '/agent/submit', '/agent/clients']) assert.equal(gateView(s, p), 'servicing', p)
  for (const view of ['welcome', 'confirm', 'unlocked']) {
    for (const p of ['/agent', '/agent/billing', '/agent/submit']) assert.notEqual(gateView(s, p), view, `${view} is gone (P1114)`)
  }
})

test('gateView: a Leads-only payer is told to add Servicing on Book and Clients only', () => {
  const s = portalState(selfAgent(), leadsOnly, on, NOW)
  assert.equal(gateView(s, '/agent/book'), 'servicing'); assert.equal(gateView(s, '/agent/submit'), 'servicing')
  assert.equal(gateView(s, '/agent/clients'), 'servicing')
  assert.equal(gateView(s, '/agent'), 'open')
  assert.equal(gateView(s, '/agent/leads'), 'open')
})

test('gateView: an unlocked agent sees every page', () => {
  const s = portalState(selfAgent({ billing_status: 'active' }), servicing, on, NOW)
  for (const p of ['/agent', '/agent/book', '/agent/submit', '/agent/clients', '/agent/billing']) assert.equal(gateView(s, p), 'open', p)
})

test('gateView: one client page (/agent/clients/<id>) follows the Clients rules', () => {
  const id = '/agent/clients/abc'
  assert.equal(gateView(portalState(selfAgent(), leadsOnly, on, NOW), id), 'servicing', 'Leads only')
  assert.equal(gateView(portalState(selfAgent(), nothing, on, NOW), id), 'servicing', 'nothing on')
  assert.equal(gateView(portalState(agent(), nothing, on, NOW), id), 'servicing', 'invited, nothing on (P1153)')
  assert.equal(gateView(portalState(selfAgent({ billing_status: 'active' }), servicing, on, NOW), id), 'open', 'Servicing agent')
})
