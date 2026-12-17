// P1187 — more than one Team Leader: which buttons a leader gets on each roster row, the owner-only tab, the tags.
import test from 'node:test'
import assert from 'node:assert/strict'
import { leaderActions, leaderWord, teamTabsFor, isOwnerView, isOwnerRow } from './team1120.js'

test('the owner and yourself get no buttons', () => {
  assert.deepEqual(leaderActions({ leader: true, owner: true }), { make: false, unmake: false, remove: false })
  assert.deepEqual(leaderActions({ leader: true, owner: false, you: true }), { make: false, unmake: false, remove: false })
  assert.deepEqual(leaderActions({ leader: false, you: true }), { make: false, unmake: false, remove: false })
})
test('a member can be made a leader or removed; a co-leader can lose the role or be removed', () => {
  assert.deepEqual(leaderActions({ leader: false, owner: false }), { make: true, unmake: false, remove: true })
  assert.deepEqual(leaderActions({ leader: true, owner: false }), { make: false, unmake: true, remove: true })
})
test('a server before migration 342 (no owner flags): the leader is the owner', () => {
  assert.equal(isOwnerRow({ leader: true }), true)
  assert.deepEqual(leaderActions({ leader: true }), { make: false, unmake: false, remove: false })
  assert.equal(isOwnerView({ role: 'leader' }), true)
  assert.equal(isOwnerView({ owner: false }), false)
})
test('what the team pays for is the owner\'s tab only', () => {
  assert.deepEqual(teamTabsFor(true).map(t => t[0]), ['agents', 'board', 'pays'])
  assert.deepEqual(teamTabsFor(false).map(t => t[0]), ['agents', 'board'])
})
test('tags: an agency owner is Owner; every other leader is a Team Leader; members get none', () => {
  assert.equal(leaderWord({ leader: true, owner: true }, false), 'Owner')
  assert.equal(leaderWord({ leader: true, owner: true }, true), 'Team Leader')
  assert.equal(leaderWord({ leader: true, owner: false }, false), 'Team Leader')
  assert.equal(leaderWord({ leader: false }, true), null)
})
