// P1255 — which Help answers this person sees (helpFaq.js), for the desktop Help window, the phone Help screen and search.
// Every switch comes from the hook the feature itself reads, so Help never describes something they don't have; while one is
// still loading its answers aren't there yet.
import { useMemo } from 'react'
import { isNativeApp } from '../lib/native'
import { rank } from '../lib/finder.js'
import { useIsTestAccount } from '../hooks/useIsTestAccount'
import { useDataSource } from './data'
import { HELP_GROUPS, helpFor } from './helpFaq.js'
import { newHelp, OLD_HELP } from './helpOld1255.js'
import { useMyTeam } from './useMyTeam'
import { useNews } from './Announce1242'
import { useAthena35 } from './useAthena35'
import { useTeamAthenaOn } from './useAthena1224'
import { useCallSheets } from './useCallSheet1241'
import { useDeals } from './useDeals1282'
import { placesOf } from '../lib/deals1282.js'
import { useMyStep } from './useMyStep1245'
import { useMySaving } from './useSaving1240'
import { useOldPolicies } from './useOldPolicy1250'
import { usePayOn } from './usePay1243'
import { useProducts } from './useProducts'
import { useServicingOpen } from './useServicingOpen'
import { useRetentionOn } from './useRetention1270'
import { useTeamTab } from './useTeamPage'
import { useTrackerAsks } from './useTrackerAsks1233'
import { useWay } from './useWay1300'

// P1298: the sample’s new look has some things in another place, so it says that part of an answer its own way (shape/helpPlaces.js). Nobody else sets it.
export const moved = { to: null }

// Does this person have the new Help? (helpOld1255.js)
export function useHelpOn() {
  const sample = useDataSource() !== 'real', test = useIsTestAccount(), team = useMyTeam().data?.team?.id || null
  return newHelp({ sample, test, team })
}

export function useHelp(phone = false) {
  const on = useHelpOn()
  const { has, serve } = useProducts(), leads = has('leads'), serveOpen = useServicingOpen()
  const { show: leader, kind, member, loading } = useTeamTab()
  const { on: sheets } = useCallSheets(), { on: her, data: herData } = useAthena35(), teamAthena = useTeamAthenaOn()
  const dl = useDeals(), deals = dl.on && (placesOf(dl) || true), alone = dl.on && dl.team === false
  const news = useNews(false, on), saving = !!useMySaving(on).data, olds = !!useOldPolicies(on).data, oldCall = !!useDeals().old_on, old = olds && oldCall ? 'call' : olds, pay = usePayOn()
  const retention = useRetentionOn(on && kind === 'house').data || null // P1270: 'team' | 'own'
  const own = useMyStep().on, asks = useTrackerAsks(), { on: way, data: mine } = useWay(), packet = !!(way ? mine?.me?.packet : mine?.fix) // P1301: their team has Eterna, or Eterna wants something fixed
  const { on: newsOn, recruits } = news
  const house = kind === 'house', athena = her ? 'all' : teamAthena ? 'team' : null
  const ideas = her && !!herData?.ideas, eterna = her && !!herData?.thumbs, theirs = !!asks.home?.own
  const list = useMemo(() => (!on ? OLD_HELP : helpFor({ phone, native: isNativeApp(), leads, serve, serveOpen, known: !loading, leader, house, member, news: newsOn, portal: !!recruits, sheets, deals, alone, athena, eterna, ideas, saving, old, pay, retention, own: leader ? theirs : own, way, packet })),
    [on, phone, leads, serve, serveOpen, loading, leader, house, member, newsOn, recruits, sheets, deals, alone, athena, eterna, ideas, saving, old, pay, retention, theirs, own, way, packet])
  return { on, list: useMemo(() => (moved.to ? moved.to(list) : list), [list]) }
}
// What the box in Help finds, best first; with nothing typed, everything in its groups: [[title, rows]].
export function helpGroups(list, q) {
  if (q.trim()) { const rows = rank(list.map(h => ({ ...h, title: h.q })), q); return rows.length ? [['', rows]] : [] }
  if (list === OLD_HELP) return [['Common questions', list]]
  return HELP_GROUPS.map(([k, title]) => [title, list.filter(h => h.group === k)]).filter(([, rows]) => rows.length)
}
