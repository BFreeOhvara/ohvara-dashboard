// P1171 — the admin side's search: every admin page and its tabs, the + menu's adds and the rail's actions (they open
// their drawer), the week's numbers already on the admin's screen as answer rows, then clients, agents, VAs and leads.
import { useMemo } from 'react'
import Palette from '../template/Palette'
import { adminIndex, adminAnswers } from './findAdmin.js'
import { useIsOwner } from './owner'
import { useMyPayOn } from './useMyPay1284'
import { useAccount } from '../template/kit'
import { usd } from '../template/motion'
import { useAdmDay, useAdmMoney, useAdmPeriod } from './data'

const money = usd()

export default function AdminFind({ onClose, acts, rows, theme }) {
  const owner = useIsOwner(), pay = useMyPayOn()
  const account = useAccount()
  const { data: day } = useAdmDay()
  const { data: m } = useAdmMoney()
  const { data: wk } = useAdmPeriod('week')
  const index = useMemo(() => adminIndex({ owner, theme, pay }), [owner, theme, pay])
  const answers = useMemo(() => adminAnswers({
    revenue: m?.total, profit: wk?.profit, sold: day?.week?.sold, leadsIn: day?.week?.in,
    unmatched: day?.unassigned?.length || 0, failed: m?.failed?.length,
  }, money), [m, wk, day])
  return <Palette onClose={onClose} acts={acts} index={index} answers={answers} rows={rows} recentKey={`ov-find-recent:admin:${account?.id || 'preview'}`} placeholder="Search pages, actions, clients, agents, VAs, leads" />
}
