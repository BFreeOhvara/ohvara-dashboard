// P1223: the Tracker's daily line: off by default, 9 AM Central, once, no names, quiet when there's nothing to say.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runTracker, trackerText, trackerDue, TRACKER_LINK } from '../src/trackerDaily.js'

const nine = Date.parse('2026-12-21T09:05:00-06:00')
const people = [
  { id: '1', name: 'Tasha Greene', step: 'studying', dates: { course_start: '2026-12-01' } },
  { id: '2', name: 'Malik Osborne', step: 'studying', dates: { course_start: '2026-12-20' } },
  { id: '3', name: 'Gone Person', step: 'studying', dates: { course_start: '2026-11-01' }, out: 'left' },
]
function fake(answer, state = {}) {
  const posts = []
  return { posts, state, team: () => null, post: async t => { posts.push(t) },
    rpc: async (fn, a) => (fn === 'team_bot_state_get' ? state[a.p_key] || null : fn === 'team_bot_state_put' ? void (state[a.p_key] = a.p_value) : fn === 'team_bot_tracker' ? answer : null) }
}
test('switched off: nothing is posted or marked', async () => { const io = fake(null); await runTracker(nine, io); assert.deepEqual(io.posts, []); assert.deepEqual(io.state, {}) })
test('on: one line, once a day, no names', async () => {
  const io = fake({ rules: {}, people })
  await runTracker(nine, io); await runTracker(nine + 60000, io)
  assert.deepEqual(io.posts, [`1 agent needs a look: ${TRACKER_LINK}`])
})
test('only in the 9 AM Central hour', async () => {
  const io = fake({ rules: {}, people })
  await runTracker(nine - 3600000, io); await runTracker(nine + 3600000, io)
  assert.deepEqual(io.posts, []); assert.equal(trackerDue(nine, '2026-12-21'), null)
})
test('nothing to say: no post, done for the day', async () => {
  const io = fake({ rules: {}, people: [people[1]] })
  await runTracker(nine, io); assert.deepEqual(io.posts, []); assert.equal(io.state.tracker_daily.date, '2026-12-21')
})
test('Discord down: not marked, so it tries again', async () => {
  const io = fake({ rules: {}, people }); io.post = async () => { throw new Error('down') }
  await assert.rejects(runTracker(nine, io)); assert.deepEqual(io.state, {})
})
test('days are Central days, not the server\'s UTC days', () => {
  // last deal 8 PM CT Dec 14 (= Dec 15 UTC): 7 Central days on Dec 21 → Watch
  assert.equal(trackerText({ rules: {}, people: [{ id: '1', name: 'A B', step: 'selling', sales: { last: '2026-12-15T02:00:00+00:00' } }] }, new Date(nine)), `1 agent needs a look: ${TRACKER_LINK}`)
})
