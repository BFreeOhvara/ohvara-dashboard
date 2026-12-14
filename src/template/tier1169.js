// P1169: the hooks for tierWords1169.js (the signed-in agent's price column and role word).
import { useDataSource } from './data'
import { useMyTeam } from './useMyTeam'
import { useAgency } from './useAgency'
import { tierOf, roleWord } from './tierWords1169.js'
export { tierOf, roleWord, servicingPrice } from './tierWords1169.js'
export function useRoleWord() {
  const real = useDataSource() === 'real'
  const { data: mine } = useMyTeam()
  const { data: a } = useAgency()
  if (real) return roleWord(mine)
  if (!a?.team || a.member) return 'Agent'
  return a.team.kind === 'house' ? 'Team Leader' : 'Agency owner'
}

// The signed-in agent's column. Sample pages: ?agency=house|active (useAgency's sample team), else public.
export function useTier() {
  const real = useDataSource() === 'real'
  const { data: mine } = useMyTeam()
  const { data: a } = useAgency()
  if (real) return tierOf(mine)
  if (!a?.team) return 'public'
  return a.team.kind === 'house' ? 'house' : 'agency'
}
