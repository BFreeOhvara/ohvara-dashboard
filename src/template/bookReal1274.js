// P1274 — a real account's days and times to book on (Book a call, and a call for our team). Pure and node-tested.
// The rules are lib/callSlots.js's; the day keys are the VA desk's (lib/fulReal.js, yyyymmdd), so SlotPick reads both.
import { agentSlots, comingDays, dateOf, isWeekday, vaSlots, windowKey, windowOfMinute, clockMin, WINDOWS, DEFAULT_WINDOW } from '../lib/callSlots.js'
import { dateOfKey, dayChips, keyOfDate, DEFAULT_TZ } from '../lib/fulReal.js'
import { sampleSlots } from './carriers.js'

const soonest = (nowMs, min) => new Date(nowMs + min * 60000).toISOString()

// The agent's own calendar: the next `n` days with a time in their hours (today too, while there's time left), and the
// slots of a day. No zone for the person yet: the days show, the times wait for it. The server wants 15 minutes ahead.
export function agentDays({ nowMs, clocks, tz, agentTz, week, blocked = [], appts = [], n = 7 }) {
  const zone = tz || agentTz, from = soonest(nowMs, 15)
  const at = date => agentSlots({ date, clocks, clientTz: zone, agentTz, week, blocked, appts, from })
  const dates = comingDays(dateOf(from, zone), n, d => at(d).some(s => s.why !== 'off'), 28)
  const first = dates.find(d => at(d).some(s => s.open)) || dates[0]
  return { days: dayChips(dates), first: first ? keyOfDate(first) : null, slotsOf: key => (tz && key ? at(dateOfKey(key)) : []) }
}

// Our team's calls (a cancellation or a service call): weekdays, 8 AM to 6 PM Central, inside the old carrier's hours
// when there is one. We don't know who will be free, so no name is given. The server wants 30 minutes ahead.
const TEAM = [{ id: 'team', name: 'Our team', tz: DEFAULT_TZ }]
export function teamDays({ nowMs, tz, carrier = null, n = 5 }) {
  const zone = tz || DEFAULT_TZ, from = soonest(nowMs, 30)
  const at = date => vaSlots({ date, clocks: sampleSlots(date, zone, carrier), clientTz: zone, team: TEAM }).map(s => (s.iso < from ? { ...s, open: false, va: null, why: 'off' } : s))
  const dates = comingDays(dateOf(from, zone), n, d => isWeekday(d) && at(d).some(s => s.open), 28)
  return { days: dayChips(dates), first: dates[0] ? keyOfDate(dates[0]) : null, slotsOf: key => (tz && key ? at(dateOfKey(key)) : []) }
}
// The next open time for our team in the window they asked for (else the next open time at all): { iso, clock } or null.
export function nextTeamTime({ nowMs, tz, window, carrier = null }) {
  if (!tz) return null
  const want = WINDOWS[windowKey(window) || DEFAULT_WINDOW].key, { days, slotsOf } = teamDays({ nowMs, tz, carrier, n: 10 })
  const open = days.flatMap(([, key]) => slotsOf(key).filter(s => s.open))
  return open.find(s => windowOfMinute(clockMin(s.clock)) === want) || open[0] || null
}

// What the server takes as the best time (morning, afternoon, evening) from an exact time or the words picked.
export const bestTimeOf = ({ window = null, time = null }) => (time ? windowOfMinute(clockMin(time)) : null) || windowKey(window)
