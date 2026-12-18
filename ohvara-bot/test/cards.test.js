// P1205: the #wins card (Name · AP · Draft · Carrier, always all four, blanks stay), the info post, and the rebuild's
// pure checks (which posts are ours, the order after, old-format text).
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { winCard, cardBody, draftField, infoBody, isInfoPost } = await import('../src/cards.js')
const { oursIn, checkWins, oldFormat, testBody } = await import('../src/wins.js')

const f = c => Object.fromEntries(c.description.split('\n').map(l => { const m = l.match(/^\*\*(\w+):\*\*(?: (.*))?$/); return [m[1], m[2] ?? ''] }))
const BLANK = ''

test('full card: one line each in the body (nothing side by side), AP bold, no thumbnail, footer logo, WhatsApp post time', () => {
  const c = winCard({ name: 'Isaiah', ap: 489.6, draft: '2026-12-28', carrier: 'Ethos', posted_at: '2026-12-18T16:47:12Z' })
  assert.equal(c.title, 'New deal 🎉')
  assert.equal(c.description, '**Name:** Isaiah\n**AP:** **$489.60**\n**Draft:** Dec 28\n**Carrier:** Ethos')
  assert.equal(c.fields, undefined)
  assert.equal(c.color, 0xB57962)
  assert.equal(c.thumbnail, undefined, 'no big logo: room for full names')
  assert.ok(c.footer.icon_url)
  assert.equal(c.footer.text, 'Saint Imperial Group')
  assert.equal(c.timestamp, '2026-12-18T16:47:12.000Z')
})

test('long names: a hyphenated name never splits at the hyphen; spaces still wrap', () => {
  const d = winCard({ name: 'Michael Montgomery-Johnson', ap: 1 }).description.split('\n')[0]
  assert.equal(d, '**Name:** Michael Montgomery-\u2060Johnson')
})

test('agent text is shown as typed (markdown escaped)', () => {
  assert.equal(f(winCard({ name: 'selena_l *x*', ap: 1 })).Name, 'selena\\_l \\*x\\*')
})

test('no carrier: the field stays, blank', () => {
  const c = winCard({ name: 'selena l', ap: 3534.24, draft: '2026-12-21', carrier: null, posted_at: '2026-12-18T16:00:00Z' })
  assert.equal(c.description.split('\n').length, 4)
  assert.equal(c.description.split('\n')[3], '**Carrier:**')
  assert.equal(f(c).AP, '**$3,534.24**')
})

test('IMM (drafts the day it was posted, Central time) → "Immediately"; next year keeps no year', () => {
  assert.equal(draftField('2026-12-18', '2026-12-18T23:30:00Z'), 'Immediately')   // 5:30 PM CT Dec 18
  assert.equal(draftField('2026-12-19', '2026-12-19T03:00:00Z'), 'Dec 19')        // 9 PM CT Dec 18 → not same day
  assert.equal(draftField('2027-01-03', '2026-12-18T16:00:00Z'), 'Jan 3')
  assert.equal(draftField('2029-01-03', '2026-12-18T16:00:00Z'), 'Jan 3, 2029')
  assert.equal(draftField(null, '2026-12-18T16:00:00Z'), null)
  assert.equal(f(winCard({ name: 'A', ap: 1, draft: null })).Draft, BLANK, 'no draft → blank, not dropped')
})

test('nothing said at all → still four blank-safe fields (Discord refuses empty values)', () => {
  const c = winCard({})
  assert.equal(c.description, '**Name:**\n**AP:**\n**Draft:**\n**Carrier:**')
})

test('re-posts are silent; new deals are not', () => {
  assert.equal(cardBody({ name: 'A' }, { silent: true }).flags, 4096)
  assert.equal(cardBody({ name: 'A' }).flags, undefined)
})

test('info post: what\'s tracked, approved only, example card; no Product / Annual Premium / "turns on"', () => {
  const b = infoBody()
  const all = JSON.stringify(b)
  assert.ok(isInfoPost(b))
  assert.match(b.embeds[0].description, /Name · AP · Draft date · Carrier/)
  assert.match(b.embeds[0].description, /Only approved deals/)
  assert.match(b.embeds[0].description, /Nobody types in this channel/)
  assert.match(b.embeds[0].description, /WhatsApp/)
  assert.match(b.embeds[0].description, /Sold in the Ohvara portal/)
  assert.doesNotMatch(all, /product|annual premium|turns on/i)
  assert.deepEqual(Object.keys(f(b.embeds[1])), ['Name', 'AP', 'Draft', 'Carrier'])
  assert.equal(b.flags, 4096, 'silent')
  assert.equal(oldFormat(b), false)
})

test('the test card: two real deals (full + one with a blank), real post times', () => {
  const wins = [{ name: 'Isaiah', ap: 489.6, draft: '2026-12-28', carrier: 'Ethos', posted_at: '2026-12-18T16:47:12Z' },
    { name: 'selena l', ap: 3534.24, draft: '2026-12-21', carrier: null, posted_at: '2026-12-18T19:02:00Z' }]
  const b = testBody(wins)
  assert.equal(b.embeds.length, 2)
  assert.equal(f(b.embeds[0]).Carrier, 'Ethos')
  assert.equal(f(b.embeds[1]).Carrier, BLANK)
  assert.deepEqual(b.embeds.map(e => e.timestamp), ['2026-12-18T16:47:12.000Z', '2026-12-18T19:02:00.000Z'])
  assert.deepEqual(b.embeds.map(e => f(e).Name.replace(/\u2060/g, '')), ['Christopher Washington', 'Michael Montgomery-Johnson'])
  assert.equal(testBody([]).embeds.length, 2, 'no deals yet: sample cards')
})

const ctx = { winsHookId: 'W', appId: 'A', botId: 'B' }
const m = (id, o = {}) => ({ id, type: 0, author: { id: 'x', username: 'Saint Imperial' }, ...o })

test('rebuild: ours = wins webhook, this app\'s webhooks, Saint Imperial webhooks, the bot; people and other apps stay', () => {
  const msgs = [m('1', { webhook_id: 'W' }), m('2', { webhook_id: 'H', application_id: 'A' }), m('3', { webhook_id: 'H2' }),
    m('4', { author: { id: 'B', username: 'Saint Imperial Bot' } }), m('5', { author: { id: 'p', username: 'Nate' } }),
    m('6', { webhook_id: 'Z', application_id: 'other', author: { id: 'z', username: 'Some App' } })]
  assert.deepEqual(oursIn(msgs, ctx).map(x => x.id), ['1', '2', '3', '4'])
  assert.deepEqual(oursIn(msgs, { ...ctx, keep: ['1'] }).map(x => x.id), ['2', '3', '4'])
})

test('rebuild check: info first and pinned, cards in order, nothing else of ours', () => {
  const ok = [m('i', { webhook_id: 'W' }), m('a', { webhook_id: 'W' }), m('b', { webhook_id: 'W' }), m('p', { author: { id: 'p', username: 'Nate' } })]
  assert.deepEqual(checkWins(ok, ['i'], { ...ctx, infoId: 'i', cardIds: ['a', 'b'] }), [])
  assert.equal(checkWins(ok, [], { ...ctx, infoId: 'i', cardIds: ['a', 'b'] }).length, 1, 'not pinned')
  assert.equal(checkWins(ok, ['i'], { ...ctx, infoId: 'i', cardIds: ['b', 'a'] }).length, 1, 'wrong order')
  assert.equal(checkWins([...ok, m('old', { webhook_id: 'W' })], ['i'], { ...ctx, infoId: 'i', cardIds: ['a', 'b'] }).length, 1, 'old one left')
})

test('old-format posts are found (Product, Annual Premium, "turns on")', () => {
  assert.equal(oldFormat({ content: 'Product: Living Promise (FE)' }), true)
  assert.equal(oldFormat({ embeds: [{ description: 'Turns on as soon as our deal bot is connected.' }] }), true)
  assert.equal(oldFormat({ embeds: [{ fields: [{ name: 'Annual Premium', value: '$1' }] }] }), true)
  assert.equal(oldFormat({ content: 'Welcome to Saint Imperial' }), false)
})
