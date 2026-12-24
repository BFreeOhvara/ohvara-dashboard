import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { leaderUrl, shortUrl, shareWords } from './lib/leaderLink1225.js'
import { statusOf } from './lib/tracker1223.js'
import { SAMPLE_TRACKER } from './template/trackerSample1223.js'
import { teamApi } from './lib/team1120.js'
import { sourceOf } from './lib/recruit1210.js'

const NOW = new Date('2026-12-21T15:00:00')
test('the link: the site’s /join/<leader>', () => {
  assert.equal(leaderUrl('nate'), 'https://saintimperialgroup.com/join/nate')
  assert.equal(shortUrl('nate-4f2a9c'), 'saintimperialgroup.com/join/nate-4f2a9c')
  assert.equal(shareWords('nate').url, leaderUrl('nate'))
})
test('a course that hasn’t started is On Track with its date, not "Day -14"', () => {
  const s = statusOf({ step: 'studying', dates: { course_start: '2027-01-04' }, done: {}, carriers: [] }, null, NOW)
  assert.deepEqual([s.status, s.reason], ['on', 'Course starts Mon Jan 4'])
})
test('Recruiting shows where they came from: the leader’s link', () => {
  assert.equal(sourceOf({ source: '/join/nate', utm: { source: 'Nate\'s link', medium: 'leader_link', landing: '/join/nate' } }), 'Nate\'s link')
})
test('the calls the page makes', async () => {
  const seen = []
  const api = teamApi({ rpc: async (fn, a) => { seen.push([fn, a]); return { data: {}, error: null } } }).tracker
  await api.link(); await api.linkSet({ on: false }); await api.linkSet({ reset: true }); await api.linkCall('c1', true)
  assert.deepEqual(seen, [['leader_link', undefined], ['leader_link_set', { p_on: false, p_reset: false }],
    ['leader_link_set', { p_on: null, p_reset: true }], ['leader_link_call', { p_call: 'c1', p_cancel: true }]])
})
test('sample: off, a new address, and the call question goes away once answered', async () => {
  assert.equal((await SAMPLE_TRACKER.linkSet({ on: false })).on, false)
  const l = await SAMPLE_TRACKER.linkSet({ reset: true })
  assert.match(l.slug, /^dana-[0-9a-f]{1,6}$/); assert.equal(l.on, true)
  assert.equal((await SAMPLE_TRACKER.linkCall('lc1', true)).asks.length, 0)
})
test('admins have no link of their own, and the bot’s rules match the page’s', () => {
  const t = readFileSync(new URL('./template/Agents1244.jsx', import.meta.url), 'utf8')
  assert.match(t, /ll\?\.link\?\.leader\s*\?\s*<LeaderLinkSheet/) // only a leader gets the sheet; Admin passes none
  assert.equal(readFileSync(new URL('./lib/tracker1223.js', import.meta.url), 'utf8'), readFileSync(new URL('../ohvara-bot/src/tracker1223.js', import.meta.url), 'utf8'))
})
