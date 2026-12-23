// P1236 — the last answer a page got, kept for this signed-in user, so coming back shows the page right away and
// refreshes it in place. For reads that don't go through TanStack Query (the team, recruiting, tracker, admin pages);
// the query ones are already kept by their cache (App.jsx).
//
// One user's answers only: every entry carries the user it was read for (lib/accountScope.js), the whole store is
// cleared when the account changes, and a read that finishes after a switch is thrown away. In memory only: nothing is
// written to the device. Signed out (or the sample pages) nothing is kept.
import { scopeUser, onAccountReset } from './accountScope.js'

const EMPTY = Object.freeze({ data: null, error: null, done: false })
const box = new Map()  // key → { uid, snap, flight, seq }
const subs = new Map() // key → Set of listeners

const tell = key => { for (const f of [...(subs.get(key) || [])]) f() }
onAccountReset(() => { const keys = [...box.keys()]; box.clear(); keys.forEach(tell) })

const mine = key => { const e = box.get(key); return e && e.uid === scopeUser() ? e : null }
const entry = key => {
  const e = mine(key)
  if (e) return e
  const n = { uid: scopeUser(), snap: EMPTY, flight: null, seq: 0 }
  box.set(key, n)
  return n
}
const set = (key, e, snap) => { e.snap = snap; tell(key) }

export const keptSnap = key => mine(key)?.snap || EMPTY
export function watchKept(key, fn) {
  if (!subs.has(key)) subs.set(key, new Set())
  subs.get(key).add(fn)
  return () => subs.get(key)?.delete(fn)
}

// A dropped connection or a slow server keeps what's on screen; the server saying no (off the team, not a leader
// anymore) takes it away.
export const isHiccup = e => /fetch|network|load failed|time.?out|timed out|abort|offline|gateway|temporarily|\b50[0234]\b/i.test(String(e?.message || e || ''))

// Reads it. Two askers at once share one read; `fresh` (after a change) always asks again, and the newest ask wins.
export function readKept(key, fn, { fresh = false } = {}) {
  const e = entry(key)
  if (e.flight && !fresh) return e.flight
  const seq = ++e.seq
  const live = () => box.get(key) === e && e.uid === scopeUser() && e.seq === seq
  const p = Promise.resolve().then(fn).then(
    data => { if (live()) { e.flight = null; set(key, e, { data, error: null, done: true }) } },
    err => {
      if (!live()) return
      e.flight = null
      const keep = e.snap.data != null && isHiccup(err)
      set(key, e, { data: keep ? e.snap.data : null, error: err?.message || 'Couldn’t load this.', done: true })
    },
  )
  e.flight = p
  return p
}

// An answer that came back from a save (the server returns the whole page again).
export function putKept(key, data) {
  const e = entry(key)
  e.seq++; e.flight = null
  set(key, e, { data, error: null, done: true })
}

// Pages that are handed their api (the real one, or the sample one): each api keeps its own answers, so sample info can
// never be read back as real.
const names = new WeakMap()
let named = 0
export function apiKey(api, name) {
  if (!api) return `none:${name}`
  if (!names.has(api)) names.set(api, ++named)
  return `api${names.get(api)}:${name}`
}

export function _resetKeepForTests() { box.clear(); subs.clear() }
