import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agentOpen, inWeek, noHours, followUpSlot, comingDays, dateOf, clockOf, dayWords } from './lib/callSlots.js'
import { agentDays, teamDays, nextTeamTime, bestTimeOf } from './template/bookReal1274.js'
import { followDays, followUpPick } from './template/agentView.js'
import { clocksBetween } from './lib/callSlots.js'
import { realClock } from './lib/fulReal.js'
import { pageWeek } from '../supabase/functions/athena/cards.js'

const CT = 'America/Chicago', ET = 'America/New_York', PT = 'America/Los_Angeles'
const day = (on, start = '9:00 AM', end = '5:00 PM') => ({ on, start, end })
const NONE = Object.fromEntries(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => [d, day(false)]))
const WEEK = { ...NONE, Mon: day(true), Tue: day(true), Wed: day(true), Thu: day(true), Fri: day(true) }
const CLOCKS = clocksBetween(8 * 60, 20 * 60)
const at = iso => Date.parse(iso)
const FRI_EVE = at('2027-01-08T23:30:00Z') // Friday 5:30 PM Central
const SUN = at('2026-12-27T18:10:00Z') // Sunday 12:10 PM Central
const TUE_AM = at('2026-12-29T15:50:00Z') // Tuesday 9:50 AM Central

test('no hours saved: 8 AM to 8 PM on the person\'s clock, any day; with hours, inside them', () => {
  assert.equal(noHours(NONE), true); assert.equal(noHours(WEEK), false); assert.equal(noHours(null), false)
  const ask = (iso, personTz) => agentOpen(iso, { week: NONE, agentTz: ET, personTz })
  assert.equal(ask('2026-12-29T15:30:00Z', PT), false) // 7:30 AM Pacific
  assert.equal(ask('2026-12-29T16:00:00Z', PT), true) // 8 AM Pacific
  assert.equal(ask('2026-12-30T03:30:00Z', PT), true) // 7:30 PM Pacific
  assert.equal(ask('2026-12-30T04:00:00Z', PT), false) // 8 PM Pacific
  assert.equal(ask('2026-12-27T20:00:00Z', PT), true) // a Sunday
  assert.equal(agentOpen('2026-12-27T20:00:00Z', { week: WEEK, agentTz: CT }), false)
})
test('hours that end at midnight run to the end of the day', () => {
  const late = { ...NONE, Tue: day(true, '9:00 AM', '12:00 AM') }
  assert.equal(inWeek('2026-12-30T05:30:00Z', late, CT), true) // Tue 11:30 PM
  assert.equal(inWeek('2026-12-30T06:00:00Z', late, CT), false)
})
test('Book a call: real days with a time left, today too, never the past, never a blocked day', () => {
  const go = (nowMs, extra = {}) => agentDays({ nowMs, clocks: CLOCKS, tz: CT, agentTz: CT, week: WEEK, ...extra })
  assert.deepEqual(go(TUE_AM).days.slice(0, 2), [['Tue', 20261229], ['Wed', 20261230]])
  const open = go(TUE_AM).slotsOf(20261229).filter(s => s.open)
  assert.equal(open[0].clock, '10:30 AM') // 10:00 is only 10 minutes away
  assert.equal(open.at(-1).clock, '4:30 PM')
  assert.equal(go(FRI_EVE).days[0][1], 20270111) // a Friday evening: Monday is next
  assert.equal(go(SUN).days[0][1], 20261228)
  assert.equal(go(SUN, { week: NONE }).days[0][1], 20261227) // no hours: today, a Sunday, still has time
  assert.ok(!go(SUN, { blocked: ['2026-12-28'] }).days.some(d => d[1] === 20261228))
  assert.deepEqual(go(SUN, { week: { ...NONE, Sat: day(true) }, n: 9 }).days.map(d => d[0]), ['Sat', 'Sat', 'Sat', 'Sat'])
})
test('Book a call: a person in another zone, and two calls too close', () => {
  const p = agentDays({ nowMs: SUN, clocks: CLOCKS, tz: PT, agentTz: ET, week: WEEK, appts: [{ id: 'a', iso: '2026-12-28T18:00:00Z' }] })
  const s = p.slotsOf(20261228)
  assert.equal(s.find(x => x.clock === '2:00 PM').why, 'off') // 5 PM Eastern
  assert.equal(s.find(x => x.clock === '1:30 PM').open, true)
  assert.equal(s.find(x => x.clock === '10:00 AM').why, 'taken')
  assert.equal(s.find(x => x.clock === '10:30 AM').open, true)
  assert.deepEqual(agentDays({ nowMs: SUN, clocks: CLOCKS, tz: null, agentTz: ET, week: WEEK }).slotsOf(20261228), []) // no zone yet
})
test('our team\'s calls: weekdays ahead, their hours in Central, inside the carrier\'s', () => {
  const t = teamDays({ nowMs: SUN, tz: ET })
  assert.deepEqual(t.days.map(d => d[1]), [20261228, 20261229, 20261230, 20261231, 20270101])
  const s = t.slotsOf(20261228)
  assert.equal(s.find(x => x.clock === '8:30 AM').open, false) // 7:30 AM Central
  assert.equal(s.find(x => x.clock === '9:00 AM').open, true)
  const n = nextTeamTime({ nowMs: SUN, tz: ET, window: 'Afternoon' })
  assert.equal(`${dateOf(n.iso, ET)} ${clockOf(n.iso, ET)}`, '2026-12-28 12:00 PM')
  assert.ok(nextTeamTime({ nowMs: SUN, tz: CT, window: 'Evening', carrier: 'Globe Life' }))
})
test('the best time is what the server takes', () => {
  for (const [w, k] of [['Afternoon', 'afternoon'], ['Morning', 'morning'], ['Weekday evenings', 'evening'], ['Any time on weekdays', null]]) assert.equal(bestTimeOf({ window: w }), k)
  assert.equal(bestTimeOf({ time: '3:00 PM' }), 'afternoon')
})
test('Follow up: no hours still finds a time (a weekday), on their clock; days follow the hours', () => {
  const lead = { id: 'l', state: 'CA', city: 'Fresno', best_time: 'Evenings' }
  const now = '2027-01-08T23:10' // a Friday evening, past 8 PM there
  const p = followUpPick(lead, { settings: { timeZone: ET, week: NONE }, now })
  assert.equal(p.at, '2027-01-11T20:00') // Monday 5 PM Pacific, 8 PM Eastern
  const late = followUpPick(lead, { settings: { timeZone: ET, week: NONE }, date: '2027-01-09', time: '10:30 PM', now })
  assert.equal(late.free, true) // 7:30 PM Pacific on a Saturday they picked
  assert.equal(followUpPick(lead, { settings: { timeZone: ET, week: NONE }, date: '2027-01-09', time: '9:00 AM', now }).off, true)
  assert.deepEqual(followDays('2027-01-08T20:30', 3, NONE).map(d => d.at.slice(0, 10)), ['2027-01-09', '2027-01-10', '2027-01-11'])
  assert.deepEqual(followDays('2027-01-08T20:30', 2, WEEK).map(d => d.at.slice(0, 10)), ['2027-01-11', '2027-01-12'])
  assert.deepEqual(followDays('2027-01-08T20:30', 2).map(d => d.at.slice(0, 10)), ['2027-01-11', '2027-01-12'])
  assert.ok(followUpSlot({ from: '2027-01-08T20:30:00Z', agentTz: CT, week: WEEK }))
})
test('Athena reads hours the way the pages do', () => {
  const w = pageWeek({ hours: [{ weekday: 1, start: '09:00:00', end: '17:00:00' }, { weekday: 6, start: '10:00', end: '24:00' }] })
  assert.deepEqual([w.Mon, w.Tue.on, w.Sat], [day(true), false, day(true, '10:00 AM', '12:00 AM')])
  assert.equal(noHours(pageWeek({ hours: [] })), true)
})
test('one loop for the coming days, and real words for a date', () => {
  assert.deepEqual(realClock(SUN, CT).bookDays.map(d => d[1]), [20261228, 20261229, 20261230, 20261231, 20270101])
  assert.equal(comingDays('2026-12-31', 2).length, 2)
  assert.equal(dayWords('2026-12-29T21:00:00Z', CT), 'Tue, Dec 29')
})

test('our own Follow up pick stays 5 minutes ahead, so it can still be saved', () => {
  const at = from => followUpSlot({ from, window: 'afternoon', leadTz: 'America/Chicago', agentTz: 'America/Chicago', week: null })
  assert.notEqual(at('2026-12-28T17:58:00.000Z').iso, '2026-12-28T18:00:00.000Z')
  assert.ok(Date.parse(at('2026-12-28T18:29:30.000Z').iso) - Date.parse('2026-12-28T18:29:30.000Z') >= 300000)
})
