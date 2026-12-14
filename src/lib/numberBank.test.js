// P1158 number bank helpers. Run: npm test -- numberBank
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { STATES, starterPlan, buyBatches, carrierCsv, answerRate, monthlyCost, statesCovered, usd, statusOf, SAMPLE_BANK } from './numberBank.js'

test('50 states', () => assert.equal(new Set(STATES).size, 50))

test('starter set from nothing: 2 a state = 100 numbers, $115.00 a month at $1.15', () => {
  const p = starterPlan([], 2, 115)
  assert.equal(p.count, 100)
  assert.equal(p.monthly_cents, 11500)
  assert.equal(usd(p.monthly_cents), '$115.00')
  assert.equal(buyBatches(p).reduce((a, b) => a + b.count, 0), 100)
})

test('starter set counts what we already have; retired and main numbers do not count', () => {
  const nums = [{ pool: 'bank', state: 'TX', status: 'active' }, { pool: 'bank', state: 'TX', status: 'retired' },
    { pool: 'main', state: 'TX', status: 'active' }, { pool: 'bank', state: 'FL', status: 'active' }, { pool: 'bank', state: 'FL', status: 'active' }]
  const p = starterPlan(nums, 2, 115)
  assert.equal(p.count, 97)
  assert.deepEqual(p.rows.find(r => r.state === 'TX'), { state: 'TX', have: 1, need: 1 })
  assert.equal(p.rows.find(r => r.state === 'FL'), undefined)
  assert.ok(buyBatches(starterPlan([], 7, 115)).every(b => b.count <= 5))
})

test('answer rate, monthly cost, states covered', () => {
  assert.equal(answerRate({ answered7: 19, finished7: 100 }), 19)
  assert.equal(answerRate({ answered7: 0, finished7: 0 }), null)
  assert.equal(monthlyCost(SAMPLE_BANK.numbers, 115), 690)   // P1168: + the unused Tulsa sample
  assert.equal(statesCovered(SAMPLE_BANK.numbers), 3)
})

test('resting shows until when; retired is retired', () => {
  assert.equal(statusOf({ status: 'resting', active: true, rest_until: new Date(Date.now() + 864e5).toISOString() })[0], 'warn')
  assert.equal(statusOf({ status: 'resting', active: true, rest_until: new Date(Date.now() - 1000).toISOString() })[1], 'Active')
  assert.equal(statusOf({ status: 'retired', active: false })[1], 'Retired')
})

test('carrier CSV: one row per number we own, business details, commas quoted', () => {
  const csv = carrierCsv([{ phone: '+12145550101', state: 'TX', status: 'active' }, { phone: '+12145550199', status: 'retired' }],
    { business_name: 'Ohvara', display_name: 'Kinward Protection', call_purpose: 'Calls, follow-ups' }, 75)
  const lines = csv.trim().split('\r\n')
  assert.equal(lines.length, 2)
  assert.ok(lines[0].startsWith('Phone Number,Caller ID Name,Business Name'))
  assert.ok(lines[1].startsWith('+12145550101,KINWARD PROTECT,Ohvara,Kinward Protection'))
  assert.ok(lines[1].includes('"Calls, follow-ups"') && lines[1].endsWith(',TX,75'))
})

// P1163: texts per number and the texting pool.
import { textsNear, textingWord } from './numberBank.js'
test('near the text warning level at 80%, never a cap', () => {
  assert.equal(textsNear({ texts_today: 199 }, 250), false)
  assert.equal(textsNear({ texts_today: 200 }, 250), true)
  assert.equal(textsNear({}, 250), false)
})
test('texting pool line', () => {
  assert.equal(textingWord(null), 'Not checked yet')
  assert.equal(textingWord({ checked_at: 'x', service: false }), 'Messaging Service not found')
  assert.equal(textingWord({ checked_at: 'x', service: true, in_pool: 3, area_code_geomatch: true, sticky_sender: false }),
    '3 in the pool · area code match on · sticky sender off')
  assert.ok(SAMPLE_BANK.numbers.every(n => typeof n.texts_today === 'number' && typeof n.sms_pool === 'boolean'))
})
