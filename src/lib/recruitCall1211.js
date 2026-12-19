// P1211 — recruitment calls on the Team Leaders' calendar. Pure helpers, shared by the Calendar (desktop + phone),
// the call pop-up, the Recruiting cards and the unit tests. A call: { id, at, minutes, owner_id, owner_name, outcome,
// app: { id, name, first, phone, email, state, path, licensed, years, note, source, utm, stage }, requests: [{ id, from_id, from_name }] }.

export const RECRUIT_TONE = 'violet'
export const LAYER_KEY = 'ov.cal.recruiting'
const first = n => String(n || '').trim().split(/\s+/)[0] || 'Another leader'

// Whose it is, from my side: open (nobody), mine, theirs.
export const callState = (c, me) => (!c?.owner_id ? 'open' : c.owner_id === me ? 'mine' : 'theirs')
// "Nate's call" / "Yours" / "Nobody has it yet".
export function ownerLine(c, me) {
  const s = callState(c, me)
  return s === 'open' ? 'Nobody has it yet' : s === 'mine' ? 'Yours' : `${first(c.owner_name)}’s call`
}
export const myAsk = (c, me) => (c?.requests || []).find(q => q.from_id === me) || null
export const asksToMe = (c, me) => (callState(c, me) === 'mine' ? c.requests || [] : [])

const endMs = c => Date.parse(c?.at) + (Number(c?.minutes) || 15) * 60000
export const hasStarted = (c, now = Date.now()) => Date.parse(c?.at) <= now
export const isOver = (c, now = Date.now()) => endMs(c) <= now
// "How did it go?": after it starts, no result yet, and it's mine (or nobody took it).
export const needsOutcome = (c, me, now = Date.now()) => !!c && !c.outcome && hasStarted(c, now) && callState(c, me) !== 'theirs'

// What the pop-up offers me right now: accept | request | asked | answer | outcome | none.
export function nextAction(c, me, now = Date.now()) {
  if (!c) return 'none'
  if (needsOutcome(c, me, now)) return 'outcome'
  const s = callState(c, me)
  if (isOver(c, now)) return 'none'
  if (s === 'open') return 'accept'
  if (s === 'mine') return asksToMe(c, me).length ? 'answer' : 'none'
  return myAsk(c, me) ? 'asked' : 'request'
}

export const OUTCOMES = [['next', 'Next step'], ['no_show', 'No show'], ['not_fit', 'Not a fit']]
export const outcomeWord = o => Object.fromEntries(OUTCOMES)[o] || ''

// The calendar boxes: violet; someone else's is dimmed (greyed); one waiting on "How did it go?" gets the dot.
export function callLook(c, me, now = Date.now()) {
  const s = callState(c, me)
  return { tone: RECRUIT_TONE, done: s === 'theirs' || !!c?.outcome, mark: needsOutcome(c, me, now) }
}

// The one open call for an application (the Recruiting card's line).
export const callForApp = (calls, appId) => (calls || []).find(c => c?.app?.id === appId) || null
// The Recruiting card: no call and still New → "Needs a time".
export const needsTime = (a, call) => !call && a?.stage === 'new' && a?.status !== 'declined'

// Leaders' recruiting hours: the default week (Mon-Sat 9 AM-7 PM, Sundays off), in the editor's shape.
export const DEFAULT_RECRUIT_WEEK = Object.fromEntries(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  .map(d => [d, { on: d !== 'Sun', start: '9:00 AM', end: '7:00 PM' }]))

// The calendar grid's hours: 9 AM-6 PM, stretched to fit any call outside them (recruiting runs to 7 PM).
export function gridHours(events = [], minOf, base = [9, 18]) {
  let [h0, h1] = base
  for (const e of events || []) {
    const m = minOf(e.time)
    if (!Number.isFinite(m)) continue
    h0 = Math.min(h0, Math.floor(m / 60))
    // A recruitment call's box is drawn taller than 15 min, so leave it an hour of room.
    const room = e.kind === 'recruit' ? Math.max(Number(e.mins) || 15, 60) : (Number(e.mins) || 30)
    h1 = Math.max(h1, Math.ceil((m + room) / 60))
  }
  return [Math.max(0, h0), Math.min(24, h1)]
}

// 'Mon, Nov 2 · 4:30 PM' on the viewer's clock.
export function callWhen(at, tz) {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  const o = tz ? { timeZone: tz } : {}
  const day = new Intl.DateTimeFormat('en-US', { ...o, weekday: 'short', month: 'short', day: 'numeric' }).format(d)
  const time = new Intl.DateTimeFormat('en-US', { ...o, hour: 'numeric', minute: '2-digit' }).format(d)
  return `${day} · ${time}`
}
