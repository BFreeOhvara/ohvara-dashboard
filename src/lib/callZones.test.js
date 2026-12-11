// P1136 — the Dialer's time-zone panel math: rows in the agent's own time, "your best time", the next-open line.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { zoneRows, bestTime, nextOpenWords, nobodyLine, rowOf, DEFAULT_RULES } from './callZones.js'

const T = iso => Date.parse(iso)
const hours = (rows) => Object.fromEntries(rows.map(r => [r.label, r.hours]))
const words = (rows) => Object.fromEntries(rows.map(r => [r.label, r.word]))

// Tuesday Dec 8 2026, 12:00 PM Central (18:00 UTC), winter.
const NOON_CT = T('2026-12-08T18:00:00Z')

test('a Central agent sees every zone in Central time', () => {
  const r = zoneRows(DEFAULT_RULES, NOON_CT, 'America/Chicago')
  assert.deepEqual(hours(r), {
    Eastern: '7:00 AM–8:00 PM', Central: '8:00 AM–9:00 PM', Mountain: '9:00 AM–10:00 PM', Pacific: '10:00 AM–11:00 PM',
  })
  assert.deepEqual(words(r), { Eastern: 'Open now', Central: 'Open now', Mountain: 'Open now', Pacific: 'Open now' })
  assert.equal(bestTime(r, 'America/Chicago').text, '10:00 AM–8:00 PM')
})

test('Eastern, Mountain and Pacific agents', () => {
  assert.equal(zoneRows(DEFAULT_RULES, NOON_CT, 'America/New_York')[3].hours, '11:00 AM–12:00 AM')
  assert.equal(bestTime(zoneRows(DEFAULT_RULES, NOON_CT, 'America/New_York'), 'America/New_York').text, '11:00 AM–9:00 PM')
  assert.equal(bestTime(zoneRows(DEFAULT_RULES, NOON_CT, 'America/Denver'), 'America/Denver').text, '9:00 AM–7:00 PM')
  const pt = zoneRows(DEFAULT_RULES, NOON_CT, 'America/Los_Angeles')
  assert.equal(pt[0].hours, '5:00 AM–6:00 PM')
  assert.equal(bestTime(pt, 'America/Los_Angeles').text, '8:00 AM–6:00 PM')
})

test('Arizona agent: no daylight time, so summer and winter differ', () => {
  const winter = zoneRows(DEFAULT_RULES, NOON_CT, 'America/Phoenix')
  assert.equal(winter[0].hours, '6:00 AM–7:00 PM')
  const summer = zoneRows(DEFAULT_RULES, T('2026-07-08T18:00:00Z'), 'America/Phoenix')
  assert.equal(summer[0].hours, '5:00 AM–6:00 PM') // Eastern 8 AM EDT = 5 AM in Phoenix
  assert.equal(summer[3].hours, '8:00 AM–9:00 PM') // Pacific matches Arizona in summer
  assert.equal(bestTime(summer, 'America/Phoenix').text, '8:00 AM–6:00 PM')
  // In summer Arizona opens an hour after Denver: the Mountain row says some states are shorter.
  assert.equal(summer[2].someShorter, true)
})

test('DST change days', () => {
  // Spring forward, Sun Mar 8 2026, 3 PM Central: every zone has already switched.
  const spring = zoneRows(DEFAULT_RULES, T('2026-03-08T20:00:00Z'), 'America/Chicago')
  assert.equal(spring[0].hours, '7:00 AM–8:00 PM')
  assert.equal(spring[3].hours, '10:00 AM–11:00 PM')
  // Fall back, Sun Nov 1 2026, Phoenix agent: Eastern is on standard time again (8 AM EST = 6 AM MST).
  const fall = zoneRows(DEFAULT_RULES, T('2026-11-01T18:00:00Z'), 'America/Phoenix')
  assert.equal(fall[0].hours, '6:00 AM–7:00 PM')
  assert.equal(fall[3].hours, '9:00 AM–10:00 PM')
})

test('open, opens at, closed', () => {
  // 6:30 AM Central: nobody is open yet.
  const early = zoneRows(DEFAULT_RULES, T('2026-12-08T12:30:00Z'), 'America/Chicago')
  assert.deepEqual(words(early), { Eastern: 'Opens at 7:00 AM', Central: 'Opens at 8:00 AM', Mountain: 'Opens at 9:00 AM', Pacific: 'Opens at 10:00 AM' })
  // 8:30 PM Central: Eastern shut at 8, the rest are open.
  const late = zoneRows(DEFAULT_RULES, T('2026-12-09T02:30:00Z'), 'America/Chicago')
  assert.deepEqual(words(late), { Eastern: 'Closed', Central: 'Open now', Mountain: 'Open now', Pacific: 'Open now' })
})

test('stricter states show a note, the row keeps the usual hours', () => {
  const r = zoneRows(DEFAULT_RULES, NOON_CT, 'America/Chicago')
  assert.equal(r[0].someShorter, true) // FL, MD 8 PM
  assert.equal(r[1].someShorter, true) // OK 8 PM, TX 9 AM
  assert.equal(r[3].someShorter, true) // WA 8 PM
  assert.equal(r[0].hours, '7:00 AM–8:00 PM')
  // A list of rules with no stricter state: no note.
  const plain = DEFAULT_RULES.filter(x => !['FL', 'MD', 'WA', 'OK', 'TX'].includes(x.state))
  assert.equal(zoneRows(plain, NOON_CT, 'America/Chicago').some(x => x.someShorter), false)
})

test('the next-open line', () => {
  const tz = 'America/Chicago'
  const early = T('2026-12-08T12:30:00Z')
  const rows = zoneRows(DEFAULT_RULES, early, tz)
  assert.equal(nobodyLine(null, rows, early, tz), 'No one on your list can be called right now. Eastern opens at 7:00 AM.')
  // From the server: the next waiting person is in California tomorrow at 8 AM Pacific.
  const h = { rules: DEFAULT_RULES, next_open: '2026-12-09T16:00:00Z', next_state: 'CA' }
  assert.equal(nextOpenWords(h, rows, early, tz), 'Pacific opens tomorrow at 10:00 AM')
  // After everyone shuts: the east, tomorrow.
  const night = T('2026-12-09T05:30:00Z')
  assert.equal(nextOpenWords(null, zoneRows(DEFAULT_RULES, night, tz), night, tz), 'Eastern opens tomorrow at 7:00 AM')
  // Nothing known: just the first sentence.
  assert.equal(nobodyLine({ next_open: '2026-12-01T00:00:00Z', next_state: 'TX' }, rows, early, tz), 'No one on your list can be called right now.')
  assert.equal(nextOpenWords({ waiting: 0 }, rows, early, tz), null)
})

test('P1143: already called today says so, not calling hours', () => {
  const tz = 'America/Chicago'
  const noon = T('2026-12-11T18:26:00Z') // Fri 12:26 PM Central, Texas is open
  const h = { rules: DEFAULT_RULES, next_open: '2026-12-12T16:00:00Z', next_state: 'TX', waiting: 1 }
  const rows = zoneRows(DEFAULT_RULES, noon, tz)
  assert.equal(nobodyLine(h, rows, noon, tz), 'No one on your list can be called right now. Everyone ready was already called today. Next tries start tomorrow at 10:00 AM.')
  // Texas closed for the night: that's calling hours.
  const late = T('2026-12-12T03:30:00Z') // Fri 9:30 PM Central
  assert.equal(nextOpenWords(h, zoneRows(DEFAULT_RULES, late, tz), late, tz), 'Central opens tomorrow at 10:00 AM')
})

test('rowOf', () => {
  assert.equal(rowOf('America/Detroit'), 'eastern')
  assert.equal(rowOf('America/Boise'), 'mountain')
  assert.equal(rowOf('America/Phoenix'), 'mountain')
  assert.equal(rowOf('Pacific/Honolulu'), null)
})
