import { useCallback, useEffect, useMemo, useState } from 'react'
import { useOptionalAuth } from '../hooks/useAuth'
import { useActivityReal1231 } from '../hooks/activityReal1231'
import { DEFAULT_TZ, wallOf } from '../lib/agentReal.js'
import { byDay, countsOf, groupOf } from '../lib/activity1231.js'
import { useAdmSource } from '../adminshell/data'
import { useDataSource } from './data'
import { clockNow } from './leadLifecycle'
import { sampleActivity } from './activitySample1231.js'

const PAGE = 40
const NONE = []
// P1231 — the Activity list: pages of rows, newest first, from the end of `from` (a day) back in time.
//   scope: agent (their own) · leader (their team) · admin (everyone)   who: null = everyone, else one person's id
// Real rows come from hooks/activityReal1231.js.
function useSample({ scope, who, group, from, on }) {
  const { rows: all, people } = useMemo(() => (on ? sampleActivity(scope) : { rows: NONE, people: NONE }), [scope, on])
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
    days, people, more, hasMore: list.length > shown.length, loading: false, error: null, athena: scope !== 'agent',
    first: all.at(-1)?.at.slice(0, 10) || from,
    countsOn: useCallback(d => countsOf(mine, d), [mine]),
    undo: async id => setUndone(u => [...u, id]),
  }
}

// Sample or real, and today where this person is.
export function useActivityClock(scope) {
  const agent = useDataSource()
  const adm = useAdmSource()
  const { profile } = useOptionalAuth() || {}
  const real = (scope === 'admin' ? adm : agent) === 'real'
  const tz = profile?.timezone || DEFAULT_TZ
  const [ms, setMs] = useState(() => Date.now())
  useEffect(() => { if (!real) return undefined; const t = setInterval(() => setMs(Date.now()), 60000); return () => clearInterval(t) }, [real])
  return { real, tz, me: profile?.id || null, today: (real ? wallOf(ms, tz) : clockNow()).slice(0, 10) }
}

export function useActivity({ clock, ...q }) {
  const sample = useSample({ ...q, on: !clock.real })
  const real = useActivityReal1231({ ...q, on: clock.real && !!clock.me, tz: clock.tz, me: clock.me })
  return clock.real ? real : sample
}
