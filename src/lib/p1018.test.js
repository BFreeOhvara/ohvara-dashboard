// P1018 — Messages kinds for admins. (P1099: the Connect checklist is gone.)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toThreads, threadKey } from './admReal.js'

const ME = 'a0000000-0000-4000-8000-00000000000a'
const SA = 'a0000000-0000-4000-8000-00000000000b'
const AG = 'a0000000-0000-4000-8000-0000000000c1'
const V1 = 'a0000000-0000-4000-8000-0000000000f1'
const V2 = 'a0000000-0000-4000-8000-0000000000f2'
const NOW = Date.parse('2026-11-15T20:00:00Z')

test('admin sees every kind of conversation, with real names', () => {
  const t = toThreads([
    { agent_id: AG, peer_key: 'admin', agent_name: 'Dana Walker', agent_role: 'agent', unread_count: 1 },
    { agent_id: ME, peer_id: SA, peer_key: SA, agent_name: 'Brayden', peer_name: 'Sam Ellis', agent_role: 'admin' },
    { agent_id: V1, peer_id: V2, peer_key: V2, agent_name: 'Ana', peer_name: 'Leo', agent_role: 'fulfillment' },
    { agent_id: AG, peer_id: V1, peer_key: V1, agent_name: 'Dana Walker', peer_name: 'Ana', agent_role: 'agent' },
  ], [
    { id: 'm1', agent_id: AG, peer_key: 'admin', sender_id: SA, sender_name: 'Sam Ellis', sender_role: 'admin', body: 'Hi Dana', created_at: '2026-11-15T19:00:00Z' },
    { id: 'm2', agent_id: ME, peer_key: SA, sender_id: SA, sender_name: 'Sam Ellis', sender_role: 'admin', body: 'Hey', created_at: '2026-11-15T19:01:00Z' },
  ], ME, NOW, { clientThreads: [{ policy_id: 'p1', client_first_name: 'Gloria', client_last_name: 'Santos', agent_id: AG, agent_name: 'Dana Walker', fulfillment_name: 'Ana' }],
    clientMsgs: [{ id: 'c1', policy_id: 'p1', sender_id: V1, sender_name: 'Ana', body: 'Booked', created_at: '2026-11-15T19:02:00Z' }] })
  assert.deepEqual(t.map(x => x.role || 'support'), ['support', 'Admin', 'VAs', 'Client'], 'never an agent-VA line')
  assert.equal(t[0].messages[0].from, 'team', 'another admin on a Support line')
  assert.equal(t[0].messages[0].who, 'Sam Ellis')
  assert.equal(t[1].who, SA)
  assert.equal(t[1].messages[0].from, 'them')
  assert.equal(t[2].readOnly, true)
  assert.equal(t[2].agentName, 'Ana & Leo')
  assert.equal(t[3].id, 'pm:p1')
  assert.equal(t[3].agentName, 'Gloria Santos')
  assert.equal(t[3].agent, 'Dana Walker')
  assert.deepEqual(threadKey(`${ME}.${SA}`), { agentId: ME, peerKey: SA })
  assert.deepEqual(threadKey(`${AG}.admin`), { agentId: AG, peerKey: 'admin' })
})
