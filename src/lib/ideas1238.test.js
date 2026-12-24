import test from 'node:test'
import assert from 'node:assert/strict'
import { STATUS, TABS, careWords, dailyNote, inTab, sortIdeas, takeOf, wantWords } from './ideas1238.js'

const i = (id, take, p = {}) => ({ id, take, status: 'new', sent: '2026-11-01', also: [], ...p })
test('strongest first, then most wanted, then longest waiting', () => {
  const l = [i('a', 'weak'), i('b', 'strong', { sent: '2026-11-02' }), i('c', 'strong'), i('d', 'worth'), i('e', 'strong', { sent: '2026-11-03', also: [{}] })]
  assert.deepEqual(sortIdeas(l).map(x => x.id), ['e', 'c', 'b', 'd', 'a'])
})
test('every status has a tab and words for both sides', () => {
  for (const s of Object.values(STATUS)) { assert.ok(TABS.some(t => t.key === s.tab)); assert.ok(s.admin && s.leader) }
  assert.deepEqual(inTab([i('a', 'weak', { status: 'live' }), i('b', 'weak')], 'decide').map(x => x.id), ['b'])
})
test('the daily note counts only undecided ideas, and says nothing when there are none', () => {
  assert.equal(dailyNote([i('a', 'strong'), i('b', 'weak'), i('c', 'worth')]), '3 new ideas, 1 strong')
  assert.equal(dailyNote([i('a', 'weak')]), '1 new idea')
  assert.equal(dailyNote([i('a', 'strong', { status: 'approved' })]), null)
})
test('careful areas always say he will be asked again', () => {
  assert.equal(careWords([]), ''); assert.match(careWords(['money', 'texts']), /^It touches money and texts or emails to people, so you’ll be asked again/)
  assert.equal(wantWords(i('a', 'weak')), ''); assert.equal(takeOf('nonsense').key, 'unsure')
})
