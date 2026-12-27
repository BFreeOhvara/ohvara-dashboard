// P1278 — "Are you licensed?" on Create account and agent invites. The database's side: supabase/tests/p1278_licensed.sql. The invite's: claim-invite/licensed.test.ts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handle } from '../supabase/functions/recruit-path/core.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const T = 'b'.repeat(64), ID = '00000000-0000-4000-8000-000000000002'
const world = (x = {}) => {
  const did = []
  return { did, over: async () => false, log: () => {}, user: async () => x.user || null, removeFiles: async () => {},
    admin: async (fn, a) => { did.push([fn, a]); const r = x.answer?.(fn, a); if (r instanceof Error) throw r; return r === undefined ? null : r },
    account: { email: async () => 'pat@example.com', setEmail: async () => did.push(['setEmail']), create: async () => { did.push(['create']); return 'new' }, code: async e => `code for ${e}` } }
}
const names = d => d.did.map(x => x[0])

test('P1278: a leader\u2019s link on an account they made themselves: whoever opens it has the inbox, unless this browser is signed in to that account already', async () => {
  const link = user_id => fn => (fn === 'recruit_link_use' ? { person_id: ID, user_id, email: 'pat@example.com' } : fn === 'recruit_unclaimed' ? 'mine' : null)
  for (const [user, here] of [[null, false], [{ id: 'mine' }, true], [{ id: 'someone else' }, false]]) {
    const d = world({ user, answer: link(null) })
    assert.deepEqual((await handle(d, { action: 'enter', t: T }, 'ip')).body, { state: 'in', code: 'code for pat@example.com' })
    assert.deepEqual(d.did.at(-1), ['licensed_account', { p_person: ID, p_user: 'mine', p_raw: T, p_here: here }]); assert.ok(!names(d).includes('create'))
  }
  // the portal was tied to it before they opened this (their leader moved the email to theirs)
  const tied = world({ answer: link('mine') }); await handle(tied, { action: 'enter', t: T }, 'ip'); assert.deepEqual(names(tied), ['recruit_link_use', 'licensed_account'])
  // an agent's link stays as it was: their own account, nothing about it changes
  const agent = world({ answer: fn => (fn === 'recruit_link_use' ? { person_id: ID, user_id: 'mine', agent: true, email: 'pat@example.com' } : null) }); await handle(agent, { action: 'enter', t: T }, 'ip'); assert.deepEqual(names(agent), ['recruit_link_use'])
  // a sign-in we can't read is nobody's
  const odd = world({ answer: link(null) }); odd.user = async () => { throw new Error('expired') }; assert.equal((await handle(odd, { action: 'enter', t: T }, 'ip')).body.state, 'in'); assert.equal(odd.did.at(-1)[1].p_here, false)
})
test('P1278: "Not licensed yet?" in an agent\u2019s Settings needs the confirm and answers a sign-in code, because becoming a recruit ends every sign-in', async () => {
  const d = world({ user: { id: 'me' }, answer: () => ({ at: 'placed' }) })
  assert.equal((await handle(d, { action: 'not_licensed' }, 'ip')).status, 400); assert.equal((await handle(d, { action: 'not_licensed', confirm: 'yes' }, 'ip')).status, 400); assert.deepEqual(d.did, [])
  assert.deepEqual((await handle(d, { action: 'not_licensed', confirm: true }, 'ip')).body, { ok: true, at: 'placed', code: 'code for pat@example.com' }); assert.deepEqual(d.did, [['licensed_not_yet', { p_user: 'me' }]])
  assert.equal((await handle(world(), { action: 'not_licensed', confirm: true }, 'ip')).status, 401)
  const late = world({ user: { id: 'me' }, answer: () => new Error('Your first week is over. Ask your leader.') }); await assert.rejects(handle(late, { action: 'not_licensed', confirm: true }, 'ip'), /first week/)
})
test('P1278: a leader makes someone a recruit who joined from an invite and never had a portal: the database checks who asks', async () => {
  const d = world({ user: { id: 'lead', rpc: async () => { throw new Error('They don\u2019t have a portal yet') } }, answer: () => ({ ok: true }) })
  assert.deepEqual((await handle(d, { action: 'agent', id: ID, on: false }, 'ip')).body, { ok: true }); assert.deepEqual(d.did, [['recruit_from_agent', { p_person: ID, p_by: 'lead' }]])
})
test('P1278: an invite can go to someone who made an account before they were licensed and has no portal yet', () => {
  const t = read('../supabase/functions/send-agent-invite/index.ts'); assert.match(t, /if \(who\?\.role !== 'recruit'\) return !!who/); assert.match(t, /from\('team_path'\)\.select\('person_id'\)\.eq\('user_id', who\.id\)/)
})
