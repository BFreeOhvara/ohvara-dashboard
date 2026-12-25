// P1171 — the agent side's search (desktop): the role's index plus, for Team Leaders and agency owners, the team's
// numbers as answer rows (useAgentFind.js).
import { useEffect, useRef, useState } from 'react'
import Palette from './Palette'
import { useAccount } from './kit'
import { useTeamTab } from './useTeamPage'
import { useProducts } from './useProducts'
import { usePhone } from './m/phone'
import { useAgentIndex, useTeamAnswers } from './useAgentFind'

// P1230: whether they lead a team is only known a moment after search opens (useTeamTab asks the server). The numbers load
// beside the one Palette and are handed to it; swapping to another component at that moment rebuilt the whole search
// (it opened twice and lost the letters already typed).
export function TeamNumbers({ onRows }) {
  const answers = useTeamAnswers()
  // P1255: the sample team page is a new object on every render, so handing the same numbers up again drew search forever and
  // the next screen never opened (Team Leaders on sample info, test accounts too). Same numbers = nothing to hand up.
  const sent = useRef(null)
  useEffect(() => { const now = JSON.stringify(answers); if (sent.current !== now) { sent.current = now; onRows(answers) } }, [answers, onRows])
  return null
}

const NONE = []
export default function AgentFind({ onClose, acts, theme }) {
  const account = useAccount()
  const phone = usePhone()
  const index = useAgentIndex({ theme, phone })
  const team = useTeamTab().show
  const [answers, setAnswers] = useState(NONE)
  const { serve } = useProducts() // P1179: no client or policy results without Servicing (their pages are closed)
  const props = { onClose, acts, index, noClients: !serve, recentKey: `ov-find-recent:agent:${account?.id || 'sample'}`, placeholder: serve ? 'Search pages, actions, clients, leads' : 'Search pages, actions, leads' }
  return <>{team && <TeamNumbers onRows={setAnswers} />}<Palette {...props} answers={team ? answers : NONE} /></>
}
