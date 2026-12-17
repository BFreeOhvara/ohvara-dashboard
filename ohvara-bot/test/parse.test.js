import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDeals, winLine, readPostRules, draftOf } from '../src/parse.js'
import { readPost } from '../src/ai.js'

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
  assert.equal(winLine({ name: 'Roos S.', carrier: 'Mutual of Omaha', product: 'Final expense', ap: 1440 }), '🎉 Roos S. · Mutual of Omaha · $1,440 AP')
  assert.equal(winLine({ name: 'Roos S.', carrier: 'Transamerica', ap: 1176, draft: '2027-01-03' }), '🎉 Roos S. · Transamerica · $1,176 AP · drafts Jan 3')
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

// Brayden's real posts (Dec 17), posted Dec 17 2026 at noon Central
const AT = Date.parse('2026-12-17T18:00:00Z')
const R = t => readPostRules(t, { postedAt: AT })

test('Brayden examples: approved deals with carrier and draft date', () => {
  assert.deepEqual(R('$1176 trans WL / 1/3 / Inbound lay down'), { status: 'approved', deals: [{ carrier: 'Transamerica', ap: 1176, draft: '2027-01-03' }] })
  assert.deepEqual(R('$1,074 / Ethos eft imm'), { status: 'approved', deals: [{ carrier: 'Ethos', ap: 1074, draft: '2026-12-17' }] })
  assert.deepEqual(R('$1416 Moo / IMM / Inbound'), { status: 'approved', deals: [{ carrier: 'Mutual of Omaha', ap: 1416, draft: '2026-12-17' }] })
})

test('not approved yet: ignored completely', () => {
  for (const t of ['$2,283.36 / Trans term underwriting / Imm if approved', '$900 Aetna UW', '$1,200 MOO pending', 'submitted $1,500 Americo 1/5', '$800 ethos u/w imm'])
    assert.deepEqual(R(t), { status: 'not_approved', deals: [] }, t)
})

test('a monthly list with a Total line: AP = total x 12', () => {
  assert.deepEqual(R('Ethos\n$45.20\n$38.10\nTotal $83.30\nIMM'), { status: 'approved', deals: [{ carrier: 'Ethos', ap: 999.6, draft: '2026-12-17' }] })
  assert.equal(R('Total this week $8,400 AP').status, 'none', 'a weekly total is a recap, not a deal')
})

test('no date and no IMM: the deal is read but waits for a leader', () => {
  assert.deepEqual(R('$1,200 Americo'), { status: 'approved', deals: [{ carrier: 'Americo', ap: 1200, draft: null }] })
})

test('draft dates', () => {
  assert.equal(draftOf('1/3', AT), '2027-01-03')
  assert.equal(draftOf('12/20', AT), '2026-12-20')
  assert.equal(draftOf('12/1', AT), '2026-12-01', 'a few weeks back stays this year')
  assert.equal(draftOf('1/3/27', AT), '2027-01-03')
  assert.equal(draftOf('drafts Jan 3rd', AT), '2027-01-03')
  assert.equal(draftOf('IMM', AT), '2026-12-17')
  assert.equal(draftOf('2/30', AT), null)
  assert.equal(draftOf('$1/3', AT), null)
  assert.equal(draftOf('', AT), null)
})

test('the AI reads it when set up; the rules still veto not-approved posts', async () => {
  process.env.ANTHROPIC_API_KEY = 'test'
  try {
    const ai = out => ({ postedAt: AT, aiRead: async () => out })
    assert.deepEqual(await readPost('Nate: 1416 moo imm inbound', ai({ kind: 'approved_deal', deals: [{ amount: 1416, basis: 'annual', carrier: 'Mutual of Omaha', draft: 'IMM' }] })),
      { status: 'approved', deals: [{ ap: 1416, carrier: 'Mutual of Omaha', draft: '2026-12-17' }], by: 'ai' })
    assert.deepEqual((await readPost('Ethos 45.20 + 38.10 total 83.30 imm', ai({ kind: 'approved_deal', deals: [{ amount: 83.3, basis: 'monthly', carrier: 'Ethos', draft: 'IMM' }] }))).deals,
      [{ ap: 999.6, carrier: 'Ethos', draft: '2026-12-17' }])
    assert.deepEqual(await readPost('$2,283.36 / Trans term underwriting / Imm if approved', ai({ kind: 'approved_deal', deals: [{ amount: 2283.36, basis: 'annual', carrier: 'Transamerica', draft: 'IMM' }] })),
      { status: 'not_approved', deals: [], by: 'rules' })
    assert.equal((await readPost('who owes me $20 lol', ai({ kind: 'not_a_deal', deals: [] }))).status, 'none')
    assert.deepEqual((await readPost('$1200 trans', ai({ kind: 'approved_deal', deals: [{ amount: 1200, basis: 'annual', carrier: 'trans', draft: '' }] }))).deals,
      [{ ap: 1200, carrier: 'Transamerica', draft: null }])
    const failed = await readPost('$1416 Moo / IMM', { postedAt: AT, aiRead: async () => { throw new Error('down') } })
    assert.equal(failed.by, 'rules'); assert.equal(failed.deals[0].ap, 1416)
  } finally { delete process.env.ANTHROPIC_API_KEY }
})
