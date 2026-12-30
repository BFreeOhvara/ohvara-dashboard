// P1282 — submitted deals, and the leaderboard's place, for every screen they show on. Off (and nothing shown) until the
// agent's team is switched on.
import { useMemo, useSyncExternalStore } from 'react'
import { realDeals, teamPlace } from '../hooks/dealsReal1282'
import { useKept } from '../hooks/useKept'
import { allDeals, boardNow, waitingOf } from '../lib/deals1282.js'
import { isGone } from '../lib/personName.js'
import { memberBoard, withSellers } from '../lib/team1183.js'
import { useDataSource } from './data'
import { useAccount } from './kit'
import { sampleDeals } from './dealsSample1282'
import { sampleMemberPage, useTeamTab } from './useTeamPage'

const OFF = { on: false, ready: false, team: true, deals: [], sheets: [], kept: [], open: null, list: false }
const NONE = { get: () => OFF, sub: () => () => {} }
export function useDeals() {
  const real = useDataSource() === 'real'
  const user = useAccount()?.id
  const store = real ? (user ? realDeals(user) : null) : sampleDeals()
  const s = useSyncExternalStore((store || NONE).sub, (store || NONE).get, (store || NONE).get)
  return { ...s, store, real, all: allDeals(s), waiting: waitingOf(s) }
}
// The deal behind a lead or a client, for "Add a phone" and "Change it".
export const dealOf = (deals, { lead, client }) => deals.find(d => (lead && d.lead_id === lead) || (client && d.policy_id === client)) || null

// The leaderboard's own numbers: this week, or this month while nobody has a sale this week. null = no team, no card.
export function useTeamPlace() {
  const { on, real } = useDeals()
  const account = useAccount(); const team = useTeamTab()
  const kept = useKept('my-team-place', teamPlace, real && on)
  const data = real ? kept.data : team.visible && on ? sampleMemberPage(team.kind || 'house', account?.name) : null
  const quiet = !real && new URLSearchParams(window.location.search).get('week') === 'quiet'
  const board = useMemo(() => {
    if (!data?.agents) return null
    const all = withSellers(data.agents, data.senders).map(a => (quiet ? { ...a, today: { ap: 0, rank: a.today.rank }, week: { ap: 0, rank: a.week.rank } } : a))
    return boardNow((rows, p) => memberBoard(rows.filter(a => !isGone(a) || a[p]?.ap > 0), p), all)
  }, [data, quiet])
  return { board, team: data?.team || null, leads: team.show, reload: kept.reload }
}
