// P1232 — where I am with joining our team (join_team_view). Real accounts only; sample mode uses joinSample1232.js.
import { useCallback, useEffect, useState } from 'react'
import { JOIN } from '../hooks/teamReal'

export function useJoinView(on) {
  const [s, setS] = useState({ data: null, loading: on })
  const refresh = useCallback(() => (on ? JOIN.view().then(d => setS({ data: d, loading: false }), () => setS(x => ({ ...x, loading: false }))) : Promise.resolve()), [on])
  useEffect(() => {
    if (!on) return undefined
    let alive = true
    JOIN.view().then(d => { if (alive) setS({ data: d, loading: false }) }, () => { if (alive) setS({ data: null, loading: false }) })
    return () => { alive = false }
  }, [on])
  return { ...s, refresh }
}
