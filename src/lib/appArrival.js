// P1140 — Get the app on arrival. Right after a new account lands in the portal on a phone's web browser (never inside
// the phone app, never on a computer), the "Get the phone app" sheet opens by itself, once per person. The agent
// onboarding video waits for the app: a phone browser plays it only on a later visit, and only if they still haven't
// opened the app. Server: app_arrival_state() / mark_app_arrival() (migration 316).
// No imports on purpose (runs under node --test); the Supabase client and the device are passed in.

// A "later visit" on the phone browser: a new tab, or the same tab at least this long after the sheet showed.
export const NEXT_VISIT_MS = 30 * 60 * 1000
export const TAB_KEY = 'ohvara.getappShown'

// where: 'app' (inside the phone app) | 'phone' (a phone's web browser) | 'desktop'.
// state: { sheet, sheetAt, appOpened } from the server, or null when it couldn't be read.
// Returns { sheet: open the sheet now, mark: what to record, intro: may the onboarding video open by itself now }.
// A missing answer never opens the sheet and leaves the video as it was before P1140.
export function decideArrival({ where, state, now = Date.now(), tabShown = false }) {
  if (!state) return { sheet: false, mark: null, intro: true }
  if (where === 'app') return { sheet: false, mark: state.appOpened && state.sheet ? null : 'app_opened', intro: true }
  if (where !== 'phone') return { sheet: false, mark: state.sheet ? null : 'sheet_skipped', intro: true }
  if (!state.sheet && !state.appOpened) return { sheet: true, mark: 'sheet_shown', intro: false }
  // Phone browser after that: the video is saved for the app once they've opened it.
  if (state.appOpened) return { sheet: false, mark: null, intro: false }
  if (state.sheet !== 'shown') return { sheet: false, mark: null, intro: true }
  const at = state.sheetAt ? Date.parse(state.sheetAt) : NaN
  const later = !tabShown || !Number.isFinite(at) || now - at >= NEXT_VISIT_MS
  return { sheet: false, mark: null, intro: later }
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

// One decision per person per page load, shared by the sheet and the video (both ask; the first ask reads and
// records). `sheetTaken` makes the sheet open once even if a shell remounts.
const decisions = new Map()
export function arrivalFor({ supabase, userId, where, storage = null, now = Date.now() }) {
  if (!supabase || !userId) return Promise.resolve({ sheet: false, mark: null, intro: true })
  if (!decisions.has(userId)) {
    let tabShown = false
    try { tabShown = storage?.getItem(TAB_KEY) === userId } catch { /* private window */ }
    decisions.set(userId, loadArrivalState(supabase).then(state => {
      const d = decideArrival({ where, state, now, tabShown })
      if (d.mark) markArrival(supabase, d.mark)
      if (d.sheet) { try { storage?.setItem(TAB_KEY, userId) } catch { /* private window */ } }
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

export const _reset = () => { decisions.clear(); taken.clear() }
