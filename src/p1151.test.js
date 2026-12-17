// P1151 — an invited agent's Create account was refused by the bot check (a sign-in with no token), the invite page
// was on the old look, and Brayden's invite form let a bad email through to a 400.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { makeTokenGate, isCaptchaError } from './lib/captchaGate.js'

const src = f => readFileSync(new URL(f, import.meta.url), 'utf8')

test('a build with no site key, while the server check is on, never hands out an empty token', async () => {
  const g = makeTokenGate({ waitMs: 50 })
  const early = g.getToken() // asked before the server answered
  g.broken()
  await assert.rejects(early, e => isCaptchaError(e))
  await assert.rejects(g.getToken(), e => isCaptchaError(e)) // and every later try stops at once
})

test('the check being off still sends no token (nothing to send)', async () => {
  const g = makeTokenGate()
  g.off()
  assert.equal(await g.getToken(), '')
})

test('Captcha always asks the server and only goes quiet when the check is off', () => {
  const c = src('./components/auth/Captcha.jsx')
  assert.doesNotMatch(c, /if \(!CAPTCHA_KEY\) g\.off\(\)/)
  assert.match(c, /gate\.broken\(\)[\s\S]{0,160}else reloadIfStale\(\)/) // P1189: the phone app asks for the live build instead
  assert.match(c, /visibilitychange/)
})

test('a password sign-in by email is never sent without a token while the check is on', () => {
  const a = src('./hooks/useAuth.jsx')
  assert.match(a, /if \(!captchaToken && \(await fetchBotCheck\(\)\) === true\) throw/)
})

test('the invite page uses the sign-in look: the P895 frame on desktop, the phone layout on phones', () => {
  const j = src('./pages/Join.jsx')
  assert.match(j, /<SignInFrame /)
  assert.match(j, /if \(phone\) return <PhoneAuthPage/)
  assert.doesNotMatch(j, /AuthPage left=/)
  assert.match(src('./pages/Login.jsx'), /<SignInFrame /)
})

test('the invite form checks the email or number like send-agent-invite does', async () => {
  // owner.js imports React hooks; read the function out of the file and run it.
  const o = src('./adminshell/owner.js')
  const body = o.slice(o.indexOf('export function inviteToError'))
  const inviteToError = new Function(`${body.replace('export ', '')}; return inviteToError`)()
  assert.equal(inviteToError('email', 'nate@gmail.com'), '')
  assert.match(inviteToError('email', 'nate@gmail'), /typo/)
  assert.match(inviteToError('email', 'nate gmail.com'), /typo/)
  assert.equal(inviteToError('text', '(555) 555-0100'), '')
  assert.equal(inviteToError('text', '1 555 555 0100'), '')
  assert.match(inviteToError('text', '555-0100'), /10-digit/)
  assert.equal(inviteToError('email', ''), '') // empty: Send is just off, no red line yet
  assert.equal(inviteToError('link', 'anything'), '')
  for (const f of ['./adminshell/AdminFrame.jsx', './adminshell/m/AHelpAdm.jsx']) assert.match(src(f), /!toErr\)\)/)
})
