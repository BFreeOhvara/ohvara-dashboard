/**
 * Node unit tests for the self-signup lock on invites. Database and senders are faked.
 * Run: node --test supabase/functions/send-agent-invite/logic.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle, smsBody, type Caller, type Deps } from './logic.ts'
import { LOCKED_MESSAGE, isLockedSelfSignup } from '../_shared/portalAccess.ts'

function fake(caller: Caller, locked: boolean) {
  const touched: string[] = []
  const note = (name: string) => { touched.push(name) }
  const d: Deps = {
    env: { resendKey: 'k', fromEmail: 'from@example.com' },
    async caller() { return caller },
    async lockedSelfSignup() { return locked },
    async smsLive() { return false },
    async countSent() { note('countSent'); return 0 },
    async emailHasAccount() { note('emailHasAccount'); return false },
    async expireLive() { note('expireLive') },
    async insertInvite() { note('insertInvite'); return 'inv' },
    async deleteInvite() { note('deleteInvite') },
    async teamLedBy() { return null },
    fetch: (async () => { note('fetch'); return new Response('{}') }) as typeof fetch,
    randomBytes: n => new Uint8Array(n),
    now: () => new Date('2026-10-30T18:00:00Z'),
    log: () => {},
  }
  return { d, touched }
}

const agent: Caller = { id: 'a', role: 'agent', is_active: true, full_name: 'Pat Rivers' }
const send = { action: 'send', channel: 'email', to: 'friend@example.com' }

test('a locked self-signup agent is refused before anything is checked, created or sent', async () => {
  const { d, touched } = fake(agent, true)
  assert.deepEqual(await handle(d, 'jwt', send), { status: 403, body: { error: LOCKED_MESSAGE } })
  assert.deepEqual(touched, [])
  assert.equal(LOCKED_MESSAGE, 'Choose a plan to unlock your portal before inviting people.')
})

test('a locked agent can still read the channel status, so the form can show the message', async () => {
  const { d, touched } = fake(agent, true)
  const r = await handle(d, 'jwt', { action: 'status' })
  assert.equal(r.status, 200)
  assert.deepEqual(touched, [])
})

test('an agent who is not locked sends exactly as before', async () => {
  const { d, touched } = fake(agent, false)
  assert.deepEqual(await handle(d, 'jwt', send), { status: 200, body: { ok: true } })
  assert.ok(touched.includes('insertInvite'))
  assert.ok(touched.includes('fetch'))
})

test('admin sends exactly as before', async () => {
  const { d, touched } = fake({ ...agent, role: 'admin' }, false)
  assert.deepEqual(await handle(d, 'jwt', { ...send, role: 'fulfillment' }), { status: 200, body: { ok: true } })
  assert.ok(touched.includes('insertInvite'))
})

// ── The same checks with the real guard (_shared/portalAccess.ts) in front of a fake database ──

// A service-role client that answers for one profile and one agent_portal_access result.
function guardDb(profile: unknown, access: unknown, rpcError: { code: string } | null = null) {
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: profile, error: null }) }
  return {
    from: () => chain,
    rpc: async () => ({ data: rpcError ? null : access, error: rpcError }),
  }
}

function wired(caller: Caller, profile: unknown, access: unknown, rpcError: { code: string } | null = null) {
  const f = fake(caller, false)
  const db = guardDb(profile, access, rpcError)
  f.d.lockedSelfSignup = id => isLockedSelfSignup(db, id)
  return f
}

test('real guard: a locked self-signup caller is refused on email and on text, before any write or send', async () => {
  for (const body of [send, { action: 'send', channel: 'sms', to: '5125550123' }]) {
    const { d, touched } = wired(agent, { role: 'agent', signup_source: 'self' }, { unlocked: false })
    assert.deepEqual(await handle(d, 'jwt', body), { status: 403, body: { error: LOCKED_MESSAGE } })
    assert.deepEqual(touched, [], 'no count, lookup, insert, delete or fetch happened')
  }
})

test('real guard: a self-signup caller whose access cannot be read is refused before any write', async () => {
  const { d, touched } = wired(agent, { role: 'agent', signup_source: 'self' }, null, { code: 'PGRST202' })
  assert.deepEqual(await handle(d, 'jwt', send), { status: 403, body: { error: LOCKED_MESSAGE } })
  assert.deepEqual(touched, [])
})

test('real guard: an unlocked self-signup agent sends the invite', async () => {
  const { d, touched } = wired(agent, { role: 'agent', signup_source: 'self' }, { unlocked: true })
  assert.deepEqual(await handle(d, 'jwt', send), { status: 200, body: { ok: true } })
  assert.ok(touched.includes('insertInvite'))
  assert.ok(touched.includes('fetch'))
})

test('real guard: an invited agent sends the invite, even though their access would read as not unlocked', async () => {
  for (const signup_source of ['invite', null]) {
    const { d, touched } = wired(agent, { role: 'agent', signup_source }, { unlocked: false })
    assert.deepEqual(await handle(d, 'jwt', send), { status: 200, body: { ok: true } })
    assert.ok(touched.includes('insertInvite'))
  }
})

test('real guard: an admin sends the invite', async () => {
  const admin = { ...agent, role: 'admin' }
  const { d, touched } = wired(admin, { role: 'admin', signup_source: 'self' }, { unlocked: false })
  assert.deepEqual(await handle(d, 'jwt', { ...send, role: 'fulfillment' }), { status: 200, body: { ok: true } })
  assert.ok(touched.includes('insertInvite'))
})

// ── P1004: only the owner invites an admin ──
const owner: Caller = { id: 'o', role: 'admin', is_active: true, full_name: 'Brayden Freeman', is_owner: true }
const admin2: Caller = { id: 'j', role: 'admin', is_active: true, full_name: 'Jordan Lee', is_owner: false }

test('the owner sends an admin invite; the row and the email say admin', async () => {
  const { d, touched } = fake(owner, false)
  let row: { role?: string } = {}
  let mail = ''
  d.insertInvite = async r => { row = r; return 'inv' }
  d.fetch = (async (_u: unknown, init?: RequestInit) => { mail = String(init?.body ?? ''); return new Response('{}') }) as typeof fetch
  assert.deepEqual(await handle(d, 'jwt', { ...send, role: 'admin' }), { status: 200, body: { ok: true } })
  assert.equal(row.role, 'admin')
  assert.match(mail, /invited you to join Ohvara as an admin/)
  assert.ok(!touched.includes('deleteInvite'))
})

test('another admin is refused an admin invite before anything is checked, made or sent', async () => {
  const { d, touched } = fake(admin2, false)
  assert.deepEqual(await handle(d, 'jwt', { ...send, role: 'admin' }), { status: 403, body: { error: 'Only the owner can invite an admin.' } })
  assert.deepEqual(touched, [])
})

test('an agent asking for an admin invite is refused', async () => {
  const { d, touched } = fake({ ...agent, is_owner: true }, false)
  assert.equal((await handle(d, 'jwt', { ...send, role: 'admin' })).status, 403)
  assert.deepEqual(touched, [])
})

test('a non-owner admin still invites Agents and Fulfillment', async () => {
  for (const role of ['agent', 'fulfillment']) {
    const { d } = fake(admin2, false)
    let made = ''
    d.insertInvite = async r => { made = r.role; return 'inv' }
    assert.equal((await handle(d, 'jwt', { ...send, role })).status, 200)
    assert.equal(made, role)
  }
})

// P1120: a Team Leader's invite carries their team; anyone else asking for a team invite is refused.
test('a Team Leader invite carries the team and says team prices', async () => {
  const { d } = fake(agent, false)
  let row: Record<string, unknown> = {}
  let mail = ''
  d.teamLedBy = async () => 'team-1'
  d.insertInvite = async r => { row = r; return 'inv' }
  d.fetch = (async (_u: string, init: RequestInit) => { mail = String(init.body); return new Response('{}') }) as typeof fetch
  assert.equal((await handle(d, 'jwt', { ...send, team: true })).status, 200)
  assert.equal(row.team_id, 'team-1')
  assert.equal(row.invited_email, 'friend@example.com')
  assert.ok(mail.includes('on their team (team prices)'))
})

// P1300: a team that takes people who aren't licensed yet. The email fits both, and a text keeps the words it's registered with.
test('P1300: a team that takes people getting licensed: the email never says "as an agent"', async () => {
  const mailOf = async (openTo?: () => Promise<boolean>) => {
    const { d } = fake(agent, false); let mail = ''
    d.teamLedBy = async () => 'team-1'; d.insertInvite = async () => 'inv'; d.openTo = openTo
    d.fetch = (async (_u: string, init: RequestInit) => { mail = String(init.body); return new Response('{}') }) as typeof fetch
    assert.equal((await handle(d, 'jwt', { ...send, team: true })).status, 200); return mail
  }
  const both = await mailOf(async () => true)
  assert.ok(both.includes('invited you to join their team on Ohvara. Licensed or not yet, you get a page that shows what’s next, one step at a time.')); assert.ok(!both.includes('as an agent') && !both.includes('team prices'))
  for (const no of [undefined, async () => false, async () => { throw new Error('down') }]) assert.ok((await mailOf(no)).includes('as an agent on their team (team prices)'))
  assert.match(smsBody('Nora', 'x/j/1', 'agent', true), /as an agent on their team \(team prices\)/)
})

test('a team invite from someone who leads no team is refused before anything is made', async () => {
  const { d, touched } = fake(agent, false)
  assert.deepEqual(await handle(d, 'jwt', { ...send, team: true }), { status: 403, body: { error: 'Only a Team Leader can invite to a team.' } })
  assert.ok(!touched.includes('insertInvite'))
})

test('a plain agent invite carries no team', async () => {
  const { d } = fake(agent, false)
  let row: Record<string, unknown> = {}
  d.teamLedBy = async () => 'team-1'
  d.insertInvite = async r => { row = r; return 'inv' }
  assert.equal((await handle(d, 'jwt', send)).status, 200)
  assert.ok(!('team_id' in row))
})

// P1285: an admin invites onto our own team, for its owner.
function adminFake(led: { team?: string | null; owner?: { id: string; full_name: string | null } | null } = {}) {
  const { d, touched } = fake(admin2, false)
  const seen = { row: {} as Record<string, unknown>, mail: '', counted: [] as string[], ended: [] as string[] }
  d.teamRunBy = async id => (id === admin2.id ? (led.team === undefined ? 'ours' : led.team) : null)
  d.teamLeader = async id => (id === 'ours' ? (led.owner === undefined ? { id: 'omar', full_name: 'Omar Leader' } : led.owner) : null)
  d.countSent = async by => { seen.counted.push(by); return 0 }
  d.expireLive = async by => { seen.ended.push(by) }
  d.insertInvite = async r => { seen.row = r; return 'inv' }
  d.fetch = (async (_u: string, init: RequestInit) => { seen.mail = String(init.body); return new Response('{}') }) as typeof fetch
  return { d, touched, seen }
}

test('P1285: an admin’s team invite goes out from the team’s owner, and keeps who pressed Send', async () => {
  const { d, seen } = adminFake()
  assert.deepEqual(await handle(d, 'jwt', { action: 'status', team: true }), { status: 200, body: { email: true, sms: false, team: true } })
  assert.deepEqual(await handle(d, 'jwt', { ...send, team: true }), { status: 200, body: { ok: true } })
  assert.equal(seen.row.created_by, 'omar')
  assert.equal(seen.row.sent_by, admin2.id)
  assert.equal(seen.row.team_id, 'ours')
  assert.equal(seen.row.role, 'agent')
  assert.ok(seen.mail.includes('Omar invited you to join Ohvara as an agent on their team (team prices)'))
  assert.ok(!seen.mail.includes('Jordan'))
  // the owner's daily limit and one-live-link rule, the same as when they send it
  assert.deepEqual(seen.counted, ['omar', 'omar'])
  assert.deepEqual(seen.ended, ['omar'])
})

test('P1285: an admin with no team of ours, or a team nobody leads, sends nothing', async () => {
  const none = adminFake({ team: null })
  assert.deepEqual(await handle(none.d, 'jwt', { ...send, team: true }), { status: 403, body: { error: 'Only a Team Leader can invite to a team.' } })
  assert.deepEqual(none.seen.row, {})
  const headless = adminFake({ owner: null })
  assert.deepEqual(await handle(headless.d, 'jwt', { ...send, team: true }), { status: 409, body: { error: 'That team has no Team Leader right now.' } })
  assert.deepEqual(headless.seen.row, {})
})

test('P1285: an admin’s plain invite, and a leader’s, stay their own and never carry sent_by', async () => {
  const plain = adminFake()
  assert.equal((await handle(plain.d, 'jwt', send)).status, 200)
  assert.equal(plain.seen.row.created_by, admin2.id)
  assert.ok(!('team_id' in plain.seen.row) && !('sent_by' in plain.seen.row))
  // Fulfillment isn't a team invite, whatever the request says
  assert.equal((await handle(plain.d, 'jwt', { ...send, role: 'fulfillment', team: true })).status, 403)
  const { d } = fake(agent, false)
  let row: Record<string, unknown> = {}
  d.teamLedBy = async () => 'team-1'
  d.teamRunBy = async () => 'ours'
  d.insertInvite = async r => { row = r; return 'inv' }
  assert.equal((await handle(d, 'jwt', { ...send, team: true })).status, 200)
  assert.equal(row.team_id, 'team-1')
  assert.equal(row.created_by, agent.id)
  assert.ok(!('sent_by' in row))
})

// P1164: answering a Saint Imperial page application.
const APP_ID = '11111111-2222-3333-4444-555555555555'
function appFake(caller: Caller, opts: { status?: string; hasAccount?: boolean; led?: string | null; sendOk?: boolean } = {}) {
  const { d } = fake(caller, false)
  const log: unknown[] = []
  let status = opts.status ?? 'pending'
  Object.assign(d, {
    async emailHasAccount() { return !!opts.hasAccount },
    async teamLedBy() { return opts.led ?? null },
    async application(id: string) { return id === APP_ID ? { id, team_id: 'si', first_name: 'Jane', last_name: 'Doe', email: 'jane@example.com', phone: '+14695550134', status } : null },
    async decideApplication(_id: string, s: string) { if (status !== 'pending') return false; status = s; log.push(['decide', s]); return true },
    async settleApplication(_id: string, inv: string | null) { if (!inv) status = 'pending'; log.push(['settle', inv]) },
    async teamLeader() { return { id: 'omar', full_name: 'Omar Leader' } },
    async insertInvite(row: unknown) { log.push(['insert', row]); return 'inv1' },
    async deleteInvite(id: string) { log.push(['delete', id]) },
    fetch: (async () => new Response('{}', { status: opts.sendOk === false ? 500 : 200 })) as typeof fetch,
  })
  return { d, log, get status() { return status } }
}
const ask = (approve: boolean) => ({ action: 'application', id: APP_ID, approve })

test('application: an admin approves → team invite from the Team Leader with name and phone filled in', async () => {
  const f = appFake({ ...agent, role: 'admin' })
  assert.deepEqual(await handle(f.d, 'jwt', ask(true)), { status: 200, body: { ok: true } })
  const ins = f.log.find(x => (x as unknown[])[0] === 'insert') as [string, Record<string, unknown>]
  assert.equal(ins[1].created_by, 'omar')
  assert.equal(ins[1].team_id, 'si')
  assert.equal(ins[1].invited_email, 'jane@example.com')
  assert.deepEqual(ins[1].prefill, { first: 'Jane', last: 'Doe', phone: '+14695550134' })
  assert.equal(ins[1].sent_by, agent.id) // P1285: the admin who said yes
  assert.equal(f.status, 'invited')
  assert.deepEqual(f.log.at(-1), ['settle', 'inv1'])
})

test('application: P1210 a Team Leader of that team can invite (from himself); nobody else', async () => {
  const f = appFake(agent, { led: 'si' })
  assert.deepEqual(await handle(f.d, 'jwt', ask(true)), { status: 200, body: { ok: true } })
  const ins = f.log.find(x => (x as unknown[])[0] === 'insert') as [string, Record<string, unknown>]
  assert.equal(ins[1].created_by, agent.id)
  assert.equal(ins[1].team_id, 'si')
  assert.ok(!('sent_by' in ins[1]))
  assert.equal(f.status, 'invited')
  assert.equal((await handle(appFake(agent, { led: 'other' }).d, 'jwt', ask(true))).status, 403)
  assert.equal((await handle(appFake(agent).d, 'jwt', ask(true))).status, 403)
})

test('application: already decided, or they already have an account → nothing sent', async () => {
  const a = appFake({ ...agent, role: 'admin' }, { status: 'invited' })
  assert.equal((await handle(a.d, 'jwt', ask(true))).status, 409)
  const b = appFake({ ...agent, role: 'admin' }, { hasAccount: true })
  assert.equal((await handle(b.d, 'jwt', ask(true))).status, 409)
  assert.equal(b.status, 'pending')
  assert.equal(b.log.length, 0)
})

test('application: the email fails → invite deleted, application back to pending', async () => {
  const f = appFake({ ...agent, role: 'admin' }, { sendOk: false })
  assert.equal((await handle(f.d, 'jwt', ask(true))).status, 502)
  assert.ok(f.log.some(x => (x as unknown[])[0] === 'delete'))
  assert.equal(f.status, 'pending')
})
