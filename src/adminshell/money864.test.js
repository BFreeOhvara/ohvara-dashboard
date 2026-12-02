import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { moneyFor, admSnapshot, PERIODS, OWNER, OWNERS } from './data.js'
import { ADM_TABS, ADM_LABELS, admTitleOf, admPageOf } from './paths.js'
import { PRICES } from '../lib/priceBook.js'

// P864: Billing became Money (P866: Revenue) (totals, costs, profit, P1099: the owner's payout, all of the profit);
// the clock shows on Overview only; Get the app is on both the agent and VA rails.
const src = p => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

test('Billing reads Revenue (P866); P1099: Connect is gone (no tab, no rail link, its address lands on Overview)', () => {
  assert.ok(!ADM_TABS.some(([k]) => k === 'connect'))
  assert.deepEqual(ADM_TABS.find(([k]) => k === 'billing'), ['billing', 'Revenue'])
  assert.equal(ADM_LABELS.connect, undefined)
  assert.equal(admTitleOf('billing')[1], 'Revenue')
  assert.equal(admPageOf('/admin/connect'), 'overview')
  const frame = src('./AdminFrame.jsx')
  assert.doesNotMatch(frame, /ap\('connect'\)|aria-label="Connect"/)
  assert.doesNotMatch(frame, /ADM_TABS\.find\(/) // the phone bar names rail pages through ADM_LABELS
})

test('Money adds up for every period: brought in minus costs is profit, and the owner is paid all of it (P1099)', () => {
  const s = admSnapshot()
  for (const [period] of PERIODS) {
    const p = moneyFor(s, period)
    // P913: lead spend is the agents' money passed to Meta, never in revenue, profit or totals.
    assert.equal(p.inTotal, p.leadFee + p.servicing + p.setup, period)
    assert.equal(p.leadSpend, p.budgets, period)
    assert.equal(PRICES.leadFee, 0.1) // P1116: the booking desk is 10% (v3: 12%)
    assert.equal(p.leadFee, Math.round(p.budgets * PRICES.leadFee), `${period}: the booking desk on lead spend, apart from the plan fees (P909)`)
    // Profit = revenue minus VA pay, AI minutes and card fees.
    assert.equal(p.costTotal, p.vaPay + p.ai + p.fees, period)
    assert.equal(p.profit, p.inTotal - p.costTotal, period)
    assert.ok(p.profit > 0, `${period} profit is believable`)
    // P1099: one owner, 100% of the profit, no split.
    assert.equal(p.split, undefined, period)
    assert.equal(p.owner.id, OWNER.id, period)
    assert.equal(p.owner.pct, 100, period)
    assert.equal(p.owner.amount, p.profit, period)
    assert.equal(p.owner.owed, Math.max(0, p.owner.amount - p.owner.paid), period)
  }
  assert.deepEqual(OWNERS.map(o => o.name), ['Brayden'])
  assert.ok(admSnapshot().draws.every(d => d.owner === OWNER.id), 'every sample draw is the owner’s')
})

test('P1099: no profit split anywhere: the owner payout is all of the profit, read-only, and each admin sees their own payouts (P945)', () => {
  const d = src('./data.js')
  assert.doesNotMatch(d, /OWNER_SPLIT|ow-jordan|setSplit/)
  assert.doesNotMatch(src('../hooks/admRealData.js'), /setSplit/)
  const b = src('./screens/Billing.jsx')
  assert.doesNotMatch(b, /Change split|setSplit|Save split|Split 50|50 \/ 50|Jordan|each<\/small>/)
  assert.match(b, /title="Owner payout"/)
  assert.match(b, /All of the profit/)
  assert.match(b, /function YourPayouts\(\)/)
  assert.doesNotMatch(b, /function OwnerPayouts\(\)/)
  assert.match(b, /\['week', 'This week'|PERIODS/)
  assert.match(b, /Agent lead spend \(passed to Meta\)/) // P913: shown apart, in no total
  const bank = src('./payoutBank.js')
  assert.match(bank, /select\('owner_payouts_on'\)/) // owner_split_pct is dropped (P1099 migration)
  assert.doesNotMatch(bank, /owner_split_pct|second owner|useSplitLine/)
})

test('the clock shows on Overview only in all three portals (P964: admin on the Live status line)', () => {
  for (const p of ['../template/TemplateFrame.jsx', '../template/ful/FulFrame.jsx']) {
    const s = src(p)
    assert.match(s, /layout === 'overview' && <LiveClock tz=/, p)
    assert.equal(s.match(/<LiveClock/g).length, 1, p)
  }
  assert.equal(src('./screens/Overview.jsx').match(/<LiveClock/g).length, 1)
  assert.doesNotMatch(src('./AdminFrame.jsx'), /<LiveClock/)
})

test('Get the app is on the agent rail and the VA rail, same icon, next to Help', () => {
  for (const p of ['../template/TemplateFrame.jsx', '../template/ful/FulFrame.jsx']) {
    const s = src(p)
    const rail = s.slice(s.indexOf('<aside className="tp-rail'), s.indexOf('</aside>', s.indexOf('<aside className="tp-rail')))
    assert.match(rail, /aria-label="Get the phone app"[^\n]*<Smartphone size=\{18\} \/><\/button>\n\s*<button[^\n]*aria-label="Help and support"/, p)
    assert.match(s, /<GetApp open=\{panel === 'app'\} onClose=\{close\} \/>/, p)
  }
})
