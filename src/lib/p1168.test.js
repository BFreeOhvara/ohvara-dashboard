// P1168 — the agent's list line before its first text, and Admin › Numbers' list buys.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startsLine, listStatusOf } from './reactivation.js'
import { planWord, itemLabel, unusedCount, SAMPLE_BANK, ITEM_WORD } from './numberBank.js'

const now = new Date(2026, 11, 13, 19, 0)                 // Sunday 7 PM: uploaded tonight
const tomorrow9 = new Date(2026, 11, 14, 9, 0).toISOString()

test('uploaded at 7 PM: "Getting your local numbers ready · Starts tomorrow at 9 AM", then "Texting"', () => {
  const l = { status: 'working', starts_at: tomorrow9, numbers_ready: false }
  assert.equal(startsLine(l, now), 'Getting your local numbers ready · Starts tomorrow at 9 AM')
  assert.deepEqual(listStatusOf(l, true, now), ['blue', 'Getting ready'])
  assert.equal(startsLine({ ...l, numbers_ready: true }, now), 'Starts tomorrow at 9 AM')
  assert.equal(startsLine({ ...l, starts_at: null }, now), null)                 // texting has begun
  assert.deepEqual(listStatusOf({ status: 'working' }, true, now), ['green', 'Texting'])
  assert.equal(startsLine({ ...l, starts_at: new Date(2026, 11, 16, 9).toISOString() }, now), 'Getting your local numbers ready · Starts Wednesday at 9 AM')
  assert.equal(startsLine({ ...l, status: 'draft' }, now), null)
})

test('a lead type that isn\'t approved yet still says so first', () => {
  assert.deepEqual(listStatusOf({ status: 'working', starts_at: tomorrow9 }, false, now), ['blue', 'Texts start once approved'])
})

test('list buys: status words, item labels, unused count', () => {
  assert.deepEqual(planWord({ status: 'cap' }), ['warn', 'Waiting on the cap'])
  assert.deepEqual(planWord({ status: 'low_balance' }), ['rose', 'Top up Twilio'])
  assert.equal(itemLabel({ kind: 'area', area_code: '713', state: 'TX' }), '713 TX')
  assert.equal(itemLabel({ kind: 'state', state: 'GA' }), 'GA (state)')
  assert.equal(ITEM_WORD.covered, 'have it')
  assert.equal(unusedCount(SAMPLE_BANK.numbers), 1)
  assert.ok(SAMPLE_BANK.list_buys.every(p => p.items.filter(i => i.kind === 'area').length <= 8))
})
