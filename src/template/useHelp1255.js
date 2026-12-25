// P1255 — which Help answers this person sees (helpFaq.js), for the desktop Help window, the phone Help screen and search.
// Every switch comes from the hook the feature itself reads, so Help never describes something they don't have; while one is
// still loading its answers aren't there yet.
import { useMemo } from 'react'
import { isNativeApp } from '../lib/native'
import { rank } from '../lib/finder.js'
import { HELP_GROUPS, helpFor } from './helpFaq.js'
import { useNews } from './Announce1242'
import { useAthena35 } from './useAthena35'
import { useTeamAthenaOn } from './useAthena1224'
import { useCallSheets } from './useCallSheet1241'
import { useMyStep } from './useMyStep1245'
import { useMySaving } from './useSaving1240'
import { useOldPolicies } from './useOldPolicy1250'
import { useProducts } from './useProducts'
import { useServicingOpen } from './useServicingOpen'
import { useTeamTab } from './useTeamPage'
import { useTrackerAsks } from './useTrackerAsks1233'

export function useHelp(phone = false) {
  const { has, serve } = useProducts(), leads = has('leads'), serveOpen = useServicingOpen()
  const { show: leader, kind, member, loading } = useTeamTab()
  const { on: sheets } = useCallSheets(), { on: her, data: herData } = useAthena35(), teamAthena = useTeamAthenaOn()
  const news = useNews(false), saving = !!useMySaving().data, old = !!useOldPolicies().data
  const own = useMyStep().on, asks = useTrackerAsks()
  const { on: newsOn, recruits } = news
  const house = kind === 'house', athena = her ? 'all' : teamAthena ? 'team' : null
  const ideas = her && !!herData?.ideas, theirs = !!asks.home?.own
  const list = useMemo(() => helpFor({ phone, native: isNativeApp(), leads, serve, serveOpen, known: !loading, leader, house, member, news: newsOn, portal: !!recruits, sheets, athena, ideas, saving, old, own: leader ? theirs : own }),
    [phone, leads, serve, serveOpen, loading, leader, house, member, newsOn, recruits, sheets, athena, ideas, saving, old, theirs, own])
  return { list }
}
// What the box in Help finds, best first; with nothing typed, everything in its groups: [[title, rows]].
export function helpGroups(list, q) {
  if (q.trim()) { const rows = rank(list.map(h => ({ ...h, title: h.q })), q); return rows.length ? [['', rows]] : [] }
  return HELP_GROUPS.map(([k, title]) => [title, list.filter(h => h.group === k)]).filter(([, rows]) => rows.length)
}
