// P1223 — the Tracker's data: who's on it, their rows, and the counts the tab shows. api = the page's api; `tracker` on
// it holds the calls (sample today; the real ones arrive with the server part, and until then the tab stays hidden).
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { buildRows, countRows } from '../lib/tracker1223.js'
import { TRACKER_MOVED } from '../lib/team1120.js'
import { subscribe, snapshot } from './trackerSample1223.js'

export const hasTracker = api => typeof api?.tracker?.load === 'function'
export function useTracker(api, on = true) {
  const t = on && hasTracker(api) ? api.tracker : null
  const [s, setS] = useState({ data: null, error: null })
  const snap = useSyncExternalStore(subscribe, snapshot, snapshot)
  const load = useCallback(() => (t ? t.load().then(d => setS({ data: d, error: null }), e => setS(x => ({ data: x.data, error: e.message }))) : Promise.resolve()), [t])
  useEffect(() => { load() }, [load, snap])
  useEffect(() => { if (!t) return undefined; window.addEventListener(TRACKER_MOVED, load); return () => window.removeEventListener(TRACKER_MOVED, load) }, [t, load])
  const rows = useMemo(() => buildRows(s.data?.people, s.data?.rules), [s.data])
  const counts = useMemo(() => countRows(rows), [rows])
  return { on: !!t, api: t, ...s, rows, counts, reload: load }
}
