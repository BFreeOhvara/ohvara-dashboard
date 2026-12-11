// P1139 — verified cell: required at sign-up (agent shell gate), red "Connect your phone number" on the Dialer,
// desktop Call my phone (P1143: headset removed, press 1 to start), text first with Call me instead.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { startBlock, sessionWords, NO_CELL, NO_PRESS, DESKTOP_HINT } from './lib/dialer.js'

const src = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const ok = { live: true, subscription: { status: 'active' }, cell: '+15125550101', campaigns: [{ mode: 'dialer' }] }

test('no verified cell: Start dialing is locked with the red words', () => {
  assert.equal(startBlock({ ...ok, cell: null }), NO_CELL)
  assert.equal(NO_CELL, 'Connect your phone number to start dialing.')
  assert.equal(startBlock(ok), null)
  const d = src('./template/Dialer.jsx')
  assert.match(d, /\{!d\.cell && <ConnectCell/)
  assert.match(d, /<CellVerify me=\{me\}/)
  assert.match(d, /block !== NO_CELL/, 'not said twice')
})

test('P1143: desktop is Call my phone only (no headset); press 1 to start; a missed ring says so; the phone app dials in', () => {
  const d = src('./template/Dialer.jsx')
  assert.match(d, /const via = app \? 'app' : 'desktop'/)
  assert.doesNotMatch(d, /Use this computer|DESKTOP_VIA|Headphones|via === 'browser'/)
  assert.match(d, /NO_PRESS/)
  assert.equal(NO_PRESS, 'We couldn’t reach you. Answer your phone and press 1 to start.')
  assert.match(DESKTOP_HINT('(214) 555-0100'), /Answer it and press 1 to start dialing/)
  assert.match(sessionWords({ session: { status: 'ringing_agent', via: 'desktop' } }).line, /press 1/)
  assert.doesNotMatch(src('./lib/voiceDevice.js'), /dialer_session/)
  assert.doesNotMatch(src('./hooks/dialerReal.js'), /connectVoice|headset/i)
})

test('the code: text only (no Call me instead), a new number needs a new code; the Dialer keeps Call my phone', () => {
  const p = src('./template/DeedstonePhone.jsx')
  assert.match(p, /Text me a code/); assert.match(p, /Text me again/)
  assert.doesNotMatch(p, /Call me instead|'call'|PhoneCall|calling/i)
  assert.doesNotMatch(src('./hooks/deedstoneReal.js'), /channel/)
  assert.match(src('./lib/dialer.js'), /We ring your cell/)
  assert.match(p, /A new number needs a new code/)
  const r = src('./hooks/deedstoneReal.js')
  assert.match(r, /functions\.invoke\('cell-verify'/)
  assert.doesNotMatch(r, /verify_phone|deedstone_code_confirm/)
})

test('sign-up: the agent shell waits for the cell check, then gates new agents on every path', () => {
  const s = src('./template/AgentShell.jsx')
  assert.ok(s.indexOf('<CellGate>') < s.indexOf('<Routes>'), 'the gate wraps every page')
  const g = src('./template/CellGate.jsx')
  assert.match(g, /if \(me\.loading\) return null/)
  assert.match(g, /if \(!me\.must \|\| me\.phone\) return children/)
})
