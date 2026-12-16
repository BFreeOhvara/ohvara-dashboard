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

test('four results, each its own colour: Sold green, Follow up yellow, No answer gray, Not interested red', () => {
  assert.deepEqual(DIAL_RESULTS.map(r => r.key), ['sold', 'follow_up', 'no_answer', 'not_interested'])
  assert.equal(new Set(DIAL_RESULTS.map(r => r.tone)).size, 4)
  const css = read('./template/dialer1130.css')
  for (const [tone, token] of [['sold', '--ov-up'], ['follow', '--ov-warn'], ['none', '--ov-mute'], ['no', '--danger']]) {
    assert.match(css, new RegExp(`\\.dl-res\\.is-${tone} \\{ --c: var\\(${token}\\); \\}`))
  }
  // Call controls are a different shape and never take a result colour; Stop dialing isn't red any more.
  assert.match(css, /\.dl-res \{[^}]*border-radius: 999px/)
  assert.match(css, /\.dl-ctl-btn \{[^}]*border-radius: 8px/)
  assert.doesNotMatch(css, /\.dl-ctl-btn[^{]*\{[^}]*(--ov-up|--ov-warn|--danger)/)
  assert.doesNotMatch(css, /\.dl-stop \{ color: var\(--danger\)/)
})

test('which call owes a result: an answered call that ended in the session, or the one left after the session ended', () => {
  assert.equal(owedCall({ session: live, call: { call_id: 'a', status: 'connected' } }), null) // still talking: the row, not the pop-up
  assert.equal(owedCall({ session: live, call: { call_id: 'a', status: 'dialing' } }), null)
  assert.deepEqual(owedCall({ session: live, call: { call_id: 'a', status: 'completed' } }), { call: { call_id: 'a', status: 'completed' }, ended: false })
  assert.deepEqual(owedCall({ session: null, call: null }, { call_id: 'b' }), { call: { call_id: 'b' }, ended: true })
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

test('sample: Stop keeps the answered call owing its result; End call keeps the session; saving clears it', async () => {
  resetSampleDialer()
  await SAMPLE_DIALER.start('desktop')
  for (let i = 0; i < 80 && sampleDialerNow().call?.status !== 'connected'; i++) await new Promise(r => setTimeout(r, 200))
  const c = sampleDialerNow().call
  assert.equal(c?.status, 'connected')
  await SAMPLE_DIALER.hangup(c.call_id)
  assert.equal(sampleDialerNow().call.status, 'completed', 'End call: the call waits for its result')
  assert.ok(sampleDialerNow().session, 'End call keeps the session')
  await SAMPLE_DIALER.stop()
  const owed = await SAMPLE_DIALER.pending()
  assert.ok(owed?.call_id, 'Stop left the answered call waiting for a result')
  assert.equal(owed.status, 'completed')
  await SAMPLE_DIALER.result(owed, 'sold')
  assert.equal(await SAMPLE_DIALER.pending(), null)
  resetSampleDialer()
})

test('Dialer page: one pop-up that can\'t be closed, End call, Stop dialing asks first, sheets save then call save', () => {
  const src = read('./template/Dialer.jsx')
  assert.match(src, /<Drawer open=\{!!gateCall && !prompt\} center locked title=\{GATE_TITLE\}/)
  assert.match(src, /onClick=\{endCall\}[^\n]*End call/)
  assert.match(src, /onClick=\{askStop\}[^\n]*Stop dialing/)
  assert.match(src, /if \(stopNeedsResult\(d\)\) \{ setGate\(\{ call: withSid\(c\), then: 'stop' \}\); return \}/)
  assert.match(src, /onSaved=\{\(\) => \{ const cc = prompt\.c, k = prompt\.start; setPrompt\(null\); save\(k, cc\) \}\}/)
  // No path saves a result on its own: the only rx.next / rx.result calls carry the picked k.
  for (const m of src.matchAll(/rx\.(next|result)\(([^)]*)\)/g)) assert.match(m[2], /\bk\b/, m[0])
  const kit = read('./template/kit.jsx')
  assert.match(kit, /if \(!open \|\| locked\) return undefined/)
  assert.match(kit, /\{!locked && <button type="button" className="fx-x"/)
})
