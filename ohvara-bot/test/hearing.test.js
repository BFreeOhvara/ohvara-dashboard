// P1282: telling "the group is quiet" from "the bot can't open anything".
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hearingOf, hear, heard, heardHealth, countingLog } from '../src/hearing.js'
import { chooseGroup, groupLine } from '../src/pure.js'

const at = Math.floor(Date.parse('2026-12-29T18:00:00Z') / 1000)
test('a message is read, locked or system', () => {
  assert.equal(hearingOf({ message: { conversation: 'hi' } }), 'read')
  assert.equal(hearingOf({ messageStubType: 2, messageStubParameters: ['No session'] }), 'locked')
  assert.equal(hearingOf({ messageStubType: 27 }), 'system')
})
test('locked messages count up until one opens; our own post is not "hearing"', () => {
  Object.assign(heard, { at: 0, locked: 0, why: {} })
  const key = { fromMe: false }
  hear({ key, messageStubType: 2, messageStubParameters: ['Bad session for 18605551234@s.whatsapp.net'], messageTimestamp: at }, true)
  hear({ key: { fromMe: true }, message: { conversation: 'x' }, messageTimestamp: at + 1 }, true)
  assert.equal(heard.locked, 1); assert.equal(heard.at, 0)
  assert.doesNotMatch(JSON.stringify(heardHealth()), /1860555/)
  hear({ key, message: { imageMessage: {} }, messageTimestamp: at + 2 }, true)
  assert.equal(heard.locked, 0); assert.equal(heard.at, (at + 2) * 1000)
  hear({ key, message: { conversation: 'another chat' }, messageTimestamp: at + 9 }, false)
  assert.equal(heard.at, (at + 2) * 1000)
})
test('the library\'s warnings are counted without numbers in them', () => {
  countingLog.write(JSON.stringify({ level: 50, msg: 'failed to decrypt message', err: { message: 'No session for 120363000000000000@g.us' } }))
  assert.equal(heard.log['failed to decrypt message: No session for #'], 1)
})
test('P1282: the chat is picked, never the community around it or its announcements', () => {
  const list = [
    { id: 'c@g.us', subject: 'Saint Imperial Group', isCommunity: true, participants: [1] },
    { id: 'a@g.us', subject: 'Saint Imperial Group', isCommunityAnnounce: true, linkedParent: 'c@g.us', participants: Array(20) },
    { id: 'g@g.us', subject: 'Saint Imperial', linkedParent: 'c@g.us', participants: Array(16) },
    { id: 'x@g.us', subject: 'Family', participants: Array(9) }]
  assert.equal(chooseGroup(list, { name: 'saint imperial' }).id, 'g@g.us')
  assert.equal(chooseGroup(list.slice(0, 1), { name: 'saint imperial' }), null)
  assert.equal(chooseGroup(list, { jid: 'g@g.us', name: 'family' }).id, 'g@g.us')
  assert.equal(chooseGroup(list, { jid: 'gone@g.us', name: 'saint imperial' }), null, 'a saved id is never swapped for a name')
  assert.equal(groupLine(list[2]).kind, 'group in a community')
})
