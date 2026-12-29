/**
 * Node unit tests for public sign-up. Database, auth and mail are all faked.
 * Run: node --test supabase/functions/self-signup/core.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle, EMAIL_LIMIT, IP_LIMIT, MIN_OK_MS, MSG, TERMS_VERSION, type Account, type Deps, type NewUser, type PendingSignup } from './core.ts'

const NOW = new Date('2026-10-30T18:00:00Z')
const IP = '203.0.113.9'

const good = {
  action: 'signup', full_name: ' Pat Rivers ', email: ' Pat@Example.com ', password: 'hunter2hunter', agree_terms: true,
}

function fake(over: Partial<Deps> = {}, state: { accounts?: Record<string, Account> } = {}) {
  const attempts: { ip_hash: string; email_hash: string }[] = []
  const pending = new Map<string, PendingSignup>()
  const created: NewUser[] = []
  const sent: string[] = []
  const marked: string[] = []
  const phones: string[] = []
  const slept: number[] = []
  const locked = new Set<string>()
  const d: Deps = {
    testEmails: '',
    async signupOpen() { return true },
    async askLicensed() { return false },
    async hash(v) { return `h(${v})` },
    async countAttempts(col, hash) { return attempts.filter(a => a[col] === hash).length },
    async recordAttempt(ip_hash, email_hash) { attempts.push({ ip_hash, email_hash }) },
    async findAccount(email) { return state.accounts?.[email] ?? null },
    async isLocked(id) { return locked.has(id) },
    async savePending(row) { pending.set(row.email, row) },
    async clearPending(email) { pending.delete(email) },
    async createUser(user) { created.push(user); return { id: 'new-user', error: null } },
    async markConfirmPending(id) { marked.push(id) },
    async savePhone(id, phone) { phones.push(`${id}:${phone}`) },
    async sendConfirm(id, email) { sent.push(`${id}:${email}`); return true },
    now: () => NOW,
    async sleep(ms) { slept.push(ms) },
    log: () => {},
    ...over,
  }
  return { d, attempts, pending, created, sent, marked, slept, locked, phones }
}

test('status answers { open, bot_check, ask_licensed } and nothing else', async () => {
  const open = await handle(fake().d, IP, { action: 'status' })
  assert.deepEqual(open, { status: 200, body: { open: true, bot_check: false, ask_licensed: false } })
  const shut = await handle(fake({ async signupOpen() { return false } }).d, IP, { action: 'status' })
  assert.deepEqual(shut.body, { open: false, bot_check: false, ask_licensed: false })
  const broken = await handle(fake({ async signupOpen() { throw new Error('x') } }).d, IP, { action: 'status' })
  assert.deepEqual(broken.body, { open: false, bot_check: false, ask_licensed: false })
  // P1124: bot_check is on exactly when the Turnstile check is wired (TURNSTILE_SECRET set).
  const checked = await handle(fake({ async verifyCaptcha() { return true } }).d, IP, { action: 'status' })
  assert.deepEqual(checked.body, { open: true, bot_check: true, ask_licensed: false })
  // P1278: the page asks when the switch is on. Trouble reading it never stops sign-up.
  const asked = await handle(fake({ async askLicensed() { return true } }).d, IP, { action: 'status' })
  assert.deepEqual(asked.body, { open: true, bot_check: false, ask_licensed: true })
  const unread = await handle(fake({ async askLicensed() { throw new Error('x') } }).d, IP, { action: 'status' })
  assert.deepEqual(unread.body, { open: true, bot_check: false, ask_licensed: false })
})

test('P1124: one IPv6 /64 is one bucket for the per-IP limit', async () => {
  const f = fake()
  const seen: string[] = []
  const hash = f.d.hash
  f.d.hash = async (v: string) => { seen.push(v); return hash(v) }
  await handle(f.d, '2001:db8:abcd:12:1111:2222:3333:4444', { ...good, email: 'a@example.com' })
  await handle(f.d, '2001:0db8:abcd:0012::9', { ...good, email: 'b@example.com' })
  assert.equal(seen.filter(v => v.includes('::/64'))[0], '2001:db8:abcd:12::/64')
  assert.equal(new Set(seen.filter(v => v.includes('::/64'))).size, 1)
})

test('closed means refused, with nothing written', async () => {
  for (const signupOpen of [async () => false, async () => { throw new Error('settings down') }]) {
    const f = fake({ signupOpen })
    const r = await handle(f.d, IP, good)
    assert.equal(r.status, 403)
    assert.equal(r.body.error, MSG.closed)
    assert.equal(f.attempts.length, 0)
    assert.equal(f.created.length, 0)
    assert.equal(f.pending.size, 0)
  }
})

test('the test list opens sign-up for its own emails only', async () => {
  const shut = { async signupOpen() { return false }, testEmails: ' brayden@example.com , PAT@example.com,,' }
  const f = fake(shut)
  assert.equal((await handle(f.d, IP, good)).status, 200)
  assert.equal(f.created.length, 1)
  assert.equal((await handle(fake(shut).d, IP, { ...good, email: 'other@example.com' })).status, 403)
  assert.equal((await handle(fake({ ...shut, testEmails: '' }).d, IP, { ...good, email: '' })).status, 403)
})

test('every field is checked, and agree_terms must be exactly true', async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ full_name: '   ' }, MSG.name],
    [{ full_name: 7 }, MSG.name],
    [{ email: 'nope' }, MSG.email],
    [{ email: 'old@ohvara.internal' }, MSG.email],
    [{ password: 'short1' }, MSG.password],
    [{ password: 'nonumbershere' }, MSG.password],
    [{ password: `1${'a'.repeat(72)}` }, MSG.password],
    [{ password: 12345678 }, MSG.password],
    [{ agree_terms: false }, MSG.terms],
    [{ agree_terms: 'true' }, MSG.terms],
    [{ agree_terms: 1 }, MSG.terms],
    [{ agree_terms: undefined }, MSG.terms],
  ]
  for (const [change, msg] of cases) {
    const f = fake()
    const r = await handle(f.d, IP, { ...good, ...change })
    assert.equal(r.status, 400, JSON.stringify(change))
    assert.equal(r.body.error, msg, JSON.stringify(change))
    assert.equal(f.attempts.length, 0)
    assert.equal(f.created.length, 0)
  }
})

test('a new sign-up: an agent, whatever else the request says, no upline, pending row first', async () => {
  const order: string[] = []
  const f = fake()
  const { savePending, createUser, markConfirmPending, sendConfirm } = f.d
  f.d.savePending = async r => { order.push('pending'); await savePending(r) }
  f.d.createUser = async u => { order.push('create'); return await createUser(u) }
  f.d.markConfirmPending = async i => { order.push('mark'); await markConfirmPending(i) }
  f.d.sendConfirm = async (i, e) => { order.push('send'); return await sendConfirm(i, e) }

  const r = await handle(f.d, IP, {
    ...good, app_metadata: { role: 'admin' }, user_metadata: { role: 'admin' }, source: 'invite', upline_id: 'x',
  })
  assert.deepEqual(r, { status: 200, body: { ok: true } })
  assert.deepEqual(order, ['pending', 'create', 'mark', 'send'])
  assert.deepEqual(f.pending.get('pat@example.com'), {
    email: 'pat@example.com', role: 'agent', source: 'self', terms_version: TERMS_VERSION,
    terms_accepted_at: NOW.toISOString(), created_at: NOW.toISOString(),
    asked: false, licensed: null, team_id: null, invited_by: null, invite_id: null, link_id: null, proven: false,
  })
  assert.deepEqual(f.created, [{
    email: 'pat@example.com', password: good.password, email_confirm: true,
    app_metadata: { role: 'agent' }, user_metadata: { full_name: 'Pat Rivers' },
  }])
  assert.deepEqual(f.marked, ['new-user'])
  assert.deepEqual(f.sent, ['new-user:pat@example.com'])
})

test('rate limits: 5 per IP and 3 per email in the hour, 429 with nothing created', async () => {
  const byIp = fake()
  for (let i = 0; i < IP_LIMIT; i++) {
    assert.equal((await handle(byIp.d, IP, { ...good, email: `a${i}@example.com` })).status, 200)
  }
  const r = await handle(byIp.d, IP, { ...good, email: 'six@example.com' })
  assert.equal(r.status, 429)
  assert.equal(r.body.error, MSG.tooMany)
  assert.equal(byIp.created.length, IP_LIMIT)
  assert.equal(byIp.attempts.length, IP_LIMIT)

  const byEmail = fake()
  for (let i = 0; i < EMAIL_LIMIT; i++) {
    assert.equal((await handle(byEmail.d, `10.0.0.${i}`, good)).status, 200)
  }
  assert.equal((await handle(byEmail.d, '10.0.0.99', good)).status, 429)
  assert.equal(byEmail.attempts.length, EMAIL_LIMIT)
})

test('rate limit holds against a burst: the count after writing refuses the extras', async () => {
  const f = fake()
  // Every request saw an empty count first, and the rows have since piled up.
  let reads = 0
  f.d.countAttempts = async col => { reads++; return reads <= 2 ? 0 : (col === 'ip_hash' ? IP_LIMIT + 1 : 1) }
  assert.equal((await handle(f.d, IP, good)).status, 429)
  assert.equal(f.created.length, 0)
})

test('only hashes reach the attempts table, and no address means refused', async () => {
  const f = fake()
  await handle(f.d, IP, good)
  assert.deepEqual(f.attempts, [{ ip_hash: `h(${IP})`, email_hash: 'h(pat@example.com)' }])
  const none = fake()
  assert.equal((await handle(none.d, null, good)).status, 429)
  assert.equal(none.created.length, 0)
})

test('a limiter or salt failure refuses instead of creating anything', async () => {
  const f = fake({ async hash() { throw new Error('ip_salt_missing') } })
  await assert.rejects(handle(f.d, IP, good))
  assert.equal(f.created.length, 0)
  const g = fake({ async countAttempts() { throw new Error('down') } })
  await assert.rejects(handle(g.d, IP, good))
  assert.equal(g.created.length, 0)
})

test('a duplicate email answers exactly like a new one, and the word exists never appears', async () => {
  const fresh = await handle(fake().d, IP, good)
  const invited: Account = { id: 'a', signup_source: 'invite', email_confirm_pending: false, is_active: true }
  const f = fake({}, { accounts: { 'pat@example.com': invited } })
  const dup = await handle(f.d, IP, good)
  assert.deepEqual(dup, fresh)
  assert.ok(!/exist/i.test(JSON.stringify(dup)))
  assert.equal(f.created.length, 0)
  assert.equal(f.pending.size, 0)
  assert.deepEqual(f.sent, [])
})

test('a race past the lookup: createUser says duplicate, same answer, pending row cleaned up', async () => {
  for (const error of [
    { code: 'email_exists', message: 'x' },
    { message: 'A user with this email address has already been registered' },
  ]) {
    const f = fake({ async createUser() { return { id: null, error } } })
    const r = await handle(f.d, IP, good)
    assert.deepEqual(r, { status: 200, body: { ok: true } })
    assert.equal(f.pending.size, 0)
    assert.deepEqual(f.sent, [])
  }
})

test('every ok takes the same minimum time, so timing gives nothing away', async () => {
  const fresh = fake()
  await handle(fresh.d, IP, good)
  assert.deepEqual(fresh.slept, [MIN_OK_MS])
  const dup = fake({}, { accounts: { 'pat@example.com': { id: 'a', signup_source: null, email_confirm_pending: null, is_active: true } } })
  await handle(dup.d, IP, good)
  assert.deepEqual(dup.slept, [MIN_OK_MS])
})

test('the confirm link is resent only to a pending, unpaid self-signup', async () => {
  const pending: Account = { id: 'a', signup_source: 'self', email_confirm_pending: true, is_active: true }
  const cases: [Partial<Account>, boolean, boolean][] = [
    [{}, true, true],
    [{}, false, false], // paid
    [{ email_confirm_pending: false }, true, false], // already confirmed
    [{ signup_source: 'invite' }, true, false], // text invite
    [{ signup_source: null }, true, false],
    [{ is_active: false }, true, false], // deactivated
  ]
  for (const [change, locked, sends] of cases) {
    const f = fake({}, { accounts: { 'pat@example.com': { ...pending, ...change } } })
    if (locked) f.locked.add('a')
    const r = await handle(f.d, IP, good)
    assert.deepEqual(r, { status: 200, body: { ok: true } })
    assert.deepEqual(f.sent, sends ? ['a:pat@example.com'] : [], JSON.stringify(change))
    assert.equal(f.created.length, 0)
  }
})

test('createUser failing cleans up the pending row and says nothing about why', async () => {
  const refused = fake({ async createUser() { return { id: null, error: { status: 500, code: 'unexpected_failure', message: 'Database error saving new user' } } } })
  const r = await handle(refused.d, IP, good)
  assert.deepEqual(r, { status: 500, body: { error: MSG.failed } })
  assert.equal(refused.pending.size, 0)
  assert.deepEqual(refused.sent, [])

  const threw = fake({ async createUser() { throw new Error('network') } })
  await assert.rejects(handle(threw.d, IP, good))
  assert.equal(threw.pending.size, 0)
})

test('the confirm step is non-fatal: the account stands and the answer is still ok', async () => {
  const noSend = fake({ async sendConfirm() { return false } })
  assert.equal((await handle(noSend.d, IP, good)).status, 200)
  const sendThrows = fake({ async sendConfirm() { throw new Error('resend') } })
  assert.equal((await handle(sendThrows.d, IP, good)).status, 200)
  const markFails = fake({ async markConfirmPending() { throw new Error('db') } })
  assert.equal((await handle(markFails.d, IP, good)).status, 200)
  assert.deepEqual(markFails.sent, [])
  assert.equal(markFails.pending.size, 1) // the trigger consumes it on the real database
})

test('anything else is an unknown action', async () => {
  assert.equal((await handle(fake().d, IP, { action: 'nope' })).status, 400)
  assert.equal((await handle(fake().d, IP, {})).status, 400)
})

test('P999: throwaway email domains are refused before anything is written', async () => {
  for (const email of ['bot@mailinator.com', 'x@sub.yopmail.com', 'a@GuerrillaMail.com']) {
    const f = fake()
    const r = await handle(f.d, IP, { ...good, email })
    assert.equal(r.status, 400)
    assert.equal(r.body.error, MSG.disposable)
    assert.equal(f.attempts.length, 0)
    assert.equal(f.created.length, 0)
  }
})

test('P999: with the bot check on, a missing or failing token is refused; a passing one goes through', async () => {
  const seen: string[] = []
  const verifyCaptcha = async (token: string) => { seen.push(token); return token === 'pass' }
  const none = fake({ verifyCaptcha })
  assert.equal((await handle(none.d, IP, good)).body.error, MSG.captcha)
  assert.equal(none.created.length, 0)
  const bad = fake({ verifyCaptcha })
  assert.equal((await handle(bad.d, IP, { ...good, captcha_token: 'nope' })).body.error, MSG.captcha)
  const broke = fake({ verifyCaptcha: async () => { throw new Error('down') } })
  assert.equal((await handle(broke.d, IP, { ...good, captcha_token: 'pass' })).body.error, MSG.captcha)
  const ok = fake({ verifyCaptcha })
  assert.equal((await handle(ok.d, IP, { ...good, captcha_token: 'pass' })).status, 200)
  assert.equal(ok.created.length, 1)
  assert.deepEqual(seen, ['nope', 'pass'])
})

test('P1162: the cell typed on Create account is saved on the new profile; a bad one is refused', async () => {
  const f = fake()
  const r = await handle(f.d, IP, { ...good, phone: '(214) 555-0199' })
  assert.equal(r.status, 200)
  assert.deepEqual(f.phones, ['new-user:+12145550199'])
  const bad = fake()
  const r2 = await handle(bad.d, IP, { ...good, phone: '123' })
  assert.equal(r2.status, 400)
  assert.equal(r2.body.error, MSG.phone)
  assert.equal(bad.created.length, 0)
  // A page from before P1162 sends no phone: still fine, nothing saved.
  const old = fake()
  assert.equal((await handle(old.d, IP, good)).status, 200)
  assert.deepEqual(old.phones, [])
  // A failed phone save never fails the sign-up.
  const flaky = fake({ async savePhone() { throw new Error('db down') } })
  assert.equal((await handle(flaky.d, IP, { ...good, phone: '+1 214 555 0199' })).status, 200)
})

test('P1278: what they say about their license decides the role, on the server', async () => {
  const askLicensed = async () => true
  const run = async (over: Partial<Deps>, change: Record<string, unknown>) => {
    const f = fake(over)
    const r = await handle(f.d, IP, { ...good, ...change })
    return { status: r.status, body: r.body, row: f.pending.get('pat@example.com'), made: f.created[0] }
  }
  const yes = await run({ askLicensed }, { licensed: true })
  assert.equal(yes.status, 200)
  assert.deepEqual([yes.row?.role, yes.row?.asked, yes.row?.licensed, yes.made.role, yes.made.app_metadata.role], ['agent', true, true, undefined, 'agent'])
  const no = await run({ askLicensed }, { licensed: false })
  assert.deepEqual(no.body, yes.body, 'the same answer either way')
  assert.deepEqual([no.row?.asked, no.row?.licensed, no.made.role, no.made.app_metadata.role], [true, false, 'recruit', 'recruit'])
  // a page from before the question: the account is made, and they answer after they sign in
  const old = await run({ askLicensed }, {})
  assert.deepEqual([old.status, old.row?.asked, old.row?.licensed, old.made.role], [200, true, null, 'recruit'])
  // off: nobody is asked and a yes changes nothing. "Not yet" from a page that was open before is still never an agent
  const off = await run({}, { licensed: true })
  assert.deepEqual([off.row?.asked, off.row?.licensed, off.made.role], [false, null, undefined])
  const offNo = await run({}, { licensed: false })
  assert.deepEqual([offNo.row?.asked, offNo.row?.licensed, offNo.made.role], [true, false, 'recruit'])
  // the switch can't be read: like before the question, but nobody unlicensed slips through as an agent
  const down = { async askLicensed(): Promise<boolean> { throw new Error('down') } }
  const plain = await run(down, {})
  assert.deepEqual([plain.status, 'asked' in plain.row!, plain.made.role], [200, false, undefined])
  assert.equal((await run(down, { licensed: false })).status, 500)
})

test('P1278: a page that was changed to send a role, or an answer that isn’t one, is refused with nothing made', async () => {
  for (const change of [{ role: 'agent', licensed: false }, { role: 'admin' }, { role: null }, { licensed: 'yes' }, { licensed: 1 }]) {
    const f = fake({ async askLicensed() { return true } })
    const r = await handle(f.d, IP, { ...good, ...change })
    assert.equal(r.status, 400, JSON.stringify(change))
    assert.equal(f.created.length + f.pending.size + f.attempts.length, 0)
  }
})
