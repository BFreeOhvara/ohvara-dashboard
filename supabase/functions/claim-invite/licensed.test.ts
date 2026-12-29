/**
 * P1278: "Are you licensed?" for a signed-in account with no portal yet, everything faked. What the answer opens is checked on a real database in
 * supabase/tests/p1278_licensed.sql.
 * Run: node --test supabase/functions/claim-invite/licensed.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerInvite, forNew, handleAccount, MSG, saidIn, settle, type Came, type LicensedDeps, type Person } from './licensed.ts'
import { passwordSession } from '../_shared/signedIn.ts'

const WHO: Person = { role: 'recruit', asked: true, portal: false, full_name: 'Gina Google', phone: '+12145550133', terms: true }
function fake(who: Partial<Person> | null = {}, answers: Record<string, unknown> = {}) {
  const calls: string[] = [], sent: Record<string, unknown>[] = []
  const d: LicensedDeps = {
    async user(jwt) { return jwt === 'in' ? { id: 'U1' } : null },
    async person() { return who && { ...WHO, ...who } },
    async rpc(fn, args) {
      calls.push(fn); sent.push(args)
      const a = answers[fn]
      if (a instanceof Error) throw a
      return a ?? (fn === 'licensed_answer' || fn === 'licensed_claim' ? { ok: true, role: args.p_licensed ? 'agent' : 'recruit' } : fn === 'licensed_place' ? { at: 'placed' } : fn === 'licensed_book' ? { ok: true, book: 'link' } : null)
    },
    async over() { return false }, log(m) { calls.push(`log ${m}`) },
  }
  const came: Came = { team_id: 'T1', by: 'N1', invite_id: 'I1', link_id: null, session: 'S1', async join() { calls.push('join') } }
  return { d, came, calls, sent }
}

test('only true and false are answers. Nothing sent = the page didn’t ask', () => {
  assert.deepEqual([true, false, null, undefined, 'true', 0, {}].map(saidIn), [true, false, null, null, undefined, undefined, undefined])
})

test('the form: who is made an agent, and what the server keeps', () => {
  const from = { team_id: 'T1', by: 'N1', invite_id: 'I1', link_id: null }, none = { asked: false, licensed: null, team_id: null, invited_by: null, invite_id: null, link_id: null, proven: false }
  const all = { asked: true, team_id: 'T1', invited_by: 'N1', invite_id: 'I1', link_id: null, proven: false }
  assert.deepEqual(forNew(true, true, from), { ask: true, recruit: false, row: { ...all, licensed: true } })
  assert.deepEqual(forNew(true, false, from), { ask: true, recruit: true, row: { ...all, licensed: false } })
  assert.deepEqual(forNew(true, null, from), { ask: true, recruit: true, row: { ...all, licensed: null } })
  assert.deepEqual(forNew(true, false, from, true), { ask: true, recruit: true, row: { ...all, licensed: false, proven: true } }, 'an invite that was emailed to that address: the inbox is theirs')
  assert.deepEqual(forNew(false, true, from, true)?.row, none)
  assert.deepEqual(forNew(false, true, from), { ask: false, recruit: false, row: none })
  assert.deepEqual(forNew(false, null, from), { ask: false, recruit: false, row: none })
  assert.equal(forNew(false, false, from)?.recruit, true, '"Not yet" is never an agent, also just after the question is switched off')
  assert.equal(forNew(null, false, from), null, 'nor when we can’t read the switch')
  assert.deepEqual(forNew(null, null, from), { ask: false, recruit: false, row: {} })
})

test('an invite, signed in: asked first, and nothing changes until everything is there', async () => {
  const a = fake()
  assert.deepEqual((await answerInvite(a.d, 'U1', a.came, {})).body, { ok: true, ask: true, need_name: false, need_phone: false, need_terms: false })
  const b = fake({ full_name: 'New user', phone: null, terms: false })
  assert.deepEqual((await answerInvite(b.d, 'U1', b.came, { licensed: false })).body, { ok: true, need_name: true, need_phone: true, need_terms: true })
  assert.deepEqual((await answerInvite(b.d, 'U1', b.came, { licensed: false, full_name: 'Gina Google', terms: '2026-10-30' })).body, { ok: true, need_name: false, need_phone: true, need_terms: false })
  assert.equal((await answerInvite(a.d, 'U1', a.came, { licensed: 'yes' })).status, 400)
  assert.deepEqual([a.calls, b.calls], [[], []])
})
test('a yes: the invite, the answer, then the team. "Not yet": the answer, then the recruit portal, and never the team', async () => {
  const y = fake()
  assert.deepEqual((await answerInvite(y.d, 'U1', y.came, { licensed: true, terms: '2026-10-30' })).body, { ok: true, role: 'agent' })
  assert.deepEqual(y.calls, ['licensed_claim', 'join', 'licensed_joined'])
  assert.deepEqual(y.sent[0], { p_user: 'U1', p_licensed: true, p_team: 'T1', p_by: 'N1', p_invite: 'I1', p_link: null, p_name: null, p_phone: null, p_terms: '2026-10-30', p_session: 'S1' })
  const n = fake()
  assert.deepEqual((await answerInvite(n.d, 'U1', n.came, { licensed: false })).body, { ok: true, role: 'recruit', at: 'placed' })
  assert.deepEqual(n.calls, ['licensed_claim', 'licensed_place'])
})
test('the phone a text went to is theirs: it isn’t asked, and what they type doesn’t replace it', async () => {
  const f = fake({ phone: null })
  const r = await answerInvite(f.d, 'U1', { ...f.came, phone: '+12145550122' }, { licensed: false, phone: '9725550100' })
  assert.equal(r.body.role, 'recruit')
  assert.equal(f.sent[0].p_phone, '+12145550122')
})
test('who can’t: someone with a portal, an account that was never asked, an agent, somebody signed out', async () => {
  for (const [who, code] of [[{ portal: true }, 'portal'], [{ asked: false }, undefined], [{ role: 'agent' }, undefined]] as const) {
    const f = fake(who)
    const r = await answerInvite(f.d, 'U1', f.came, { licensed: true })
    assert.deepEqual([r.status, r.body.code, f.calls], [400, code, []])
  }
  const gone = fake(null)
  assert.equal((await answerInvite(gone.d, 'U1', gone.came, { licensed: true })).status, 401)
})
test('someone else used it first, or something is missing: the database says so, and nothing else runs', async () => {
  const t = fake({}, { licensed_claim: new Error('This invite link is invalid, expired, or already used.') })
  await assert.rejects(answerInvite(t.d, 'U1', t.came, { licensed: true }), /already used/)
  assert.deepEqual(t.calls, ['licensed_claim'])
  // they're an agent by then: they aren't told something failed
  const j = fake()
  assert.equal((await answerInvite(j.d, 'U1', { ...j.came, async join() { throw new Error('team') } }, { licensed: true })).body.role, 'agent')
  assert.deepEqual(j.calls, ['licensed_claim', 'log join: team'])
})
test('which sign-in it is: only one made with the password counts', () => {
  const jwt = (p: unknown) => `h.${Buffer.from(JSON.stringify(p)).toString('base64url')}.s`, how = (...m: string[]) => m.map(method => ({ method, timestamp: 1 }))
  assert.equal(passwordSession(jwt({ session_id: 'S1', amr: how('password'), name: 'José ✓' }), true), 'S1')
  assert.equal(passwordSession(jwt({ session_id: 'S1', amr: ['password', 'totp'] }), true), 'S1')
  for (const here of [undefined, null, false, 'true', 1]) assert.equal(passwordSession(jwt({ session_id: 'S1', amr: how('password') }), here), null)   // that password wasn't typed in this browser
  for (const p of [{ session_id: 'S1', amr: how('oauth') }, { session_id: 'S1', amr: how('oauth', 'password') }, { session_id: 'S1', amr: how('otp') }, { session_id: 'S1' }, { amr: how('password') }]) assert.equal(passwordSession(jwt(p), true), null)
  for (const t of ['', 'x', 'a.b.c', 'sb_publishable_x']) assert.equal(passwordSession(t, true), null)
})

test('without an invite: the answer, and the team they came from', async () => {
  const y = fake()
  assert.deepEqual((await handleAccount(y.d, 'answer', { licensed: true, full_name: ' Gina  Google ', phone: '214', terms: 'x'.repeat(40) }, 'in')).body, { ok: true, role: 'agent' })
  assert.deepEqual(y.calls, ['licensed_answer', 'licensed_join'])
  assert.deepEqual([y.sent[0].p_how, String(y.sent[0].p_terms).length], ['page', 20])
  const n = fake()
  assert.deepEqual((await handleAccount(n.d, 'answer', { licensed: false }, 'in')).body, { ok: true, role: 'recruit', at: 'placed' })
  const twice = fake({}, { licensed_answer: { ok: true, role: 'agent', already: true } })
  await handleAccount(twice.d, 'answer', { licensed: true }, 'in')
  assert.deepEqual(twice.calls, ['licensed_answer'], 'tapped twice: joined once')
})
test('signed out, no answer, too many tries, and the call', async () => {
  const f = fake()
  assert.equal((await handleAccount(f.d, 'answer', { licensed: true }, '')).status, 401)
  assert.equal((await handleAccount(f.d, 'answer', {}, 'in')).body.code, 'licensed')
  assert.equal((await handleAccount({ ...f.d, async over() { return true } }, 'answer', { licensed: true }, 'in')).status, 429)
  assert.deepEqual(f.calls, [])
  assert.deepEqual((await handleAccount(f.d, 'book', { state: 'TX', last: ' Rivers ' }, 'in')).body, { ok: true, book: 'link' })
  assert.deepEqual(f.sent[0], { p_user: 'U1', p_state: 'TX', p_last: 'Rivers' })
})
test('a role sent along is refused on both, and nothing happens', async () => {
  const a = fake()
  assert.deepEqual(await answerInvite(a.d, 'U1', a.came, { licensed: true, role: 'agent' }), { status: 400, body: { error: MSG.field } })
  assert.deepEqual(await handleAccount(a.d, 'answer', { licensed: false, role: 'agent' }, 'in'), { status: 400, body: { error: MSG.field } })
  assert.deepEqual(a.calls, [])
})
test('after the form: trouble never fails the sign-up', async () => {
  const f = fake({}, { licensed_place: new Error('down') })
  await settle(f.d, 'U1', false); await settle(f.d, 'U1', null); await settle(f.d, 'U1', true)
  assert.deepEqual(f.calls, ['licensed_place', 'log settle: down', 'licensed_joined'])
})
