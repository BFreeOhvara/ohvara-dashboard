// P1223 — the Tracker's data: who's on it, their rows, and the counts the tab shows. api = the page's api; `tracker` on
// it holds the calls (sample today; the real ones arrive with the server part, and until then the tab stays hidden).
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { useKept } from '../hooks/useKept'
import { apiKey } from '../lib/keep.js'
import { buildRows, countRows } from '../lib/tracker1223.js'
import { withCourse } from '../lib/path1234.js'
import { withQuiet } from '../lib/plan1246.js'
import { ownRows } from '../lib/own1245.js'
import { TRACKER_MOVED } from '../lib/team1120.js'
import { subscribe, snapshot } from './trackerSample1223.js'

export const hasTracker = api => typeof api?.tracker?.load === 'function'
export function useTracker(api, on = true) {
  const t = on && hasTracker(api) ? api.tracker : null
  const snap = useSyncExternalStore(subscribe, snapshot, snapshot)
  const { data, error, reload: load } = useKept(apiKey(t, 'tracker'), () => t.load(), !!t)
  const seen = useRef(snap)
  useEffect(() => { if (seen.current !== snap) { seen.current = snap; load() } }, [load, snap]) // a sample change
  useEffect(() => { if (!t) return undefined; window.addEventListener(TRACKER_MOVED, load); return () => window.removeEventListener(TRACKER_MOVED, load) }, [t, load])
  // P1245: people update themselves, so an open page looks again every minute.
  const own = !!data?.own
  useEffect(() => { if (!t || !own) return undefined; const i = window.setInterval(() => { if (document.visibilityState === 'visible') load() }, 60000); return () => window.clearInterval(i) }, [t, own, load])
  const rows = useMemo(() => {
    const lead = new Set((data?.leaders || []).map(l => l.id)) // P1244: a leader is on the list, never judged
    const people = data?.people?.map(p => (p.agent_id && lead.has(p.agent_id) ? { ...p, leader: true } : p))
    return ownRows(withQuiet(withCourse(buildRows(people, data?.rules), people, data?.rules), data?.rules), data?.own, data?.rules)
  }, [data])
  const counts = useMemo(() => countRows(rows), [rows])
  return { on: !!t, api: t, data, error, rows, counts, reload: load }
}
