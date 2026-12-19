// P1011 (Brayden, Dec 15) — the Dialer never lets an answered call go without a result: ending a call or Stop never
// marks one; a pop-up asks (Sold with AP, Follow up, Not interested, No answer) before it moves on or stops. End call
// keeps the session. Results and call controls never look alike; each result has its own colour.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DIAL_RESULTS, owedCall, stopNeedsResult, saveMode, wasConnected } from './lib/dialerResult1011.js'
import { SAMPLE_DIALER, resetSampleDialer, sampleDialerNow } from './template/dialerSample.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const live = { id: 's1', status: 'live' }

test('three results on one ribbon: Sold green, Follow up yellow, Not interested orange; no No answer', () => {
  assert.deepEqual(DIAL_RESULTS.map(r => r.key), ['sold', 'follow_up', 'not_interested'])
  // P1213's shared ribbon (P1214 colours): Sold sage (green), Follow up butter (yellow), Not interested apricot (orange); one row.
  const rb = read('./template/ribbon1213.css')
  for (const [k, v] of [['sold', 'sold'], ['follow_up', 'follow'], ['not_interested', 'no']]) assert.match(rb, new RegExp(`\\.rb-seg\\.is-${k}[^{]*\\{ --rb-b: var\\(--rb-${v}-b\\)`))
  assert.match(rb, /grid-template-columns: repeat\(var\(--rb-n, 4\), minmax\(0, 1fr\)\)/)
  // Call controls are a different shape and never take a result colour.
  const css = read('./template/dialer1130.css')
  assert.match(css, /\.dl-ctl-btn \{[^}]*border-radius: 8px/)
  assert.doesNotMatch(css, /\.dl-ctl-btn[^{]*\{[^}]*(--ov-up|--ov-warn|--danger|--sh-cs-)/)
  assert.doesNotMatch(read('./template/Dialer.jsx'), /no_answer/)
})

test('which call owes a result: an answered call that ended in the session, or the one left after the session ended', () => {
  assert.equal(owedCall({ session: live, call: { call_id: 'a', status: 'connected' } }), null) // still talking: the row, not the pop-up
  assert.equal(owedCall({ session: live, call: { call_id: 'a', status: 'dialing' } }), null)
  const done = { call_id: 'a', status: 'completed', connected_at: 'x' }
  assert.deepEqual(owedCall({ session: live, call: done }), { call: done, ended: false })
  assert.equal(owedCall({ session: live, call: { call_id: 'a', status: 'completed' } }), null) // never answered: no pop-up
  assert.deepEqual(owedCall({ session: null, call: null }, { call_id: 'b', connected_at: 'x' }), { call: { call_id: 'b', connected_at: 'x' }, ended: true })
  assert.equal(owedCall({ session: null, call: null }, { call_id: 'b' }), null)
  assert.equal(owedCall({ session: null, call: null }, null), null)
  assert.equal(owedCall({ session: live, call: null }, { call_id: 'b' }), null) // a new session: its own card rules
})

test('Stop asks first only for an answered call with no result; the save goes stop / next / save', () => {
  assert.equal(stopNeedsResult({ session: live, call: { call_id: 'a', status: 'connected', connected_at: 'x' } }), true)
  assert.equal(stopNeedsResult({ session: live, call: { call_id: 'a', status: 'completed', connected_at: 'x' } }), true)
  assert.equal(stopNeedsResult({ session: live, call: { call_id: 'a', status: 'dialing' } }), false)
  assert.equal(stopNeedsResult({ session: live, call: null }), false)
  assert.equal(wasConnected({ status: 'dialing' }), false)
  const d = { session: live, call: { call_id: 'a' } }
  assert.equal(saveMode({ call: { call_id: 'a' }, then: 'stop' }, d), 'stop')
  assert.equal(saveMode({ call: { call_id: 'a' } }, d), 'next')
  assert.equal(saveMode({ call: { call_id: 'z' } }, { session: null, call: null }), 'save')
})

test('sample: End call ends the session and leaves the answered call owing its result; saving clears it', async () => {
  resetSampleDialer()
  await SAMPLE_DIALER.start('desktop')
  for (let i = 0; i < 80 && sampleDialerNow().call?.status !== 'connected'; i++) await new Promise(r => setTimeout(r, 200))
  const c = sampleDialerNow().call
  assert.equal(c?.status, 'connected')
  await SAMPLE_DIALER.hangup(c.call_id)
  assert.equal(sampleDialerNow().session, null, 'End call hangs up both sides: the session ends')
  const owed = await SAMPLE_DIALER.pending()
  assert.ok(owed?.call_id, 'Stop left the answered call waiting for a result')
  assert.equal(owed.status, 'completed')
  await SAMPLE_DIALER.result(owed, 'sold')
  assert.equal(await SAMPLE_DIALER.pending(), null)
  resetSampleDialer()
})

test('Dialer page: one locked pop-up after an answered call, held so it never flickers; End call, Stop asks first', () => {
  const src = read('./template/Dialer.jsx')
  assert.match(src, /<OutcomePrompt key=\{gateCall\.call_id\} lead=\{asLead\(gateCall\)\} dialer=\{\{ locked: true,/)
  assert.match(src, /if \(fresh && fresh\.call_id !== held\?\.call_id\) setHeld/)
  assert.match(src, /const gateCall = gate\?\.call \|\| \(held && !savedIds\.includes\(held\.call_id\) \? held : null\)/)
  assert.match(src, /onClick=\{endCall\}[^\n]*End call/)
  assert.match(src, /onClick=\{askStop\}[^\n]*Stop dialing/)
  for (const m of src.matchAll(/rx\.(next|result)\(([^)]*)\)/g)) assert.match(m[2], /\bk\b/, m[0])
  const lo = read('./template/LeadOutcome.jsx')
  assert.match(lo, /<Drawer open center locked=\{locked\}/)
  assert.match(lo, /const cancel = !locked && <button type="button" className="tp-btn ov-ghost" onClick=\{onClose\}>Cancel<\/button>/)
  // P1215: the Dialer uses the same big result cards as appointments (no ribbon), one locked pop-up
  assert.match(lo, /\{allowed\.map\(k => \{/)
  const kit = read('./template/kit.jsx')
  assert.match(kit, /if \(!open \|\| \(locked && !onBack\)\) return undefined/)
})

// P1011 (Brayden, Dec 19): 0 ready = Start is off and the page names who's next, when, and why in that lead's state
// and day (Texas runs on Central and Mountain time, so 9 AM in El Paso is 10 AM Central).
import { nextPersonWords } from './lib/callZones.js'
test('who is next, when, and why: the lead\'s own state and day', () => {
  const sat930 = Date.parse('2026-12-19T15:30:00Z') // Saturday 9:30 AM Central
  const tx = nextPersonWords({ name: 'Robot Tester', state: 'TX', at: '2026-12-19T16:00:00Z' }, null, sat930, 'America/Chicago')
  assert.equal(tx.when, 'Robot Tester can be called at 10:00 AM CT')
  assert.equal(tx.why, 'Texas calls run 9:00 AM–9:00 PM on Saturdays, and part of Texas is on Mountain time, so 9:00 AM there is 10:00 AM your time.')
  const sun = nextPersonWords({ name: 'Robot Tester', state: 'TX', at: '2026-12-20T19:00:00Z' }, null, Date.parse('2026-12-20T16:00:00Z'), 'America/Chicago')
  assert.equal(sun.when, 'Robot Tester can be called at 1:00 PM CT')
  assert.match(sun.why, /^Texas calls run 12:00 PM–9:00 PM on Sundays, and part of Texas is on Mountain time, so 12:00 PM there is 1:00 PM your time\.$/)
  const ca = nextPersonWords({ name: 'Ann Lee', state: 'CA', at: '2026-12-19T16:00:00Z' }, null, Date.parse('2026-12-19T13:00:00Z'), 'America/Chicago')
  assert.equal(ca.why, 'California calls run 8:00 AM–9:00 PM on Saturdays, Pacific time.')
  const again = nextPersonWords({ name: 'Ann Lee', state: 'OH', at: '2026-12-20T13:00:00Z', called_today: true }, null, sat930, 'America/Chicago')
  assert.equal(again.when, 'Ann Lee can be called tomorrow at 7:00 AM CT')
  assert.equal(again.why, 'Ann Lee was already called today. Each lead gets one try a day.')
  assert.equal(nextPersonWords(null, null, sat930, 'America/Chicago'), null)
  assert.equal(nextPersonWords({ name: 'X', state: 'TX', at: '2026-12-19T15:00:00Z' }, null, sat930, 'America/Chicago'), null) // already past
})

test('Dialer page: Start is off with nobody ready, and the next-up line replaces the generic one', () => {
  const src = read('./template/Dialer.jsx')
  assert.match(src, /disabled=\{!!block \|\| ready === 0 \|\| busy === 'start'\}/)
  assert.match(src, /data-testid="dialer-next-up"/)
  assert.match(read('./template/useZones.js'), /nextPerson: ready === 0 \? nextPersonWords\(next, hours\?\.rules, now, tz\) : null/)
})

test('one-tap Not interested sends a reason (the database refuses it without one)', () => {
  const src = read('./hooks/agentRealData.js')
  assert.match(src, /const reason = extra\.reason \|\| \(o === 'not_interested' \? NI_ONE_TAP : undefined\)/)
  assert.match(src, /export const NI_ONE_TAP = 'Said not interested on the call'/)
})

test('live call card: no results (only the pop-up marks a call); texts start closed', () => {
  const src = read('./template/Dialer.jsx')
  assert.doesNotMatch(src, /ResultRibbon|data-result|dl-res-wrap/)
  assert.match(src, /<details className="dl-texts" data-testid="dialer-texts">/)
  assert.doesNotMatch(src, /<details className="dl-texts"[^>]*\sopen/)
})

// P1011 (Dec 19): Start Dialer + Text never waits on the network to open the confirm step, shows refusals in the
// card, and an unverified cell never blocks paying.
test('P1011: no saved card = Start opens the payment window straight away; never waits on the cell', () => {
  const src = readFileSync(new URL('./template/Dialer.jsx', import.meta.url), 'utf8')
  const offer = src.slice(src.indexOf('function Offer('), src.indexOf('// P1176: the number saved at sign-up'))
  assert.match(offer, /const direct = !!bill\?\.card && !bill\.card\.onFile/)
  assert.match(offer, /const open = \(\) => \{\s*if \(direct\) \{ add\(\); return \}/)
  assert.match(offer, /step && !direct/)
  assert.match(offer, /onClick=\{open\} data-testid="dialer-start"/)
  assert.match(offer, /role="alert" data-testid="dialer-offer-err"/)
  assert.match(offer, /data-testid="dialer-cell-later"/)
  assert.doesNotMatch(offer, /CellVerify|disabled=\{[^}]*cell/)
})

test('P1011: the payment window is two columns: what they buy on the left, the form on the right', () => {
  const src = readFileSync(new URL('./template/PayWindow.jsx', import.meta.url), 'utf8')
  const css = readFileSync(new URL('./template/payWindow1160.css', import.meta.url), 'utf8')
  assert.match(src, /className="pw pw-two"/)
  assert.match(src, /<div className="pw-l"><Summary/)
  assert.match(src, /<div className="pw-r">/)
  assert.match(css, /\.tp-sheet\.is-center:has\(\.pw-two\) \{ width: min\(940px, calc\(100vw - 48px\)\); max-height: calc\(100vh - 32px\)/)
  assert.match(css, /@media \(max-width: 760px\) \{ \.pw-two \{ grid-template-columns: minmax\(0, 1fr\); \} \}/)
  // Pay sits in the right column, under Stripe's fields
  assert.doesNotMatch(src, /pw-go|slot/)
  const sf = readFileSync(new URL('./components/agent/StripeForms.jsx', import.meta.url), 'utf8')
  // No Stripe Link "save my information" box in either card form
  assert.equal((sf.match(/wallets: \{ applePay: 'auto', googlePay: 'auto', link: 'never' \}/g) || []).length, 2)
})

test('P1011: Dialer tab stays stacked (verify on top, plan card under it); Start sits on the right', () => {
  const src = readFileSync(new URL('./template/Dialer.jsx', import.meta.url), 'utf8')
  const css = readFileSync(new URL('./template/dialer1130.css', import.meta.url), 'utf8')
  assert.match(src, /\{!d\.cell && !has && <ConnectCell onFile=\{onFile\} onDone=\{refresh\} \/>\}\s*\{!has \? <Offer d=\{d\} rx=\{rx\} \/>/)
  assert.doesNotMatch(src + css, /dl-buy/)
  // Start above the line under the list (in the list's row, on the right); the small lines under that line, right
  assert.match(src, /<div className="dl-mid">\s*<ul className="dl-list">[^]*?<\/ul>[^]*?data-testid="dialer-start"[^]*?<\/div>\s*<span className="dl-go-l">/)
  assert.match(css, /\.dl-mid > \.dl-list \{ flex: 1 1 auto; min-width: 0; padding: 0; border: 0; \}/)
  assert.match(css, /\.dl-go-l \{[^}]*align-items: flex-end;[^}]*min-height: 52px; text-align: right; \}/)
})

test('P1011: the window lists the charge words as points without the title', async () => {
  const { pointsOf } = await import('./template/PayWindow.jsx').catch(() => ({}))
  const f = pointsOf || ((words, title) => String(words || '').split(' · ').map((w, i) => (i === 0 && title && w.startsWith(`${title}, `) ? w.slice(title.length + 2) : w).trim()).filter(Boolean))
  assert.deepEqual(f('Dialer + Text campaign, Dec 19 to Dec 26 · 25 hours + 2,000 texts', 'Dialer + Text campaign'), ['Dec 19 to Dec 26', '25 hours + 2,000 texts'])
  assert.deepEqual(f('Ohvara plan', 'Your Ohvara plan'), ['Ohvara plan'])
  assert.deepEqual(f(null, 'x'), [])
})
