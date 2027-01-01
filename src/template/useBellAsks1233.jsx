import { dayOf } from '../lib/notifications'
import { Needs, Settled } from './TrackerAsks1233'
import { useTrackerAsks } from './useTrackerAsks1233'
import { useTurns } from './useTurns1300'
import { TurnsNeed } from './Turns1300'
import { useNavigate } from 'react-router-dom'
import { BellStep, QuietNow } from './Own1245'
import { useMyStep } from './useMyStep1245'
import { paths } from './paths'

// P1233 — What the agent bell (desktop and phone) adds for a Team Leader; null for everyone else.
// P1245: an agent's own question is answered here too; a leader of a team whose agents update themselves sees who has gone quiet
// (news, so it isn't counted) instead of questions.
export function useBellAsks(close) {
  const t = useTrackerAsks(), m = useMyStep(), nav = useNavigate(), turns = useTurns(), n = turns.mine.length // P1300: what waits for this leader, first
  const mine = n > 0 && <TurnsNeed t={turns} close={close} />
  if (!t.on && !n) return m.card?.kind === 'ask' || m.said ? { count: m.count, top: <BellStep m={m} />, rows: [] } : null
  if (!t.on || t.home.own) return { count: n, top: <>{mine}{t.on && <QuietNow close={close} openPerson={id => nav(`${paths.team()}?tab=agents&person=${id}`)} />}</>, rows: [] }
  return {
    count: n + t.needs.length, top: <>{mine}<Needs t={t} close={close} title={n ? 'Questions' : undefined} /></>,
    rows: t.done.map(q => ({ id: `ask-${q.id}`, at: q.said_at, group: dayOf(q.said_at).toLowerCase(), node: <Settled t={t} q={q} close={close} /> })),
  }
}
