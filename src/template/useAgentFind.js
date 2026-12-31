// P1171 — the agent side's search data (desktop AgentFind and the phone ASearch): the role's index (findIndex.js agentIndex) built from what this agent's
// plan opens, plus, for Team Leaders and agency owners, the team's numbers as answer rows (read from the same
// team_page the Team page reads, only while search is open).
import { useMemo } from 'react'
import { agentIndex, teamAnswers } from './findIndex.js'
import { useCallSheets } from './useCallSheet1241'
import { useDeals } from './useDeals1282'
import { placesOf } from '../lib/deals1282.js'
import { useNavKeys, useProducts } from './useProducts'
import { useTeamTab, useTeamPage } from './useTeamPage'
import { canInvite } from './roleLabel1166'
import { useFreshOpen } from './useFreshOpen'
import { useServicingOpen } from './useServicingOpen'
import { teamTotals, leaderboard } from '../lib/team1120'
import { helpEntries } from './helpFaq.js'
import { useHelp } from './useHelp1255'
import { useRetentionOn } from './useRetention1270'
import { usePayOn } from './usePay1243'

export function useAgentIndex({ theme, phone = false } = {}) {
  const nav = useNavKeys()
  const teamTab = useTeamTab()
  const { has, serve } = useProducts()
  const freshOpen = useFreshOpen()
  const servicingSoon = !useServicingOpen() // P1011: Add servicing shows Coming soon while it's closed
  const invite = canInvite(teamTab)
  const { on: sheets } = useCallSheets()
  const dl = useDeals(), deals = dl.on && (placesOf(dl) || true)
  const pay = usePayOn(), payTeam = pay && !!teamTab.show && teamTab.kind === 'house' // P1286: Team on Pay, for who leads our own team
  const retention = useRetentionOn(teamTab.kind === 'house').data === 'team' // P1270
  const { on, list } = useHelp(phone) // P1255: Help's answers, only the ones this person sees in Help
  return useMemo(() => [...agentIndex({ nav, has, serve, sheets, deals, pay, payTeam, team: !!teamTab.show, member: !teamTab.show && !!teamTab.visible, invite, freshOpen, servicingSoon, theme, phone, retention }), ...(on ? helpEntries(list) : [])], [on, list, deals, sheets, pay, payTeam, nav, has, serve, teamTab.show, teamTab.visible, invite, freshOpen, servicingSoon, theme, phone, retention])
}

// Team AP / sales / appointments this month (and this week, today), and the month's top agent.
export function useTeamAnswers() {
  const page = useTeamPage()
  const agents = page.data?.agents
  return useMemo(() => {
    if (!agents) return []
    const top = leaderboard(agents, 'month')[0]
    const rows = teamAnswers({ month: teamTotals(agents, 'month'), week: teamTotals(agents, 'week'), today: teamTotals(agents, 'today'), top: top && (top.ap > 0 || top.sales > 0) ? top : null })
    return rows.map(r => (r.id === 'n-ap-month' ? { ...r, suggest: 2.5 } : r))
  }, [agents])
}

