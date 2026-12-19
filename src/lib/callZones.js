// P1136 (Brayden, Dec 8) — the Dialer's time-zone panel: "on the corner of the dial page, it just says like the time
// zones and what times are allowed to call them... Mountain, Pacific, Central, Eastern... and then your best time."
// Pure math, no React. Rules are state_call_rules rows (my_dialer_hours, migration 312); every time is shown in the
// agent's own zone. The server enforces the same rules (call_window_ok); this only says them out loud.
import { zonedTimeToUtcIso, zonedDateStr } from './timezones.js'
import { US_STATES } from './usStates.js'

export const ZONES = [
  { key: 'eastern', label: 'Eastern', tz: 'America/New_York' },
  { key: 'central', label: 'Central', tz: 'America/Chicago' },
  { key: 'mountain', label: 'Mountain', tz: 'America/Denver' },
  { key: 'pacific', label: 'Pacific', tz: 'America/Los_Angeles' },
]

// Which row an IANA zone belongs to (null = Alaska, Hawaii, Puerto Rico: not on the panel).
export function rowOf(tz = '') {
  if (/^America\/(New_York|Detroit|Indiana\/(Indianapolis|Vincennes|Winamac|Marengo|Petersburg|Vevay)|Kentucky\/|Toronto)/.test(tz)) return 'eastern'
  if (/^America\/(Chicago|Menominee|North_Dakota\/|Indiana\/(Knox|Tell_City))/.test(tz)) return 'central'
  if (/^America\/(Denver|Boise|Phoenix)/.test(tz)) return 'mountain'
  if (/^America\/Los_Angeles/.test(tz)) return 'pacific'
  return null
}

// The seeded rules (migration 236) for when my_dialer_hours isn't there yet (sample, or before 312 is applied).
const STRICT = {
  FL: { tz: ['America/New_York', 'America/Chicago'], start: '08:00', end: '20:00' },
  MD: { tz: ['America/New_York'], start: '08:00', end: '20:00' },
  OK: { tz: ['America/Chicago'], start: '08:00', end: '20:00' },
  WA: { tz: ['America/Los_Angeles'], start: '08:00', end: '20:00' },
  TX: { tz: ['America/Chicago', 'America/Denver'], start: '09:00', end: '21:00', sun_start: '12:00', sun_end: '21:00' },
}
const HOME = {
  Eastern: 'CT DE DC GA ME MA NH NJ NY NC OH PA RI SC VT VA WV MI IN KY',
  Central: 'AL AR IL IA KS LA MN MS MO NE ND SD TN WI',
  Mountain: 'AZ CO ID MT NM UT WY',
  Pacific: 'CA NV OR',
}
export const DEFAULT_RULES = Object.entries(HOME).flatMap(([label, states]) => {
  const tz = ZONES.find(z => z.label === label).tz
  return states.split(' ').map(state => ({ state, tz: [state === 'AZ' ? 'America/Phoenix' : tz], start: '08:00', end: '21:00' }))
}).concat(Object.entries(STRICT).map(([state, r]) => ({ state, ...r })))

const hm = t => String(t || '').slice(0, 5)
const at = (date, time, tz) => Date.parse(zonedTimeToUtcIso(`${date}T${hm(time)}`, tz))
const dowOf = date => new Date(`${date}T12:00:00Z`).getUTCDay()
// One state's hours on that date (its Sunday hours on a Sunday).
const hoursOn = (r, date) => (dowOf(date) === 0 && r.sun_start && r.sun_end ? [r.sun_start, r.sun_end] : [r.start, r.end])

// A state's window on the agent's date, as instants: open in every zone of the state at once (call_window_ok).
function stateWindow(r, date) {
  const [s, e] = hoursOn(r, date)
  let from = -Infinity, to = Infinity
  for (const z of r.tz || []) { from = Math.max(from, at(date, s, z)); to = Math.min(to, at(date, e, z)) }
  return [from, to]
}

export function fmtTime(ms, tz) {
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz })
}
const span = (a, b, tz) => `${fmtTime(a, tz)}–${fmtTime(b, tz)}`

// The four rows, on the agent's own calendar day. Each row's hours are the ones most states in that zone use (the
// federal 8 AM–9 PM unless the rules say otherwise); a state in the zone with other hours today sets `someShorter`.
export function zoneRows(rules, nowMs, agentTz) {
  const list = rules?.length ? rules : DEFAULT_RULES
  const date = zonedDateStr(nowMs, agentTz)
  return ZONES.map(z => {
    const mine = list.filter(r => (r.tz || []).some(t => rowOf(t) === z.key))
    const home = mine.filter(r => rowOf(r.tz?.[0]) === z.key)
    const tally = {}
    for (const r of home.length ? home : mine) { const k = hoursOn(r, date).map(hm).join('-'); tally[k] = (tally[k] || 0) + 1 }
    const [s, e] = (Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] || '08:00-21:00').split('-')
    const from = at(date, s, z.tz), to = at(date, e, z.tz)
    const someShorter = mine.some(r => { const [a, b] = stateWindow(r, date); return a > from || b < to })
    const status = nowMs < from ? 'opens' : nowMs < to ? 'open' : 'closed'
    return {
      ...z, from, to, someShorter, status,
      hours: span(from, to, agentTz),
      word: status === 'open' ? 'Open now' : status === 'opens' ? `Opens at ${fmtTime(from, agentTz)}` : 'Closed',
    }
  })
}

// "Your best time": when all four are open, in the agent's time. null if they never overlap that day.
export function bestTime(rows, agentTz) {
  const from = Math.max(...rows.map(r => r.from)), to = Math.min(...rows.map(r => r.to))
  return to > from ? { from, to, text: span(from, to, agentTz) } : null
}

// When the agent's next person can be called, in words: "Eastern opens at 7:00 AM", "Pacific opens tomorrow at 10:00 AM".
// hours = my_dialer_hours ({ rules, next_open, next_state }); without next_open, the first of the four rows to open next.
export function nextOpenWords(hours, rows, nowMs, agentTz) {
  if (hours && hours.waiting === 0) return null // nobody left on the list at all: no opening to wait for
  let when = hours?.next_open ? Date.parse(hours.next_open) : null
  let label = null, calledToday = false
  if (when) {
    const r = (hours.rules?.length ? hours.rules : DEFAULT_RULES).find(x => x.state === hours.next_state)
    label = ZONES.find(z => z.key === rowOf(r?.tz?.[0]))?.label || hours.next_state || null
    // P1143 (Brayden, Dec 11): that state is open right now but its next try is a later day, so the reason is that
    // they were already called today (one try a day), not calling hours.
    if (r && when > nowMs) {
      const [from, to] = stateWindow(r, zonedDateStr(nowMs, (r.tz || [])[0] || agentTz))
      calledToday = nowMs >= from && nowMs < to && zonedDateStr(when, r.tz[0]) !== zonedDateStr(nowMs, r.tz[0])
    }
  } else {
    const next = rows.filter(r => r.status === 'opens').sort((a, b) => a.from - b.from)[0]
    if (next) { when = next.from; label = next.label } else {
      // Everyone's shut for today: the first to open tomorrow is the east.
      const tmr = rows.map(r => ({ ...r, from: r.from + 86_400_000 })).sort((a, b) => a.from - b.from)[0]
      if (tmr) { when = tmr.from; label = tmr.label }
    }
  }
  if (!when || when <= nowMs || !label) return null
  const today = zonedDateStr(nowMs, agentTz), day = zonedDateStr(when, agentTz)
  const tomorrow = zonedDateStr(Date.parse(`${today}T12:00:00Z`) + 86_400_000, 'UTC')
  const dayWord = day === today ? '' : day === tomorrow ? 'tomorrow ' : `${new Date(when).toLocaleDateString('en-US', { weekday: 'long', timeZone: agentTz })} `
  if (calledToday) return `Everyone ready was already called today. Next tries start ${dayWord}at ${fmtTime(when, agentTz)}`
  return `${label} opens ${dayWord}at ${fmtTime(when, agentTz)}`
}

export function nobodyLine(hours, rows, nowMs, agentTz) {
  const w = nextOpenWords(hours, rows, nowMs, agentTz)
  return `No one on your list can be called right now.${w ? ` ${w}.` : ''}`
}

// P1011 (Brayden, Dec 19) — with nobody ready, name the next person and why it isn't now, in that lead's own state
// and day: "Robot Tester can be called at 10:00 AM CT." / "Texas calls run 9:00 AM–9:00 PM on Saturdays, and part of
// Texas is on Mountain time, so 9:00 AM there is 10:00 AM your time." next = dialer-call next_up:
// { name, state, at (ISO), called_today }. null when it can't say (the page falls back to nextOpenWords).
const ABBR = { eastern: 'ET', central: 'CT', mountain: 'MT', pacific: 'PT' }
const clock = t => { const [h, m] = hm(t).split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
export function nextPersonWords(next, rules, nowMs, agentTz) {
  const when = next?.at ? Date.parse(next.at) : NaN
  if (!next?.name || !Number.isFinite(when) || when <= nowMs) return null
  const mine = ABBR[rowOf(agentTz)]
  const today = zonedDateStr(nowMs, agentTz), day = zonedDateStr(when, agentTz)
  const tomorrow = zonedDateStr(Date.parse(`${today}T12:00:00Z`) + 86_400_000, 'UTC')
  const dayWord = day === today ? '' : day === tomorrow ? 'tomorrow ' : `${new Date(when).toLocaleDateString('en-US', { weekday: 'long', timeZone: agentTz })} `
  const line = `${next.name} can be called ${dayWord}at ${fmtTime(when, agentTz)}${mine ? ` ${mine}` : ''}`
  if (next.called_today) return { when: line, why: `${next.name} was already called today. Each lead gets one try a day.` }
  const r = (rules?.length ? rules : DEFAULT_RULES).find(x => x.state === next.state)
  if (!r) return { when: line, why: null }
  const st = US_STATES.find(x => x.code === r.state)?.name || r.state
  // The zone whose opening sets the time: the one whose start is latest on that day (call_window_ok needs them all).
  let bind = null
  for (const t of r.tz || []) {
    const d = zonedDateStr(when, t), [a] = hoursOn(r, d)
    const ms = at(d, a, t)
    if (!bind || ms > bind.ms) bind = { tz: t, ms, date: d }
  }
  if (!bind) return { when: line, why: null }
  const [a, b] = hoursOn(r, bind.date)
  const wd = new Date(`${bind.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
  const base = `${st} calls run ${clock(a)}–${clock(b)} on ${wd}s`
  const zone = ZONES.find(z => z.key === rowOf(bind.tz))?.label
  const otherZone = zone && rowOf(bind.tz) !== rowOf(agentTz)
  const sets = Math.abs(bind.ms - when) < 60_000   // that zone's opening is the time we said
  const why = otherZone && sets && (r.tz || []).length > 1 ? `${base}, and part of ${st} is on ${zone} time, so ${clock(a)} there is ${fmtTime(when, agentTz)} your time.`
    : otherZone ? `${base}, ${zone} time.` : `${base}.`
  return { when: line, why }
}
