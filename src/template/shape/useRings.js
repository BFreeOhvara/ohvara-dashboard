import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { useBell } from '../../hooks/useBell'
import { doorOn } from '../doorSample1237.js'
import { sampleEterna } from '../eternaSample1289.js'
import { useTeamTab } from '../useTeamPage'
import { ringsFor } from './rings.js'
import { useInAgency } from './useAgency'

// The new version's bell: its own lines (rings.js) and, for a Team Leader, who came in from Eterna and today's news about their people. The number on the bell and the list are
// the same thing, so reading one clears both.
let read = new Set()
const subs = new Set(), sub = f => { subs.add(f); return () => subs.delete(f) }, get = () => read
const team = '/agent/team'
export function useRings(leader = false) {
  const base = useBell('agent', leader), agency = useInAgency(), tab = useTeamTab(), got = useSyncExternalStore(sub, get, get), { markRead: markBase } = base
  const came = leader && doorOn() ? sampleEterna().came || 0 : 0
  const people = base.items.filter(i => i.type.startsWith('tracker_')).map(i => ({ ...i, to: (i.to || '').startsWith(team) ? i.to.slice('/agent'.length) : i.to })), key = people.map(i => `${i.id}${i.unread}`).join()
  const items = useMemo(() => [...ringsFor({ agency, team: tab.visible, came }, got), ...people].sort((a, b) => b.at.localeCompare(a.at)), [agency, tab.visible, came, got, key]) // eslint-disable-line react-hooks/exhaustive-deps
  const markRead = useCallback((ids = null) => { const all = ids || items.map(i => i.id); read = new Set([...read, ...all]); subs.forEach(f => f()); const theirs = all.filter(id => people.some(p => p.id === id)); if (theirs.length) markBase(theirs) }, [items, key, markBase]) // eslint-disable-line react-hooks/exhaustive-deps
  return { items, unread: items.filter(i => i.unread).length, markRead }
}
