// P1282: telling "the group is quiet" from "the bot can't open anything".
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hearingOf, hear, heard, heardHealth, countingLog, quietTooLong, checkHearing } from '../src/hearing.js'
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

test('alarm: 24 weekday hours of silence, once, never on a weekend or at night', async () => {
  const T = s => Date.parse(s)
  const tue = T('2026-12-29T23:09:00Z')                                                    // Tuesday 5:09 PM Central
  assert.equal(quietTooLong({ since: tue, now: T('2026-12-30T22:00:00Z') }), false)         // 23 hours
  assert.equal(quietTooLong({ since: tue, now: T('2026-12-30T23:30:00Z') }), true)          // 24 hours, Wednesday 5:30 PM
  assert.equal(quietTooLong({ since: tue, told: tue, now: T('2026-12-30T23:30:00Z') }), false)
  const fri = T('2027-01-01T23:00:00Z')                                                    // Friday 5 PM
  assert.equal(quietTooLong({ since: fri, now: T('2027-01-02T23:30:00Z') }), false)         // Saturday
  assert.equal(quietTooLong({ since: fri, now: T('2027-01-04T16:00:00Z') }), false)         // Monday 10 AM: 17 weekday hours
  assert.equal(quietTooLong({ since: fri, now: T('2027-01-05T04:00:00Z') }), false)         // Monday 10 PM: too late to buzz
  assert.equal(quietTooLong({ since: fri, now: T('2027-01-05T15:30:00Z') }), true)          // Tuesday 9:30 AM
  const said = []; const tell = async (k, t) => said.push([k, t])
  Object.assign(heard, { at: T('2026-12-23T01:07:20Z'), from: tue, told: 0, locked: 0 })
  const now = T('2026-12-31T16:00:00Z')
  assert.equal(await checkHearing({ open: false, name: 'G', now, tell }), false)            // WhatsApp down has its own alert
  assert.equal(await checkHearing({ open: true, name: 'Saint Imperial Group', now, tell }), true)
  assert.equal(await checkHearing({ open: true, name: 'Saint Imperial Group', now, tell }), false)
  assert.equal(said.length, 1); assert.equal(said[0][0], 'whatsapp_quiet'); assert.match(said[0][1], /since Dec 22, 7:07 PM Central/)
})
