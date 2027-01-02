import { useMemo, useState } from 'react'
import { Drawer, Seg } from '../kit'
import TeamWins from '../TeamWins1188'
import { useTeamMemberPage } from '../useTeamPage'
import { LogoWait } from '../../components/shared/Loader'
import { PageError } from '../../components/shared/PageError'
import { PERIODS, leaderWord, periodWord } from '../../lib/team1120'
import { memberRoster, withSellers } from '../../lib/team1183.js'
import { isGone } from '../../lib/personName.js'
import { BoardRows } from './Board'
import { placeWords, totalsOf, usePeriod } from './place'
import { onSampleDay } from './clock'
import { Av, Tag } from './bits'
import { Ringing } from './people'
import { Podium } from './Podium'
import { split } from './split.js'
import { Btn, Card, Page, Stat } from './ui'
import Contests from './Contests'
import { boardOf, useMySales, withMine } from './useTeamNow'

// Their own newest win is the deal in their Clients, not a made-up one with another number.
const asSold = (wins, mine) => { const r = mine.week.rows[0], at = '2026-11-02T17:58:00Z', i = wins.findIndex(w => w.agent_id === 's-own'); return !r || i < 0 ? wins : wins.map((w, k) => (k === i ? { ...w, carrier: r.carrier, product: r.product || null, ap: r.ap, at } : w)).sort((a, b) => String(b.at).localeCompare(String(a.at))) }

// P1302 — the leaderboard, the same for a leader (a tab on Team) and an agent: the numbers, then the first three on the podium and everybody else as a list
// under it, for today, this week, this month or all of it. Contests and the team's wins (and for a leader what was submitted, for an agent who's on the team)
// are one tap deeper, at the foot of it. deep: [{ key, label, title, sub, el }]
const SPAN = { today: 'Today', week: 'Week', month: 'Month', all: 'All' }
export function Ranks({ rows, period, onPeriod, totals, wins, agents, api, onChange, sales = true, deep = [], onOpen = null }) {
  const mine = useMySales(), [open, setOpen] = useState(null), { stand, rest } = split(rows), at = rows.findIndex(a => a.you), [first3, ...more] = totals, when = periodWord(period)
  const sheets = [{ key: 'wins', label: 'Team wins', title: 'Team wins', el: <div className="nw-wins nw-bare"><TeamWins wins={asSold(wins.map(w => ({ ...w, at: onSampleDay(w.at) })), mine)} agents={agents} api={api} onChange={onChange} /></div> }, { key: 'contests', label: 'Contests', title: 'Contests', el: <div className="nw-bare"><Contests /></div> }, ...deep]
  return <>
    <div className={`nw-stats is-${1 + more.length + (at >= 0 ? 1 : 0)}`} role="group" aria-label={`Whole team, ${when}`} data-pieces="">
      <Stat one title={first3[0]} fig={first3[1]} small={`${when[0].toUpperCase()}${when.slice(1)}, from ${rows.filter(a => a.ap > 0).length} of ${rows.length} people`} />
      {at >= 0 && <Stat title="Your place" fig={`${rows[at].rank} of ${rows.length}`} small={placeWords(rows, period).replace(/\.$/, '')} />}
      {more.map(([k, v]) => <Stat key={k} title={k} fig={v} small={`The whole team, ${when}`} />)}
    </div>
    <Card title="Leaderboard" sub={`AP ${when}`} className="nw-board-all" data-board={period} aside={<Seg role="radiogroup" label="Time" className="nw-seg" value={period} onChange={onPeriod} options={PERIODS.map(([key]) => ({ key, label: SPAN[key] }))} />}>
      {stand.length ? <Podium stand={stand} onOpen={onOpen} /> : <div className="nw-none"><b>Nobody has sold yet {when}</b><p>The first deal takes the top step.</p></div>}
      <BoardRows rows={rest} most={stand.find(a => a.rank === 1)?.ap} sales={sales} />
      <div className="nw-foot nw-foot-b">{sheets.map(x => <Btn key={x.key} aria-haspopup="dialog" onClick={() => setOpen(x.key)} data-rank-more={x.key}>{x.label}</Btn>)}</div>
    </Card>
    {sheets.map(x => <Drawer key={x.key} open={open === x.key} onClose={() => setOpen(null)} title={x.title} sub={x.sub}>{x.el}</Drawer>)}
  </>
}

// An agent's view: how the team is doing, and who's on it. Nothing about anybody else but their AP, like today.
export function MyTeam() {
  const page = useTeamMemberPage(), mine = useMySales(), d = page.data, agents = useMemo(() => withMine(d?.agents || [], mine), [d, mine]), everyone = withSellers(agents, d?.senders)
  const [period, setPeriod] = usePeriod(!!d && !everyone.some(a => Number(a.week?.ap) > 0))
  if (!d) return <Page title="Team">{page.loading ? <LogoWait size="page" onRetry={page.refresh} /> : <PageError part onRetry={page.refresh} />}</Page>
  const rows = boardOf(everyone, period), crew = memberRoster(agents.filter(a => !isGone(a))), on = crew.filter(a => a.on_call).length
  return (
    <Page title="Team" n={d.team.name} sub={`${crew.length} people, ${on ? `${on} on a call right now` : 'nobody on a call right now'}`} className="nw-team is-mine">
      <Ranks rows={rows} period={period} onPeriod={setPeriod} totals={totalsOf(rows)} wins={(d.wins || []).map(w => ({ ...w, win_id: null }))} agents={[]} api={null} sales={false}
        deep={[{ key: 'crew', label: 'Who’s on your team', title: 'On your team', sub: `${crew.length} people`, el: <ul className="nw-rows nw-crew">{crew.map(a => (
          <li key={a.agent_id} className="nw-row"><Av name={a.name} color="gray" /><span className="nw-row-t"><b>{a.you ? 'You' : a.name}{a.leader && <Tag color="blue">{leaderWord(a, d.team.kind === 'house')}</Tag>}</b></span>{a.on_call && <Ringing word="on a call" />}</li>
        ))}</ul> }]} />
    </Page>
  )
}
