import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDeals, winLine } from '../src/parse.js'

const one = (t, o) => { const d = parseDeals(t, o); assert.equal(d.length, 1, `one deal in: ${t} → ${JSON.stringify(d)}`); return d[0] }

test('common deal posts', () => {
  assert.deepEqual(one('🚨 SOLD 🚨 $1,440 AP Mutual of Omaha FE'), { carrier: 'Mutual of Omaha', product: 'Final expense', ap: 1440 })
  assert.deepEqual(one('Another one!! Americo IUL 1.2k AP 🔥'), { carrier: 'Americo', product: 'IUL', ap: 1200 })
  assert.deepEqual(one('Closed 1200 AP with Aetna final expense'), { carrier: 'Aetna', product: 'Final expense', ap: 1200 })
  assert.deepEqual(one('AP: $2,400 Transamerica term'), { carrier: 'Transamerica', product: 'Term life', ap: 2400 })
  assert.deepEqual(one('$1.8k AP MOO mortgage protection 💰'), { carrier: 'Mutual of Omaha', product: 'Mortgage protection', ap: 1800 })
  assert.deepEqual(one('annual premium 960 corebridge whole life'), { carrier: 'Corebridge', product: 'Whole life', ap: 960 })
})

test('monthly premiums are ×12', () => {
  assert.equal(one('SOLD $120/mo AMAM FE').ap, 1440)
  assert.equal(one('closed $85 a month aetna').ap, 1020)
  assert.equal(one('Deal! 95 monthly foresters').ap, 1140)
  assert.equal(one('$110 MP Americo final expense').ap, 1320)
  assert.equal(one('$110 MP Americo final expense').product, 'Final expense')
  assert.equal(one('monthly premium: $100 sold RNA').ap, 1200)
})

test('bare dollar amounts follow the setting', () => {
  assert.equal(one('Sold! $1,440 MOO').ap, 1440)
  assert.equal(one('Sold! $120 MOO', { bare: 'monthly' }).ap, 1440)
  assert.deepEqual(parseDeals('Sold! $1,440 MOO', { bare: 'skip' }), [])
})

test('client names and notes never come out', () => {
  const d = one('SOLD Mary Johnson 67yo $1,440 AP MOO FE, paid on the 3rd, son is beneficiary')
  assert.deepEqual(Object.keys(d).sort(), ['ap', 'carrier', 'product'])
  assert.ok(!JSON.stringify(d).includes('Mary'))
})

test('two deals in one post', () => {
  const d = parseDeals('2 deals today 🔥 $1,200 AP MOO FE and $900 AP Aetna FE')
  assert.equal(d.length, 2)
  assert.deepEqual(d[0], { carrier: 'Mutual of Omaha', product: 'Final expense', ap: 1200 })
  assert.deepEqual(d[1], { carrier: 'Aetna', product: 'Final expense', ap: 900 })
  const lines = parseDeals('Double!\n1. Americo IUL 2.4k AP\n2. Foresters term $600 AP')
  assert.equal(lines.length, 2)
  assert.equal(lines[1].carrier, 'Foresters')
  assert.equal(lines[1].ap, 600)
})

test('one deal said two ways is one deal', () => {
  assert.equal(parseDeals('SOLD $1,440 AP ($120/mo) MOO FE').length, 1)
})

test('chatter is ignored', () => {
  for (const t of [
    'good morning team',
    'who wants lunch, $20 each',
    'call me at 512-555-0123',
    'I am 65 and my client is 72',
    'meeting at 3pm',
    'Total this week $8,400 AP let’s go',
    'Leaderboard update: Roos $3,000 AP',
    'our goal is $50k AP this month',
    '2 appointments booked',
    '',
  ]) assert.deepEqual(parseDeals(t), [], t)
})

test('emoji-heavy posts', () => {
  const d = one('🎉🎉💰💰 SOLD 💰💰🎉🎉\n🏦 Mutual of Omaha\n📄 Final Expense\n💵 $1,440 AP')
  assert.deepEqual(d, { carrier: 'Mutual of Omaha', product: 'Final expense', ap: 1440 })
})

test('no AP = not a deal', () => {
  assert.deepEqual(parseDeals('SOLD a MOO FE policy!!'), [])
})

test('the Discord line', () => {
  assert.equal(winLine({ name: 'Roos S.', carrier: 'Mutual of Omaha', product: 'Final expense', ap: 1440 }), '🎉 Roos S. · Mutual of Omaha · Final expense · $1,440 AP')
  assert.equal(winLine({ name: 'Ben', ap: 1200.5 }), '🎉 Ben · $1,200.50 AP')
})

test('Brayden rule: dollar amount = AP unless the post says mo, /mo, monthly or a month', () => {
  const ap = t => parseDeals(t).map(d => d.ap)
  assert.deepEqual(ap('Sold Aetna FE $1,440 🔥'), [1440])
  assert.deepEqual(ap('Sold Aetna FE $120 mo'), [1440])
  assert.deepEqual(ap('Sold Aetna FE $120/mo'), [1440])
  assert.deepEqual(ap('Aetna FE sold, $95 monthly'), [1140])
  assert.deepEqual(ap('Monthly premium for the Aetna FE client came out to $85'), [1020])
  assert.deepEqual(ap('Sold MOO term $85 a month'), [1020])
  assert.deepEqual(ap('Closed Americo IUL in MO $2,400'), [2400])
  assert.deepEqual(ap('Aetna FE premium $1,200'), [1200])
})
