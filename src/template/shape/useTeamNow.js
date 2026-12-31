import { useCallback, useEffect, useMemo, useState } from 'react'
import { isOwnerView, leaderboard, withLive } from '../../lib/team1120'
import { withSellers } from '../../lib/team1183.js'
import { isGone } from '../../lib/personName.js'
import { countPeople, teamPeople } from '../../lib/team1244.js'
import { rememberPerson } from '../avatarHue'
import { useTracker } from '../useTracker1223'
import { useRoster } from '../useRoster1210'
import { useRecruits } from '../useRecruits1210'
import { useBook } from './useBook'

// P1293 — the team once, for the Team page and a leader's card on Overview: everybody on it with where they stand, who's off track, who's on a
// call, who just applied. The same reads as today's Team page (Team1159.jsx).
const EVERY = 4000
function useLive(api) {
  const [live, setLive] = useState([])
  const read = useCallback(() => (api.agentsLive ? api.agentsLive().then(setLive, () => {}) : Promise.resolve()), [api])
  useEffect(() => {
    let on = true, t = null
    const loop = async () => { if (!document.hidden) await read(); if (on) t = setTimeout(loop, EVERY) }
    loop()
    return () => { on = false; clearTimeout(t) }
  }, [read])
  return { live, reread: read }
}
export function useTeamNow(page, period = 'month') {
  const { data: d, api } = page, house = d.team.kind === 'house', tr = useTracker(api, house), roster = useRoster(api, house), rec = useRecruits(api, house), { live, reread } = useLive(api), mine = useMySales()
  const agents = useMemo(() => withLive(withMine(d.agents || [], mine), live), [d.agents, live, mine])
  agents.forEach(a => rememberPerson(a.agent_id, a.name, a.avatar_color))
  const people = teamPeople({ agents, roster: roster.rows, rows: tr.data ? tr.rows : [], leaders: tr.data?.leaders, period }), everyone = withSellers(agents, d.senders)
  return { d, api, house, owner: isOwnerView(d), tr, roster, rec, reread, agents, here: agents.filter(a => !isGone(a)), people, everyone, counts: countPeople(people), off: people.filter(p => p.status === 'off'), onCall: agents.filter(a => a.status === 'call'), board: boardOf(everyone, period) }
}
export const boardOf = (everyone, period) => leaderboard(everyone.filter(a => !isGone(a) || a[period]?.sales > 0 || a[period]?.ap > 0), period)

// What they sold today and this week, from their own policies, so the leaderboard, Overview and Clients say the same thing.
export const monday = iso => { const t = new Date(`${iso}T12:00:00Z`); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10) }
const plus = (iso, n) => { const t = new Date(`${iso}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10) }
export function useMySales() {
  const { rows, today } = useBook()
  return useMemo(() => {
    const sum = (from, to = today) => { const l = rows.filter(r => r.sold && r.sold >= from && r.sold <= to && !r.mine); return { sales: l.length, ap: l.reduce((t, r) => t + (Number(r.ap) || 0), 0), rows: l } }
    const mon = monday(today)
    return { today: sum(today), week: sum(mon), before: sum(plus(mon, -7), plus(mon, -1)) }
  }, [rows, today])
}
export const withMine = (agents, mine) => agents.map(a => (a.you || a.agent_id === 's-own' ? { ...a, you: true, today: { ...a.today, ...pick(mine.today) }, week: { ...a.week, ...pick(mine.week) } } : a))
const pick = ({ sales, ap }) => ({ sales, ap })
