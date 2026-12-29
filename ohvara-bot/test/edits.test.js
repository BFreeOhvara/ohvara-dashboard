// P1227: WhatsApp's sealed edits. The sealing below is WhatsApp's own (HKDF of the original message's secret over
// id + poster + editor + "Message Edit", AES-256-GCM), written out separately from edits.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCipheriv, createHmac, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { proto } from '@whiskeysockets/baileys'
import { makeEditKeys } from '../src/edits.js'
import { readMessage } from '../src/pure.js'

const G = '1203630@g.us'; const PN = '15125550111@s.whatsapp.net'; const LID = '998877@lid'
const T = 1797872663
const wire = m => proto.Message.decode(proto.Message.encode(m).finish())      // what really comes off the wire
function seal({ secret, id, from, by, text, target = id }) {
  const prk = createHmac('sha256', Buffer.alloc(32)).update(secret).digest()
  const key = createHmac('sha256', prk).update(Buffer.concat([Buffer.from(id + from + by + 'Message Edit'), Buffer.from([1])])).digest()
  const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv)
  const plain = proto.Message.encode({ protocolMessage: { key: { id: target }, type: 14, editedMessage: { conversation: text } } }).finish()
  return { iv, payload: Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]) }
}
const posted = (secret, id = 'P1', text = '$1190 insta WL\n01/01\nInbound', key = {}) => ({
  key: { remoteJid: G, id, participant: LID, participantPn: PN, ...key }, messageTimestamp: T,
  message: wire({ conversation: text, messageContextInfo: { messageSecret: secret } }) })
const edited = (s, id = 'P1', key = {}) => ({
  key: { remoteJid: G, id: 'E' + id, participant: LID, participantPn: PN, ...key }, messageTimestamp: T + 60,
  message: wire({ secretEncryptedMessage: { targetMessageKey: { remoteJid: G, id, participant: LID }, encPayload: s.payload, encIv: s.iv, secretEncType: 2 } }) })

test('a sealed edit opens, whichever way WhatsApp wrote the ids', () => {
  for (const [from, by] of [[LID, LID], [PN, PN], [PN, LID], [LID, PN]]) {
    const secret = randomBytes(32); const k = makeEditKeys({ now: () => T * 1000 + 5000 })
    k.remember(posted(secret))
    const m = edited(seal({ secret, id: 'P1', from, by, text: '$1192 insta WL\n01/01\nInbound' }))
    const it = readMessage(m)
    assert.equal(it.kind, 'sealed')
    assert.deepEqual(k.open(it, m.key), { kind: 'edit', id: 'P1', text: '$1192 insta WL\n01/01\nInbound', at: (T + 60) * 1000 })
    assert.equal(k.postedAt('P1'), T * 1000)
  }
})
test('an edit that can\'t be opened, or is about another message, is reported, never guessed', () => {
  const secret = randomBytes(32); const k = makeEditKeys({ now: () => T * 1000 + 5000 })
  const m = edited(seal({ secret, id: 'P1', from: LID, by: LID, text: 'x $5' }))
  assert.equal(k.open(readMessage(m), m.key).kind, 'unreadable', 'original never seen')
  k.remember(posted(randomBytes(32)))
  assert.equal(k.open(readMessage(m), m.key).kind, 'unreadable', 'wrong secret')
  const k2 = makeEditKeys({ now: () => T * 1000 + 5000 }); k2.remember(posted(secret))
  const other = edited(seal({ secret, id: 'P1', from: LID, by: LID, text: 'x $5', target: 'P9' }))
  assert.equal(k2.open(readMessage(other), other.key).kind, 'unreadable')
})
test('only the poster can edit their post', () => {
  const k = makeEditKeys({ now: () => T * 1000 + 5000 }); k.remember(posted(randomBytes(32)))
  assert.equal(k.sameAuthor('P1', { participant: LID }), true)
  assert.equal(k.sameAuthor('P1', { participant: '111@lid', participantPn: '15125559999@s.whatsapp.net' }), false)
  assert.equal(k.sameAuthor('unknown', { participant: '111@lid' }), true)
})
test('the keys survive a restart, and the file never holds the words', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ek-')), 'edit-keys.json'); const secret = randomBytes(32)
  const now = () => T * 1000 + 5000
  makeEditKeys({ file, now }).remember(posted(secret))
  await new Promise(r => setTimeout(r, 1200))
  assert.ok(!/insta|1190/.test(readFileSync(file, 'utf8')))
  const k = makeEditKeys({ file, now })
  const m = edited(seal({ secret, id: 'P1', from: LID, by: LID, text: '$1192 insta' }))
  assert.equal(k.open(readMessage(m), m.key).text, '$1192 insta')
})
test('a plain edit and a delete still read as before', () => {
  const m = pm => ({ key: { id: 'X', participant: LID }, messageTimestamp: T, message: wire({ protocolMessage: pm }) })
  assert.equal(readMessage(m({ key: { id: 'P1' }, type: 14, editedMessage: { conversation: 'new' } })).text, 'new')
  assert.equal(readMessage(m({ key: { id: 'P1' }, type: 0 })).kind, 'delete')
})
