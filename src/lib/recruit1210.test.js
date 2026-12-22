import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stageWord, stageTone, pathWord, sourceOf, sourceKey, phoneShown, phoneMasked, filterApps, stageCounts, newCount, sourceOptions, canInvite, logWords, rosterSplit, rosterTotals } from './recruit1210.js'
import { teamTabsFor, teamTabFor } from './team1120.js'

const apps = [
  { id: 1, stage: 'new', path: 'licensed', utm: { source: 'facebook', campaign: 'dec' }, assigned_to: null },
  { id: 2, stage: 'contacted', path: 'team', utm: {}, source: '/leaders?x=1', assigned_to: 'me' },
  { id: 3, stage: 'joined', path: 'getting_licensed', utm: { source: 'tiktok' }, status: 'pending', invited: false },
  { id: 4, stage: 'not_fit', path: 'licensed', utm: {}, status: 'declined' },
]

test('P1210 words', () => {
  assert.equal(stageWord('not_fit'), 'Not a fit')
  assert.equal(stageWord('???'), 'New')
  assert.equal(stageTone('new'), 'warn'); assert.equal(stageTone('joined'), 'green'); assert.equal(stageTone('interview'), 'blue')
  assert.equal(pathWord('team'), 'Leads a team'); assert.equal(pathWord(null, false), 'Getting licensed')
  assert.equal(sourceOf(apps[0]), 'facebook · dec'); assert.equal(sourceOf(apps[1]), 'Website /leaders'); assert.equal(sourceOf({}), 'Website')
  assert.equal(sourceKey(apps[1]), 'website')
  assert.equal(phoneShown('+15125550101'), '(512) 555-0101')
  assert.equal(phoneMasked('0101'), '(•••) •••-0101'); assert.equal(phoneMasked(null), 'Hidden number')
  assert.equal(logWords({ kind: 'stage', from: 'new', to: 'interview' }), 'New → Interview')
})

test('P1210 filters, counts, badge', () => {
  assert.deepEqual(filterApps(apps).map(a => a.id), [1, 2])
  assert.deepEqual(filterApps(apps, { stage: 'all', path: 'licensed' }).map(a => a.id), [1, 4])
  assert.deepEqual(filterApps(apps, { stage: 'all', source: 'website' }).map(a => a.id), [2, 4])
  assert.deepEqual(filterApps(apps, { stage: 'all', mine: 'me' }).map(a => a.id), [2])
  const c = stageCounts(apps)
  assert.equal(c.open, 2); assert.equal(c.all, 4); assert.equal(c.not_fit, 1)
  assert.equal(newCount(apps), 1)
  assert.deepEqual(sourceOptions(apps), ['facebook', 'tiktok', 'website'])
  assert.equal(canInvite(apps[2]), true); assert.equal(canInvite({ ...apps[2], invited: true }), false); assert.equal(canInvite(apps[0]), false)
})

test('P1210 roster: missing names first, totals', () => {
  const r = rosterSplit([{ named: true, month: { ap: 100, deals: 1 } }, { named: false, month: { ap: 50, deals: 2 } }])
  assert.equal(r.missing.length, 1); assert.equal(r.all.length, 2)
  assert.deepEqual(rosterTotals(r.all, 'month'), { ap: 150, deals: 3 })
})

test('P1210 Recruiting tab: house team leaders only; ?tab=recruiting lands on it', () => {
  assert.deepEqual(teamTabsFor(true, true).map(t => t[0]), ['agents', 'tracker', 'board', 'recruit', 'pays'])
  assert.deepEqual(teamTabsFor(false, true).map(t => t[0]), ['agents', 'tracker', 'board', 'recruit'])
  assert.deepEqual(teamTabsFor(true, false).map(t => t[0]), ['agents', 'board', 'pays'])
  assert.deepEqual(teamTabFor('recruiting'), { tab: 'recruit' })
})
