// P1218: Senior Agent — its permissions, the role order, and Agent's overwrites copied onto it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { P, NEVER, seniorPerms, effective, has, planOrder, planOverwrites } = await import('../src/roles.js')

const G = 'g'   // @everyone's id is the guild id
const roles = [
  { id: G, position: 0, permissions: String(P.VIEW | P.SEND) },
  { id: 'unl', position: 1, permissions: '0' },
  { id: 'new', position: 2, permissions: '0' },
  { id: 'agent', position: 3, permissions: String(P.SEND) },
  { id: 'leader', position: 4, permissions: String(P.MANAGE_ROLES | P.MANAGE_MESSAGES) },
  { id: 'admin', position: 5, permissions: String(P.ADMIN) },
  { id: 'bot', position: 6, permissions: String(P.ADMIN), managed: true },
  { id: 'senior', position: 1.5, permissions: '0' },
]

test('Senior Agent = Agent + Manage Roles + Timeout, never admin/server/channels/ban/kick/webhooks', () => {
  const s = seniorPerms(String(P.SEND | P.ADMIN | P.MANAGE_GUILD | P.BAN))
  assert.ok(has(s, P.SEND) && has(s, P.MANAGE_ROLES) && has(s, P.MODERATE))
  assert.equal(s & NEVER, 0n)
})

test('effective: leaders chat hidden, agent chat open with Manage Messages from the overwrite', () => {
  const rs = roles.map(r => r.id === 'senior' ? { ...r, permissions: String(seniorPerms(P.SEND)) } : r)
  const leadersChat = [{ id: G, allow: '0', deny: String(P.VIEW) }, { id: 'leader', allow: String(P.VIEW), deny: '0' }]
  assert.equal(effective({ roles: rs, guildId: G, roleIds: ['senior'], overwrites: leadersChat }), 0n)
  const agentChat = [{ id: G, allow: '0', deny: String(P.VIEW) }, { id: 'agent', allow: String(P.VIEW), deny: '0' },
    { id: 'senior', allow: String(P.VIEW | P.MANAGE_MESSAGES | P.PIN), deny: '0' }]
  const b = effective({ roles: rs, guildId: G, roleIds: ['senior'], overwrites: agentChat })
  assert.ok(has(b, P.VIEW) && has(b, P.MANAGE_MESSAGES) && has(b, P.PIN))
  // read-only info channel: @everyone can't send; Agent's copy keeps Senior the same as Agent
  const wins = [{ id: G, allow: '0', deny: String(P.SEND) }]
  assert.ok(!has(effective({ roles: rs, guildId: G, roleIds: ['senior'], overwrites: wins }), P.SEND))
  assert.equal(effective({ roles: rs, guildId: G, roleIds: ['admin'], overwrites: leadersChat }), -1n)
})

test('order: the listed roles swap slots, the rest stay put', () => {
  const rs = [
    { id: G, position: 0 }, { id: 'senior', position: 1 }, { id: 'unl', position: 2 }, { id: 'new', position: 3 },
    { id: 'agent', position: 4 }, { id: 'other', position: 5 }, { id: 'leader', position: 6 }, { id: 'admin', position: 7 },
  ]
  const moves = planOrder(rs, ['admin', 'leader', 'senior', 'agent', 'new', 'unl'])
  const pos = Object.fromEntries(rs.map(r => [r.id, r.position]))
  for (const m of moves) pos[m.id] = m.position
  assert.deepEqual(pos, { g: 0, unl: 1, new: 2, agent: 3, other: 5, senior: 4, leader: 6, admin: 7 })
  assert.ok(!moves.some(m => m.id === 'admin' || m.id === 'leader'))
  assert.throws(() => planOrder(rs, ['nope']))
})

test('overwrites: Agent copied, Manage/Pin added in mm, leaders chat never, no Manage Roles in a channel', () => {
  const chans = [
    { id: 'c1', name: 'agent-chat', permission_overwrites: [{ id: 'agent', allow: String(P.VIEW | P.MANAGE_ROLES), deny: '0' }] },
    { id: 'c2', name: 'wins', permission_overwrites: [{ id: 'agent', allow: '0', deny: String(P.SEND) }] },
    { id: 'c3', name: 'unlicensed', permission_overwrites: [{ id: 'unl', allow: String(P.VIEW), deny: '0' }] },
    { id: 'c4', name: 'leaders', permission_overwrites: [{ id: 'agent', allow: String(P.VIEW), deny: '0' }] },
    { id: 'c5', name: 'general', permission_overwrites: [] },
  ]
  const out = planOverwrites(chans, 'agent', { mm: ['c1', 'c3'], never: ['c4'] })
  assert.deepEqual(out.map(o => o.channel), ['c1', 'c2', 'c3'])
  assert.equal(BigInt(out[0].allow), P.VIEW | P.MANAGE_MESSAGES | P.PIN)
  assert.equal(out[1].deny, String(P.SEND))
  assert.equal(BigInt(out[2].allow), P.VIEW | P.MANAGE_MESSAGES | P.PIN)
})
