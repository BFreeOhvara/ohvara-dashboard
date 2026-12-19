// P1212 (Brayden, Dec 19) — Leads › Outreach: the Dialer and the Text campaign in one tab, with an All · Calls · Texts
// filter. No React here (node --test reads it); Outreach1212.jsx draws it on the desktop and in the phone app.
// The filter is in the URL (?tab=outreach&show=calls) and remembered per agent on this device. Old links
// (?tab=dialer, ?tab=campaigns) open Outreach on Calls / Texts (leadsTabs1147.js rewrites the address).
import { usageOf, textsOf, talkTime, TEXTS_SOON } from '../lib/dialer.js'

export const OUTREACH_FILTERS = [['all', 'All'], ['calls', 'Calls'], ['texts', 'Texts']]
export const OLD_FILTER = { dialer: 'calls', campaigns: 'texts' }
const KEYS = new Set(OUTREACH_FILTERS.map(([k]) => k))
export const isFilter = k => KEYS.has(k)

// Remembered per agent (one key per signed-in user), on this device. Falls back to memory where storage is off.
const keyOf = uid => `ohv.outreach.${uid || 'sample'}`
const mem = new Map()
export function readFilter(uid) {
  let v = null
  try { v = globalThis.localStorage?.getItem(keyOf(uid)) ?? null } catch { /* storage off */ }
  if (!isFilter(v)) v = mem.get(keyOf(uid)) ?? null
  return isFilter(v) ? v : null
}
export function keepFilter(uid, k) {
  if (!isFilter(k)) return
  mem.set(keyOf(uid), k)
  try { globalThis.localStorage?.setItem(keyOf(uid), k) } catch { /* storage off */ }
}

// Which filter shows: the URL's ?show=, else what an old tab link meant, else ?react=1 (Billing → Start a campaign =
// Texts), else the agent's last pick, else All.
export function pickOutreachFilter(params, remembered) {
  const s = params.get('show')
  if (isFilter(s)) return s
  const old = OLD_FILTER[params.get('tab')]
  if (old) return old
  if (params.get('react') === '1') return 'texts'
  if (isFilter(remembered)) return remembered
  return 'all'
}

// The switch on each campaign: Calls / Texts / Both (stored as dialer / texts / both, lib/dialer.js MODES).
export const SWITCH = [['dialer', 'Calls'], ['texts', 'Texts'], ['both', 'Both']]
export const switchLabel = m => (SWITCH.find(([k]) => k === (m || 'texts')) || SWITCH[1])[1]
// Which campaigns a filter shows: Calls = called (Calls or Both), Texts = texted (Texts or Both), All = every one.
export const inFilter = (list, f) => f === 'all' || (f === 'calls' ? ['dialer', 'both'] : ['texts', 'both']).includes(list?.mode || 'texts')

const n = v => (v || 0).toLocaleString('en-US')
const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k)

// The All view's one "Today" row. texts_sent / replies come from my_dialer's today (migration 353); before it is
// applied they are missing and those two tiles are left out rather than showing a 0 we don't know.
export function todayRow(d) {
  const t = d?.today || {}
  const row = [
    { k: 'dials', label: 'Dials', v: n(t.dials), side: 'calls' },
    { k: 'connects', label: 'Connects', v: n(t.connects), side: 'calls' },
    { k: 'talk', label: 'Talk time', v: talkTime(t.talk_secs), side: 'calls' },
  ]
  if (has(t, 'texts_sent')) row.push({ k: 'texts', label: 'Texts sent', v: n(t.texts_sent), side: 'texts' })
  if (has(t, 'replies')) row.push({ k: 'replies', label: 'Replies', v: n(t.replies), side: 'texts' })
  row.push({ k: 'sold', label: 'Sold', v: n(t.sold), side: 'both' })
  return row
}

// Combined usage this week: dial hours used of the plan, texts used of the plan (or "Texting turns on soon").
export function usageRow(d) {
  const u = usageOf(d?.usage || {})
  const x = textsOf(d?.texts || {})
  return [
    { k: 'hours', label: 'Dialer hours', line: u.line, pct: u.pct, level: u.level },
    d?.texting_live ? { k: 'texts', label: 'Texts', line: x.line, pct: x.pct, level: x.level } : { k: 'texts', label: 'Texts', line: TEXTS_SOON, pct: 0, level: 'soon' },
  ]
}

// What needs the agent now: people ready to call, and text replies waiting (open hot leads from texts).
// (A hot lead the Dialer made is not a text reply: same rule as hotList1181.js hotSource.)
const fromDialer = h => h.via === 'dialer' || h.source === 'dialer' || h.mode === 'dialer'
export const repliesWaiting = (hot = []) => hot.filter(h => (h.status || 'hot') === 'hot' && !h.outcome && !fromDialer(h)).length
export function needsNow(d, hot = []) {
  return { ready: d?.ready || 0, replies: repliesWaiting(hot) }
}
