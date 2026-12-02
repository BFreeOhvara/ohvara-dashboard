// P909 — final pricing (model B): plans by daily spend band + 12% of lead spend, $500 a day max, a nightly card charge,
// servicing by book size, the founding lock. Price book version 3 lives in the migration and in src/lib/priceBook.js,
// number for number; the screens read it and nothing else. P1116: version 4 replaced it (src/p1116.test.js); version 3
// stays as BOOK_V3 (founding locks), so its parity and its band/12%/+50 rules are checked here on BOOK_V3 explicitly.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, globSync } from 'node:fs'
import { BOOK_V3 as BOOK, BILLING_SETTINGS, PRICES, SETTINGS, bandText, nightlyCharge, servicingOnlyPrice, pricesOf, extraClients } from './lib/priceBook.js'
import { tierOf, monthlyBill, spendOk, nightlyFor, addedQuote, MAX_DAILY, SLIDER, INCLUDED_ADDED } from './template/spendPlan.js'
import { moneyFor, admSnapshot, PERIODS, agentResults } from './adminshell/data.js'

const V3 = pricesOf(BOOK)

const SQL = readFileSync('supabase/migrations/249_final_pricing.sql', 'utf8')

test('the client price book is the migration\'s version 3, number for number, and final', () => {
  assert.equal(BOOK.version, 3)
  assert.equal(BOOK.status, 'final')
  for (const t of BOOK.tiers) {
    const re = new RegExp(`'key', '${t.key}',\\s*'label', '${t.label}',\\s*'from', ${t.from},\\s*'to', ${t.to},\\s*'monthly_cents', ${t.monthly_cents}\\)`)
    assert.match(SQL, re, `tier ${t.key}`)
  }
  const v3 = SQL.slice(SQL.indexOf('values (3, billing_today()'), SQL.indexOf('P909: final prices, model B'))
  assert.equal((v3.match(/jsonb_build_object\('key', '/g) || []).length, BOOK.tiers.length, 'no other tier in version 3')
  for (const k of ['lead_fee_rate', 'servicing_only_cents', 'servicing_base_clients', 'servicing_step_clients', 'servicing_step_cents',
    'included_added_clients', 'paid_min_daily_cents', 'grace_days', 'card_fee_rate', 'low_days']) {
    assert.match(SQL, new RegExp(`'${k}', ${BOOK[k]}[,)]`), k)
  }
  const s = BOOK.setup
  assert.match(SQL, new RegExp(`'setup', jsonb_build_object\\('mode', '${s.mode}', 'fee_cents', ${s.fee_cents}, 'min_months', ${s.min_months}, 'refundable', ${s.refundable}\\)`))
  assert.match(SQL, /values \(3, billing_today\(\), 'final'/)
  assert.doesNotMatch(SQL, /(update|delete from)\s+public\.billing_price_book/i, 'the book stays append-only')
  // The settings row seeds the same defaults the screens show.
  assert.match(SQL, new RegExp(`max_daily_cents\\s+int not null default ${BILLING_SETTINGS.max_daily_cents}`))
  assert.match(SQL, new RegExp(`charge_hour\\s+int not null default ${BILLING_SETTINGS.charge_hour}`))
  assert.match(SQL, new RegExp(`retry_hour\\s+int not null default ${BILLING_SETTINGS.retry_hour}`))
  assert.match(SQL, new RegExp(`charge_mode\\s+text not null default '${BILLING_SETTINGS.charge_mode}'`))
})

test('v3: the plan follows the daily spend band: $50/75/76/100/200/201/500', () => {
  // P1116: version 4 has one plan for any spend (src/p1116.test.js); the band logic is checked on v3's bands.
  assert.deepEqual([50, 75, 76, 100, 200, 201, 500].map(d => tierOf(d, V3.tiers).key), ['starter', 'starter', 'growth', 'growth', 'growth', 'pro', 'pro'])
  assert.deepEqual(V3.tiers.map(t => [t.label, t.monthly, bandText(t)]),
    [['Starter', 699, '$50 to $75 a day'], ['Growth', 1499, '$76 to $200 a day'], ['Pro', 2999, '$201 to $500 a day']])
  assert.equal(V3.leadFee, 0.12)
  assert.equal(V3.leadsIncludeServicing, true)
  assert.equal(PRICES.setupFee, 299)
  assert.equal(PRICES.setupRefundable, false)
})

test('spend is $50 to $500 a day; an admin can raise one agent', () => {
  assert.equal(MAX_DAILY, 500)
  assert.equal(SLIDER.max, 500)
  assert.equal(SETTINGS.maxDaily, 500)
  assert.equal(spendOk('paid', { daily: 49 }), false)
  assert.equal(spendOk('paid', { daily: 50 }), true)
  assert.equal(spendOk('paid', { daily: 500 }), true)
  assert.equal(spendOk('paid', { daily: 505 }), false)
  assert.equal(spendOk('paid', { daily: 700 }, 750), true, 'admin override')
  // The server holds the same line: a trigger on agent_lead_spend, raised by hand per agent.
  assert.match(SQL, /create constraint trigger lead_spend_max_guard/)
  assert.match(SQL, /Daily lead spend can be up to/)
  assert.match(SQL, /create or replace function public\.admin_billing_max_daily_set/)
})

test('each night the card is charged tomorrow\'s spend x 1.12; what wasn\'t spent comes off with its 12%', () => {
  // v3's 12% (a locked book passes its rate); P1116: the book in effect charges 10% (src/p1116.test.js).
  assert.deepEqual(nightlyCharge({ daily: 100, rate: V3.leadFee }), { spend: 100, credit: 0, net: 100, fee: 12, total: 112, rate: 0.12 })
  assert.equal(nightlyCharge({ daily: 100, credit: 10, rate: V3.leadFee }).total, 100.8)
  assert.equal(nightlyFor('paid', 100).total, 110)
  assert.equal(nightlyFor('pilot', 100).total, 110, 'P914: no pilot, every agent pays the booking desk')
  // True-up: $10 not spent yesterday → tonight is $90 + 10% = $99.
  assert.equal(nightlyFor('paid', 100, 10).total, 99)
  assert.equal(nightlyFor('paid', 50, 60).total, 0, 'credit covers the night')
  // The server: decline → off next day → morning retry; a cleared failure for a passed day is never owed.
  assert.match(SQL, /create or replace function public\.lead_spend_nightly\(/)
  assert.match(SQL, /create or replace function public\.lead_spend_morning_retry\(/)
  assert.match(readFileSync('supabase/functions/lead-spend/core.ts', 'utf8'), /DESCRIPTOR_SUFFIX = 'LEADS'/)
})

test('servicing only: $499 up to 100 clients, +$200 for each extra 100 (v3; P1116: +$299)', () => {
  assert.deepEqual([80, 100, 101, 200, 201, 250].map(n => servicingOnlyPrice(n, V3)), [499, 499, 699, 699, 899, 899])
  assert.deepEqual([80, 100, 101, 200, 201, 250].map(n => servicingOnlyPrice(n)), [499, 499, 798, 798, 1097, 1097])
  assert.equal(monthlyBill({ plan: 'paid', spend: { daily: 0 }, products: 'servicing', clients: { total: 250 } }).total, 1097)
  assert.equal(monthlyBill({ plan: 'paid', spend: { daily: 0 }, products: 'servicing', clients: { total: 80 } }).total, 499)
})

test('lead plans include every policy sold plus 50 added clients (v3); Add clients shows the cost first', () => {
  // v3: Leads included servicing of what's sold + 50 added clients, +$200 per started 100 over that.
  assert.equal(BOOK.included_added_clients, 50)
  const v3 = (now, n) => extraClients(now + n, V3.includedAdded, V3).extra - extraClients(now, V3.includedAdded, V3).extra
  assert.deepEqual([v3(40, 10), v3(40, 11), v3(40, 110), v3(40, 111)], [0, 200, 200, 400])
  // P1116 (v4): Leads includes no servicing; every client counts against Servicing's 100, +$299 per started 100.
  assert.equal(INCLUDED_ADDED, null)
  const b = { plan: 'paid', products: 'both', clients: { total: 70, sold: 30, added: 40 } }
  assert.deepEqual([addedQuote(b, 30).change, addedQuote(b, 31).change, addedQuote(b, 130).change, addedQuote(b, 131).change], [0, 299, 299, 598])
  assert.equal(addedQuote(b, 31).included, 100)
  assert.equal(addedQuote({ ...b, products: 'servicing', clients: { total: 95 } }, 10).change, 299)
  const bill = monthlyBill({ plan: 'paid', spend: { daily: 100 }, clients: { added: 120 } })
  assert.deepEqual([bill.over, bill.extra], [0, 0], 'the lead plan bills no clients; Servicing is its own plan')
  assert.match(readFileSync('src/template/AddClients891.jsx', 'utf8'), /<AddedCost billing=\{billing\} adding=\{ready\} \/>/)
})

test('P959: no founding price on the portal: no lock row on Billing, no founding setting', () => {
  assert.equal(SETTINGS.foundingCount, undefined)
  assert.equal(SETTINGS.foundingMonths, undefined)
  const billing = readFileSync('src/template/screens/Billing.jsx', 'utf8')
  assert.doesNotMatch(billing, /Founding price lock|b.founding/)
})

test('admin revenue and Agent results keep the plan fee and the booking desk (P1116: 10%) apart', () => {
  const s = admSnapshot()
  for (const [period] of PERIODS) {
    const p = moneyFor(s, period)
    assert.equal(p.leadFee, Math.round(p.budgets * PRICES.leadFee), period)
    assert.equal(p.inTotal, p.leadFee + p.servicing + p.setup, period) // P913: lead spend passes to Meta, in no total
  }
  // P914: Agent results (was Pilot results). Per agent: what they paid, minus VA, AI and card fees = what Ohvara kept;
  // the paid column adds up to the period's plan fees + 12% + setup (lead spend passes to Meta, shown apart).
  const r = agentResults(s, 'week')
  for (const a of r.rows) assert.equal(a.kept, a.paid - a.va - a.ai - a.fees, a.name)
  const p = moneyFor(s, 'week')
  assert.ok(Math.abs(r.total.paid - (p.servicing + p.leadFee + p.setup)) <= r.rows.length, 'paid adds up (rounding per agent)')
  assert.match(SQL, /create or replace function public\.admin_billing_revenue\(/)
})

test('no old price, weekly prepay, rollover or bank transfer is left on a screen', () => {
  const files = globSync('src/**/*.{js,jsx}').map(p => p.replaceAll('\\', '/'))
    .filter(f => !f.endsWith('.test.js') && f !== 'src/lib/priceBook.js' && !f.startsWith('src/lib/carriers/'))
  const old = /\$\s?(799|1,?699|997|1,?797|3,?497)\b|Pro\+|over \$200/
  for (const f of files) {
    const src = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '')
    assert.doesNotMatch(src, old, `${f} has an old price`)
  }
  const agent = ['src/template/PlanBuilder.jsx', 'src/template/screens/Billing.jsx', 'src/template/screens/Welcome.jsx', 'src/template/screens/Signup.jsx',
    'src/template/screens/More.jsx', 'src/template/Results.jsx'].map(f => readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '')).join(' ')
  assert.doesNotMatch(agent, /rolls? (over|into)|prepaid each week|Prepaid each week|bank transfer(?!s: cards only)|\bACH\b|card fee/i)
  assert.match(agent, /OHVARA LEADS/)
  assert.match(agent, /Cancel anytime: unspent/)
  assert.match(agent, /setup fee isn/)
})

test('the migration is one file, numbered 249 by P904', () => {
  assert.equal(globSync('supabase/migrations/*_final_pricing*').length, 1)
  assert.match(globSync('supabase/migrations/*_final_pricing*')[0].replaceAll('\\', '/'), /migrations\/249_final_pricing\.sql$/)
})
