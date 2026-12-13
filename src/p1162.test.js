// P1162 (Brayden, Dec 12): Create account takes only name, email, phone and password; an invite fills in and locks
// the field it was sent to; "Create with Google / Apple" (sign-in keeps "Continue with"); names capitalized on save.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nameCase, joinNameCased } from './lib/personName.js'
import { validUsPhone } from './components/auth/authUtils.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')

test('names: lowercase or ALL CAPS get capitals, mixed case is kept', () => {
  assert.equal(nameCase("mary-jane o'brien"), "Mary-Jane O'Brien")
  assert.equal(nameCase('JOHN'), 'John')
  assert.equal(nameCase('McDonald'), 'McDonald')
  assert.equal(nameCase('DeShawn'), 'DeShawn')
  assert.equal(nameCase('  sam   ellis '), 'Sam Ellis')
  assert.equal(nameCase('john smith III'), 'John Smith III')
  assert.equal(nameCase('zoë'), 'Zoë')
  assert.equal(nameCase('New user'), 'New user')
  assert.equal(nameCase('AJ smith'), 'AJ Smith')
  assert.equal(nameCase('Test agent_a'), 'Test agent_a')
  assert.equal(nameCase('d’angelo'), 'D’Angelo')
  assert.equal(joinNameCased('bray', 'FREE'), 'Bray Free')
})

test('phone: a real US number only', () => {
  for (const ok of ['2145550199', '(214) 555-0199', '+1 214 555 0199']) assert.ok(validUsPhone(ok), ok)
  for (const bad of ['', '555', '1145550199', '2140550199', '21455501999']) assert.ok(!validUsPhone(bad), bad)
})

test('Create account pages: phone field, Create with Google / Apple; sign-in keeps Continue with', () => {
  const signup = read('./pages/Signup.jsx'), join = read('./pages/Join.jsx')
  for (const s of [signup, join]) {
    assert.match(s, /<PhoneField label="Cell phone"/)
    assert.match(s, /<SocialButtons phone=\{phone\} create /)
  }
  assert.match(signup, /phone: toE164\(form\.phone\)/)
  assert.match(join, /phone: toE164\(form\.phone\)/)
  const btn = read('./components/auth/SocialButtons.jsx')
  assert.match(btn, /const verb = create \? 'Create with' : 'Continue with'/)
  assert.doesNotMatch(read('./pages/Login.jsx'), /<SocialButtons[^>]* create/)
})

test('invite: the field it went to is locked, read from the server by token', () => {
  const join = read('./pages/Join.jsx')
  assert.match(join, /locked=\{!!invite\.email\}/)
  assert.match(join, /locked=\{!!invite\.phone\}/)
  assert.match(join, /if \(data\.phone\) setForm/)
  assert.doesNotMatch(join, /search\.get\('(email|phone)'\)/)
  const fn = read('../supabase/functions/claim-invite/index.ts')
  assert.match(fn, /phone: invite\.channel === 'sms' \? \(invite\.invited_phone \?\? null\) : null/)
  assert.match(fn, /action === 'oauth_start'/)
  assert.match(fn, /action === 'claim_oauth'/)
  assert.match(fn, /if \(invite\.role !== 'agent'\) return json/)
})

test('Google / Apple from an invite: token kept, sent back to /join, One more thing asks only what is missing', () => {
  assert.match(read('./lib/oauth.js'), /export function holdInviteToken/)
  assert.match(read('./pages/Login.jsx'), /navigate\(`\/join\?t=\$\{encodeURIComponent\(invite\)\}`/)
  const join = read('./pages/Join.jsx')
  assert.match(join, /action: 'claim_oauth', token/)
  assert.match(join, /\{needs\.name && \(/)
  assert.match(join, /\{needs\.phone && \(/)
})

test('migration 323: capitals in the database, holds service-role only, handle_new_user lets one agent per hold', () => {
  const m = read('../supabase/migrations/323_p1162_create_account.sql')
  assert.match(m, /create trigger profiles_name_case before insert or update of full_name on public\.profiles/)
  assert.match(m, /revoke execute on function public\.name_case\(text\) from public, anon/)
  assert.match(m, /revoke all on public\.invite_oauth_holds from public, anon, authenticated/)
  assert.match(m, /v_role := 'agent';\s*v_source := 'invite';/)
})
