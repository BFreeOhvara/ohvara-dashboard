import { useCallback, useMemo, useState } from 'react'
import { sampleActivity } from './activitySample1231.js'
import { byDay, countsOf, groupOf } from '../lib/activity1231.js'

const PAGE = 40
// P1231 — the Activity list: pages of rows, newest first, from the end of `from` (a day) back in time.
//   scope: agent (their own) · leader (their team) · admin (everyone)   who: null = everyone, else one person's id
export function useActivity({ scope, who, group, from }) {
  const { rows: all, people } = useMemo(() => sampleActivity(scope), [scope])
  const [undone, setUndone] = useState([])
  const mine = useMemo(() => (who ? all.filter(r => r.by === who) : all), [all, who])
  const list = useMemo(() => mine.filter(r => r.at.slice(0, 10) <= from && (!group || groupOf(r) === group)), [mine, group, from])
  const key = `${scope}|${who}|${group}|${from}`
  const [page, setPage] = useState({ key, n: 1 })
  const n = page.key === key ? page.n : 1
  const more = useCallback(() => setPage(p => ({ key, n: (p.key === key ? p.n : 1) + 1 })), [key])
  const shown = useMemo(() => list.slice(0, n * PAGE).map(r => (undone.includes(r.undo) ? { ...r, undo: null, undone: true } : r)), [list, n, undone])
  const days = useMemo(() => byDay(shown), [shown])
  return {
    days, people, more, hasMore: list.length > shown.length, loading: false, error: null,
    first: all.at(-1)?.at.slice(0, 10) || from,
    countsOn: useCallback(d => countsOf(mine, d), [mine]),
    undo: async id => setUndone(u => [...u, id]),
  }
}
