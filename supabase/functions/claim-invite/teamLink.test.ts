/**
 * P1184 team sign-up link: claim-invite's link side, everything faked.
 * Run: node --test supabase/functions/claim-invite/teamLink.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleLink, MIN_OK_MS, MSG, type LinkDeps, type LinkInfo } from './teamLink.ts'
import { MSG as LICENSED, type Person } from './licensed.ts'

const NOW = new Date('2026-12-15T18:00:00Z')
const OK_INFO: LinkInfo = { state: 'ok', link_id: 'L1', team_id: 'T1', team: 'Saint Imperial', kind: 'house', owner: null, leader_id: 'N1' }
const good = { full_name: 'Pat Rivers', email: ' Pat@Example.com ', phone: '+12145550199', password: 'hunter2hunter', captcha_token: 'tok' }

function fake(over: Partial<LinkDeps> = {}, info: LinkInfo = OK_INFO) {
  const s = { pending: [] as Record<string, unknown>[], created: [] as Record<string, unknown>[], put: [] as string[], phones: [] as string[],
    confirms: [] as string[], holds: [] as string[], hits: new Map<string, number>(), slept: [] as number[], taken: [] as string[], rpc: [] as string[] }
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
    async asks() { return false },
    licensed: {
      async user() { return null }, async over() { return false }, log() {},
      async person() { return { role: 'recruit', asked: true, portal: false, full_name: 'Gina Google', phone: null, terms: false } as Person },
      async rpc(fn, a) { s.rpc.push(`${fn}:${a.p_user}${'p_licensed' in a ? `:${a.p_licensed}` : ''}`); return fn === 'licensed_answer' || fn === 'licensed_claim' ? { ok: true, role: a.p_licensed ? 'agent' : 'recruit' } : fn === 'licensed_place' ? { at: 'placed' } : null },
    },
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

// P1278: "Are you licensed?"
const on = { async asks() { return true } }
test('P1278 claim: a yes joins the team as before; "Not yet" is a recruit, never on the team, and placed after the phone and the email mark', async () => {
  const y = fake(on)
  assert.equal((await handleLink(y.d, 'check', 'saint-imperial', {}, '1.2.3.4', ''))?.body.ask_licensed, true)
  const yes = await handleLink(y.d, 'claim', 'saint-imperial', { ...good, licensed: true }, '1.2.3.4', '')
  assert.deepEqual([y.s.pending[0].asked, y.s.pending[0].licensed, y.s.pending[0].team_id, y.s.pending[0].invited_by, y.s.pending[0].link_id, y.s.pending[0].invite_id, y.s.pending[0].proven], [true, true, 'T1', 'N1', 'L1', null, false])
  assert.deepEqual([y.s.created[0].role, y.s.put, y.s.rpc], [undefined, ['U1:saint-imperial'], ['licensed_joined:U1']])
  const order: string[] = []
  const n = fake(on)
  const { savePhone, markConfirmPending, sendConfirm } = n.d, rpc = n.d.licensed.rpc
  n.d.sendConfirm = async (i, e) => { order.push('email'); return await sendConfirm(i, e) }
  n.d.savePhone = async (i, p) => { order.push('phone'); await savePhone(i, p) }
  n.d.markConfirmPending = async i => { order.push('unconfirmed'); await markConfirmPending(i) }
  n.d.licensed.rpc = async (f, a) => { order.push(f); return await rpc(f, a) }
  const no = await handleLink(n.d, 'claim', 'saint-imperial', { ...good, licensed: false }, '1.2.3.4', '')
  assert.deepEqual(no, yes, 'the same answer either way')
  assert.deepEqual([n.s.pending[0].licensed, n.s.pending[0].role, n.s.created[0].role, n.s.created[0].app_metadata, n.s.put], [false, 'agent', 'recruit', { role: 'recruit' }, []])
  assert.deepEqual(order, ['phone', 'unconfirmed', 'licensed_place', 'email'], 'P1300: the email goes last, when their page is there, so it can say so')
  const down = fake(on); down.d.markConfirmPending = async () => { throw new Error('down') }
  await handleLink(down.d, 'claim', 'saint-imperial', { ...good, licensed: false }, '1.2.3.4', ''); assert.deepEqual([down.s.confirms, down.s.rpc], [[], ['licensed_place:U1']], 'trouble with the mark: no email, and they still get their page')
})
test('P1278 claim: an old page joins nobody until they answer; off is like before; a changed page is refused', async () => {
  const old = fake(on)
  assert.equal((await handleLink(old.d, 'claim', 'saint-imperial', good, '1.2.3.4', ''))?.status, 200)
  assert.deepEqual([old.s.pending[0].asked, old.s.pending[0].licensed, old.s.created[0].role, old.s.put, old.s.rpc], [true, null, 'recruit', [], []])
  const off = fake()
  await handleLink(off.d, 'claim', 'saint-imperial', { ...good, licensed: true }, '1.2.3.4', '')
  assert.deepEqual([off.s.pending[0].asked, off.s.pending[0].licensed, off.s.pending[0].team_id, off.s.put, off.s.rpc], [false, null, null, ['U1:saint-imperial'], []])
  for (const change of [{ role: 'agent', licensed: false }, { licensed: 'no' }]) {
    const f = fake(on)
    assert.equal((await handleLink(f.d, 'claim', 'saint-imperial', { ...good, ...change }, '1.2.3.4', ''))?.status, 400)
    assert.equal(f.s.created.length, 0)
  }
  const unread = fake({ async asks() { return null } })
  assert.equal((await handleLink(unread.d, 'claim', 'saint-imperial', { ...good, licensed: false }, '1.2.3.4', ''))?.status, 500)
  assert.equal(unread.s.created.length, 0)
  assert.equal((await handleLink(unread.d, 'claim', 'saint-imperial', good, '1.2.3.4', ''))?.status, 200)
  assert.equal('asked' in unread.s.pending[0], false)
})
test('P1278 claim: nothing after the account is made can fail the sign-up', async () => {
  const f = fake(on)
  f.d.licensed.rpc = async () => { throw new Error('down') }
  assert.deepEqual((await handleLink(f.d, 'claim', 'saint-imperial', { ...good, licensed: false }, '1.2.3.4', ''))?.body, { success: true })
})
test('P1278 claim_oauth: an account with no portal yet answers first, then joins or gets the recruit portal', async () => {
  const recruit = { async profile() { return { role: 'recruit', signup_source: 'invite', deleted_at: null, full_name: 'Gina Google', phone: null } } }
  const a = fake({ ...on, ...recruit })
  assert.deepEqual((await handleLink(a.d, 'claim_oauth', 'saint-imperial', {}, '1.2.3.4', 'old'))?.body, { ok: true, ask: true, need_name: false, need_phone: true, need_terms: true })
  assert.deepEqual([a.s.rpc, a.s.put], [[], []])
  assert.deepEqual((await handleLink(a.d, 'claim_oauth', 'saint-imperial', { licensed: true, phone: '2145550199', terms: '2026-10-30' }, '1.2.3.4', 'old'))?.body, { ok: true, role: 'agent' })
  assert.deepEqual([a.s.rpc, a.s.put], [['licensed_claim:O1:true', 'licensed_joined:O1'], ['O1:saint-imperial']])
  const b = fake({ ...on, ...recruit })
  assert.deepEqual((await handleLink(b.d, 'claim_oauth', 'saint-imperial', { licensed: false, phone: '2145550199', terms: '2026-10-30' }, '1.2.3.4', 'fresh'))?.body, { ok: true, role: 'recruit', at: 'placed' })
  assert.deepEqual(b.s.put, [])
})
test('P1278 claim_oauth: a new account that is an agent already never joins with "Not yet"', async () => {
  const f = fake(on)
  assert.equal((await handleLink(f.d, 'claim_oauth', 'saint-imperial', { licensed: false }, '1.2.3.4', 'fresh'))?.body.error, LICENSED.agent)
  assert.deepEqual([f.s.put, f.s.taken], [[], []])
  assert.equal((await handleLink(f.d, 'claim_oauth', 'saint-imperial', { licensed: false }, '1.2.3.4', 'old'))?.body.code, 'existing')
  assert.equal((await handleLink(f.d, 'claim_oauth', 'saint-imperial', { licensed: true }, '1.2.3.4', 'fresh'))?.body.ok, true)
  assert.deepEqual(f.s.rpc, ['licensed_set:G1:true', 'licensed_joined:G1'])
})
