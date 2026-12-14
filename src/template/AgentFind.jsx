// P1171 — the agent side's search (desktop): the role's index plus, for Team Leaders and agency owners, the team's
// numbers as answer rows (useAgentFind.js).
import Palette from './Palette'
import { useAccount } from './kit'
import { useTeamTab } from './useTeamPage'
import { useProducts } from './useProducts'
import { usePhone } from './m/phone'
import { useAgentIndex, useTeamAnswers } from './useAgentFind'

function TeamPalette(props) {
  const answers = useTeamAnswers()
  return <Palette {...props} answers={answers} />
}

export default function AgentFind({ onClose, acts, theme }) {
  const account = useAccount()
  const phone = usePhone()
  const index = useAgentIndex({ theme, phone })
  const team = useTeamTab().show
  const { serve } = useProducts() // P1179: no client or policy results without Servicing (their pages are closed)
  const props = { onClose, acts, index, noClients: !serve, recentKey: `ov-find-recent:agent:${account?.id || 'sample'}`, placeholder: serve ? 'Search pages, actions, clients, leads' : 'Search pages, actions, leads' }
  return team ? <TeamPalette {...props} /> : <Palette {...props} />
}
