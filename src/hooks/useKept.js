import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { keptSnap, putKept, readKept, watchKept } from '../lib/keep.js'

// P1236 — a page's data, kept for this user (lib/keep.js): { data, error, loading, reload, put }. The first time it
// loads; after that the last answer is there at once and is refreshed quietly. `loading` is only true with nothing to
// show. Everyone using the same key sees the same answer, so a change made in one place shows in all of them.
export function useKept(key, fn, on = true) {
  const ask = useRef(fn)
  useEffect(() => { ask.current = fn })
  const snap = useSyncExternalStore(
    useCallback(f => watchKept(key, f), [key]),
    useCallback(() => keptSnap(key), [key]),
  )
  useEffect(() => { if (on) readKept(key, () => ask.current()) }, [key, on])
  const reload = useCallback(() => (on ? readKept(key, () => ask.current(), { fresh: true }) : Promise.resolve()), [key, on])
  const put = useCallback(d => putKept(key, d), [key])
  return on ? { data: snap.data, error: snap.error, loading: !snap.done, reload, put } : { data: null, error: null, loading: false, reload, put }
}
