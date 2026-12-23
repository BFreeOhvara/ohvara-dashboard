// P1232 (Brayden, Dec 22) — "Join our team" and "Build your own team" are two separate things. Joining = a short
// application in the portal + the same 15-minute call as saintimperialgroup.com (P1211 / P1216). Pure helpers only:
// template/Join1232.jsx, template/teamJoin1180.jsx and the unit tests share them.
import { US_STATES } from './usStates.js'

// ── The application ───────────────────────────────────────────────────────────────────────────────────────────
export const YEARS = [
  { value: 'new', label: 'New to insurance' }, { value: 'lt1', label: 'Under 1 year' }, { value: '1-2', label: '1–2 years' },
  { value: '3-5', label: '3–5 years' }, { value: '6-10', label: '6–10 years' }, { value: '10+', label: '10+ years' },
]
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export const tenDigits = v => { const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? d : null }
export const splitName = n => { const w = String(n || '').trim().split(/\s+/).filter(Boolean); return { first: w[0] || '', last: w.slice(1).join(' ') } }

// What the account already knows → the form's start. Licensed is a yes when there's an NPN on file.
export const startForm = me => ({
  first: me?.first || '', last: me?.last || '', email: me?.email || '', phone: me?.phone || '', states: me?.states || [], npn: me?.npn || '',
  licensed: me?.npn ? 'yes' : '', years: '', contracted: '', contracted_with: '', why: '',
})
// The facts we don't have yet: only these are asked for (the rest show as a short list with Edit).
export function missingFacts(f) {
  const out = []
  if (!f.first || !f.last) out.push('name')
  if (!EMAIL.test(f.email)) out.push('email')
  if (!tenDigits(f.phone)) out.push('phone')
  if (!f.states?.length) out.push('states')
  return out
}
export function joinErrors(f) {
  const e = {}
  if (!f.first?.trim() || !f.last?.trim()) e.name = 'Add your first and last name'
  if (!EMAIL.test(f.email || '')) e.email = 'That email doesn’t look right'
  if (!tenDigits(f.phone)) e.phone = 'Add a 10-digit US cell number'
  if (!f.states?.length || f.states.some(s => !US_STATES.some(u => u.code === s))) e.states = f.licensed === 'no' ? 'Pick the state you live in' : 'Pick at least one state'
  if (f.licensed !== 'yes' && f.licensed !== 'no') e.licensed = 'Are you licensed in life insurance?'
  if (f.npn && !/^\d{4,10}$/.test(f.npn)) e.npn = 'An NPN is 4 to 10 digits'
  if (!YEARS.some(y => y.value === f.years)) e.years = 'Pick your years in insurance'
  if (f.contracted !== 'yes' && f.contracted !== 'no') e.contracted = 'Are you contracted with another agency?'
  return e
}
export const applyBody = f => ({
  first: f.first.trim(), last: f.last.trim(), email: f.email.trim().toLowerCase(), phone: `+1${tenDigits(f.phone)}`, states: f.states,
  npn: f.npn || null, licensed: f.licensed === 'yes', years: f.years, contracted: f.contracted === 'yes',
  contracted_with: f.contracted === 'yes' ? f.contracted_with.trim().slice(0, 80) || null : null, why: f.why.trim().slice(0, 600) || null,
})

// ── Where they are ────────────────────────────────────────────────────────────────────────────────────────────
// v = join_team_view(). none · pick (applied, no call yet) · booked · review · offer (they're in, waiting on their yes) ·
// no (not right now) · owner (runs an active team: close it first) · other (a request to someone's agency) · off.
export function joinState(v, now = Date.now()) {
  if (!v) return 'none'
  if (v.owner) return 'owner'
  if (v.other) return 'other'
  const a = v.app
  if (a?.offered) return 'offer'
  if (a?.status === 'pending') {
    if (a.call && new Date(a.call.at).getTime() + (a.call.minutes || 15) * 60000 > now) return 'booked'
    if (a.call || !['new', 'booked'].includes(a.stage)) return 'review'
    return 'pick'
  }
  if (a?.status === 'declined' && a.again_on && a.again_on > new Date(now).toISOString().slice(0, 10)) return 'no'
  return v.team ? 'none' : 'off'
}
export const STEPS = ['Apply', 'Pick a time', 'Call', 'We review', 'You’re in']
export const stepOf = { none: 0, pick: 1, booked: 2, review: 3, offer: 4 }

// ── The month calendar (the same one as saintimperialgroup.com, si/book.js) ───────────────────────────────────
const pad = n => String(n).padStart(2, '0')
export const myZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago' } catch { return 'America/Chicago' } }
const fmt = (o, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...o })
export function dayKey(iso, tz) {
  const p = Object.fromEntries(fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }, tz).formatToParts(new Date(iso)).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}
export const timeText = (iso, tz) => fmt({ hour: 'numeric', minute: '2-digit' }, tz).format(new Date(iso))
export const zoneText = (iso, tz) => fmt({ timeZoneName: 'short' }, tz).formatToParts(new Date(iso)).find(x => x.type === 'timeZoneName')?.value || ''
export const shortWhen = (iso, tz) => `${fmt({ weekday: 'short' }, tz).format(new Date(iso))} ${timeText(iso, tz)}`                                    // Thu 2:30 PM
export const longWhen = (iso, tz) => `${fmt({ weekday: 'long', month: 'long', day: 'numeric' }, tz).format(new Date(iso))} at ${timeText(iso, tz)} ${zoneText(iso, tz)}`.trim()
export function byDay(slots, tz) {
  const m = new Map()
  for (const s of slots || []) { const k = dayKey(s, tz); if (!m.has(k)) m.set(k, []); m.get(k).push(s) }
  return m
}
export const monthOf = k => String(k).slice(0, 7)
export function shiftMonth(ym, d) { const [y, m] = ym.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + d, 1)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}` }
export const monthName = ym => { const [y, m] = ym.split('-').map(Number); return fmt({ month: 'long', year: 'numeric' }, 'UTC').format(new Date(Date.UTC(y, m - 1, 15))) }
export function monthGrid(ym) {
  const [y, m] = ym.split('-').map(Number)
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), n = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`)]
}
export const longDay = k => { const [y, m, d] = k.split('-').map(Number); return fmt({ weekday: 'long', month: 'long', day: 'numeric' }, 'UTC').format(new Date(Date.UTC(y, m - 1, d, 12))) }
