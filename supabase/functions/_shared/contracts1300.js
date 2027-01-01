// P1300 — a carrier contract in plain words, for the person it's about. One table for every word Eterna has for it (CARRIER_WORDS
// in door1237.js; src/p1300.test.js goes through all of them), and what the step "Sign your carrier contracts" makes of them.
// Pure: no React, no network. supabase/functions/_shared/contracts1300.js is a copy (npm run sync:athena; a test checks it).
import { carriersMet, daysSince, shortDate, withRules } from './tracker1223.js'
import { eternaBusy } from './packet1301.js'

// tone: sign (theirs to do, first) · bad · part · wait · none · ok (last). null = it isn't theirs to see at all.
export const CONTRACT_WORDS = {
  'Sent to Producer': { tone: 'sign', word: 'Sign it' },
  Rejected: { tone: 'bad', word: 'They said no' },
  Partial: { tone: 'part', word: 'One part is missing' },
  'Sent to Carrier': { tone: 'wait', word: 'With the carrier' },
  'Not Started': { tone: 'none', word: 'Not started yet' },
  Completed: { tone: 'ok', word: 'Ready to sell' },
  Discarded: null,
  'N/A': null,
}
const ORDER = ['sign', 'bad', 'part', 'wait', 'none', 'ok']
const BY = Object.fromEntries(Object.entries(CONTRACT_WORDS).map(([k, v]) => [k.toLowerCase(), v]))
const low = c => String(c?.status || '').trim().toLowerCase()
// After they tap "I signed it" we believe them for a week. Eterna reads it once a day or so; still waiting after that means it
// didn't go through, and only they can look.
export const SIGNED_DAYS = 7
export const SIGN_AFTER = [2, 5] // days a contract waits for their signature before that day's email says so, and again
const day = v => (v ? String(v).slice(0, 10) : null)

// One contract → { name, tone, word, line, at, days, signed } or null when it isn't shown.
export function contractOf(c, { rules, leader = 'Your leader', now = new Date() } = {}) {
  const own = rules?.eterna === false // no Eterna on this team: the leader keeps the list by hand
  const s = low(c), t = s in BY ? BY[s] : { tone: 'wait', word: String(c?.status || '').trim() || 'Not started yet' } // a word nobody has seen before: said as it came
  if (!t || !c?.name) return null
  const n = daysSince(c.at, now), out = { name: c.name, at: day(c.at), days: n == null ? null : Math.max(0, n), signed: null }
  if (s === 'partial' && withRules(rules).partial_counts.includes(c.name)) return { ...out, ...BY.completed, line: '' }
  if (t.tone === 'sign' && c.signed) {
    const ago = daysSince(c.signed, now)
    if (ago == null || ago < SIGNED_DAYS) return { ...out, tone: 'wait', word: 'You signed it', line: own ? `It changes here once ${leader} updates it.` : 'Eterna will show it soon.', signed: c.signed }
    return { ...out, ...t, line: `You said you signed it on ${shortDate(c.signed)}. ${own ? `It still shows as waiting, so ask ${leader}.` : 'Eterna still waits for it, so look at their email again.'}` }
  }
  const line = t.tone === 'sign' ? (out.at ? `They emailed you on ${shortDate(out.at)}.` : 'They emailed you.')
    : s === 'sent to carrier' ? (out.at ? `Since ${shortDate(out.at)}.` : '')
      : t.tone === 'bad' ? [`${leader} knows.`, c.note ? `They wrote: ${c.note}` : ''].filter(Boolean).join(' ') : ''
  return { ...out, ...t, line }
}
// "Your carriers": what waits for them on top, what's ready at the end. Within one kind the oldest first.
export const contractsOf = (p, o = {}) => (p?.carriers || []).map(c => contractOf(c, o)).filter(Boolean)
  .sort((a, b) => ORDER.indexOf(a.tone) - ORDER.indexOf(b.tone) || (b.days ?? -1) - (a.days ?? -1) || a.name.localeCompare(b.name))
export const inEterna = p => (p?.carriers || []).some(c => !['n/a', 'discarded'].includes(low(c)))
const unsigned = (c, now) => low(c) === 'sent to producer' && !(c.signed && !(daysSince(c.signed, now) >= SIGNED_DAYS))
export const toSign = (p, now = new Date()) => (p?.carriers || []).filter(c => unsigned(c, now))
// "2 contracts are waiting for you: Americo and Ethos"
const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)
export const signWords = l => ({ title: l.length === 1 ? `Sign your ${l[0].name} contract` : `Sign ${l.length} carrier contracts`, names: list(l.map(c => c.name)) })

// Where the step "Sign your carrier contracts" stands. It ticks itself for somebody Eterna shows contracts for:
// hand = nothing from Eterna, they say it themselves · sign = one waits for them · soon = all there, none sent out yet ·
// signed = nothing left for them to sign · met = the carriers the team asks for are done, whatever else is still open.
export function contractState(p, rules, now = new Date()) {
  if (!inEterna(p)) return 'hand'
  if (carriersMet(p, withRules(rules))) return 'met'
  if (toSign(p, now).length) return 'sign'
  return (p.carriers || []).some(c => ['sent to producer', 'sent to carrier', 'partial', 'completed', 'rejected'].includes(low(c))) ? 'signed' : 'soon'
}
export const contractsSigned = (p, rules, now) => { const s = contractState(p, rules, now); return s === 'hand' ? !!p?.done?.contracts : ['signed', 'met'].includes(s) }
// A carrier said yes: from here they have something to show the Academy. Nothing from Eterna = nobody knows, so nothing waits for it. P1301: Eterna
// still waits for their form, or looks at it = no carrier can have said yes.
export const anyReady = (p, rules) => (!inEterna(p) && !(rules?.eterna !== false && eternaBusy(p))) || (p.carriers || []).some(c => low(c) === 'completed' || (low(c) === 'partial' && withRules(rules).partial_counts.includes(c.name)))

// "Read from Eterna today at 12:24 PM"
export function readLine(at, now = new Date()) {
  const n = daysSince(at, now)
  if (n == null) return ''
  const t = new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `Read from Eterna ${n <= 0 ? `today at ${t}` : n === 1 ? `yesterday at ${t}` : `on ${shortDate(at)}`}`
}
