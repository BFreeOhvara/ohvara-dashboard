import { useMemo } from 'react'
import { Select } from '../Select'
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
import { Card, Page, Stat } from './ui'
import Contests from './Contests'
import { boardOf, useMySales, withMine } from './useTeamNow'

// Their own newest win is the deal in their Clients, not a made-up one with another number.
const asSold = (wins, mine) => { const r = mine.week.rows[0], at = '2026-11-02T17:58:00Z', i = wins.findIndex(w => w.agent_id === 's-own'); return !r || i < 0 ? wins : wins.map((w, k) => (k === i ? { ...w, carrier: r.carrier, product: r.product || null, ap: r.ap, at } : w)).sort((a, b) => String(b.at).localeCompare(String(a.at))) }

// P1293 — the leaderboard and the team's wins, the same for a leader (a tab on Team) and an agent (See everybody on Overview). One list with
// everybody in it, in place of three steps for the first three and a list for the rest. The time picker is on the card it changes.
export function Ranks({ rows, period, onPeriod, totals, wins, agents, api, onChange, sales = true, first = null, children = null }) {
  const mine = useMySales()
  const [first3, ...rest] = totals, at = rows.findIndex(a => a.you)
  return <>
    <div className={`nw-stats is-4${rest.length ? '' : ' is-2'}`} aria-label={`Whole team, ${periodWord(period)}`}>
      <Stat one title={`${first3[0]} ${periodWord(period)}`} fig={first3[1]} small={`from ${rows.filter(a => a.ap > 0).length} of ${rows.length} people`} />
      {rest.map(([k, v]) => <Stat key={k} title={k} fig={v} small={periodWord(period)} />)}
      {at >= 0 && <Stat title="Your place" fig={`${at + 1} of ${rows.length}`} small={placeWords(rows, period)} />}
    </div>
    <div className="nw-two">
      <Card title="Leaderboard" sub={`AP ${periodWord(period)}`} className="nw-board-all" data-board={period}
        aside={<Select className="nw-sel" label="Time" value={period} search={false} onChange={onPeriod} options={PERIODS.map(([value, label]) => ({ value, label }))} />}>
        <BoardRows rows={rows} sales={sales} />
      </Card>
      <div className="nw-side is-flat nw-wins">{first}<Contests /><TeamWins wins={asSold(wins.map(w => ({ ...w, at: onSampleDay(w.at) })), mine)} agents={agents} api={api} onChange={onChange} />{children}</div>
    </div>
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
      <Ranks rows={rows} period={period} onPeriod={setPeriod} totals={totalsOf(rows)} wins={(d.wins || []).map(w => ({ ...w, win_id: null }))} agents={[]} api={null} sales={false}>
        <Card title="On your team" className="nw-crew"><ul className="nw-rows">{crew.map(a => (
          <li key={a.agent_id} className="nw-row"><Av name={a.name} color="gray" /><span className="nw-row-t"><b>{a.you ? 'You' : a.name}{a.leader && <Tag>{leaderWord(a, d.team.kind === 'house')}</Tag>}</b></span>{a.on_call && <Ringing word="on a call" />}</li>
        ))}</ul></Card>
      </Ranks>
    </Page>
  )
}
