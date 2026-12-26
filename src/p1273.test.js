// P1273: a page says "done" only after the database said yes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { scheduleOf, workdaysOn } from './lib/fulReal.js'
import { readFileSync } from 'node:fs'
import { whyNot, nameList } from './lib/saveWords.js'
import { toClient } from './lib/agentReal.js'
import { dueCheck, clientStatusOf } from './lib/clientCheck.js'
import { behind } from '../scripts/robot/behind.mjs'

test('P1273: why it didn’t save, in plain words or the server’s own', () => {
  assert.equal(whyNot({ message: 'TypeError: Failed to fetch' }), 'Check your internet and try again.')
  assert.equal(whyNot({ message: 'Load failed' }), 'Check your internet and try again.')
  assert.equal(whyNot({ code: '57014', message: 'canceling statement due to statement timeout' }), 'It took too long. Try again.')
  assert.equal(whyNot({ message: 'This client is closed.' }), 'This client is closed.')
  assert.equal(whyNot({ message: 'One of these checks already moved on' }), 'One of these checks already moved on.')
  assert.equal(nameList(['Ann Lee']), 'Ann Lee')
  assert.equal(nameList(['Ann Lee', 'Bo Ray']), 'Ann Lee and Bo Ray')
  assert.equal(nameList(['A', 'B', 'C', 'D', 'E']), 'A, B and 3 more')
})

test('P1273: a real client carries what the monthly check reads, and an ended policy is never asked about', () => {
  const p = { id: 'p', client_first_name: 'Ann', client_last_name: 'Lee', created_at: '2026-10-01T12:00:00Z', draft_day: 10, check_from: '2026-11-01', checked_through: null, fulfillment_assigned: true }
  const c = toClient(p, { stage: 'active' })
  assert.equal(dueCheck(c, '2026-12-26')?.draft, '2026-12-10')
  assert.equal(c.team_works, true)
  assert.equal(dueCheck(toClient(p, { stage: 'ended' }), '2026-12-26'), null)
  assert.equal(clientStatusOf(toClient({ ...p, fixing_reason: 'lapsed' }, { stage: 'active' }), '2026-12-26'), 'working')
  assert.equal(clientStatusOf(toClient({ ...p, closed_at: '2026-12-01' }, { stage: 'active' }), '2026-12-26'), 'closed')
  assert.equal(toClient({ ...p, fulfillment_assigned: false }, null).team_works, false)
  const cols = /const POLICY_COLS = '([^']+)'/.exec(readFileSync(new URL('./hooks/agentRealData.js', import.meta.url), 'utf8'))[1]
  for (const col of ['check_from', 'checked_through', 'fixing_reason', 'fixing_since', 'closed_at', 'fulfillment_assigned']) assert.ok(cols.split(', ').includes(col), col)
})

test('P1273: no button on a real account has nothing behind it', () => assert.deepEqual(behind(), []))

test('an open save call is on the VA calendar, today when it is late, and can be started any time', () => {
  const tz = 'America/Chicago', now = Date.parse('2026-12-28T16:00:00Z')
  const t = (id, due_at, x = {}) => ({ id, kind: 'lapse_save', due: 'today', due_at, name: 'Ann Lee', agent: 'Dana', real: true, ...x })
  const got = scheduleOf({ tasks: [t('late', '2026-12-24T23:00:00Z'), t('next', '2026-12-29T23:00:00Z'), t('gone', '2026-12-29T23:00:00Z', { due: 'done' }), t('other', '2026-12-29T23:00:00Z', { kind: 'packet_check' })] }, tz, now)
  assert.deepEqual(got.map(i => [i.ref, i.day, i.time, i.anytime]), [['late', 20261228, '5:00 PM', true], ['next', 20261229, '5:00 PM', true]])
})
test('the next try is a working day later at the same time', () => {
  assert.equal(workdaysOn(Date.parse('2026-12-24T23:00:00Z'), 1, 'America/Chicago'), '2026-12-25T23:00:00.000Z')
  assert.equal(workdaysOn(Date.parse('2026-12-25T23:00:00Z'), 1, 'America/Chicago'), '2026-12-28T23:00:00.000Z')
  assert.equal(workdaysOn(Date.parse('2026-12-24T23:00:00Z'), 3, 'America/Chicago'), '2026-12-29T23:00:00.000Z')
})
