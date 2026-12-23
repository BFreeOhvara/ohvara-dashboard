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
  // P1218: Senior Agent is a tier: giving it takes Agent off, and back
  assert.deepEqual(planRoles(['Agent'], 'Senior Agent'), { add: ['Senior Agent'], remove: ['Agent'] })
  assert.deepEqual(planRoles(['Senior Agent', 'Leader'], 'Agent'), { add: ['Agent'], remove: ['Senior Agent'] })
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

// P1210: new applicant → one line in #leaders-chat, never the phone or email.
import { recruitText } from '../src/pure.js'
test('recruitText: name, state, path, source; no phone / email; markdown made safe', () => {
  assert.equal(recruitText({ name: 'Maria Lopez', state: 'TX', path: 'getting_licensed', licensed: false, source: 'facebook', campaign: 'dec-recruit', phone: '+15125550101', email: 'm@x.co' }),
    '📥 **New applicant:** Maria Lopez (TX) · Getting licensed · from facebook (dec-recruit). In the portal: Team › Recruiting.')
  assert.equal(recruitText({ name: 'Tom *Team*', state: 'FL', path: 'team', licensed: true }),
    '📥 **New applicant:** Tom Team (FL) · Leads a team · licensed. In the portal: Team › Recruiting.')
  assert.equal(recruitText({ name: 'Al B', licensed: true }), '📥 **New applicant:** Al B · Licensed. In the portal: Team › Recruiting.')
  const t = recruitText({ name: 'X Y', phone: '+15125550101', email: 'x@y.co', source: '/leaders' })
  assert.ok(!t.includes('5550101') && !t.includes('@'))
})

import { callText } from '../src/pure.js'
test('callText (P1211): name, state, path, time; no phone / email', () => {
  assert.equal(callText({ name: 'Maria Lopez', state: 'TX', path: 'licensed', when: 'Sat, Dec 19 at 2:30 PM CT', phone: '+15125550101', email: 'm@x.co' }),
    '📅 **Recruitment call booked:** Maria Lopez (TX) · Licensed · Sat, Dec 19 at 2:30 PM CT. First leader to accept it in the portal gets it: Calendar › Recruiting.')
  const t = callText({ name: 'X *Y*', phone: '+15125550101', email: 'x@y.co' })
  assert.ok(!t.includes('5550101') && !t.includes('@') && !t.includes('*Y*'))
})

import { newsText } from '../src/pure.js'
test('newsText (P1242): title, words, the leader’s prize, end day; nobody can be pinged', () => {
  assert.equal(newsText({ by: 'Marcus T.', title: 'Most sales by Friday', body: 'Go.\n\nPost your deals.', goal: 'sales', prize: 'Dinner', ends: 'Friday, November 6' }),
    '🏆 **Most sales by Friday**\nGo.\nPost your deals.\nPrize from Marcus T.: Dinner\nCounts sales on the team leaderboard.\nEnds Friday, November 6.\nFrom Marcus T.')
  assert.equal(newsText({ by: 'Lee L.', title: 'Call *moved*', body: '' }), '📣 **Call moved**\nFrom Lee L.')
})
