// P1116 — new pricing (Brayden, Dec 2): price book version 4. One Fresh leads plan ($699 a month, any spend $50-$500 a
// day) + 10% on top of the spend; Servicing is its own plan ($499 up to 100 clients, all count, +$299 per extra 100);
// one $299 setup per account; Your own leads $15 per appointment or hot lead. Version 4 lives in
// supabase/migrations/295_p1116_new_pricing.sql and in src/lib/priceBook.js, number for number.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, globSync } from 'node:fs'
import { BOOK, BOOK_V3, BILLING_SETTINGS, PRICES, SETTINGS, tierFor, nightlyCharge, servicingOnlyPrice } from './lib/priceBook.js'
import { canServe, suggestion, PRODUCTS } from './lib/products.js'
import { sampleQuote } from './template/productsView.js'
import { TIERS, tierOf, monthlyBill, addedQuote, nightlyFor } from './template/spendPlan.js'
import { REACT_DEFAULTS, REACT_PRICE_LINE, reactPriceLine } from './lib/reactivation.js'

const SQL = readFileSync('supabase/migrations/295_p1116_new_pricing.sql', 'utf8')
// The version 4 insert, from its values to the note.
const V4 = SQL.slice(SQL.indexOf('values (4, billing_today()'), SQL.indexOf("'P1116 (Brayden, Dec 2)"))
// A number (or null) set in the version 4 book: 'key', value.
const sqlValue = k => {
  const m = new RegExp(`'${k}', (null|[0-9.]+)[,)]`).exec(V4)
  assert.ok(m, `${k} is in version 4`)
  return m[1] === 'null' ? null : Number(m[1])
}

test('the client price book is the migration\'s version 4, number for number, and final', () => {
  assert.equal(BOOK.version, 4)
  assert.equal(BOOK.status, 'final')
  assert.match(SQL, /values \(4, billing_today\(\), 'final'/)
  assert.ok(V4.length > 0)
  // One plan, no Starter / Growth / Pro.
  assert.deepEqual(BOOK.tiers, [{ key: 'leads', label: 'Fresh leads', from: 50, to: 500, monthly_cents: 69900 }])
  for (const t of BOOK.tiers) {
    const re = new RegExp(`'key', '${t.key}',\\s*'label', '${t.label}',\\s*'from', ${t.from},\\s*'to', ${t.to},\\s*'monthly_cents', ${t.monthly_cents}\\)`)
    assert.match(V4, re, `tier ${t.key}`)
  }
  assert.equal((V4.match(/jsonb_build_object\('key', '/g) || []).length, BOOK.tiers.length, 'no other tier in version 4')
  for (const k of ['lead_fee_rate', 'servicing_only_cents', 'servicing_base_clients', 'servicing_step_clients', 'servicing_step_cents',
    'included_added_clients', 'paid_min_daily_cents', 'grace_days', 'card_fee_rate', 'low_days']) {
    assert.equal(sqlValue(k), BOOK[k], k)
  }
  assert.equal(BOOK.lead_fee_rate, 0.10)
  assert.equal(BOOK.servicing_only_cents, 49900)
  assert.equal(BOOK.servicing_base_clients, 100)
  assert.equal(BOOK.servicing_step_cents, 29900)
  assert.equal(BOOK.included_added_clients, null, 'Leads includes no servicing')
  const s = BOOK.setup
  assert.deepEqual(s, { mode: 'fee', fee_cents: 29900, min_months: 0, refundable: false })
  assert.match(V4, new RegExp(`'setup', jsonb_build_object\\('mode', '${s.mode}', 'fee_cents', ${s.fee_cents}, 'min_months', ${s.min_months}, 'refundable', ${s.refundable}\\)`))
  assert.doesNotMatch(SQL, /(update|delete from)\s+public\.billing_price_book/i, 'the book stays append-only')
  // Version 3 stays, unchanged, for founding locks (src/p909.test.js checks it against 249).
  assert.equal(BOOK_V3.version, 3)
  assert.equal(BOOK_V3.tiers.length, 3)
})

test('the screens read version 4: one plan, the 10% booking desk, Servicing apart, the settings', () => {
  assert.equal(PRICES.version, 4)
  assert.equal(PRICES.oneTier, true)
  assert.equal(PRICES.leadsIncludeServicing, false)
  assert.equal(PRICES.leadFee, 0.1)
  assert.equal(PRICES.setupFee, 299)
  assert.equal(PRICES.includedAdded, null)
  assert.deepEqual(TIERS.map(t => [t.key, t.label, t.from, t.to, t.monthly]), [['leads', 'Fresh leads', 50, 500, 699]])
  // An old saved key (v3's starter/growth/pro) or none reads as the one plan.
  for (const k of ['leads', 'starter', 'growth', 'pro', null, undefined]) assert.equal(tierFor(k).key, 'leads', String(k))
  for (const d of [0, 50, 75, 76, 200, 201, 500, 750]) assert.equal(tierOf(d).key, 'leads', `at ${d}`)
  assert.equal(monthlyBill({ spend: { daily: 50 } }).membership, 699)
  assert.equal(monthlyBill({ spend: { daily: 500 } }).membership, 699)
  // Servicing: $499 up to 100 clients (all count, with or without Leads), +$299 per started 100.
  assert.deepEqual([0, 100, 101, 200, 201].map(n => servicingOnlyPrice(n)), [499, 499, 798, 798, 1097])
  assert.equal(addedQuote({ products: 'both', clients: { total: 100, added: 10 } }, 1).change, 299)
  // billing_settings: four days paid at the start, then one more each night (P1135, Brayden Dec 8), the upgrade nudge after 20 booked.
  assert.equal(BILLING_SETTINGS.days_ahead, 4)
  assert.equal(BILLING_SETTINGS.upgrade_nudge_after, 20)
  assert.equal(SETTINGS.daysAhead, 4)
  assert.equal(SETTINGS.nudgeAfter, 20)
  assert.match(SQL, /add column if not exists upgrade_nudge_after int default 20\b/)
  // The products card: no "from" with one plan.
  assert.equal(PRODUCTS.leads.price, '$699 a month')
})

test('the nightly charge is the spend + 10%: $100 is $110', () => {
  assert.deepEqual(nightlyCharge({ daily: 100 }), { spend: 100, credit: 0, net: 100, fee: 10, total: 110, rate: 0.1 })
  assert.equal(nightlyFor('paid', 100).total, 110)
  assert.equal(nightlyCharge({ daily: 100, credit: 10 }).total, 99, 'what wasn\'t spent comes off with its 10%')
  assert.equal(nightlyCharge({ daily: 500 }).total, 550)
})

test('canServe and suggestion: Servicing is its own plan, Leads no longer serves', () => {
  assert.equal(canServe(['servicing']), true)
  assert.equal(canServe(['leads', 'servicing']), true)
  assert.equal(canServe(['leads']), false, 'Leads alone: sold leads stay on the board')
  assert.equal(canServe(['leads', 'reactivation']), false)
  assert.equal(canServe(['leads'], { strict: true }), false)
  assert.equal(canServe(['reactivation']), false)
  assert.equal(canServe(undefined), true, 'old accounts with unknown picks still serve')
  assert.equal(suggestion([]), 'leads')
  assert.equal(suggestion(['reactivation']), 'leads')
  assert.equal(suggestion(['servicing']), 'leads')
  assert.equal(suggestion(['leads']), 'servicing')
  assert.equal(suggestion(['leads', 'servicing']), null)
})

test('sampleQuote: Leads with Servicing running is prorated onto the one bill (P1157; was the full $699), setup only if the account hasn\'t paid one', () => {
  const m = { today: '2026-12-02', start: '2026-12-01', next: '2027-01-01' }
  const now = new Date(2026, 11, 2, 12)
  const svcPaid = { picked: ['servicing'], planMonth: m, setupPaid: 'Mon, Nov 2', leadsSetupPaid: false }
  const q = sampleQuote(svcPaid, { product: 'leads', tier: 'leads', daily: 100 }, now)
  assert.equal(q.upgrade, false)
  assert.equal(q.from_cents, null)
  assert.equal(q.plan_cents, 67645)   // P1157: Dec 2 → Jan 1 = 30 of 31 days of $699
  assert.equal(q.setup_cents, 0, 'one $299 setup per account')
  assert.deepEqual(q.days, ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'], 'first paid days = SETTINGS.daysAhead (4, P1135)')
  assert.equal(q.spend_cents, 40000)
  assert.equal(q.fee_cents, 4000)
  assert.equal(q.total_cents, 67645 + 40000 + 4000)
  assert.equal(q.bill_from, '2026-12-01')
  assert.equal(q.bill_to, '2027-01-01')
  assert.equal(q.then_cents, 69900 + 49900, 'then one bill: Fresh leads + Servicing')
  // Servicing on, setup not paid yet (an invited account): the setup is charged with Leads.
  const svcUnpaid = sampleQuote({ ...svcPaid, setupPaid: null }, { product: 'leads', tier: 'leads', daily: 100 }, now)
  assert.equal(svcUnpaid.setup_cents, 29900)
  assert.equal(svcUnpaid.total_cents, 29900 + 67645 + 40000 + 4000)
  // Servicing added to Leads: its own plan, no 'included' refusal, no second setup.
  const onLeads = sampleQuote({ picked: ['leads'], planMonth: m, setupPaid: 'Mon, Nov 2', leadsSetupPaid: true }, { product: 'servicing' }, now)
  assert.deepEqual([onLeads.plan_cents, onLeads.setup_cents, onLeads.total_cents], [48290, 0, 48290])
  // Fresh account: setup + $699 + four days (P1135) + 10%.
  const fresh = sampleQuote({ picked: ['reactivation'], planMonth: m, setupPaid: null, leadsSetupPaid: false }, { product: 'leads', daily: 50 }, now)
  assert.equal(fresh.total_cents, 29900 + 69900 + 20000 + 2000)
})

test('Your own leads: $15 per appointment or hot lead (P1116), retired by P1157: included in the weekly plan', () => {
  assert.equal(REACT_DEFAULTS.deliveredCents, 0)
  assert.equal(REACT_PRICE_LINE, 'Free to upload. Campaigns run on your weekly Dialer + Text campaign. No charge per appointment or hot lead.')
  assert.equal(reactPriceLine(), REACT_PRICE_LINE)
  assert.equal(PRODUCTS.reactivation.price, 'Free to upload')
  assert.match(SQL, /update public\.reactivation_settings set delivered_cents = 1500/)
})

test('no v3 plan key is left in the portal source', () => {
  const files = globSync('src/**/*.{js,jsx}').map(p => p.replaceAll('\\', '/'))
    .filter(f => !f.endsWith('.test.js') && f !== 'src/lib/priceBook.js')
  for (const f of files) {
    const src = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '')
    assert.doesNotMatch(src, /['"](starter|growth|pro)['"]/, `${f} names a v3 plan key`)
  }
})

test('one day ahead (Brayden, Dec 2): tonight charges tomorrow; the paid list is today + tomorrow', async () => {
  const { paidAhead } = await import('./template/spendPlan.js')
  const { firstDays } = await import('./lib/priceBook.js')
  const base = { today: 'Mon', tomorrow: 'Tue', forDay: 'Tue', nights: [{ day: 'Mon', status: 'paid' }] }
  assert.deepEqual(paidAhead(base).map(d => [d.label, d.status]), [['Today', 'paid'], ['Tomorrow', 'tonight']])
  const declined = { ...base, nights: [...base.nights, { day: 'Tue', status: 'failed' }] }
  assert.deepEqual(paidAhead(declined).map(d => d.status), ['paid', 'failed'])
  // Two days ahead still reads the old way.
  assert.equal(paidAhead({ ...base, forDay: 'Wed' }).length, 3)
  assert.equal(firstDays(), 'first 4 days')
  assert.equal(firstDays(1), 'first day')
})
