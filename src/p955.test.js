// P955 — pick what you need: the shared product rules (src/lib/products.js) and Billing → Your products' pure part
// (src/template/productsView.js): nav per purchase, removal, the suggestion, the quote lines and the sample quote.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PRODUCTS, ORDER, norm, has, monthly, label, navFor, suggestion, afterRemove, signupNeeds } from './lib/products.js'
import { PRICES, BOOK_V3, tiersOf } from './lib/priceBook.js'
import { REACT_DEFAULTS } from './lib/reactivation.js'
import { pickedOf, productsWord, stateOf, canRemove, removeWords, quoteLines, thenSentence, billState, nextMonth, sampleQuote, tabsFor, failWords, addResultWords, clampDaily, bandRange, dayWords, costOf } from './template/productsView.js'

const keys = s => [...s].sort()

test('norm keeps one order, no repeats, only known products', () => {
  assert.deepEqual(norm(['reactivation', 'leads', 'leads', 'nope', 'servicing']), ['leads', 'servicing', 'reactivation'])
  assert.deepEqual(norm(null), [])
  assert.deepEqual(ORDER, ['leads', 'servicing', 'reactivation'])
  assert.ok(has(['servicing'], 'servicing') && !has(['servicing'], 'leads'))
  assert.equal(label(['reactivation', 'leads']), 'Leads + Your own leads')
  assert.equal(label([]), 'Nothing yet')
})

test('monthly: Leads or Servicing; Reactivation alone is nothing monthly', () => {
  assert.equal(monthly(['leads']), true)
  assert.equal(monthly(['servicing', 'reactivation']), true)
  assert.equal(monthly(['reactivation']), false)
  assert.deepEqual(signupNeeds(['reactivation']), { plan: false, details: false, clientsAfter: false, charge: false })
  assert.deepEqual(signupNeeds(['leads', 'servicing']), { plan: true, details: true, clientsAfter: true, charge: true })
})

test('navFor: P1114b every tab for every agent, whatever they bought', () => {
  const all = ['activity', 'billing', 'calendar', 'overview', 'leads', 'clients']
  for (const p of [['leads'], ['reactivation'], ['servicing'], [], ['servicing', 'reactivation']]) assert.deepEqual(keys(navFor(p)), keys(all), p.join(','))
  const TABS = [{ key: 'overview' }, { key: 'leads' }, { key: 'clients' }, { key: 'calendar' }, { label: 'More' }]
  assert.deepEqual(tabsFor(TABS, ['servicing']).map(t => t.key || t.label), ['overview', 'leads', 'clients', 'calendar', 'More'])
  assert.deepEqual(tabsFor(TABS, []).map(t => t.key || t.label), ['overview', 'leads', 'clients', 'calendar', 'More'])
})

test('suggestion: Add Leads for anyone without it; P1116: then Servicing (no longer included), nothing otherwise', () => {
  assert.equal(suggestion(['reactivation']), 'leads')
  assert.equal(suggestion(['servicing']), 'leads')
  assert.equal(suggestion(['leads']), 'servicing')
  assert.equal(suggestion(['leads', 'reactivation']), 'servicing')
  assert.equal(suggestion(['leads', 'servicing']), null)
  assert.equal(suggestion(['leads', 'servicing', 'reactivation']), null)
})

test('afterRemove: removing the last monthly product leaves Reactivation', () => {
  assert.deepEqual(afterRemove(['leads', 'servicing'], 'leads'), ['servicing'])
  assert.deepEqual(afterRemove(['leads'], 'leads'), ['reactivation'])
  assert.deepEqual(afterRemove(['servicing', 'reactivation'], 'servicing'), ['reactivation'])
  assert.deepEqual(afterRemove(['leads', 'reactivation'], 'reactivation'), ['leads'])
})

test('the products words carry the price book prices', () => {
  const m = n => `$${Number(n).toLocaleString('en-US')}`
  // P1116: one plan, so no "from"
  assert.equal(PRODUCTS.leads.price, `${m(PRICES.tiers[0].monthly)} a month`)
  assert.match(PRODUCTS.leads.sub, new RegExp(`\\${m(PRICES.setupFee)} setup`))
  assert.equal(PRODUCTS.servicing.price, `${m(PRICES.servicingOnly)} a month`)
  assert.match(PRODUCTS.servicing.sub, new RegExp(`up to ${PRICES.servicingBase} clients`))
  assert.equal(PRODUCTS.reactivation.price, 'Free to upload')  // P1157: no per-appointment charge
  assert.match(PRODUCTS.reactivation.sub, /weekly Dialer \+ Text campaign/)
  // The decided prices (P955): $299 setup, Servicing $499 up to 100 clients (P1116: +$299 per extra 100, was $200).
  // Reactivation (P957): free to upload; P1116: $15 per delivered appointment or hot lead (was $20).
  assert.equal(PRICES.setupFee, 299)
  assert.equal(PRICES.servicingOnly, 499)
  assert.equal(PRICES.servicingBase, 100)
  assert.equal(PRICES.servicingStepPrice, 299)
  assert.equal(REACT_DEFAULTS.deliveredCents, 0)   // P1157: no per-appointment charge
  assert.equal(REACT_DEFAULTS.minLeads, undefined)
})

test('pickedOf: picked, or the old one-word products', () => {
  assert.deepEqual(pickedOf({ picked: ['reactivation', 'leads'] }), ['leads', 'reactivation'])
  assert.deepEqual(pickedOf({ products: 'servicing' }), ['servicing'])
  assert.deepEqual(pickedOf({ products: 'both' }), ['leads'])
  assert.equal(productsWord(['servicing', 'reactivation']), 'servicing')
  assert.equal(productsWord(['leads']), 'both')
})

test('stateOf: on, off, ending (a removal waits), starting', () => {
  const b = { picked: ['leads', 'reactivation'], next: null }
  assert.equal(stateOf(b, 'leads').kind, 'on')
  assert.equal(stateOf(b, 'servicing').kind, 'off')
  const r = { picked: ['leads'], next: ['reactivation'], nextFrom: '2026-12-01' }
  assert.deepEqual(stateOf(r, 'leads'), { kind: 'ending', on: '2026-12-01' })
  assert.deepEqual(stateOf(r, 'reactivation'), { kind: 'starting', on: '2026-12-01' })
  assert.equal(canRemove(r, 'leads'), false) // already ending: Keep instead
  assert.equal(canRemove({ picked: ['reactivation'] }, 'reactivation'), false) // never the last product
  assert.equal(canRemove({ picked: ['leads', 'reactivation'] }, 'reactivation'), true)
})

test('removeWords: next bill date for monthly products, at once for Reactivation', () => {
  const b = { picked: ['leads'], planMonth: { today: '2026-11-02', start: '2026-11-01', next: '2026-12-01' } }
  const w = removeWords(b, 'leads')
  assert.equal(w.lines[0], `Ends on ${dayWords('2026-12-01')}. You keep it until then.`)
  assert.match(w.lines.join(' '), /keep your portal and Your own leads/)
  const two = removeWords({ ...b, picked: ['leads', 'servicing'] }, 'servicing')
  assert.doesNotMatch(two.lines.join(' '), /portal and Your own leads/)
  assert.deepEqual(removeWords(b, 'reactivation').lines[0], 'Lists already started keep running on your Dialer + Text campaign.')
})

test('P990 sampleQuote: no days. Nothing monthly: full price today, renews today next month. P1116: Leads and Servicing apart', () => {
  const m = { today: '2026-11-02', start: '2026-11-01', next: '2026-12-01' }
  const now = new Date(2026, 10, 13, 12)
  // P1116: Servicing is its own plan beside Leads (v3 refused it as 'included'); one setup per account, already paid.
  const onLeads = sampleQuote({ picked: ['leads'], planMonth: m, setupPaid: 'Mon, Sep 28', leadsSetupPaid: true }, { product: 'servicing' }, now)
  // P1157: Leads already runs, so Servicing is prorated to the one bill date (18 of 30 days), then on the one bill.
  assert.deepEqual([onLeads.setup_cents, onLeads.plan_cents, onLeads.upgrade, onLeads.total_cents, onLeads.days_left, onLeads.bill_to], [0, 29940, false, 29940, 18, '2026-12-01'])
  assert.equal(thenSentence(onLeads), 'Today: $299.40 for the rest of November. Then $1,198 every month on the 1st.')
  const rx = { picked: ['reactivation'], planMonth: m, setupPaid: null, leadsSetupPaid: false }
  const sv = sampleQuote(rx, { product: 'servicing' }, now)
  assert.equal(sv.setup_cents, 29900)
  assert.equal(sv.prorated, false)
  assert.equal(sv.plan_cents, 49900, 'Nov 13: $499, not $482.37')
  assert.equal(sv.bill_from, '2026-11-13')
  assert.equal(sv.bill_to, '2026-12-13')
  assert.equal(thenSentence({ ...sv, setup_cents: 0, total_cents: 49900 }), 'Today: $499. Then $499 every month on the 13th.')
  const ld = sampleQuote(rx, { product: 'leads', tier: 'leads', daily: 100 }, now)
  assert.equal(ld.tier, 'leads')
  assert.equal(ld.label, 'Fresh leads')
  assert.equal(ld.setup_cents, 29900)
  assert.equal(ld.plan_cents, 69900)
  assert.equal(ld.days.length, 4, 'first paid days = SETTINGS.daysAhead (4, P1135)')
  assert.equal(ld.spend_cents, 40000)
  assert.equal(ld.fee_cents, 4000)
  assert.equal(ld.total_cents, 29900 + 69900 + 40000 + 4000)
  // An old saved key (v3's 'growth') reads as the one plan.
  assert.equal(sampleQuote(rx, { product: 'leads', tier: 'growth', daily: 100 }, now).plan_cents, 69900)
  // P1116: Leads while Servicing runs is the Leads price (no difference), and no second setup.
  const svc = { picked: ['servicing'], planMonth: m, setupPaid: 'Mon, Nov 1', leadsSetupPaid: false }
  const upq = sampleQuote(svc, { product: 'leads', tier: 'leads', daily: 100 }, now)
  assert.equal(upq.upgrade, false)
  assert.equal(upq.from_label, null)
  assert.equal(upq.setup_cents, 0, 'one setup per account')
  // P1157: one bill, one date: the $699 is prorated to Servicing's bill date (Nov 13 → Dec 1, 18 of 30 days).
  assert.equal(upq.plan_cents, 41940, 'prorated $699, not the difference from Servicing')
  assert.equal(upq.total_cents, 41940 + 40000 + 4000)
  assert.equal(upq.bill_to, '2026-12-01', 'the one bill date')
  assert.equal(sampleQuote(rx, { product: 'reactivation' }).total_cents, 0)
  assert.equal(nextMonth('2027-01-31'), '2027-02-28', 'the 31st renews on the last day of a short month')
  assert.equal(nextMonth('2026-12-13'), '2027-01-13')
})

test('P990 quoteLines: setup, the first month (or the difference), first days of leads, total; no days left', () => {
  const q = { label: 'Growth', setup_cents: 29900, plan_cents: 149900, monthly_cents: 149900, prorated: false, bill_to: '2026-12-13', days: ['a', 'b'], spend_cents: 20000, fee_cents: 2400, total_cents: 202200 }
  const rows = quoteLines(q)
  // P1114b: the leads row split into lead spend and the booking desk
  assert.deepEqual(rows.map(r => r.key), ['setup', 'plan', 'spend', 'desk', 'total'])
  assert.equal(rows[1].label, 'Growth, first month')
  assert.equal(rows[2].label, 'Lead spend, first 2 days')
  assert.equal(rows[2].cents, 20000)
  assert.equal(rows[3].label, 'Booking desk (12% of lead spend)')
  assert.equal(rows[3].cents, 2400)
  assert.equal(rows[4].label, 'Charged today')
  assert.equal(thenSentence(q), 'Today: $2,022. Then $1,499 every month on the 13th, plus your daily lead spend and booking desk each night.')
  // the sign-up quote (billing_signup_quote): no monthly_cents, no bill_to: the lead plan, renewing on today's date
  const sq = { label: 'Growth', setup_cents: 29900, plan_cents: 149900, lead_plan_cents: 149900, days: ['2026-12-02', '2026-12-03'], spend_cents: 20000, fee_cents: 2400, total_cents: 202200 }
  assert.deepEqual(quoteLines(sq).map(r => r.cents), [29900, 149900, 20000, 2400, 202200])
  assert.equal(thenSentence(sq, new Date(2026, 11, 1, 12)), 'Today: $2,022. Then $1,499 every month on the 1st, plus your daily lead spend and booking desk each night.')
  assert.equal(thenSentence({ label: 'Servicing', plan_cents: 0, monthly_cents: 0, total_cents: 0, days: [] }), '')
  const u = quoteLines({ ...q, upgrade: true, from_label: 'Servicing', from_cents: 49900, plan_cents: 100000, setup_cents: 0, days: [] })
  assert.equal(u[0].label, 'Growth, the difference from Servicing')
  assert.match(u[0].sub, /Servicing stops/)
  assert.doesNotMatch(JSON.stringify(rows), /days left/)
  assert.deepEqual(quoteLines({ total_cents: 0, days: [], setup_cents: 0, plan_cents: 0, monthly_cents: 0 }).map(r => r.key), ['total'])
})

test('P990 billState: lead plan, Servicing only, none', () => {
  assert.equal(billState(['leads', 'reactivation']), 'lead')
  assert.equal(billState(['leads', 'servicing']), 'lead')
  assert.equal(billState(['servicing']), 'servicing')
  assert.equal(billState(['reactivation']), 'none')
  assert.equal(billState([]), 'none')
})

test('failure words always say nothing was charged', () => {
  for (const code of ['details_missing', 'already_have', 'pending_removal', 'no_card']) assert.match(failWords({ code }), /Nothing was charged/)
  assert.match(failWords({ hint: 'no_card' }), /right here/) // P1160: never "Add a card"
  assert.match(failWords({ code: 'test_account' }), /never charged/)
  assert.match(failWords(new Error('Boom')), /^Boom\. Nothing was charged\.$/)
  assert.equal(addResultWords({ status: 'paid' }, 'Servicing').ok, true)
  assert.match(addResultWords({ status: 'failed' }, 'Leads').text, /Nothing was charged/)
  assert.match(addResultWords({ status: 'due', skipped: true }, 'Leads').text, /aren’t switched on/)
})

test('the daily spend stays inside the band, never under the paid minimum', () => {
  // v3's Growth band (a founding lock); P1116's one plan runs $50-$500.
  const growth = tiersOf(BOOK_V3).find(t => t.key === 'growth')
  assert.deepEqual(bandRange(growth), { lo: 76, hi: 200 })
  assert.equal(clampDaily(growth, 500), 200)
  assert.equal(clampDaily(growth, 10), 76)
  assert.deepEqual(bandRange(PRICES.tiers[0]), { lo: 50, hi: 500 })
  assert.equal(clampDaily(PRICES.tiers[0], 20), Math.max(PRICES.tiers[0].from, PRICES.paidMinDaily))
  assert.equal(costOf({ tier: 'leads' }, 'leads').big, '$699 a month')
  assert.equal(costOf({ tier: 'pro' }, 'leads').big, '$699 a month', 'an old v3 key reads as the one plan')
  assert.equal(costOf({ clients: { total: 250 } }, 'servicing').big, `$${(PRICES.servicingOnly + 2 * PRICES.servicingStepPrice).toLocaleString('en-US')} a month`)
})

test('agent screens for products never name the ad side or the vendors', () => {
  const text = ['src/template/Products955.jsx', 'src/template/productsView.js', 'src/lib/products.js']
    .map(f => readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/className="[^"]*"/g, '').replace(/import .*$/gm, '')).join(' ')
  assert.doesNotMatch(text, /\b(Meta|Google|GoHighLevel|ads?)\b/i)
})
