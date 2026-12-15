/**
 * P1184 team sign-up link: claim-invite's link side, everything faked.
 * Run: node --test supabase/functions/claim-invite/teamLink.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleLink, MIN_OK_MS, MSG, type LinkDeps, type LinkInfo } from './teamLink.ts'

const NOW = new Date('2026-12-15T18:00:00Z')
const OK_INFO: LinkInfo = { state: 'ok', link_id: 'L1', team_id: 'T1', team: 'Saint Imperial', kind: 'house', owner: null }
const good = { full_name: 'Pat Rivers', email: ' Pat@Example.com ', phone: '+12145550199', password: 'hunter2hunter', captcha_token: 'tok' }

function fake(over: Partial<LinkDeps> = {}, info: LinkInfo = OK_INFO) {
  const s = { pending: [] as Record<string, unknown>[], created: [] as Record<string, unknown>[], put: [] as string[], phones: [] as string[],
    confirms: [] as string[], holds: [] as string[], hits: new Map<string, number>(), slept: [] as number[], taken: [] as string[] }
  const d: LinkDeps = {
    async info() { return info },
    async over(bucket, key, max) { const k = `${bucket}:${key}`; const n = (s.hits.get(k) ?? 0) + 1; s.hits.set(k, n); return n > max },
    verifyCaptcha: async t => t === 'tok',
    async savePending(r) { s.pending.push(r) },
    async clearPending() { s.pending.pop() },
    async createUser(u) { s.created.push(u); return { id: 'U1', error: null } },
    async putOnTeam(id, code) { s.put.push(`${id}:${code}`); return { ok: true } },
    async markConfirmPending(id) { s.confirms.push(`pending:${id}`) },
    async sendConfirm(id, email) { s.confirms.push(`${id}:${email}`) },
    async savePhone(id, p) { s.phones.push(`${id}:${p}`) },
    async addHold(l) { s.holds.push(l); return true },
    async user(jwt) { return jwt === 'fresh' ? { id: 'G1', created_at: new Date(NOW.getTime() - 60e3).toISOString() } : jwt === 'old' ? { id: 'O1', created_at: '2026-01-01T00:00:00Z' } : null },
    async profile(id) { return { role: 'agent', signup_source: 'invite', deleted_at: null, full_name: id === 'G1' ? 'New user' : 'Old Person', phone: null } },
    async takeHold(id, l) { s.taken.push(`${id}:${l}`); return id === 'G1' },
    async onTeam() { return false },
    now: () => NOW,
    async sleep(ms) { s.slept.push(ms) },
    log() {},
    ...over,
  }
  return { d, s }
}

test('not a team link: claim-invite answers', async () => {
  const { d } = fake({}, { state: 'invalid' })
  assert.equal(await handleLink(d, 'check', 'nope', {}, '1.2.3.4', ''), null)
})

test('check: a live link names the team, offers Google/Apple', async () => {
  const { d } = fake()
  const r = await handleLink(d, 'check', 'saint-imperial', {}, '1.2.3.4', '')
  assert.equal(r?.body.valid, true)
  assert.equal(r?.body.link, true)
  assert.equal(r?.body.team, 'Saint Imperial')
  assert.equal(r?.body.role, 'agent')
  assert.equal(r?.body.oauth, true)
})

test('check: a turned-off or replaced link says off', async () => {
  const { d } = fake({}, { state: 'off' })
  const r = await handleLink(d, 'check', 'saint-imperial', {}, '1.2.3.4', '')
  assert.deepEqual(r?.body, { valid: false, reason: 'off' })
})

test('claim: makes an agent on the team, unconfirmed email, phone saved', async () => {
  const { d, s } = fake()
  const r = await handleLink(d, 'claim', 'saint-imperial', good, '1.2.3.4', '')
  assert.equal(r?.status, 200)
  assert.deepEqual(r?.body, { success: true })
  assert.equal(s.created[0].email, 'pat@example.com')
  assert.deepEqual(s.created[0].app_metadata, { role: 'agent' })
  assert.equal(s.pending[0].source, 'invite')
  assert.equal(s.pending[0].role, 'agent')
  assert.ok(s.pending[0].terms_version)
  assert.deepEqual(s.put, ['U1:saint-imperial'])
  assert.deepEqual(s.phones, ['U1:+12145550199'])
  assert.deepEqual(s.confirms, ['pending:U1', 'U1:pat@example.com'])
  assert.equal(s.slept[0], MIN_OK_MS)
})

test('claim: an existing email gets the same answer and nothing changes', async () => {
  const { d, s } = fake({ async createUser() { return { id: null, error: { code: 'email_exists' } } } })
  const r = await handleLink(d, 'claim', 'saint-imperial', good, '1.2.3.4', '')
  assert.deepEqual(r?.body, { success: true })
  assert.equal(s.put.length, 0)
  assert.equal(s.pending.length, 0)
})

test('claim: off link, bad bot check, bad fields, disposable email are refused before anything is made', async () => {
  for (const [info, body, want] of [
    [{ state: 'off' } as LinkInfo, good, MSG.off],
    [OK_INFO, { ...good, captcha_token: 'bad' }, MSG.captcha],
    [OK_INFO, { ...good, full_name: 'Pat' }, MSG.name],
    [OK_INFO, { ...good, email: 'pat@' }, MSG.email],
    [OK_INFO, { ...good, email: 'x@mailinator.com' }, MSG.disposable],
    [OK_INFO, { ...good, phone: '123' }, MSG.phone],
    [OK_INFO, { ...good, password: 'short1' }, MSG.password],
    [OK_INFO, { ...good, password: 'nonumbers' }, MSG.password],
  ] as const) {
    const { d, s } = fake({}, info)
    const r = await handleLink(d, 'claim', 'saint-imperial', body, '1.2.3.4', '')
    assert.equal(r?.body.error, want)
    assert.equal(s.created.length, 0)
  }
})

test('claim: 5 per IP an hour, 3 per email', async () => {
  const { d, s } = fake()
  for (let i = 0; i < 5; i++) await handleLink(d, 'claim', 'saint-imperial', { ...good, email: `p${i}@example.com` }, '1.2.3.4', '')
  const r = await handleLink(d, 'claim', 'saint-imperial', { ...good, email: 'p9@example.com' }, '1.2.3.4', '')
  assert.equal(r?.status, 429)
  assert.equal(s.created.length, 5)
  const f = fake()
  for (let i = 0; i < 3; i++) await handleLink(f.d, 'claim', 'saint-imperial', good, `9.9.9.${i}`, '')
  assert.equal((await handleLink(f.d, 'claim', 'saint-imperial', good, '9.9.9.9', ''))?.status, 429)
  assert.equal((await handleLink(f.d, 'claim', 'saint-imperial', good, null, ''))?.status, 429)
})

test('claim: no bot-check secret set → no token needed', async () => {
  const { d, s } = fake({ verifyCaptcha: undefined })
  await handleLink(d, 'claim', 'saint-imperial', { ...good, captcha_token: undefined }, '1.2.3.4', '')
  assert.equal(s.created.length, 1)
})

test('oauth_start: bot check, then a hold on the link', async () => {
  const { d, s } = fake()
  assert.equal((await handleLink(d, 'oauth_start', 'saint-imperial', {}, '1.2.3.4', ''))?.body.error, MSG.captcha)
  const r = await handleLink(d, 'oauth_start', 'saint-imperial', { captcha_token: 'tok' }, '1.2.3.4', '')
  assert.deepEqual(r?.body, { ok: true })
  assert.deepEqual(s.holds, ['L1'])
  const off = fake({}, { state: 'off' })
  assert.equal((await handleLink(off.d, 'oauth_start', 'x', { captcha_token: 'tok' }, '1.2.3.4', ''))?.body.code, 'off')
})

test('claim_oauth: a fresh Google account from a hold joins and is asked for name + phone', async () => {
  const { d, s } = fake()
  const r = await handleLink(d, 'claim_oauth', 'saint-imperial', {}, '1.2.3.4', 'fresh')
  assert.deepEqual(r?.body, { ok: true, need_name: true, need_phone: true })
  assert.deepEqual(s.put, ['G1:saint-imperial'])
})

test('claim_oauth: an older account is sent to "Join <team>?" and is not moved', async () => {
  const { d, s } = fake()
  const r = await handleLink(d, 'claim_oauth', 'saint-imperial', {}, '1.2.3.4', 'old')
  assert.equal(r?.body.code, 'existing')
  assert.equal(s.put.length, 0)
})

test('claim_oauth: not signed in → 401; already on the team → same answer', async () => {
  const { d } = fake()
  assert.equal((await handleLink(d, 'claim_oauth', 'saint-imperial', {}, '1.2.3.4', ''))?.status, 401)
  const again = fake({ async onTeam() { return true } })
  assert.equal((await handleLink(again.d, 'claim_oauth', 'saint-imperial', {}, '1.2.3.4', 'fresh'))?.body.ok, true)
  assert.equal(again.s.put.length, 0)
})
