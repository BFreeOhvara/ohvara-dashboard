// P1119 — the signed-in agent's fresh-lead results (my_lead_results) for FreshLeads1119.jsx. Real data only: in sample
// mode it stays null and the card renders nothing (useMyTeam.js does the same).
import { useEffect, useState } from 'react'
import { RESULTS } from '../hooks/leadResultsReal'
import { useDataSource } from './data'

export function useLeadResults() {
  const real = useDataSource() === 'real'
  const [data, setData] = useState(null)
  useEffect(() => {
    if (!real) return undefined
    let alive = true
    RESULTS.mine().then(d => { if (alive) setData(d) }, () => { if (alive) setData(null) })
    return () => { alive = false }
  }, [real])
  return real ? data : null
}
