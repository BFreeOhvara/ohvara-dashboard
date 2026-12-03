// P1120 — the signed-in agent's team (my_team) and their Kinward team line (my_team_line), for Team1120.jsx and the
// menus. Real data only: in sample mode both stay empty.
import { useCallback, useEffect, useState } from 'react'
import { TEAM } from '../hooks/teamReal'
import { useDataSource } from './data'

const settle = (p, set, empty) => p.then(set, () => set(empty))

export function useMyTeam() {
  const real = useDataSource() === 'real'
  const [s, setS] = useState({ data: null, loading: real })
  const refresh = useCallback(() => (real ? settle(TEAM.mine().then(d => ({ data: d, loading: false })), setS, { data: null, loading: false }) : Promise.resolve()), [real])
  useEffect(() => {
    if (!real) return undefined
    let alive = true
    TEAM.mine().then(d => { if (alive) setS({ data: d, loading: false }) }, () => { if (alive) setS({ data: null, loading: false }) })
    return () => { alive = false }
  }, [real])
  return { ...s, refresh }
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
