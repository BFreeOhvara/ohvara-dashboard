// P1240 — where the "Needs saving" lists come from: save_mine (an agent's own) and save_team (their leaders'). Null = this team
// doesn't have it, and nothing shows. Sample portal: savingSample1240.js.
import { TEAM } from '../hooks/teamReal'
import { useKept } from '../hooks/useKept'
import { useDataSource } from './data'
import { SAMPLE_SAVING, savingOn } from './savingSample1240.js'

export function useMySaving(on = true) {
  const real = useDataSource() === 'real', api = real ? TEAM.saving : SAMPLE_SAVING
  return { ...useKept(real ? 'save-mine' : `save-mine-sample-${savingOn()}`, api.mine, on), api, real }
}
export function useTeamSaving(on = true) {
  const real = useDataSource() === 'real', api = real ? TEAM.saving : SAMPLE_SAVING
  return { ...useKept(real ? 'save-team' : `save-team-sample-${savingOn()}`, api.team, on), api, real }
}
