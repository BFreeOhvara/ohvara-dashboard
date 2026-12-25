import { TEAM } from '../hooks/teamReal'
import { AGENCY } from '../hooks/agencyReal'
import { useWarmTabs, warmTeam } from '../hooks/useWarmTabs'
import { WarmReads } from '../hooks/WarmReads'
import { usePay } from './usePay1243'
import { useSampleActivity, useSampleAppointments, useSampleBilling, useSampleNeeds } from './data'

// P1236: the agent's other tabs, loaded quietly once the first page is on screen: Team, then Activity, Calendar and
// Billing (hooks/useWarmTabs.js). Real accounts only; both frames (desktop and phone) mount it.
function Reads() { useSampleActivity(); useSampleAppointments(); useSampleBilling(); useSampleNeeds(); usePay(); return null }
export function WarmAgent({ ready }) {
  useWarmTabs(ready, on => warmTeam(TEAM, AGENCY, on))
  return <WarmReads ready={ready} Reads={Reads} />
}
