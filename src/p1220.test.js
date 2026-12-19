// P1220 — live transfers only with Fresh leads: no switch, no live parts, "Hot leads" tab, Coming soon while closed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { leadsTabsFor, hotTabLabel, cellLine, hoursLine, LIVE_SOON } from './template/liveTransfers1220.js'

const src = f => readFileSync(new URL(`./template/${f}`, import.meta.url), 'utf8')

test('the Hot tab reads "Hot leads" without Fresh leads, the old name with it', () => {
  assert.equal(hotTabLabel(false), 'Hot leads')
  assert.equal(hotTabLabel(true), 'Hot leads & live transfers')
  assert.deepEqual(leadsTabsFor(false).map(t => t[0]), ['all', 'outreach', 'hot'])
  assert.equal(leadsTabsFor(false)[2][1], 'Hot leads')
  assert.equal(LIVE_SOON, 'Coming soon')
})

test('the cell line names live transfers only when they can ring it', () => {
  assert.match(cellLine({ live: true }), /The Dialer and live transfers ring it too\.$/)
  assert.doesNotMatch(cellLine({ live: false }), /live transfer/)
  assert.match(cellLine({ live: false, team: true }), /we know it’s you\.$/)
})

test('every live-transfer switch waits on the Fresh leads product', () => {
  assert.match(src('TemplateFrame.jsx'), /\{has\('leads'\) && <><button type="button" className=\{`fx-ri fx-duty/)
  assert.match(src('m/AHome.jsx'), /\{has\('leads'\) && <LiveRow \/>\}/)
  assert.match(src('findIndex.js'), /if \(has\('leads'\)\) add\(\{ id: 'a-live'/)
  const hot = src('Hot1181.jsx')
  assert.match(hot, /\{live \? <LiveBanner today=\{today\} phone=\{phone\} \/> : !freshOpen && <LiveSoon phone=\{phone\} \/>\}/)
  assert.match(hot, /\{live && history\}/)
})

test('sample: texting is on, and a sample without Leads has no live transfers', () => {
  assert.match(src('dialerSample.js'), /texting_live: true/)
  assert.match(src('data/index.js'), /SAMPLE_LEADS \? seedLeads : seedLeads\.filter\(l => l\.kind !== 'live_call'\)/)
})

test('Booking hours names live transfers only with Fresh leads', () => {
  assert.match(hoursLine(true), /Live transfers don’t follow these hours/)
  assert.doesNotMatch(hoursLine(false), /live transfer/i)
  assert.match(src('screens/Settings.jsx'), /sub=\{hoursLine\(has\('leads'\)\)\}/)
  assert.match(src('m/ASettings.jsx'), /intro\(hoursLine\(hasLive\)\)/)
})
