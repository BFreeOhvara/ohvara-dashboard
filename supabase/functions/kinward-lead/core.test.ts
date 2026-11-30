/**
 * Node unit tests for the kinwardprotection.com quote form (P1104). The database is faked.
 * Run: node --test supabase/functions/kinward-lead/core.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coverageKey, handle, KW_CONSENT_TEXT, KW_CONSENT_VERSION, Limiter, MSG, usPhone, type Deps } from './core.ts'

const NOW = new Date('2026-11-29T20:00:00Z')

function deps() {
  const calls: { p: Record<string, unknown>; c: Record<string, unknown> }[] = []
  let n = 0
  const d: Deps = {
    async intake(p, c) { calls.push({ p: p as unknown as Record<string, unknown>, c: c as unknown as Record<string, unknown> }) },
    limiter: new Limiter(),
    now: () => NOW,
    newKey: () => `kw:key-${++n}`,
    log: () => {},
  }
  return { d, calls }
}

const good = (over: Record<string, unknown> = {}) => ({
  coverage: 'mp', state: 'tx', age_band: '40-49', mortgage_band: '$200k-$300k', first_name: ' Sam ', last_name: 'Lee',
  phone: '(512) 555-0123', email: 'Sam@Example.com', consent: true, consent_version: KW_CONSENT_VERSION,
  agent: 'DS-OWEN', page_url: 'https://kinwardprotection.com/?t=mp&a=DS-OWEN', utm_source: 'fb', website: '', ...over,
})

test('a good lead goes to the intake with the consent proof', async () => {
  const { d, calls } = deps()
  const r = await handle(d, good(), '203.0.113.9', 'Mozilla/5.0')
  assert.deepEqual(r, { status: 200, body: { ok: true } })
  assert.equal(calls.length, 1)
  const { p, c } = calls[0]
  assert.equal(p.coverage_type, 'mortgage_protection')
  assert.equal(p.phone, '+15125550123')
  assert.equal(p.email, 'sam@example.com')
  assert.equal(p.first_name, 'Sam')
  assert.equal(p.state, 'TX')
  assert.equal(p.agent_id, 'DS-OWEN')
  assert.equal(p.lead_type, 'booked_appointment')
  assert.equal(p.consent_text_version, 'kw-v1')
  assert.deepEqual((p.answers as Record<string, unknown>).mortgage_balance_band, '$200k-$300k')
  assert.equal(c.wording, KW_CONSENT_TEXT)
  assert.equal(c.checked, true)
  assert.equal(c.ip, '203.0.113.9')
  assert.equal(c.user_agent, 'Mozilla/5.0')
  assert.equal(c.consented_at, NOW.toISOString())
  assert.match(String(c.page_url), /^https:\/\/kinwardprotection\.com\//)
})

test('the reply never mentions the agent', async () => {
  const { d } = deps()
  const r = await handle(d, good({ agent: 'DS-NOPE' }), null, null)
  assert.equal(JSON.stringify(r).includes('DS-'), false)
})

test('mortgage amount only required for mortgage protection', async () => {
  const { d, calls } = deps()
  assert.equal((await handle(d, good({ mortgage_band: undefined }), null, null)).body.field, 'mortgage_band')
  const r = await handle(d, good({ coverage: 'fe', mortgage_band: undefined }), null, null)
  assert.equal(r.status, 200)
  assert.equal(calls[0].p.coverage_type, 'final_expense')
  assert.equal((calls[0].p.answers as Record<string, unknown>).mortgage_balance_band, null)
})

test('field errors', async () => {
  const { d, calls } = deps()
  const cases: [Record<string, unknown>, string][] = [
    [{ coverage: 'car' }, MSG.coverage], [{ state: 'ZZ' }, MSG.state], [{ age_band: '12' }, MSG.age],
    [{ last_name: '' }, MSG.name], [{ phone: '555-0123' }, MSG.phone], [{ phone: '(112) 555-0123' }, MSG.phone],
    [{ email: 'nope' }, MSG.email], [{ consent: 'true' }, MSG.consent], [{ consent: false }, MSG.consent],
    [{ consent_version: 'mp-v1' }, MSG.stale],
  ]
  for (const [over, msg] of cases) assert.equal((await handle(d, good(over), null, null)).body.error, msg, JSON.stringify(over))
  assert.equal(calls.length, 0)
})

test('honeypot and rate limits look like success and store nothing', async () => {
  const { d, calls } = deps()
  assert.deepEqual((await handle(d, good({ website: 'http://spam' }), '1.1.1.1', null)).body, { ok: true })
  assert.equal(calls.length, 0)
  for (let i = 0; i < 4; i++) await handle(d, good(), null, null)
  assert.equal(calls.length, 2) // per-phone limit: 2 an hour
  const { d: d2, calls: c2 } = deps()
  for (let i = 0; i < 7; i++) await handle(d2, good({ phone: `51255501${10 + i}` }), '9.9.9.9', null)
  assert.equal(c2.length, 5) // per-IP limit: 5 an hour
})

test('phone + coverage helpers', () => {
  assert.equal(usPhone('+1 (512) 555-0123'), '+15125550123')
  assert.equal(usPhone('15125550123'), '+15125550123')
  assert.equal(usPhone('512555012'), null)
  assert.equal(coverageKey('VET'), 'veterans')
  assert.equal(coverageKey('term_life'), 'term_life')
  assert.equal(coverageKey('x'), null)
})

test('bad agent codes and page URLs are dropped, not errors', async () => {
  const { d, calls } = deps()
  await handle(d, good({ agent: '<script>', page_url: 'javascript:alert(1)' }), null, null)
  assert.equal(calls[0].p.agent_id, null)
  assert.equal(calls[0].p.page_url, null)
})
