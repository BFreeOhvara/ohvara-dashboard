// P1181 (Brayden, Dec 14) — Leads › Hot leads & live transfers, rebuilt as a full page. The pieces that are only
// numbers and words live here (no React), so the desktop and the phone say the same thing and the tests can read them:
//   hoursWords(week)          the agent's hours from Settings ("Mon–Thu 9 AM–6 PM · Fri 9 AM–5 PM"). They are when
//                             live transfers ring them too (P924: one set of hours).
//   transfersToday(leads)     today's live transfers: { total, answered, missed } (ringing counts in total only)
//   soldThisWeek(leads)       sales marked since Monday
//   hotList(hotRows, leads)   one list of everyone hot: text replies (and Dialer hot leads) still open, plus live
//                             transfers ringing or waiting for a result. Ringing first, then newest first.
import { clockNow } from './leadLifecycle.js'
import { liveCalls, liveAt } from './agentView.js'
import { openHot, transfers } from './leadsTabs1147.js'
import { PhoneOff, CalendarClock, Ban, BadgeCheck } from 'lucide-react'

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
// '9:00 AM' → '9 AM', '9:30 AM' stays.
const short = t => String(t || '').replace(':00', '').replace(/\s+/g, ' ').trim()

export function hoursWords(week) {
  if (!week || typeof week !== 'object') return ''
  const runs = []
  for (const d of WEEK) {
    const w = week[d]
    const span = w && w.on ? `${short(w.start)}–${short(w.end)}` : null
    const last = runs[runs.length - 1]
    if (span && last && last.span === span && WEEK.indexOf(last.to) === WEEK.indexOf(d) - 1) last.to = d
    else if (span) runs.push({ from: d, to: d, span })
  }
  return runs.map(r => `${r.from === r.to ? r.from : `${r.from}–${r.to}`} ${r.span}`).join(' · ')
}

const day = s => String(s || '').slice(0, 10)

export function transfersToday(leads = [], now = clockNow()) {
  const today = transfers(leads).filter(l => day(liveAt(l)) === day(now))
  const missed = today.filter(l => l.stage === 'missed').length
  const ringing = today.filter(l => l.stage === 'ringing').length
  return { total: today.length, answered: today.length - missed - ringing, missed }
}

// Monday of now's week, as YYYY-MM-DD (the sample clock and the real one are both local wall times).
export function weekStart(now = clockNow()) {
  const [y, m, d] = day(now).split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d))
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7))
  return t.toISOString().slice(0, 10)
}
// When a sale was marked: the last result on its timeline, else when it came in.
const soldAt = l => l.soldAt || [...(l.events || [])].reverse().find(e => e.kind === 'outcome' || e.kind === 'became_client')?.at || l.came || ''
export function soldThisWeek(leads = [], now = clockNow()) {
  const from = weekStart(now)
  return leads.filter(l => l.stage === 'sold' && day(soldAt(l)) >= from && day(soldAt(l)) <= day(now)).length
}

// Where a hot lead came from, in the agent's words.
export const SOURCE = { text: 'Text reply', dialer: 'Dialer', form: 'Live transfer' }
const hotSource = h => (h.via === 'dialer' || h.source === 'dialer' || h.mode === 'dialer' ? 'dialer' : 'text')

// One row per hot lead. kind 'reply' = a text campaign (or Dialer) hot lead (the HOT_RESULTS buttons); kind 'live' = a
// live transfer from a form lead (Sold · Follow up · Not interested, it already talked to us).
export function hotList(hotRows = [], leads = []) {
  const replies = openHot(hotRows).map(h => ({ kind: 'reply', key: `h-${h.lead_id}`, id: h.lead_id, name: h.name || 'Your lead', phone: h.phone,
    source: hotSource(h), at: h.hot_at || '', line: h.reply || '', state: h.state, leadType: h.lead_type, ringing: false, h }))
  const live = liveCalls(leads).map(l => ({ kind: 'live', key: `l-${l.id}`, id: l.id, name: `${l.first_name || ''} ${l.last_name || ''}`.trim() || 'Your lead', phone: l.phone,
    source: 'form', at: liveAt(l), line: l.wants || l.note || '', state: l.state, city: l.city, ringing: l.stage === 'ringing', l }))
  // The sample's live calls carry wall times without a zone; replies carry ISO times. Compare as text after making both
  // ISO-ish (a missing zone sorts as written, close enough for newest-first).
  return [...live, ...replies].sort((a, b) => (b.ringing - a.ringing) || String(b.at).localeCompare(String(a.at)))
}

// Moved here from Reactivate.jsx (P1181) so the Hot page and the old Hot leads cards share them.
const minsAgo = iso => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
export const agoText = iso => { const m = minsAgo(iso); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago` }
export const HOT_RESULTS = [['no_answer', 'No answer', PhoneOff], ['follow_up', 'Follow up', CalendarClock], ['not_interested', 'Not interested', Ban], ['sold', 'Sold', BadgeCheck]]
// P1186: the No answer toast. res = what reactivation_hot_no_answer returned ({ next, texted, text_at, first }).
export const firstOf = name => String(name || '').trim().split(/\s+/)[0] || 'They'
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
export function sendWhen(iso, now = new Date()) {
  if (!iso) return 'now'
  const t = new Date(iso)
  if (Number.isNaN(t.getTime()) || t.getTime() - now.getTime() < 2 * 60_000) return 'now'
  const clock = t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(':00', '')
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1)
  if (sameDay(t, now)) return `today at ${clock}`
  if (sameDay(t, tomorrow)) return `tomorrow at ${clock}`
  return `${t.toLocaleDateString('en-US', { weekday: 'long' })} at ${clock}`
}
export const MISSED_ASK = '“Is now a bad time?”'
export function noAnswerWords(res = {}, name, now = new Date()) {
  const first = res.first || firstOf(name)
  if (res.next === 'stopped') return `${first} is off Hot leads. They asked not to be texted, so no text went.`
  if (!res.texted && res.recent_at) {
    const then = res.next === 'done' ? 'If they reply wanting to talk, they’re hot again.' : 'They’re back on your follow-up texts.'
    const at = new Date(res.recent_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    return `${first} is off Hot leads. We texted them at ${at} already, so no second text. ${then}`
  }
  if (!res.texted) return `${first} is off Hot leads. We can’t text this number, so no text went.`
  const when = sendWhen(res.text_at, now)
  const then = res.next === 'done' ? 'If they reply wanting to talk, they’re hot again.' : 'They’re back on your follow-up texts.'
  return when === 'now' ? `Texted ${first}: ${MISSED_ASK} ${then}` : `We’ll text ${first} ${when} (their texting hours): ${MISSED_ASK} ${then}`
}
export const undoWords = (res = {}, name) =>
  `${firstOf(name)} is back in Hot leads.${res.text_went ? ' The text had already gone.' : ' No text went out.'}`

export const hotLead = h => {
  const [first, ...rest] = String(h.name || 'Your lead').trim().split(/\s+/)
  return { id: h.lead_id, first_name: first, last_name: rest.join(' '), phone: h.phone, state: h.state, city: h.city || '', hot: true, stage: 'hot', product: h.lead_type }
}
