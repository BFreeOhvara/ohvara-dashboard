import test from 'node:test'
import assert from 'node:assert/strict'
import { LEADER, STEPS, stepOf, wantWords, ON_THE_LIST, IDEA_NOTES } from './ideas1238.js'
import { scenes38, TEAM_IDEAS } from '../template/athenaScenes1238.js'

const S = scenes38({ you: text => ({ role: 'you', text, cards: [] }), her: (text, ...cards) => ({ role: 'athena', text, cards }), show: (title, rows, yes, x) => ({ title, rows, yes, ...x }), done: (who, what) => ({ who, what }), go: (...l) => ({ l }) })
const all = JSON.stringify([S, TEAM_IDEAS, IDEA_NOTES, LEADER, STEPS, ON_THE_LIST])
test('nobody at Ohvara is named to a leader, and nothing is graded', () => {
  assert.doesNotMatch(all, /brayden|jordan|raven|my take|strong|worth it|not sure|weak|\brisk|worry|send it anyway/i)
})
test('a read-back is a title and two lines, with That’s it, and at most two questions before it', () => {
  const read = Object.entries(S).filter(([, l]) => l.at(-1)?.cards?.[0]?.then); assert.equal(read.length, 3)
  for (const [k, l] of read) {
    const c = l.at(-1).cards[0]; assert.equal(c.yes, 'That’s it', k); assert.equal(c.rows.length, 0, k); assert.equal(c.lines.length, 2, k); assert.equal(c.then, ON_THE_LIST, k)
    assert.ok(l.slice(0, -1).filter(m => m.role === 'athena').length <= 2, k)
  }
})
test('every status reads as a step or in plain words; not now always has a reason', () => {
  assert.deepEqual(['new', 'queued', 'live'].map(stepOf), [0, 1, 2]); assert.equal(stepOf('not_now'), -1); assert.equal(stepOf('question'), -1)
  for (const i of TEAM_IDEAS) { assert.ok(LEADER[i.status], i.id); if (i.status === 'not_now') assert.ok(i.say) }
  assert.equal(wantWords(1), ''); assert.equal(wantWords(2), '2 of you want this')
})
