// P1172 — one computer + one phone per account: the pure pieces (device words, the guard's answer, the signed-out
// screen, the Dialer taken-over view, Admin › Agents sign-ins line).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deviceKind, deviceLabel, devicePlace, sessionIdOf, isGuardAnswer, outText, guardedFetch, onSignedOutElsewhere } from './lib/deviceGuard.js'
import { makeTaken } from './lib/dialerTaken.js'
import { signinLine, sampleSignins, SHARING_AT } from './adminshell/signinsWords1172.js'

const WIN_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'
const WIN_EDGE = WIN_CHROME + ' Edg/131.0'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'

test('device kind and label: the app is the phone seat, any browser the computer seat', () => {
  assert.equal(deviceKind(true), 'phone')
  assert.equal(deviceKind(false), 'web')
  assert.equal(deviceLabel(WIN_CHROME), 'Chrome on Windows')
  assert.equal(deviceLabel(MAC_SAFARI), 'Safari on Mac')
  assert.equal(deviceLabel(WIN_EDGE), 'Edge on Windows')
  assert.equal(deviceLabel(IPHONE, true), 'Ohvara app on iPhone')
  assert.equal(deviceLabel('', false), 'A browser')
})

test('device place is the time zone name, or null', () => {
  assert.equal(devicePlace({ DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: 'America/Chicago' }) }) }), 'America/Chicago')
  assert.equal(devicePlace({ DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: 'UTC' }) }) }), null)
  assert.equal(devicePlace({ DateTimeFormat: () => { throw new Error('x') } }), null)
})

test('session id comes out of the access token; junk gives null', () => {
  const b = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  assert.equal(sessionIdOf(`${b({ alg: 'HS256' })}.${b({ sub: 'u', session_id: 's-1' })}.sig`), 's-1')
  assert.equal(sessionIdOf('nope'), null)
  assert.equal(sessionIdOf(null), null)
})

test('the guard answer and the signed-out screen words', () => {
  assert.equal(isGuardAnswer(401, '{"code":"PT401","message":"signed_out_elsewhere"}'), true)
  assert.equal(isGuardAnswer(401, '{"message":"JWT expired"}'), false)
  assert.equal(isGuardAnswer(403, 'signed_out_elsewhere'), false)
  assert.equal(outText('replaced_web').title, 'You signed in on another computer') // P1189 wording
  assert.match(outText('replaced_web').body, /this computer was signed out.*If this wasn’t you, change your password\./)
  assert.equal(outText('replaced_phone').title, 'You signed in on another phone')
  assert.equal(outText('idle'), null)
})

test('guardedFetch tells listeners about the guard 401 only, and leaves the body readable', async () => {
  let heard = 0
  const off = onSignedOutElsewhere(() => { heard++ })
  const f = guardedFetch(async (_u, o) => new Response(o.body, { status: o.status }))
  const r = await f('x', { status: 401, body: '{"message":"signed_out_elsewhere"}' })
  assert.equal(heard, 1)
  assert.match(await r.text(), /signed_out_elsewhere/)
  await f('x', { status: 401, body: '{"message":"JWT expired"}' })
  await f('x', { status: 200, body: 'signed_out_elsewhere' })
  assert.equal(heard, 1)
  off()
})

test('Dialer taken over: this device shows it stopped and hides the other device\'s session until it starts again', async () => {
  const t = makeTaken()
  const why = r => async () => r
  const live = id => ({ live: true, session: { id, status: 'live' }, call: { call_id: 'c' } })
  // Normal running: nothing changes.
  assert.deepEqual(await t.view(live('A'), 'A', why(null)), { data: live('A'), id: 'A' })
  // Ended by Stop (not taken over): plain.
  const plain = makeTaken()
  assert.equal((await plain.view({ session: null }, 'A', why('stopped'))).data.taken_over, undefined)
  // Another device started: A ended taken_over and B shows up.
  const v = await t.view(live('B'), 'A', why('taken_over'))
  assert.equal(v.data.taken_over, true)
  assert.equal(v.data.session, null)
  assert.equal(v.data.call, null)
  assert.equal(v.id, null, 'buttons here never act on the other device\'s session')
  // Starting here again takes it back.
  t.started('C')
  assert.deepEqual(await t.view(live('C'), null, why(null)), { data: live('C'), id: 'C' })
})

test('Admin › Agents sign-ins line and the sharing flag', () => {
  assert.equal(signinLine(null), null)
  assert.equal(signinLine({ devices: 0, forced: 0 }), null)
  assert.deepEqual(signinLine({ devices: 1, forced: 0 }), { text: 'Sign-ins: 1 device this week · 0 forced sign-outs', flag: false, forced: 0, devices: 1 })
  assert.equal(signinLine({ devices: 2, forced: 1 }).text, 'Sign-ins: 2 devices this week · 1 forced sign-out')
  assert.equal(signinLine({ devices: 4, forced: SHARING_AT }).flag, true)
  assert.deepEqual(Object.keys(sampleSignins(['a', 'b'])), ['a', 'b'])
})
