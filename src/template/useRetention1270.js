// P1270 — where the Retention numbers come from: retention_team (a leader's team) and retention_mine (an agent's own).
// retention_on is the cheap question every page may ask: 'team', 'own' or null. Sample portal: retentionSample1270.js.
import { useState } from 'react'
import { TEAM } from '../hooks/teamReal'
import { useKept } from '../hooks/useKept'
import { useDataSource } from './data'
import { SAMPLE_RETENTION, retentionSample } from './retentionSample1270.js'

const useApi = () => { const real = useDataSource() === 'real'; return { api: real ? TEAM.retention : SAMPLE_RETENTION, at: real ? '' : `-sample-${retentionSample()}` } }

export function useRetentionOn(on = true) {
  const { api, at } = useApi()
  return useKept(`retention-on${at}`, api.on, on)
}
// While another month loads, the one on screen stays.
export function useRetention({ mine = false, month = null, on = true } = {}) {
  const { api, at } = useApi()
  const k = useKept(`retention-${mine ? 'mine' : 'team'}-${month || 'now'}${at}`, () => (mine ? api.mine(month) : api.team(month)), on)
  const [held, setHeld] = useState(null)
  if (k.data && k.data !== held) setHeld(k.data)
  return { ...k, data: k.data || (k.loading ? held : null), turning: k.loading && !!held, api }
}
