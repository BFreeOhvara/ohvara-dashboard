// P1139 — verified cell: required at sign-up (agent shell gate), red "Connect your phone number" on the Dialer,
// desktop Call my phone / Use this computer (headset), text first with Call me instead.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { startBlock, sessionWords, NO_CELL, DESKTOP_VIA, lastDesktopVia, saveDesktopVia } from './lib/dialer.js'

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

test('desktop: Call my phone or Use this computer (headset), last choice remembered; the phone app dials in', () => {
  assert.deepEqual(DESKTOP_VIA.map(([, l]) => l), ['Call my phone', 'Use this computer (headset)'])
  const mem = new Map()
  const store = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }
  assert.equal(lastDesktopVia(store), 'desktop')
  saveDesktopVia('browser', store); assert.equal(lastDesktopVia(store), 'browser')
  saveDesktopVia('junk', store); assert.equal(lastDesktopVia(store), 'desktop')
  assert.equal(lastDesktopVia({ getItem() { throw new Error('private') } }), 'desktop')
  const d = src('./template/Dialer.jsx')
  assert.match(d, /const via = app \? 'app' : deskVia/)
  assert.match(sessionWords({ session: { status: 'ringing_agent', via: 'browser' } }).title, /headset/)
  assert.match(sessionWords({ session: { status: 'ringing_agent', via: 'desktop' } }).title, /Answer your cell/)
  assert.match(src('./lib/voiceDevice.js'), /dialerSession \? \{ dialer_session: dialerSession \}/)
  assert.match(src('./hooks/dialerReal.js'), /connectVoice\(\{ dialerSession: id/)
})

test('the code: text only (no Call me instead), a new number needs a new code; the Dialer keeps Call my phone', () => {
  const p = src('./template/DeedstonePhone.jsx')
  assert.match(p, /Text me a code/); assert.match(p, /Text me again/)
  assert.doesNotMatch(p, /Call me instead|'call'|PhoneCall|calling/i)
  assert.doesNotMatch(src('./hooks/deedstoneReal.js'), /channel/)
  assert.match(src('./lib/dialer.js'), /Call my phone/)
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
