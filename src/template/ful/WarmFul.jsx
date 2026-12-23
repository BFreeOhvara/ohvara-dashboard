import { WarmReads } from '../../hooks/WarmReads'
import { useFulClients, useFulPay, useFulSchedule, useFulAgents, useFulThreads } from './data'

// P1236: the VA's other tabs, loaded quietly once Today is on screen (hooks/useWarmTabs.js).
function Reads() { useFulClients(); useFulPay(); useFulSchedule(); useFulAgents(); useFulThreads(); return null }
export const WarmFul = ({ ready }) => <WarmReads ready={ready} Reads={Reads} />
