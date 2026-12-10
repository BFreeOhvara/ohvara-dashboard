// P1141 — sign-in works on the first click: the bot-check token is waited for, used once and renewed; a bot-check
// refusal never shows as a wrong password. Plus the Dialer heading and phone box.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { makeTokenGate, isCaptchaError, CAPTCHA_FAILED } from './lib/captchaGate.js'
import { titleOf } from './template/paths.js'

const src = f => readFileSync(new URL(f, import.meta.url), 'utf8')

test('a click before the token is ready waits for it instead of sending none', async () => {
  const g = makeTokenGate()
  let restarts = 0
  g.bind({ restart: () => { restarts += 1 } })
  g.loading()
  const p = g.getToken()
  g.give('tok-1')
  assert.equal(await p, 'tok-1')
  assert.equal(restarts, 1, 'the next token starts as soon as one is handed out')
})

test('a ready token is handed out once; the retry waits for a fresh one', async () => {
  const g = makeTokenGate()
  g.bind({ restart: () => {} })
  g.ready(); g.give('a')
  assert.equal(await g.getToken(), 'a')
  const again = g.getToken()
  g.give('b')
  assert.equal(await again, 'b')
})

test('bot check off: nothing to wait for', async () => {
  const g = makeTokenGate()
  g.off()
  assert.equal(await g.getToken(), '')
})

test('a waiting click is released with "off" if the server says the check is off', async () => {
  const g = makeTokenGate()
  const p = g.getToken()
  g.off()
  assert.equal(await p, '')
})

test('the check failing rejects as captcha_failed, and the next click asks the widget to try again', async () => {
  const g = makeTokenGate()
  let retried = 0
  g.bind({ restart: () => {}, retry: () => { retried += 1 } })
  g.ready()
  const p = g.getToken()
  g.fail()
  await assert.rejects(p, e => e.code === CAPTCHA_FAILED)
  const q = g.getToken()
  assert.equal(retried, 1)
  g.give('c')
  assert.equal(await q, 'c')
})

test('no token in time: captcha_failed, not a hang', async () => {
  const g = makeTokenGate({ waitMs: 20 })
  g.ready()
  await assert.rejects(g.getToken(), e => isCaptchaError(e))
})

test('an expired token is not handed out', async () => {
  const g = makeTokenGate({ waitMs: 20 })
  g.ready(); g.give('old'); g.expire()
  await assert.rejects(g.getToken(), e => isCaptchaError(e))
})

test('Supabase and function refusals count as the bot check, a wrong password does not', () => {
  assert.ok(isCaptchaError(new Error('captcha protection: request disallowed (no captcha_token found)')))
  assert.ok(isCaptchaError(Object.assign(new Error('x'), { code: 'captcha_failed' })))
  assert.ok(!isCaptchaError(new Error('Invalid login credentials')))
})

test('Login: token fetched at send time, bot check checked before wrong password, Checking… label', () => {
  const s = src('./pages/Login.jsx')
  assert.match(s, /const token = await botToken\(\)\s+setKeepSignedIn/)
  assert.ok(s.indexOf('isCaptchaError(err)) setError(CHECK_FAILED)') < s.indexOf('/invalid login credentials/i.test(m)'))
  assert.match(s, /checking \? 'Checking…' : 'Signing in…'/)
  assert.match(s, /captcha_token: token \|\| undefined/)
  assert.doesNotMatch(s, /onToken=\{setCaptcha\}/)
})

test('username sign-in reports the bot check, not a wrong password', () => {
  assert.match(src('../supabase/functions/username-sign-in/index.ts'), /captcha.*json\(\{ error: 'captcha_failed' \}, 400\)/)
  assert.match(src('./hooks/useAuth.jsx'), /code === 'captcha_failed'\) throw/)
})

test('sign-up, invite and reset send a fresh token; signed-out reset without one is refused up front', () => {
  assert.match(src('./pages/Signup.jsx'), /signIn\(email\.toLowerCase\(\), pw, await botToken\(\)\)/)
  assert.match(src('./pages/Join.jsx'), /signIn\(email\.toLowerCase\(\), pw, botToken\)/)
  assert.match(src('./pages/Join.jsx'), /<Captcha api=\{captchaApi\} \/>/)
  assert.match(src('../supabase/functions/account-email/index.ts'), /TURNSTILE_SECRET'\) && !\(typeof body\.captcha_token/)
})

test('Dialer heading is a title, not "We call"', () => {
  assert.equal(titleOf('/dialer'), 'Dialer') // P1145: one plain title
})

test('the phone and code boxes are the portal input', () => {
  const s = src('./template/DeedstonePhone.jsx')
  assert.match(s, /<PhoneInput className="tp-input ds-tel-in"/)
  assert.match(s, /className="tp-input ds-code"/)
  assert.match(s, /disabled=\{busy \|\| phone\.length !== 10\}/)
})
