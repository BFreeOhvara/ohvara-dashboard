// P1281 — "Do they have an old policy to cancel?" and the call that books itself: the question's checks, the time and the words.
// Pure (node --test src/p1281.test.js). The server decides the real time (418_p1281_old_policy_call.sql, old_call_slot): the same rule.
import { clockOf, dateOf, dayWords, followUpSlot, isWeekday, minuteOf, windowKey, zoneAbbr } from './callSlots.js'
import { clean, SSN_LINE, ssnShape } from './deals1282.js'

export const BEST = [{ key: 'morning', label: 'Morning' }, { key: 'afternoon', label: 'Afternoon' }, { key: 'evening', label: 'Evening' }]
export const AFTER = 3                                                 // working days after the first payment: time for it to clear
export const EMPTY_OLD = { yes: null, carrier: '', best: null, at: null }
const first = n => clean(n).split(' ')[0] || ''
export const titleOf = name => `Cancel ${first(name) || 'their'}${first(name) ? '’s' : ''} old policy`

// n working days (Monday to Friday) from a day; a minus goes back.
export function workDays(date, n) {
  let d = Date.parse(`${date}T12:00:00Z`), left = Math.abs(n)
  while (left > 0) { d += Math.sign(n) * 864e5; if (isWeekday(new Date(d).toISOString().slice(0, 10))) left -= 1 }
  return new Date(d).toISOString().slice(0, 10)
}

// What's missing: [box, words], or null. Only asked while it's on for them.
export function oldWrong(old, { phone = '', needPhone = true } = {}) {
  if (!old || old.yes == null) return ['old', 'Do they have an old policy to cancel?']
  if (!old.yes) return null
  if (ssnShape(old.carrier)) return ['old_carrier', SSN_LINE]
  if (!clean(old.carrier)) return ['old_carrier', 'Which company is the old policy with?']
  if (needPhone && String(phone).replace(/\D/g, '').length < 10) return ['phone', 'Add their phone number, so you can call them about it.']
  if (!old.best) return ['old_best', 'What time of day is best to call them?']
  return null
}
export const oldSent = (old, more = {}) => (!old || old.yes == null ? undefined : old.yes ? { yes: true, carrier: clean(old.carrier), best: old.best, at: old.at || null, ...more } : { yes: false })

// Is the old carrier open for a 30-minute call then? hours = { mon: { open: '08:00', close: '17:00' } } on their clock.
const DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const mins = t => { const [h, m] = String(t || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null }
export function carrierOpen(iso, line) {
  if (!line?.hours || !line.tz) return true                            // hours we haven't checked never decide
  const h = line.hours[DAY[new Date(`${dateOf(iso, line.tz)}T12:00:00Z`).getUTCDay()]], m = minuteOf(iso, line.tz), a = mins(h?.open), b = mins(h?.close)
  return a != null && b != null && m >= a && m + 30 <= b
}
// The call's own pick: the first open weekday time within 7 days of `day` (YYYY-MM-DD), their time of day first.
export function cancelSlot({ day: from, now, best, tz, agentTz, week, appts, line = null }) {
  const zone = tz || agentTz, today = dateOf(now, zone), day = from > today ? from : today, start = new Date(Math.max(Date.parse(now) + 15 * 6e4, Date.parse(`${day}T00:00:00Z`) - 14 * 36e5)).toISOString()
  return followUpSlot({ from: start, window: windowKey(best), leadTz: zone, agentTz, week, appts, days: 8,
    also: iso => { const d = dateOf(iso, zone), m = minuteOf(iso, zone); return d >= day && isWeekday(d) && m >= 480 && m <= 1170 && Date.parse(`${d}T12:00:00Z`) < Date.parse(`${day}T12:00:00Z`) + 7 * 864e5 && carrierOpen(iso, line) } })?.iso || null
}

// ── words ──
const same = (iso, a, b) => a === b || (clockOf(iso, a) === clockOf(iso, b) && dateOf(iso, a) === dateOf(iso, b))
// Both clocks: { theirs: 'Tue, Jan 12 at 2:00 PM', mine: '3:00 PM ET for you' }. Their clock unknown: the agent's, and it says so.
export function whenOf(iso, tz, mine) {
  const zone = tz || mine, said = `${dayWords(iso, zone)} at ${clockOf(iso, zone)}`
  if (!tz) return { main: said, sub: `${zoneAbbr(mine, iso)}, your time` }
  if (!mine || same(iso, tz, mine)) return { main: said, sub: '' }
  return { main: said, sub: `their time, ${dateOf(iso, tz) === dateOf(iso, mine) ? '' : `${dayWords(iso, mine)}, `}${clockOf(iso, mine)} ${zoneAbbr(mine, iso)} for you` }
}
// The text they send from their own phone. kind: booked | moved | day (the working day before). Times on the client's clock.
export function textOf(kind, { name, agent, car, at, tz, mine, now = new Date().toISOString() }) {
  const zone = tz || mine, day = dayWords(at, zone), time = clockOf(at, zone), old = car ? `old ${car} policy` : 'old policy', hi = `Hi ${first(name) || 'there'}, it’s ${clean(agent) || 'your agent'}`
  if (kind === 'booked') return `${hi}${clean(agent) ? ', your life insurance agent' : ''}. I’ll call you ${day} at ${time} so we can cancel your ${old} together. Please keep it until then so you stay covered.`
  if (kind === 'moved') return `${hi}. I moved our call about your ${old} to ${day} at ${time}. Please keep the old one until then.`
  const away = Math.round((Date.parse(`${dateOf(at, zone)}T12:00:00Z`) - Date.parse(`${dateOf(now, zone)}T12:00:00Z`)) / 864e5)
  const word = away <= 0 ? 'today' : away === 1 ? 'tomorrow' : new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: zone }).format(new Date(at))
  return `${hi}. We’re set for ${word} at ${time} to cancel your ${old}. Have the policy or a bill handy if you can.`
}
// Which text is next for this card, or null: they've been told, or there's nothing to say yet.
export function textDue(x) {
  if (!x?.call || x.with_ || x.ours) return null
  if (x.state === 'ok' && x.call.near && !x.told_day) return 'day'
  return x.told ? null : x.told_other ? 'moved' : 'booked'
}
export const TEXT_LABEL = { booked: 'the time', moved: 'the new time', day: 'a reminder' }
export const PICK_WHY = {
  full: 'Nothing is open on your calendar that week. Pick a time for the call.',
  unpaid: 'The first payment still hasn’t gone through after three tries. Check with them, then pick a time.',
  noanswer: 'They didn’t answer three times. Pick a time that works for them.',
}
// Where the call stands on a card: 'ask' (did the payment go through?) | 'pick' | 'on' | 'later' (no first payment date yet) | null.
export function callStep(x) {
  if (!x?.want || x.ours || x.submit || x.with_ || ['done', 'kept', 'bad'].includes(x.state)) return null
  if (x.ask) return 'ask'
  if (x.call) return 'on'
  if (x.pick) return 'pick'
  return x.pay_on || x.paid ? null : 'later'
}
// This page with the card open on it (OldHost1281): every calendar box that is this call goes here. And the question on its own.
export const oldCallTo = id => ({ search: `?oldcall=${encodeURIComponent(id)}` })
export const oldAskTo = lead => ({ search: `?oldask=${encodeURIComponent(lead)}` })
// Their time of day, from what the lead or client said before.
export const bestOf = p => windowKey(p?.best_time || p?.bestTime) || null
