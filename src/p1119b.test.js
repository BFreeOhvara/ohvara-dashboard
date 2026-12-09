// P1119 (Brayden, Dec 3) — exactly 5 states for Fresh leads (fewer only when that's every licensed state), two days of
// lead spend paid at the start (tomorrow + the day after) + 10%, one more day each night, and a declined night shown
// as a banner on every agent page with Update card / Pay now. SQL side: supabase/tests/p1119_states_buffer.sql.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FRESH_STATES, MAX_STATES, statesNeeded, statesProblem, emptyDetails, toggleState, detailsMissing, toPayload, fromSaved } from './lib/signupDetails.js'
import { LICENCE_LIMITS, pickCount, asPick } from './template/licenceModel.js'
import { statesBlock } from './template/adStates.js'
import { quoteLines, aheadLines, sampleQuote, FAIL_KEEPS_RUNNING } from './template/productsView.js'
import { BILLING_SETTINGS, SETTINGS, firstDays } from './lib/priceBook.js'
import { failedNightOf } from './lib/leadSpend.js'
import { failedNight } from './template/spendPlan.js'

const src = p => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

test('states: min(5, licensed), 5 for everyone else', () => {
  assert.equal(FRESH_STATES, 5)
  assert.equal(MAX_STATES, 5)
  assert.deepEqual([1, 2, 3, 4, 5, 6, 12].map(statesNeeded), [1, 2, 3, 4, 5, 5, 5])
  assert.equal(statesNeeded(0), 5)
  assert.equal(statesNeeded(undefined), 5)
  // n picked, with or without "these are all the states I'm licensed in"
  assert.equal(statesProblem(5), null)
  assert.match(statesProblem(4), /Pick 1 more state \(5 in all\), or tick the box/)
  assert.equal(statesProblem(4, true), null)
  assert.equal(statesProblem(3, true), null)
  assert.match(statesProblem(6), /Pick 5 states, not 6/)
  assert.match(statesProblem(6, true), /Pick 5 states/)
  assert.equal(statesProblem(0, true), 'Pick 5 states')
  assert.deepEqual(LICENCE_LIMITS, { min: 5, max: 5 })
})

test('sign-up form: 3 states only with the all-licensed tick; changing states clears it; the payload carries it', () => {
  let d = { ...emptyDetails('America/Chicago'), licensed: true, live: false }
  for (const s of ['LA', 'OK', 'TX']) d = toggleState(d, s)
  d = { ...d, licensed: true }
  assert.deepEqual(detailsMissing(d).map(m => m.key), ['states'])
  const only = { ...d, allLicensed: true }
  assert.deepEqual(detailsMissing(only), [])
  assert.equal(toPayload(only).licensed_all, true)
  assert.equal(toggleState(only, 'AR').allLicensed, false, 'a new pick clears the all-licensed tick too')
  // 5 picked: the tick never rides along
  let five = d
  for (const s of ['AR', 'MS']) five = toggleState(five, s)
  assert.equal(toPayload({ ...five, allLicensed: true }).licensed_all, false)
  assert.equal(toggleState(five, 'AL').states.length, 5, 'no sixth state')
  assert.equal(fromSaved({ states: ['TX'], licensed: true, licensedAll: true, workingHours: [] }).allLicensed, true)
})

test('Settings › Licence and Your states use the same rule', () => {
  assert.equal(pickCount({ states: ['TX', 'OK', 'LA', 'AR', 'MS'] }), 'ok')
  assert.equal(pickCount({ states: ['TX', 'OK', 'LA'] }), 'few')
  assert.equal(pickCount({ states: ['TX', 'OK', 'LA'], allLicensed: true }), 'ok')
  assert.equal(asPick({ states: ['TX', 'OK', 'LA', 'AR', 'MS'], allLicensed: true }).allLicensed, false, 'only under 5')
  const now = ['AZ', 'FL', 'GA', 'NC', 'TX']
  assert.match(statesBlock(now, ['AZ', 'FL', 'GA', 'NC'], false), /Pick 1 more state/)
  assert.equal(statesBlock(now, ['AZ', 'FL', 'GA', 'NC'], false, true), null)
  assert.equal(statesBlock(now, ['AZ', 'FL', 'GA', 'NC', 'OH'], true), null)
  // the template sample agent runs 5
  assert.match(src('./template/data/index.js'), /licence: \{ states: \['AZ', 'FL', 'GA', 'NC', 'TX'\]/)
  for (const f of ['./components/agent/SignupDetails.jsx', './template/YourStates.jsx', './template/Licence.jsx', './lib/signupDetails.js', './template/adStates.js']) {
    assert.doesNotMatch(src(f), /3 to 10|3–10|MIN_STATES/, f)
  }
})

test('the first charge (P1135: 4 days, was 2 in P1119) + 10%; then each night one more day', () => {
  assert.equal(BILLING_SETTINGS.days_ahead, 4)
  assert.equal(SETTINGS.daysAhead, 4)
  assert.equal(firstDays(), 'first 4 days')
  const now = new Date(2026, 11, 3, 12)
  const q = sampleQuote({ picked: [], setupPaid: null, leadsSetupPaid: false }, { product: 'leads', tier: 'leads', daily: 100 }, now)
  assert.equal(q.days.length, 4, 'four days of lead spend')
  assert.equal(q.total_cents, 29900 + 69900 + 40000 + 4000)
  const rows = quoteLines({ ...q, fee_rate: 0.1 })
  assert.deepEqual(rows.map(r => [r.key, r.label, r.cents]), [
    ['setup', 'Setup (one time)', 29900],
    ['plan', 'Fresh leads plan, first month', 69900],
    ['spend', 'Lead spend, first 4 days', 40000],
    ['desk', 'Booking desk (10% of lead spend)', 4000],
    ['total', 'Charged today', 143800],
  ])
  assert.deepEqual(aheadLines({ ...q, fee_rate: 0.1 }).map(l => l.text), [
    'Then each night: 1 more day + 10%',
    'You’re always paid 4 days ahead so your ads never stop.',
    'If a payment fails, your leads keep running through the days already paid while you fix it.',
  ])
  assert.equal(FAIL_KEEPS_RUNNING, 'If a payment fails, your leads keep running through the days already paid while you fix it.')
  assert.deepEqual(aheadLines({ label: 'Servicing', days: [], total_cents: 49900 }), [], 'no lead spend, no nightly lines')
  // the drawer shows them under Charged today
  const ui = src('./template/Products955.jsx')
  assert.match(ui, /aheadLines\(q\)\.map\(l => <li key=\{l\.key\} data-line=\{l\.key\}>\{l\.text\}<\/li>\)/)
  assert.ok(ui.indexOf('pr-quote') < ui.indexOf('pr-ahead'), 'after the total')
})

test('a declined night: the banner reads the last paid day, from the server rows or the sample nights', () => {
  const charges = [
    { kind: 'nightly', for_day: '2026-12-05', status: 'failed', failure: 'Card declined' },
    { kind: 'nightly', for_day: '2026-12-04', status: 'paid' },
    { kind: 'nightly', for_day: '2026-12-03', status: 'paid' },
    { kind: 'plan_month', status: 'paid' },
  ]
  assert.deepEqual(failedNightOf({ charges }, '2026-12-03'), { forDay: '2026-12-05', lastPaid: '2026-12-04', failure: 'Card declined' })
  // the decline is for today (the morning retry failed too): nothing paid ahead, leads are off now
  assert.deepEqual(failedNightOf({ charges }, '2026-12-05'), { forDay: '2026-12-05', lastPaid: null, failure: 'Card declined' })
  // a day already over doesn't show; nothing declined, nothing shown
  assert.equal(failedNightOf({ charges }, '2026-12-06'), null)
  assert.equal(failedNightOf({ charges: charges.slice(1) }, '2026-12-03'), null)
  assert.equal(failedNightOf(null, '2026-12-03'), null)
  // credit covered the day before (no charge row): still a paid day
  assert.equal(failedNightOf({ charges: [charges[0]] }, '2026-12-03').lastPaid, '2026-12-04')
  // the sample: ?billing=failed declines Tue; Mon is paid
  const nights = [{ day: 'Mon, Nov 2', status: 'paid' }, { day: 'Tue, Nov 3', status: 'failed' }]
  assert.deepEqual(failedNight({ nights }), { day: 'Tue, Nov 3', lastPaid: 'Mon, Nov 2' })
  assert.equal(failedNight({ nights: [nights[0]] }), null)
})

test('the banner sits on every agent page (desktop and phone), with Update card and Pay now; no SMS', () => {
  const b = src('./template/SpendFailed.jsx')
  assert.match(b, /Your leads keep running through \$\{f\.lastPaid\}\. Update your card before then to keep them going\./)
  assert.match(b, /Update card/)
  assert.match(b, /Pay now/)
  assert.match(b, /payNow/)
  assert.match(b, /fixCard\(\)/)
  assert.doesNotMatch(b, /supabase/)
  assert.match(src('./template/TemplateFrame.jsx'), /<SpendFailedBanner \/>/)
  assert.match(src('./template/m/MobileFrame.jsx'), /<SpendFailedBanner phone \/>/)
  assert.doesNotMatch(src('./template/spendFailed1119.css'), /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'tokens only')
  // real: pay_now through lead-spend; sample: a declined night only with ?billing=failed
  assert.match(src('./hooks/agentRealData.js'), /payNow: async \(\) => \{[\s\S]*payNowCall\(supabase\)/)
  assert.match(src('./hooks/agentRealData.js'), /spendFailed: spendFailedOf\(q\.data\?\.view/)
  assert.match(src('./template/data/index.js'), /spendFailed: failedNight\(b\.nightly\)/)
  // the database words (push + email), never a text
  const sql = src('../supabase/migrations/302_p1119_states_buffer.sql')
  assert.match(sql, /'Your card was declined\. Your leads keep running through ' \|\| to_char\(c\.for_day - 1, 'Dy, Mon FMDD'\)/)
  assert.match(sql, /update public\.billing_settings set days_ahead = 2/) // P1135 (311) later made it 4
  assert.doesNotMatch(sql, /sms|twilio/i)
})
