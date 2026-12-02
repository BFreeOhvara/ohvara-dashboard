// P920 — small fixes: a live call is Booked's blue, every count badge is centred by one shared style, and Change plan's
// slider stays inside the current plan's band (Other plans switch with a confirm). The centring itself was measured in a
// browser on every badge (agent, VA, admin; desktop and phone); these pin the rules in the source.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TIERS, bandOf, bandText, switchDaily, tierOf, monthlyBill } from './template/spendPlan.js'
import { LIVE_STATUS, agentStatus } from './template/agentView.js'
import { BOOK_V3, tiersOf } from './lib/priceBook.js'

// P1116: version 4 has one plan, so the band rules are checked on v3's three bands (a founding lock still has them).
const V3 = tiersOf(BOOK_V3)

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')

test('a live call is Booked’s blue: the card, the chip, the to-do and the phone card', () => {
  assert.equal(LIVE_STATUS.tone, agentStatus('booked').tone)
  const css = read('./template/live910.css')
  assert.match(css, /--lf: var\(--sh-f-sky\); --li: var\(--sh-fi-sky\)/)
  assert.doesNotMatch(css, /--lf: var\(--sh-f-lilac\)/)
  assert.match(read('./template/m/m.css'), /\.mx-livecard \{ --cs: var\(--sh-cs-sky\)/)
  for (const f of ['./template/NeedsNow.jsx', './template/m/bits.jsx']) assert.match(read(f), /live: \{ tone: 'blue'/, f)
})

test('one badge style centres every count badge, each kind of badge is in it', () => {
  const css = read('./index.css')
  const rule = css.slice(css.indexOf('P920 — ONE count-badge style'))
  for (const c of ['.fx-tb', '.fx-badge', '.tp-tb', '.tp-ovcount', '.mx-badge', '.mx-count', '.ov-sb-badge', '.ph-tab-badge', '.pv-tb-badge', '.pv-badge']) assert.ok(rule.includes(c), c)
  assert.match(rule, /text-box: trim-both cap alphabetic/)
  assert.match(rule, /align-content: center/)
})

test('Change plan: the slider band is the current plan’s band, so dragging never changes the monthly price', () => {
  assert.deepEqual(V3.map(t => [t.key, t.from, t.to]), [['starter', 50, 75], ['growth', 76, 200], ['pro', 201, 500]])
  assert.deepEqual(V3.map(t => bandOf(t)), [{ lo: 50, hi: 75 }, { lo: 80, hi: 200 }, { lo: 205, hi: 500 }])
  for (const t of V3) {
    const { lo, hi } = bandOf(t)
    for (let d = lo; d <= hi; d += 5) assert.equal(tierOf(d, V3).key, t.key, `${t.key} at ${d}`)
  }
  assert.equal(bandText(V3[2]), '$201–500')
  // P1116 (v4): one plan, so the slider is the whole $50-$500 and the monthly price never moves.
  assert.deepEqual(TIERS.map(t => [t.key, t.from, t.to]), [['leads', 50, 500]])
  assert.deepEqual(bandOf(TIERS[0]), { lo: 50, hi: 500 })
  assert.equal(bandText(TIERS[0]), '$50–500')
  for (let d = 50; d <= 500; d += 5) assert.equal(tierOf(d).key, 'leads', `at ${d}`)
  assert.equal(monthlyBill({ plan: 'paid', spend: { daily: 50 } }).membership, monthlyBill({ plan: 'paid', spend: { daily: 500 } }).membership)
  const b = read('./template/screens/Billing.jsx')
  assert.match(b, /const \{ lo, hi \} = bandOf\(tier\)/)
  assert.match(b, /<PlanSpend tier=\{tierNow\}/)
})

test('Change plan: Other plans lists each other plan with range and price; switching asks first, then saves', () => {
  const b = read('./template/screens/Billing.jsx')
  assert.match(b, /<h3>Other plans<\/h3>/)
  assert.match(b, /TIERS\.filter\(t => t\.key !== tierNow\.key\)/)
  assert.match(b, /Switch to \{t\.label\}/)
  // P921 replaced "Your plan becomes X from your next bill" with what it costs and when (src/p921.test.js).
  assert.match(b, /<b>\{changeWords\(c\)\}<\/b>/)
  // the save only runs from the confirm's button, never from the plan row
  assert.match(b, /onClick=\{\(\) => setAsk\(t\.key\)\}/)
  assert.match(b, /onClick=\{\(\) => \{ onSwitch\(to, start\); setAsk\(null\) \}\}/)
  // P1116: with one plan there is nothing to switch to, so Other plans isn't shown
  assert.match(b, /TIERS\.length > 1 && <OtherPlans /)
  // the daily spend lands inside the new band (v3's bands)
  assert.equal(switchDaily(100, V3[2]), 205)
  assert.equal(switchDaily(300, V3[0]), 75)
  assert.equal(switchDaily(100, V3[1]), 100)
  assert.equal(switchDaily(52, V3[1]), 80)
  assert.equal(switchDaily(52, TIERS[0]), 50)
})
