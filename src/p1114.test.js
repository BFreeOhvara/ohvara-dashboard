// P1114 — no pay wall: a self-signup lands on the real portal with nothing on and pays when they start something.
// Run: node --test src/p1114.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { canServe, navFor } from './lib/products.js'
import { pickedOf, billState } from './template/productsView.js'
import { loadProducts } from './lib/leadSpend.js'

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

test('a self-signup with nothing on has no products: no Leads default', () => {
  assert.deepEqual(pickedOf({ self: true, picked: [] }), [])
  assert.deepEqual(pickedOf({ self: true, picked: ['servicing'] }), ['servicing'])
  assert.equal(billState(pickedOf({ self: true, picked: [] })), 'none')
  // P1114b: every tab even with nothing on; each page shows its empty state
  assert.deepEqual([...navFor([])].sort(), ['activity', 'billing', 'calendar', 'clients', 'leads', 'overview'])
})

test('invited agents keep the old fallback (an empty or missing pick reads from the one-word products)', () => {
  assert.deepEqual(pickedOf({ picked: [] }), ['leads'])
  assert.deepEqual(pickedOf({ products: 'servicing' }), ['servicing'])
  assert.deepEqual(pickedOf(undefined), ['leads'])
})

test('canServe: strict (self-signup) needs Servicing (P1116: Leads no longer includes it); old accounts with unknown picks still serve', () => {
  assert.equal(canServe([], { strict: true }), false)
  assert.equal(canServe(['reactivation'], { strict: true }), false)
  assert.equal(canServe(['leads'], { strict: true }), false)
  assert.equal(canServe(['leads', 'servicing'], { strict: true }), true)
  assert.equal(canServe(['servicing'], { strict: true }), true)
  assert.equal(canServe([]), true)
  assert.equal(canServe(undefined), true)
  assert.equal(canServe(['reactivation']), false)
})

const fakeDb = row => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) }) })

test('loadProducts: no billing row = nothing picked and never signed up; the card label rides along', async () => {
  const none = await loadProducts(fakeDb(null), 'a')
  assert.deepEqual(none.picked, [])
  assert.equal(none.signedUp, false)
  assert.equal(none.card, null)
  const row = await loadProducts(fakeDb({ picked: null, signed_up_at: null, setup_paid_at: null, card_label: 'Visa ending 4242', card_on_file_at: '2026-12-01' }), 'a')
  assert.deepEqual(row.picked, [])
  assert.deepEqual(row.card, { label: 'Visa ending 4242', onFile: true })
})

test('the old gate views and their redirects are gone', () => {
  assert.equal(existsSync(new URL('./components/agent/LockedWelcome.jsx', import.meta.url)), false)
  for (const f of ['src/hooks/usePortalAccess.js', 'src/components/layout/BillingGate.jsx', 'src/components/layout/ShellSwap.jsx', 'src/pages/agent/More.jsx']) {
    const s = read(f)
    for (const bad of ['#plans', '?pick=', "'confirm'", "'unlocked'", "'welcome'", 'session_id']) assert.ok(!s.includes(bad), `${f} still has ${bad}`)
  }
  assert.ok(read('src/pages/Signup.jsx').includes('Make your account and your portal opens right away.'))
})
