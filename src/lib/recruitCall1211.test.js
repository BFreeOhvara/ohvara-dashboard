import { test } from 'node:test'
import assert from 'node:assert/strict'
import { callState, ownerLine, nextAction, needsOutcome, callLook, callForApp, needsTime, gridHours, myAsk, asksToMe } from './recruitCall1211.js'

const NOW = Date.parse('2026-12-18T20:00:00Z')
const later = { id: 'c1', at: '2026-12-19T20:30:00Z', minutes: 15, owner_id: null, app: { id: 'a1' }, requests: [] }
const minOf = t => { const m = /(\d+):(\d+)\s*(AM|PM)/.exec(t || ''); return m ? ((Number(m[1]) % 12) + (m[3] === 'PM' ? 12 : 0)) * 60 + Number(m[2]) : NaN }

test('whose call: open, mine, theirs, in words', () => {
  assert.equal(callState(later, 'me'), 'open')
  assert.equal(ownerLine(later, 'me'), 'Nobody has it yet')
  assert.equal(ownerLine({ ...later, owner_id: 'me' }, 'me'), 'Yours')
  assert.equal(ownerLine({ ...later, owner_id: 'n', owner_name: 'Nate Hester' }, 'me'), 'Nate’s call')
})

test('what I can do: accept, request, asked, answer, outcome', () => {
  assert.equal(nextAction(later, 'me', NOW), 'accept')
  const nates = { ...later, owner_id: 'n', owner_name: 'Nate' }
  assert.equal(nextAction(nates, 'me', NOW), 'request')
  assert.equal(nextAction({ ...nates, requests: [{ id: 'q', from_id: 'me' }] }, 'me', NOW), 'asked')
  assert.equal(myAsk({ ...nates, requests: [{ id: 'q', from_id: 'me' }] }, 'me').id, 'q')
  const mine = { ...later, owner_id: 'me', requests: [{ id: 'q', from_id: 'r', from_name: 'Roos' }] }
  assert.equal(nextAction(mine, 'me', NOW), 'answer')
  assert.equal(asksToMe(mine, 'me').length, 1)
  assert.equal(asksToMe(nates, 'me').length, 0)
  assert.equal(nextAction({ ...later, owner_id: 'me' }, 'me', NOW), 'none')
})

test("How did it go: after it starts, not done, mine or nobody's", () => {
  const past = { ...later, at: '2026-12-18T19:00:00Z' }
  assert.equal(needsOutcome(past, 'me', NOW), true)
  assert.equal(nextAction({ ...past, owner_id: 'me' }, 'me', NOW), 'outcome')
  assert.equal(needsOutcome({ ...past, owner_id: 'n' }, 'me', NOW), false)
  assert.equal(nextAction({ ...past, owner_id: 'n' }, 'me', NOW), 'none')
  assert.equal(needsOutcome({ ...past, outcome: 'next' }, 'me', NOW), false)
  assert.equal(needsOutcome(later, 'me', NOW), false)
})

test("calendar look: violet; someone else's greyed; the dot while it needs a result", () => {
  assert.deepEqual(callLook(later, 'me', NOW), { tone: 'violet', done: false, mark: false })
  assert.equal(callLook({ ...later, owner_id: 'n' }, 'me', NOW).done, true)
  assert.equal(callLook({ ...later, at: '2026-12-18T19:00:00Z' }, 'me', NOW).mark, true)
})

test('Recruiting card: the call, or Needs a time', () => {
  assert.equal(callForApp([later], 'a1').id, 'c1')
  assert.equal(callForApp([later], 'zz'), null)
  assert.equal(needsTime({ stage: 'new', status: 'pending' }, null), true)
  assert.equal(needsTime({ stage: 'new', status: 'pending' }, later), false)
  assert.equal(needsTime({ stage: 'contacted', status: 'pending' }, null), false)
})

test('grid hours stretch to fit a 6:45 PM call', () => {
  assert.deepEqual(gridHours([{ time: '2:00 PM' }], minOf), [9, 18])
  assert.deepEqual(gridHours([{ time: '5:45 PM', mins: 15 }], minOf), [9, 18])
  assert.deepEqual(gridHours([{ time: '6:30 PM', mins: 15, kind: 'recruit' }], minOf), [9, 20])
  assert.deepEqual(gridHours([{ time: '7:30 AM', mins: 15 }], minOf), [7, 18])
})
