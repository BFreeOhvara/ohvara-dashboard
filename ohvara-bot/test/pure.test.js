import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planRoles, roleCheck, senderKey, readMessage } from '../src/pure.js'

test('role changes', () => {
  assert.deepEqual(planRoles(['Agent'], 'New Agent'), { add: ['New Agent'], remove: ['Agent'] })
  assert.deepEqual(planRoles(['new agent', 'Leader'], 'Agent'), { add: ['Agent'], remove: ['New Agent'] })
  assert.deepEqual(planRoles(['Agent'], 'Leader'), { add: ['Leader'], remove: [] })
  assert.deepEqual(planRoles(['Agent', 'Leader'], '-Leader'), { add: [], remove: ['Leader'] })
  assert.deepEqual(planRoles(['Agent'], '-Leader'), { add: [], remove: [] })
  assert.deepEqual(planRoles(['Unlicensed'], 'Unlicensed'), { add: [], remove: [] })
  assert.throws(() => planRoles([], 'Admin'))
})

test('who may change roles', () => {
  assert.equal(roleCheck({ actorRoles: ['Agent'], want: 'Leader' }), 'Only Leaders can change roles.')
  assert.equal(roleCheck({ actorRoles: ['Leader'], actorId: '1', targetId: '2', want: 'Leader' }), null)
  assert.match(roleCheck({ actorRoles: ['leader'], actorId: '1', targetId: '1', want: '-Leader' }), /yourself/)
  assert.match(roleCheck({ actorRoles: ['Leader'], targetIsBot: true, want: 'Agent' }), /Bots/)
})

test('WhatsApp sender and message', () => {
  assert.equal(senderKey({ remoteJid: '1203@g.us', participant: '15125550111@s.whatsapp.net' }), '+15125550111')
  assert.equal(senderKey({ remoteJid: '1203@g.us', participant: '98765@lid', participantPn: '15125550111@s.whatsapp.net' }), '+15125550111')
  assert.equal(senderKey({ remoteJid: '1203@g.us', participant: '98765:3@lid' }), 'lid:98765')
  const base = { key: { id: 'A1', remoteJid: 'g@g.us', participant: '1@s.whatsapp.net' }, messageTimestamp: 1765900000 }
  assert.deepEqual(readMessage({ ...base, message: { conversation: 'SOLD $1,440 AP' } }), { kind: 'post', id: 'A1', text: 'SOLD $1,440 AP', at: 1765900000000 })
  assert.equal(readMessage({ ...base, message: { ephemeralMessage: { message: { extendedTextMessage: { text: 'hi' } } } } }).text, 'hi')
  assert.deepEqual(readMessage({ ...base, message: { protocolMessage: { type: 0, key: { id: 'A0' } } } }), { kind: 'delete', id: 'A0', at: 1765900000000 })
  assert.equal(readMessage({ ...base, message: { protocolMessage: { type: 14, key: { id: 'A0' }, editedMessage: { conversation: '$900 AP' } } } }).text, '$900 AP')
  assert.equal(readMessage({ ...base, key: { ...base.key, fromMe: true }, message: { conversation: 'x' } }).kind, 'skip')
  assert.equal(readMessage({ ...base, message: { stickerMessage: {} } }).kind, 'skip')
})
