import { agentStatusOf, apptStarted, isLiveCall, liveAt, needsResult } from '../agentView.js'
import { agentCallTask, clockNow, dayLabel, minutesFrom, timeLabel } from '../leadLifecycle.js'

// P1293 — one list of what's on them today, in the order they'd do it: call these now, say how these went, then what's later. It replaces the
// week strip, Next up, Your to-dos and the live card, which all showed the same people. Pure (node --test reads it).
//   { key, id, kind: 'ringing' | 'due' | 'asked' | 'hot' | 'result' | 'later', name, phone, place, line, at (wall clock), lead, hot (the hot row) }
const nameOf = l => `${l.first_name} ${l.last_name}`
const place = l => [l.city, l.state].filter(Boolean).join(', ')
export function todayOf({ leads = [], hot = [], appts = [] }, now = clockNow()) {
  const day = now.slice(0, 10), call = [], result = [], later = []
  for (const l of leads) {
    const base = { key: l.id, id: l.id, name: nameOf(l), phone: l.phone, place: place(l), lead: l }
    if (l.stage === 'ringing') call.push({ ...base, kind: 'ringing', line: 'Live transfer', at: now, rank: 0 })
    else if (needsResult(l, now)) result.push({ ...base, kind: 'result', at: isLiveCall(l) ? liveAt(l) : l.apptAt, line: `${isLiveCall(l) ? 'Live transfer' : 'Your call'}, ${whenOf(isLiveCall(l) ? liveAt(l) : l.apptAt, now)}` })
    else if (agentCallTask(l)) call.push({ ...base, kind: 'asked', line: `“${l.reply.text}”`, at: l.reply.at, rank: 2 })
    else if (agentStatusOf(l) === 'booked' && l.apptAt?.slice(0, 10) === day) (apptStarted(l, now) ? call : later).push({ ...base, kind: apptStarted(l, now) ? 'due' : 'later', at: l.apptAt, line: apptStarted(l, now) ? `Booked for ${timeLabel(l.apptAt)}` : 'Booked call', rank: 1 })
    else if (agentStatusOf(l) === 'follow' && l.followAt?.slice(0, 10) === day) (minutesFrom(l.followAt, now) >= 0 ? call : later).push({ ...base, kind: minutesFrom(l.followAt, now) >= 0 ? 'due' : 'later', at: l.followAt, line: 'Follow-up call', rank: 1 })
  }
  for (const r of hot) if (r.kind === 'reply') call.push({ key: r.key, id: r.id, kind: 'hot', name: r.name, phone: r.phone, place: [r.city, r.state].filter(Boolean).join(', '), line: r.line, at: r.at, hot: r, rank: 2 })
  for (const a of appts) if (a.kind === 'client' && a.iso && wall(a).slice(0, 10) === day && wall(a) > now) later.push({ key: a.id, id: a.ref, kind: 'later', name: a.who, client: true, ...(a.old ? { old: a.old } : {}), line: a.label, at: wall(a) })
  call.sort((a, b) => a.rank - b.rank || String(a.at).localeCompare(String(b.at)))
  result.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  later.sort((a, b) => String(a.at).localeCompare(String(b.at)))
  return { call, result, later, waiting: call.length + result.length }
}
const wall = a => a.wall || String(a.iso).slice(0, 16)
// A time or a date stays on one line: never "1:44" here and "PM" there.
const whole = x => x.replace(/ (?=[AP]M|\d)/g, '\u00a0'), time = at => whole(timeLabel(at)), date = at => whole(dayLabel(at))
export const whenOf = (at, now = clockNow()) => (at.slice(0, 10) === now.slice(0, 10) ? time(at) : `${date(at)}, ${time(at)}`)
// "Today, 4:30 PM", "Tomorrow, 5:30 PM", "Wed, Nov 4, 11:00 AM"
const next = d => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10) }
export const soonOf = (at, now = clockNow()) => (!at ? null : at.slice(0, 10) === now.slice(0, 10) ? `Today, ${time(at)}` : at.slice(0, 10) === next(now.slice(0, 10)) ? `Tomorrow, ${time(at)}` : whenOf(at, now))
