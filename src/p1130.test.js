// P1130 — one campaign for many uploads + the Dialer: the words and numbers (lib/dialer.js), the migrations' rules as
// text (the database checks are supabase/tests/p1130_dialer.sql), and the screens carry the pieces.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { usageOf, usageBanner, priceLine, weekQuoteWords, startBlock, sessionWords, hours, talkTime, MODES, OUTCOMES } from './lib/dialer.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const m306 = read('../supabase/migrations/306_p1130_one_campaign.sql')
const m307 = read('../supabase/migrations/307_p1130_dialer.sql')

test('price line (P1157): $149 a week, 25 dialer hours + 2,000 texts, extras; agency $129, our team $109', () => {
  assert.equal(priceLine({}), '$149 a week · 25 dialer hours + 2,000 texts a week · $5 an extra hour · $10 per extra 1,000 texts · no setup fee · cancel any time')
  assert.match(priceLine({ agency: true }), /^\$129 a week/)
  assert.match(priceLine({ team: true }), /^\$109 a week/)
  assert.equal(weekQuoteWords({ today_cents: 14900, then_cents: 14900, weekday: 'Tuesday' }), 'Today: $149. Then $149 every Tuesday.')
  assert.equal(hours(1500), '25')
  assert.equal(hours(1080), '18')
  assert.equal(hours(75), '1.3')
})

test('usage meter: "18 of 25 hours used", warnings at 80% and 100% only', () => {
  assert.deepEqual(usageOf({ minutes: 1080, included: 1500 }), { pct: 72, level: 'ok', line: '18 of 25 hours used', extraMin: 0 })
  const sub = { overage_cents_per_hour: 500, period_end: '2026-12-24' }
  assert.equal(usageBanner({ minutes: 1080, included: 1500 }, sub), null)
  assert.equal(usageBanner({ minutes: 1200, included: 1500 }, sub).level, 'warn')
  const over = usageBanner({ minutes: 1560, included: 1500 }, sub)
  assert.equal(over.level, 'over')
  assert.match(over.line, /\$5 an hour, added to your next weekly charge/)
  assert.equal(usageBanner({ minutes: 1560, included: 1500 }, null), null, 'no add-on, no banner')
})

test('Start dialing says why it can\'t go yet', () => {
  const ok = { live: true, subscription: { status: 'active' }, cell: '+1', campaigns: [{ mode: 'both' }] }
  assert.equal(startBlock(ok), null)
  assert.match(startBlock({ ...ok, live: false }), /opens soon/)
  assert.equal(startBlock({ ...ok, live: false }, { source: 'sample' }), null, 'sample always lets you try it')
  assert.match(startBlock({ ...ok, subscription: null }), /Start Dialer \+ Text campaign first/)
  assert.match(startBlock({ ...ok, subscription: { status: 'past_due' } }), /Billing/)
  assert.match(startBlock({ ...ok, cell: null }), /Connect your phone number to start dialing/)
  assert.match(startBlock({ ...ok, campaigns: [{ mode: 'texts' }] }), /Dialer or Both/)
})

test('session words: dialing, talking, paused, nobody to call', () => {
  assert.equal(sessionWords({}), null)
  assert.match(sessionWords({ session: { status: 'live' }, call: { status: 'connected', name: 'Lena' } }).title, /talking with Lena/)
  assert.equal(sessionWords({ session: { status: 'paused' } }).title, 'Paused')
  assert.match(sessionWords({ session: { status: 'live' }, ready: 0 }).line, /8 AM to 9 PM/)
  assert.equal(talkTime(3725), '1h 2m')
  assert.deepEqual(MODES.map(m => m[0]), ['texts', 'dialer', 'both'])
  assert.deepEqual(OUTCOMES.map(o => o[1]), ['No answer', 'Follow up', 'Not interested', 'Sold'])
})

test('306: add to a running campaign of the same type, dedupe across campaigns, merge keeps the furthest along', () => {
  assert.match(m306, /p_into uuid default null/)
  assert.match(m306, /lead_type/)
  assert.match(m306, /'duplicates'/)
  assert.match(m306, /function public\.reactivation_merge\(p_into uuid, p_from uuid\[\]\)/)
  assert.match(m306, /txt_step desc/)
  assert.match(m306, /revoke all on function public\.reactivation_merge\(uuid, uuid\[\]\) from public, anon/)
})

test('307: one line, hours, opt-outs, tries, texting stops, never charged, warnings never by text', () => {
  assert.match(m307, /lines_at_once\s+int not null default 1/)
  assert.match(m307, /call_window_ok\(r, now\(\)\)/)
  assert.match(m307, /sms_blocked\(rc\.phone\)/)
  assert.match(m307, /dial_tries >= p_max_tries/)
  assert.match(m307, /\(rc\.dial_last_at at time zone tz\)::date >= \(now\(\) at time zone tz\)::date/, 'different days')
  assert.match(m307, /l\.outcome in \('not_interested', 'sold'\)/)
  assert.match(m307, /txt_state = case when txt_state = 'active' then 'done'/, 'Both: texting stops once spoken with')
  assert.match(m307, /new\.status := 'free_rebook';\s+new\.amount_cents := 0;/, 'no $15/$10 for a Dialer connect')
  assert.match(m307, /'dialer_usage'.*'notify', true, true/, 'email + bell + push')
  assert.doesNotMatch(m307, /sms_enqueue\([^)]*dialer/i, 'never an SMS about usage')
  assert.match(m307, /coming_later/)
  assert.match(m307, /default false.*dialer_live|dialer_live boolean not null default false/s, 'the switch starts off')
})

test('screens carry the pieces', () => {
  const drawer = read('./template/Reactivate.jsx')
  assert.match(drawer, /Add to a running campaign/)
  assert.match(drawer, /Start a new campaign/)
  assert.match(drawer, /duplicates skipped/)
  assert.match(drawer, /Merge campaigns/)
  const dialer = read('./template/Dialer.jsx')
  assert.match(dialer, /Start dialing/)
  assert.match(dialer, />Pause</)
  assert.match(dialer, />Stop dialing</) // P1011: the control reads Stop dialing
  assert.match(dialer, /Texts with /) // P1011: the texts dropdown
  const admin = read('./adminshell/screens/Dialer1130.jsx')
  assert.match(admin, /Coming later/)
  assert.match(read('./template/Person1244.jsx'), /Talk time/) // P1159, P1244: a person's page on the Team tab
})
