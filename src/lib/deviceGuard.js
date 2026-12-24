// P1172 — one computer + one phone per account. Pure helpers (no Supabase / Capacitor import, so node --test runs
// them) plus a tiny event for "this device was signed out because the account signed in elsewhere".
// Server side: migration 334 (device_sign_in, session_guard, device_out_reason). React side: AuthProvider.

export const OUT_KEYS = {
  note: 'ohvara-signed-out',      // same key as P970's note (sessionStorage); the value is 'replaced_web' | 'replaced_phone'
  email: 'ohvara-out-email',      // the email of the account that was signed out, to fill the sign-in form
}
export const GUARD_MARK = 'signed_out_elsewhere'
export const HEARTBEAT_MS = 60 * 1000

// 'phone' = the Ohvara app; any browser (a phone's browser too) is the computer seat.
export const deviceKind = native => (native ? 'phone' : 'web')

// "Chrome on Windows", "Safari on iPhone", "Ohvara app on Android". Never the full user agent.
export function deviceLabel(ua = '', native = false) {
  const os = /iPhone|iPod/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : ''
  const on = os ? ` on ${os}` : ''
  if (native) return `Ohvara app${on}`
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser'
  return `${br}${on}`
}

// The device's time zone ("America/Chicago"): the rough location the security email names. null when unknown.
export function devicePlace(intl = globalThis.Intl) {
  try { const z = intl.DateTimeFormat().resolvedOptions().timeZone; return /^[A-Za-z_]+\/[A-Za-z_/+-]+$/.test(z || '') ? z : null } catch { return null }
}

// The session id inside a Supabase access token (its JWT). null when it can't be read.
const claim = (token, k) => {
  try {
    const part = String(token || '').split('.')[1]
    if (!part) return null
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const json = JSON.parse(globalThis.atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)))
    return typeof json[k] === 'string' ? json[k] : null
  } catch { return null }
}
export const sessionIdOf = token => claim(token, 'session_id')
// P1246: a recruit's sign-in says so itself. Their account can make five calls and no others, so nothing else is tried for them.
export const isRecruitToken = token => claim(token, 'role') === 'recruit'

// A PostgREST answer from the guard: HTTP 401 whose body carries the mark.
export const isGuardAnswer = (status, text) => status === 401 && String(text || '').includes(GUARD_MARK)

// What the signed-out screen says. kind = the kind of THIS device (the one signed out).
export function outText(note) {
  const what = note === 'replaced_phone' ? 'phone' : note === 'replaced_web' ? 'computer' : null
  if (!what) return null
  // P1189: says what happened first (the newest sign-in always wins; nothing is ever refused).
  const here = what === 'phone' ? 'this phone' : 'this computer'
  return {
    title: `You signed in on another ${what}`,
    body: `So ${here} was signed out. Sign in again to use it here (that signs the other ${what} out). If this wasn’t you, change your password.`,
  }
}

// ── the event ──
const subs = new Set()
export function onSignedOutElsewhere(fn) { subs.add(fn); return () => subs.delete(fn) }
export function signedOutElsewhere(info = {}) { subs.forEach(f => { try { f(info) } catch { /* listener */ } }) }

// fetch wrapper for the Supabase client: passes every answer through untouched, and tells the listeners when one is
// the guard's 401. Reads a clone, so the caller's body is never consumed.
export function guardedFetch(base) {
  return async (...args) => {
    const res = await base(...args)
    if (res.status === 401) {
      try { if (isGuardAnswer(401, await res.clone().text())) signedOutElsewhere({ from: 'request' }) } catch { /* unreadable */ }
    }
    return res
  }
}
