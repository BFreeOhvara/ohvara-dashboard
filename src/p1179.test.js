// P1179 — one answer to "does this agent have Servicing?": the product is on, or an admin turned it on for a comped
// account. Null/unknown = off; comped or test alone = not on.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasServicingOf, servicingTurnedOn, withServicing } from './lib/servicingOn.js'
import { hasServicingOf as overviewRule } from './lib/overviewBook.js'
import { canSubmitForServicing } from './lib/leadOutcomes.js'
import { canServe } from './lib/products.js'
import { agentIndex } from './template/findIndex.js'

const agent = extra => ({ role: 'agent', billing_exempt: false, ...extra })
const comped = extra => agent({ billing_exempt: true, ...extra })

test('bought it: on, whatever the flag says', () => {
  assert.equal(hasServicingOf(agent({ has_servicing: false }), ['servicing']), true)
  assert.equal(canServe(['leads', 'servicing']), true)
})

test('not bought: off, even with the column default (Nate, any paying agent)', () => {
  assert.equal(hasServicingOf(agent({ has_servicing: true }), []), false)
  assert.equal(hasServicingOf(agent({ has_servicing: true, billing_status: 'active' }), ['leads']), false)
})

test('comped: only when turned on', () => {
  assert.equal(hasServicingOf(comped({ has_servicing: true })), true, 'Avery Demo')
  assert.equal(hasServicingOf(comped({ has_servicing: false }), ['reactivation']), false, 'Test Agent after 337')
  assert.equal(hasServicingOf(comped({})), false)
  assert.equal(hasServicingOf(comped({ has_servicing: null })), false)
  assert.deepEqual(withServicing(['leads'], comped({ has_servicing: true })), ['leads', 'servicing'])
  assert.deepEqual(withServicing(['leads'], comped({ has_servicing: false })), ['leads'])
})

test('unknown is off, and the old helpers agree', () => {
  for (const p of [null, undefined, {}, agent({ has_servicing: null }), comped({ has_servicing: false })]) {
    assert.equal(servicingTurnedOn(p), false)
    assert.equal(overviewRule(p), false)
    assert.equal(canSubmitForServicing(p), false)
  }
  assert.equal(canServe(null), false)
})

test('search: the Your book card only with Servicing', () => {
  const has = () => false
  const nav = new Set(['overview', 'leads', 'clients', 'calendar', 'activity', 'billing'])
  const ids = serve => agentIndex({ nav, has, serve }).map(e => e.id)
  assert.equal(ids(false).includes('s-book'), false)
  assert.equal(ids(true).includes('s-book'), true)
})
