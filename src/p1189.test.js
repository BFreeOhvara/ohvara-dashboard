// P1189 — sign-in fixes: the bot check retries once by itself and never times out while Cloudflare's box is up;
// the phone app switches a downloaded build in at once on the sign-in screen; the signed-out screen says what happened.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { makeTokenGate, CAPTCHA_FAILED } from './lib/captchaGate.js'
import { swapNow } from './lib/otaRules.js'
import { outText } from './lib/deviceGuard.js'

test('a failed check while a send waits retries once, then the send gets the next token', async () => {
  const g = makeTokenGate()
  let retried = 0
  g.bind({ retry: () => { retried += 1; g.ready() } })
  g.ready()
  const p = g.getToken()
  g.fail()
  assert.equal(retried, 1)
  g.give('fresh')
  assert.equal(await p, 'fresh')
})

test('each send gets its own retry', async () => {
  const g = makeTokenGate()
  g.bind({ retry: () => g.ready() })
  g.ready()
  const a = g.getToken(); g.fail(); g.give('a'); assert.equal(await a, 'a')
  const b = g.getToken(); g.fail(); g.give('b'); assert.equal(await b, 'b')
})

test('a forced failure: retry once, then a clear captcha_failed (never a hang)', async () => {
  const g = makeTokenGate({ waitMs: 1000 })
  g.bind({ retry: () => g.ready() })
  g.ready()
  const p = g.getToken()
  g.fail(); g.fail()
  await assert.rejects(p, e => e.code === CAPTCHA_FAILED)
})

test('while Cloudflare shows its box the send waits; the wait restarts after the box', async () => {
  const g = makeTokenGate({ waitMs: 30 })
  g.ready()
  const p = g.getToken()
  g.hold()
  await new Promise(r => setTimeout(r, 60)) // longer than waitMs: still waiting
  assert.equal(g.held, true)
  g.give('clicked')
  assert.equal(await p, 'clicked')
  const q = g.getToken()
  g.hold(); g.release()
  await assert.rejects(q, e => e.code === CAPTCHA_FAILED) // no token within waitMs after the box
})

test('the phone app switches a new build in at once only when nobody is signed in and it is on screen', () => {
  assert.equal(swapNow({ signedIn: false, visible: true }), true)
  assert.equal(swapNow({ signedIn: true, visible: true }), false)
  assert.equal(swapNow({ signedIn: false, visible: false }), false)
})

test('signed-out screen: says the other sign-in happened', () => {
  assert.equal(outText('replaced_phone').title, 'You signed in on another phone')
  assert.match(outText('replaced_phone').body, /^So this phone was signed out\./)
  assert.equal(outText('replaced_web').title, 'You signed in on another computer')
})

test('the bot check takes no room and shows one line in a fixed card', () => {
  const css = readFileSync(new URL('./components/auth/phoneAuth.css', import.meta.url), 'utf8')
  assert.match(css, /\.pa-captcha \{ position: relative; height: 0;/)
  assert.match(css, /\.pa-captcha-card \{[^}]*position: absolute;[^}]*opacity: 0;/)
  const jsx = readFileSync(new URL('./components/auth/Captcha.jsx', import.meta.url), 'utf8')
  assert.match(jsx, /Quick check that you’re not a bot/)
  assert.match(jsx, /before-interactive-callback/)
  assert.match(jsx, /appearance: 'interaction-only'/)
})
