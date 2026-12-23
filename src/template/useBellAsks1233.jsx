import { dayOf } from '../lib/notifications'
import { Needs, Settled } from './TrackerAsks1233'
import { useTrackerAsks } from './useTrackerAsks1233'

// P1233 — What the agent bell (desktop and phone) adds for a Team Leader; null for everyone else.
export function useBellAsks(close) {
  const t = useTrackerAsks()
  if (!t.on) return null
  return {
    count: t.needs.length, top: <Needs t={t} close={close} />,
    rows: t.done.map(q => ({ id: `ask-${q.id}`, at: q.said_at, group: dayOf(q.said_at).toLowerCase(), node: <Settled t={t} q={q} close={close} /> })),
  }
}
