// P1223 — the Tracker as Brayden sees it (Admin › Agents › Tracker, desktop and phone): everyone, and the only place an
// Eterna export or the Onboarding sheet is brought in. `on` is false until the real calls exist, so the tab stays hidden.
import { TEAM } from '../hooks/teamReal'
import { useAdmSource } from './data'
import { SAMPLE_TEAM_API } from '../template/useTeamPage'
import { useTracker } from '../template/useTracker1223'

export function useAdminTracker() {
  const real = useAdmSource() === 'real'
  return { ...useTracker(real ? TEAM : SAMPLE_TEAM_API), real }
}
