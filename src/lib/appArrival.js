// P1140 — Get the app on arrival. Server: app_arrival_state() / mark_app_arrival() (migration 316).
// P1221 (Brayden, Dec 19): on a phone's web browser the "Get the Ohvara app" pop-up opens FIRST on every sign-in / visit
// (new sign-ups and people who already had an account), until the account has opened the phone app. Close X keeps them
// in the mobile portal; it comes back on the next visit. It replaces the onboarding video on phone browsers: the video
// opens by itself only on a computer or inside the app. Never inside the app, never on a computer.
// No imports on purpose (runs under node --test); the Supabase client and the device are passed in.

// A "visit" on the phone browser: a new tab, a new sign-in (signing out forgets the tab's mark), or the same tab at
// least this long after the pop-up last showed.
export const NEXT_VISIT_MS = 30 * 60 * 1000
export const TAB_KEY = 'ohvara.getappShown'

// The tab's mark: { u: userId, at: ms } (P1140 stored just the userId; that reads as "no time", so it shows again).
export function readTabMark(raw) {
  try { const m = JSON.parse(raw); return m && typeof m === 'object' && m.u ? { u: String(m.u), at: Number(m.at) || 0 } : null } catch { return null }
}

// where: 'app' (inside the phone app) | 'phone' (a phone's web browser) | 'desktop'.
// state: { sheet, sheetAt, appOpened } from the server, or null when it couldn't be read.
// tabAt: when the pop-up last showed for this person in this tab (ms), or 0.
// Returns { sheet: open the pop-up now, mark: what to record, intro: may the onboarding video open by itself now }.
// A missing answer never opens the pop-up (we can't tell if they have the app); a phone browser never auto-plays the video.
export function decideArrival({ where, state, now = Date.now(), tabAt = 0 }) {
  if (where === 'phone') {
    if (!state || state.appOpened) return { sheet: false, mark: null, intro: false }
    const recent = tabAt > 0 && now - tabAt < NEXT_VISIT_MS
    return { sheet: !recent, mark: !recent && !state.sheet ? 'sheet_shown' : null, intro: false }
  }
  if (!state) return { sheet: false, mark: null, intro: true }
  if (where === 'app') return { sheet: false, mark: state.appOpened && state.sheet ? null : 'app_opened', intro: true }
  return { sheet: false, mark: state.sheet ? null : 'sheet_skipped', intro: true }
}

export async function loadArrivalState(supabase) {
  try {
    const { data, error } = await supabase.rpc('app_arrival_state')
    if (error || !data || typeof data !== 'object') return null
    return { sheet: data.sheet || null, sheetAt: data.sheet_at || null, appOpened: data.app_opened === true }
  } catch { return null }
}

export async function markArrival(supabase, what) {
  if (!['sheet_shown', 'sheet_skipped', 'app_opened'].includes(what)) return false
  try {
    const { error } = await supabase.rpc('mark_app_arrival', { p_what: what })
    return !error
  } catch { return false }
}

// One decision per person per page load, shared by the pop-up and the video (both ask; the first ask reads and
// records). `sheetTaken` makes the pop-up open once even if a shell remounts.
const decisions = new Map()
export function arrivalFor({ supabase, userId, where, storage = null, now = Date.now() }) {
  if (!supabase || !userId) return Promise.resolve({ sheet: false, mark: null, intro: true })
  if (!decisions.has(userId)) {
    let tabAt = 0
    try { const m = readTabMark(storage?.getItem(TAB_KEY)); if (m && m.u === userId) tabAt = m.at } catch { /* private window */ }
    decisions.set(userId, loadArrivalState(supabase).then(state => {
      const d = decideArrival({ where, state, now, tabAt })
      if (d.mark) markArrival(supabase, d.mark)
      if (d.sheet) { try { storage?.setItem(TAB_KEY, JSON.stringify({ u: userId, at: now })) } catch { /* private window */ } }
      return d
    }))
  }
  return decisions.get(userId)
}

const taken = new Set()
export function takeSheet(userId) {
  if (taken.has(userId)) return false
  taken.add(userId)
  return true
}

// Signing out: the next sign-in (even in this tab, without a reload) is a new visit.
export function forgetArrival(storage = null) {
  decisions.clear(); taken.clear()
  try { storage?.removeItem(TAB_KEY) } catch { /* private window */ }
}

export const _reset = () => { decisions.clear(); taken.clear() }
