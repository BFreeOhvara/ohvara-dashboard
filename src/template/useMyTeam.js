// P1120 — the signed-in agent's team (my_team) and their Kinward team line (my_team_line), for Team1120.jsx and the
// menus. Real data only: in sample mode both stay empty.
import { useCallback, useEffect, useState } from 'react'
import { TEAM } from '../hooks/teamReal'
import { useKept } from '../hooks/useKept'
import { useAdminTeam, useDataSource } from './data'

const settle = (p, set, empty) => p.then(set, () => set(empty))

export function useMyTeam() {
  const admin = useAdminTeam(), real = useDataSource() === 'real' && !admin // P1285: an admin is on no team
  // P1236: one shared answer (a dozen places ask), kept for this user, so the Team tab never waits on it again.
  const { data, loading, reload } = useKept('my-team', TEAM.mine, real)
  return { data, loading, refresh: reload }
}

export function useTeamLine(on) {
  const [line, setLine] = useState(null)
  const refresh = useCallback(() => (on ? settle(TEAM.line(), setLine, null) : Promise.resolve()), [on])
  useEffect(() => {
    if (!on) return undefined
    let alive = true
    TEAM.line().then(l => { if (alive) setLine(l) }, () => { if (alive) setLine(null) })
    return () => { alive = false }
  }, [on])
  return { line, refresh }
}
