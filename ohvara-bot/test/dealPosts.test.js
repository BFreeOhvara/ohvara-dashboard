// P1282: posting submitted deals in the WhatsApp group. The list and its limits live in the database (p1282_submit_deal.sql);
// here: only the saved group, sent once, what each answer from WhatsApp means, and its own posts are never read as deals.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { postDeals, sendOne, meaning, ownGroupTest, forTests, newId, BOOT } from '../src/dealPosts.js'
import { readMessage } from '../src/pure.js'
import { health } from '../src/deals.js'

const G = '120363410668725819@g.us'
const TEXT = '🎉 New deal\nBen Q Agent\n$1,176 AP\nDrafts Jan 3\nTransamerica\nSubmitted in Ohvara'
beforeEach(() => { forTests(); health.whatsapp = 'open' })
// a WhatsApp connection that answers the way `say` tells it to
function sock(say = 'ok') {
  const s = { ws: new EventEmitter(), sent: [], left: [], async sendMessage(jid, content, o) {
    if (say instanceof Error) throw say
    s.sent.push({ jid, content, id: o.messageId })
    if (say !== 'silent') setImmediate(() => s.ws.emit('CB:ack,class:message', { attrs: { id: o.messageId, ...(say === 'refused' ? { error: '403' } : {}) } }))
  }, async groupCreate() { return { id: '120363999999999999@g.us' } }, async groupMetadata() { return { participants: [{}] } }, async groupLeave(j) { s.left.push(j) } }
  return s
}
const err = (msg, statusCode) => Object.assign(new Error(msg), { output: { statusCode } })
const wa = (s, group = G) => ({ sock: s, group, openAt: Date.now() - 60000 })
const job = { do: 'post', deal: 'd1', jid: G, wa_id: '3EB0AA', text: TEXT }
function db(next) { const calls = []; const ask = async (f, a) => { calls.push([f, a]); return f === 'deal_wa_next' ? next : 'sent' }; return { calls, ask } }

test('one post: the exact words, the id saved beforehand, and told when WhatsApp has it', async () => {
  const s = sock(); const d = db(job); const told = []
  await postDeals(wa(s), { ask: d.ask, tell: (k, t) => told.push(t) })
  assert.deepEqual(s.sent, [{ jid: G, content: { text: TEXT }, id: '3EB0AA' }])
  assert.equal(d.calls[0][1].p_boot, BOOT); assert.equal(d.calls[0][1].p_group, G)
  assert.deepEqual(d.calls[1], ['deal_wa_done', { p_deal: 'd1', p_did: 'post', p_how: 'ok', p_said: TEXT }])
  assert.deepEqual(told, [])
  assert.equal(s.ws.listenerCount('CB:ack,class:message'), 0)
})
test('an edit and a delete point at that same message', async () => {
  const s = sock()
  await sendOne(s, { ...job, do: 'edit', text: 'x' }); await sendOne(s, { ...job, do: 'delete' })
  assert.deepEqual(s.sent.map(x => x.content), [{ text: 'x', edit: { remoteJid: G, fromMe: true, id: '3EB0AA' } }, { delete: { remoteJid: G, fromMe: true, id: '3EB0AA' } }])
  assert.notEqual(s.sent[0].id, '3EB0AA')
})
test('never anywhere but the group it reads', async () => {
  const s = sock(); const told = []
  let d = db({ ...job, jid: '120363000000000000@g.us' })
  await postDeals(wa(s), { ask: d.ask, tell: (k, t) => told.push(t) })
  assert.equal(s.sent.length, 0); assert.equal(d.calls[1][1].p_how, 'no')
  assert.equal(await sendOne(s, { ...job, jid: '15125550111@s.whatsapp.net' }), 'refused')
  d = db({ off: true, group: false })
  await postDeals(wa(s), { ask: d.ask, tell: (k, t) => told.push(t) }); await postDeals(wa(s), { ask: d.ask, tell: (k, t) => told.push(t) })
  assert.equal(s.sent.length, 0); assert.equal(told.length, 1)
})
test('what an answer means', async () => {
  assert.equal(await sendOne(sock('silent'), job, { ackMs: 20 }), 'unsure')
  assert.equal(await sendOne(sock('refused'), job), 'refused')
  assert.equal(await sendOne(sock(err('Connection Closed', 428)), job), 'no')
  assert.equal(await sendOne(sock(err('Timed Out', 408)), job), 'unsure')
  assert.equal(meaning(err('rate-overlimit', 429)), 'no'); assert.equal(meaning(err('forbidden', 403)), 'refused'); assert.equal(meaning(new Error('?')), 'unsure')
})
test('not sure or refused: the admins hear it. Not connected: quiet, and it rests two minutes', async () => {
  for (const [how, n] of [['unsure', 1], ['refused', 1], ['no', 0]]) {
    forTests(); const told = []; const d = db(job)
    await postDeals(wa(sock()), { ask: d.ask, tell: (k, t) => told.push(t), send: async () => how })
    assert.equal(told.length, n, how); assert.equal(d.calls[1][1].p_how, how)
  }
  const d = db(job)
  assert.equal(await postDeals(wa(sock()), { ask: d.ask }), null); assert.equal(d.calls.length, 0)
})
test('WhatsApp down or just back: nothing is asked for', async () => {
  const d = db(job); health.whatsapp = 'reconnecting'
  await postDeals(wa(sock()), { ask: d.ask }); health.whatsapp = 'open'
  await postDeals({ ...wa(sock()), openAt: Date.now() - 5000 }, { ask: d.ask })
  assert.equal(d.calls.length, 0)
})
test('what the database wants said is said, and a database without the list breaks nothing', async () => {
  const told = []
  await postDeals(wa(sock()), { ask: db({ tell: ['late'] }).ask, tell: (k, t) => told.push(t) }); assert.deepEqual(told, ['late'])
  assert.equal(await postDeals(wa(sock()), { ask: async () => { throw new Error('no such function') } }), null)
})
test('its own posts are never read as deals', () => {
  const m = { key: { id: '3EB0AA', remoteJid: G, fromMe: true }, messageTimestamp: 1798000000, message: { conversation: TEXT } }
  assert.equal(readMessage(m).kind, 'skip')
  assert.equal(readMessage({ ...m, key: { ...m.key, fromMe: false } }).kind, 'post')
  assert.match(newId(), /^3EB0[0-9A-F]{18}$/)
})
test('its own group: post, edit, delete, leave, once', async () => {
  let st = { go: true }; const s = sock()
  const ask = async (f, a) => { if (f === 'team_bot_state_put') st = a.p_value; return st }
  await ownGroupTest(wa(s), { ask, pause: async () => {} })
  assert.deepEqual(st.steps, { made: 'ok', people: 1, post: 'ok', edit: 'ok', delete: 'ok', left: 'ok' }); assert.ok(st.done_at)
  assert.ok(s.sent.every(x => x.jid === '120363999999999999@g.us')); assert.deepEqual(s.left, ['120363999999999999@g.us'])
  await ownGroupTest(wa(s), { ask, pause: async () => {} }); assert.equal(s.sent.length, 3)
  // somebody else in there: nothing is posted, and it leaves
  st = { go: true }; const s2 = sock(); s2.groupMetadata = async () => ({ participants: [{}, {}] })
  await ownGroupTest(wa(s2), { ask, pause: async () => {} })
  assert.equal(s2.sent.length, 0); assert.equal(s2.left.length, 1); assert.match(st.error, /2 people/)
})
