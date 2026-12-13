// P1148 — agent Billing rebuilt for pay-for-what-you-need (no plans).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chargeRows, chargeLabel, ownMonth, servicingParts, thisMonth, thisWeek, spendMonth } from './template/billing1148.js'
import { PRICES } from './lib/priceBook.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')

test('real charges: words with no plan, dates only, due nightly and cancelled left out', () => {
  const rows = chargeRows([
    { id: 1, kind: 'nightly', status: 'due', cents: 11000, at: '2026-12-10T20:00:00Z', for_day: '2026-12-14' },
    { id: 2, kind: 'nightly', status: 'paid', cents: 11000, spend_cents: 10000, fee_cents: 1000, at: '2026-12-09T20:00:00Z', for_day: '2026-12-13' },
    { id: 3, kind: 'plan_month', status: 'paid', cents: 69900, note: 'Plan, Growth, December', at: '2026-12-01T06:00:00Z' },
    { id: 4, kind: 'reactivation_delivery', status: 'paid', cents: 1500, note: 'Reactivation · hot lead', at: '2026-12-02T15:00:00Z' },
    { id: 5, kind: 'dialer_month', status: 'failed', cents: 9900, at: '2026-12-03T15:00:00Z' },
    { id: 6, kind: 'product_add', status: 'cancelled', cents: 49900, at: '2026-12-04T15:00:00Z' },
  ])
  assert.deepEqual(rows.map(r => r.id), [2, 3, 4, 5])
  assert.equal(rows[0].label, 'Lead spend for Sun, Dec 13')
  assert.equal(rows[0].kind, 'lead'); assert.equal(rows[0].spend, 100); assert.equal(rows[0].fee, 10)
  assert.equal(rows[1].label, 'Monthly products') // a note that says plan is never shown
  assert.equal(rows[2].label, 'Uploaded leads · hot lead')
  assert.equal(rows[3].status, 'declined')
  assert.doesNotMatch(rows.map(r => r.at).join(' '), /AM|PM/)
  assert.equal(chargeLabel({ kind: 'dialer_overage' }), 'Dialer + Text campaign, extra')
})

test('uploaded leads this month: count and total, refunds and declines left out', () => {
  const rows = [
    { kind: 'reactivation_delivery', on: '2026-11-01', amount: 15, status: 'paid' },
    { kind: 'reactivation_delivery', on: '2026-11-02', amount: 15, status: 'paid' },
    { kind: 'reactivation_delivery', on: '2026-11-02', amount: 15, status: 'refunded' },
    { kind: 'reactivation_delivery', on: '2026-10-30', amount: 15, status: 'paid' },
    { kind: 'lead', on: '2026-11-02', amount: 110, status: 'paid' },
  ]
  assert.deepEqual(ownMonth(rows, '2026-11'), { count: 2, total: 30 })
})

test('Servicing: $499 up to 100 clients, then $299 per extra 100', () => {
  assert.equal(PRICES.servicingOnly, 499)
  assert.deepEqual(servicingParts(38), { clients: 38, base: 499, blocks: 0, blockPrice: 299, step: 100, room: 100, total: 499 })
  assert.deepEqual(servicingParts(101), { clients: 101, base: 499, blocks: 1, blockPrice: 299, step: 100, room: 200, total: 798 })
  assert.equal(servicingParts(250).total, 499 + 2 * 299)
})

test('Monthly (P1157): one bill with every monthly product + the team fee; lead spend is its own nightly estimate', () => {
  const m = thisMonth({
    fresh: { monthly: 699, nextBill: 'Tue, Dec 1', spendMonth: spendMonth(100, 0.1) },
    servicing: { monthly: 499, nextBill: 'Tue, Dec 1', paidByTeam: true },
    teamFee: { monthly: 299 },
    nextBill: 'Tue, Dec 1',
    team: 'Summit Life Group',
  })
  assert.deepEqual(m.lines.map(l => l.key), ['fresh', 'servicing', 'team_fee', 'spend'])
  assert.equal(m.lines.find(l => l.key === 'servicing').team, 'Summit Life Group')
  assert.equal(m.bill, 699 + 299)
  assert.equal(m.total, 699 + 299 + spendMonth(100, 0.1))
  assert.equal(m.estimate, true)
  assert.equal(thisMonth({ fresh: { monthly: 699, paused: true, spendMonth: 3000 } }).lines.length, 1) // paused: no spend line
  assert.deepEqual(thisMonth({}), { lines: [], bill: 0, total: 0, estimate: false })
})

test('Weekly (P1157): the Dialer + Text campaign, extra hours and texts added to the next weekly charge', () => {
  assert.equal(thisWeek(null), null)
  const sub = { status: 'active', price_cents: 14900, included_minutes: 1500, overage_cents_per_hour: 500, texts_included: 2000, text_block: 1000, text_block_cents: 1000, period_end: '2026-12-22', weekday: 'Tuesday' }
  const w = thisWeek(sub, { minutes: 1560, texts: 2400 })
  assert.deepEqual([w.price, w.extra, w.next, w.day], [149, 15, 164, 'Tuesday'])
  assert.equal(thisWeek({ ...sub, status: 'canceling' }, { minutes: 0 }).next, 0)
})

test('Billing and phone Billing: no plans, a section per product, Weekly + Monthly (P1157), card, charges', () => {
  const b = read('./template/screens/Billing.jsx')
  const m = read('./template/m/ABilling.jsx')
  const strip = s => s.replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  for (const s of [strip(b), strip(m)]) assert.doesNotMatch(s, /Your plan|Edit plan|Upgrade plan|Change plan|Other plans|Starter|Growth|\bPro\b|Current plan|Plan price/)
  for (const w of ['aria-label="Weekly"', 'aria-label="Monthly"', 'aria-label="Payment method"', 'method-change', 'aria-label="Charges"', 'aria-label="Add a product"', 'title="Uploaded leads"', 'title="Fresh leads"', 'title="Servicing"', 'aria-label="Team"', 'Change daily spend']) assert.ok(b.includes(w), w)
  assert.match(m, /Weekly/); assert.match(m, /Monthly/)
  // days only, never a time, for the next charge and the go-live day
  assert.doesNotMatch(strip(b), /8 PM|at 8|b\.nightly\.at/)
})
