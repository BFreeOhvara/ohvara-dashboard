import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SubmittedCard } from '../EternaPeople1289'
import { usePhone } from '../m/phone'
import { hasSubs, readEterna } from '../../lib/eterna1289.js'
import { withRules } from '../../lib/tracker1223.js'

// P1293 — what the team submitted in Eterna (P1289), next to the leaderboard instead of on top of the Agents list: both are how the team is
// selling, and the two numbers count different deals, so they're read side by side. A tap has it by person, and a person opens their page.
export default function Submitted({ t }) {
  const go = useNavigate(), phone = usePhone(), [period, setPeriod] = useState('month'), d = t.tr.data, e = d ? readEterna(d.eterna, withRules(d.rules)) : null
  if (!hasSubs(e)) return null
  return <SubmittedCard e={e} people={t.people} left={(d.people || []).filter(p => p.out)} period={period} onPeriod={setPeriod} onOpen={id => go(`/team?person=${id}`)} phone={phone} />
}
