// P1127 — "This page ran into a problem" flashed for a moment after signing in, then the page loaded. A page that throws
// while its data or the sign-in is still settling (one render with half the data) used to go straight to the crash card
// and stayed there until something changed the address. Now every error boundary (shared/ErrorBoundary, the admin
// shell's AdminBoundary) first retries the page once, quietly, after a short wait. Only an error that happens again
// right away counts as real and lasting: then the newest-build check runs (P1001), the card shows with a helpful line,
// and the crash is written to bug_reports (signed in only) so the next one can be traced. Plain JS: runs under node --test.
import { recoverFrom } from './chunkReload.js'

export const RETRY_MS = 600 // the quiet wait before the one retry
export const CALM_MS = 15_000 // a retry that held this long fixed it; a later error gets its own retry

// Call from componentDidCatch. `b` is the boundary (state: { error, checking, retrying }).
export function onBoundaryCatch(b, error, info, where, { now = Date.now(), log = logCrash, recover = recoverFrom, wait = setTimeout } = {}) {
  if (!b._retriedAt || now - b._retriedAt > CALM_MS) {
    b._retriedAt = now
    b.setState({ retrying: true })
    clearTimeout(b._retryTimer)
    b._retryTimer = wait(() => { if (b.state.error === error) b.setState({ error: null, checking: false, retrying: false }) }, RETRY_MS)
    return 'retry'
  }
  b.setState({ retrying: false })
  log(error, info, where)
  recover(error).then(reloaded => { if (!reloaded && b.state.error === error) b.setState({ checking: false }) })
  return 'lasting'
}

// What the crash card says under its title: what happened, what to do, and a short reference.
export const crashRef = error => String(error?.message || error || 'Unknown error').replace(/\s+/g, ' ').slice(0, 140)

// One bug_reports row per page and message per visit (never on the sample /template or /preview pages, never signed
// out). Never throws.
const logged = new Set()
export async function logCrash(error, info, where = 'page') {
  try {
    const path = window.location.pathname
    if (/^\/(template|preview)(\/|$)/.test(path)) return false
    const msg = crashRef(error)
    const key = `${path}|${msg}`
    if (logged.has(key) || logged.size >= 10) return false
    logged.add(key)
    const { supabase } = await import('./supabase.js')
    const uid = (await supabase.auth.getSession())?.data?.session?.user?.id
    if (!uid) return false
    const stack = String(info?.componentStack || '').trim().split('\n').map(s => s.trim()).filter(Boolean).slice(0, 6).join(' < ')
    const build = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : 'dev' // eslint-disable-line no-undef
    await supabase.from('bug_reports').insert({
      reporter_id: uid,
      description: `[Automatic] The ${where} showed "ran into a problem": ${msg}${stack ? `\nWhere: ${stack}` : ''}\nBuild: ${build}`,
      page_url: window.location.href.slice(0, 500),
    })
    return true
  } catch {
    return false
  }
}
