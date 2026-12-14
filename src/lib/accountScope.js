// P1173 — one account's data never shows under another. Brayden (Dec 14): signed in as Nate, then as Test Agent in the
// same browser, and Overview flashed Nate's before Test Agent's loaded. The fix, for every role and the phone apps:
//   - every cached query is keyed by the signed-in user's id (scopedHash, App.jsx's QueryClient), so a page can only
//     ever read the current user's cache; another user's entry is simply a different key (empty: the loading state);
//   - when the signed-in user changes or signs out (switchAccount, called from useAuth before anything renders) the
//     query cache, realtime channels, the in-memory stores that registered here (onAccountReset) and the browser
//     storage that holds account data are all cleared.
// No React here, so the stores and the tests can use it directly.
import { hashKey } from '@tanstack/react-query'

let scope = null // the signed-in user's id, null when signed out
export const scopeUser = () => scope

const resets = new Set()
// A module-level store of account data registers its own clear-out. Returns the unregister function.
export function onAccountReset(fn) {
  resets.add(fn)
  return () => resets.delete(fn)
}

// TanStack Query's queryKeyHashFn: the key's own hash, under the user's id. invalidateQueries / removeQueries still
// match by the key itself (partial match), so every existing call keeps working.
export const scopedHash = queryKey => hashKey([scope || 'signed-out', ...(Array.isArray(queryKey) ? queryKey : [queryKey])])

// Browser storage that holds one account's data (device preferences — theme, sound, the OTA note — stay).
export const ACCOUNT_LOCAL = ['ohvara-adm-recent-search', 'ohvara-adm-feed-seen']
export const ACCOUNT_LOCAL_PREFIXES = ['ohvara.va-desk.checklist.']
export const ACCOUNT_SESSION = ['ohvara-practice']
// Which account last used this browser, so a different one signing in (even after a reload) clears the above.
export const LAST_KEY = 'ohvara-account-last'

export function purgeAccountStorage(local, session) {
  for (const store of [local, session]) {
    if (!store) continue
    try {
      const names = store === local ? ACCOUNT_LOCAL : ACCOUNT_SESSION
      for (const k of names) store.removeItem(k)
      if (store === local) {
        const all = []
        for (let i = 0; i < store.length; i++) all.push(store.key(i))
        for (const k of all) if (k && ACCOUNT_LOCAL_PREFIXES.some(p => k.startsWith(p))) store.removeItem(k)
      }
    } catch { /* storage blocked */ }
  }
}

const safe = get => { try { return get() } catch { return null } }

// The signed-in user is now `uid` (null = signed out). Returns true when it changed and everything was cleared.
// qc: the QueryClient; db: the Supabase client (its realtime channels are dropped).
export function switchAccount(uid, { qc, db, local = safe(() => window.localStorage), session = safe(() => window.sessionStorage) } = {}) {
  const next = uid || null
  // The browser's last account: a different one (or signing out) clears the account storage, reload or not.
  let last = null
  try { last = local?.getItem(LAST_KEY) ?? null } catch { /* storage blocked */ }
  if (last !== next) {
    if (last !== null) purgeAccountStorage(local, session)
    try { if (next) local?.setItem(LAST_KEY, next); else local?.removeItem(LAST_KEY) } catch { /* storage blocked */ }
  }
  if (next === scope) return false
  scope = next
  try { qc?.cancelQueries() } catch { /* nothing in flight */ }
  try { qc?.clear() } catch { /* already empty */ }
  try { db?.removeAllChannels?.() } catch { /* no realtime */ }
  for (const fn of resets) { try { fn() } catch (err) { console.error('[accountScope] reset failed:', err) } }
  return true
}

// Tests only.
export function _resetScopeForTests() { scope = null }
